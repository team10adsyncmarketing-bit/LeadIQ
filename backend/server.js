import http from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";
import { createApp } from "./src/app.js";
import { initSocket } from "./src/services/socketService.js";

dotenv.config();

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
  console.log(`🔗 API Base: http://localhost:${PORT}/api`);
  console.log(`=================================================`);
});
