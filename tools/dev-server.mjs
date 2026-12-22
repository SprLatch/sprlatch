import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import poolHandler from "../api/pool.js";
import auditHandler from "../api/audit.js";
import lookupHandler from "../api/lookup.js";
import txHandler from "../api/tx.js";

const PUBLIC = path.resolve("public");
const PORT = Number(process.env.PORT || 3000);
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const routes = {
  "/api/pool": poolHandler,
  "/api/audit": auditHandler,
  "/api/lookup": lookupHandler,
  "/api/tx": txHandler,
};

http
  .createServer(async (req, res) => {
    const u = new URL(req.url || "/", `http://localhost:${PORT}`);
    if (routes[u.pathname]) {
      req.query = Object.fromEntries(u.searchParams.entries());
      return routes[u.pathname](req, res);
    }
    const rel = u.pathname === "/" ? "index.html" : u.pathname.replace(/^\/+/, "");
    const full = path.join(PUBLIC, rel);
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.statusCode = 404;
      return res.end("Not found");
    }
    res.setHeader("Content-Type", MIME[path.extname(full)] || "application/octet-stream");
    fs.createReadStream(full).pipe(res);
  })
  .listen(PORT, () => console.log(`SprLatch dev server -> http://localhost:${PORT}`));
