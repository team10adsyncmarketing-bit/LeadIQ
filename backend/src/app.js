import express from "express";
import cors from "cors";
import { requestLoggerMiddleware } from "./middleware/requestLogger.js";
import { isAllowedOrigin, securityHeadersMiddleware } from "./utils/securityHeaders.js";
import { checkNeonHealth } from "./db/neon.js";
import authRouter from "./routes/auth.js";
import apiRouter from "./routes/api.js";
import integrationsRouter from "./routes/integrations.js";
import privyrRouter, { publicLeadsRouter } from "./routes/privyrIntegrations.js";
import webhooksRouter from "./routes/webhooks.js";
import v1Router from "./routes/v1.js";
import hubRouter from "./routes/hub.js";
import oauthRouter from "./routes/oauth.js";

/**
 * Create and configure the Express application shared between Node.js and Cloudflare Workers.
 */
export function createApp() {
  const app = express();

  app.use(cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) return callback(null, true);
      const err = new Error("CORS origin rejected");
      err.status = 403;
      return callback(err, false);
    },
    credentials: true
  }));

  // Body Parsers with 1MB safety limits & rawBody capture for webhook HMAC verification
  app.use(express.json({
    limit: "1mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString("utf8");
    }
  }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(requestLoggerMiddleware);
  app.use(securityHeadersMiddleware);

  // Health check endpoint (includes Neon Postgres status when configured)
  app.get("/health", async (_req, res) => {
    const db = await checkNeonHealth();
    res.json({
      status: "healthy",
      platform: "LeadFlow CRM (LeadIQ 2.0)",
      database: db,
      uptime: typeof process !== "undefined" && typeof process.uptime === "function" ? process.uptime() : 0,
      timestamp: new Date().toISOString()
    });
  });

  // Public & Auth Routes
  app.use("/api/public", publicLeadsRouter);
  app.use("/api", authRouter);
  app.use("/api/oauth", oauthRouter);
  app.use("/api/webhooks", webhooksRouter);
  app.use("/api/v1", v1Router);
  app.use("/api/hub", hubRouter);
  app.use("/api/integrations/hub", hubRouter);
  app.use("/api/integrations", privyrRouter);
  app.use("/api/integrations", integrationsRouter);
  app.use("/api", apiRouter);

  // Centralized Error Handler (never expose stack traces in JSON responses)
  app.use((err, req, res, _next) => {
    const status = err?.status || err?.statusCode || (err?.type === "entity.parse.failed" ? 400 : 500);
    console.error(JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      requestId: req?.requestId || null,
      status,
      message: err?.message || "Internal server error"
    }));
    if (res.headersSent) return;
    res.status(status).json({
      success: false,
      error: status >= 500 ? "Internal server error" : (err?.message || "Invalid request"),
      requestId: req?.requestId || null
    });
  });

  return app;
}
