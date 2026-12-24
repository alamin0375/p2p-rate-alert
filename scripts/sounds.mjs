// Turns the alert sounds of app/sounds.js into files, because Android plays them while the app is closed.
//
//   npm run sounds
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SOUNDS } from "../app/sounds.js";
import { root } from "./files.mjs";

const RATE = 22050;
const WAVES = {
  sine: (x) => Math.sin(2 * Math.PI * x),
  square: (x) => (x % 1 < 0.5 ? 1 : -1),
  triangle: (x) => 1 - 4 * Math.abs(((x + 0.75) % 1) - 0.5),
  sawtooth: (x) => 2 * ((x + 0.5) % 1) - 1,
};

/** The same notes and the same rise and fall as in play(). */
function samples({ wave, notes }) {
  const end = Math.max(...notes.map(([start, , length]) => start + length)) + 0.1;
  const out = new Float64Array(Math.ceil(end * RATE));
  for (const [start, pitch, length] of notes) {
    for (let i = 0; i < length * RATE; i++) {
      const t = i / RATE;
      const level = t < 0.012 ? 0.0001 ** (1 - t / 0.012) : 0.0001 ** ((t - 0.012) / (length - 0.012));
      const at = Math.round(start * RATE) + i;
      if (at < out.length) out[at] += WAVES[wave](pitch * t) * level;
    }
  }
  const top = Math.max(...out.map(Math.abs));
  return out.map((x) => (x / top) * 0.8);
}

function wav(list) {
  const head = Buffer.alloc(44);
  const size = list.length * 2;
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + size, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // plain samples
  head.writeUInt16LE(1, 22); // one channel
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(size, 40);
  const data = Buffer.alloc(size);
  list.forEach((x, i) => data.writeInt16LE(Math.round(x * 32767), i * 2));
  return Buffer.concat([head, data]);
}

const folder = join(root, "android/app/src/main/res/raw");
await mkdir(folder, { recursive: true });
for (const [name, sound] of Object.entries(SOUNDS)) await writeFile(join(folder, `${name}.wav`), wav(samples(sound)));
console.log(`Wrote ${Object.keys(SOUNDS).length} sounds`);
