// Reads the project's files for the scripts that pack them.
import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));

/** All files in these folders as { "app/app.js": Buffer }. */
export async function read(...folders) {
  const found = {};
  for (const folder of folders) {
    for (const entry of (await readdir(join(root, folder), { recursive: true, withFileTypes: true })).filter((e) => e.isFile())) {
      const path = join(entry.parentPath, entry.name);
      found[relative(root, path).split(sep).join("/")] = await readFile(path);
    }
  }
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** What the extension consists of: the project without the parts only the server needs. */
export async function extensionFiles() {
  const files = await read("app", "device", "extension", "shared");
  for (const path of Object.keys(files)) if (path.startsWith("app/web")) delete files[path];
  for (const name of ["manifest.json", "LICENSE"]) files[name] = await readFile(join(root, name));
  return files;
}

/** The pages inside the Android app. android/app/build.gradle copies the same ones. */
export async function androidFiles() {
  const files = await read("app", "device", "shared", "android/web");
  for (const path of Object.keys(files)) if (/^app\/(web\/|web\.js|push\.js|setup\.js)/.test(path)) delete files[path];
  files.LICENSE = await readFile(join(root, "LICENSE"));
  return files;
}
