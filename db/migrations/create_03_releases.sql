-- create_03_releases.sql
-- What went live, when, where, and for which client.
-- Matching rollback: drop_03_releases.sql

SET search_path = roadmap;

CREATE TABLE releases (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id     bigint NOT NULL REFERENCES clients(id),
  released_at   timestamptz NOT NULL,
  finished_at   timestamptz,
  title         text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  type          text NOT NULL CHECK (type IN ('feature', 'fix', 'data_fix')),
  environment   text NOT NULL CHECK (environment IN ('staging', 'production')),
  project_id    bigint REFERENCES projects(id),
  check_id      bigint REFERENCES checks(id),
  -- User ids of the people who released it. A bigint array cannot carry a
  -- foreign key, so the API checks each id exists.
  released_by   bigint[] NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'live'
                  CHECK (status IN ('live', 'partial', 'rolled_back')),
  note          text,
  archived_at   timestamptz,
  created_by    bigint REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    bigint REFERENCES users(id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT releases_finished_after_released CHECK (
    finished_at IS NULL OR finished_at >= released_at)
);

CREATE INDEX releases_client_released_idx ON releases (client_id, released_at DESC);
CREATE INDEX releases_project_id_idx      ON releases (project_id);
CREATE INDEX releases_check_id_idx        ON releases (check_id);
CREATE INDEX releases_created_by_idx      ON releases (created_by);
CREATE INDEX releases_updated_by_idx      ON releases (updated_by);
