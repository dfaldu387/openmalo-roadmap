-- create_04_platform.sql
-- Client management, user administration, project ownership and team,
-- task priority and start dates, and history for clients and users.
-- Matching rollback: drop_04_platform.sql

SET search_path = roadmap;

-- Clients: contact details, notes and account status. Archive still uses archived_at.
ALTER TABLE clients
  ADD COLUMN contact_name   text CHECK (contact_name IS NULL OR length(btrim(contact_name)) BETWEEN 1 AND 120),
  ADD COLUMN contact_email  text CHECK (contact_email IS NULL OR contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  ADD COLUMN contact_phone  text CHECK (contact_phone IS NULL OR length(contact_phone) <= 40),
  ADD COLUMN website        text CHECK (website IS NULL OR website ~* '^https?://'),
  ADD COLUMN description    text CHECK (description IS NULL OR length(description) <= 4000),
  ADD COLUMN internal_notes text CHECK (internal_notes IS NULL OR length(internal_notes) <= 4000),
  ADD COLUMN logo_url       text CHECK (logo_url IS NULL OR logo_url ~* '^https?://'),
  ADD COLUMN status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'prospect', 'on_hold'));

-- Users: a forced password change after an admin sets a temporary password.
ALTER TABLE users
  ADD COLUMN must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN password_changed_at  timestamptz;

-- Projects: manager, team and planning dates.
ALTER TABLE projects
  ADD COLUMN project_manager_id bigint REFERENCES users(id),
  ADD COLUMN start_date         date,
  ADD COLUMN our_date           date,
  ADD COLUMN client_date        date,
  ADD CONSTRAINT projects_start_before_our CHECK (
    start_date IS NULL OR our_date IS NULL OR start_date <= our_date);

CREATE INDEX projects_manager_idx ON projects (project_manager_id);

CREATE TABLE project_members (
  project_id  bigint NOT NULL REFERENCES projects(id),
  user_id     bigint NOT NULL REFERENCES users(id),
  added_by    bigint REFERENCES users(id),
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_members_user_idx ON project_members (user_id);

-- Milestones: one owner, optional.
ALTER TABLE milestones
  ADD COLUMN owner_id bigint REFERENCES users(id);
CREATE INDEX milestones_owner_idx ON milestones (owner_id);

-- Checks (the tasks): priority, start date, and who completed them.
ALTER TABLE checks
  ADD COLUMN priority   text NOT NULL DEFAULT 'normal'
                CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  ADD COLUMN start_date date,
  ADD COLUMN done_by    bigint REFERENCES users(id),
  ADD CONSTRAINT checks_start_before_due CHECK (
    start_date IS NULL OR due_date IS NULL OR start_date <= due_date);

-- Existing done checks: the last editor is the best record we have of who completed them.
UPDATE checks SET done_by = updated_by WHERE status = 'done' AND done_by IS NULL;

CREATE INDEX checks_done_by_idx ON checks (done_by);
CREATE INDEX checks_open_owner_idx ON checks (owner_id) WHERE archived_at IS NULL AND status <> 'done';

-- History covers clients and users too. Team-only user events have no client,
-- so client_id becomes optional. Client View scopes by client_id, so these rows
-- never reach a client.
ALTER TABLE events ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_parent_type_check;
ALTER TABLE events ADD CONSTRAINT events_parent_type_check CHECK (
  parent_type IN ('project', 'milestone', 'check', 'release', 'link', 'client', 'user'));
