import express from "express";
import { env } from "./config/index.js";
import { errorHandler } from "./http/errors.js";
import { securityHeaders } from "./http/security.js";
import { loadViewer } from "./http/session.js";
import { authRouter } from "./routes/auth.js";
import { roadmapRouter } from "./routes/roadmap.js";
import { notificationsRouter } from "./routes/notifications.js";
import { uploadsRouter } from "./routes/uploads.js";
import { clientsRouter, searchRouter, tasksRouter, usersRouter } from "./routes/platform.js";

// Builds the Express app without listening, so tests can mount it with Supertest.
export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(securityHeaders);
  app.use(express.json({ limit: "256kb" }));
  app.use(loadViewer);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/roadmap", roadmapRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/clients", clientsRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/tasks", tasksRouter);
  app.use("/api/search", searchRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found." });
  });
  app.use(errorHandler);

  return app;
}
