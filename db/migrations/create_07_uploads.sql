-- create_07_uploads.sql
-- Call transcripts, message threads and notes uploaded against a project, and the
-- task drafts extracted from them. Team only: clients never see these.
-- Matching rollback: drop_07_uploads.sql

SET search_path = roadmap;

CREATE TABLE project_uploads (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id    bigint NOT NULL REFERENCES projects(id),
  kind          text NOT NULL CHECK (kind IN ('call', 'message', 'notes')),
  title         text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  content       text NOT NULL CHECK (length(content) BETWEEN 1 AND 100000),
  drafts        jsonb NOT NULL DEFAULT '[]'::jsonb,
  processed_at  timestamptz,
  created_by    bigint REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_uploads_project_idx ON project_uploads (project_id, created_at DESC);
