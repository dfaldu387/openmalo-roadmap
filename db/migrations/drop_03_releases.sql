-- drop_03_releases.sql
-- Reverses create_03_releases.sql. DESTRUCTIVE: deletes all release records.
-- Run only through `npm run db:drop -- --yes`.

SET search_path = roadmap;

DROP TABLE IF EXISTS releases;
