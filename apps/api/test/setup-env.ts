// Runs before every test file, so config/index.ts parses these values, not the
// developer's .env. Tests only ever touch a database whose name ends in _test.

const DEFAULT_TEST_DB = "postgres://postgres@127.0.0.1:5432/openmalo_roadmap_test";

process.env.NODE_ENV = "test";
process.env.API_PORT = "4999";
process.env.WEB_ORIGIN = "http://localhost:5174";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DB;
process.env.DATABASE_SCHEMA = "roadmap";
process.env.DATABASE_POOL_MAX = "5";
process.env.SESSION_SECRET = "test-secret-".padEnd(40, "x");
process.env.SESSION_TTL_HOURS = "24";
process.env.SESSION_COOKIE_SECURE = "false";
process.env.BUSINESS_TIME_ZONE = "Asia/Kolkata";

const dbName = new URL(process.env.DATABASE_URL).pathname.replace(/^\//, "");
if (!dbName.endsWith("_test")) {
  throw new Error(`Refusing to run tests against "${dbName}": the database name must end in _test.`);
}
