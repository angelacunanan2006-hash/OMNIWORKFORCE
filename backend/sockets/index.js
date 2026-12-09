import { Server } from "socket.io";
import { socketAuth } from "./socketAuth.js";
import { isAllowedOrigin, socketAllowRequest } from "../config/cors.js";

let io;

// Called once from server.js, after the HTTP server is created. Socket.io
// attaches to the same underlying server Express uses — it isn't a
// second server on a second port, just a second protocol (WebSocket)
// layered onto the one already running.
export function initSocket(httpServer) {
  io = new Server(httpServer, {
    allowRequest: socketAllowRequest,
    cors: {
      origin: (origin, callback) => {
        if (!origin || isAllowedOrigin(origin, "")) {
          return callback(null, true);
        }
        return callback(null, false);
      },
    },
  });

  io.use(socketAuth);

  io.on("connection", (socket) => {
    socket.join(`user:${socket.user.id}`);
    if (socket.user.role) {
      socket.join(`role:${socket.user.role}`);
    }

    socket.emit("connected", { user: socket.user });

    socket.on("disconnect", () => {
      // Socket.io removes the socket from its rooms automatically on disconnect.
    });
  });

  return io;
}

export function getIo() {
  if (!io) throw new Error("Socket.io not initialized yet — initSocket() must run first");
  return io;
}

export function broadcast(event, payload) {
  if (io) io.emit(event, payload);
}

export function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}

export function emitToRoles(roles, event, payload) {
  if (!io || !Array.isArray(roles) || roles.length === 0) return;
  let emitter = io;
  for (const role of roles) {
    emitter = emitter.to(`role:${role}`);
  }
  emitter.emit(event, payload);
}
