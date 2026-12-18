-- drop_04_platform.sql
-- Rollback for create_04_platform.sql. Removes the platform fields and any
-- client or user history rows, which the older schema cannot hold.

SET search_path = roadmap;

DELETE FROM events WHERE parent_type IN ('client', 'user') OR client_id IS NULL;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_parent_type_check;
ALTER TABLE events ADD CONSTRAINT events_parent_type_check CHECK (
  parent_type IN ('project', 'milestone', 'check', 'release', 'link'));
ALTER TABLE events ALTER COLUMN client_id SET NOT NULL;

DROP INDEX IF EXISTS checks_open_owner_idx;
DROP INDEX IF EXISTS checks_done_by_idx;
ALTER TABLE checks
  DROP CONSTRAINT IF EXISTS checks_start_before_due,
  DROP COLUMN IF EXISTS done_by,
  DROP COLUMN IF EXISTS start_date,
  DROP COLUMN IF EXISTS priority;

DROP INDEX IF EXISTS milestones_owner_idx;
ALTER TABLE milestones DROP COLUMN IF EXISTS owner_id;

DROP TABLE IF EXISTS project_members;
DROP INDEX IF EXISTS projects_manager_idx;
ALTER TABLE projects
  DROP CONSTRAINT IF EXISTS projects_start_before_our,
  DROP COLUMN IF EXISTS client_date,
  DROP COLUMN IF EXISTS our_date,
  DROP COLUMN IF EXISTS start_date,
  DROP COLUMN IF EXISTS project_manager_id;

ALTER TABLE users
  DROP COLUMN IF EXISTS password_changed_at,
  DROP COLUMN IF EXISTS must_change_password;

ALTER TABLE clients
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS logo_url,
  DROP COLUMN IF EXISTS internal_notes,
  DROP COLUMN IF EXISTS description,
  DROP COLUMN IF EXISTS website,
  DROP COLUMN IF EXISTS contact_phone,
  DROP COLUMN IF EXISTS contact_email,
  DROP COLUMN IF EXISTS contact_name;
