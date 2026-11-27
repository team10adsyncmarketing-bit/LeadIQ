import http from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";
import { createApp } from "./src/app.js";
import { initSocket } from "./src/services/socketService.js";
import { store } from "./src/store/index.js";
import { isNeonConfigured, loadStateFromNeon, enqueueNeonSync } from "./src/db/neon.js";

dotenv.config();

async function bootstrapNodeServer() {
  if (isNeonConfigured()) {
    try {
      const snapshot = await loadStateFromNeon();
      if (snapshot) {
        store.hydrateFromObject(snapshot);
        console.log("🐘 Hydrated LeadFlow store from Neon Postgres");
      } else {
        await enqueueNeonSync(store.serialize());
        console.log("🐘 Initialized Neon Postgres schema and seeded snapshot");
      }
      store.setPersistenceAdapter({
        skipLocalFs: false,
        save: (data) => {
          enqueueNeonSync(data);
        }
      });
    } catch (err) {
      console.error("[Neon] Startup sync error (continuing with local store):", err.message);
    }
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
