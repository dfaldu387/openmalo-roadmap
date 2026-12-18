import { z } from "zod";

// One place that reads process.env. Everything else imports `env`.
// Parsing happens once at startup: a bad or missing value stops the process
// with a plain message naming the variable, instead of failing later at random.

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url(),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "must start with postgres://"),
  DATABASE_SCHEMA: z
    .string()
    .regex(/^[a-z_][a-z0-9_]{0,62}$/, "must be a plain lowercase identifier")
    .default("roadmap"),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  SESSION_SECRET: z
    .string()
    .min(32, "must be at least 32 characters; generate with: openssl rand -hex 32"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 90).default(168),
  // "false" (default) trusts only the socket address. Set the number of proxies in front of the API
  // (for example 1) so rate limits and sign-in logs see the real client address.
  TRUST_PROXY: z
    .string()
    .default("false")
    .transform((v, ctx) => {
      if (v === "false") return false as boolean | number;
      if (v === "true") return true as boolean | number;
      if (/^\d{1,2}$/.test(v)) return Number(v) as boolean | number;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'use "false", "true" or a number of proxy hops such as 1' });
      return z.NEVER;
    }),
  SESSION_COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  BUSINESS_TIME_ZONE: z
    .string()
    .refine(isValidTimeZone, "must be a valid IANA time zone, e.g. Asia/Kolkata"),
});

function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export type Env = z.infer<typeof schema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`,
    );
    throw new Error(
      `Invalid configuration. Fix these in .env and restart:\n${lines.join("\n")}`,
    );
  }
  if (result.data.NODE_ENV === "production" && !result.data.SESSION_COOKIE_SECURE) {
    throw new Error(
      "Invalid configuration. SESSION_COOKIE_SECURE must be true when NODE_ENV=production.",
    );
  }
  return result.data;
}

