import "./workerBootstrap.js";
import { DurableObject } from "cloudflare:workers";
import { createApp } from "./app.js";
import { store } from "./store/index.js";
import { setSocketBroadcaster } from "./services/socketService.js";

const app = createApp();

const ENV_KEYS = [
  "NODE_ENV",
  "APP_PUBLIC_URL",
  "FRONTEND_URL",
  "DEFAULT_COUNTRY",
  "DEFAULT_CURRENCY",
  "TIMEZONE",
  "ENCRYPTION_KEY",
  "TOKEN_ENCRYPTION_KEY",
  "META_APP_ID",
  "META_APP_SECRET",
  "META_VERIFY_TOKEN",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_DEVELOPER_TOKEN",
  "LINKEDIN_CLIENT_ID",
  "LINKEDIN_CLIENT_SECRET",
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
  }

  ensureInitialized() {
    if (this.initialized) return;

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
  }

  async fetch(request) {
    this.ensureInitialized();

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
  }
};
