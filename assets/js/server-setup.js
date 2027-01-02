// The page for server-setup.html. server-data.js has the facts, server-files.js writes the files,
// and server-steps.js writes the instructions.

const $ = id => document.getElementById(id);
const form = $("server-form");
const DRAFT = "gx-server-setup";

let setup = structuredClone(SERVER_DEFAULTS);
let people = { ops: [], friends: [] };
let icon = null;
let files = [];
let shownFile = "";
let shownView = "steps";
let found = {};

// Settings that come from a link, a file, or an old draft are checked one by one

const CHOICES = {
  type: Object.keys(SERVER_TYPES), mc: SERVER_VERSIONS, place: ["home", "vps", "host"], os: ["windows", "mac", "linux"], friends: ["home", "internet", "public"],
  shape: ["normal", "flat", "large", "amplified"], mode: ["survival", "creative", "adventure", "spectator"], difficulty: ["peaceful", "easy", "normal", "hard"]
};
const RANGES = { ram: [2, 512], memory: [0, 64], mods: [0, 1000], players: [1, 500], port: [1, 65535], sleep: [0, 101], view: [3, 32], simulation: [3, 32], spawn: [0, 1000], idle: [0, 1440], keepBackups: [1, 99] };

function checked(raw, base = SERVER_DEFAULTS) {
  const next = structuredClone(base);
  for (const [key, old] of Object.entries(SERVER_DEFAULTS)) {
    const value = raw?.[key];
    if (value === undefined || key === "extra") continue;
    if (CHOICES[key]) next[key] = CHOICES[key].includes(value) ? value : next[key];
    else if (RANGES[key]) next[key] = Number.isFinite(Number(value)) && value !== "" ? clampTo(Math.round(Number(value)), ...RANGES[key]) : next[key];
    else if (typeof old === "boolean") next[key] = value === true;
    else next[key] = String(value).replace(/[\r\n\0]/g, " ").slice(0, key === "seed" ? 64 : 200);
  }
  if (raw?.extra && typeof raw.extra === "object") {
    next.extra = Object.fromEntries(Object.entries(raw.extra).slice(0, 120).filter(([key, value]) => /^[\w.-]{1,64}$/.test(key) && typeof value === "string" && value.length <= 1000));
  }
  next.world = cleanName(next.world, "world");
  next.name = next.name.trim() || SERVER_DEFAULTS.name;
  if (!versionsFor(next.type).includes(next.mc)) next.mc = versionsFor(next.type).find(version => compareGame(version, next.mc) <= 0) || versionsFor(next.type).at(-1);
  if (next.place === "vps") next.os = "linux";
  if (next.place !== "home") next.playing = false;
  return next;
}

// Reading and filling the form

function fillForm() {
  $("set-mc").innerHTML = versionsFor(setup.type).map(version => `<option>${version}</option>`).join("");
  for (const field of form.elements) {
    const { name } = field;
    if (!(name in SERVER_DEFAULTS)) continue;
    if (field.type === "checkbox") field.checked = setup[name];
    else if (field.type === "radio") field.checked = field.value === setup[name];
    else if (document.activeElement !== field || field.tagName === "SELECT") field.value = name === "memory" && !setup.memory ? "" : setup[name];
  }
  $("type-about").textContent = SERVER_TYPES[setup.type].about;
  const own = setup.place !== "host";
  for (const part of document.querySelectorAll("[data-only]")) {
    const rules = { own, home: setup.place === "home", modded: isModded(setup.type), internet: setup.place === "home", osPick: setup.place === "home", nether: true };
    part.hidden = !rules[part.dataset.only];
  }
  for (const field of ["blocks", "pvp", "nether"]) form.elements[field].closest("label").hidden = false;
  form.elements.phantoms.closest("label").hidden = !from(setup.mc, "1.15");
  form.elements.sleep.closest("label").hidden = !from(setup.mc, "1.17");
  form.elements.simulation.closest("label").hidden = !from(setup.mc, "1.18");
}

function readNames(text) {
  const all = text.split(/[\s,;]+/).filter(Boolean);
  const good = [...new Set(all.filter(name => /^\w{3,16}$/.test(name)))];
  return { good: good.slice(0, 200), bad: all.filter(name => !/^\w{3,16}$/.test(name)) };
}

form.addEventListener("input", event => {
  const field = event.target;
  const { name } = field;
  if (name in SERVER_DEFAULTS) {
    const value = field.type === "checkbox" ? field.checked : field.value;
    if (RANGES[name] && field.tagName !== "SELECT" && value === "" && name !== "memory") return;
    const raw = { ...setup, [name]: name === "memory" && value === "" ? 0 : value };
    if (name === "place" && value === "home") raw.os = "windows";
    setup = checked(raw);
    refresh();
  } else if (name === "ops" || name === "friendNames") {
    readPeople();
    refresh();
  } else if (name === "eula") refresh();
});

// Numbers are only tidied once someone leaves the box
form.addEventListener("change", fillForm);
form.addEventListener("submit", event => event.preventDefault());

function readPeople() {
  const ops = readNames(form.elements.ops.value);
  const friends = readNames(form.elements.friendNames.value);
  people = { ops: ops.good, friends: friends.good };
  const bad = [...ops.bad, ...friends.bad];
  $("names-note").textContent = bad.length ? `Not a Java Edition name: ${bad.slice(0, 5).join(", ")}. Names have 3 to 16 letters, numbers, or underscores.` : "";
}

// The entry players see in their server list

function motdHtml(text) {
  let color = "#aaaaaa";
  let style = new Set();
  let html = "";
  for (const part of text.split(/(§[\s\S])/)) {
    if (/^§/.test(part)) {
      const code = part[1].toLowerCase();
      const row = TEXT_COLORS.find(([key]) => key === code);
      if (row) [color, style] = [row[2], new Set()];
      else if (code === "r") [color, style] = ["#aaaaaa", new Set()];
      else if ("lmno".includes(code)) style.add(code);
    } else if (part) {
      const line = [style.has("n") && "underline", style.has("m") && "line-through"].filter(Boolean).join(" ");
      html += `<span style="color:${color}${style.has("l") ? ";font-weight:700" : ""}${style.has("o") ? ";font-style:italic" : ""}${line ? `;text-decoration:${line}` : ""}">${escapeHTML(part)}</span>`;
    }
  }
  return html || "&nbsp;";
}

// Width in the game's own letters. A line holds about 270.
function motdWidth(text) {
  let width = 0;
  let bold = false;
  const plain = text.replace(/§([\s\S])/g, (all, code) => `\0${code}`);
  for (let i = 0; i < plain.length; i++) {
    if (plain[i] === "\0") {
      const code = plain[++i]?.toLowerCase();
      if (code === "l") bold = true;
      else if (/[\da-fr]/.test(code)) bold = false;
      continue;
    }
    const char = plain[i];
    width += (/[i!:.;,'|]/.test(char) ? 2 : /[l`]/.test(char) ? 3 : /[It\[\] ]/.test(char) ? 4 : /[fk<>()"*{}]/.test(char) ? 5 : /[@~]/.test(char) ? 7 : 6) + (bold ? 1 : 0);
  }
  return width;
}

function showEntry() {
  $("entry-name").textContent = setup.name;
  $("entry-lines").innerHTML = `<p>${motdHtml(setup.line1)}</p><p>${motdHtml(setup.line2)}</p>`;
  $("entry-players").textContent = `0/${setup.players}`;
  $("entry-icon").innerHTML = icon ? `<img src="${icon.url}" alt="" width="64" height="64">` : `<span>${escapeHTML([...setup.name.replace(/[^\p{L}\p{N}]/gu, "")][0]?.toUpperCase() || "M")}</span>`;
  const long = [setup.line1, setup.line2].map((line, i) => motdWidth(line) > 270 ? i + 1 : 0).filter(Boolean);
  $("motd-note").textContent = long.length ? `Line ${long.join(" and line ")} is too long and will be cut off in the game.` : "";
}

// Color buttons write codes where the cursor was

let motdField = form.elements.line1;
for (const field of [form.elements.line1, form.elements.line2]) field.addEventListener("focus", () => { motdField = field; });

$("motd-codes").innerHTML = [...TEXT_COLORS.map(([code, name, hex]) => `<button type="button" data-code="${code}" aria-label="${name}" title="${name}" style="background:${hex}"></button>`),
  ...[["l", "Bold"], ["o", "Italic"], ["n", "Underline"], ["r", "Reset"]].map(([code, name]) => `<button type="button" class="style" data-code="${code}">${name}</button>`)].join("");

$("motd-codes").addEventListener("click", event => {
  const button = event.target.closest("[data-code]");
  if (!button) return;
  const at = motdField.selectionStart ?? motdField.value.length;
  motdField.setRangeText(`§${button.dataset.code}`, at, at, "end");
  motdField.focus();
  motdField.dispatchEvent(new Event("input", { bubbles: true }));
});

$("icon-pick").onclick = () => $("icon-file").click();
$("icon-clear").onclick = () => { icon = null; $("icon-clear").hidden = true; refresh(); };
$("icon-file").onchange = async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const picture = await createImageBitmap(file);
    const side = Math.min(picture.width, picture.height);
    const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
    const draw = canvas.getContext("2d");
    draw.imageSmoothingEnabled = side > 64;
    draw.imageSmoothingQuality = "high";
    draw.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 64, 64);
    const blob = await new Promise(done => canvas.toBlob(done, "image/png"));
    icon = { url: canvas.toDataURL("image/png"), bytes: new Uint8Array(await blob.arrayBuffer()) };
    $("icon-clear").hidden = false;
    $("icon-note").textContent = "";
  } catch {
    $("icon-note").textContent = "That picture couldn't be opened. Try a PNG or JPG.";
  }
  refresh();
};

// Memory bar and advice

function showPlan() {
  const plan = memoryPlan(setup);
  const own = setup.place !== "host";
  $("plan-memory").textContent = own ? `${plan.server} GB for the server` : `About ${plan.advice} GB for the server`;
  $("plan-java").textContent = `Java ${javaNeeds(setup).best}`;
  $("plan-bar").hidden = !own;
  if (own) {
    const parts = [["system", "System", plan.system], ["game", "Your game", plan.game], ["server", "Server and Java", plan.server + plan.overhead], ["free", "Free", Math.max(0, plan.free)]].filter(([, , size]) => size);
    const total = parts.reduce((sum, [, , size]) => sum + size, 0);
    $("plan-bar").innerHTML = `<div class="bar${plan.free < 0 ? " over" : ""}">${parts.map(([kind, , size]) => `<i class="${kind}" style="width:${size / total * 100}%"></i>`).join("")}</div><ul>${parts.map(([kind, name, size]) => `<li><i class="${kind}"></i>${name} ${size} GB</li>`).join("")}</ul>`;
  }
  form.elements.memory.placeholder = `${plan.server} (suggested)`;
  const advice = serverAdvice(setup, people);
  $("advice").innerHTML = advice.map(item => `<li class="${item.level}">${escapeHTML(item.text)}</li>`).join("") || '<li class="good">Nothing to fix in these settings.</li>';
}

// Files

function buildFiles() {
  const windows = setup.os === "windows";
  const own = setup.place !== "host";
  const eula = form.elements.eula.checked && own;
  const steps = serverSteps(setup, people, { eula, icon: Boolean(icon) });
  const list = [{ name: "server.properties", body: propertiesFile(setup) }];
  if (own) {
    list.unshift(windows ? { name: "start.bat", body: startBat(setup) } : { name: "start.sh", body: startSh(setup) });
    if (usesArgsFile(setup) || (setup.type !== "forge" && javaNeeds(setup).least >= 9)) list.push({ name: "user_jvm_args.txt", body: jvmFile(setup) });
    if (setup.backup) list.push(windows ? { name: "backup.bat", body: backupBat(setup) } : { name: "backup.sh", body: backupSh(setup) });
    if (setup.os === "linux") list.push({ name: "minecraft.service", body: serviceFile(setup) });
    if (eula) list.push({ name: "eula.txt", body: "# Accepted by the server's owner in the Server Setup Builder. https://aka.ms/MinecraftEULA\neula=true\n" });
  }
  const commands = consoleCommands(setup, people);
  if (commands.length) list.push({ name: "console-commands.txt", body: commands.join("\r\n") + "\r\n" });
  if (icon) list.push({ name: "server-icon.png", body: icon.bytes });
  list.push({ name: "INSTRUCTIONS.txt", body: stepsText(setup, steps) });
  files = list;
  return steps;
}

function showFiles() {
  const readable = files.filter(file => typeof file.body === "string");
  if (!readable.some(file => file.name === shownFile)) shownFile = readable[0].name;
  $("file-tabs").innerHTML = readable.map(file => `<button type="button" data-file="${file.name}" aria-pressed="${file.name === shownFile}">${file.name}</button>`).join("");
  const body = readable.find(file => file.name === shownFile).body.replaceAll("\r\n", "\n");
  $("file-body").textContent = body;
  $("copy-file").dataset.copy = body;
}

function showSteps(steps) {
  $("server-steps").innerHTML = steps.map(step => `
    <li>
      <h3>${escapeHTML(step.title)}</h3>
      ${step.text.map(text => `<p>${text}</p>`).join("")}
      ${step.action === "server" ? '<p class="server-link" id="server-link"></p>' : ""}
      ${step.action === "download" ? '<p><button type="button" class="link" data-zip>Download your files</button></p>' : ""}
      ${step.links ? `<p class="links">${step.links.map(link => `<a href="${escapeHTML(link.url)}" target="_blank" rel="noopener">${escapeHTML(link.name)}</a>`).join("")}</p>` : ""}
      ${step.code ? `<div class="code"><pre tabindex="0" role="group" aria-label="Commands to copy">${escapeHTML(step.code)}</pre><button type="button" class="link" data-copy="${escapeHTML(step.code)}">Copy</button></div>` : ""}
    </li>`).join("");
  showServerLink();
}

const zipName = () => `${cleanName(setup.name, "minecraft-server").toLowerCase().replace(/ +/g, "-")}.zip`;

function saveZip() {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(makeZip(files));
  link.download = setup.place === "vps" ? "minecraft-server.zip" : zipName();
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

document.addEventListener("click", event => { if (event.target.closest("[data-zip]")) saveZip(); });

$("file-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-file]");
  if (!button) return;
  shownFile = button.dataset.file;
  showFiles();
  document.querySelector(`[data-file="${CSS.escape(shownFile)}"]`).focus();
});

document.querySelector(".server-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  shownView = button.dataset.view;
  for (const other of document.querySelectorAll("[data-view]")) other.setAttribute("aria-pressed", other === button);
  $("view-steps").hidden = shownView !== "steps";
  $("view-files").hidden = shownView !== "files";
});

// The newest download, straight from each project

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

async function findServer({ type, mc }) {
  if (type === "vanilla") {
    const list = await getJson("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json");
    const details = await getJson(list.versions.find(version => version.id === mc).url);
    return { name: "server.jar", url: details.downloads.server.url, from: "Mojang" };
  }
  if (type === "paper") {
    const build = await getJson(`https://fill.papermc.io/v3/projects/paper/versions/${mc}/builds/latest`);
    const file = build.downloads["server:default"];
    return { name: file.name, url: file.url, from: "PaperMC", test: build.channel !== "STABLE" };
  }
  if (type === "fabric") {
    const [loaders, installers] = await Promise.all([getJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}`), getJson("https://meta.fabricmc.net/v2/versions/installer")]);
    const loader = (loaders.find(item => item.loader.stable) || loaders[0]).loader.version;
    const installer = (installers.find(item => item.stable) || installers[0]).version;
    return { name: `Fabric server for ${mc}, loader ${loader}`, url: `https://meta.fabricmc.net/v2/versions/loader/${mc}/${loader}/${installer}/server/jar`, from: "Fabric" };
  }
  if (type === "neoforge") {
    const [, a, b = 0, c = 0] = mc.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/).map(part => part === undefined ? undefined : Number(part));
    const start = a === 1 ? `${b}.${c}.` : `${a}.${b}.${c}.`;
    const { version } = await getJson(`https://maven.neoforged.net/api/maven/latest/version/releases/net/neoforged/neoforge?filter=${start}`);
    if (!version?.startsWith(start)) throw new Error("none");
    return { name: `neoforge-${version}-installer.jar`, url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`, from: "NeoForge", test: /beta|alpha/.test(version) };
  }
  return null;
}

let lookup = 0;
async function showServerLink() {
  const key = `${setup.type} ${setup.mc}`;
  const show = () => {
    const spot = $("server-link");
    if (!spot || key !== `${setup.type} ${setup.mc}`) return;
    const item = found[key];
    spot.innerHTML = item?.url && /^https:\/\//.test(item.url) ? `<a class="btn secondary" href="${escapeHTML(item.url)}" rel="noopener">Download ${escapeHTML(item.name)}</a><span class="meta">Newest build, from ${item.from}.${item.test ? " It is still a test build." : ""}</span>` : "";
  };
  if (key in found) return show();
  const mine = ++lookup;
  // Wait until someone settles on a version
  await new Promise(done => setTimeout(done, 400));
  if (mine !== lookup) return;
  try {
    found[key] = await findServer(setup);
  } catch {
    found[key] = null;
  }
  show();
}

// Every other setting

function showAll() {
  const words = $("prop-search").value.trim().toLowerCase();
  const main = mainProperties(setup);
  const known = SERVER_PROPERTIES.filter(([key]) => !(key in main) && propertyExists(key, setup.mc));
  const unknown = Object.keys(setup.extra).filter(key => !SERVER_PROPERTIES.some(([name]) => name === key));
  const rows = [...known, ...unknown.map(key => [key, "", "", "", "text", "From the file you opened."])].filter(([key, , , , , about]) => `${key} ${about}`.toLowerCase().includes(words));
  $("prop-count").textContent = `${rows.length} settings in Minecraft ${setup.mc}. ${Object.keys(setup.extra).filter(key => !(key in main)).length} changed.`;
  $("prop-rows").innerHTML = rows.map(([key, normal, , , kind, about]) => {
    const value = setup.extra[key] ?? normal;
    const options = kind === "flag" ? ["true", "false"] : Array.isArray(kind) ? kind : null;
    const control = options ? `<select data-prop="${escapeHTML(key)}" aria-label="${escapeHTML(key)}">${(options.includes(value) ? options : [value, ...options]).map(option => `<option${option === value ? " selected" : ""}>${escapeHTML(option)}</option>`).join("")}</select>`
      : `<input data-prop="${escapeHTML(key)}" aria-label="${escapeHTML(key)}" value="${escapeHTML(value)}"${kind === "number" ? ' inputmode="numeric"' : ""}${key === "rcon.password" ? " disabled placeholder=\"Set it in the file\"" : ""} autocomplete="off" spellcheck="false">`;
    return `<li${key in setup.extra ? ' class="changed"' : ""}><div><strong>${escapeHTML(key)}</strong><p>${escapeHTML(about)}</p></div>${control}</li>`;
  }).join("");
}

$("prop-search").addEventListener("input", showAll);
$("prop-rows").addEventListener("change", event => {
  const { prop } = event.target.dataset;
  if (!prop) return;
  const row = SERVER_PROPERTIES.find(([key]) => key === prop);
  let value = event.target.value.slice(0, 1000);
  if (row?.[4] === "number" && !/^-?\d+$/.test(value.trim())) value = row[1];
  setup.extra = { ...setup.extra, [prop]: value };
  if (row && value === row[1]) delete setup.extra[prop];
  event.target.value = value;
  event.target.closest("li").classList.toggle("changed", prop in setup.extra);
  refresh(false);
});
$("all-settings").addEventListener("toggle", () => { if ($("all-settings").open) showAll(); });

// Starting points, files to open, and links

$("presets").innerHTML = SERVER_PRESETS.map((preset, i) => `<li><button type="button" data-preset="${i}"><strong>${preset.name}</strong><span>${preset.about}</span></button></li>`).join("");
$("presets").addEventListener("click", event => {
  const button = event.target.closest("[data-preset]");
  if (!button) return;
  // Keep what belongs to the person and their computer
  const { place, os, ram, playing, name, line1, line2, world, seed, port } = setup;
  const preset = SERVER_PRESETS[button.dataset.preset].set;
  setup = checked({ ...SERVER_DEFAULTS, place, os, ram, playing, name, line1, line2, world, seed, port, ...preset });
  refresh();
  for (const other of document.querySelectorAll("[data-preset]")) other.setAttribute("aria-pressed", other === button);
});

$("open-file").onclick = () => $("prop-file").click();
$("prop-file").onchange = async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const values = file.size < 200000 ? readProperties(await file.text()) : {};
  const known = Object.keys(values).filter(key => SERVER_PROPERTIES.some(([name]) => name === key)).length;
  if (known < 3) {
    $("open-note").textContent = "That doesn't look like a server.properties file.";
    return;
  }
  delete values["rcon.password"];
  delete values["management-server-secret"];
  delete values["management-server-tls-keystore-password"];
  setup = checked(setupFromProperties(values, setup), setup);
  setup.extra = setupFromProperties(values, setup).extra;
  $("open-note").textContent = `Opened ${file.name} with ${Object.keys(values).length} settings. Passwords were left out. Check that the version above is right.`;
  refresh();
};

const toCode = text => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromCode = code => new TextDecoder().decode(Uint8Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0)));

// Player names, the icon, and remote console settings are never put in a link
function shareLink() {
  const changed = Object.fromEntries(Object.entries(setup).filter(([key, value]) => key !== "extra" && value !== SERVER_DEFAULTS[key]));
  const extra = Object.fromEntries(Object.entries(setup.extra).filter(([key]) => !/rcon|management|server-ip/.test(key)));
  if (Object.keys(extra).length) changed.extra = extra;
  return `${location.origin}${location.pathname}#s=${toCode(JSON.stringify(changed))}`;
}

$("start-over").onclick = () => {
  setup = structuredClone(SERVER_DEFAULTS);
  form.elements.ops.value = form.elements.friendNames.value = "";
  icon = null;
  $("icon-clear").hidden = true;
  $("open-note").textContent = "";
  readPeople();
  history.replaceState(null, "", location.pathname);
  refresh();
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

function refresh(all = true) {
  fillForm();
  showEntry();
  showPlan();
  const steps = buildFiles();
  showSteps(steps);
  showFiles();
  if (all && $("all-settings").open) showAll();
  for (const button of document.querySelectorAll("[data-preset]")) button.setAttribute("aria-pressed", "false");
  const seed = setup.seed.trim();
  $("seed-link").hidden = !seed;
  $("seed-link").href = `seed-map.html?seed=${encodeURIComponent(seed)}&version=${encodeURIComponent(setup.mc)}`;
  $("result-title").textContent = `${SERVER_TYPES[setup.type].name} ${setup.mc}, ready to set up`;
  $("copy-link").dataset.copy = shareLink();
  try {
    localStorage.setItem(DRAFT, JSON.stringify(setup));
  } catch { /* The draft is only a convenience */ }
}

try {
  const code = location.hash.match(/^#s=([\w-]+)$/)?.[1];
  const seed = new URLSearchParams(location.search).get("seed");
  setup = checked(code ? JSON.parse(fromCode(code)) : JSON.parse(localStorage.getItem(DRAFT) || "{}"));
  if (seed) setup.seed = seed.slice(0, 64);
} catch {
  setup = structuredClone(SERVER_DEFAULTS);
}
refresh();
