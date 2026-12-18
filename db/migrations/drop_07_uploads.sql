-- drop_07_uploads.sql
-- Rollback for create_07_uploads.sql. Deletes stored transcripts and drafts.
-- Tasks already created from them stay; they are ordinary checks.

SET search_path = roadmap;

DROP INDEX IF EXISTS project_uploads_project_idx;
DROP TABLE IF EXISTS project_uploads;
