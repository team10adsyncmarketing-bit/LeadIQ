let ioInstance = null;
let customBroadcaster = null;

export function initSocket(io) {
  ioInstance = io;

  io.on("connection", (socket) => {
    console.log(`[Socket.io] Client connected: ${socket.id}`);

    socket.on("disconnect", () => {
      console.log(`[Socket.io] Client disconnected: ${socket.id}`);
    });
  });
}

export function setSocketBroadcaster(fn) {
  customBroadcaster = fn;
}

export function broadcastEvent(event, payload) {
  if (ioInstance) {
    ioInstance.emit(event, payload);
  }
  if (customBroadcaster) {
    customBroadcaster(event, payload);
  }
}
