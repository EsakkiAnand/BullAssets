/**
 * Uploaded images. On Vercel (BLOB_READ_WRITE_TOKEN set) they go to Vercel Blob and are served from
 * its CDN; otherwise they are written to DATA_DIR/uploads and served by the Node server at /uploads.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const TYPES = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };
export const BLOB_URL = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/uploads\/[a-z0-9]+\.(webp|jpg|png)$/;
const LOCAL_URL = /^\/uploads\/([a-z0-9]+\.(webp|jpg|png))$/;

const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

export async function saveUpload(buf, ext, uploadsDir) {
  const name = crypto.randomBytes(12).toString("hex") + "." + ext;
  if (useBlob()) {
    const { put } = await import("@vercel/blob");
    const r = await put("uploads/" + name, buf, {
      access: "public", contentType: TYPES[ext], addRandomSuffix: false, cacheControlMaxAge: 30 * 24 * 3600
    });
    return r.url;
  }
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, name), buf);
  return "/uploads/" + name;
}

/** Delete an image we stored. Failures are logged, never thrown: the database change already happened. */
export async function removeUpload(url, uploadsDir) {
  try {
    if (BLOB_URL.test(url || "") && useBlob()) {
      const { del } = await import("@vercel/blob");
      await del(url);
      return;
    }
    const m = LOCAL_URL.exec(url || "");
    if (m) fs.rmSync(path.join(uploadsDir, m[1]), { force: true });
  } catch (e) {
    console.error("Couldn't delete upload", url, e.message);
  }
}
