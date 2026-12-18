-- create_02_roadmap.sql
-- Projects > milestones > checks, plus links and the append-only event log.
-- Client requests are checks rows under the hidden REQ project (no extra table).
-- Matching rollback: drop_02_roadmap.sql

SET search_path = roadmap;

CREATE TABLE projects (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id    bigint NOT NULL REFERENCES clients(id),
  code         text NOT NULL CHECK (code ~ '^[A-Z]{1,6}$'),
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  subtitle     text,
  -- One of the 10 curated palette keys. The hex values live in packages/shared.
  colour       text NOT NULL CHECK (colour IN (
                 'indigo', 'teal', 'amber', 'rose', 'emerald',
                 'sky', 'violet', 'orange', 'lime', 'slate')),
  description  text,
  scope        text,
  -- True only for the hidden "REQ / Client Requests" project.
  is_system    boolean NOT NULL DEFAULT false,
  position     integer NOT NULL DEFAULT 0,
  archived_at  timestamptz,
  created_by   bigint REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   bigint REFERENCES users(id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Project codes are unique per client among live (non-archived) rows only.
CREATE UNIQUE INDEX projects_client_code_live_key
  ON projects (client_id, code) WHERE archived_at IS NULL;
CREATE INDEX projects_client_id_idx  ON projects (client_id);
CREATE INDEX projects_created_by_idx ON projects (created_by);
CREATE INDEX projects_updated_by_idx ON projects (updated_by);

CREATE TABLE milestones (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id      bigint NOT NULL REFERENCES projects(id),
  name            text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  description     text,
  start_date      date,
  our_date        date,
  client_date     date,
  warning_kind    text NOT NULL DEFAULT 'none'
                    CHECK (warning_kind IN ('none', 'fixed_date', 'risk')),
  warning_text    text,
  position        integer NOT NULL DEFAULT 0,
  archived_at     timestamptz,
  created_by      bigint REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      bigint REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT milestones_risk_has_text CHECK (
    warning_kind <> 'risk' OR length(btrim(coalesce(warning_text, ''))) > 0),
  CONSTRAINT milestones_start_before_our CHECK (
    start_date IS NULL OR our_date IS NULL OR start_date <= our_date)
);

CREATE INDEX milestones_project_id_idx  ON milestones (project_id);
CREATE INDEX milestones_created_by_idx  ON milestones (created_by);
CREATE INDEX milestones_updated_by_idx  ON milestones (updated_by);

CREATE TABLE checks (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  milestone_id          bigint NOT NULL REFERENCES milestones(id),
  -- For a client request this is the "what" (max 200 characters).
  text                  text NOT NULL CHECK (
                          length(btrim(text)) BETWEEN 1 AND 500),
  status                text NOT NULL DEFAULT 'not_started' CHECK (status IN (
                          'not_started', 'in_progress', 'at_risk',
                          'blocked', 'needs_client', 'done')),
  owner_id              bigint REFERENCES users(id),
  due_date              date,
  free_to_pick          boolean NOT NULL DEFAULT false,
  -- Time window: the check needs this many clean days before its due date.
  window_days           integer CHECK (window_days IS NULL OR window_days BETWEEN 1 AND 365),
  current_state         text,
  note_internal         text,   -- team only; never sent to clients
  note_for_client       text,   -- visible to the client
  proof_url             text CHECK (proof_url IS NULL OR proof_url ~* '^https?://'),
  proof_note            text,   -- a written report, used instead of a link
  source_label          text,
  source_folder         text,
  source_at             timestamptz,
  status_since          timestamptz NOT NULL DEFAULT now(),
  done_at               timestamptz,
  position              integer NOT NULL DEFAULT 0,

  -- Request fields. Only set on rows in the REQ project.
  request_state         text CHECK (request_state IN ('new', 'accepted', 'declined')),
  request_details       text,
  request_by_name       text,     -- "who asked" as typed by the client
  requested_by_id       bigint REFERENCES users(id),
  request_project_id    bigint REFERENCES projects(id),   -- project wanted
  request_wanted_by     date,
  request_priority      text CHECK (request_priority IN ('low', 'normal', 'high')),
  decline_reason        text,     -- shown to the client

  archived_at           timestamptz,
  created_by            bigint REFERENCES users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            bigint REFERENCES users(id),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  -- Marking Done requires proof. The API also enforces this with a clearer error.
  CONSTRAINT checks_done_needs_proof CHECK (
    status <> 'done' OR proof_url IS NOT NULL OR proof_note IS NOT NULL),
  CONSTRAINT checks_done_at_matches_status CHECK (
    (status = 'done') = (done_at IS NOT NULL)),
  CONSTRAINT checks_request_text_limit CHECK (
    request_state IS NULL OR length(text) <= 200),
  CONSTRAINT checks_declined_has_reason CHECK (
    request_state <> 'declined'
    OR (decline_reason IS NOT NULL AND archived_at IS NOT NULL)),
  CONSTRAINT checks_accepted_has_owner_and_date CHECK (
    request_state <> 'accepted' OR (owner_id IS NOT NULL AND due_date IS NOT NULL))
);

CREATE INDEX checks_milestone_id_idx        ON checks (milestone_id);
CREATE INDEX checks_owner_id_idx            ON checks (owner_id);
CREATE INDEX checks_requested_by_id_idx     ON checks (requested_by_id);
CREATE INDEX checks_request_project_id_idx  ON checks (request_project_id);
CREATE INDEX checks_created_by_idx          ON checks (created_by);
CREATE INDEX checks_updated_by_idx          ON checks (updated_by);
CREATE INDEX checks_open_due_idx            ON checks (due_date) WHERE archived_at IS NULL;

-- Links attach to a project, milestone, check or release. parent_type and
-- parent_id are polymorphic, so the database cannot enforce a foreign key here.
-- The API checks that the parent exists and belongs to the caller's client.
CREATE TABLE links (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_type  text NOT NULL CHECK (parent_type IN ('project', 'milestone', 'check', 'release')),
  parent_id    bigint NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('repo', 'call', 'spec', 'report', 'live', 'other')),
  url          text NOT NULL CHECK (url ~* '^https?://'),
  label        text,
  archived_at  timestamptz,
  created_by   bigint REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   bigint REFERENCES users(id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX links_parent_idx       ON links (parent_type, parent_id);
CREATE INDEX links_created_by_idx   ON links (created_by);
CREATE INDEX links_updated_by_idx   ON links (updated_by);

-- Append-only history: one row per changed field. Never updated or archived.
-- client_id is copied onto each event so history can be scoped to one client
-- in a single WHERE clause, without joining through polymorphic parents.
-- Not a business table, so it has no archived_at or updated_* columns.
CREATE TABLE events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id    bigint NOT NULL REFERENCES clients(id),
  parent_type  text NOT NULL CHECK (parent_type IN ('project', 'milestone', 'check', 'release', 'link')),
  parent_id    bigint NOT NULL,
  actor_id     bigint REFERENCES users(id),
  action       text NOT NULL CHECK (action IN (
                 'created', 'updated', 'archived', 'restored',
                 'requested', 'accepted', 'declined', 'moved')),
  field        text,
  old_value    text,
  new_value    text,
  reason       text,
  at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX events_parent_at_idx   ON events (parent_type, parent_id, at DESC);
CREATE INDEX events_client_at_idx   ON events (client_id, at DESC);
CREATE INDEX events_client_id_idx   ON events (client_id);
CREATE INDEX events_actor_id_idx    ON events (actor_id);
