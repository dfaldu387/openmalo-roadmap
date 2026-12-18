import type { NextFunction, Request, Response } from "express";
import type { ZodError } from "zod";

/** An error with a status and a message that is safe to show the user. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new HttpError(404, "That item was not found. It may have been removed.");
export const forbidden = (message = "You do not have access to do that.") => new HttpError(403, message);

export function firstZodMessage(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Some of the details are not valid.";
  const field = issue.path.join(".");
  return field ? `${field}: ${issue.message}` : issue.message;
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

/**
 * Last middleware. Turns every failure into JSON with a plain message. Database
 * details never reach the client. A missing table means migrations have not run.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Body parser errors carry their own status. Answer them in our plain JSON shape.
  const parserType = (err as { type?: string } | null)?.type;
  if (parserType === "entity.parse.failed") {
    res.status(400).json({ error: "The request was not valid JSON. Refresh the page and try again." });
    return;
  }
  if (parserType === "entity.too.large") {
    res.status(413).json({ error: "That request is too large. Shorten the text and try again." });
    return;
  }
  const code = (err as { code?: string } | null)?.code;
  if (code === "42P01") {
    res
      .status(503)
      .json({ error: "The roadmap tables are missing. Run npm run db:create, then try again." });
    return;
  }
  if (code === "23505") {
    res.status(409).json({ error: "That value is already in use. Choose a different one." });
    return;
  }
  if (code === "23514" || code === "23502" || code === "22P02") {
    res.status(400).json({ error: "Some of the details are not valid. Check the highlighted fields." });
    return;
  }
  console.error("[api] unexpected error:", err);
  res.status(500).json({ error: "Something went wrong on the server. Try again in a moment." });
}
