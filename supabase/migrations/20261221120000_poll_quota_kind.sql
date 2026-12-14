-- The 'poll' quota kind for the `poll-create` function (docs/api.md#poll-create). Its limit is seeded by the next
-- migration: a new enum value can't be used in the transaction that adds it.
alter type public.quota_kind add value 'poll';
