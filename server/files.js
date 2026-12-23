// Serves the app's own files, which the build packs into dist/files.js.
import { FILES, VERSION } from "../dist/files.js";

const HEADERS = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' https://telegram.org", // Telegram's own script, loaded only inside Telegram
    "img-src 'self' data:",
    "frame-ancestors 'self' https://web.telegram.org",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; "),
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

export function serveFile(request) {
  const { pathname } = new URL(request.url);
  const [, version, path] = pathname.match(/^\/v\/(\w+)(\/.*)$/) ?? [null, null, pathname];
  const file = FILES[path === "/" ? "/index.html" : path];
  if (!file || !["GET", "HEAD"].includes(request.method)) return new Response("Not found", { status: 404, headers: HEADERS });
  const [type, content, packed] = file;
  const body = packed ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : content;
  const cache = version === VERSION ? "public, max-age=31536000, immutable" : "no-cache";
  return new Response(body, { headers: { ...HEADERS, "content-type": type, "cache-control": cache } });
}
