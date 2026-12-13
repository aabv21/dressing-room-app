-- The daily limit of the `detection` quota: finding the pieces in one mirror or outfit photo
-- (docs/ai.md#finding-the-pieces-in-one-photo).

-- One Claude call per photo, and each piece it finds still costs an extraction; 10 a day covers
-- clearing out a closet, not a scanner.
insert into public.quota_limits (kind, daily_limit) values ('detection', 10);
