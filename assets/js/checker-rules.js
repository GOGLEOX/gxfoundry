// Works out what is wrong with a set of mods for modpack-checker.html.
// Takes the pack that checker-read.js makes. Touches nothing on the page.

const LOADERS = { forge: "Forge", neoforge: "NeoForge", fabric: "Fabric", quilt: "Quilt" };

const GAME_VERSIONS = [
  "1.7.10", "1.8.9", "1.9.4", "1.10.2", "1.11.2", "1.12", "1.12.1", "1.12.2", "1.13.2", "1.14.4", "1.15.1", "1.15.2", "1.16.1", "1.16.2", "1.16.3", "1.16.4", "1.16.5",
  "1.17", "1.17.1", "1.18", "1.18.1", "1.18.2", "1.19", "1.19.1", "1.19.2", "1.19.3", "1.19.4", "1.20", "1.20.1", "1.20.2", "1.20.3", "1.20.4", "1.20.5", "1.20.6",
  "1.21", "1.21.1", "1.21.2", "1.21.3", "1.21.4", "1.21.5", "1.21.6", "1.21.7", "1.21.8", "1.21.9", "1.21.10", "1.21.11", "26.1", "26.1.2", "26.2", "26.3", "26.4", "26.4.1"
];

// Maven versions, the way Forge and NeoForge compare them

const QUALIFIERS = ["alpha", "beta", "milestone", "rc", "snapshot", "", "sp"];
const qualifierRank = text => { const i = QUALIFIERS.indexOf(text); return i < 0 ? `${QUALIFIERS.length}-${text}` : String(i); };
const textOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function parseMaven(version) {
  const text = String(version).toLowerCase();
  const root = [];
  let items = root;
  const stack = [root];
  let digits = false;
  let from = 0;
  const number = part => BigInt(part || 0);
  const word = (part, beforeDigit) => {
    if (beforeDigit && part.length === 1) part = { a: "alpha", b: "beta", m: "milestone" }[part] || part;
    return { ga: "", final: "", release: "", cr: "rc" }[part] ?? part;
  };
  const item = part => digits ? number(part) : word(part, false);
  const nest = () => { const inner = []; items.push(inner); items = inner; stack.push(inner); };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "." || c === "-") {
      items.push(i === from ? 0n : item(text.slice(from, i)));
      from = i + 1;
      if (c === "-") nest();
    } else if (c >= "0" && c <= "9") {
      if (!digits && i > from) {
        items.push(word(text.slice(from, i), true));
        from = i;
        nest();
      }
      digits = true;
    } else {
      if (digits && i > from) {
        items.push(number(text.slice(from, i)));
        from = i;
        nest();
      }
      digits = false;
    }
  }
  if (text.length > from) items.push(item(text.slice(from)));
  while (stack.length) {
    const inner = stack.pop();
    for (let i = inner.length - 1; i >= 0; i--) {
      const last = inner[i];
      if (last === 0n || last === "" || (Array.isArray(last) && !last.length)) inner.splice(i, 1);
      else if (!Array.isArray(last)) break;
    }
  }
  return root;
}

function orderMaven(a, b) {
  const kind = item => item === undefined ? "none" : typeof item === "bigint" ? "number" : typeof item === "string" ? "word" : "list";
  const order = (x, y) => {
    const [p, q] = [kind(x), kind(y)];
    if (p === "none") return q === "none" ? 0 : -order(y, x);
    if (p === "number") return q === "none" ? (x === 0n ? 0 : 1) : q === "number" ? (x < y ? -1 : x > y ? 1 : 0) : 1;
    if (p === "word") return q === "none" ? textOrder(qualifierRank(x), qualifierRank("")) : q === "word" ? textOrder(qualifierRank(x), qualifierRank(y)) : -1;
    if (q === "none") {
      for (const item of x) { const result = order(item, undefined); if (result) return result; }
      return 0;
    }
    if (q === "number") return -1;
    if (q === "word") return 1;
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const result = order(x[i], y[i]);
      if (result) return result;
    }
    return 0;
  };
  return order(a, b);
}

const compareVersions = (a, b) => orderMaven(parseMaven(a), parseMaven(b));

// "[1.20,1.21),[1.22,)" becomes [{ low, lowIn, high, highIn }, ...]. Null means any version.
function parseRange(range) {
  const text = String(range || "").trim();
  if (!/^[[(]/.test(text)) return null;
  const parts = [];
  for (const match of text.matchAll(/([[(])([^\])]*)([\])])/g)) {
    const [low, high] = match[2].includes(",") ? match[2].split(",") : [match[2], match[2]];
    parts.push({ low: low.trim(), lowIn: match[1] === "[", high: high.trim(), highIn: match[3] === "]" });
  }
  return parts.length ? parts : null;
}

function inRange(version, range) {
  const parts = parseRange(range);
  if (!parts) return true;
  return parts.some(({ low, lowIn, high, highIn }) => {
    const over = low ? compareVersions(version, low) : 1;
    const under = high ? compareVersions(version, high) : -1;
    return (over > 0 || (over === 0 && lowIn)) && (under < 0 || (under === 0 && highIn));
  });
}

// Fabric and Quilt versions

function parseSemver(text) {
  const plain = String(text).split("+")[0];
  const dash = plain.indexOf("-");
  const core = dash < 0 ? plain : plain.slice(0, dash);
  const numbers = core.split(".");
  if (!numbers.every(part => /^(\d+|[xX*])$/.test(part))) return null;
  return { numbers: numbers.map(part => /^\d+$/.test(part) ? Number(part) : "x"), pre: dash < 0 ? null : plain.slice(dash + 1) };
}

function orderSemver(a, b) {
  for (let i = 0; i < Math.max(a.numbers.length, b.numbers.length); i++) {
    const [x, y] = [a.numbers[i] ?? 0, b.numbers[i] ?? 0];
    if (x === "x" || y === "x") continue;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (a.pre === b.pre) return 0;
  if (a.pre === null) return 1;
  if (b.pre === null) return -1;
  const [p, q] = [a.pre.split(".").filter(Boolean), b.pre.split(".").filter(Boolean)];
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const [m, n] = [/^\d+$/.test(p[i]), /^\d+$/.test(q[i])];
    const result = m && n ? Number(p[i]) - Number(q[i]) : m ? -1 : n ? 1 : textOrder(p[i], q[i]);
    if (result) return Math.sign(result);
  }
  return 0;
}

function fitsFabric(version, ranges) {
  const list = (Array.isArray(ranges) ? ranges : [ranges]).filter(Boolean);
  if (!list.length) return true;
  const mine = parseSemver(version);
  return list.some(range => String(range).trim().split(/\s+(?=[<>=~^\d*xX])/).every(term => {
    const [, sign, rest] = term.trim().match(/^(>=|<=|>|<|=|~|\^)?\s*(.*)$/);
    if (!rest || /^[*xX]$/.test(rest)) return true;
    const want = parseSemver(rest);
    if (!mine || !want) return sign && sign !== "=" ? true : String(version) === rest;
    if (want.numbers.includes("x")) {
      const upTo = want.numbers.indexOf("x");
      return want.numbers.slice(0, upTo).every((part, i) => (mine.numbers[i] ?? 0) === part);
    }
    const order = orderSemver(mine, want);
    const same = count => Array.from({ length: count }, (_, i) => (mine.numbers[i] ?? 0) === (want.numbers[i] ?? 0)).every(Boolean);
    return { ">=": order >= 0, "<=": order <= 0, ">": order > 0, "<": order < 0, "~": order >= 0 && same(2), "^": order >= 0 && same(1) }[sign] ?? order === 0;
  }));
}

const fits = (version, need) => !version || (need.style === "maven" ? inRange(version, need.range) : fitsFabric(version, need.range));

// "1.2 or newer", "1.20 up to but not including 1.21"
function rangeText(need) {
  if (need.style !== "maven") {
    const parts = (Array.isArray(need.range) ? need.range : [need.range]).filter(Boolean);
    if (!parts.length || parts.includes("*")) return "any version";
    return parts.map(part => part.replace(/>=\s*([^\s]+)/g, "$1 or newer").replace(/<=\s*([^\s]+)/g, "up to $1").replace(/<\s*([^\s]+)/g, "older than $1").replace(/>\s*([^\s]+)/g, "newer than $1")
      .replace(/~\s*([^\s]+)/g, "$1 or a small update to it").replace(/\^\s*([^\s]+)/g, "$1 or a newer release in the same line").replace(/-(?=\s|$)/g, "")).join(", or ");
  }
  const parts = parseRange(need.range);
  if (!parts) return "any version";
  return parts.map(({ low, lowIn, high, highIn }) => {
    low = low.replace(/-$/, "");
    if (low && low === high) return `exactly ${low}`;
    if (!low && !high) return "any version";
    const from = low ? (lowIn ? `${low} or newer` : `newer than ${low}`) : "";
    const to = high ? (highIn ? `up to ${high}` : `older than ${high.replace(/-$/, "")}`) : "";
    return [from, to].filter(Boolean).join(", but ");
  }).join(", or ");
}

// "1.2 or newer" already covers "1.1 or newer"
function joinRanges(needs) {
  const texts = [...new Set(needs.map(rangeText).filter(text => text !== "any version"))];
  const floors = texts.filter(text => /^\S+ or newer$/.test(text)).sort((a, b) => compareVersions(b.split(" ")[0], a.split(" ")[0]));
  return texts.filter(text => !floors.slice(1).includes(text));
}

// Forge for 1.12.1 and 1.12.2 also takes mods marked for 1.12 or 1.12.1
function fitsGame(mc, need) {
  if (fits(mc, need)) return true;
  return /^1\.12(\.[12])?$/.test(mc) && ["[1.12]", "[1.12.1]", "[1.12,1.12.1]"].includes(String(need.range).replaceAll(" ", ""));
}

// Helpers about versions of the game

const at = (mc, other) => compareVersions(mc, other) >= 0;

function javaFor(mc) {
  return at(mc, "26.1") ? 25 : at(mc, "1.20.5") ? 21 : at(mc, "1.18") ? 17 : at(mc, "1.17") ? 16 : 8;
}

// Which of a jar's details the chosen loader reads
function kindFor(jar, loader, mc) {
  const { kinds } = jar;
  if (loader === "fabric") return kinds.fabric && "fabric";
  if (loader === "quilt") return kinds.quilt ? "quilt" : kinds.fabric && "fabric";
  if (!at(mc, "1.13")) return loader === "forge" && kinds.legacy ? "legacy" : undefined;
  if (loader === "neoforge" && at(mc, "1.20.5")) return kinds.neoforge && "neoforge";
  return kinds.forge && "forge";
}

// From 1.20.2, Forge and NeoForge mods don't mix, but until 1.20.4 both use mods.toml
function madeForOther(details, loader, mc) {
  if (!at(mc, "1.20.2")) return "";
  const other = loader === "forge" ? "neoforge" : "forge";
  const needs = details.mods.flatMap(mod => mod.needs).filter(need => need.type === "required");
  return needs.some(need => need.id === other) && !needs.some(need => need.id === loader) ? other : "";
}

// Best guess at the loader and game version when nothing in the folder says
function guessSetup(pack) {
  const { details } = pack;
  const jars = pack.jars.filter(jar => !jar.off && !jar.error);
  let loader = LOADERS[details.loader] ? details.loader : "";
  const votes = { forge: 0, neoforge: 0, fabric: 0, quilt: 0 };
  for (const jar of jars) {
    const named = jar.file.toLowerCase();
    if (jar.kinds.neoforge) votes.neoforge += 1;
    if (jar.kinds.legacy) votes.forge += 2;
    if (jar.kinds.forge) votes[jar.kinds.forge.mods.some(mod => mod.needs.some(need => need.id === "neoforge")) ? "neoforge" : "forge"] += jar.kinds.neoforge ? 0.1 : 1;
    if (jar.kinds.fabric) votes.fabric += Object.keys(jar.kinds).length > 1 ? 0.3 : 1;
    if (jar.kinds.quilt && !jar.kinds.fabric) votes.quilt += 1;
    if (/neoforge/.test(named)) votes.neoforge += 0.5;
    else if (/fabric/.test(named)) votes.fabric += 0.2;
    else if (/forge/.test(named)) votes.forge += 0.2;
  }
  loader ||= Object.entries(votes).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0] : "forge";

  let mc = details.mc || "";
  if (!mc) {
    const old = jars.filter(jar => jar.kinds.legacy).length > jars.length / 2;
    let best = [-1, -1];
    for (const version of GAME_VERSIONS) {
      if (old !== !at(version, "1.13")) continue;
      let fit = 0;
      let named = 0;
      for (const jar of jars) {
        const details = Object.values(jar.kinds)[0];
        const needs = (jar.kinds[loader] || jar.kinds.legacy || details)?.mods.flatMap(mod => mod.needs.filter(need => need.id === "minecraft" && need.type === "required")) || [];
        if (needs.length && needs.every(need => fitsGame(version, need))) fit++;
        if (needs.some(need => String(need.range).split(/[^\w.]+/).includes(version))) named += 0.5;
        if (new RegExp(`(^|[^\\d.])${version.replaceAll(".", "\\.")}([^\\d.]|\\.(?!\\d)|$)`).test(jar.file)) named++;
      }
      if (fit > best[0] || (fit === best[0] && named >= best[1])) {
        best = [fit, named];
        mc = version;
      }
    }
  }
  return { loader, mc, loaderVersion: details.loaderVersion || "" };
}

// The check itself

const plural = (count, one, many = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

function checkPack(pack, setup, online = {}) {
  const { loader, mc, loaderVersion, server } = setup;
  const loaderName = LOADERS[loader];
  const issues = [];
  const add = (level, kind, title, why, steps, more = {}) => issues.push({ level, kind, title, why, steps, files: [], links: [], ...more });
  const jars = pack.jars.filter(jar => !jar.off);
  const off = pack.jars.filter(jar => jar.off);
  const modern = at(mc, "1.13");

  // Which mods each jar brings, for this loader

  const connector = (loader === "forge" || loader === "neoforge") && jars.some(jar => Object.values(jar.kinds).some(kind => kind.mods.some(mod => ["connectormod", "connector"].includes(mod.id))));
  const mods = []; // every loaded mod: { ...details, jar, inside }
  const wrongLoader = [];
  const plain = [];

  for (const jar of jars) {
    jar.status = "ok";
    if (jar.error) { jar.status = "broken"; continue; }
    const kind = kindFor(jar, loader, mc);
    const details = kind && jar.kinds[kind];
    const other = details && (kind === "forge" || kind === "neoforge") ? madeForOther(details, loader, mc) : "";
    if (!details || other) {
      const has = Object.keys(jar.kinds);
      if (connector && has.includes("fabric")) {
        jar.kinds.fabric.mods.forEach(mod => mods.push({ ...mod, needs: [], jar, inside: false, bridged: true }));
      } else if (has.length || other) {
        jar.status = "wrong-loader";
        jar.madeFor = other ? [other] : [...new Set(has.map(name => name === "legacy" ? "old Forge" : name))];
        if (!modern && !has.includes("legacy")) jar.madeFor = ["newer"];
        wrongLoader.push(jar);
      } else plain.push(jar);
    } else {
      details.mods.forEach(mod => mods.push({ ...mod, jar, inside: false, details }));
    }
    const dig = inner => {
      for (const nested of inner) {
        const innerKind = kindFor(nested, loader, mc) || (nested.kinds.forge && loader !== "fabric" && "forge");
        if (innerKind && nested.kinds[innerKind]) nested.kinds[innerKind].mods.forEach(mod => mods.push({ ...mod, jar, inside: nested.file, details: nested.kinds[innerKind] }));
        dig(nested.inner);
      }
    };
    if (jar.status !== "wrong-loader") dig(jar.inner);
  }

  // Newer Forge and NeoForge quietly load the newest of several files with the same main mod id
  const picksNewest = modern && (loader === "forge" || loader === "neoforge");
  const extras = [];
  if (picksNewest) {
    const groups = new Map();
    for (const jar of jars) {
      const first = mods.find(mod => mod.jar === jar && !mod.inside);
      if (first && !first.bridged) groups.set(first.id, [...(groups.get(first.id) || []), { jar, name: first.name, version: first.version }]);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => compareVersions(b.version || "0", a.version || "0"));
      extras.push(list);
      for (const { jar } of list.slice(1)) {
        jar.status = "duplicate";
        jar.mods = mods.filter(mod => mod.jar === jar && !mod.inside);
      }
    }
    mods.splice(0, mods.length, ...mods.filter(mod => mod.jar.status !== "duplicate"));
  }

  // What is available to depend on

  const ids = new Map();
  const provide = (id, mod) => { ids.set(id, [...(ids.get(id) || []), mod]); };
  for (const mod of mods) {
    provide(mod.id, mod);
    mod.provides.forEach(id => provide(id, { ...mod, alias: true }));
  }
  const built = { minecraft: mc, java: String(javaFor(mc)) };
  if (loader === "forge") Object.assign(built, { forge: loaderVersion, FML: "", fml: "", mcp: "", mod_MinecraftForge: loaderVersion });
  if (loader === "neoforge") Object.assign(built, { neoforge: loaderVersion, ...(at(mc, "1.20.2") ? {} : { forge: loaderVersion }) });
  if (loader === "fabric") Object.assign(built, { fabricloader: loaderVersion, "fabric-loader": loaderVersion });
  if (loader === "quilt") Object.assign(built, { quilt_loader: loaderVersion, fabricloader: "", "fabric-loader": "" });
  // Fabric Loader brings its own MixinExtras from 0.15 on, and uses the newest copy it finds
  if (loader === "quilt" || (loader === "fabric" && (!loaderVersion || at(loaderVersion, "0.15")))) built.mixinextras = "";
  const find = id => ids.get(id) || (modern ? undefined : [...ids].find(([name]) => name.toLowerCase() === id.toLowerCase())?.[1]);
  const isBuilt = id => id in built || (!modern && Object.keys(built).some(name => name.toLowerCase() === id.toLowerCase()));

  // Client-only and server-only mods

  for (const jar of jars) {
    const own = mods.filter(mod => mod.jar === jar && !mod.inside);
    const info = online[jar.key];
    if (jar.status !== "duplicate") jar.mods = own;
    jar.side = "both";
    jar.sideFrom = "";
    if (info?.server === "unsupported") [jar.side, jar.sideFrom] = ["client", "Modrinth"];
    else if (info?.client === "unsupported") [jar.side, jar.sideFrom] = ["server", "Modrinth"];
    else if (own.length && own.every(mod => mod.details?.clientOnly)) [jar.side, jar.sideFrom] = ["client", "the mod itself"];
    else if (own.length && own.every(mod => mod.details?.serverOnly)) [jar.side, jar.sideFrom] = ["server", "the mod itself"];
    else if (own.length && !own.some(mod => SERVER_TOO.has(mod.id)) && own.every(mod => { const base = mod.needs.filter(need => isBuilt(need.id) && need.type === "required"); return base.length && base.every(need => need.side === "CLIENT"); })) [jar.side, jar.sideFrom] = ["client", "the mod itself"];
    else if (!info && own.some(mod => CLIENT_MODS.has(mod.id))) [jar.side, jar.sideFrom] = ["client", "our list of well-known mods"];
    else if (jar.optifine) [jar.side, jar.sideFrom] = ["client", "our list of well-known mods"];
  }
  const loaded = mods.filter(mod => !(server && mod.jar.side === "client"));
  const sideOk = need => need.side === "BOTH" || need.side === (server ? "SERVER" : "CLIENT");

  // Damaged files

  const broken = jars.filter(jar => jar.error);
  if (broken.length) {
    add("stop", "broken", plural(broken.length, "damaged file"), "The game can't open a mod file that is damaged or only partly downloaded. It usually stops with a zip or jar error.", [
      "Delete the files listed here from the mods folder.",
      "Download each one again from its CurseForge or Modrinth page. In a launcher, remove the mod and install it again.",
      "If it happens again, check that the drive has free space and that antivirus software isn't blocking the download."
    ], { files: broken.map(jar => ({ jar, note: jar.error[0].toUpperCase() + jar.error.slice(1) })) });
  }
  const unreadable = jars.filter(jar => jar.broken && !jar.error);
  if (unreadable.length) {
    add("check", "unreadable", `${plural(unreadable.length, "mod")} with details that can't be read`, "The file that describes the mod has a mistake in it, so this check may have missed something. The game may refuse it too.", [
      "Start the game. If it loads, you can ignore this.",
      "If it doesn't, update the mod, or report the problem to its author."
    ], { files: unreadable.map(jar => ({ jar, note: jar.broken })) });
  }

  // Wrong loader

  if (wrongLoader.length) {
    add("stop", "loader", `${plural(wrongLoader.length, "mod")} made for a different loader`, `This pack runs on ${loaderName}. ${loader === "forge" || loader === "neoforge" ? "A mod for another loader is skipped or stops the game, and anything that needs it will fail." : "The loader ignores or refuses these files."}`, [
      `Open each mod's page and look for a file marked ${loaderName} and ${mc}.`,
      "Swap the file in your mods folder for that one.",
      `If there is no ${loaderName} version, remove the mod and look for one that does the same job.`,
      ...(loader === "forge" || loader === "neoforge" ? [`Some Fabric mods can run on ${loaderName} through Sinytra Connector, but test it before you rely on it.`] : [])
    ], { files: wrongLoader.map(jar => ({ jar, note: jar.madeFor[0] === "newer" ? "Made for 1.13 or newer" : `Made for ${jar.madeFor.map(name => LOADERS[name] || name).join(" or ")}` })) });
  }

  // Wrong game version, and a loader that is too old or too new

  const gameNeeds = [];
  const loaderNeeds = [];
  let newest = "";
  for (const mod of loaded) {
    if (mod.inside && ids.get(mod.id)?.some(other => other !== mod && !other.inside)) continue;
    for (const need of mod.needs) {
      if (need.type !== "required" || !sideOk(need)) continue;
      if (need.id === "minecraft" && !fitsGame(mc, need)) gameNeeds.push({ mod, need });
      if (["forge", "neoforge", "fabricloader", "fabric-loader", "quilt_loader"].includes(need.id) && isBuilt(need.id) && !(need.id === "fabricloader" && loader === "quilt")) {
        if (loaderVersion && !fits(loaderVersion, need)) loaderNeeds.push({ mod, need });
        const low = need.style === "maven" ? parseRange(need.range)?.at(-1).low : String(need.range[0] || "").match(/^>=\s*(\S+)$/)?.[1];
        if (low && (!newest || compareVersions(low, newest) > 0)) newest = low;
      }
    }
  }
  if (gameNeeds.length) {
    const byJar = new Map(gameNeeds.map(item => [item.mod.jar, item]));
    for (const jar of byJar.keys()) jar.status = "wrong-version";
    add("stop", "game", `${plural(byJar.size, "mod")} made for another Minecraft version`, `This pack is on ${mc}. ${loaderName} won't start while a mod asks for a different version.`, [
      `Open each mod's page and pick the file for Minecraft ${mc} and ${loaderName}.`,
      "Remove the old file, then add the new one. Never keep both.",
      `If there is no ${mc} file, remove the mod.`,
      `Is ${mc} wrong? Change the Minecraft version at the top of the results and the check runs again.`
    ], { files: [...byJar].map(([jar, { mod, need }]) => ({ jar, note: `${mod.inside ? `${mod.name} inside it needs` : "Needs"} Minecraft ${rangeText(need)}` })) });
  }
  if (loaderNeeds.length) {
    const byJar = new Map(loaderNeeds.map(item => [item.mod.jar, item]));
    const low = loaderNeeds.some(({ need }) => { const range = need.style === "maven" && parseRange(need.range); return !range || range.some(part => part.low && compareVersions(loaderVersion, part.low) < 0); });
    add("stop", "loader-version", `${loaderName} ${loaderVersion} doesn't suit ${plural(byJar.size, "mod")}`, low ? `These mods use features from a newer ${loaderName}.` : `These mods ask for a different ${loaderName} version.`, [
      low && newest ? `Update ${loaderName} to ${newest} or newer, staying on the build line for ${mc}.` : `Switch to a ${loaderName} version that every mod here accepts.`,
      "In the CurseForge app: open the profile, select the three dots, then Profile Options, and change the modloader version.",
      "In Prism Launcher: select Edit, then Version, select the loader, then Change version.",
      `For a server, run the ${loaderName} installer for the new version in the server folder.`
    ], { files: [...byJar].map(([jar, { need }]) => ({ jar, note: `Needs ${loaderName} ${rangeText(need)}` })) });
  }

  // Java

  const java = javaFor(mc);
  const tooNew = jars.filter(jar => jar.java > java && jar.status === "ok" && !(server && jar.side === "client"));
  if (tooNew.length) {
    const most = Math.max(...tooNew.map(jar => jar.java));
    add("stop", "java", `${plural(tooNew.length, "mod")} built for Java ${most}`, `Minecraft ${mc} normally runs on Java ${java}, which can't open these files. The crash says "UnsupportedClassVersionError".`, [
      `First check for a file of the mod made for ${mc}. A newer Java version often means the file is for a newer game version.`,
      ...(java >= 17 || most <= 17 ? [`If the file is right, set your launcher to use Java ${most} for this pack. Everyone who plays it needs the same.`] : [`Don't switch to Java ${most}. ${mc} mods usually break on it, so replace the mod instead.`])
    ], { files: tooNew.map(jar => ({ jar, note: `Needs Java ${jar.java}` })) });
  }

  // The same mod twice

  for (const list of extras) {
    const [best, ...rest] = list;
    const same = best.version === rest[0].version;
    add("check", "twice", `${best.name} is in the folder ${list.length === 2 ? "twice" : `${list.length} times`}`, `${loaderName} loads ${same ? "one of them and ignores the other" : "the newest and ignores the rest"}. The spare file is usually left over from an update, and it can confuse launchers and anyone you share the pack with.`, [
      same ? "Keep one copy and delete the other. They are the same version." : `Keep ${best.jar.file} and delete the rest.`,
      "When you update a mod by hand, remove the old file each time."
    ], { files: list.map(({ jar, version }) => ({ jar, note: `${version ? `Version ${version}` : "Version unknown"}${jar === best.jar ? ", the one that loads" : ""}` })) });
  }
  const twice = [...ids].map(([id, list]) => [id, [...new Set(list.filter(mod => !mod.inside && !mod.alias).map(mod => mod.jar))]]).filter(([, list]) => list.length > 1);
  const pairs = new Map();
  for (const [id, list] of twice) {
    const key = list.map(jar => jar.key).join();
    if (!pairs.has(key)) pairs.set(key, { id, list });
  }
  for (const { id, list } of pairs.values()) {
    const versions = list.map(jar => jar.mods.find(mod => mod.id === id)?.version || "");
    const best = list.reduce((a, b, i) => (versions[i] && compareVersions(versions[i], versions[list.indexOf(a)] || "0") > 0 ? b : a));
    const name = list[0].mods.find(mod => mod.id === id).name;
    list.forEach(jar => { jar.status = "duplicate"; });
    const same = new Set(versions).size === 1;
    add(loader === "fabric" || loader === "quilt" ? "check" : "stop", "twice", `${name} is in the folder ${list.length === 2 ? "twice" : `${list.length} times`}`, loader === "fabric" || loader === "quilt" ? `${loaderName} picks one copy and ignores the rest, which may not be the one you want.` : `${loaderName} won't start with two copies of the same mod.`, [
      same ? "Keep one copy and delete the other. They are the same version." : `Keep ${best.file}, which is the newest, and delete the rest.`,
      "If you updated by hand, remember to remove the old file each time."
    ], { files: list.map((jar, i) => ({ jar, note: versions[i] ? `Version ${versions[i]}` : "Version unknown" })) });
  }

  // Missing mods, and mods at the wrong version

  const missing = new Map();
  const mismatched = new Map();
  const clashing = [];
  for (const mod of loaded) {
    if (mod.jar.status === "wrong-loader") continue;
    if (mod.inside && ids.get(mod.id)?.some(other => other !== mod && !other.inside)) continue;
    for (const need of mod.needs) {
      if (!sideOk(need) || isBuilt(need.id) || need.id === mod.id) continue;
      const have = find(need.id)?.filter(item => loaded.includes(item) || item.alias);
      const ok = have?.some(item => fits(item.version, need));
      if (need.type === "required" && !have?.length) missing.set(need.id, [...(missing.get(need.id) || []), { mod, need }]);
      else if ((need.type === "required" || (need.type === "optional" && need.style === "maven")) && have?.length && !ok) mismatched.set(need.id, [...(mismatched.get(need.id) || []), { mod, need, have: have[0] }]);
      else if ((need.type === "incompatible" || need.type === "discouraged") && ok) clashing.push({ mod, need, have: have.find(item => fits(item.version, need)) });
    }
  }

  for (const [id, users] of [...missing].sort((a, b) => b[1].length - a[1].length)) {
    const known = KNOWN_MODS[id];
    const name = known?.name || id;
    const jarsOf = [...new Map(users.map(user => [user.mod.jar, user])).entries()];
    const disabled = off.find(jar => Object.values(jar.kinds).some(kind => kind.mods.some(mod => mod.id === id)));
    const stuck = wrongLoader.find(jar => Object.values(jar.kinds).some(kind => kind.mods.some(mod => mod.id === id)));
    const hidden = server && find(id)?.[0];
    const ranges = joinRanges(users.map(user => user.need));
    const fixes = disabled ? [
      `Turn ${disabled.file} back on in your launcher, or remove ".disabled" from the end of its name.`
    ] : stuck ? [
      `You have ${stuck.file}, but it is for another loader. Replace it with the ${loaderName} file for ${mc}.`
    ] : hidden ? [
      `${name} is marked as client only, but ${plural(jarsOf.length, "mod needs", "mods need")} it on the server too. Try the server with ${hidden.jar.file} included.`,
      "If that crashes, leave out the mods that need it as well."
    ] : [
      `Get ${name}${known ? "" : ` (that is its mod id, so the name on its page may differ)`} for ${loaderName} ${mc}.${ranges.length ? ` It must be ${ranges.join(" and ")}.` : ""}`,
      "Put the file in your mods folder, or install it with your launcher.",
      `Don't want it? Remove ${jarsOf.length === 1 ? jarsOf[0][0].file : `the ${jarsOf.length} mods that need it`} instead.`
    ];
    add("stop", "missing", `${name} is missing`, `${jarsOf.length === 1 ? `${jarsOf[0][1].mod.name} can't` : `${plural(jarsOf.length, "mod")} can't`} load without it.`, fixes, {
      id,
      files: jarsOf.map(([jar, { mod, need }]) => ({ jar, note: `${mod.inside ? `${mod.name} inside it needs` : "Needs"} ${rangeText(need)}` })),
      links: disabled || stuck || hidden ? [] : findLinks(known, id, loader, mc)
    });
  }

  for (const [id, users] of mismatched) {
    const have = users[0].have;
    const jarsOf = [...new Map(users.map(user => [user.mod.jar, user])).entries()];
    const older = users.some(({ need }) => need.style === "maven" ? parseRange(need.range)?.some(part => part.low && compareVersions(have.version, part.low) < 0) : true);
    const ranges = joinRanges(users.map(user => user.need));
    have.jar.status = "wrong-version";
    add("stop", "version", `${have.name} ${have.version} is ${older ? "too old" : "the wrong version"}`, `${jarsOf.length === 1 ? `${jarsOf[0][1].mod.name} asks` : `${plural(jarsOf.length, "mod")} ask`} for a different version, and ${loaderName} stops when they don't match.`, [
      have.inside ? `${have.name} comes packed inside ${have.jar.file}. Update that mod, or add ${have.name} itself as a separate file.` : `Replace ${have.jar.file} with ${ranges.length === 1 ? `a version that is ${ranges[0]}` : "a version that suits every mod listed here"}, for ${loaderName} ${mc}.`,
      `If that version doesn't exist for ${mc}, change the ${jarsOf.length === 1 ? "mod that asks" : "mods that ask"} for it instead. An older or newer file may accept the version you have.`
    ], {
      id,
      files: [{ jar: have.jar, note: `You have ${have.version}` }, ...jarsOf.map(([jar, { mod, need }]) => ({ jar, note: `${mod.inside ? `${mod.name} inside it needs` : "Needs"} ${rangeText(need)}` }))],
      links: findLinks(KNOWN_MODS[id], id, loader, mc)
    });
  }

  for (const { mod, need, have } of clashing) {
    const hard = need.type === "incompatible";
    add(hard ? "stop" : "check", "clash", `${mod.name} ${hard ? "can't run" : "warns against running"} with ${have.name}`, need.reason || `The author of ${mod.name} says so in the mod's own details.`, [
      `Decide which one you need and remove the other.`,
      `If you want both, look for a newer file of ${mod.name}. The conflict may be fixed.`
    ], { files: [{ jar: mod.jar, note: "" }, { jar: have.jar, note: have.version ? `Version ${have.version}` : "" }] });
  }

  // Mods that need a language mod, such as Kotlin for Forge

  if (loader === "forge" || loader === "neoforge") {
    const builtIn = ["javafml", "lowcodefml", "minecraft", "yes_lowcode"];
    const flat = [];
    const gather = jar => { flat.push(jar); jar.inner.forEach(gather); };
    jars.forEach(gather);
    const providers = flat.filter(jar => jar.languages && !/kotlin|kff/i.test(jar.file));
    const scala = providers.filter(jar => /scala/i.test(jar.file));
    const users = new Map();
    for (const mod of loaded) {
      const language = mod.details?.language;
      if (mod.inside || !language || !modern || builtIn.includes(language.toLowerCase())) continue;
      users.set(language, [...(users.get(language) || []), mod]);
    }
    for (const [language, list] of users) {
      const known = KNOWN_MODS[language.toLowerCase()];
      const there = language.toLowerCase() === "kotlinforforge" ? jars.some(jar => /kotlin.?for.?forge|kff/i.test(jar.file) || jar.mods.some(mod => mod.id === "kotlinforforge")) : /scala/i.test(language) ? scala.length > 0 : providers.length > 0;
      if (there || missing.has(language)) continue;
      add("stop", "missing", `${known?.name || language} is missing`, `${list.length === 1 ? `${list[0].name} is` : `${plural(list.length, "mod is", "mods are")}`} written in a language that needs it.`, [
        `Get ${known?.name || `the mod that adds "${language}"`} for ${loaderName} ${mc} and put it in your mods folder.`
      ], { id: language, files: list.map(mod => ({ jar: mod.jar, note: `Needs ${language} ${rangeText({ style: "maven", range: mod.details.languageRange })}` })), links: findLinks(known, language, loader, mc) });
    }
  }

  // Two files with the same code inside

  const layered = (loader === "forge" && at(mc, "1.17")) || (loader === "neoforge" && !at(mc, "1.21.9"));
  if (layered) {
    for (const clash of pack.clashes) {
      const list = clash.keys.map(key => pack.jars[key]).filter(jar => jar.status !== "wrong-loader" && jar.status !== "duplicate");
      if (list.length < 2) continue;
      add("stop", "package", `${list.length === 2 ? "Two mods contain" : `${list.length} mods contain`} the same code`, `${list.length === 2 ? "Both files" : "These files"} include ${clash.packages[0].replaceAll("/", ".")}${clash.packages.length > 1 ? ` and ${clash.packages.length - 1} more` : ""}. ${loaderName} ${mc} stops with a "ResolutionException" when that happens.`, [
        "Update both mods. This is a packaging mistake that authors usually fix quickly.",
        "If it stays, remove one of them and report it to the authors, with this message."
      ], { files: list.map(jar => ({ jar, note: "" })) });
    }
  }

  // Well-known conflicts

  for (const rule of KNOWN_CLASHES) {
    if (rule.loaders && !rule.loaders.includes(loader)) continue;
    const match = names => jars.filter(jar => jar.status !== "wrong-loader" && ((names.includes("optifine") && jar.optifine) || (jar.mods || []).some(mod => names.includes(mod.id))));
    const [left, right] = [match(rule.a), match(rule.b).filter(jar => !match(rule.a).includes(jar))];
    if (left.length && right.length) add(rule.level, "clash", rule.title, rule.why, rule.steps, { files: [...left, ...right].map(jar => ({ jar, note: "" })) });
  }

  // Servers

  const clientJars = jars.filter(jar => jar.side === "client" && jar.status !== "wrong-loader");
  if (server && clientJars.length) {
    add("server", "client-only", `Leave ${plural(clientJars.length, "client mod")} off the server`, "These only change what a player sees or hears. Some are ignored on a server, and others crash it.", [
      "Copy the client pack's mods folder to your server.",
      "Delete the files listed here from the server's copy. Keep them in the client pack.",
      "Start the server once and read the log. If it names a mod about rendering, screens, or sound, remove that one too."
    ], { files: clientJars.map(jar => ({ jar, note: `From ${jar.sideFrom}` })) });
  }

  // Worth a look

  if (plain.length) {
    const odd = plain.filter(jar => !jar.type && !jar.core && !jar.languages && !jar.optifine && !jar.inner.length);
    if (odd.length) add("check", "not-mod", `${plural(odd.length, "file")} that may not be ${odd.length === 1 ? "a mod" : "mods"}`, "Nothing inside says which loader or game version they are for. They may be libraries, source code, or downloads meant for another folder.", [
      "Check the page each one came from.",
      "Resource packs go in resourcepacks, shaders go in shaderpacks, and data packs go in the world's datapacks folder.",
      "Remove anything with \"sources\", \"dev\", or \"javadoc\" in its name."
    ], { files: odd.map(jar => ({ jar, note: "" })) });
  }
  if (pack.skipped.length) {
    add("check", "folders", `${plural(pack.skipped.length, "file")} in folders the game doesn't read`, `${loaderName} only loads files placed straight in the mods folder.`, [
      "Move the ones you want up into the mods folder.",
      "If a launcher or mod made the folder itself, leave it alone."
    ], { files: pack.skipped.slice(0, 60).map(name => ({ name, note: "" })) });
  }
  const copies = jars.filter(jar => / ?\(\d+\)\.(jar|zip)$/i.test(jar.file) && jar.status === "ok");
  if (copies.length) {
    add("tidy", "copies", `${plural(copies.length, "file")} with a copy number in the name`, "Names like \"mod (1).jar\" mean the file was downloaded more than once. They work, but they make updates confusing.", ["Rename the file without the number, or install the mod through your launcher so it can track updates."], { files: copies.map(jar => ({ jar, note: "" })) });
  }
  if (off.length) {
    add("tidy", "off", `${plural(off.length, "mod")} turned off`, "The game skips these files. They still add to the download if you share the folder.", ["Delete them if you don't plan to turn them back on."], { files: off.map(jar => ({ jar, note: "" })) });
  }

  const needed = new Set(mods.flatMap(mod => mod.needs.filter(need => need.type !== "incompatible" && need.type !== "discouraged").map(need => need.id)));
  const spare = jars.filter(jar => jar.status === "ok" && jar.mods?.length && jar.mods.every(mod => LIBRARY_MODS.has(mod.id) && !needed.has(mod.id)));
  if (spare.length) {
    add("tidy", "spare", `${plural(spare.length, "library", "libraries")} that nothing seems to use`, "These only exist to help other mods, and no mod here asks for them. They may be left over from a mod you removed.", [
      "Turn one off and start the game. If it loads, delete it.",
      "Some mods use a library without saying so, so test before you share the pack."
    ], { files: spare.map(jar => ({ jar, note: "" })) });
  }

  // Updates, when the online check has run

  const updates = jars.filter(jar => online[jar.key]?.update);
  if (updates.length) {
    add("tidy", "updates", `${plural(updates.length, "update")} on Modrinth`, `Newer files exist for ${loaderName} ${mc}. You don't have to take them, but fixes for crashes are often in there.`, [
      "Back up your worlds first.",
      "Update a few mods at a time and start the game in between, so you know which one caused any trouble.",
      "Read the changes for big mods. Some updates need other mods to update too."
    ], { files: updates.map(jar => ({ jar, note: `New: ${online[jar.key].update.version}`, url: online[jar.key].update.url })) });
  }

  const rank = { stop: 0, server: 1, check: 2, tidy: 3 };
  const kinds = ["broken", "loader", "game", "loader-version", "java", "twice", "missing", "version", "clash", "package"];
  const place = kind => (kinds.indexOf(kind) + 1) || 99;
  issues.sort((a, b) => rank[a.level] - rank[b.level] || place(a.kind) - place(b.kind) || b.files.length - a.files.length);

  return { issues, mods, jars, off, missing: [...missing.keys()], needsLoader: newest, java, built: Object.keys(built) };
}

// Where to look for a mod that is missing
function findLinks(known, id, loader, mc) {
  const query = encodeURIComponent(known?.name || id.replace(/[_-]+/g, " "));
  return [
    { name: known?.curse ? "CurseForge page" : "Search CurseForge", url: known?.curse ? `https://www.curseforge.com/minecraft/mc-mods/${known.curse}/files/all?version=${encodeURIComponent(mc)}` : `https://www.curseforge.com/minecraft/search?class=mc-mods&search=${query}&version=${encodeURIComponent(mc)}` },
    { name: "Search Modrinth", url: `https://modrinth.com/mods?q=${query}&v=${encodeURIComponent(mc)}&g=categories:${loader}` }
  ];
}

// What changed between two sets of mods, for a changelog
function comparePacks(before, after, setup) {
  const list = pack => {
    const mods = new Map();
    for (const jar of pack.jars.filter(item => !item.off)) {
      const kind = kindFor(jar, setup.loader, setup.mc) || Object.keys(jar.kinds)[0];
      const main = kind && jar.kinds[kind].mods[0];
      mods.set(main ? main.id : jar.file, { name: main?.name || jar.file, version: main?.version || "", file: jar.file });
    }
    return mods;
  };
  const [old, now] = [list(before), list(after)];
  const byName = (a, b) => a.name.localeCompare(b.name);
  const changed = [...now].filter(([id, mod]) => old.has(id) && old.get(id).file !== mod.file && (old.get(id).version !== mod.version || !mod.version)).map(([id, mod]) => ({ ...mod, from: old.get(id).version, fromFile: old.get(id).file }));
  return {
    added: [...now].filter(([id]) => !old.has(id)).map(([, mod]) => mod).sort(byName),
    removed: [...old].filter(([id]) => !now.has(id)).map(([, mod]) => mod).sort(byName),
    updated: changed.filter(mod => !mod.from || !mod.version || compareVersions(mod.version, mod.from) >= 0).sort(byName),
    downgraded: changed.filter(mod => mod.from && mod.version && compareVersions(mod.version, mod.from) < 0).sort(byName)
  };
}
