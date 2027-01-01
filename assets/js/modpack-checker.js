// The page for modpack-checker.html. checker-read.js opens the files in the background,
// and checker-rules.js decides what is wrong.

const $ = id => document.getElementById(id);
const API = "https://api.modrinth.com/v2";

const GUIDES = [
  ["CurseForge", [
    "Open the CurseForge app, choose Minecraft, and open My Modpacks.",
    "Click the pack to open it.",
    "Click the three dots near the Play button, then <strong>Open Folder</strong>.",
    "Drag that whole folder onto this page. The checker reads the loader and Minecraft version from it, and links each mod to its CurseForge page.",
    "By hand on Windows, packs are usually in <code>C:\\Users\\you\\curseforge\\minecraft\\Instances</code>."
  ]],
  ["Modrinth App", [
    "Open the Modrinth App and go to your library.",
    "Right-click the instance and choose <strong>Open folder</strong>.",
    "Drag that folder onto this page, or press Choose a folder and select it.",
    "The mods folder alone doesn't name the loader version. If it stays blank, copy it from the instance's settings."
  ]],
  ["Prism Launcher", [
    "Select the instance, then click <strong>Folder</strong> in the side panel.",
    "Go up one level, so you can see the instance folder itself.",
    "Drag the instance folder onto this page. It holds mmc-pack.json, which tells the checker your loader and versions.",
    "MultiMC and PolyMC use the same layout."
  ]],
  ["Minecraft Launcher", [
    "On Windows, press Windows and R, type <code>%appdata%\\.minecraft</code>, and press Enter.",
    "On a Mac, open Finder, press Command, Shift, and G, and enter <code>~/Library/Application Support/minecraft</code>.",
    "On Linux, open <code>~/.minecraft</code> in your home folder.",
    "Drag only the <strong>mods</strong> folder onto this page. If you changed the game directory of your installation, open that folder instead.",
    "Set the loader version yourself. It is in the name of the installation you play."
  ]],
  ["A server", [
    "On your own computer, open the folder that holds server.properties. The mods folder is next to it.",
    "On a rented server, open the file manager in the control panel, or connect with an FTP app such as FileZilla.",
    "Download the mods folder. Many panels give you a .zip, which you can drop here as it is.",
    "Once it is loaded, switch the results to <strong>For a server</strong>."
  ]],
  ["Phone", [
    "On a computer, right-click the mods folder and compress it to a .zip.",
    "Send the .zip to your phone, then press Choose files and select it.",
    "Or paste a modpack's Modrinth link into the box above."
  ]]
];

const LEVELS = {
  stop: ["Stops the game", "Fix these first."],
  server: ["For your server", ""],
  check: ["Worth checking", "The pack may run with these."],
  tidy: ["Tidy up", "These don't cause crashes."]
};

const state = { pack: null, setup: null, result: null, links: null, online: {}, sample: false, again: null, picked: null, shut: new Set(), version: 0 };
let worker;

// Getting files

const SETTING_FILES = /^(minecraftinstance|manifest|modrinth\.index|mmc-pack)\.json$/i;
const PACK_PARTS = /\.(jar|zip|mrpack|litemod)(\.disabled|\.old|\.bak)?$/i;
const SERVER_JAR = /\/(neo)?forge-[\d.]+[^/]*\.jar$|\/fabric-server-mc[^/]*\.jar$/; // names the loader
const GAME_FOLDERS = ["minecraft", ".minecraft", "overrides", "client-overrides", "server-overrides"];

// Only the settings files and the mods folder are read, never saves or screenshots
function useful(path) {
  const parts = path.split("/");
  const name = parts.at(-1);
  const folders = parts.slice(1, -1);
  const mods = parts.slice(0, -1).indexOf("mods");
  const inMods = mods >= 0;
  if (!(inMods ? folders.slice(0, Math.max(mods - 1, 0)) : folders).every(folder => GAME_FOLDERS.includes(folder))) return false;
  return inMods ? PACK_PARTS.test(name) : SETTING_FILES.test(name) || PACK_PARTS.test(name);
}

const openFolder = (path, name) => path.split("/").includes("mods") || name === "mods" || GAME_FOLDERS.includes(name);

// Once there is a mods folder, loose archives next to it are not part of the pack
function tidyFolder(files) {
  const hasMods = files.some(item => /(^|\/)mods\//.test(item.path));
  return hasMods ? files.filter(item => /(^|\/)mods\//.test(item.path) || SETTING_FILES.test(item.path.split("/").at(-1)) || SERVER_JAR.test(item.path)) : files;
}

async function walkHandle(folder, path = folder.name, files = []) {
  for await (const item of folder.values()) {
    const next = `${path}/${item.name}`;
    if (item.kind === "directory") {
      if (openFolder(path, item.name)) await walkHandle(item, next, files);
    } else if (useful(next)) files.push({ path: next, file: await item.getFile() });
  }
  return files;
}

async function walkEntry(entry, path, files, top) {
  if (entry.isFile) {
    if (top || useful(path)) files.push({ path, file: await new Promise((done, fail) => entry.file(done, fail)) });
    return;
  }
  if (!top && !openFolder(path.slice(0, path.lastIndexOf("/")), entry.name)) return;
  const reader = entry.createReader();
  for (;;) {
    const batch = await new Promise((done, fail) => reader.readEntries(done, fail));
    if (!batch.length) break;
    for (const item of batch) await walkEntry(item, `${path}/${item.name}`, files, false);
  }
}

// Opens a folder picker and gives back a function that reads the folder, each time it is called
async function pickFolder(input) {
  if (window.showDirectoryPicker) {
    const handle = await window.showDirectoryPicker({ id: "modpack" });
    return async () => tidyFolder(await walkHandle(handle));
  }
  const list = await pickWith(input);
  return Object.assign(async () => tidyFolder(list.map(file => ({ path: file.webkitRelativePath || file.name, file })).filter(item => useful(item.path))), { once: true });
}

async function pickFiles(input) {
  const list = await pickWith(input);
  return Object.assign(async () => list.map(file => ({ path: file.name, file })), { once: true });
}

function pickWith(input) {
  return new Promise((done, fail) => {
    input.value = "";
    input.onchange = () => input.files.length ? done([...input.files]) : fail(new DOMException("", "AbortError"));
    input.oncancel = () => fail(new DOMException("", "AbortError"));
    input.click();
  });
}

// Reading

function ask(target, message, progress) {
  return new Promise((done, fail) => {
    target.onmessage = ({ data }) => {
      if (data.progress) return progress(...data.progress);
      if (data.error) fail(new Error(data.error));
      else done(data.pack || data.hashes);
    };
    target.onerror = () => fail(new Error("The checker couldn't start. Refresh the page and try again."));
    target.postMessage({ id: 1, ...message });
  });
}

const newWorker = () => new Worker("assets/js/checker-read.js?v=2");

function busy(text, done = 0, total = 1) {
  $("check-busy").hidden = !text;
  $("busy-text").textContent = text;
  $("busy-bar").max = Math.max(total, 1);
  $("busy-bar").value = done;
}

function note(title, text, buttons = "", more = "") {
  $("check-note").hidden = !title;
  $("check-note").innerHTML = title ? `<h3>${escapeHTML(title)}</h3><p>${escapeHTML(text)}</p>${more}${buttons ? `<div class="actions">${buttons}</div>` : ""}` : "";
  if (title) $("check-note").scrollIntoView({ block: "nearest" });
}

const readStep = (done, total, name) => busy(`Reading ${total ? `${Math.min(done + 1, total)} of ${total}` : "files"}${name ? `: ${name}` : ""}`, done, total);

async function readFiles(files, target) {
  if (!files.length) throw new Error("There are no mods in there. Choose the mods folder, or the pack folder that holds it.");
  return ask(target, { files }, readStep);
}

async function start(load, { extra = [], keep = false } = {}) {
  const version = ++state.version;
  note("");
  busy("Opening your files");
  try {
    const files = [...await load(), ...extra];
    worker?.terminate();
    worker = newWorker();
    const pack = await readFiles(files, worker);
    if (version !== state.version) return;
    busy("");
    const { details } = pack;
    const here = pack.jars.length;
    const waiting = (details.downloads || []).filter(item => !extra.some(other => other.path === item.path));

    if (waiting.length && !extra.length) {
      const size = waiting.reduce((sum, item) => sum + (item.size || 0), 0);
      $("check-results").hidden = true;
      note(`${details.name || "This pack"} keeps its mods on Modrinth`, `The file lists ${plural(waiting.length, "mod")} that a launcher downloads later. They need to be downloaded here first, about ${sizeText(size)}. They are only used for this check and aren't saved.`, `<button type="button" class="btn" id="get-mods">Download and check ${waiting.length.toLocaleString("en-US")}</button>`);
      $("get-mods").onclick = () => getMods(load, waiting);
      return;
    }
    if (details.packed && details.listed > here) {
      $("check-results").hidden = true;
      showExport(pack);
      return;
    }
    if (!here) throw new Error("There are no mods in there. Choose the mods folder, or the pack folder that holds it.");

    if (!pack.jars.some(jar => Object.keys(jar.kinds).length || jar.inner.length || jar.type || jar.core || jar.optifine || jar.error)) throw new Error("There are no mods in that. Choose the mods folder, or a .zip of it.");

    const old = state.setup;
    Object.assign(state, { pack, online: {}, sample: false, again: load.once || extra.length ? null : load, picked: null, shut: new Set() });
    state.setup = keep && old ? old : { ...guessSetup(pack), server: false };
    if (keep && old && details.loaderVersion) state.setup.loaderVersion = details.loaderVersion;
    showSide();
    showPack();
  } catch (error) {
    if (version !== state.version) return;
    busy("");
    note("That didn't work", error.message);
  }
}

// What a CurseForge export can tell without the mod files

const CURSE_STEPS = link => `
  <h4>To check everything, use the app's folder</h4>
  <ol class="steps">
    <li>${link ? "Install the pack in the CurseForge app." : "In the CurseForge app, press Create Custom Profile, then import, and choose this file."}</li>
    <li>Let it finish downloading, then click the three dots near the Play button and choose <strong>Open Folder</strong>.</li>
    <li>Drag that folder onto this page.</li>
  </ol>
  <h4>Without the app, use the server pack</h4>
  <ol class="steps">
    <li>Open the pack's <strong>Files</strong> page on CurseForge and select the version you play.</li>
    <li>Look for a server pack under additional files, and download it. Not every pack has one.</li>
    <li>Drop that .zip here. It holds the real mod files, but usually leaves out client-only mods.</li>
  </ol>`;

function showExport({ jars, details }) {
  const addons = (details.addons || []).filter(item => item.mod);
  const guess = guessSetup({ jars, details });
  const bySlug = new Map(Object.entries(KNOWN_MODS).filter(([, mod]) => mod.curse).map(([id, mod]) => [mod.curse, id]));
  const ids = new Map(addons.map(item => [bySlug.get(item.slug) || item.slug.replaceAll("-", ""), item]));
  const found = [];
  if (details.repeats) found.push([`${plural(details.repeats, "project is", "projects are")} listed more than once`, "Two files of the same mod usually mean an old version was left in. Remove the older one in the app."]);
  for (const rule of KNOWN_CLASHES) {
    const pick = list => list.map(id => ids.get(id)).filter(Boolean);
    const [left, right] = [pick(rule.a), pick(rule.b)];
    if (left.length && right.length) found.push([rule.title, `${[...left, ...right].map(item => item.name).join(", ")}. ${rule.steps[0]}`]);
  }
  const items = [...addons].sort((a, b) => a.name.localeCompare(b.name));
  note(details.name ? `${details.name}: a first look` : "A first look at this export", `This is a CurseForge export for ${LOADERS[guess.loader]}${details.loaderVersion ? ` ${details.loaderVersion}` : ""} and Minecraft ${guess.mc}. It lists ${plural(details.listed, "project")} but leaves the files out, so missing mods and wrong versions can't be checked yet.`, "", `
    <h4>${found.length ? "Found so far" : "Nothing wrong in the list itself"}</h4>
    ${found.length ? `<ul>${found.map(([title, text]) => `<li><strong>${escapeHTML(title)}.</strong> ${escapeHTML(text)}</li>`).join("")}</ul>` : `<p>No project is listed twice${items.length ? ", and no well-known conflicts" : ""}.</p>`}
    ${items.length ? `<details><summary>${plural(items.length, "mod")} in the list</summary><ul class="export-list">${items.map(item => `<li>${item.url ? `<a href="${escapeHTML(item.url)}">${escapeHTML(item.name)}</a>` : escapeHTML(item.name)}</li>`).join("")}</ul></details>` : ""}
    ${CURSE_STEPS(false)}`);
}

function showCurseLink(slug) {
  $("check-results").hidden = true;
  note("CurseForge packs take one extra step", "CurseForge only hands mod files to apps with a private key, so a website can't fetch them from a link. Either way below works.", `<a class="btn" href="https://www.curseforge.com/minecraft/modpacks/${encodeURIComponent(slug)}/files" target="_blank" rel="noopener">Open the pack's files</a>`, CURSE_STEPS(true));
}

async function getMods(load, list) {
  const version = ++state.version;
  note("");
  const got = [];
  const failed = [];
  let next = 0;
  const work = async () => {
    while (next < list.length && version === state.version) {
      const item = list[next++];
      try {
        const url = new URL(item.url);
        if (url.protocol !== "https:") throw new Error();
        const response = await fetch(url);
        if (!response.ok) throw new Error();
        got.push({ path: item.path, file: await response.blob() });
      } catch {
        failed.push(item.path.split("/").at(-1));
      }
      busy(`Downloading ${got.length} of ${list.length}`, got.length + failed.length, list.length);
    }
  };
  busy(`Downloading 0 of ${list.length}`, 0, list.length);
  await Promise.all(Array.from({ length: 6 }, work));
  if (version !== state.version) return;
  if (!got.length) {
    busy("");
    note("The mods couldn't be downloaded", "Check your connection and try again, or install the pack in a launcher and choose its folder.");
    return;
  }
  await start(load, { extra: got });
  if (failed.length && state.pack) note(`${plural(failed.length, "mod")} couldn't be downloaded`, `The results may call them missing: ${failed.slice(0, 8).join(", ")}${failed.length > 8 ? ", and more" : ""}.`);
}

async function getJson(url, body) {
  const response = await fetch(url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(response.status === 404 ? "404" : response.status === 429 ? "Modrinth is busy. Wait a minute and try again." : "Modrinth didn't answer. Try again in a moment.");
  return response.json();
}

$("check-link").addEventListener("submit", async event => {
  event.preventDefault();
  const text = $("link-input").value.trim();
  const curse = text.match(/^(?:https?:\/\/)?(?:www\.)?curseforge\.com\/minecraft\/modpacks\/([\w-]+)/i);
  if (curse) {
    ++state.version;
    busy("");
    return showCurseLink(curse[1]);
  }
  const match = text.match(/^(?:https?:\/\/)?(?:www\.)?modrinth\.com\/(?:modpack|project)\/([\w!@$()`.+,"\-']+)(?:\/version\/([^/?#\s]+))?/i) || text.match(/^([\w.-]{3,64})$/);
  if (!match) return note("That isn't a modpack link", "Open the pack on modrinth.com or curseforge.com and copy its address. It looks like modrinth.com/modpack/name or curseforge.com/minecraft/modpacks/name.");
  const version = ++state.version;
  note("");
  busy("Looking the pack up on Modrinth");
  try {
    const list = await getJson(`${API}/project/${encodeURIComponent(match[1])}/version`);
    const pick = match[2] ? list.find(item => item.id === decodeURIComponent(match[2]) || item.version_number === decodeURIComponent(match[2])) : list.find(item => item.version_type === "release") || list[0];
    const file = pick?.files.find(item => item.primary && /\.mrpack$/i.test(item.filename)) || pick?.files.find(item => /\.mrpack$/i.test(item.filename));
    if (!file) throw new Error("That page isn't a modpack, or it has no files yet.");
    busy(`Downloading ${pick.name}`);
    const response = await fetch(file.url);
    if (!response.ok) throw new Error("The pack couldn't be downloaded. Try again in a moment.");
    const pack = [{ path: file.filename, file: await response.blob() }];
    if (version === state.version) start(async () => pack);
  } catch (error) {
    if (version !== state.version) return;
    busy("");
    note("That didn't work", error.message === "404" ? "Modrinth has no pack at that address. Check the link." : error instanceof TypeError ? "Modrinth couldn't be reached. Check your connection." : error.message);
  }
});

const choose = (picker, input, then) => async () => {
  try {
    then(await picker(input));
  } catch (error) {
    if (error.name !== "AbortError") note("That folder couldn't be opened", "Choose it again, or drag it onto the page.");
  }
};

$("pick-folder").onclick = choose(pickFolder, $("folder-input"), load => start(load));
$("pick-files").onclick = choose(pickFiles, $("files-input"), load => start(load));
$("check-again").onclick = () => start(state.again, { keep: true });

const drop = $("check-drop");
addEventListener("dragover", event => {
  if (![...event.dataTransfer.types].includes("Files")) return;
  event.preventDefault();
  drop.classList.add("over");
});
addEventListener("dragleave", event => { if (!event.relatedTarget) drop.classList.remove("over"); });
addEventListener("drop", event => {
  if (!event.dataTransfer.files.length && !event.dataTransfer.items.length) return;
  event.preventDefault();
  drop.classList.remove("over");
  const entries = [...event.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
  const loose = [...event.dataTransfer.files];
  start(async () => {
    if (!entries.length) return loose.map(file => ({ path: file.name, file }));
    const files = [];
    for (const entry of entries) await walkEntry(entry, entry.name, files, true);
    return entries.some(entry => entry.isDirectory) ? tidyFolder(files) : files;
  });
});

// Results

const sizeText = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6).toLocaleString("en-US")} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
const nameOf = jar => jar.mods?.[0]?.name || Object.values(jar.kinds)[0]?.mods[0]?.name || jar.file.replace(/\.(jar|zip).*$/i, "");
const versionOf = jar => jar.mods?.[0]?.version || Object.values(jar.kinds)[0]?.mods[0]?.version || "";
const safeLink = url => /^https:\/\//i.test(url || "") ? url : "";

function showPack() {
  const { setup, pack } = state;
  $("set-loader").innerHTML = Object.entries(LOADERS).map(([id, name]) => `<option value="${id}">${name}</option>`).join("");
  const versions = GAME_VERSIONS.includes(setup.mc) ? GAME_VERSIONS : [...GAME_VERSIONS, setup.mc].sort(compareVersions);
  $("set-mc").innerHTML = versions.toReversed().map(version => `<option>${escapeHTML(version)}</option>`).join("");
  $("set-loader").value = setup.loader;
  $("set-mc").value = setup.mc;
  $("set-loader-version").value = setup.loaderVersion;
  $("setup-from").textContent = pack.details.from ? `Read from ${pack.details.from}.` : "Worked out from the mods. Change them if they're wrong.";
  $("check-again").hidden = !state.again;
  $("online").hidden = state.sample;
  $("online-state").textContent = "";
  $("online-start").hidden = false;
  $("online-start").disabled = false;
  $("changes").innerHTML = "";
  $("mod-search").value = $("mod-show").value = "";
  $("copy-changes").hidden = true;
  $("check-results").hidden = false;
  showView("problems");
  check();
  $("verdict").focus({ preventScroll: true });
  $("check-results").scrollIntoView();
}

// Which jar needs which, for the wall and the mod list
function linkMods(result) {
  const byId = new Map();
  for (const mod of result.mods) for (const id of [mod.id, ...mod.provides]) byId.set(id, [...(byId.get(id) || []), mod.jar]);
  const links = new Map(result.jars.map(jar => [jar, { needs: new Map(), wants: new Map(), usedBy: new Set(), wantedBy: new Set() }]));
  for (const mod of result.mods) {
    const own = links.get(mod.jar);
    for (const need of mod.needs) {
      if (result.built.includes(need.id) || !["required", "optional"].includes(need.type)) continue;
      const providers = byId.get(need.id) || [];
      if (providers.includes(mod.jar)) continue;
      const hard = need.type === "required";
      (hard ? own.needs : own.wants).set(need.id, providers[0] || null);
      for (const jar of providers) (hard ? links.get(jar).usedBy : links.get(jar).wantedBy).add(mod.jar);
    }
  }
  return links;
}

function toneOf(jar) {
  return state.tones.get(jar) || (jar.off ? "off" : "fine");
}

function check() {
  const { pack, setup, online } = state;
  state.result = checkPack(pack, setup, online);
  state.links = linkMods(state.result);
  state.tones = new Map();
  for (const level of ["check", "server", "stop"]) {
    for (const issue of state.result.issues) {
      if (issue.level !== level) continue;
      // For a missing mod, the files listed are fine themselves but won't load
      issue.files.forEach(file => file.jar && !file.jar.off && state.tones.set(file.jar, level));
    }
  }
  showVerdict();
  showWall();
  showIssues();
  showMods();
  $("copy-report").dataset.copy = reportText();
}

const setupText = () => `${LOADERS[state.setup.loader]}${state.setup.loaderVersion ? ` ${state.setup.loaderVersion}` : ""} for Minecraft ${state.setup.mc}`;
const tally = () => Object.fromEntries(Object.keys(LEVELS).map(level => [level, state.result.issues.filter(issue => issue.level === level).length]));

function showVerdict() {
  const { result, pack, setup } = state;
  const counts = tally();
  const where = setup.server ? "server" : "pack";
  $("verdict-box").dataset.tone = counts.stop ? "stop" : counts.check || counts.server ? "check" : "fine";
  $("verdict").textContent = counts.stop ? `${plural(counts.stop, "problem")} will stop this ${where}`
    : counts.server ? `Ready for a server, once you leave ${plural(result.issues.find(issue => issue.level === "server").files.length, "mod")} out`
    : counts.check ? `Nothing stops this ${where}, but ${plural(counts.check, "thing is", "things are")} worth checking`
    : `No problems found in this ${where}`;
  const size = pack.jars.reduce((sum, jar) => sum + jar.size, 0);
  const loader = !setup.loaderVersion && result.needsLoader ? ` These mods need ${LOADERS[setup.loader]} ${result.needsLoader.replace(/-$/, "")} or newer.` : "";
  $("verdict-text").textContent = `${pack.details.name ? `${pack.details.name}: ` : ""}${plural(result.jars.length, "mod file")}, ${sizeText(size)}, ${setupText()}, on Java ${result.java}.${loader}${counts.stop ? "" : " Every mod has what it asks for. Start the game once to be sure."}`;
}

function showWall() {
  const order = { stop: 0, server: 1, check: 2, fine: 3, off: 4 };
  const jars = [...state.pack.jars].sort((a, b) => order[toneOf(a)] - order[toneOf(b)] || nameOf(a).localeCompare(nameOf(b)));
  const names = { stop: "Won't load", server: "Leave off the server", check: "Worth checking", fine: "Fine", off: "Turned off" };
  $("wall-key").innerHTML = Object.entries(names).map(([tone, name]) => [tone, name, jars.filter(jar => toneOf(jar) === tone).length]).filter(([, , count]) => count)
    .map(([tone, name, count]) => `<li data-tone="${tone}"><i></i>${count.toLocaleString("en-US")} ${name.toLowerCase()}</li>`).join("");
  // The mod list has the same mods in an order that suits a keyboard or screen reader
  $("wall").innerHTML = jars.map(jar => `<button type="button" tabindex="-1" aria-label="${escapeHTML(nameOf(jar))}" title="${escapeHTML(nameOf(jar))}" data-jar="${jar.key}" data-tone="${toneOf(jar)}"></button>`).join("");
  pickMod(state.picked);
}

function pickMod(key) {
  const jar = state.pack.jars[key];
  state.picked = jar ? jar.key : null;
  const wall = $("wall");
  wall.classList.toggle("chosen", Boolean(jar));
  const links = jar && state.links.get(jar);
  const linked = new Set(links ? [...links.needs.values(), ...links.usedBy].map(item => item?.key) : []);
  for (const button of wall.children) {
    button.classList.toggle("picked", Number(button.dataset.jar) === jar?.key);
    button.classList.toggle("linked", linked.has(Number(button.dataset.jar)));
  }
  $("mod-facts").innerHTML = jar ? `<h3>${escapeHTML(nameOf(jar))}</h3><p class="meta">${escapeHTML(jar.file)}</p>${factsHtml(jar)}` : "<p>Each block is a mod. Select one to see what it needs and what needs it.</p>";
}

const jarButton = (jar, text = nameOf(jar)) => `<button type="button" class="link" data-pick="${jar.key}">${escapeHTML(text)}</button>`;

function factsHtml(jar) {
  const rows = [];
  const row = (name, html) => { if (html) rows.push(`<div><dt>${name}</dt><dd>${html}</dd></div>`); };
  const links = state.links.get(jar);
  const info = state.online[jar.key];
  const mod = jar.mods?.[0] || Object.values(jar.kinds)[0]?.mods[0];
  const troubles = state.result.issues.filter(issue => issue.files.some(file => file.jar === jar));
  row("Problems", troubles.map(issue => escapeHTML(issue.title)).join("<br>"));
  row("What it does", escapeHTML((mod?.about || "").replace(/\s+/g, " ").replace(/§./g, "").trim().slice(0, 260)));
  row("Version", escapeHTML(versionOf(jar)));
  row("Mod id", escapeHTML((jar.mods || []).map(item => item.id).join(", ")));
  if (jar.off) row("State", "Turned off");
  if (links) {
    row("Needs", [...links.needs].map(([id, other]) => other ? jarButton(other) : `${escapeHTML(KNOWN_MODS[id]?.name || id)} (missing)`).join(" "));
    row("Works with", [...links.wants].filter(([, other]) => other).map(([, other]) => other).filter((other, i, all) => all.indexOf(other) === i).map(other => jarButton(other)).join(" "));
    row("Needed by", [...links.usedBy].map(other => jarButton(other)).join(" "));
    row("If you remove it", links.usedBy.size ? `${plural(links.usedBy.size, "other mod")} will stop loading.` : LIBRARY_MODS.has(mod?.id) ? "Nothing here asks for it. It is a library, so test the pack after." : "No other mod here asks for it. Its blocks and items disappear from worlds that use them.");
  }
  if (jar.side) row("Belongs on", jar.side === "client" ? `Players only, going by ${jar.sideFrom}` : jar.side === "server" ? `The server only, going by ${jar.sideFrom}` : info ? "Players and the server" : "Players and the server, unless its page says otherwise");
  const inside = jar.inner.flatMap(nested => Object.values(nested.kinds).flatMap(kind => kind.mods.map(item => item.name)));
  row("Packed inside", escapeHTML([...new Set(inside)].join(", ")));
  if (info?.update) row("Update", `<a href="${escapeHTML(info.update.url)}">${escapeHTML(info.update.version)} on Modrinth</a>`);
  const page = state.pack.details.pages?.[jar.file]?.url || safeLink(info?.page) || safeLink(mod?.link);
  row("Page", page && `<a href="${escapeHTML(page)}">${escapeHTML(new URL(page).hostname.replace("www.", ""))}</a>`);
  return `<dl class="facts">${rows.join("")}</dl>`;
}

$("wall").addEventListener("click", event => {
  const button = event.target.closest("[data-jar]");
  if (button) pickMod(Number(button.dataset.jar) === state.picked ? null : Number(button.dataset.jar));
});

$("check-results").addEventListener("click", event => {
  const button = event.target.closest("[data-pick]");
  if (!button) return;
  pickMod(Number(button.dataset.pick));
  if (!$("mod-facts").contains(button)) $("wall").scrollIntoView({ block: "start" });
});

// Problems

function showIssues() {
  const { issues } = state.result;
  const list = [];
  let level = "";
  issues.forEach((issue, i) => {
    if (issue.level !== level) {
      level = issue.level;
      const [title, text] = LEVELS[level];
      list.push(`<li class="level" data-tone="${level}"><h3>${title}</h3>${text ? `<p class="meta">${text}</p>` : ""}</li>`);
    }
    list.push(issueHtml(issue, i, issues.length));
  });
  $("issues").innerHTML = list.join("") || `<li class="level" data-tone="fine"><p>Nothing to fix. Try "For a server" if you plan to host this pack.</p></li>`;
}

function issueHtml(issue, i, total) {
  const open = state.shut.has(issue.title) ? false : issue.level === "stop" ? i < 6 || total < 10 : issue.level === "server";
  const fileRow = ({ jar, name, note: text, url }) => `<li>${jar ? `<button type="button" class="name" data-pick="${jar.key}">${escapeHTML(jar.file)}</button>` : escapeHTML(name)}${text || url ? `<small>${escapeHTML(text)}${url ? ` <a href="${escapeHTML(safeLink(url))}">Open</a>` : ""}</small>` : ""}</li>`;
  const names = issue.files.map(file => file.jar?.file || file.name);
  return `
    <li data-tone="${issue.level}">
      <details data-title="${escapeHTML(issue.title)}"${open ? " open" : ""}>
        <summary>${escapeHTML(issue.title)}</summary>
        <div class="issue-body">
          <p>${escapeHTML(issue.why)}</p>
          <div>
            <h4>How to fix it</h4>
            <ol>${listItems(issue.steps)}</ol>
            ${issue.links.length ? `<div class="actions">${issue.links.map(link => `<a href="${escapeHTML(link.url)}">${escapeHTML(link.name)}</a>`).join("")}</div>` : ""}
          </div>
          <div>
            <h4>${issue.kind === "missing" ? "Needed by" : names.length === 1 ? "File" : "Files"}</h4>
            <ul class="files">${issue.files.slice(0, 8).map(fileRow).join("")}</ul>
            ${issue.files.length > 8 ? `<details class="more"><summary>${issue.files.length - 8} more</summary><ul class="files">${issue.files.slice(8).map(fileRow).join("")}</ul></details>` : ""}
            ${names.length > 1 ? `<div class="actions"><button type="button" class="link" data-copy="${escapeHTML(names.join("\n"))}">Copy file names</button></div>` : ""}
          </div>
        </div>
      </details>
    </li>`;
}

$("issues").addEventListener("toggle", event => {
  const { title } = event.target.dataset;
  if (title) state.shut[event.target.open ? "delete" : "add"](title);
}, true);

// Mod list

function showMods() {
  const words = $("mod-search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const show = $("mod-show").value;
  const used = jar => state.links.get(jar)?.usedBy.size || 0;
  const keep = {
    trouble: jar => ["stop", "check", "server"].includes(toneOf(jar)),
    client: jar => jar.side === "client",
    library: jar => jar.mods?.some(mod => LIBRARY_MODS.has(mod.id)),
    alone: jar => !jar.off && !used(jar),
    update: jar => state.online[jar.key]?.update
  }[show] || (() => true);
  const sorts = { name: (a, b) => nameOf(a).localeCompare(nameOf(b)), used: (a, b) => used(b) - used(a) || nameOf(a).localeCompare(nameOf(b)), size: (a, b) => b.size - a.size };
  const list = state.pack.jars.filter(jar => {
    const text = `${nameOf(jar)} ${jar.file} ${(jar.mods || []).map(mod => `${mod.id} ${mod.name}`).join(" ")}`.toLowerCase();
    return keep(jar) && words.every(word => text.includes(word));
  }).sort(sorts[$("mod-sort").value]);
  $("mod-count").textContent = show === "update" && !Object.keys(state.online).length ? "Look the mods up on Modrinth first. The button is under Problems." : `Showing ${list.length.toLocaleString("en-US")} of ${plural(state.pack.jars.length, "mod file")}.`;
  $("mod-rows").innerHTML = list.map(jar => {
    const size = used(jar);
    return `<li data-tone="${toneOf(jar)}"><details data-row="${jar.key}"><summary><i></i><span><strong>${escapeHTML(nameOf(jar))}</strong><small>${escapeHTML(jar.file)}</small></span><span>${size ? `Needed by ${size}` : ""}${size && jar.side === "client" ? "<br>" : ""}${jar.side === "client" ? "Client only" : ""}</span><span>${sizeText(jar.size)}</span></summary></details></li>`;
  }).join("");
  document.querySelector('[data-view="mods"]').textContent = `Mods (${state.pack.jars.length.toLocaleString("en-US")})`;
  document.querySelector('[data-view="problems"]').textContent = `Problems (${state.result.issues.length})`;
}

$("mod-rows").addEventListener("toggle", event => {
  const row = event.target;
  if (row.open && row.dataset.row && !row.querySelector("dl")) row.insertAdjacentHTML("beforeend", factsHtml(state.pack.jars[row.dataset.row]));
}, true);

$("mod-search").addEventListener("input", showMods);
$("mod-show").addEventListener("change", showMods);
$("mod-sort").addEventListener("change", showMods);

// Settings and tabs

function showView(name) {
  for (const button of document.querySelectorAll("[data-view]")) {
    const on = button.dataset.view === name;
    button.setAttribute("aria-pressed", on);
    $(`view-${button.dataset.view}`).hidden = !on;
  }
}

document.querySelector(".check-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-view]");
  if (button) showView(button.dataset.view);
});

document.querySelector(".check-setup").addEventListener("click", event => {
  const button = event.target.closest("[data-server]");
  if (!button) return;
  state.setup.server = Boolean(button.dataset.server);
  showSide();
  check();
});

function showSide() {
  for (const button of document.querySelectorAll("[data-server]")) button.setAttribute("aria-pressed", Boolean(button.dataset.server) === Boolean(state.setup.server));
}

$("set-loader").addEventListener("change", event => {
  // A version number from one loader means nothing to another
  Object.assign(state.setup, { loader: event.target.value, loaderVersion: event.target.value === state.pack.details.loader ? state.pack.details.loaderVersion || "" : "" });
  $("set-loader-version").value = state.setup.loaderVersion;
  check();
});
$("set-mc").addEventListener("change", event => { state.setup.mc = event.target.value; check(); });
$("set-loader-version").addEventListener("change", event => {
  // People often paste "1.20.1-47.4.20"
  state.setup.loaderVersion = event.target.value.trim().replace(/^(neo)?forge-?|^fabric-?|^quilt-?/i, "").replace(new RegExp(`^${state.setup.mc.replaceAll(".", "\\.")}-`), "");
  event.target.value = state.setup.loaderVersion;
  check();
});

// Modrinth lookup, only when asked

$("online-start").onclick = async () => {
  const { pack, setup, version } = state;
  const button = $("online-start");
  const say = text => { if (version === state.version) $("online-state").textContent = text; };
  button.disabled = true;
  try {
    const jars = pack.jars.filter(jar => !jar.error);
    const hashes = await ask(worker, { hash: jars.map(jar => jar.key) }, (done, total) => say(`Making fingerprints, ${done} of ${total}`));
    say("Asking Modrinth");
    const list = Object.values(hashes);
    const [found, newest] = await Promise.all([
      getJson(`${API}/version_files`, { hashes: list, algorithm: "sha1" }),
      getJson(`${API}/version_files/update`, { hashes: list, algorithm: "sha1", loaders: setup.loader === "quilt" ? ["quilt", "fabric"] : [setup.loader], game_versions: [setup.mc] })
    ]);
    const ids = [...new Set(Object.values(found).map(item => item.project_id))];
    const projects = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      for (const item of await getJson(`${API}/projects?ids=${encodeURIComponent(JSON.stringify(ids.slice(i, i + 100)))}`)) projects.set(item.id, item);
    }
    if (version !== state.version || pack !== state.pack) return;
    const online = {};
    for (const jar of jars) {
      const hash = hashes[jar.key];
      const mine = found[hash];
      if (!mine) continue;
      const project = projects.get(mine.project_id);
      const page = project && `https://modrinth.com/mod/${project.slug}`;
      const next = newest[hash];
      const newer = next && next.id !== mine.id && !next.files.some(file => file.hashes.sha1 === hash) && next.date_published > mine.date_published && !(next.version_type !== "release" && mine.version_type === "release");
      // The file's own setting is more exact than the project's
      const sides = mine.environment === "client_only" ? { client: "required", server: "unsupported" }
        : mine.environment === "dedicated_server_only" ? { client: "unsupported", server: "required" }
        : mine.environment && mine.environment !== "unknown" ? { client: "", server: "" }
        : { client: project?.client_side, server: project?.server_side };
      online[jar.key] = { ...sides, page, update: newer && page ? { version: next.version_number, url: `${page}/version/${next.id}` } : null };
    }
    state.online = online;
    check();
    const known = Object.keys(online).length;
    button.hidden = true;
    say(`Modrinth knows ${known} of ${plural(jars.length, "file")}. ${known < jars.length ? "The rest may be CurseForge downloads or your own mods." : ""}`);
  } catch (error) {
    button.disabled = false;
    say(error instanceof TypeError ? "Modrinth couldn't be reached. Check your connection and try again." : error.message);
  }
};

// What changed

const compareWith = async load => {
  const box = $("changes");
  box.innerHTML = "<p class=\"meta\">Reading the older pack</p>";
  const other = newWorker();
  try {
    const files = await load();
    if (!files.length) throw new Error("There are no mods in there.");
    const pack = await ask(other, { files }, (done, total) => { box.innerHTML = `<p class="meta">Reading ${done} of ${total}</p>`; });
    if (!pack.jars.length) throw new Error("There are no mods in there.");
    showChanges(pack);
  } catch (error) {
    box.innerHTML = `<p class="notice">${escapeHTML(error.message)}</p>`;
  }
  other.terminate();
};

function showChanges(before) {
  const changes = comparePacks(before, state.pack, state.setup);
  const plain = mod => `${mod.name}${mod.version ? ` ${mod.version}` : ""}`;
  const moved = mod => mod.from && mod.version ? `${mod.name} ${mod.from} to ${mod.version}` : mod.name;
  const groups = [["Added", changes.added, plain], ["Updated", changes.updated, moved], ["Moved to an older version", changes.downgraded, moved], ["Removed", changes.removed, plain]].filter(([, list]) => list.length);
  $("changes").innerHTML = groups.map(([name, list, text]) => `<h3>${name} (${list.length})</h3><ul>${listItems(list.map(text))}</ul>`).join("") || "<p>Both copies have the same mods.</p>";
  $("copy-changes").hidden = !groups.length;
  $("copy-changes").dataset.copy = groups.map(([name, list, text]) => `### ${name}\n${list.map(mod => `- ${text(mod)}`).join("\n")}`).join("\n\n");
}

$("old-folder").onclick = choose(pickFolder, $("folder-input"), compareWith);
$("old-files").onclick = choose(pickFiles, $("files-input"), compareWith);

// Taking the results away

function reportText() {
  const { result, pack } = state;
  const lines = [`Modpack check${pack.details.name ? `: ${pack.details.name}` : ""}`, `${plural(result.jars.length, "mod file")}, ${setupText()}, checked ${state.setup.server ? "for a server" : "to play"}`];
  let level = "";
  for (const issue of result.issues) {
    if (issue.level !== level) lines.push("", LEVELS[level = issue.level][0].toUpperCase());
    lines.push("", issue.title, issue.why, ...issue.files.slice(0, 25).map(file => `- ${file.jar?.file || file.name}${file.note ? ` (${file.note})` : ""}`));
    if (issue.files.length > 25) lines.push(`- and ${issue.files.length - 25} more`);
    lines.push("To fix:", ...issue.steps.map((step, i) => `${i + 1}. ${step}`));
  }
  if (!result.issues.length) lines.push("", "No problems found.");
  return lines.join("\n");
}

$("save-list").onclick = () => {
  // A leading =, +, -, or @ would run as a formula in a spreadsheet
  const cell = value => { const text = String(value ?? "").replace(/^(?=[=+\-@\t\r])/, "'"); return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
  const rows = [["Name", "Version", "File", "Mod id", "Size in KB", "State", "Belongs on", "Needed by", "Page"]];
  for (const jar of [...state.pack.jars].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) {
    const tone = toneOf(jar);
    rows.push([nameOf(jar), versionOf(jar), jar.file, (jar.mods || []).map(mod => mod.id).join(" "), Math.round(jar.size / 1000), { stop: "Won't load", check: "Check", server: "Leave off the server", fine: "Fine", off: "Turned off" }[tone],
      jar.side === "client" ? "Players only" : jar.side === "server" ? "Server only" : "Both", state.links.get(jar)?.usedBy.size || 0, state.pack.details.pages?.[jar.file]?.url || state.online[jar.key]?.page || ""]);
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([`\uFEFF${rows.map(row => row.map(cell).join(",")).join("\r\n")}`], { type: "text/csv" }));
  link.download = `${(state.pack.details.name || "modpack").replace(/[^\w .-]+/g, "").trim() || "modpack"}-mods.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  const label = button.textContent;
  if (label === "Copied") return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Couldn't copy";
  }
  setTimeout(() => { button.textContent = label; }, 1800);
});

// A made-up pack that shows one of each common problem

function samplePack() {
  const need = (id, range, type = "required") => ({ id, type, range, style: "maven", side: "BOTH", reason: "" });
  const game = need("minecraft", "[1.20.1,1.21)");
  const forge = need("forge", "[47.1,)");
  let key = 0;
  const jar = (name, id, version, needs = [], more = {}) => {
    const { kind = "forge", about = "", ...rest } = more;
    const base = kind === "forge" ? [game, forge] : [];
    return {
      file: `${name.replace(/[^\w]+/g, "")}-${kind === "forge" ? "1.20.1" : "fabric-1.20.1"}-${version}.jar`, size: 40000 + ((key * 7919) % 97) * 61000,
      kinds: { [kind]: { mods: [{ id, name, version, about, needs: [...base, ...needs], provides: [], link: "", issues: "", authors: "" }], clientOnly: false, language: "javafml", languageRange: "[47,)" } },
      inner: [], java: 17, languages: false, type: "", core: false, optifine: false, folder: "", off: false, key: key++, ...rest
    };
  };
  const core = need("gearwork_core", "[2.0,)");
  const names = ["Amber Lanterns", "Basalt Bridges", "Birch & Brass", "Cargo Mules", "Chalk Marks", "Cinder Ovens", "Clockwork Doors", "Cobbled Roads", "Deep Cisterns", "Ferry Lines", "Glass Domes", "Harbor Cranes", "Honey Trade", "Iron Trellis", "Lamp Posts", "Mill Ponds", "Moss Gardens", "Orchard Rows", "Paper Maps", "Quarry Carts", "Rope Ladders", "Salt Flats", "Stone Circles", "Tidal Mills", "Town Bells", "Wicker Baskets", "Wind Vanes", "Wool Banners"];
  const jars = [
    jar("Gearwork Core", "gearwork_core", "2.3.0", [], { about: "Shared machine parts for the Gearwork mods." }),
    jar("Gearwork Presses", "gearwork_presses", "2.1.4", [core], { about: "Presses, rollers, and molds." }),
    jar("Gearwork Rails", "gearwork_rails", "3.0.1", [need("gearwork_core", "[2.5,)")], { about: "Switches, signals, and faster carts." }),
    jar("Copper Canals", "copper_canals", "1.4.2", [need("tideline", "[1.2,)")], { about: "Locks, sluices, and canal boats." }),
    jar("Harbor Lights", "harbor_lights", "0.9.1", [need("tideline", "[1.1,)")], { about: "Lighthouses that guide boats home." }),
    jar("Meadow Crops", "meadow_crops", "5.2.0", [], { about: "Twelve new crops and a drying rack." }),
    jar("Meadow Crops", "meadow_crops", "5.1.3", [], { about: "Twelve new crops and a drying rack." }),
    jar("Snowfall Sounds", "snowfall_sounds", "1.0.0", [], { kind: "fabric", about: "Muffled footsteps in snow." }),
    jar("Ember Vaults", "ember_vaults", "4.0.0", [], { java: 21, about: "Buried vaults with puzzle locks." }),
    jar("Old Kilns", "old_kilns", "2.0.0", [], { off: true, file: "OldKilns-1.20.1-2.0.0.jar.disabled" }),
    ...names.map((name, i) => jar(name, name.toLowerCase().replace(/[^a-z]+/g, "_"), `1.${i % 7}.${i % 4}`, i % 5 === 0 ? [core] : []))
  ];
  return { jars, skipped: [], clashes: [], details: { name: "Sample pack", mc: "1.20.1", loader: "forge", loaderVersion: "47.4.0", from: "the sample" } };
}

$("pick-sample").onclick = () => {
  ++state.version;
  busy("");
  note("");
  const pack = samplePack();
  Object.assign(state, { pack, online: {}, sample: true, again: null, picked: null, shut: new Set(), setup: { ...guessSetup(pack), server: false } });
  showSide();
  showPack();
};

// Instructions for each launcher

function showGuide(index) {
  $("guide-tabs").innerHTML = GUIDES.map(([name], i) => `<button type="button" data-guide="${i}" aria-pressed="${i === index}">${name}</button>`).join("");
  $("guide-steps").innerHTML = GUIDES[index][1].map(step => `<li>${step}</li>`).join("");
}

$("guide-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-guide]");
  if (!button) return;
  showGuide(Number(button.dataset.guide));
  document.querySelector(`[data-guide="${button.dataset.guide}"]`).focus();
});

showGuide(matchMedia("(pointer: coarse) and (max-width: 760px)").matches ? GUIDES.length - 1 : 0);
