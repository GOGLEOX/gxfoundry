// Reads mod files for modpack-checker.html. Runs in a worker, so nothing leaves the browser.
// In:  { id, files: [{ path, file }] }, { id, hash: [path] }
// Out: { id, progress: [done, total, name] }, { id, pack } or { id, hashes }, { id, error }

// Zip files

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

// TOML, as loosely as the mod loaders read it

function parseToml(text) {
  const root = {};
  let table = root;
  let at = 0;
  const end = text.length;

  const fail = () => { throw new Error(`line ${text.slice(0, at).split("\n").length} can't be read`); };
  const blank = () => {
    while (at < end) {
      if (/\s/.test(text[at])) at++;
      else if (text[at] === "#") while (at < end && text[at] !== "\n") at++;
      else break;
    }
  };
  const space = () => { while (text[at] === " " || text[at] === "\t") at++; };

  function string() {
    const quote = text[at];
    if (text.startsWith(quote.repeat(3), at)) {
      at += 3;
      if (text[at] === "\r") at++;
      if (text[at] === "\n") at++;
      const close = (() => {
        let i = at;
        while (i < end) {
          if (quote === '"' && text[i] === "\\") i += 2;
          else if (text.startsWith(quote.repeat(3), i)) return i;
          else i++;
        }
        return end;
      })();
      let stop = close;
      while (text[stop + 3] === quote) stop++;
      const raw = text.slice(at, stop);
      at = stop + 3;
      return quote === '"' ? unescape(raw.replace(/\\[ \t]*\r?\n\s*/g, "")) : raw;
    }
    let i = ++at;
    while (i < end && text[i] !== quote && text[i] !== "\n") i += quote === '"' && text[i] === "\\" ? 2 : 1;
    const raw = text.slice(at, i);
    at = i + 1;
    return quote === '"' ? unescape(raw) : raw;
  }

  const unescape = raw => raw.replace(/\\(u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_, code) => {
    if (code.length > 1) return String.fromCodePoint(parseInt(code.slice(1), 16));
    return { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" }[code] ?? code;
  });

  function key() {
    const parts = [];
    for (;;) {
      space();
      if (text[at] === '"' || text[at] === "'") parts.push(string());
      else {
        const from = at;
        while (at < end && !/[\s.=\]"'#]/.test(text[at])) at++;
        if (at === from) fail();
        parts.push(text.slice(from, at));
      }
      space();
      if (text[at] !== ".") return parts;
      at++;
    }
  }

  function value() {
    blank();
    const c = text[at];
    if (c === '"' || c === "'") return string();
    if (c === "[") {
      const list = [];
      at++;
      for (;;) {
        blank();
        if (at >= end) fail();
        if (text[at] === "]") { at++; return list; }
        if (text[at] === ",") { at++; continue; }
        list.push(value());
      }
    }
    if (c === "{") {
      const object = {};
      at++;
      for (;;) {
        blank();
        if (at >= end) fail();
        if (text[at] === "}") { at++; return object; }
        if (text[at] === ",") { at++; continue; }
        const path = key();
        if (text[at] !== "=") fail();
        at++;
        put(object, path, value());
      }
    }
    const from = at;
    while (at < end && !/[\s,\]}#]/.test(text[at])) at++;
    const word = text.slice(from, at);
    if (!word) fail();
    if (word === "true" || word === "false") return word === "true";
    const number = Number(word.replaceAll("_", ""));
    return Number.isNaN(number) ? word : number;
  }

  const safe = name => name === "__proto__" ? "_proto_" : name;
  function step(object, name) {
    name = safe(name);
    if (Array.isArray(object[name])) return object[name].at(-1) ?? (object[name].push({}), object[name][0]);
    if (typeof object[name] !== "object" || object[name] === null) object[name] = {};
    return object[name];
  }
  function put(object, path, item) {
    path.slice(0, -1).forEach(name => { object = step(object, name); });
    object[safe(path.at(-1))] = item;
  }

  for (;;) {
    blank();
    if (at >= end) return root;
    if (text[at] === "[") {
      const many = text[at + 1] === "[";
      at += many ? 2 : 1;
      const path = key();
      if (text[at] !== "]") fail();
      at += many ? 2 : 1;
      table = root;
      path.slice(0, -1).forEach(name => { table = step(table, name); });
      const last = safe(path.at(-1));
      if (many) {
        if (!Array.isArray(table[last])) table[last] = [];
        table[last].push({});
        table = table[last].at(-1);
      } else table = step(table, last);
      continue;
    }
    const path = key();
    if (text[at] !== "=") fail();
    at++;
    put(table, path, value());
  }
}

// JSON with the line breaks and stray commas that some mods ship
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    let out = "";
    let inside = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inside) {
        if (c === "\\") { out += c + (text[++i] ?? ""); continue; }
        if (c === '"') inside = false;
        out += c === "\n" ? "\\n" : c === "\r" ? "" : c === "\t" ? "\\t" : c < " " ? "" : c;
      } else if (c === "/" && text[i + 1] === "/") {
        while (i < text.length && text[i] !== "\n") i++;
      } else if (c === "/" && text[i + 1] === "*") {
        i = text.indexOf("*/", i) + 1 || text.length;
      } else {
        if (c === '"') inside = true;
        out += c;
      }
    }
    return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
  }
}

function parseManifest(text) {
  const main = {};
  for (const line of (text || "").replace(/\r?\n /g, "").split(/\r?\n/)) {
    if (!line.trim()) break;
    const colon = line.indexOf(":");
    if (colon > 0) main[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return main;
}

// The @Mod note inside 1.12 and older classes, which holds the real requirements

function modAnnotations(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 10 || view.getUint32(0) !== 0xcafebabe) return [];
  const count = view.getUint16(8);
  const pool = new Array(count);
  let at = 10;
  let found = false;
  for (let i = 1; i < count; i++) {
    const tag = bytes[at++];
    if (tag === 1) {
      const length = view.getUint16(at);
      const text = decoder.decode(bytes.subarray(at + 2, at + 2 + length));
      pool[i] = text;
      if (text.endsWith("/fml/common/Mod;")) found = true;
      at += 2 + length;
    } else if (tag === 3) { pool[i] = view.getInt32(at); at += 4; }
    else if (tag === 4) at += 4;
    else if (tag === 5 || tag === 6) { at += 8; i++; }
    else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) at += 2;
    else if (tag === 15) at += 3;
    else at += 4;
  }
  if (!found) return [];

  const skipAttributes = () => {
    for (let n = view.getUint16(at), i = (at += 2, 0); i < n; i++) at += 6 + view.getUint32(at + 2);
  };
  at += 6;
  at += 2 + view.getUint16(at) * 2;
  for (let part = 0; part < 2; part++) {
    for (let n = view.getUint16(at), i = (at += 2, 0); i < n; i++) { at += 6; skipAttributes(); }
  }

  const element = () => {
    const tag = String.fromCharCode(bytes[at++]);
    if (tag === "e") { at += 4; return null; }
    if (tag === "@") return annotation();
    if (tag === "[") {
      const n = view.getUint16(at);
      at += 2;
      return Array.from({ length: n }, element);
    }
    const item = pool[view.getUint16(at)];
    at += 2;
    return tag === "Z" ? item === 1 : item;
  };
  const annotation = () => {
    const type = pool[view.getUint16(at)];
    const values = {};
    const n = view.getUint16(at + 2);
    at += 4;
    for (let i = 0; i < n; i++) {
      const name = pool[view.getUint16(at)];
      at += 2;
      values[name] = element();
    }
    return { type, values };
  };

  const mods = [];
  for (let n = view.getUint16(at), i = (at += 2, 0); i < n; i++) {
    const name = pool[view.getUint16(at)];
    const next = at + 6 + view.getUint32(at + 2);
    if (name === "RuntimeVisibleAnnotations") {
      at += 6;
      const many = view.getUint16(at);
      at += 2;
      for (let j = 0; j < many; j++) {
        const note = annotation();
        if (note.type?.endsWith("/fml/common/Mod;")) mods.push(note.values);
      }
    }
    at = next;
  }
  return mods;
}

// Mod details from each loader's own file

const words = value => Array.isArray(value) ? value.map(item => item?.name || item).filter(item => typeof item === "string").join(", ") : typeof value === "string" ? value : "";
const list = value => Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];

function fromToml(toml, manifest) {
  const mods = list(toml.mods).filter(mod => mod && mod.modId !== undefined).map(mod => ({
    id: String(mod.modId),
    name: String(mod.displayName || mod.modId),
    version: cleanVersion(mod.version, manifest),
    link: words(mod.displayURL) || words(mod.modUrl),
    issues: words(toml.issueTrackerURL),
    about: words(mod.description).trim().slice(0, 300),
    authors: words(mod.authors),
    provides: [],
    needs: []
  }));

  const groups = Array.isArray(toml.dependencies) ? { [mods[0]?.id]: toml.dependencies } : toml.dependencies || {};
  for (const [owner, needs] of Object.entries(groups)) {
    const mod = mods.find(item => item.id === owner);
    if (!mod) continue;
    for (const need of list(needs)) {
      if (!need || need.modId === undefined) continue;
      const type = typeof need.type === "string" ? need.type.toLowerCase() : need.mandatory === false || need.mandatory === "false" ? "optional" : "required";
      mod.needs.push({
        id: String(need.modId), type, range: String(need.versionRange ?? ""), style: "maven",
        side: String(need.side || "BOTH").toUpperCase(), reason: words(need.reason)
      });
    }
  }
  return { mods, clientOnly: toml.clientSideOnly === true, language: String(toml.modLoader || "javafml"), languageRange: String(toml.loaderVersion ?? "") };
}

// Gradle fills this in when a mod is built. Some mods ship without it filled in.
function cleanVersion(version, manifest) {
  const text = String(version ?? "");
  if (/\$\{file\.jarVersion\}/i.test(text)) return manifest["implementation-version"] || "";
  return text.includes("${") || text.startsWith("@") ? "" : text;
}

function fromFabric(json) {
  const needs = [];
  for (const [key, type] of [["depends", "required"], ["recommends", "optional"], ["suggests", "optional"], ["breaks", "incompatible"], ["conflicts", "discouraged"]]) {
    for (const [id, range] of Object.entries(json[key] || {})) {
      if (type === "optional") needs.push({ id, type, range: "", style: "fabric", side: "BOTH", reason: "" });
      else needs.push({ id, type, range: list(range).map(String), style: "fabric", side: "BOTH", reason: "" });
    }
  }
  const mod = {
    id: String(json.id), name: String(json.name || json.id), version: cleanVersion(json.version, {}),
    link: words(json.contact?.homepage), issues: words(json.contact?.issues), about: words(json.description).slice(0, 300),
    authors: words(json.authors), provides: list(json.provides).map(String), needs
  };
  return { mods: [mod], clientOnly: json.environment === "client", serverOnly: json.environment === "server", jars: list(json.jars).map(item => item?.file).filter(Boolean) };
}

function fromQuilt(json) {
  const info = json.quilt_loader || {};
  const about = info.metadata || {};
  const needs = [];
  const add = (item, type) => {
    if (typeof item === "string") needs.push({ id: item.split(":").at(-1), type, range: ["*"], style: "fabric", side: "BOTH", reason: "" });
    else if (item?.id) {
      const range = list(item.versions ?? item.version ?? "*");
      needs.push({
        id: String(item.id).split(":").at(-1), type: item.optional ? "optional" : item.unless ? "optional" : type,
        range: range.every(part => typeof part === "string") ? range : ["*"], style: "fabric", side: "BOTH", reason: words(item.reason)
      });
    }
  };
  list(info.depends).forEach(item => { if (!Array.isArray(item)) add(item, "required"); });
  list(info.breaks).forEach(item => { if (!Array.isArray(item)) add(item, "incompatible"); });
  const mod = {
    id: String(info.id), name: String(about.name || info.id), version: cleanVersion(info.version, {}), link: words(about.contact?.homepage),
    issues: words(about.contact?.issues), about: words(about.description).slice(0, 300), authors: Object.keys(about.contributors || {}).join(", "),
    provides: list(info.provides).map(item => item?.id || item).filter(item => typeof item === "string"), needs
  };
  return { mods: [mod], clientOnly: json.minecraft?.environment === "client", serverOnly: json.minecraft?.environment === "dedicated_server", jars: list(info.jars) };
}

async function fromLegacy(zip, manifest) {
  let info = [];
  if (zip.has("mcmod.info")) {
    try {
      const json = parseJson(await zip.text("mcmod.info"));
      info = (Array.isArray(json) ? json : json.modList || json.modlist || []).filter(mod => mod?.modid);
    } catch { /* The game skips a broken mcmod.info too */ }
  }
  const classes = zip.names().filter(name => name.endsWith(".class") && !name.startsWith("META-INF/") && zip.entries.get(name).size < 400000);
  const notes = [];
  for (let i = 0; i < Math.min(classes.length, 9000); i += 64) {
    const batch = await Promise.all(classes.slice(i, Math.min(i + 64, 9000)).map(name => zip.read(name)));
    for (const bytes of batch) {
      if (!bytes) continue;
      try { notes.push(...modAnnotations(bytes)); } catch { /* Not a class the game could read either */ }
    }
  }

  const seen = new Set();
  const mods = [];
  let clientOnly = notes.length > 0;
  for (const note of notes) {
    if (!note.modid || seen.has(note.modid)) continue;
    seen.add(note.modid);
    const extra = info.find(mod => mod.modid === note.modid) || (notes.length === 1 && info[0]) || {};
    if (!note.clientSideOnly) clientOnly = false;
    const needs = [];
    for (const part of String(note.dependencies || "").split(";")) {
      const match = part.trim().match(/^([a-z-]+):([^@]+)(?:@(.*))?$/i);
      if (!match || match[2] === "*") continue;
      const required = /^required/i.test(match[1]);
      needs.push({
        id: match[2].trim(), type: required ? "required" : "optional", range: (match[3] || "").trim(), style: "maven",
        side: /-client/i.test(match[1]) ? "CLIENT" : /-server/i.test(match[1]) ? "SERVER" : "BOTH", reason: ""
      });
    }
    if (note.useMetadata) {
      for (const item of list(extra.requiredMods)) {
        const [id, range = ""] = String(item).split("@");
        if (id && !needs.some(need => need.id === id)) needs.push({ id, type: "required", range, style: "maven", side: "BOTH", reason: "" });
      }
    }
    if (note.acceptedMinecraftVersions) needs.push({ id: "minecraft", type: "required", range: note.acceptedMinecraftVersions, style: "maven", side: "BOTH", reason: "" });
    mods.push({
      id: note.modid, name: String(extra.name || note.name || note.modid), version: cleanVersion(note.version || extra.version, manifest),
      made: cleanVersion(extra.mcversion, manifest), link: words(extra.url), issues: "", about: words(extra.description).slice(0, 300),
      authors: words(extra.authorList), provides: [], needs
    });
  }
  return { mods, clientOnly, info: info.length > 0 };
}

const LANGUAGE_SERVICES = ["net.minecraftforge.forgespi.language.IModLanguageProvider", "net.neoforged.neoforgespi.language.IModLanguageProvider", "net.neoforged.neoforgespi.language.IModLanguageLoader"];

async function readJar(blob, file, depth = 0) {
  const jar = { file, size: blob.size, kinds: {}, inner: [], java: 0, languages: false };
  let zip;
  try {
    if (!blob.size) throw new Error("the file is empty");
    zip = await Zip.open(blob);
    const names = zip.names();
    const manifest = parseManifest(await zip.text("META-INF/MANIFEST.MF").catch(() => ""));
    jar.type = (manifest.fmlmodtype || "").toUpperCase();
    jar.core = Boolean(manifest.fmlcoreplugin || manifest.tweakclass);
    jar.languages = LANGUAGE_SERVICES.some(name => zip.has(`META-INF/services/${name}`));
    jar.optifine = zip.has("optifine/Installer.class") || zip.has("optifine/OptiFineClassTransformer.class");

    const read = async (name, kind, parse) => {
      if (!zip.has(name)) return;
      try {
        jar.kinds[kind] = parse(await zip.text(name));
      } catch (error) {
        jar.broken = `${name}: ${error.message}`;
      }
    };
    await read("META-INF/mods.toml", "forge", text => fromToml(parseToml(text), manifest));
    await read("META-INF/neoforge.mods.toml", "neoforge", text => fromToml(parseToml(text), manifest));
    await read("fabric.mod.json", "fabric", text => fromFabric(parseJson(text)));
    await read("quilt.mod.json", "quilt", text => fromQuilt(parseJson(text)));

    const classes = names.filter(name => name.endsWith(".class") && !name.startsWith("META-INF/") && !name.endsWith("module-info.class"));
    if (!depth && (zip.has("mcmod.info") || (!Object.keys(jar.kinds).length && classes.length && !jar.type && !zip.has("META-INF/jarjar/metadata.json")))) {
      const legacy = await fromLegacy(zip, manifest);
      if (legacy.mods.length || legacy.info) jar.kinds.legacy = legacy;
    }

    // Java version: a few classes spread through the file are enough
    for (let i = 0; i < 6 && i < classes.length; i++) {
      const bytes = await zip.read(classes[Math.floor(i * classes.length / 6)]);
      if (bytes?.length > 8 && bytes[0] === 0xca && bytes[1] === 0xfe) jar.java = Math.max(jar.java, (bytes[6] << 8 | bytes[7]) - 44);
    }
    if (!depth) jar.packages = [...new Set(classes.map(name => name.slice(0, Math.max(0, name.lastIndexOf("/")))))].filter(Boolean);
    jar.files = names.length;

    if (depth < 4) {
      const inner = new Set([...(jar.kinds.fabric?.jars || []), ...(jar.kinds.quilt?.jars || []), ...names.filter(name => /^META-INF\/(jarjar|jars|jarselector)\/.+\.jar$/.test(name))]);
      for (const name of inner) {
        if (!zip.has(name)) continue;
        const bytes = await zip.read(name);
        const nested = await readJar(new Blob([bytes]), name.split("/").at(-1), depth + 1);
        if (Object.keys(nested.kinds).length || nested.languages || nested.inner.length) jar.inner.push(nested);
      }
    }
    for (const kind of Object.values(jar.kinds)) delete kind.jars;
  } catch (error) {
    jar.error = error.message || String(error);
  }
  return jar;
}

// Sorting out what was dropped

const MOD_FILE = /\.(jar|zip|litemod)(\.disabled|\.old|\.bak)?$/i;

// Jars count when they sit in a mods folder, or in mods/1.12.2. Without a mods folder, every jar counts.
function sortFiles(files) {
  const clean = files.map(item => ({ ...item, path: item.path.replaceAll("\\", "/").replace(/^\/+/, "") }));
  const inMods = clean.filter(item => /(^|\/)mods\//.test(item.path));
  const mods = [];
  const skipped = [];
  for (const item of inMods.length ? inMods : clean) {
    if (!MOD_FILE.test(item.path)) continue;
    const rest = inMods.length ? item.path.slice(item.path.lastIndexOf("mods/") + 5) : item.path.split("/").at(-1);
    const folder = rest.includes("/") ? rest.slice(0, rest.lastIndexOf("/")) : "";
    if (folder && !/^1\.\d+(\.\d+)?$/.test(folder)) skipped.push(rest);
    else mods.push({ ...item, folder });
  }
  return { mods, skipped };
}

// The mod list in a CurseForge export: one link for each project, named "Mod (by author)"
function readModList(html) {
  const plain = text => text.replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (all, code) => String.fromCodePoint(Math.min(Number(code), 0x10FFFF))).replace(/&#x([\da-f]+);/gi, (all, code) => String.fromCodePoint(Math.min(parseInt(code, 16), 0x10FFFF)))
    .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&").trim();
  return [...html.matchAll(/<li>\s*<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map(([, url, name]) => {
    const link = plain(url);
    const good = /^https:\/\/(www\.)?curseforge\.com\//i.test(link);
    return { name: plain(name).replace(/\s*\(by [^()]*\)$/, ""), url: good ? link : "", slug: good ? link.match(/\/mc-mods\/([^/?#]+)/)?.[1] || "" : "", mod: !good || link.includes("/mc-mods/") };
  }).filter(item => item.name);
}

// Server packs and server folders name the loader in an installer or in the libraries folder
function loaderFromNames(names, details) {
  if (details.loader && details.mc) return;
  for (const name of names) {
    const forge = name.match(/(?:^|\/)forge-(1\.\d+(?:\.\d+)?|\d{2}\.\d+(?:\.\d+)?)-(\d+(?:\.\d+)+)[^/]*\.jar$/) || name.match(/libraries\/net\/minecraftforge\/forge\/([\d.]+)-([\d.]+)\//);
    const neo = name.match(/(?:^|\/)neoforge-(\d+(?:\.\d+)+)[^/]*\.jar$/) || name.match(/libraries\/net\/neoforged\/neoforge\/(\d+(?:\.\d+)+)[^/]*\//);
    const fabric = name.match(/(?:^|\/)fabric-server-mc\.([\d.]+)-loader\.([\d.]+)-/);
    if (/(^|\/)mods\//.test(name) || !(forge || neo || fabric)) continue;
    details.from ||= "the server files";
    if (forge) [details.loader, details.mc, details.loaderVersion] = ["forge", forge[1], forge[2]];
    else if (fabric) [details.loader, details.mc, details.loaderVersion] = ["fabric", fabric[1], fabric[2]];
    else {
      const [big, small, patch] = neo[1].split(".");
      const mc = Number(big) >= 26 ? `${big}.${small}${Number(patch) ? `.${patch}` : ""}` : `1.${big}${small === "0" ? "" : `.${small}`}`;
      [details.loader, details.mc, details.loaderVersion] = ["neoforge", mc, neo[1]];
    }
    return;
  }
}

async function packDetails(files, details) {
  const find = name => files.filter(item => item.path.split("/").at(-1) === name).sort((a, b) => a.path.length - b.path.length)[0];
  const json = async name => {
    const item = find(name);
    if (!item) return null;
    try { return parseJson((await item.file.text()).replace(/^\uFEFF/, "")); } catch { return null; }
  };
  const loaderFrom = id => {
    const match = String(id || "").match(/^(neoforge|forge|fabric|quilt)-(?:loader-)?(.+)$/i);
    return match && { loader: match[1].toLowerCase(), version: match[2] };
  };

  const curse = await json("minecraftinstance.json");
  if (curse) {
    const loader = curse.baseModLoader && loaderFrom(curse.baseModLoader.name);
    details.from = "the CurseForge app";
    details.name = curse.name;
    details.mc = curse.baseModLoader?.minecraftVersion || curse.gameVersion;
    if (loader) [details.loader, details.loaderVersion] = [loader.loader, loader.version.replace(`-${details.mc}`, "").replace(`${details.mc}-`, "")];
    details.pages = {};
    for (const mod of curse.installedAddons || []) {
      if (mod.fileNameOnDisk && /^https:\/\/(www\.)?curseforge\.com\//.test(mod.webSiteURL || "")) details.pages[mod.fileNameOnDisk] = { name: mod.name, url: mod.webSiteURL };
    }
  }

  const manifest = await json("manifest.json");
  if (manifest?.minecraft?.version) {
    const loader = loaderFrom((manifest.minecraft.modLoaders || []).find(item => item.primary)?.id || manifest.minecraft.modLoaders?.[0]?.id);
    details.from ||= "the pack's manifest.json";
    details.name ||= manifest.name;
    details.mc ||= manifest.minecraft.version;
    if (loader && !details.loader) [details.loader, details.loaderVersion] = [loader.loader, loader.version];
    details.listed = (manifest.files || []).length;
    const ids = (manifest.files || []).map(item => item.projectID);
    details.repeats = ids.length - new Set(ids).size;
    const page = find("modlist.html");
    if (page) details.addons = readModList(await page.file.text());
  }

  const modrinth = await json("modrinth.index.json");
  if (modrinth?.dependencies) {
    const names = { forge: "forge", neoforge: "neoforge", "fabric-loader": "fabric", "quilt-loader": "quilt" };
    details.from ||= "the pack's Modrinth index";
    details.name ||= modrinth.name;
    details.mc ||= modrinth.dependencies.minecraft;
    for (const [key, loader] of Object.entries(names)) {
      if (modrinth.dependencies[key] && !details.loader) [details.loader, details.loaderVersion] = [loader, modrinth.dependencies[key]];
    }
    details.downloads = (modrinth.files || []).filter(item => /^mods\/[^/]+$/.test(item.path || "")).map(item => ({ path: item.path, url: (item.downloads || [])[0], size: item.fileSize }));
  }

  const prism = await json("mmc-pack.json");
  if (prism?.components) {
    const names = { "net.minecraftforge": "forge", "net.neoforged": "neoforge", "net.fabricmc.fabric-loader": "fabric", "org.quiltmc.quilt-loader": "quilt" };
    details.from ||= "your launcher";
    for (const part of prism.components) {
      if (part.uid === "net.minecraft") details.mc ||= part.version;
      if (names[part.uid] && !details.loader) [details.loader, details.loaderVersion] = [names[part.uid], part.version];
    }
  }
}

const kept = new Map(); // path to file, for the online check

async function readPack(files, progress) {
  const details = {};
  const seen = files.map(item => item.path);
  let all = files;

  // One pack file instead of a folder: a CurseForge export, a Modrinth pack, or a zipped mods folder
  const packs = files.filter(item => /\.(zip|mrpack)$/i.test(item.path) && !/(^|\/)mods\//.test(item.path));
  for (const item of packs) {
    let zip;
    try { zip = await Zip.open(item.file); } catch { continue; }
    const names = zip.names();
    if (!names.some(name => MOD_FILE.test(name) || /(^|\/)(manifest\.json|modrinth\.index\.json)$/.test(name))) continue;
    all = all.filter(other => other !== item);
    seen.push(...names);
    const wanted = names.filter(name => MOD_FILE.test(name) || /(^|\/)(manifest\.json|modrinth\.index\.json|minecraftinstance\.json|mmc-pack\.json|modlist\.html)$/.test(name));
    for (const [i, name] of wanted.entries()) {
      progress(i, wanted.length, `Unpacking ${name.split("/").at(-1)}`);
      const bytes = await zip.read(name);
      all.push({ path: name, file: new Blob([bytes]) });
    }
    details.packed = true;
  }

  await packDetails(all, details);
  loaderFromNames(seen, details);
  const { mods, skipped } = sortFiles(all);
  kept.clear();
  const jars = new Array(mods.length);
  let next = 0;
  let done = 0;
  const work = async () => {
    while (next < mods.length) {
      const index = next++;
      const item = mods[index];
      const file = item.path.split("/").at(-1);
      const jar = await readJar(item.file, file);
      jar.folder = item.folder;
      jar.off = /\.(disabled|old|bak)$/i.test(file);
      jar.key = index;
      kept.set(index, item.file);
      jars[index] = jar;
      progress(++done, mods.length, file);
    }
  };
  await Promise.all(Array.from({ length: 4 }, work));

  // Packages that appear in more than one file stop newer Forge and NeoForge from starting
  const owners = new Map();
  for (const jar of jars) {
    if (jar.off || ["LIBRARY", "LANGPROVIDER", "TRANSFORMER"].includes(jar.type)) continue;
    for (const name of jar.packages || []) owners.set(name, [...(owners.get(name) || []), jar.key]);
  }
  const clashes = new Map();
  for (const [name, keys] of owners) {
    if (keys.length < 2) continue;
    const id = keys.join();
    if (!clashes.has(id)) clashes.set(id, { keys, packages: [] });
    clashes.get(id).packages.push(name);
  }
  jars.forEach(jar => { delete jar.packages; });
  return { jars, skipped, details, clashes: [...clashes.values()] };
}

async function hashFiles(keys, progress) {
  const hashes = {};
  for (const [i, key] of keys.entries()) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", await kept.get(key).arrayBuffer()));
    hashes[key] = [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
    progress(i + 1, keys.length, "");
  }
  return hashes;
}

globalThis.onmessage = async ({ data }) => {
  const progress = (...step) => postMessage({ id: data.id, progress: step });
  try {
    if (data.files) postMessage({ id: data.id, pack: await readPack(data.files, progress) });
    if (data.hash) postMessage({ id: data.id, hashes: await hashFiles(data.hash, progress) });
  } catch (error) {
    postMessage({ id: data.id, error: error.message || String(error) });
  }
};
