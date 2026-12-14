-- Polls by link (docs/database.md#publicpolls): owners read their polls and counts under RLS; the public page reaches
-- them only through `poll-public` (service role). Votes and the daily salts are server-only.

-- The quota and the flag --------------------------------------------------------------------------

-- A poll publishes up to four images for up to three days; five a day is plenty for real choices.
insert into public.quota_limits (kind, daily_limit) values ('poll', 5);

alter table public.app_config add column polls boolean not null default false;

comment on column public.app_config.polls is
  'Polls by link: the app''s entry points, poll-create and the public page''s answers. The owner sets it once '
  'GitHub Pages serves web/poll/ (docs/owner-runbook.md).';

create or replace function public.public_app_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
       'captcha_site_key', c.captcha_site_key,
       'apple_web_sign_in', c.apple_web_sign_in,
       'studio_photo', c.studio_photo,
       'try_on', c.try_on,
       'connector', c.connector,
       'household', c.household,
       'polls', c.polls)
     from public.app_config c),
    jsonb_build_object(
      'captcha_site_key', null,
      'apple_web_sign_in', false,
      'studio_photo', false,
      'try_on', false,
      'connector', false,
      'household', false,
      'polls', false)
  )
$$;

revoke execute on function public.public_app_config() from public;
grant execute on function public.public_app_config() to anon, authenticated;

-- Tables ------------------------------------------------------------------------------------------

create type public.poll_question as enum ('which_one', 'today', 'tonight', 'work', 'event');

comment on type public.poll_question is
  'The fixed questions a poll asks (no free text reaches the public page); the en and es copy lives in the app '
  'and in web/poll/index.html.';

create table public.polls (
  -- Chosen by the app, which uploads the images under <user>/polls/<id>/ before poll-create.
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- sha256 of the link's token, which exists only in the link's fragment and on the creating phone.
  token_hash bytea not null,
  question public.poll_question not null,
  option_count smallint not null,
  expires_at timestamptz not null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  -- Keys the per-poll network cap's hashes for the poll's whole life, so the cap doesn't reset each day; dropped by
  -- poll_cleanup() once the poll ends, after which its votes' network hashes can't be tied back to an address.
  vote_salt bytea default extensions.gen_random_bytes(32),
  constraint polls_token_hash_key unique (token_hash),
  constraint polls_vote_salt_check check (vote_salt is null or octet_length(vote_salt) = 32),
  constraint polls_token_hash_check check (octet_length(token_hash) = 32),
  constraint polls_option_count_check check (option_count between 2 and 4),
  constraint polls_expiry_check check (expires_at > created_at and expires_at <= created_at + interval '72 hours'),
  constraint polls_closed_at_check check (closed_at is null or closed_at >= created_at)
);

comment on table public.polls is
  'A "which one do I wear?" poll shared by link. Created only by poll-create (service role); the owner reads it '
  '(never token_hash), closes it early or deletes it. Removed with its images 7 days after expires_at by poll-sweep.';

-- The app lists the newest; the sweep reads by expiry.
create index polls_user_id_created_at_idx on public.polls (user_id, created_at desc);
create index polls_expires_at_idx on public.polls (expires_at);

create table public.poll_options (
  poll_id uuid not null references public.polls (id) on delete cascade,
  position smallint not null,
  -- Kept here, not counted from poll_votes, so the owner reads counts without any voter's row.
  votes integer not null default 0,
  primary key (poll_id, position),
  constraint poll_options_position_check check (position between 1 and 4),
  constraint poll_options_votes_check check (votes between 0 and 200)
);

comment on table public.poll_options is
  'One row per option of a poll (its image is <user>/polls/<poll>/<position>.webp) with its vote count, written '
  'only by cast_poll_vote(). The poll''s owner reads them.';

create table public.poll_votes (
  poll_id uuid not null,
  -- A random id the voter's browser keeps for this poll.
  voter_id uuid not null,
  position smallint not null,
  -- HMAC-SHA-256 of the voter's network (an IPv6 /64) under that UTC day's salt, for the hourly cap; and of its
  -- wider network (an IPv6 /56) under the poll's own salt, for the per-poll cap. Computed in poll-public; the IP
  -- itself is never stored.
  ip_hash bytea not null,
  net_hash bytea not null,
  created_at timestamptz not null default now(),
  primary key (poll_id, voter_id),
  foreign key (poll_id, position) references public.poll_options (poll_id, position) on delete cascade,
  constraint poll_votes_ip_hash_check check (octet_length(ip_hash) = 32),
  constraint poll_votes_net_hash_check check (octet_length(net_hash) = 32)
);

comment on table public.poll_votes is
  'One anonymous vote per (poll, voter id), for the dedupe and the limits only. Server-only: no client grants. '
  'Deleted by poll_cleanup() 7 days after the poll''s expiry, or with the poll.';

-- The hourly limit counts one network's votes across polls; the per-poll cap counts them in one poll.
create index poll_votes_ip_hash_created_at_idx on public.poll_votes (ip_hash, created_at);
create index poll_votes_poll_id_net_hash_idx on public.poll_votes (poll_id, net_hash);

create table public.poll_salts (
  day date primary key,
  salt bytea not null default extensions.gen_random_bytes(32),
  constraint poll_salts_salt_check check (octet_length(salt) = 32)
);

comment on table public.poll_salts is
  'One random salt per UTC day for the votes'' IP hashes, created on the day''s first vote and deleted the next day '
  'by poll_cleanup(), after which a stored hash can''t be tied back to an address. Server-only.';

-- RLS and grants ----------------------------------------------------------------------------------

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;
alter table public.poll_salts enable row level security;

revoke all on public.polls, public.poll_options, public.poll_votes, public.poll_salts from anon, authenticated;

-- Every column but token_hash and vote_salt; closing is the only write, and deleting takes the counts with it.
grant select (id, user_id, question, option_count, expires_at, closed_at, created_at) on public.polls to authenticated;
grant update (closed_at) on public.polls to authenticated;
grant delete on public.polls to authenticated;
grant select on public.poll_options to authenticated;

create policy "polls_select_own" on public.polls
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "polls_update_own" on public.polls
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "polls_delete_own" on public.polls
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

create policy "poll_options_select_own" on public.poll_options
  for select
  to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id and p.user_id = (select auth.uid())));

-- A closed poll stays closed, and a client's close is stamped with the server's clock.
create function public.polls_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.closed_at is not null and new.closed_at is distinct from old.closed_at then
    raise exception using errcode = '23514', message = 'polls: a closed poll stays closed';
  end if;
  if (select auth.uid()) is not null and old.closed_at is null and new.closed_at is not null then
    new.closed_at := now();
  end if;
  return new;
end;
$$;

comment on function public.polls_guard() is
  'Before each polls update: no reopening or moving a close (23514); a client''s close is stamped now().';

revoke execute on function public.polls_guard() from public, anon, authenticated;

create trigger polls_guard
  before update on public.polls
  for each row execute function public.polls_guard();

-- The service role's RPCs (poll-create, poll-public, poll-sweep) -----------------------------------
-- Hashes travel as hex text: PostgREST's JSON has no bytea.

create function public.create_poll(
  p_id uuid,
  p_user_id uuid,
  p_token_hash text,
  p_question public.poll_question,
  p_option_count smallint,
  p_hours integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires timestamptz;
begin
  if p_hours is null or p_hours not between 1 and 72 then
    raise exception using errcode = '22023', message = 'create_poll: hours must be 1 to 72';
  end if;
  insert into public.polls (id, user_id, token_hash, question, option_count, expires_at)
  values (p_id, p_user_id, decode(p_token_hash, 'hex'), p_question, p_option_count, now() + make_interval(hours => p_hours))
  returning expires_at into v_expires;
  insert into public.poll_options (poll_id, position)
  select p_id, g from generate_series(1, p_option_count) g;
  return jsonb_build_object('id', p_id, 'expires_at', v_expires);
end;
$$;

comment on function public.create_poll(uuid, uuid, text, public.poll_question, smallint, integer) is
  'Creates a poll and its option rows in one transaction; 23505 on a reused id or token hash, 22023 on hours '
  'outside 1..72, 23514 on 1 or over 4 options. Service role only (poll-create).';

create function public.poll_vote_salts(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
begin
  insert into public.poll_salts (day) values (v_day) on conflict (day) do nothing;
  return jsonb_build_object(
    'day_salt', (select encode(s.salt, 'hex') from public.poll_salts s where s.day = v_day),
    'poll_salt', (select encode(p.vote_salt, 'hex') from public.polls p where p.token_hash = decode(p_token_hash, 'hex')));
end;
$$;

comment on function public.poll_vote_salts(text) is
  'The salts a vote''s network hashes take: today''s (UTC, created on first use) for the hourly cap, and the poll''s '
  'own for the per-poll cap (null for no such poll, or one whose salt the cleanup dropped). Service role only (poll-public).';

create function public.poll_view(p_token_hash text, p_voter_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'user_id', p.user_id,
    'question', p.question,
    'option_count', p.option_count,
    'expires_at', p.expires_at,
    'closed_at', p.closed_at,
    'open', p.closed_at is null and p.expires_at > now(),
    'my_vote', v.position,
    -- Counts only for someone who voted: the page shows them after the vote.
    'counts', case when v.position is null then null
                   else (select jsonb_agg(o.votes order by o.position) from public.poll_options o where o.poll_id = p.id)
              end)
  from public.polls p
  left join public.poll_votes v on v.poll_id = p.id and v.voter_id = p_voter_id
  where p.token_hash = decode(p_token_hash, 'hex')
$$;

comment on function public.poll_view(text, uuid) is
  'The poll a token hash names, with the voter''s own vote and, only when they voted, the counts; null when '
  'there is none. Service role only (poll-public).';

create function public.cast_poll_vote(p_token_hash text, p_voter_id uuid, p_ip_hash text, p_net_hash text, p_position smallint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip bytea := decode(p_ip_hash, 'hex');
  v_net bytea := decode(p_net_hash, 'hex');
  v_poll public.polls%rowtype;
begin
  -- One vote at a time per network, then per poll, so no cap below can be raced.
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  select * into v_poll from public.polls where token_hash = decode(p_token_hash, 'hex') for update;
  if not found then
    return 'not_found';
  end if;
  if v_poll.closed_at is not null or v_poll.expires_at <= now() then
    return 'closed';
  end if;
  if p_position is null or p_position < 1 or p_position > v_poll.option_count then
    return 'invalid';
  end if;
  if exists (select 1 from public.poll_votes where poll_id = v_poll.id and voter_id = p_voter_id) then
    return 'already_voted';
  end if;
  if (select coalesce(sum(votes), 0) from public.poll_options where poll_id = v_poll.id) >= 200 then
    return 'full';
  end if;
  -- A household or a carrier's shared address still gets a few votes in; the poll's own salt keeps this cap for the
  -- poll's whole life.
  if (select count(*) from public.poll_votes where poll_id = v_poll.id and net_hash = v_net) >= 3 then
    return 'network_limit';
  end if;
  if (select count(*) from public.poll_votes where ip_hash = v_ip and created_at > now() - interval '1 hour') >= 30 then
    return 'rate_limited';
  end if;
  insert into public.poll_votes (poll_id, voter_id, position, ip_hash, net_hash) values (v_poll.id, p_voter_id, p_position, v_ip, v_net);
  update public.poll_options set votes = votes + 1 where poll_id = v_poll.id and position = p_position;
  return 'voted';
end;
$$;

comment on function public.cast_poll_vote(text, uuid, text, text, smallint) is
  'One vote: voted, already_voted (this voter id), not_found, closed (closed or expired), invalid (no such option), '
  'full (200 votes), network_limit (3 from one network hash in this poll) or rate_limited (30 from one daily IP hash '
  'in an hour). Service role only (poll-public).';

create function public.polls_to_sweep(p_limit integer)
returns table (id uuid, user_id uuid, option_count smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.user_id, p.option_count
  from public.polls p
  where p.expires_at < now() - interval '7 days'
  order by p.expires_at, p.id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

comment on function public.polls_to_sweep(integer) is
  'Polls over 7 days past their expiry, oldest first, at most p_limit (1..1000). Service role only (poll-sweep).';

revoke execute on function public.create_poll(uuid, uuid, text, public.poll_question, smallint, integer) from public, anon, authenticated;
revoke execute on function public.poll_vote_salts(text) from public, anon, authenticated;
revoke execute on function public.poll_view(text, uuid) from public, anon, authenticated;
revoke execute on function public.cast_poll_vote(text, uuid, text, text, smallint) from public, anon, authenticated;
revoke execute on function public.polls_to_sweep(integer) from public, anon, authenticated;
grant execute on function public.create_poll(uuid, uuid, text, public.poll_question, smallint, integer) to service_role;
grant execute on function public.poll_vote_salts(text) to service_role;
grant execute on function public.poll_view(text, uuid) to service_role;
grant execute on function public.cast_poll_vote(text, uuid, text, text, smallint) to service_role;
grant execute on function public.polls_to_sweep(integer) to service_role;

-- The daily cleanup -------------------------------------------------------------------------------

-- Votes and old salts go in SQL; the images need Storage's API, so the poll-sweep function removes them and then
-- the rows. Its URL and secret come from the Vault like request_weekly_summary(); nothing is sent without them, and
-- the warning carries only the SQLSTATE.
create function public.poll_cleanup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  delete from public.poll_votes v
  using public.polls p
  where p.id = v.poll_id and p.expires_at < now() - interval '7 days';

  delete from public.poll_salts where day < (now() at time zone 'utc')::date;

  -- A poll that ended takes no more votes, so its own salt has nothing left to key.
  update public.polls set vote_salt = null
  where vote_salt is not null and (closed_at is not null or expires_at <= now());

  delete from cron.job_run_details d
  using cron.job j
  where j.jobid = d.jobid
    and j.jobname = 'poll-cleanup'
    and d.end_time < now() - interval '30 days';

  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'poll_sweep_url';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'poll_sweep_secret';
    if v_url is not null and v_secret is not null then
      perform net.http_post(
        url := v_url,
        body := '{}'::jsonb,
        headers := jsonb_build_object('content-type', 'application/json', 'x-webhook-secret', v_secret),
        timeout_milliseconds := 30000
      );
    end if;
  exception when others then
    raise warning 'poll_cleanup: %', sqlstate;
  end;
end;
$$;

alter function public.poll_cleanup() owner to postgres;

comment on function public.poll_cleanup() is
  'Deletes the votes of polls over 7 days past their expiry, every salt before today (UTC) and the vote salt of every '
  'poll that ended, then asks the '
  'poll-sweep function to remove those polls'' images and rows. Run daily by the pg_cron job poll-cleanup; no '
  'client grants.';

revoke execute on function public.poll_cleanup() from public, anon, authenticated;

select cron.schedule('poll-cleanup', '10 4 * * *', 'select public.poll_cleanup()');
