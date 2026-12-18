import { Router } from "express";
import { z } from "zod";
import { query } from "../db.js";
import { asyncHandler, HttpError } from "../http/errors.js";
import { requireAuth, requireTeam } from "../http/session.js";

// GET /api/uploads?projectId=N. Team only: transcripts and drafts are internal.
export const uploadsRouter = Router();

function parseQuery<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new HttpError(400, "Choose a project.");
  return r.data;
}

uploadsRouter.get(
  "/",
  requireAuth,
  requireTeam,
  asyncHandler(async (req, res) => {
    const q = parseQuery(z.object({ projectId: z.coerce.number().int().positive() }), req.query);
    const rows = await query(
      `SELECT u.id, u.kind, u.title, u.content, u.drafts, u.processed_at, u.created_at, cu.name AS created_by_name
       FROM project_uploads u LEFT JOIN users cu ON cu.id = u.created_by
       WHERE u.project_id = $1 ORDER BY u.created_at DESC LIMIT 100`,
      [q.projectId],
    );
    res.json({ uploads: rows });
  }),
);
