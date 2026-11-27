import React, { createContext, useContext, useEffect, useState } from "react";
import { io } from "socket.io-client";

const SocketContext = createContext();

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
    const socketInstance = io(window.location.origin, {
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

    socketInstance.on("notification:new", (data) => {
      addToast({
        type: "info",
        title: data.title || "Notification",
        message: data.message
      });
    });

    socketInstance.on("lead:created", (lead) => {
      addToast({
        type: "success",
        title: "⚡ Inbound Lead Captured",
        message: `${lead.name} from ${lead.company} via ${lead.source}`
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
