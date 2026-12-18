-- create_01_identity.sql
-- Schema, migration ledger, clients, users, sessions.
-- Matching rollback: drop_01_identity.sql

CREATE SCHEMA IF NOT EXISTS roadmap;
SET search_path = roadmap;

CREATE TABLE schema_migrations (
  name        text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE clients (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  archived_at  timestamptz,
  created_by   bigint,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   bigint,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email          text NOT NULL UNIQUE
                   CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  name           text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  password_hash  text NOT NULL,
  role           text NOT NULL CHECK (role IN ('admin', 'team', 'client')),
  -- A client user belongs to exactly one client. Other roles must not.
  client_id      bigint REFERENCES clients(id),
  CONSTRAINT users_client_scope CHECK ((role = 'client') = (client_id IS NOT NULL)),
  archived_at    timestamptz,
  created_by     bigint REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     bigint REFERENCES users(id),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- clients.created_by / updated_by point at users, which did not exist yet.
ALTER TABLE clients
  ADD CONSTRAINT clients_created_by_fk FOREIGN KEY (created_by) REFERENCES users(id),
  ADD CONSTRAINT clients_updated_by_fk FOREIGN KEY (updated_by) REFERENCES users(id);

CREATE INDEX clients_created_by_idx ON clients (created_by);
CREATE INDEX clients_updated_by_idx ON clients (updated_by);
CREATE INDEX users_client_id_idx    ON users (client_id);
CREATE INDEX users_created_by_idx   ON users (created_by);
CREATE INDEX users_updated_by_idx   ON users (updated_by);

-- Server-side sessions. The cookie carries a random token; only its SHA-256
-- hash is stored, so a leaked table cannot be replayed as cookies.
-- Not a business table, so it has no audit columns.
CREATE TABLE sessions (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash    text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  user_id       bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  CONSTRAINT sessions_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);
