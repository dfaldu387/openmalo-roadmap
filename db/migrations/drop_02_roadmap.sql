-- drop_02_roadmap.sql
-- Reverses create_02_roadmap.sql. DESTRUCTIVE: deletes all projects, milestones,
-- checks, links and history. Run only through `npm run db:drop -- --yes`.

SET search_path = roadmap;

DROP TABLE IF EXISTS events;
DROP TABLE IF EXISTS links;
DROP TABLE IF EXISTS checks;
DROP TABLE IF EXISTS milestones;
DROP TABLE IF EXISTS projects;
