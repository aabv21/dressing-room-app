-- Importing a closet from an export: the source row each imported garment and outfit came from, the
-- columns an import states, and no AI reading for imported garments (docs/database.md#importing-a-closet).

-- public.garments, public.outfits: source_id ------------------------------------------------------

alter table public.garments add column source_id uuid;
alter table public.outfits add column source_id uuid;

comment on column public.garments.source_id is
  'The id this garment had in the export it was imported from; null for a garment added here. A '
  're-import finds it and skips it. No foreign key: the source row is in another account, or gone.';
comment on column public.outfits.source_id is
  'The id this outfit had in the export it was imported from; null for an outfit made here.';

-- One import per source row and account. Partial, so rows added here (null) cost nothing; the index
-- leads with user_id, so the import's per-user lookup by source id uses it.
create unique index garments_user_id_source_id_key on public.garments (user_id, source_id) where source_id is not null;
create unique index outfits_user_id_source_id_key on public.outfits (user_id, source_id) where source_id is not null;

-- An imported garment arrives as the export had it. Every column here is already client-updatable
-- except source_id and created_at; created_at keeps the closet's order, the recap's "added" month and
-- the stale-reading rule on the garment's real date. RLS still pins user_id. outfits keeps its
-- table-wide insert grant, which covers its new column.
grant insert (source_id, size, status, sold, suggest, reviewed_at, created_at) on public.garments to authenticated;

-- public.garments: no reading for an imported garment ---------------------------------------------

create function public.garments_imported_extraction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.extraction_status := case when new.category is null then 'failed' else 'done' end::public.extraction_status;
  return new;
end;
$$;

revoke execute on function public.garments_imported_extraction() from public, anon, authenticated;

-- An import never pays for a reading: with a category it's read already, and without one it goes
-- to review like a failed reading. Not pending either way, so garments_request_extraction (when
-- extraction_status = 'pending') never fires for it.
create trigger garments_imported_extraction
  before insert on public.garments
  for each row
  when (new.source_id is not null)
  execute function public.garments_imported_extraction();
