/**
 * Uploaded images. Where they're kept depends on the platform: files in server/data/uploads locally,
 * Workers KV on Cloudflare. Either way they are served by this server at /uploads/<name>.
 */
import { platform } from "./platform.js";

export const LOCAL_URL = /^\/uploads\/[a-z0-9]+\.(webp|jpg|png)$/;

export function saveUpload(buf, ext) {
  return platform().uploads.save(buf, ext);
}

/** Delete an image we stored. Failures are logged, never thrown: the database change already happened. */
export async function removeUpload(url) {
  if (!LOCAL_URL.test(url || "")) return;
  try {
    await platform().uploads.remove(url);
  } catch (e) {
    console.error("Couldn't delete upload", url, e.message);
  }
}
