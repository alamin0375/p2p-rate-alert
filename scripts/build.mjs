// Packs the web app into dist/files.js, where the server reads it from.
//
//   npm run build
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { read, root } from "./files.mjs";

const dist = join(root, "dist");

// Connected to GitHub, Cloudflare takes every change live by itself. So there it has to pass the tests first:
// if one fails, nothing is published, and the bot goes on with the version it has.
if (process.env.WORKERS_CI) {
  const tests = (await readdir(join(root, "tests"))).filter((name) => name.endsWith(".test.mjs") && name !== "download.test.mjs");
  const { status } = spawnSync(process.execPath, ["--test", "--test-reporter=dot", ...tests.map((name) => join("tests", name))], { cwd: root, stdio: "inherit", env: { ...process.env, WORKERS_CI: "" } });
  if (status !== 0) {
    console.error("A test failed, so this version does not go live.");
    process.exit(1);
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2",
};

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

console.log(`Built the web app (${version})`);
