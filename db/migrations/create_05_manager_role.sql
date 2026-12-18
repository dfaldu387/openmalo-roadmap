-- create_05_manager_role.sql
-- Adds the "manager" access level alongside admin, team and client.
-- Matching rollback: drop_05_manager_role.sql

SET search_path = roadmap;

-- Replace whichever CHECK currently limits users.role (found by definition, not name).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'roadmap.users'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE roadmap.users DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'manager', 'team', 'client'));
