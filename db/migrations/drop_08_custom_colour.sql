-- drop_08_custom_colour.sql
-- Rollback for create_08_custom_colour.sql. Custom hex colours cannot be kept by the
-- older schema, so those projects go back to "indigo". Names are left as they are.

SET search_path = roadmap;

UPDATE projects SET colour = 'indigo' WHERE colour !~ '^[a-z]+$';

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'roadmap.projects'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%colour%'
  LOOP
    EXECUTE format('ALTER TABLE roadmap.projects DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE projects ADD CONSTRAINT projects_colour_check CHECK (colour IN (
  'indigo', 'teal', 'amber', 'rose', 'emerald', 'sky', 'violet', 'orange', 'lime', 'slate'));
