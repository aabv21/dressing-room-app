-- Household mode (docs/database.md#household-mode): households, their members, invite codes and the join
-- limit; garments shared with the household (`visibility`) and lent to a member (`lent_to`); the read
-- policies on garments and their photos widened to a member's shared pieces, writes still the owner's; the
-- security-definer RPCs the app calls; and the outfit RPCs hardened to count only the caller's own garments.

-- The flag ----------------------------------------------------------------------------------------

-- On by default: the family uses it with the next build. Off, household_peer() answers false (nothing is
-- shared, not even a photo) and create, invite, join and borrow refuse; overview, leave and remove still work.
alter table public.app_config alter column household set default true;
update public.app_config set household = true;
comment on column public.app_config.household is
  'Household mode, on by default. Off shares nothing (household_peer answers false) and refuses create, invite, '
  'join and borrow; overview, leave and remove keep working.';

-- Garments: visibility and lending ----------------------------------------------------------------

create type public.garment_visibility as enum ('private', 'household');

alter table public.garments
  add column visibility public.garment_visibility not null default 'private',
  -- Who in the household has it; set only by lend_garment(), cleared by any status but lent.
  add column lent_to uuid references auth.users (id) on delete set null,
  add constraint garments_lent_to_check check (lent_to is null or (status = 'lent' and lent_to <> user_id));

comment on column public.garments.visibility is
  'private (the default) or household: household members read a shared garment and its photos; only the owner writes it.';
comment on column public.garments.lent_to is
  'The household member who borrowed it, while status is lent; server-only (lend_garment, return_garment, departures).';

create index garments_lent_to_idx on public.garments (lent_to) where lent_to is not null;

grant update (visibility) on public.garments to authenticated;

-- A status other than lent clears the borrower (the owner's "Available" is a return); a borrower cleared
-- while the status says lent (a return, the borrower's account deleted) makes it available.
create function public.garments_keep_lending()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'lent' then
    new.lent_to := null;
  elsif old.lent_to is not null and new.lent_to is null then
    new.status := 'available';
  end if;
  return new;
end;
$$;

revoke execute on function public.garments_keep_lending() from public, anon, authenticated;

create trigger garments_lending
  before update of status, lent_to on public.garments
  for each row execute function public.garments_keep_lending();

-- Tables ------------------------------------------------------------------------------------------

-- Names (a household's, a member's) refuse control characters and the invisible format ones: bidi overrides and
-- isolates, zero-width characters, the BOM. One member could otherwise display as another.
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint households_name_check check (name = btrim(name) and char_length(name) between 1 and 40 and name !~ '[[:cntrl:]\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]')
);

comment on table public.households is 'A family sharing garments; reached only through the household RPCs.';

create index households_created_by_idx on public.households (created_by);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  -- The primary key: one household per person.
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null,
  -- The name the household sees, typed when creating or joining; never the email or the profile.
  display_name text not null,
  joined_at timestamptz not null default now(),
  constraint household_members_role_check check (role in ('owner', 'member')),
  constraint household_members_display_name_check
    check (display_name = btrim(display_name) and char_length(display_name) between 1 and 30 and display_name !~ '[[:cntrl:]\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]')
);

comment on table public.household_members is 'One row per member; one owner per household; reached only through the household RPCs.';

create unique index household_members_one_owner_key on public.household_members (household_id) where role = 'owner';
create index household_members_household_id_joined_at_idx on public.household_members (household_id, joined_at);

create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  -- sha256 of the 8-character code; the code itself is shown once to the owner and shared by hand.
  code_hash bytea not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  constraint household_invites_code_hash_key unique (code_hash),
  constraint household_invites_code_hash_check check (octet_length(code_hash) = 32)
);

comment on table public.household_invites is 'Single-use codes, valid 48 hours, at most five live per household.';

create index household_invites_household_id_created_at_idx on public.household_invites (household_id, created_at);
create index household_invites_created_by_idx on public.household_invites (created_by);

create table public.household_join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);

comment on table public.household_join_attempts is 'join_household() tries in the last hour, for its limit of 10; pruned by each try.';

create index household_join_attempts_user_id_attempted_at_idx on public.household_join_attempts (user_id, attempted_at);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.household_join_attempts enable row level security;

-- No policies: clients reach these tables only through the RPCs below.
revoke all on public.households, public.household_members, public.household_invites, public.household_join_attempts
  from anon, authenticated;
revoke all on sequence public.household_join_attempts_id_seq from anon, authenticated;

-- The ownership hand-off and dissolution, whatever removed the member (leave, remove, release, or the auth
-- user deleted outside delete-account).
create function public.household_after_leave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.household_members where household_id = old.household_id) then
    delete from public.households where id = old.household_id;
  elsif old.role = 'owner'
    and not exists (select 1 from public.household_members where household_id = old.household_id and role = 'owner') then
    update public.household_members set role = 'owner'
    where user_id = (
      select user_id from public.household_members
      where household_id = old.household_id
      order by joined_at, user_id
      limit 1
    );
  end if;
  return null;
end;
$$;

revoke execute on function public.household_after_leave() from public, anon, authenticated;

create trigger household_members_after_delete
  after delete on public.household_members
  for each row execute function public.household_after_leave();

-- Sharing -----------------------------------------------------------------------------------------

create function public.household_peer(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.household from public.app_config c), false)
    and exists (
      select 1
      from public.household_members me
      join public.household_members them on them.household_id = me.household_id
      where me.user_id = (select auth.uid())
        and them.user_id = p_owner
        and them.user_id <> me.user_id
    );
$$;

comment on function public.household_peer(uuid) is
  'Whether the caller and p_owner are two members of one household, while the household flag is on.';

-- The same peers as a list, for the garments read policy: one call per statement (an initPlan) instead of one per row.
create function public.household_peer_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(them.user_id), '{}')
  from public.household_members me
  join public.household_members them on them.household_id = me.household_id and them.user_id <> me.user_id
  where me.user_id = (select auth.uid())
    and coalesce((select c.household from public.app_config c), false);
$$;

comment on function public.household_peer_ids() is
  'The other members of the caller''s household, empty while the household flag is off.';

-- A photo path the caller may read: their own folder, or a shared garment's full or thumb photo of a member.
-- One query per object, not a nested household_peer() call: Storage checks every object a request names.
create function public.can_read_photo(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null or p_name is null then
    return false;
  end if;
  if (storage.foldername(p_name))[1] = v_uid::text then
    return true;
  end if;
  if p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(full|thumb)\.webp$' then
    return false;
  end if;
  v_owner := split_part(p_name, '/', 1)::uuid;
  return coalesce((select c.household from public.app_config c), false)
    and exists (
      select 1
      from public.garments g
      join public.household_members them on them.user_id = g.user_id
      join public.household_members me on me.household_id = them.household_id and me.user_id = v_uid
      where g.id = split_part(p_name, '/', 2)::uuid
        and g.user_id = v_owner
        and g.visibility = 'household'
        and v_owner <> v_uid
    );
end;
$$;

comment on function public.can_read_photo(text) is
  'The garments bucket''s read rule: the caller''s own folder, or <member>/<shared garment>/(full|thumb).webp.';

drop policy "garments_select_own" on public.garments;

create policy "garments_select_own_or_household" on public.garments
  for select
  to authenticated
  using (user_id = (select auth.uid()) or (visibility = 'household' and user_id = any ((select public.household_peer_ids())::uuid[])));

drop policy "garments_select_own" on storage.objects;

create policy "garments_select_readable" on storage.objects
  for select
  to authenticated
  using (bucket_id = 'garments' and public.can_read_photo(name));

-- The RPCs ----------------------------------------------------------------------------------------

create function public.household_overview()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id,
    'name', h.name,
    'role', me.role,
    'members', (
      select jsonb_agg(
        jsonb_build_object('user_id', m.user_id, 'display_name', m.display_name, 'role', m.role, 'joined_at', m.joined_at)
        order by m.joined_at, m.user_id)
      from public.household_members m
      where m.household_id = h.id
    ))
  from public.household_members me
  join public.households h on h.id = me.household_id
  where me.user_id = (select auth.uid());
$$;

comment on function public.household_overview() is
  'The caller''s household with its members'' names and roles, or null: the one place a member''s name is read.';

create function public.create_household(p_name text, p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(p_name);
  v_display text := btrim(p_display_name);
  v_id uuid;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'create_household: no caller';
  end if;
  if not coalesce((select household from public.app_config), false) then
    return 'disabled';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 40 or v_name ~ '[[:cntrl:]\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]'
     or v_display is null or char_length(v_display) not between 1 and 30 or v_display ~ '[[:cntrl:]\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]' then
    return 'invalid_name';
  end if;
  if exists (select 1 from public.household_members where user_id = v_uid) then
    return 'already_member';
  end if;
  insert into public.households (name, created_by) values (v_name, v_uid) returning id into v_id;
  insert into public.household_members (household_id, user_id, role, display_name) values (v_id, v_uid, 'owner', v_display);
  return 'created';
exception
  -- Another phone of the caller's created or joined one meanwhile.
  when unique_violation then
    return 'already_member';
end;
$$;

comment on function public.create_household(text, text) is
  'created | already_member | invalid_name | disabled. The caller becomes the owner.';

create function public.create_household_invite()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_member public.household_members;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  v_bytes bytea;
  v_byte integer;
  v_expires timestamptz := now() + interval '48 hours';
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'create_household_invite: no caller';
  end if;
  if not coalesce((select household from public.app_config), false) then
    return jsonb_build_object('outcome', 'disabled');
  end if;
  select * into v_member from public.household_members where user_id = v_uid;
  if not found then
    return jsonb_build_object('outcome', 'not_member');
  end if;
  if v_member.role <> 'owner' then
    return jsonb_build_object('outcome', 'not_owner');
  end if;
  perform 1 from public.households where id = v_member.household_id for update;
  select * into v_member from public.household_members where user_id = v_uid;
  -- Read again under the lock: the caller may have been removed, or handed the household on, meanwhile.
  if not found then
    return jsonb_build_object('outcome', 'not_member');
  end if;
  if v_member.role <> 'owner' then
    return jsonb_build_object('outcome', 'not_owner');
  end if;
  delete from public.household_invites
  where household_id = v_member.household_id and (used_at is not null or expires_at <= now());
  -- Five live codes at most: the newest four stay beside the new one.
  delete from public.household_invites
  where id in (
    select id from public.household_invites
    where household_id = v_member.household_id
    order by created_at desc, id
    offset 4
  );
  loop
    v_code := '';
    while char_length(v_code) < 8 loop
      v_bytes := extensions.gen_random_bytes(16);
      for i in 0..15 loop
        v_byte := get_byte(v_bytes, i);
        -- 248 = 8 × 31: a higher byte is skipped, so every character is equally likely.
        if v_byte < 248 and char_length(v_code) < 8 then
          v_code := v_code || substr(v_alphabet, v_byte % 31 + 1, 1);
        end if;
      end loop;
    end loop;
    begin
      insert into public.household_invites (household_id, code_hash, created_by, expires_at)
      values (v_member.household_id, extensions.digest(v_code, 'sha256'), v_uid, v_expires);
      exit;
    exception
      when unique_violation then
        -- The same code is still stored: draw another.
        null;
    end;
  end loop;
  return jsonb_build_object('outcome', 'created', 'code', v_code, 'expires_at', v_expires);
end;
$$;

comment on function public.create_household_invite() is
  '{outcome: created, code, expires_at} | {outcome: not_owner | not_member | disabled}. Only the owner invites.';

create function public.join_household(p_code text, p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_display text := btrim(p_display_name);
  v_code text;
  v_household uuid;
  v_invite public.household_invites;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'join_household: no caller';
  end if;
  if not coalesce((select household from public.app_config), false) then
    return 'disabled';
  end if;
  if v_display is null or char_length(v_display) not between 1 and 30 or v_display ~ '[[:cntrl:]\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]' then
    return 'invalid_name';
  end if;
  -- One try at a time per caller, so the limit can't be raced.
  perform pg_advisory_xact_lock(hashtextextended('join_household:' || v_uid::text, 0));
  delete from public.household_join_attempts where user_id = v_uid and attempted_at <= now() - interval '1 hour';
  if (select count(*) from public.household_join_attempts where user_id = v_uid) >= 10 then
    return 'rate_limited';
  end if;
  insert into public.household_join_attempts (user_id) values (v_uid);
  if exists (select 1 from public.household_members where user_id = v_uid) then
    return 'already_member';
  end if;
  v_code := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  if v_code !~ '^[A-HJKMNP-Z2-9]{8}$' then
    return 'invalid_code';
  end if;
  -- The household's lock comes before the invite's, the order invite creation and departures take them in.
  select household_id into v_household from public.household_invites
  where code_hash = extensions.digest(v_code, 'sha256') and used_at is null and expires_at > now();
  if not found then
    return 'invalid_code';
  end if;
  perform 1 from public.households where id = v_household for update;
  select * into v_invite from public.household_invites
  where code_hash = extensions.digest(v_code, 'sha256') and household_id = v_household and used_at is null and expires_at > now()
  for update;
  if not found then
    return 'invalid_code';
  end if;
  if (select count(*) from public.household_members where household_id = v_invite.household_id) >= 10 then
    return 'full';
  end if;
  update public.household_invites set used_at = now() where id = v_invite.id;
  insert into public.household_members (household_id, user_id, role, display_name)
  values (v_invite.household_id, v_uid, 'member', v_display);
  return 'joined';
exception
  when unique_violation then
    return 'already_member';
end;
$$;

comment on function public.join_household(text, text) is
  'joined | invalid_code | rate_limited (10 tries an hour) | already_member | full (10 members) | invalid_name | disabled.';

-- Leaving, however it happens: what the person borrowed and what they lent out come back, their shared pieces go
-- back to private, their invites go, and the membership row goes (household_after_leave hands the household on or
-- dissolves it).
create function public.household_depart(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household uuid;
begin
  select household_id into v_household from public.household_members where user_id = p_user_id;
  if not found then
    return false;
  end if;
  perform 1 from public.households where id = v_household for update;
  if not exists (select 1 from public.household_members where user_id = p_user_id and household_id = v_household) then
    return false;
  end if;
  update public.garments set status = 'available', lent_to = null where lent_to = p_user_id;
  update public.garments set status = 'available', lent_to = null where user_id = p_user_id and lent_to is not null;
  -- Sharing belongs to this household: the next one the person joins or starts sees nothing until they share again.
  update public.garments set visibility = 'private' where user_id = p_user_id and visibility = 'household';
  delete from public.household_invites where created_by = p_user_id;
  delete from public.household_members where user_id = p_user_id;
  return true;
end;
$$;

revoke execute on function public.household_depart(uuid) from public, anon, authenticated, service_role;

create function public.leave_household()
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'leave_household: no caller';
  end if;
  return case when public.household_depart(auth.uid()) then 'left' else 'not_member' end;
end;
$$;

comment on function public.leave_household() is 'left | not_member. An owner''s household passes to the oldest member.';

create function public.remove_member(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.household_members;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'remove_member: no caller';
  end if;
  if p_user_id = v_uid then
    return 'self';
  end if;
  select * into v_me from public.household_members where user_id = v_uid;
  if not found or v_me.role <> 'owner' then
    return 'not_owner';
  end if;
  perform 1 from public.households where id = v_me.household_id for update;
  select * into v_me from public.household_members where user_id = v_uid;
  -- Read again under the lock: the caller may have left or handed the household on meanwhile.
  if not found or v_me.role <> 'owner' then
    return 'not_owner';
  end if;
  if not exists (select 1 from public.household_members where user_id = p_user_id and household_id = v_me.household_id) then
    return 'not_found';
  end if;
  -- A code made before the removal could otherwise bring the removed person straight back.
  delete from public.household_invites where household_id = v_me.household_id and used_at is null;
  perform public.household_depart(p_user_id);
  return 'removed';
end;
$$;

comment on function public.remove_member(uuid) is
  'removed | not_owner | not_found | self. Owner only; also deletes the household''s unused invites.';

create function public.release_household(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  return case when public.household_depart(p_user_id) then 'released' else 'not_member' end;
end;
$$;

comment on function public.release_household(uuid) is
  'released | not_member. delete-account''s step before the auth user goes; service role only.';

create function public.lend_garment(p_garment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_household uuid;
  v_garment record;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'lend_garment: no caller';
  end if;
  select user_id into v_owner from public.garments where id = p_garment_id;
  if not found then
    return 'not_found';
  end if;
  if v_owner = v_uid then
    return 'own';
  end if;
  select household_id into v_household from public.household_members where user_id = v_uid;
  if not found then
    return 'not_found';
  end if;
  -- The household's lock first (a removal takes it too), then the membership again, then the garment's lock: a
  -- borrow can't land for someone removed meanwhile, and the order matches a departure's.
  perform 1 from public.households where id = v_household for update;
  if not exists (select 1 from public.household_members where user_id = v_uid and household_id = v_household) then
    return 'not_found';
  end if;
  select id, user_id, visibility, status into v_garment from public.garments where id = p_garment_id for update;
  if not found then
    return 'not_found';
  end if;
  -- A private piece or a stranger's reads as missing, so existence never leaks.
  if v_garment.visibility <> 'household' or not public.household_peer(v_garment.user_id) then
    return 'not_found';
  end if;
  if v_garment.status <> 'available' then
    return 'unavailable';
  end if;
  update public.garments set status = 'lent', lent_to = v_uid where id = p_garment_id;
  return 'lent';
end;
$$;

comment on function public.lend_garment(uuid) is
  'lent | own | unavailable | not_found. The caller borrows a member''s shared, available garment.';

create function public.return_garment(p_garment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_garment record;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'return_garment: no caller';
  end if;
  select id, user_id, visibility, status, lent_to into v_garment from public.garments where id = p_garment_id for update;
  if not found then
    return 'not_found';
  end if;
  if v_garment.user_id <> v_uid and v_garment.lent_to is distinct from v_uid then
    if v_garment.visibility <> 'household' or not public.household_peer(v_garment.user_id) then
      return 'not_found';
    end if;
    return case when v_garment.status <> 'lent' then 'not_lent' else 'not_borrower' end;
  end if;
  if v_garment.status <> 'lent' then
    return 'not_lent';
  end if;
  update public.garments set status = 'available', lent_to = null where id = p_garment_id;
  return 'returned';
end;
$$;

comment on function public.return_garment(uuid) is
  'returned | not_lent | not_borrower | not_found. The owner, or the member who has it.';

revoke execute on function
  public.household_peer(uuid), public.household_peer_ids(), public.can_read_photo(text), public.household_overview(),
  public.create_household(text, text), public.create_household_invite(), public.join_household(text, text),
  public.leave_household(), public.remove_member(uuid), public.lend_garment(uuid), public.return_garment(uuid),
  public.release_household(uuid)
  from public, anon, authenticated;

grant execute on function
  public.household_peer(uuid), public.household_peer_ids(), public.can_read_photo(text), public.household_overview(),
  public.create_household(text, text), public.create_household_invite(), public.join_household(text, text),
  public.leave_household(), public.remove_member(uuid), public.lend_garment(uuid), public.return_garment(uuid)
  to authenticated;

grant execute on function public.release_household(uuid) to service_role;

-- The outfit RPCs: their ownership count read under RLS, which now shows a member's shared garments too ----

create or replace function public.log_wear(
  p_wear_id uuid,
  p_garment_ids uuid[],
  p_worn_on date,
  p_occasion public.occasion default null,
  p_score smallint default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_outfit_id uuid;
  v_wear_id uuid;
  v_owned_count integer;
begin
  -- Idempotent on p_wear_id: a retry after a lost response logs exactly one wear. A wear the caller
  -- can't see (someone else's) falls through to the insert, whose primary key conflict raises.
  select id into v_wear_id from public.wears where id = p_wear_id;

  if v_wear_id is not null then
    return v_wear_id;
  end if;

  if p_garment_ids is null
     or cardinality(p_garment_ids) < 2
     or cardinality(p_garment_ids) <> (select count(*) from (select distinct unnest(p_garment_ids)) d)
  then
    raise exception using errcode = '22023', message = 'log_wear requires at least 2 distinct garment ids';
  end if;

  select count(*) into v_owned_count
  from public.garments
  where id = any(p_garment_ids) and user_id = (select auth.uid());

  if v_owned_count <> cardinality(p_garment_ids) then
    raise exception using errcode = '42501', message = 'log_wear: one or more garments are not the caller''s own';
  end if;

  insert into public.outfits default values returning id into v_outfit_id;

  insert into public.outfit_items (outfit_id, garment_id)
  select v_outfit_id, g from unnest(p_garment_ids) as g;

  insert into public.wears (id, outfit_id, worn_on, occasion, score)
  values (p_wear_id, v_outfit_id, p_worn_on, p_occasion, p_score)
  returning id into v_wear_id;

  return v_wear_id;
end;
$$;

create or replace function public.save_outfit(
  p_garment_ids uuid[],
  p_score smallint default null,
  p_name text default null,
  p_occasion public.occasion default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_outfit_id uuid;
  v_owned_count integer;
begin
  if p_garment_ids is null
     or cardinality(p_garment_ids) < 2
     or cardinality(p_garment_ids) <> (select count(*) from (select distinct unnest(p_garment_ids)) d)
  then
    raise exception using errcode = '22023', message = 'save_outfit requires at least 2 distinct garment ids';
  end if;

  select count(*) into v_owned_count
  from public.garments
  where id = any(p_garment_ids) and user_id = (select auth.uid());

  if v_owned_count <> cardinality(p_garment_ids) then
    raise exception using errcode = '42501', message = 'save_outfit: one or more garments are not the caller''s own';
  end if;

  insert into public.outfits (saved_at, score, name, occasion)
  values (now(), p_score, p_name, p_occasion)
  returning id into v_outfit_id;

  insert into public.outfit_items (outfit_id, garment_id)
  select v_outfit_id, g from unnest(p_garment_ids) as g;

  return v_outfit_id;
end;
$$;

create or replace function public.update_saved_outfit(
  p_outfit_id uuid,
  p_garment_ids uuid[],
  p_score smallint default null,
  p_name text default null,
  p_occasion public.occasion default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_owned_count integer;
  v_saved_at timestamptz;
  v_created_at timestamptz;
  v_name text;
  v_occasion public.occasion;
begin
  if p_garment_ids is null
     or cardinality(p_garment_ids) < 2
     or cardinality(p_garment_ids) <> (select count(*) from (select distinct unnest(p_garment_ids)) d)
  then
    raise exception using errcode = '22023', message = 'update_saved_outfit requires at least 2 distinct garment ids';
  end if;

  select count(*) into v_owned_count
  from public.garments
  where id = any(p_garment_ids) and user_id = (select auth.uid());

  if v_owned_count <> cardinality(p_garment_ids) then
    raise exception using errcode = '42501', message = 'update_saved_outfit: one or more garments are not the caller''s own';
  end if;

  delete from public.outfits
  where id = p_outfit_id and saved_at is not null
  returning saved_at, created_at, name, occasion into v_saved_at, v_created_at, v_name, v_occasion;

  if v_saved_at is null then
    raise exception using errcode = 'P0002', message = 'update_saved_outfit: no saved outfit of the caller''s with that id';
  end if;

  insert into public.outfits (id, saved_at, created_at, score, name, occasion)
  values (p_outfit_id, v_saved_at, v_created_at, p_score, coalesce(p_name, v_name), coalesce(p_occasion, v_occasion));

  insert into public.outfit_items (outfit_id, garment_id)
  select p_outfit_id, g from unnest(p_garment_ids) as g;

  return p_outfit_id;
end;
$$;

create or replace function public.plan_outfit(
  p_planned_on date,
  p_garment_ids uuid[],
  p_occasion public.occasion default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_utc_day date := (now() at time zone 'utc')::date;
  v_owned_count integer;
  v_id uuid;
begin
  if p_garment_ids is null
     or cardinality(p_garment_ids) not between 2 and 6
     or cardinality(p_garment_ids) <> (select count(*) from (select distinct unnest(p_garment_ids)) d)
  then
    raise exception using errcode = '22023', message = 'plan_outfit requires 2 to 6 distinct garment ids';
  end if;

  if p_planned_on is null or p_planned_on not between v_utc_day - 1 and v_utc_day + 14 then
    raise exception using errcode = '22023', message = 'plan_outfit: the day is outside the 14-day window';
  end if;

  select count(*) into v_owned_count
  from public.garments
  where id = any(p_garment_ids) and user_id = (select auth.uid());

  if v_owned_count <> cardinality(p_garment_ids) then
    raise exception using errcode = '42501', message = 'plan_outfit: one or more garments are not the caller''s own';
  end if;

  insert into public.planned_outfits (planned_on, garment_ids, occasion)
  values (p_planned_on, p_garment_ids, p_occasion)
  on conflict (user_id, planned_on) do update
    set garment_ids = excluded.garment_ids, occasion = excluded.occasion, created_at = now()
  returning id into v_id;

  return v_id;
end;
$$;
