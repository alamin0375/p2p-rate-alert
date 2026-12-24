// People should get exactly what they can read in this repository.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import { androidFiles, extensionFiles, root } from "../scripts/files.mjs";

/** The files inside a zip as { name: Buffer }, read from its list of contents. An app for Android is a zip too. */
function unzip(data) {
  const files = {};
  const end = data.lastIndexOf("PK\x05\x06", undefined, "latin1");
  let at = data.readUInt32LE(end + 16);
  for (let n = data.readUInt16LE(end + 10); n > 0; n--) {
    const packed = data.readUInt16LE(at + 10) === 8;
    const [size, length, extra, comment, start] = [data.readUInt32LE(at + 20), data.readUInt16LE(at + 28), data.readUInt16LE(at + 30), data.readUInt16LE(at + 32), data.readUInt32LE(at + 42)];
    const name = data.toString("utf8", at + 46, at + 46 + length);
    const from = start + 30 + data.readUInt16LE(start + 26) + data.readUInt16LE(start + 28);
    const content = data.subarray(from, from + size);
    files[name] = packed ? inflateRawSync(content) : content;
    assert.equal(crc32(files[name]), data.readUInt32LE(at + 16), name);
    at += 46 + length + extra + comment;
  }
  return files;
}

test("the extension in download/ is made of the current files (if not: npm run pack)", async () => {
  const packed = unzip(await readFile(join(root, "download", "p2p-rate-alert-extension.zip")));
  const now = Object.fromEntries(Object.entries(await extensionFiles()).map(([path, data]) => [`p2p-rate-alert/${path}`, data]));
  assert.deepEqual(Object.keys(packed).sort(), Object.keys(now).sort());
  for (const [name, data] of Object.entries(now)) assert.ok(data.equals(packed[name]), `${name} is out of date`);
});

// Only the owner of the signing key can build this file, so between two releases it may be older than the
// code. scripts/android-release.sh sets RELEASE, and then it has to be the same.
test("the Android app in download/ has the current pages", async (t) => {
  const app = unzip(await readFile(join(root, "download", "p2p-rate-alert.apk")));
  const now = await androidFiles();
  const packed = Object.keys(app).filter((name) => name.startsWith("assets/")).map((name) => name.slice(7));
  const different = [...new Set([...packed, ...Object.keys(now)])].filter((path) => !now[path] || !app[`assets/${path}`]?.equals(now[path]));
  if (different.length && !process.env.RELEASE) return t.skip(`it is older than the code (${different.join(", ")}), so build a new release before you publish this version`);
  assert.deepEqual(different, []);
});
