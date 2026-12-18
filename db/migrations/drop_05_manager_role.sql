-- drop_05_manager_role.sql
-- Rollback for create_05_manager_role.sql. Managers become team members first,
-- because the older schema cannot hold the manager role.

SET search_path = roadmap;

UPDATE users SET role = 'team' WHERE role = 'manager';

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
  CHECK (role IN ('admin', 'team', 'client'));
