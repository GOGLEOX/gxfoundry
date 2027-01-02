// Reads Minecraft saves: 1.2 to 26.x region files, plus the small format of the preview world.
// Used by world-build.js (chunks) and by world-viewer.js (level.dat).

// The data format Minecraft saves in. "want" limits which parts are kept, which makes chunks quick.
class Nbt {
  constructor(bytes, want) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.at = 0;
    this.want = want;
  }

  static read(bytes, want) {
    const nbt = new Nbt(bytes, want);
    if (nbt.b[0] !== 10) throw new Error("not a Minecraft data file");
    nbt.at = 1;
    nbt.text();
    return nbt.value(10);
  }

  text() {
    const long = this.v.getUint16(this.at);
    this.at += 2;
    let plain = "";
    const end = this.at + long;
    for (let i = this.at; i < end; i++) {
      if (this.b[i] > 127) { plain = new TextDecoder().decode(this.b.subarray(this.at, end)); break; }
      plain += String.fromCharCode(this.b[i]);
    }
    this.at = end;
    return plain;
  }

  value(type) {
    const { v } = this;
    const at = this.at;
    switch (type) {
      case 1: this.at += 1; return v.getInt8(at);
      case 2: this.at += 2; return v.getInt16(at);
      case 3: this.at += 4; return v.getInt32(at);
      case 4: this.at += 8; return v.getBigInt64(at);
      case 5: this.at += 4; return v.getFloat32(at);
      case 6: this.at += 8; return v.getFloat64(at);
      case 7: { const n = v.getInt32(at); this.at += 4 + n; return this.b.subarray(at + 4, at + 4 + n); }
      case 8: return this.text();
      case 9: {
        const kind = this.b[at];
        const n = v.getInt32(at + 1);
        this.at += 5;
        const list = [];
        for (let i = 0; i < n; i++) list.push(this.value(kind));
        return list;
      }
      case 10: {
        const out = {};
        for (;;) {
          const kind = this.b[this.at++];
          if (!kind) return out;
          const name = this.text();
          if (this.want && !this.want.has(name)) this.skip(kind);
          else out[name] = this.value(kind);
        }
      }
      case 11: { const n = v.getInt32(at); this.at += 4 + n * 4; const out = new Int32Array(n); for (let i = 0; i < n; i++) out[i] = v.getInt32(at + 4 + i * 4); return out; }
      // Long lists stay packed: [where, how many]
      case 12: { const n = v.getInt32(at); this.at += 4 + n * 8; return { from: at + 4, count: n }; }
      default: throw new Error("the data is damaged");
    }
  }

  skip(type) {
    const { v } = this;
    const at = this.at;
    switch (type) {
      case 1: this.at += 1; return;
      case 2: this.at += 2; return;
      case 3: case 5: this.at += 4; return;
      case 4: case 6: this.at += 8; return;
      case 7: this.at += 4 + v.getInt32(at); return;
      case 8: this.at += 2 + v.getUint16(at); return;
      case 11: this.at += 4 + v.getInt32(at) * 4; return;
      case 12: this.at += 4 + v.getInt32(at) * 8; return;
      case 9: {
        const kind = this.b[at];
        const n = v.getInt32(at + 1);
        this.at += 5;
        const size = [0, 1, 2, 4, 8, 4, 8][kind];
        if (size) this.at += size * n;
        else for (let i = 0; i < n; i++) this.skip(kind);
        return;
      }
      case 10:
        for (;;) {
          const kind = this.b[this.at++];
          if (!kind) return;
          this.at += 2 + v.getUint16(this.at);
          this.skip(kind);
        }
      default: throw new Error("the data is damaged");
    }
  }
}

async function unpack(bytes, kind) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(kind))).arrayBuffer());
}

// LZ4, an option in newer server settings
function unLz4(bytes) {
  const parts = [];
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  while (at + 21 <= bytes.length) {
    const method = bytes[at + 8] & 0xf0;
    const packed = v.getInt32(at + 9, true);
    const size = v.getInt32(at + 13, true);
    at += 21;
    if (!size) break;
    if (method === 0x10) parts.push(bytes.subarray(at, at + packed));
    else {
      const out = new Uint8Array(size);
      let [i, o] = [at, 0];
      const end = at + packed;
      while (i < end) {
        const token = bytes[i++];
        let many = token >> 4;
        if (many === 15) { let more; do { more = bytes[i++]; many += more; } while (more === 255); }
        out.set(bytes.subarray(i, i + many), o);
        i += many;
        o += many;
        if (i >= end) break;
        const back = bytes[i] | bytes[i + 1] << 8;
        i += 2;
        many = (token & 15) + 4;
        if (many === 19) { let more; do { more = bytes[i++]; many += more; } while (more === 255); }
        for (let k = 0; k < many; k++, o++) out[o] = out[o - back];
      }
      parts.push(out);
    }
    at += packed;
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let o = 0;
  for (const part of parts) { out.set(part, o); o += part.length; }
  return out;
}

const CHUNK_PARTS = new Set(["DataVersion", "Level", "Status", "sections", "Sections", "Y", "block_states", "BlockStates", "Palette", "palette", "data", "Name", "Properties", "Blocks", "Data", "Add", "biomes", "Biomes"]);
const CHUNK_WANT = { has: name => CHUNK_PARTS.has(name) };

// Keeps what's inside Properties, whatever it's called
class ChunkNbt extends Nbt {
  value(type) {
    if (type !== 10 || !this.open) return super.value(type);
    const keep = this.want;
    this.want = null;
    this.open = false;
    const out = super.value(type);
    this.want = keep;
    return out;
  }

  text() {
    const name = super.text();
    this.open = name === "Properties";
    return name;
  }
}

function unpackLongs(view, { from, count }, bits, many, spans) {
  const out = new Uint16Array(many);
  const mask = (1 << bits) - 1;
  if (!spans) {
    const per = Math.floor(64 / bits);
    for (let i = 0, k = 0; k < count && i < many; k++) {
      const high = view.getUint32(from + k * 8);
      const low = view.getUint32(from + k * 8 + 4);
      for (let j = 0, at = 0; j < per && i < many; j++, at += bits) {
        out[i++] = (at >= 32 ? high >>> (at - 32) : at + bits <= 32 ? low >>> at : low >>> at | high << (32 - at)) & mask;
      }
    }
    return out;
  }
  const word = i => view.getUint32(from + (i >> 1) * 8 + (i & 1 ? 0 : 4));
  for (let i = 0, at = 0; i < many; i++, at += bits) {
    const w = at >> 5;
    const s = at & 31;
    out[i] = (s + bits <= 32 ? word(w) >>> s : word(w) >>> s | word(w + 1) << (32 - s)) & mask;
  }
  return out;
}

// world: { kind: "files" | "preview", regions: { "x,z": File or { zip, path } }, extra: { path: File }, ids, url }
class Regions {
  constructor(world, nameState) {
    this.world = world;
    this.nameState = nameState; // text to number
    this.files = new Map();
    this.chunks = new Map();
    this.zips = new Map();
  }

  has(rx, rz) { return Boolean(this.world.regions[`${rx},${rz}`]); }

  async blobOf(source) {
    if (!source.zip) return source;
    if (!this.zips.has(source.zip)) this.zips.set(source.zip, Zip.open(source.zip));
    return new Blob([await (await this.zips.get(source.zip)).read(source.path)]);
  }

  file(rx, rz) {
    const key = `${rx},${rz}`;
    let entry = this.files.get(key);
    if (!entry) {
      entry = this.openFile(key);
      this.files.set(key, entry);
      const most = this.world.kind === "preview" ? 30 : 5;
      if (this.files.size > most) this.files.delete(this.files.keys().next().value);
    } else { this.files.delete(key); this.files.set(key, entry); }
    return entry;
  }

  async openFile(key) {
    const source = this.world.regions[key];
    if (!source) return null;
    if (this.world.kind === "preview") {
      const answer = await fetch(`${this.world.url}r.${key.replace(",", ".")}.bin`);
      if (!answer.ok) throw new Error("the preview world didn't load");
      return { bytes: new Uint8Array(await answer.arrayBuffer()), groups: new Map() };
    }
    return { bytes: new Uint8Array(await (await this.blobOf(source)).arrayBuffer()) };
  }

  chunk(cx, cz) {
    const key = `${cx},${cz}`;
    let entry = this.chunks.get(key);
    if (entry === undefined) {
      entry = this.readChunk(cx, cz).catch(() => null);
      this.chunks.set(key, entry);
      if (this.chunks.size > 420) for (const old of [...this.chunks.keys()].slice(0, 80)) this.chunks.delete(old);
    }
    return entry;
  }

  async readChunk(cx, cz) {
    const [rx, rz] = [cx >> 5, cz >> 5];
    if (!this.has(rx, rz)) return null;
    const file = await this.file(rx, rz);
    if (this.world.kind === "preview") return this.previewChunk(file, cx & 31, cz & 31);
    const { bytes } = file;
    const at = ((cz & 31) * 32 + (cx & 31)) * 4;
    if (bytes.length < 8192) return null;
    const sector = bytes[at] << 16 | bytes[at + 1] << 8 | bytes[at + 2];
    if (!sector || sector * 4096 + 5 > bytes.length) return null;
    const from = sector * 4096;
    const size = new DataView(bytes.buffer, bytes.byteOffset + from, 4).getUint32(0);
    let kind = bytes[from + 4];
    let packed = bytes.subarray(from + 5, from + 4 + size);
    if (kind & 128) {
      // Very large chunks get a file of their own
      const own = this.world.extra?.[`c.${cx}.${cz}.mcc`];
      if (!own) return null;
      packed = new Uint8Array(await (await this.blobOf(own)).arrayBuffer());
      kind &= 127;
    }
    const plain = kind === 1 ? await unpack(packed, "gzip") : kind === 2 ? await unpack(packed, "deflate") : kind === 4 ? unLz4(packed) : packed;
    return this.parse(plain);
  }

  parse(plain) {
    const nbt = new ChunkNbt(plain, CHUNK_WANT);
    nbt.at = 1;
    nbt.text();
    const root = nbt.value(10);
    const level = root.Level || root;
    const version = root.DataVersion || 0;
    const status = String(level.Status ?? "full").replace("minecraft:", "");
    if (!/^(full|fullchunk|postprocessed|mobs_spawned|spawn|heightmaps|light|lighted|decorated|features)$/.test(status)) return null;
    const sections = new Map();
    const biomes = level.Biomes;
    for (const part of level.sections || level.Sections || []) {
      const states = part.block_states || (part.BlockStates ? { palette: part.Palette, data: part.BlockStates } : null);
      let made = null;
      if (states?.palette) {
        const palette = Uint16Array.from(states.palette, one => this.nameState(stateText(one)));
        if (palette.length === 1 && palette[0] === 0 && !part.biomes) continue;
        const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
        made = { palette, cells: palette.length > 1 && states.data ? unpackLongs(nbt.v, states.data, bits, 4096, version < 2529) : null };
      } else if (part.Blocks) made = this.oldSection(part);
      if (!made) continue;
      if (part.biomes?.palette) {
        made.biomes = part.biomes.palette;
        if (made.biomes.length > 1 && part.biomes.data) made.biomeCells = unpackLongs(nbt.v, part.biomes.data, Math.ceil(Math.log2(made.biomes.length)), 64, false);
      }
      sections.set(part.Y, made);
    }
    return { sections, old: version < 1451, flat: biomes?.length ? biomes : null };
  }

  // Numbered blocks, before 1.13
  oldSection({ Blocks, Data, Add }) {
    const cells = new Uint16Array(4096);
    const palette = [];
    const seen = new Map();
    const { ids } = this.world;
    for (let i = 0; i < 4096; i++) {
      const half = data => i & 1 ? data[i >> 1] >> 4 : data[i >> 1] & 15;
      const block = (Blocks[i] | (Add ? half(Add) << 8 : 0)) << 4 | (Data ? half(Data) : 0);
      let at = seen.get(block);
      if (at === undefined) {
        at = palette.length;
        seen.set(block, at);
        const id = block >> 4;
        const row = OLD_BLOCKS[id];
        const own = ids?.[id];
        let name = "air";
        if (own && !own.startsWith("minecraft:")) name = `${own}[meta=${block & 15}]`;
        else if (row) name = row[block & 15] || (row.length === 1 ? row[0] : row.find(Boolean)) || "air";
        else if (id) name = `unknown:block_${id}`;
        palette.push(this.nameState(name));
      }
      cells[i] = at;
    }
    return { palette: Uint16Array.from(palette), cells };
  }

  async previewChunk(file, x, z) {
    const which = (z >> 3) * 4 + (x >> 3);
    if (!file.groups.has(which)) {
      file.groups.set(which, (async () => {
        const v = new DataView(file.bytes.buffer);
        const [from, size] = [v.getUint32(which * 8, true), v.getUint32(which * 8 + 4, true)];
        if (!size) return null;
        const bytes = await unpack(file.bytes.subarray(from, from + size), "gzip");
        const list = new Map();
        const d = new DataView(bytes.buffer);
        for (let at = 0; at < bytes.length;) {
          const spot = d.getUint16(at, true);
          const many = bytes[at + 2];
          list.set(spot, [at + 3, many]);
          at += 3;
          for (let i = 0; i < many; i++) { const n = d.getUint16(at + 2, true); at += 5 + n * 2 + [0, 4096, 8192][bytes[at + 4]]; }
        }
        return { bytes, d, list };
      })());
      if (file.groups.size > 6) file.groups.delete(file.groups.keys().next().value);
    }
    const group = await file.groups.get(which);
    const found = group?.list.get(z * 32 + x);
    if (!found) return null;
    let [at, many] = found;
    const { bytes, d } = group;
    this.names ||= Uint16Array.from(this.world.palette, name => this.nameState(name));
    const sections = new Map();
    for (let i = 0; i < many; i++) {
      const y = d.getInt8(at);
      const biome = bytes[at + 1];
      const n = d.getUint16(at + 2, true);
      const kind = bytes[at + 4];
      at += 5;
      const palette = new Uint16Array(n);
      for (let k = 0; k < n; k++) palette[k] = this.names[d.getUint16(at + k * 2, true)];
      at += n * 2;
      let cells = null;
      if (kind === 1) { cells = Uint16Array.from(bytes.subarray(at, at + 4096)); at += 4096; }
      if (kind === 2) { cells = new Uint16Array(4096); for (let k = 0; k < 4096; k++) cells[k] = d.getUint16(at + k * 2, true); at += 8192; }
      sections.set(y, { palette, cells, biomes: [this.world.biomes[biome]] });
    }
    return { sections, old: false, flat: null };
  }
}

function stateText({ Name = "air", Properties }) {
  const name = Name.startsWith("minecraft:") ? Name.slice(10) : Name;
  if (!Properties) return name;
  const keys = Object.keys(Properties).sort();
  return keys.length ? `${name}[${keys.map(key => `${key}=${Properties[key]}`).join(",")}]` : name;
}
