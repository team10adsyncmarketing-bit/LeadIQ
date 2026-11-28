import "./workerBootstrap.js";
import { DurableObject } from "cloudflare:workers";
import { createApp } from "./app.js";
import { store } from "./store/index.js";
import { setSocketBroadcaster } from "./services/socketService.js";
import { processQueuedWebhookEvent, runScheduledMaintenance } from "./services/providerSyncService.js";
import { isNeonConfigured, loadNormalizedStateFromNeon, redactDbError } from "./db/neon.js";
import { dbSeedStoreIfEmpty } from "./db/repository.js";
import { hashPassword } from "./utils/crypto.js";

const app = createApp();

const ENV_KEYS = [
  "NODE_ENV",
  "DATABASE_URL",
  "APP_PUBLIC_URL",
  "FRONTEND_URL",
  "DEFAULT_COUNTRY",
  "DEFAULT_CURRENCY",
  "TIMEZONE",
  "DEFAULT_DEMO_PASSWORD",
  "JWT_SECRET",
  "SESSION_SECRET",
  "ENCRYPTION_KEY",
  "TOKEN_ENCRYPTION_KEY",
  "INTEGRATION_ENCRYPTION_KEY",
  "OAUTH_STATE_SECRET",
  "META_APP_ID",
  "META_APP_SECRET",
  "META_VERIFY_TOKEN",
  "META_WEBHOOK_VERIFY_TOKEN",
  "META_APP_REDIRECT_URI",
  "WHATSAPP_APP_ID",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_REDIRECT_URI",
  "GOOGLE_LOGIN_REDIRECT_URI",
  "GOOGLE_DEVELOPER_TOKEN",
  "GOOGLE_ADS_DEVELOPER_TOKEN",
  "LINKEDIN_CLIENT_ID",
  "LINKEDIN_CLIENT_SECRET",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "INDIAMART_GLUSR_MOBILE",
  "INDIAMART_CRM_KEY",
  "JUSTDIAL_API_KEY",
  "EXOTEL_API_KEY",
  "EXOTEL_API_TOKEN",
  "EXOTEL_SUBDOMAIN"
];

export class LeadFlowBackendDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.initialized = false;
    this.initPromise = null;
  }

  async ensureInitialized() {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (typeof process !== "undefined" && process.env && this.env) {
        for (const key of ENV_KEYS) {
          if (this.env[key] !== undefined && this.env[key] !== "") {
            process.env[key] = String(this.env[key]);
          }
        }
      }

      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
      );

      store.setPersistenceAdapter({
        save: (data) => {
          this.ctx.storage.sql.exec(
            "INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)",
            "db_json",
            JSON.stringify(data)
          );
        }
      });

      const ensureDemoHashes = async () => {
        let updated = false;
        const demoPass = process.env.DEFAULT_DEMO_PASSWORD || "LeadIQ@2026";
        for (const u of store.users || []) {
          if (!u.password_hash) {
            u.password_hash = await hashPassword(demoPass);
            updated = true;
          }
        }
        return updated;
      };

      let hydratedFromNeon = false;
      if (isNeonConfigured()) {
        try {
          const neonSnapshot = await loadNormalizedStateFromNeon();
          if (neonSnapshot && neonSnapshot.users && neonSnapshot.users.length > 0) {
            store.hydrateFromObject(neonSnapshot);
            if (await ensureDemoHashes()) {
              this.ctx.waitUntil(dbSeedStoreIfEmpty(store.serialize()));
            }
            hydratedFromNeon = true;
          }
        } catch (err) {
          console.error("[DO] Failed loading normalized state from Neon, falling back to DO SQLite:", redactDbError(err));
        }
      }

      if (!hydratedFromNeon) {
        const rows = this.ctx.storage.sql
          .exec("SELECT value FROM kv WHERE key = ?", "db_json")
          .toArray();

        if (rows.length > 0 && rows[0].value) {
          try {
            store.hydrateFromObject(JSON.parse(rows[0].value));
          } catch (err) {
            console.error("[DO] Failed to parse stored db_json, resetting:", err);
            store.initEmpty();
          }
        } else {
          store.initEmpty();
        }

        await ensureDemoHashes();
        if (isNeonConfigured()) {
          this.ctx.waitUntil(dbSeedStoreIfEmpty(store.serialize()));
        }
      }

      setSocketBroadcaster((event, payload) => {
        const msg = JSON.stringify({ event, payload });
        for (const ws of this.ctx.getWebSockets()) {
          try {
            ws.send(msg);
          } catch {
            // Ignore closed or broken WebSocket connections
          }
        }
      });

      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  async fetch(request) {
    await this.ensureInitialized();
    globalThis.__CLOUDFLARE_QUEUE__ = this.env.INTEGRATION_QUEUE || null;
    globalThis.__CLOUDFLARE_EXEC_CTX__ = this.ctx;

    const url = new URL(request.url);

    // Internal Queue consumer endpoint
    if (url.pathname === "/__internal/queue" && request.method === "POST") {
      const { eventId } = await request.json();
      const outcome = await processQueuedWebhookEvent(eventId);
      return new Response(JSON.stringify(outcome), {
        status: outcome.ok ? 200 : 500,
        headers: { "Content-Type": "application/json" }
      });
    }

    // Internal Cron Trigger endpoint
    if (url.pathname === "/__internal/cron" && request.method === "POST") {
      const summary = await runScheduledMaintenance();
      return new Response(JSON.stringify({ success: true, summary }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    const upgrade = request.headers.get("Upgrade");
    if (upgrade && upgrade.toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return app.handleRequest(request);
  }

  webSocketMessage(ws, message) {
    if (message === "ping") {
      try {
        ws.send("pong");
      } catch {
        // Ignore
      }
    }
  }

  webSocketClose(ws, code, reason) {
    try {
      const safeCode = (typeof code === "number" && code >= 1000 && code !== 1005 && code !== 1006 && code !== 1015)
        ? code
        : 1000;
      ws.close(safeCode, reason || "Normal closure");
    } catch {
      // Ignore
    }
  }

  webSocketError(ws) {
    try {
      ws.close(1011, "WebSocket error");
    } catch {
      // Ignore
    }
  }
}

export default {
  async fetch(request, env) {
    const id = env.BACKEND_DO.idFromName("global");
    const stub = env.BACKEND_DO.get(id);
    return stub.fetch(request);
  },

  async queue(batch, env) {
    const id = env.BACKEND_DO.idFromName("global");
    const stub = env.BACKEND_DO.get(id);
    for (const msg of batch.messages) {
      const eventId = msg.body?.eventId;
      if (!eventId) {
        msg.ack();
        continue;
      }
      const res = await stub.fetch("https://do/__internal/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId })
      });
      if (res.ok) msg.ack();
      else msg.retry();
    }
  },

  async scheduled(_event, env, ctx) {
    const id = env.BACKEND_DO.idFromName("global");
    const stub = env.BACKEND_DO.get(id);
    ctx.waitUntil(
      stub.fetch("https://do/__internal/cron", { method: "POST" })
    );
  }
};
