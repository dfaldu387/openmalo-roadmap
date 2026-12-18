import { Router } from "express";
import { applyWrite } from "../domain/writes.js";
import { asyncHandler } from "../http/errors.js";
import { requireAuth, requireSameOrigin } from "../http/session.js";

// POST /api/roadmap. One endpoint, one action per request, each in a transaction.
export const writeRouter = Router();

writeRouter.post(
  "/",
  requireSameOrigin,
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await applyWrite(req.viewer!, req.body);
    res.json({ ok: true, ...result });
  }),
);
