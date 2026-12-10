-- Adding a garment from a store link (docs/database.md#publicgarments): the daily limit of the
-- `link_import` quota, and the columns the upload queue's commit may now insert with the garment.

-- Every outbound page fetch spends one; 20 a day covers a shopping session, not a crawler.
insert into public.quota_limits (kind, daily_limit) values ('link_import', 20);

-- The price, brand and name read from the page land in the same insert as the garment, so a commit
-- retried after a lost response stays a no-op instead of a second write. Their checks still apply,
-- and RLS still pins user_id to the caller.
grant insert (price, currency, brand, notes) on public.garments to authenticated;
