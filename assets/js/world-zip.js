// Opens zip files a piece at a time, so large ones stay on disk. Same reader as checker-read.js.

class Zip {
  static async open(blob) {
    const zip = new Zip();
    zip.blob = blob;
    const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { end = i; break; }
    }
    if (end < 0) throw new Error("not a zip file, or cut off");
    const view = new DataView(tail.buffer);
    let count = view.getUint16(end + 10, true);
    let size = view.getUint32(end + 12, true);
    let start = view.getUint32(end + 16, true);

    if (start === 0xffffffff || count === 0xffff || size === 0xffffffff) {
      // Zip64, used by very large packs
      const locator = end - 20;
      if (locator >= 0 && view.getUint32(locator, true) === 0x07064b50) {
        const at = Number(view.getBigUint64(locator + 8, true));
        const big = new DataView(await blob.slice(at, at + 56).arrayBuffer());
        count = Number(big.getBigUint64(32, true));
        size = Number(big.getBigUint64(40, true));
        start = Number(big.getBigUint64(48, true));
      }
    }
    if (start + size > blob.size) throw new Error("the end of the file is missing");

    const bytes = new Uint8Array(await blob.slice(start, start + size).arrayBuffer());
    const list = new DataView(bytes.buffer);
    zip.entries = new Map();
    for (let at = 0, i = 0; i < count && at + 46 <= bytes.length; i++) {
      if (list.getUint32(at, true) !== 0x02014b50) throw new Error("its file list is damaged");
      const nameLength = list.getUint16(at + 28, true);
      const extraLength = list.getUint16(at + 30, true);
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      const entry = {
        method: list.getUint16(at + 10, true),
        packed: list.getUint32(at + 20, true),
        size: list.getUint32(at + 24, true),
        at: list.getUint32(at + 42, true)
      };
      if (entry.at === 0xffffffff || entry.packed === 0xffffffff || entry.size === 0xffffffff) {
        let extra = at + 46 + nameLength;
        const stop = extra + extraLength;
        while (extra + 4 <= stop) {
          const id = list.getUint16(extra, true);
          const length = list.getUint16(extra + 2, true);
          if (id === 1) {
            let value = extra + 4;
            for (const key of ["size", "packed", "at"]) {
              if (entry[key] === 0xffffffff) { entry[key] = Number(list.getBigUint64(value, true)); value += 8; }
            }
          }
          extra += 4 + length;
        }
      }
      zip.entries.set(name, entry);
      at += 46 + nameLength + extraLength + list.getUint16(at + 32, true);
    }
    return zip;
  }

  has(name) { return this.entries.has(name); }

  names() { return [...this.entries.keys()]; }

  async read(name) {
    const entry = this.entries.get(name);
    if (!entry) return null;
    const head = new DataView(await this.blob.slice(entry.at, entry.at + 30).arrayBuffer());
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw new Error("a file inside it is damaged");
    const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const data = this.blob.slice(from, from + entry.packed);
    if (entry.method === 0) return new Uint8Array(await data.arrayBuffer());
    if (entry.method !== 8) throw new Error("it uses an unusual kind of compression");
    return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }

  async text(name) {
    const bytes = await this.read(name);
    return bytes && decoder.decode(bytes).replace(/^\uFEFF/, "");
  }
}

const decoder = new TextDecoder();
