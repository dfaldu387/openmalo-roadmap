-- create_06_notifications.sql
-- Per-user read state for alerts. Alerts themselves are computed from the roadmap,
-- so only "I have read this" is stored. A row is keyed by user and alert key.
-- Matching rollback: drop_06_notifications.sql

SET search_path = roadmap;

CREATE TABLE notification_reads (
  user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_key  text NOT NULL CHECK (length(alert_key) BETWEEN 1 AND 120),
  read_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, alert_key)
);
