import { Router } from "express";
import { listAlerts } from "../domain/notifications.js";
import { asyncHandler } from "../http/errors.js";
import { requireAuth } from "../http/session.js";

// GET /api/notifications: the viewer's alerts, computed from what they can see.
export const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await listAlerts(req.viewer!));
  }),
);
