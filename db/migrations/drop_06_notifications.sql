-- drop_06_notifications.sql
-- Rollback for create_06_notifications.sql. Removes stored read state only;
-- alerts are computed, so nothing else depends on this table.

SET search_path = roadmap;

DROP TABLE IF EXISTS notification_reads;
