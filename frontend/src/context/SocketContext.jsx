import React, { createContext, useContext, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { getWebSocketUrl } from "../lib/api.js";

const SocketContext = createContext();

function createNativeSocketClient(wsUrl, onStatusChange) {
  const listeners = new Map();
  let ws = null;
  let closedByUser = false;
  let reconnectTimer = null;
  let pingTimer = null;
  let attempt = 0;

  const emitLocal = (event, payload) => {
    const callbacks = listeners.get(event);
    if (!callbacks) return;
    for (const cb of callbacks) {
      try {
        cb(payload);
      } catch (err) {
        console.error(`[Socket] Listener error for ${event}:`, err);
      }
    }
  };

  const connect = () => {
    if (closedByUser) return;
    ws = new WebSocket(wsUrl);

    ws.addEventListener("open", () => {
      attempt = 0;
      console.log("[Socket] Connected to LeadFlow real-time hub");
      onStatusChange(true);
      emitLocal("connect");
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send("ping");
        }
      }, 25000);
    });

    ws.addEventListener("message", (evt) => {
      if (evt.data === "pong") return;
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed && parsed.event) {
          emitLocal(parsed.event, parsed.payload);
        }
      } catch {
        // Ignore non-JSON messages
      }
    });

    ws.addEventListener("close", () => {
      if (pingTimer) clearInterval(pingTimer);
      onStatusChange(false);
      emitLocal("disconnect");
      if (!closedByUser) {
        const delay = Math.min(1000 * Math.pow(2, attempt), 15000);
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      }
    });

    ws.addEventListener("error", () => {
      try {
        ws.close();
      } catch {
        // Ignore
      }
    });
  };

  connect();

  return {
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
    },
    off(event, cb) {
      if (!cb) {
        listeners.delete(event);
        return;
      }
      const set = listeners.get(event);
      if (set) set.delete(cb);
    },
    disconnect() {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    }
  };
}

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [toasts, setToasts] = useState([]);

  const addToast = (toast) => {
    const id = Date.now() + Math.random();
    setToasts(prev => [{ id, ...toast }, ...prev].slice(0, 5));
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 6000);
  };

  const removeToast = (id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  useEffect(() => {
    const nativeWsUrl = getWebSocketUrl();
    let socketInstance;

    if (nativeWsUrl) {
      socketInstance = createNativeSocketClient(nativeWsUrl, setIsConnected);
    } else {
      socketInstance = io(window.location.origin, {
        transports: ["websocket", "polling"]
      });

      socketInstance.on("connect", () => {
        console.log("[Socket] Connected to LeadFlow real-time hub");
        setIsConnected(true);
      });

      socketInstance.on("disconnect", () => {
        console.log("[Socket] Disconnected");
        setIsConnected(false);
      });
    }

    socketInstance.on("notification:new", (data) => {
      addToast({
        type: "info",
        title: data?.title || "Notification",
        message: data?.message
      });
    });

    socketInstance.on("lead:created", (lead) => {
      addToast({
        type: "success",
        title: "⚡ Inbound Lead Captured",
        message: `${lead?.name || "New Lead"} from ${lead?.company || "Unknown"} via ${lead?.source || "Inbound"}`
      });
    });

    setSocket(socketInstance);

    return () => {
      socketInstance.disconnect();
    };
  }, []);

  return (
    <SocketContext.Provider value={{ socket, isConnected, toasts, removeToast, addToast }}>
      {children}

      {/* Floating Toast Container */}
      <div style={{
        position: "fixed",
        bottom: "24px",
        right: "24px",
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        maxWidth: "380px",
        pointerEvents: "none"
      }}>
        {toasts.map(toast => (
          <div
            key={toast.id}
            style={{
              pointerEvents: "auto",
              background: "rgba(22, 29, 49, 0.95)",
              border: "1px solid rgba(99, 102, 241, 0.4)",
              borderRadius: "12px",
              padding: "14px 18px",
              boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.6), 0 0 15px rgba(99, 102, 241, 0.2)",
              backdropFilter: "blur(12px)",
              color: "#fff",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "12px",
              animation: "slideLeft 0.25s ease-out"
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: "14px", color: "#818cf8", marginBottom: "3px" }}>
                {toast.title}
              </div>
              <div style={{ fontSize: "12.5px", color: "#cbd5e1", lineHeight: 1.4 }}>
                {toast.message}
              </div>
            </div>
            <button
              onClick={() => removeToast(toast.id)}
              style={{
                background: "transparent",
                border: "none",
                color: "#64748b",
                cursor: "pointer",
                padding: "2px",
                fontSize: "14px"
              }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </SocketContext.Provider>
  );
};

export const useSocket = () => useContext(SocketContext);
