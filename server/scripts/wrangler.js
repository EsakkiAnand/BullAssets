/** Run the project's Wrangler (Cloudflare's command-line tool) with the given arguments. */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const bin = path.join(path.dirname(require.resolve("wrangler/package.json")), "bin", "wrangler.js");

/** Returns { ok, out } ; with quiet=false the output is shown as it runs. */
export function wrangler(args, { quiet = false } = {}) {
  const r = spawnSync(process.execPath, [bin, ...args], { stdio: quiet ? "pipe" : "inherit", encoding: "utf8", maxBuffer: 64 << 20 });
  return { ok: r.status === 0, out: (r.stdout || "") + (r.stderr || "") };
}

/** "--remote" for the live Cloudflare database (default) or "--local" for `npm run cf:dev`. */
export const where = process.argv.includes("--local") ? "--local" : "--remote";
