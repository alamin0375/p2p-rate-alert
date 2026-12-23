// Puts everything together:
//   dist/files.js                     the web app, packed for the server
//   dist/p2p-rate-alert-extension.zip the Chrome extension
//
//   node scripts/build.mjs
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zip } from "./zip.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "dist");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2",
};

/** All files in these folders as { "app/app.js": Buffer }. */
async function read(...folders) {
  const found = {};
  for (const folder of folders) {
    for (const entry of (await readdir(join(root, folder), { recursive: true, withFileTypes: true })).filter((e) => e.isFile())) {
      const path = join(entry.parentPath, entry.name);
      found[relative(root, path).split(sep).join("/")] = await readFile(path);
    }
  }
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// The web app. Its files live under an address that changes with their content, so
// phones can keep them forever and still get every update at once.
const app = await read("app", "shared");
const hash = createHash("sha256");
for (const [path, data] of Object.entries(app)) hash.update(path).update(data);
const version = hash.digest("hex").slice(0, 10);

const files = {};
for (const [path, data] of Object.entries(app)) {
  const type = TYPES[extname(path)];
  if (!type) throw new Error(`Unknown kind of file: ${path}`);
  const name = path.startsWith("app/web/") ? path.slice("app/web".length) : `/${path}`;
  const packed = /image|font/.test(type);
  files[name] = packed ? [type, data.toString("base64"), "base64"] : [type, data.toString().replaceAll("{{v}}", `/v/${version}`)];
}
const modules = Object.keys(files).filter((name) => /^\/(app|shared)\/.*\.js$/.test(name) && name !== "/app/setup.js");
const preload = modules.map((name) => `<link rel="modulepreload" href="/v/${version}${name}">`).join("\n");
files["/index.html"][1] = files["/index.html"][1].replace("{{preload}}", preload);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await writeFile(join(dist, "files.js"), `export const VERSION = ${JSON.stringify(version)};\nexport const FILES = ${JSON.stringify(files, null, 1)};\n`);

// The extension: the same folders, without the parts only the server needs.
const extension = { ...(await read("app", "extension", "shared")) };
for (const name of ["manifest.json", "LICENSE"]) extension[name] = await readFile(join(root, name));
const packed = Object.entries(extension).filter(([path]) => !path.startsWith("app/web"));
await writeFile(join(dist, "p2p-rate-alert-extension.zip"), zip(Object.fromEntries(packed.map(([path, data]) => [`p2p-rate-alert/${path}`, data]))));

console.log(`Built the web app (${version}) and dist/p2p-rate-alert-extension.zip`);
