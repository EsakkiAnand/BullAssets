/**
 * Vercel serverless function: the API, the admin pages and the homepage.
 * vercel.json rewrites those paths here; every other file is served by Vercel's CDN from public/.
 */
import { handle } from "../server/src/app.js";

export default handle;
