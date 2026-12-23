// A small zip writer, so building needs nothing but Node on any system.
import { crc32, deflateRawSync } from "node:zlib";

/** `files` maps names inside the zip to Buffers. */
export function zip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const path = Buffer.from(name);
    const packed = deflateRawSync(data, { level: 9 });
    const info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0); // needs zip 2.0
    info.writeUInt16LE(0x800, 2); // names are UTF-8
    info.writeUInt16LE(8, 4); // deflate
    info.writeUInt16LE(0x5a21, 8); // 2025-01-01, the same every time, so equal content gives an equal zip
    info.writeUInt32LE(crc32(data), 10);
    info.writeUInt32LE(packed.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), info, path, packed);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    index.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), info, rest, path);
    at += 30 + path.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}
