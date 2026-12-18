-- create_08_custom_colour.sql
-- Project colours can be any hex value (#rrggbb) as well as the 10 curated names.
-- Existing rows keep their names, so nothing is rewritten.
-- Matching rollback: drop_08_custom_colour.sql

SET search_path = roadmap;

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

ALTER TABLE projects ADD CONSTRAINT projects_colour_check CHECK (
  colour IN ('indigo', 'teal', 'amber', 'rose', 'emerald', 'sky', 'violet', 'orange', 'lime', 'slate')
  OR colour ~ '^#[0-9a-f]{6}$');
