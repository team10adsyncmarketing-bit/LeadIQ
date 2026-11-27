import express from "express";
import cors from "cors";
import { resolveAuthContext } from "./middleware/auth.js";
import { checkNeonHealth } from "./db/neon.js";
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
    origin: (_origin, callback) => callback(null, true),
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
  app.use(resolveAuthContext);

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

  // API Routes
  app.use("/api/public", publicLeadsRouter);
  app.use("/api/oauth", oauthRouter);
  app.use("/api/webhooks", webhooksRouter);
  app.use("/api/v1", v1Router);
  app.use("/api/hub", hubRouter);
  app.use("/api/integrations/hub", hubRouter);
  app.use("/api/integrations", privyrRouter);
  app.use("/api/integrations", integrationsRouter);
  app.use("/api", apiRouter);

  return app;
}
