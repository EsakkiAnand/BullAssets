/**
 * The Bull Assets: website + admin panel server for running locally (or on any Node host).
 *
 *   npm start
 *
 * On Cloudflare the same handler runs as a Worker instead (see worker/index.js and wrangler.jsonc).
 *
 * Settings: see server/src/app.js and server/src/platform-node.js. The database is a SQLite file
 * in server/data, and uploads go to server/data/uploads.
 *   PORT   default 8080
 *   HOST   default 127.0.0.1 (0.0.0.0 when NODE_ENV=production)
 */
import http from "node:http";
import { useNode } from "./src/platform-node.js";
import { handle, getDb } from "./src/app.js";

const config = useNode();

const prod = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT) || 8080;
const host = process.env.HOST || (prod ? "0.0.0.0" : "127.0.0.1");

const db = await getDb();

const server = http.createServer(handle);
server.requestTimeout = 60000;
server.headersTimeout = 20000;
server.listen(port, host, () => {
  console.log(`The Bull Assets server running at http://${host === "0.0.0.0" ? "localhost" : host}:${port}`);
  console.log(`  Website:      /\n  Admin panel:  /admin\n  Database:     ${config.dbUrl.startsWith("file:") ? config.dbUrl.slice(5) : config.dbUrl}`);
});

function shutdown() {
  server.close();
  try { db.close(); } catch { /* already closed */ }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
