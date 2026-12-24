import http from "http";

// The desktop app's webview: macOS/Linux build, Windows build, dev server.
const ALLOWED_ORIGINS = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
  "http://localhost:1420",
]);

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(body ? JSON.stringify(body) : undefined);
}

/** Serves GET /health and nothing else. Listen on 127.0.0.1 only. */
export function createHealthServer({ isTelegramConnected }) {
  return http.createServer((req, res) => {
    // A page that rebinds its own domain to 127.0.0.1 still sends its own Host.
    // The desktop app's own check sends 127.0.0.1 without a port.
    const [, name, port] = /^(127\.0\.0\.1|localhost)(?::(\d+))?$/.exec(req.headers.host) || [];
    if (!name || (port && Number(port) !== req.socket.localPort))
      return send(res, 403, { error: "Forbidden" });

    const origin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (origin !== undefined) {
      if (!ALLOWED_ORIGINS.has(origin)) return send(res, 403, { error: "Forbidden" });
      res.setHeader("Access-Control-Allow-Origin", origin);
    }

    if (req.url !== "/health") return send(res, 404, { error: "Not found" });
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET");
      if (req.headers["access-control-request-private-network"] === "true")
        res.setHeader("Access-Control-Allow-Private-Network", "true");
      return send(res, 204);
    }
    if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
    send(res, 200, { status: "running", telegram_connected: isTelegramConnected() });
  });
}
