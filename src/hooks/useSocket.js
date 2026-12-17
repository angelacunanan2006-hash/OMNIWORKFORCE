import { useEffect, useState } from "react";
import { io } from "socket.io-client";

const SOCKET_URL = typeof window !== "undefined" ? window.location.origin : "";

// Connects once a real JWT exists (after login), disconnects on logout —
// same token used for every REST call also authenticates the socket, via
// the "auth" option Socket.io sends during its handshake (this is what
// sockets/socketAuth.js on the backend verifies before allowing the
// connection at all).
export default function useSocket(token) {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!token) {
      setSocket(null);
      setConnected(false);
      return;
    }

    // The hosted site (Vercel functions) cannot hold a live connection, so on it every attempt fails. A few tries are
    // enough: the notification check in useNotifications takes over whenever `connected` is false.
    const nextSocket = io(SOCKET_URL, { auth: { token }, reconnection: true, reconnectionAttempts: 5 });
    setSocket(nextSocket);

    nextSocket.on("connected", () => setConnected(true));
    nextSocket.on("disconnect", () => setConnected(false));
    nextSocket.on("connect_error", () => setConnected(false));

    return () => {
      nextSocket.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [token]);

  return { socket, connected };
}
