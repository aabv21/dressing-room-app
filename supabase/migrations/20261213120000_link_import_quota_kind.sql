-- The 'link_import' quota kind for the `import-link` function (docs/api.md#import-link). Its limit is
-- seeded by the next migration: a new enum value can't be used in the transaction that adds it.
alter type public.quota_kind add value 'link_import';
