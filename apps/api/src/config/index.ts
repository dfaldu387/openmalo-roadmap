import { parseEnv, type Env } from "./env.js";

// The one validated configuration object the app uses. Kept out of env.ts so
// the parser can be tested without touching the real process environment.
export const env: Env = parseEnv(process.env);
