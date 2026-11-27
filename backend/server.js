import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import dotenv from "dotenv";
import apiRouter from "./src/routes/api.js";
import integrationsRouter from "./src/routes/integrations.js";
import webhooksRouter from "./src/routes/webhooks.js";
import v1Router from "./src/routes/v1.js";
import hubRouter from "./src/routes/hub.js";
import oauthRouter from "./src/routes/oauth.js";
import { initSocket } from "./src/services/socketService.js";

dotenv.config();

const app = express();
const server = http.createServer(app);

// CORS configuration for both Express and Socket.IO
const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173",
  "http://localhost:5000"
];

app.use(cors({
  origin: (origin, callback) => {
    // allow requests with no origin (like mobile apps, curl, postman)
    if (!origin) return callback(null, true);
    return callback(null, true);
  },
  credentials: true
}));

// Body Parsers with 1MB safety limits for Cloudflare Workers compatibility
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Initialize Socket.io
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PATCH", "DELETE"]
  }
});

initSocket(io);

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    platform: "LeadFlow CRM (LeadIQ 2.0)",
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

// API Routes
app.use("/api/oauth", oauthRouter);
app.use("/api/webhooks", webhooksRouter);
app.use("/api/v1", v1Router);
app.use("/api/hub", hubRouter);
app.use("/api/integrations/hub", hubRouter);
app.use("/api/integrations", integrationsRouter);
app.use("/api", apiRouter);

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`=================================================`);
  console.log(`🚀 LeadFlow CRM Backend is live on port ${PORT}`);
  console.log(`📡 WebSocket server running with Socket.IO`);
  console.log(`🔗 API Base: http://localhost:${PORT}/api`);
  console.log(`=================================================`);
});
