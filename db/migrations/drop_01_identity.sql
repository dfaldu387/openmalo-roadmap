-- drop_01_identity.sql
-- Reverses create_01_identity.sql. DESTRUCTIVE: deletes all identity data and
-- the roadmap schema. Run only through `npm run db:drop -- --yes`.

SET search_path = roadmap;

DROP TABLE IF EXISTS sessions;
-- users and clients reference each other, so they are dropped together.
DROP TABLE IF EXISTS users, clients CASCADE;
DROP TABLE IF EXISTS schema_migrations;

-- No CASCADE: if anything else lives in the schema, this fails and nothing is lost.
DROP SCHEMA IF EXISTS roadmap;
