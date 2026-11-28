import http from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";
import { createApp } from "./src/app.js";
import { initSocket } from "./src/services/socketService.js";
import { store } from "./src/store/index.js";
import { isNeonConfigured, loadNormalizedStateFromNeon, redactDbError } from "./src/db/neon.js";
import { dbSeedStoreIfEmpty } from "./src/db/repository.js";
import { hashPassword } from "./src/utils/crypto.js";

dotenv.config();

async function ensureHashedDemoPasswords() {
  let updated = false;
  const demoPassword = process.env.DEFAULT_DEMO_PASSWORD || "LeadIQ@2026";
  for (const u of store.users || []) {
    if (!u.password_hash) {
      u.password_hash = await hashPassword(demoPassword);
      updated = true;
    }
  }
  return updated;
}

async function bootstrapNodeServer() {
  if (isNeonConfigured()) {
    try {
      const snapshot = await loadNormalizedStateFromNeon();
      if (snapshot && snapshot.users && snapshot.users.length > 0) {
        store.hydrateFromObject(snapshot);
        if (await ensureHashedDemoPasswords()) {
          await dbSeedStoreIfEmpty(store.serialize());
        }
        console.log("🐘 Hydrated LeadFlow normalized store from Neon Postgres");
      } else {
        if (!store.users || store.users.length === 0) {
          store.initEmpty();
        }
        await ensureHashedDemoPasswords();
        await dbSeedStoreIfEmpty(store.serialize());
        console.log("🐘 Initialized Neon Postgres schema and seeded default tenant");
      }
      store.setPersistenceAdapter({
        skipLocalFs: false,
        save: () => {}
      });
    } catch (err) {
      console.error("[Neon] Startup sync error:", redactDbError(err));
    }
  } else {
    await ensureHashedDemoPasswords();
  }

  const app = createApp();
  const server = http.createServer(app);

  // Initialize Socket.io
  const io = new Server(server, {
    cors: {
      origin: "*",
      methods: ["GET", "POST", "PATCH", "DELETE"]
    }
  });

  initSocket(io);

  const PORT = process.env.PORT || 5000;

  server.listen(PORT, () => {
    console.log(`=================================================`);
    console.log(`🚀 LeadFlow CRM Backend is live on port ${PORT}`);
    console.log(`📡 WebSocket server running with Socket.IO`);
    console.log(`🗄️  Database: ${isNeonConfigured() ? "Neon Postgres" : "Local JSON (data/db.json)"}`);
    console.log(`🔗 API Base: http://localhost:${PORT}/api`);
    console.log(`=================================================`);
  });
}

bootstrapNodeServer();
