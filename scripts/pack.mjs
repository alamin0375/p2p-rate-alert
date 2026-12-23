// Packs the Chrome extension into download/, where people get it from.
//
//   npm run pack
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { extensionFiles, root } from "./files.mjs";
import { zip } from "./zip.mjs";

const files = await extensionFiles();
const target = join(root, "download", "p2p-rate-alert-extension.zip");
await mkdir(join(root, "download"), { recursive: true });
await writeFile(target, zip(Object.fromEntries(Object.entries(files).map(([path, data]) => [`p2p-rate-alert/${path}`, data]))));
console.log(`Packed ${Object.keys(files).length} files into ${target}`);
