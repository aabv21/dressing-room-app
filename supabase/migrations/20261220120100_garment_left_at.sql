-- When a piece left the closet (docs/database.md#publicgarments): stamped by the server when the status moves to
-- donated (a sale is a donated row with `sold`), cleared when it comes back. `updated_at` moves on every wear-count
-- update, so the recap and the let-go challenge can't read the leaving day from it.

alter table public.garments add column left_at timestamptz;

comment on column public.garments.left_at is
  'When the garment left the closet (status donated, sold or not); null while it''s in the closet. Server-only, '
  'stamped by garments_track_left_at.';

-- The best date there is for pieces that left before this column: their row's last change. Without the
-- updated_at trigger, so the backfill doesn't make every donated row look edited today.
alter table public.garments disable trigger garments_set_updated_at;
update public.garments set left_at = updated_at where status = 'donated';
alter table public.garments enable trigger garments_set_updated_at;

create function public.garments_track_left_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'donated' and (tg_op = 'INSERT' or old.status <> 'donated') then
    new.left_at := now();
  elsif new.status <> 'donated' then
    new.left_at := null;
  end if;
  return new;
end;
$$;

comment on function public.garments_track_left_at() is
  'Stamps garments.left_at when the status moves to donated (or a garment arrives donated) and clears it when the '
  'status leaves donated. A wear-count update never changes the status, so it never touches left_at.';

revoke execute on function public.garments_track_left_at() from public, anon, authenticated;

create trigger garments_track_left_at_insert
  before insert on public.garments
  for each row
  when (new.status = 'donated')
  execute function public.garments_track_left_at();

create trigger garments_track_left_at
  before update of status on public.garments
  for each row
  when (old.status is distinct from new.status)
  execute function public.garments_track_left_at();
