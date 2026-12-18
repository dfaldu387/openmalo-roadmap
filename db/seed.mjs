// Development seed data. NEVER run against production.
//
//   node db/seed.mjs            seed an empty roadmap schema
//
// Refuses to run when NODE_ENV=production, and does nothing if users already
// exist. To reset: `npm run db:drop -- --yes`, then `npm run db:create`, then
// `npm run db:seed`.
//
// The passwords below are published in the README for local use only.
// Change them, or never seed, anywhere the data matters.

import pg from "pg";
import argon2 from "argon2";

if (process.env.NODE_ENV === "production") {
  console.error("[seed] refusing to seed: NODE_ENV=production.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("[seed] DATABASE_URL is not set.");
  process.exit(1);
}

const DEV_PASSWORD = "DevOnly-OpenMalo-2026!";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

async function one(sql, params) {
  const { rows } = await client.query(sql, params);
  return rows[0];
}

try {
  await client.query("SET search_path = roadmap");
  const { count } = await one("SELECT count(*)::int AS count FROM users");
  if (count > 0) {
    console.log("[seed] users already exist; nothing seeded. See db/seed.mjs for how to reset.");
    process.exit(0);
  }

  const hash = await argon2.hash(DEV_PASSWORD, { type: argon2.argon2id });

  await client.query("BEGIN");

  // Clients
  const acme = await one(
    "INSERT INTO clients (name, slug) VALUES ('Acme Demo Co', 'acme-demo') RETURNING id",
  );
  const bluebird = await one(
    "INSERT INTO clients (name, slug) VALUES ('Bluebird Demo Ltd', 'bluebird-demo') RETURNING id",
  );

  // Users. The admin is created first so later rows can point at it.
  const admin = await one(
    `INSERT INTO users (email, name, password_hash, role)
     VALUES ('admin@roadmap.test', 'Ada Admin', $1, 'admin') RETURNING id`,
    [hash],
  );
  const tom = await one(
    `INSERT INTO users (email, name, password_hash, role, created_by)
     VALUES ('team@roadmap.test', 'Tom Team', $1, 'team', $2) RETURNING id`,
    [hash, admin.id],
  );
  const tomId = tom.id;
  const clientUser = await one(
    `INSERT INTO users (email, name, password_hash, role, client_id, created_by)
     VALUES ('client@acme.test', 'Chris Client', $1, 'client', $2, $3) RETURNING id`,
    [hash, acme.id, admin.id],
  );

  // Projects
  const web = await one(
    `INSERT INTO projects (client_id, code, name, subtitle, colour, description, position, created_by)
     VALUES ($1, 'WEB', 'Website relaunch', 'Marketing site and sign-up flow', 'teal',
             'Rebuild the public site on the new design system.', 1, $2)
     RETURNING id`,
    [acme.id, admin.id],
  );
  const data = await one(
    `INSERT INTO projects (client_id, code, name, subtitle, colour, description, position, created_by)
     VALUES ($1, 'DATA', 'Data platform migration', 'Move reporting to the new warehouse', 'amber',
             'Map the legacy reporting tables and move them to the new warehouse.', 1, $2)
     RETURNING id`,
    [bluebird.id, admin.id],
  );

  // Milestones
  const design = await one(
    `INSERT INTO milestones (project_id, name, description, start_date, our_date, client_date, position, created_by)
     VALUES ($1, 'Design approved', 'Layouts and copy signed off.', '2026-12-01', '2026-12-18', '2026-12-15', 1, $2)
     RETURNING id`,
    [web.id, admin.id],
  );
  const launch = await one(
    `INSERT INTO milestones (project_id, name, description, start_date, our_date, client_date,
                             warning_kind, warning_text, position, created_by)
     VALUES ($1, 'Launch to production', 'Site live on the production domain.', '2026-12-19',
             '2027-01-22', '2027-01-15', 'risk', 'DNS access is still pending from the client IT team.', 2, $2)
     RETURNING id`,
    [web.id, admin.id],
  );
  const inventory = await one(
    `INSERT INTO milestones (project_id, name, description, start_date, our_date, client_date, position, created_by)
     VALUES ($1, 'Source systems mapped', 'Every legacy table has an owner and a target.', '2026-12-01',
             '2026-12-20', '2026-12-18', 1, $2)
     RETURNING id`,
    [data.id, admin.id],
  );

  // Checks
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, owner_id, status_since, done_at,
                         proof_url, position, created_by)
     VALUES ($1, 'Homepage layout signed off', 'done', $2, '2026-12-10', '2026-12-10',
             'https://example.test/reviews/homepage', 1, $3)`,
    [design.id, tomId, admin.id],
  );
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, owner_id, current_state, note_internal,
                         status_since, position, created_by)
     VALUES ($1, 'Mobile navigation reviewed', 'in_progress', $2, 'Two layouts left to test',
             'Test on the older Android device first.', '2026-12-11', 2, $3)`,
    [design.id, tomId, admin.id],
  );
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, note_for_client, status_since, position, created_by)
     VALUES ($1, 'Final brand copy received', 'needs_client',
             'Please send the final copy for the About page by Friday.', '2026-12-10', 3, $2)`,
    [design.id, admin.id],
  );
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, owner_id, current_state, note_for_client,
                         status_since, position, created_by)
     VALUES ($1, 'Production DNS access', 'blocked', $2, 'Waiting for DNS credentials',
             'We need DNS access for the production domain to go live on time.', '2026-12-12', 1, $3)`,
    [launch.id, tomId, admin.id],
  );
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, free_to_pick, window_days, status_since, position, created_by)
     VALUES ($1, 'Load test on staging', 'not_started', true, 3, '2026-12-14', 1, $2)`,
    [inventory.id, admin.id],
  );
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, owner_id, due_date, status_since, done_at,
                         proof_note, position, created_by)
     VALUES ($1, 'Legacy table inventory', 'done', $2, '2026-12-09', '2026-12-09', '2026-12-09',
             'Inventory report delivered 12/09/2026.', 2, $3)`,
    [inventory.id, tomId, admin.id],
  );

  // Hidden REQ project and one new client request, so the Requests tab has content.
  const req = await one(
    `INSERT INTO projects (client_id, code, name, subtitle, colour, is_system, position, created_by)
     VALUES ($1, 'REQ', 'Client Requests', 'Items the client has asked for', 'slate', true, 99, $2)
     RETURNING id`,
    [acme.id, admin.id],
  );
  const reqMilestone = await one(
    `INSERT INTO milestones (project_id, name, description, position, created_by)
     VALUES ($1, 'Requests From The Client', 'Requests waiting for the team to accept or decline.', 1, $2)
     RETURNING id`,
    [req.id, admin.id],
  );
  await client.query(
    `INSERT INTO checks (milestone_id, text, status, request_state, request_details, request_by_name,
                         requested_by_id, request_project_id, request_wanted_by, request_priority,
                         status_since, position, created_by)
     VALUES ($1, 'Add a case study page', 'not_started', 'new',
             'A short page with two customer stories, linked from the homepage.', 'Chris Client',
             $2, $3, '2027-02-01', 'normal', '2026-12-13', 1, $2)`,
    [reqMilestone.id, clientUser.id, web.id],
  );

  // One release, so the Releases tab has content.
  await client.query(
    `INSERT INTO releases (client_id, released_at, title, type, environment, project_id,
                           released_by, status, note, created_by)
     VALUES ($1, '2026-12-12 15:00:00+05:30', 'Homepage design preview', 'feature', 'staging', $2,
             ARRAY[$3]::bigint[], 'live', 'Shared with the client for review.', $3)`,
    [acme.id, web.id, admin.id],
  );

  await client.query("COMMIT");

  console.log("[seed] done. Demo accounts (password for all: " + DEV_PASSWORD + "):");
  console.log("  admin   admin@roadmap.test   (Ada Admin)");
  console.log("  team    team@roadmap.test    (Tom Team)");
  console.log("  client  client@acme.test     (Chris Client, Acme Demo Co only)");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(`[seed] failed and was rolled back: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
