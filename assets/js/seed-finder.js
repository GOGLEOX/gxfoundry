// Seed finder on seed-finder.html. finder-worker.js does the searching,
// seed-worker.js draws the result maps.

const $ = id => document.getElementById(id);

const WANTS = { must: 0, avoid: 1, nice: 2 };
const KINDS = { structure: 1, at: 2, near: 3, cover: 4, variety: 5, pair: 6, stronghold: 7, flat: 8, peak: 9, island: 10, slime: 11, ore: 12, giant: 13 };
const MAX_RULES = 16;

const STYLES = {
  village: [["", "any"], [1, "plains"], [2, "desert"], [35, "savanna"], [5, "taiga"], [12, "snowy"]],
  bastion: [["", "any type"], [2, "treasure room"], [0, "housing units"], [1, "hoglin stables"], [3, "bridge"]]
};
const FLAGS = {
  village: [1, "Abandoned only", ENGINE.V1_13 - 3],
  igloo: [2, "With basement only", 2],
  portal0: [4, "Giant only", ENGINE.V1_16]
};

const structureId = item => `${item.key}${item.dim}`;
const structures = new Map(SEED_STRUCTURES.map(item => [structureId(item), item]));

// Groups offered at the top of the biome picker
const BIOME_GROUPS = [
  ["Cherry", [185]], ["Any jungle", [21, 22, 23, 149, 151, 168, 169]], ["Any badlands", [37, 38, 39, 165, 166, 167]],
  ["Snowy land", [12, 13, 30, 31, 140, 158, 178, 179, 180, 181]], ["High peaks", [180, 181, 182]], ["Any ocean", [0, 10, 24, 44, 45, 46, 47, 48, 49, 50]],
  ["Warm water", [44, 45, 47, 48]], ["Forests", [4, 18, 27, 28, 29, 132, 155, 156, 157, 186, 188]], ["Open land", [1, 129, 177, 35, 36, 12]],
  ["Any swamp", [6, 134, 184]], ["Mushroom", [14, 15]], ["Caves", [174, 175, 183, 187, 189]]
];

const PRESETS = [
  { name: "Blossom village", icon: "village", text: "Cherry trees and a village by spawn", since: 15, rules: [{ kind: "near", biomes: [185], radius: 200 }, { kind: "structure", item: "village0", radius: 250 }] },
  { name: "Speedrun", icon: "portal", text: "Village, portal, fortress, and bastion close by", since: 9, rules: [{ kind: "structure", item: "village0", radius: 160 }, { kind: "structure", item: "portal0", radius: 160 }, { kind: "structure", item: "fortress-1", radius: 160 }, { kind: "structure", item: "bastion-1", radius: 200 }, { kind: "stronghold", radius: 1800, want: "nice" }] },
  { name: "Lone island", icon: "shipwreck", text: "Start on a small island, with a shipwreck near", since: 6, rules: [{ kind: "island", width: 400 }, { kind: "structure", item: "shipwreck0", radius: 400 }, { kind: "structure", item: "treasure0", radius: 400, want: "nice" }] },
  { name: "Flat and friendly", icon: "spawn", text: "Level building land next to a village", since: 0, rules: [{ kind: "flat", radius: 150, amount: 80 }, { kind: "structure", item: "village0", radius: 350 }] },
  { name: "Explorer", icon: "mansion", text: "Mansion, ancient city, and trial chambers in reach", since: 17, rules: [{ kind: "structure", item: "mansion0", radius: 900 }, { kind: "structure", item: "city0", radius: 500 }, { kind: "structure", item: "trial0", radius: 300 }, { kind: "structure", item: "outpost0", radius: 800, want: "nice" }] },
  { name: "Mushroom start", icon: "geode", text: "Mushroom fields within a short boat ride", since: 0, rules: [{ kind: "near", biomes: [14], radius: 350 }] },
  { name: "Mountain home", icon: "igloo", text: "A village under tall snowy peaks", since: 12, rules: [{ kind: "peak", radius: 400, height: 180 }, { kind: "structure", item: "village0", radius: 300 }, { kind: "cover", biomes: [12, 178, 179, 180, 181, 182], radius: 400, amount: 30 }] },
  { name: "Pale garden", icon: "mansion", text: "Pale garden and a woodland mansion", since: 19, rules: [{ kind: "near", biomes: [186], radius: 250 }, { kind: "structure", item: "mansion0", radius: 900 }] },
  { name: "Twin witch huts", icon: "hut", text: "Two huts side by side for a witch farm", since: 6, rules: [{ kind: "pair", item: "hut0", other: "hut0", amount: 2, distance: 200, radius: 2500 }] },
  { name: "Treasure bastion", icon: "bastion", text: "Treasure room bastion right through the portal", since: 9, rules: [{ kind: "structure", item: "bastion-1", style: 2, radius: 150 }, { kind: "structure", item: "village0", radius: 250 }] },
  { name: "Bit of everything", icon: "camp", text: "As many biomes as possible around spawn", since: 0, rules: [{ kind: "variety", radius: 800, amount: 20 }, { kind: "structure", item: "village0", radius: 300 }] },
  { name: "Lucky portal", icon: "stronghold", text: "A stronghold with four or more eyes in place", since: 0, rules: [{ kind: "stronghold", radius: 2500, eyes: 4 }] }
];

const search = {
  version: SEED_VERSIONS.find(version => version.id === "1.21.1"),
  rules: [],
  running: false,
  started: false,
  workers: [],
  doneWorkers: 0,
  tried: 0,
  placed: 0,
  time: 0,
  since: 0,
  rates: new Map(),
  results: [],
  goal: 24,
  tab: "results"
};

let available = new Map(); // biome id to dimension, for the chosen version
let nextId = 1;

// One worker for maps and lookups

const maps = (() => {
  const worker = new Worker("assets/js/seed-worker.js?v=2");
  const waiting = new Map();
  let next = 0;
  worker.onmessage = ({ data }) => {
    const { resolve, reject } = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) reject(new Error(data.error));
    else resolve(data.result);
  };
  worker.onerror = () => problem("The seed engine didn't start. Try refreshing the page, or use a current version of your browser.");
  return (job, world, options = {}) => new Promise((resolve, reject) => {
    waiting.set(++next, { resolve, reject });
    worker.postMessage({ id: next, job, world, ...options });
  });
})();

function problem(text) {
  $("find-problem").textContent = text;
  $("find-problem").hidden = !text;
}

// Rules

function makeRule(from) {
  const base = { id: nextId++, want: "must", radius: 300, amount: 1 };
  const extra = {
    structure: { style: "", flag: false },
    pair: { amount: 2, distance: 200, radius: 2000 },
    cover: { amount: 50 },
    variety: { amount: 12, radius: 600 },
    flat: { amount: 75, radius: 150 },
    peak: { height: 160, radius: 400 },
    island: { width: 400 },
    stronghold: { eyes: 0, radius: 1800 },
    slime: { amount: 4, radius: 64 },
    ore: { ore: "diamond" },
    giant: { ore: "iron", radius: 150 }
  }[from.kind];
  return { ...base, ...extra, ...from };
}

function ruleDim(rule) {
  if (rule.item) return structures.get(rule.item).dim;
  if (rule.kind === "ore") return SEED_ORES.find(ore => ore.key === rule.ore).dim;
  if (rule.biomes && rule.biomes.length) return available.get(rule.biomes.find(id => available.has(id))) ?? rule.dim ?? 0;
  return rule.dim || 0;
}

function fromText(dim) {
  if (dim === 1) return "of the End's center";
  if ($("find-from").value === "point") return dim ? "of your point, on the Nether side" : "of your point";
  return dim ? "of where a spawn portal leads" : "of spawn";
}

// What stops a rule from working, if anything
function ruleProblem(rule) {
  const engine = search.version.engine;
  const label = search.version.label;
  for (const id of [rule.item, rule.other]) {
    const item = id && structures.get(id);
    if (item && engine < item.since) return `${item.name} is not in ${label}.`;
  }
  if (["at", "near", "cover"].includes(rule.kind)) {
    if (!rule.biomes.length) return "Choose at least one biome.";
    if (available.size) {
      const missing = rule.biomes.filter(id => !available.has(id));
      if (missing.length === rule.biomes.length) return `${missing.map(biomeName).join(", ")} is not in ${label}.`;
    }
  }
  if (rule.kind === "giant" && engine < ENGINE.V1_18) return "Giant veins need 1.18 or newer.";
  if (rule.kind === "ore") {
    if (engine < ENGINE.V1_13) return "Ore counts need 1.13 or newer.";
    const ore = SEED_ORES.find(entry => entry.key === rule.ore);
    if (engine < (ore.since || 0)) return `${ore.name} is not in ${label}.`;
  }
  if (rule.kind === "stronghold" && rule.want !== "avoid" && $("find-from").value === "spawn" && rule.radius < (engine >= 2 ? 1000 : 400)) {
    return `Strongholds are never that close. Try ${engine >= 2 ? "1,500" : "700"} blocks or more.`;
  }
  if (rule.item === "endcity1" && rule.radius < 1000) return "End cities start about 1,000 blocks out.";
  return "";
}

function toEngine(rule) {
  const item = rule.item && structures.get(rule.item);
  const other = rule.other && structures.get(rule.other);
  const mask = new Array(8).fill(0);
  (rule.biomes || []).forEach(id => { mask[id >> 5] |= 1 << (id & 31); });
  const ore = rule.ore && SEED_ORES.find(entry => entry.key === rule.ore);
  const flags = rule.flag && item ? (FLAGS[item.key] || FLAGS[rule.item] || [0])[0] : 0;
  const amount = { peak: rule.height, stronghold: rule.eyes, at: 1, near: 1, island: 1, giant: 1 }[rule.kind] ?? rule.amount;
  const radius = rule.kind === "island" ? Math.round(rule.width / 2) : rule.kind === "at" || rule.kind === "ore" ? 0 : rule.radius;
  return [
    KINDS[rule.kind], WANTS[rule.want], item ? item.type ?? 0 : ore ? ore.kind : 0, radius,
    rule.want === "avoid" && rule.kind === "structure" ? 1 : amount,
    rule.style === "" || rule.style === undefined ? 0 : Number(rule.style) + 1, flags,
    other ? other.type : 0, rule.distance || 0, ruleDim(rule), 0, 0, ...mask
  ];
}

const number = (rule, field, low, high, step, label) =>
  `<input type="number" inputmode="numeric" data-field="${field}" value="${rule[field]}" min="${low}" max="${high}" step="${step}" aria-label="${label}">`;

const choice = (rule, field, options, label) =>
  `<select data-field="${field}" aria-label="${label}">${options.map(([value, text]) => `<option value="${value}"${String(rule[field]) === String(value) ? " selected" : ""}>${escapeHTML(text)}</option>`).join("")}</select>`;

function biomeButton(rule) {
  const first = rule.biomes.slice(0, 3);
  const text = rule.biomes.length ? biomeName(rule.biomes[0]) + (rule.biomes.length > 1 ? ` or ${rule.biomes.length - 1} more` : "") : "Choose biomes";
  return `<button type="button" class="biome-button" data-biomes>${first.map(id => `<i style="background: ${SEED_BIOMES[id][1]}"></i>`).join("")}${escapeHTML(text)}</button>`;
}

function ruleWords(rule) {
  const from = fromText(ruleDim(rule));
  const within = (high = 10000) => `within ${number(rule, "radius", 16, high, 50, "Distance in blocks")} blocks ${from}`;
  const avoid = rule.want === "avoid";
  const item = rule.item && structures.get(rule.item);
  const pairs = [...structures].filter(([, entry]) => entry.type !== undefined && !entry.every && entry.dim === 0).map(([id, entry]) => [id, entry.name.toLowerCase()]);

  switch (rule.kind) {
    case "structure": {
      const style = STYLES[item.key] ? choice(rule, "style", STYLES[item.key], "Type") : "";
      const flag = FLAGS[item.key] || FLAGS[rule.item];
      const extra = flag && search.version.engine >= flag[2] ? `<label class="tick"><input type="checkbox" data-field="flag"${rule.flag ? " checked" : ""}>${flag[1]}</label>` : "";
      return `${avoid ? "any" : number(rule, "amount", 1, 20, 1, "How many")} ${avoid ? "" : "or more"} ${style} <b>${escapeHTML(item.many)}</b> ${within(item.every ? 2000 : 10000)} ${extra}`;
    }
    case "pair":
      return `a group of ${number(rule, "amount", 2, 6, 1, "Group size")}: ${choice(rule, "item", pairs, "First structure")} with ${choice(rule, "other", pairs, "Second structure")} no more than ${number(rule, "distance", 16, 1000, 10, "Distance apart")} blocks apart, ${within()}`;
    case "at": return `<b>spawn</b> in ${biomeButton(rule)}`;
    case "near": return `${biomeButton(rule)} ${within(5000)}`;
    case "cover": return `${biomeButton(rule)} on ${avoid ? "" : "at least"} ${number(rule, "amount", 1, 100, 5, "Percent")} % ${avoid ? "or more " : ""}of the area ${within(5000)}`;
    case "variety": return `${number(rule, "amount", 2, 40, 1, "How many biomes")} or more <b>different biomes</b> ${within(5000)}`;
    case "flat": return `<b>flat, dry ground</b> on at least ${number(rule, "amount", 20, 100, 5, "Percent")} % of the area ${within(1000)}`;
    case "peak": return `a <b>mountain</b> reaching Y ${number(rule, "height", 90, 250, 5, "Height")} ${within(3000)}`;
    case "island": return `an <b>island start</b>, no wider than about ${number(rule, "width", 100, 3000, 50, "Width in blocks")} blocks, with sea all around`;
    case "stronghold": return `a <b>stronghold</b> ${within()} with at least ${number(rule, "eyes", 0, 11, 1, "Eyes of ender")} eyes already in its portal`;
    case "slime": return `${number(rule, "amount", 1, 200, 1, "How many")} or more <b>slime chunks</b> ${within(512)}`;
    case "ore": {
      const ores = SEED_ORES.filter(ore => search.version.engine >= (ore.since || 0)).map(ore => [ore.key, ore.name.toLowerCase()]);
      return `at least ${number(rule, "amount", 1, 20000, 10, "How many blocks")} ${choice(rule, "ore", ores, "Ore")} blocks in the 80 by 80 area around ${ruleDim(rule) ? "where a spawn portal leads" : $("find-from").value === "point" ? "your point" : "spawn"} <span class="meta" data-typical>${escapeHTML(rule.typical || "")}</span>`;
    }
    case "giant": return `a <b>giant</b> ${choice(rule, "ore", [["iron", "iron"], ["copper", "copper"]], "Ore")} vein ${within(600)}`;
  }
  return "";
}

const RULE_ICONS = { pair: "hut", at: "spawn", near: "biome", cover: "biome", variety: "biome", flat: "land", peak: "land", island: "land", stronghold: "stronghold", slime: "slime", ore: "ore", giant: "ore" };

function ruleIcon(rule) {
  const key = rule.kind === "structure" ? structures.get(rule.item).key : rule.kind === "pair" ? structures.get(rule.item).key : RULE_ICONS[rule.kind];
  if (SEED_ICONS[key]) return `<canvas width="11" height="11" data-icon="${key}"></canvas>`;
  const colour = key === "ore" ? SEED_ORES.find(ore => ore.key === rule.ore).colour
    : key === "slime" ? "#78ff5a" : key === "land" ? "#8a9684" : rule.biomes?.length ? SEED_BIOMES[rule.biomes[0]][1] : "#a1a1aa";
  return `<i class="swatch" style="background: ${colour}"></i>`;
}

function rateText(rule) {
  const rate = search.rates.get(rule.id);
  if (!rate || rate[0] < 20) return "";
  if (!rate[1]) return `None of ${rate[0].toLocaleString("en-US")} checked fit`;
  const one = rate[0] / rate[1];
  return one < 1.5 ? "Most seeds fit" : `About 1 in ${Math.round(one).toLocaleString("en-US")} fit`;
}

function drawRules() {
  $("find-rules").innerHTML = search.rules.map(rule => {
    const wrong = ruleProblem(rule);
    return `
      <li data-rule="${rule.id}" class="rule ${rule.want}${wrong ? " wrong" : ""}">
        ${ruleIcon(rule)}
        <div class="rule-words">
          <select data-field="want" aria-label="How to use this rule">
            <option value="must"${rule.want === "must" ? " selected" : ""}>Must have</option>
            <option value="avoid"${rule.want === "avoid" ? " selected" : ""}>Must not have</option>
            <option value="nice"${rule.want === "nice" ? " selected" : ""}>Bonus if it has</option>
          </select>
          ${ruleWords(rule)}
          <p class="meta" data-rate>${escapeHTML(wrong || rateText(rule))}</p>
        </div>
        <button type="button" class="rule-remove" data-remove aria-label="Remove this rule">&times;</button>
      </li>
    `;
  }).join("") || `<li class="rule-empty"><p>No rules yet. Pick a quick start above, or add a rule below.</p></li>`;
  fillIcons($("find-rules"));
  const ready = search.rules.some(rule => rule.want !== "nice") && !search.rules.some(ruleProblem);
  $("find-start").disabled = !search.running && !ready;
  $("find-add").hidden = search.rules.length >= MAX_RULES;
}

function rulesChanged(redraw = true) {
  if (search.started) stopSearch(true);
  search.rates.clear();
  if (redraw) drawRules();
  remember();
}

function setRules(rules) {
  search.rules = rules.slice(0, MAX_RULES).map(makeRule);
  search.rules.filter(rule => rule.kind === "ore").forEach(findTypical);
  rulesChanged();
}

// Shows what an ordinary amount of an ore is, so the number means something
async function findTypical(rule) {
  const ore = SEED_ORES.find(entry => entry.key === rule.ore);
  if (ruleProblem(rule)) return;
  const fresh = rule.amount === 1;
  rule.typical = "Working out what is normal...";
  const list = await maps("typical", [search.version.engine, "0", ore.dim], { kind: ore.kind, count: 60 });
  if (!search.rules.includes(rule) || rule.ore !== ore.key) return;
  const [middle, high] = [list[30], list[54]];
  rule.typical = `Normal is about ${middle.toLocaleString("en-US")}. Only 1 in 10 seeds has ${high.toLocaleString("en-US")}.`;
  if (fresh) rule.amount = Math.max(1, high);
  if (fresh) rulesChanged();
  else {
    const note = document.querySelector(`[data-rule="${rule.id}"] [data-typical]`);
    if (note) note.textContent = rule.typical;
  }
}

$("find-rules").addEventListener("change", event => {
  const row = event.target.closest("[data-rule]");
  const field = event.target.dataset.field;
  if (!row || !field) return;
  const rule = search.rules.find(entry => entry.id === Number(row.dataset.rule));
  if (event.target.type === "number") {
    const { min, max } = event.target;
    rule[field] = clamp(Math.round(Number(event.target.value)) || Number(min), Number(min), Number(max));
    event.target.value = rule[field];
  } else rule[field] = event.target.type === "checkbox" ? event.target.checked : event.target.value;
  if (field === "ore" && rule.kind === "ore") {
    rule.amount = 1;
    findTypical(rule);
  }
  rulesChanged();
  document.querySelector(`[data-rule="${rule.id}"] [data-field="${field}"]`)?.focus({ preventScroll: true });
});

$("find-rules").addEventListener("keydown", event => {
  if (event.key === "Enter" && event.target.matches("input")) event.target.blur();
});

$("find-rules").addEventListener("click", event => {
  const row = event.target.closest("[data-rule]");
  if (!row) return;
  const rule = search.rules.find(entry => entry.id === Number(row.dataset.rule));
  if (event.target.closest("[data-remove]")) {
    search.rules = search.rules.filter(entry => entry !== rule);
    rulesChanged();
    $("find-add-button").focus({ preventScroll: true });
  }
  if (event.target.closest("[data-biomes]")) pickBiomes(rule);
});

// Adding rules

const swatch = colour => `<i class="swatch" style="background: ${colour}"></i>`;

function drawAdd() {
  const engine = search.version.engine;
  const structureButton = item => `<button type="button" data-add='${JSON.stringify(item.key === "stronghold" ? { kind: "stronghold" } : { kind: "structure", item: structureId(item), radius: item.key === "endcity" ? 1500 : item.every ? 150 : 400 })}'><canvas width="11" height="11" data-icon="${item.key}"></canvas>${escapeHTML(item.name)}</button>`;
  const button = (colour, name, rule) => `<button type="button" data-add='${JSON.stringify(rule)}'>${swatch(colour)}${name}</button>`;
  const list = SEED_STRUCTURES.filter(item => engine >= item.since);

  $("find-add-list").innerHTML = [
    ["Structures", list.filter(item => item.dim === 0).map(structureButton).join("") + button("#a56a34", "Structures close together", { kind: "pair", item: "village0", other: "village0", distance: 400, radius: 1000 })],
    ["Biomes", button("#f0a7c6", "Biome nearby", { kind: "near", biomes: [] }) + button("#6fa353", "Spawn biome", { kind: "at", biomes: [] }) + button("#37a6b8", "Share of a biome", { kind: "cover", biomes: [] }) + button("#cb6a35", "Many biomes", { kind: "variety" })],
    ["Land", button("#93b55a", "Flat ground", { kind: "flat" }) + button("#aba79d", "Tall mountain", { kind: "peak" }) + button("#2f5f9e", "Island start", { kind: "island" })],
    ["Underground", (engine >= ENGINE.V1_13 ? button("#4fe3dd", "Rich in an ore", { kind: "ore" }) : "") + (engine >= ENGINE.V1_18 ? button("#e0a98a", "Giant ore vein", { kind: "giant" }) : "") + button("#78ff5a", "Slime chunks", { kind: "slime" })],
    ["Nether and End", list.filter(item => item.dim !== 0).map(structureButton).join("") + (engine >= ENGINE.V1_16 ? button("#20857d", "Nether biome", { kind: "near", biomes: [172], radius: 150, dim: -1 }) : "")]
  ].map(([name, buttons]) => `<div><h3>${name}</h3><div class="add-buttons">${buttons}</div></div>`).join("");
  fillIcons($("find-add-list"));
}

$("find-add-list").addEventListener("click", event => {
  const button = event.target.closest("[data-add]");
  if (!button || search.rules.length >= MAX_RULES) return;
  const rule = makeRule(JSON.parse(button.dataset.add));
  search.rules.push(rule);
  if (rule.kind === "ore") findTypical(rule);
  rulesChanged();
  $("find-add").open = false;
  document.querySelector(`[data-rule="${rule.id}"]`).scrollIntoView({ block: "center" });
  if (rule.biomes) pickBiomes(rule);
  else document.querySelector(`[data-rule="${rule.id}"] select`).focus({ preventScroll: true });
});

// Biome picker

let picking = null;

function pickBiomes(rule) {
  picking = rule;
  $("biome-search").value = "";
  drawBiomes();
  $("biome-dialog").showModal();
}

function drawBiomes() {
  const dim = picking.dim || (picking.biomes.length ? ruleDim(picking) : 0);
  const query = $("biome-search").value.trim().toLowerCase();
  const list = [...available].filter(([id, where]) => where === dim && SEED_BIOMES[id] && id !== 127);
  const groups = BIOME_GROUPS
    .map(([name, ids]) => [name, ids.filter(id => list.some(([other]) => other === id))])
    .filter(([, ids]) => ids.length);
  $("biome-groups").innerHTML = groups.map(([name, ids]) => `<button type="button" data-group="${ids.join()}">${escapeHTML(name)}</button>`).join("");
  $("biome-list").innerHTML = list
    .map(([id]) => [id, biomeName(id)])
    .filter(([, name]) => name.toLowerCase().includes(query))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => `<label><input type="checkbox" value="${id}"${picking.biomes.includes(id) ? " checked" : ""}>${swatch(SEED_BIOMES[id][1])}${escapeHTML(name)}</label>`)
    .join("") || "<p class=\"meta\">No biome by that name in this version.</p>";
}

$("biome-search").addEventListener("input", drawBiomes);
$("biome-list").addEventListener("change", event => {
  const id = Number(event.target.value);
  picking.biomes = event.target.checked ? [...picking.biomes, id] : picking.biomes.filter(other => other !== id);
});
$("biome-groups").addEventListener("click", event => {
  const ids = event.target.closest("[data-group]")?.dataset.group.split(",").map(Number);
  if (!ids) return;
  const all = ids.every(id => picking.biomes.includes(id));
  picking.biomes = all ? picking.biomes.filter(id => !ids.includes(id)) : [...new Set([...picking.biomes, ...ids])];
  drawBiomes();
});
$("biome-clear").addEventListener("click", () => {
  picking.biomes = [];
  drawBiomes();
});
$("biome-dialog").addEventListener("close", () => {
  const { id } = picking;
  rulesChanged();
  document.querySelector(`[data-rule="${id}"] [data-biomes]`)?.focus({ preventScroll: true });
});
$("biome-dialog").addEventListener("click", event => {
  if (event.target === $("biome-dialog")) $("biome-dialog").close();
});

// Remembering and sharing a search

function packed() {
  return {
    v: search.version.id,
    f: $("find-from").value === "point" ? [Number($("find-x").value) || 0, Number($("find-z").value) || 0] : 0,
    r: search.rules.map(({ id, typical, ...rule }) => rule)
  };
}

function unpack(saved) {
  const version = SEED_VERSIONS.find(entry => entry.id === saved.v);
  const rules = (Array.isArray(saved.r) ? saved.r : []).filter(rule =>
    rule && Object.hasOwn(KINDS, rule.kind) && Object.hasOwn(WANTS, rule.want || "must")
    && (!["structure", "pair"].includes(rule.kind) || structures.has(rule.item))
    && (rule.kind !== "pair" || structures.has(rule.other))
    && (!["at", "near", "cover"].includes(rule.kind) || Array.isArray(rule.biomes))
    && (!["ore", "giant"].includes(rule.kind) || SEED_ORES.some(ore => ore.key === rule.ore))
  ).map(rule => {
    const clean = { ...rule };
    for (const field of ["radius", "amount", "distance", "height", "width", "eyes", "dim"]) {
      if (field in clean) clean[field] = clamp(Math.round(Number(clean[field])) || 0, -1, 20000);
    }
    if (clean.biomes) clean.biomes = clean.biomes.map(Number).filter(id => SEED_BIOMES[id]);
    if ("style" in clean) clean.style = clean.style === "" ? "" : Number(clean.style) || 0;
    delete clean.id;
    return clean;
  });
  if (version) $("find-version").value = version.id;
  if (Array.isArray(saved.f)) {
    $("find-from").value = "point";
    [$("find-x").value, $("find-z").value] = saved.f.map(value => Math.round(Number(value)) || 0);
  }
  return { version, rules };
}

const encode = value => btoa(unescape(encodeURIComponent(JSON.stringify(value)))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const decode = text => JSON.parse(decodeURIComponent(escape(atob(text.replaceAll("-", "+").replaceAll("_", "/")))));

function readStore(name, otherwise) {
  try {
    return JSON.parse(localStorage.getItem(name)) ?? otherwise;
  } catch {
    return otherwise;
  }
}

function writeStore(name, value) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage is full or blocked, so it just won't be remembered
  }
}

function remember() {
  const now = packed();
  writeStore("seed-finder-search", now);
  const link = new URL(location.pathname, location.href);
  link.searchParams.set("search", encode(now));
  $("find-share").dataset.copy = link.href;
}

// Searching

function searchMode() {
  return $("find-mode").value;
}

function threads() {
  const most = clamp((navigator.hardwareConcurrency || 2) - 1, 1, matchMedia("(pointer: coarse)").matches ? 4 : 12);
  return { light: 1, half: Math.max(1, Math.round(most / 2)), full: most }[$("find-power").value];
}

// Same size as the game's seeds, and every whole number in the list is used once
function readList() {
  const items = $("find-list").value.split(/[\n,;]+/).map(text => text.trim()).filter(Boolean);
  return [...new Set(items.map(readSeed))];
}

function startSearch() {
  problem("");
  const mode = searchMode();
  const list = mode === "list" ? readList() : [];
  if (mode === "list" && !list.length) {
    $("find-options").open = true;
    $("find-list").focus();
    return problem("Paste at least one seed to check, or switch back to random seeds.");
  }

  stopSearch(true);
  const count = Math.min(threads(), mode === "list" ? list.length : 99);
  const first = mode === "order" ? BigInt(readSeed($("find-first").value || "0")) : BigInt(randomSeed());
  const point = $("find-from").value === "point";
  const plan = search.rules.slice();
  Object.assign(search, { started: true, running: true, results: [], tried: 0, placed: 0, time: 0, since: performance.now(), doneWorkers: 0, plan, goal: Number($("find-goal").value), from: point ? [Number($("find-x").value) || 0, Number($("find-z").value) || 0] : null });
  search.rates.clear();
  showTab("results");

  const shared = { version: search.version.engine, rules: plan.map(toEngine), mode: mode === "list" ? "list" : mode, from: point ? 1 : 0, x: search.from?.[0] || 0, z: search.from?.[1] || 0 };
  for (let i = 0; i < count; i++) {
    const worker = new Worker("assets/js/finder-worker.js?v=1");
    worker.onmessage = ({ data }) => heard(worker, data);
    worker.onerror = () => {
      stopSearch(true);
      problem("The search engine didn't start. Try refreshing the page, or use a current version of your browser.");
    };
    worker.postMessage({
      start: {
        ...shared,
        seed: mode === "order" ? String(first + BigInt(i)) : randomSeed(),
        step: count,
        list: list.filter((_, at) => at % count === i)
      }
    });
    search.workers.push(worker);
  }
  drawState();
}

function heard(worker, data) {
  if (!search.workers.includes(worker)) return;
  if (data.error) {
    stopSearch(true);
    return problem(`${data.error} Try refreshing the page.`);
  }
  if (data.done) {
    search.doneWorkers++;
    if (search.doneWorkers === search.workers.length) {
      search.time += performance.now() - search.since;
      search.running = false;
      search.finished = true;
    }
  }
  if (data.progress) {
    search.tried += data.progress[0];
    search.placed += data.progress[1];
    search.plan.forEach((rule, i) => {
      const rate = search.rates.get(rule.id) || [0, 0];
      rate[0] += data.progress[2 + i * 2];
      rate[1] += data.progress[3 + i * 2];
      search.rates.set(rule.id, rate);
    });
  }
  if (data.match && search.results.length < 500 && !search.results.some(card => card.seed === data.match.seed)) {
    const card = makeCard(data.match);
    search.results.push(card);
    if (search.tab === "results") addCard(card);
    if (search.running && searchMode() !== "list" && search.results.length >= search.goal) pauseSearch();
  }
  queueState();
}

function pauseSearch() {
  if (!search.running) return;
  search.running = false;
  search.time += performance.now() - search.since;
  search.workers.forEach(worker => worker.postMessage({ stop: true }));
  drawState();
}

function resumeSearch() {
  if (search.results.length >= search.goal) search.goal = search.results.length + Number($("find-goal").value);
  search.running = true;
  search.since = performance.now();
  search.workers.forEach(worker => worker.postMessage({ go: true }));
  drawState();
}

// Ends the search for good. Results stay until the next one.
function stopSearch(quiet) {
  if (search.running) search.time += performance.now() - search.since;
  search.workers.forEach(worker => worker.terminate());
  Object.assign(search, { workers: [], running: false, started: false, finished: false });
  if (!quiet) drawState();
  else queueState();
}

$("find-start").addEventListener("click", () => {
  if (search.running) pauseSearch();
  else if (search.started && !search.finished) resumeSearch();
  else startSearch();
});

let stateFrame = 0;
let lastRates = 0;

function queueState() {
  if (!stateFrame) stateFrame = setTimeout(drawState, 120);
}

function clockText(ms) {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function shortNumber(value) {
  return value < 10000 ? Math.round(value).toLocaleString("en-US") : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function drawState() {
  clearTimeout(stateFrame);
  stateFrame = 0;
  const time = search.time + (search.running ? performance.now() - search.since : 0);
  const count = search.results.length;
  $("find-start").textContent = search.running ? "Pause" : search.started && !search.finished ? "Keep searching" : count || search.tried ? "Search again" : "Find seeds";
  $("find-state").classList.toggle("running", search.running);
  $("find-tried").textContent = shortNumber(search.tried);
  $("find-speed").textContent = time > 50 ? shortNumber(search.tried / time * 1000) : "0";
  $("find-found").textContent = count.toLocaleString("en-US");
  $("find-time").textContent = clockText(time);
  $("tab-results").textContent = `Results (${count})`;
  document.title = `${search.running || count ? `(${count}) ` : ""}Seed Finder | GOGLEOX Foundry`;

  if (performance.now() - lastRates > 700 || !search.running) {
    lastRates = performance.now();
    for (const rule of search.rules) {
      const row = document.querySelector(`[data-rule="${rule.id}"] [data-rate]`);
      if (row && !ruleProblem(rule)) row.textContent = rateText(rule);
    }
    $("find-advice").textContent = advice(time, count);
  }
  const ready = search.rules.some(rule => rule.want !== "nice") && !search.rules.some(ruleProblem);
  $("find-start").disabled = !search.running && !ready;
  drawEmpty();
}

// Says how rare this search is, and which rule to loosen if it is too rare
function advice(time, count) {
  if (!search.tried) return "";
  if (search.finished) return count ? `Checked all ${search.tried.toLocaleString("en-US")} seeds on your list.` : `None of the ${search.tried.toLocaleString("en-US")} seeds on your list fit every rule.`;
  if (count) {
    const each = time / count;
    return `About 1 seed in ${shortNumber(search.tried / count)} fits. ${each > 2000 ? `That is one every ${clockText(each)}.` : ""}`;
  }
  if (time < 6000) return "";
  if (!search.placed) return "The structures never line up like this so far. Raise the distances.";
  let tight = null;
  for (const rule of search.plan || []) {
    const rate = search.rates.get(rule.id);
    if (rule.want === "nice" || !rate || rate[0] < 20) continue;
    const share = (rate[1] + 0.5) / rate[0];
    if (!tight || share < tight[1]) tight = [rule, share];
  }
  if (!tight) return "Still looking. This is a rare combination.";
  const names = { structure: () => structures.get(tight[0].item).name.toLowerCase(), pair: () => "structure group", near: () => "nearby biome", at: () => "spawn biome", cover: () => "biome share", variety: () => "many biomes", flat: () => "flat ground", peak: () => "mountain", island: () => "island", stronghold: () => "stronghold", slime: () => "slime chunk", ore: () => "ore", giant: () => "giant vein" };
  return `Still looking. The ${names[tight[0].kind]()} rule turns away the most seeds, so loosen that one first.`;
}

// Results

const place = (found, at) => ({ ok: found[at], value: found[at + 1], x: found[at + 2], z: found[at + 3], biome: found[at + 4], flags: found[at + 5] });

// Everything a card needs, so saved ones work without the search
function makeCard(match) {
  const [sx, sz] = search.from || match.spawn;
  const facts = [];
  const marks = [];
  let bonus = 0;
  let bonuses = 0;
  let near = 0;
  let measured = 0;

  search.plan.forEach((rule, i) => {
    const found = place(match.found, i * 6);
    if (rule.want === "nice") bonuses++;
    if (!found.ok || rule.want === "avoid") return;
    if (rule.want === "nice") bonus++;
    const dim = ruleDim(rule);
    const [ax, az] = dim === 1 ? [0, 0] : dim === -1 ? [Math.floor(sx / 8), Math.floor(sz / 8)] : [sx, sz];
    const far = Math.hypot(found.x - ax, found.z - az);
    const where = far < 24 ? "right there" : `${blocksText(far)} ${direction(found.x - ax, found.z - az)}`;
    const item = rule.item && structures.get(rule.item);
    let text = "";
    let icon = item ? item.key : RULE_ICONS[rule.kind];
    let colour = "";

    if (rule.kind === "structure") {
      let name = item.name;
      if (item.key === "village") name = `${found.flags & 1 ? "Abandoned " : ""}${villageStyle(found.biome)} village`.trim().replace(/^./, letter => letter.toUpperCase());
      if (item.key === "bastion") name = ["Housing units bastion", "Hoglin stables bastion", "Treasure room bastion", "Bridge bastion"][found.biome] || name;
      if (rule.item === "portal0" && found.flags & 4) name = "Giant ruined portal";
      if (item.key === "igloo" && found.flags & 2) name = "Igloo with basement";
      text = `${name}, ${where}${found.value > 1 ? `, ${found.value} in range` : ""}`;
    } else if (rule.kind === "pair") {
      text = `Group of ${found.value}, ${where}`;
    } else if (rule.kind === "near" || rule.kind === "at") {
      text = rule.kind === "at" ? `Starts in ${biomeName(found.biome)}` : `${biomeName(found.biome)}, about ${where}`.replace("about right there", "right at the start");
      colour = (SEED_BIOMES[found.biome] || [])[1];
    } else if (rule.kind === "cover") {
      text = `${rule.biomes.length > 1 ? "Chosen biomes" : biomeName(rule.biomes[0])} on ${found.value}% of the area`;
      colour = SEED_BIOMES[rule.biomes[0]][1];
    } else if (rule.kind === "variety") {
      text = `${found.value} different biomes`;
      colour = "#cb6a35";
    } else if (rule.kind === "flat") {
      text = `${found.value}% flat ground`;
      colour = "#93b55a";
    } else if (rule.kind === "peak") {
      text = `Peak at about Y ${found.value}, ${where}`;
      colour = "#aba79d";
    } else if (rule.kind === "island") {
      text = "Island start";
      colour = "#2f5f9e";
    } else if (rule.kind === "stronghold") {
      icon = "stronghold";
      text = `Stronghold, ${where}${rule.eyes ? `, ${found.value} eyes in place` : ""}`;
    } else if (rule.kind === "slime") {
      text = `${found.value} slime ${found.value === 1 ? "chunk" : "chunks"}`;
      colour = "#78ff5a";
    } else if (rule.kind === "ore") {
      const ore = SEED_ORES.find(entry => entry.key === rule.ore);
      text = `About ${found.value.toLocaleString("en-US")} ${ore.name.toLowerCase()} blocks around the start`;
      colour = ore.colour;
    } else if (rule.kind === "giant") {
      text = `Giant ${rule.ore} vein near Y ${found.value}, ${where}`;
      colour = SEED_ORES.find(entry => entry.key === rule.ore).colour;
    }
    if (dim === -1 && rule.kind !== "ore") text += " in the Nether";

    const spot = !["at", "cover", "variety", "flat", "island", "ore"].includes(rule.kind);
    facts.push({ icon: SEED_ICONS[icon] ? icon : "", colour, text, at: spot ? [found.x, found.z] : null, nice: rule.want === "nice" });
    if (dim === 0 && spot && SEED_ICONS[icon]) marks.push([icon, found.x, found.z]);
    if (spot) {
      near += far / Math.max(1, rule.radius);
      measured++;
    }
  });

  const reach = Math.max(420, ...marks.map(([, x, z]) => Math.max(Math.abs(x - sx), Math.abs(z - sz) * 1.6) * 1.15));
  const old = search.version.engine < ENGINE.V1_18;
  const step = reach <= 640 ? 4 : reach <= 1280 && !old ? 8 : 16;
  return { seed: match.seed, version: search.version.id, spawn: match.spawn, center: [sx, sz], facts, marks, step, bonus, bonuses, near: measured ? near / measured : 0, order: search.results.length };
}

const MAP_WIDE = 320;
const MAP_HIGH = 200;

async function drawCardMap(card, canvas) {
  const { step } = card;
  const engine = SEED_VERSIONS.find(version => version.id === card.version).engine;
  const left = Math.floor((card.center[0] - MAP_WIDE / 2 * step) / step) * step;
  const top = Math.floor((card.center[1] - MAP_HIGH / 2 * step) / step) * step;
  const tile = await maps("tile", [engine, card.seed, 0], { x: left, z: top, size: MAP_WIDE, high: MAP_HIGH, step, y: 320 });
  if (!tile.biomes) return;
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.drawImage(renderTile(tile, step, true, MAP_WIDE, MAP_HIGH), 0, 0, canvas.width, canvas.height);

  for (const [icon, x, z] of [...card.marks, ["spawn", ...card.spawn]]) {
    const px = clamp((x - left) / step * 2, 18, canvas.width - 18);
    const py = clamp((z - top) / step * 2, 18, canvas.height - 18);
    context.fillStyle = "#121212";
    context.fillRect(Math.round(px) - 15, Math.round(py) - 15, 30, 30);
    context.drawImage(iconImage(icon), Math.round(px) - 11, Math.round(py) - 11, 22, 22);
  }
}

// One map at a time, so biome lists and ore counts never wait behind a long row of them
const mapQueue = [];
let drawing = false;

async function drawNextMap() {
  if (drawing) return;
  drawing = true;
  while (mapQueue.length) {
    const item = mapQueue.shift();
    if (!item.isConnected) continue;
    await drawCardMap(item.card, item.querySelector(".find-map")).catch(() => {});
  }
  drawing = false;
}

// Maps are only drawn for cards that come into view
const watcher = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    watcher.unobserve(entry.target);
    mapQueue.push(entry.target);
    drawNextMap();
  }
}, { rootMargin: "300px" });

let saved = readStore("seed-finder-saved", []);
if (!Array.isArray(saved)) saved = [];

const isSaved = card => saved.some(entry => entry.seed === card.seed && entry.version === card.version);

function cardElement(card) {
  const item = document.createElement("li");
  const version = SEED_VERSIONS.find(entry => entry.id === card.version);
  item.className = "find-card";
  item.card = card;
  item.innerHTML = `
    <canvas class="find-map" width="${MAP_WIDE * 2}" height="${MAP_HIGH * 2}" role="img" aria-label="Map around the start of seed ${escapeHTML(card.seed)}"></canvas>
    <div class="find-body">
      <h3>${escapeHTML(card.seed)}</h3>
      <p class="meta">Java ${escapeHTML(version.label)}. Spawn near X ${card.spawn[0]}, Z ${card.spawn[1]}${card.bonuses ? `. ${card.bonus} of ${card.bonuses} bonus rules` : ""}</p>
      <ul>${card.facts.map(fact => `
        <li>${fact.icon ? `<canvas width="11" height="11" data-icon="${escapeHTML(fact.icon)}"></canvas>` : swatch(escapeHTML(fact.colour || "#a1a1aa"))}
        <span>${escapeHTML(fact.text)}${fact.at ? `<small>X ${fact.at[0]}, Z ${fact.at[1]}</small>` : ""}</span></li>`).join("")}
      </ul>
      <div class="actions">
        <a class="btn" href="seed-map.html?seed=${encodeURIComponent(card.seed)}&amp;version=${encodeURIComponent(card.version)}" target="_blank" rel="noopener">Open map</a>
        <button type="button" class="link" data-copy="${escapeHTML(card.seed)}">Copy seed</button>
        <button type="button" class="link" data-save aria-pressed="${isSaved(card)}">${isSaved(card) ? "Saved" : "Save"}</button>
      </div>
    </div>
  `;
  fillIcons(item);
  watcher.observe(item);
  return item;
}

function sorted() {
  const list = (search.tab === "saved" ? saved : search.results).slice();
  const by = $("find-sort").value;
  if (by === "near") list.sort((a, b) => a.near - b.near);
  else if (by === "bonus") list.sort((a, b) => b.bonus - a.bonus || a.near - b.near);
  else list.reverse();
  return list;
}

function drawCards() {
  watcher.disconnect();
  $("find-cards").replaceChildren(...sorted().map(cardElement));
  drawEmpty();
}

// Puts a new find in its place without touching the other cards
function addCard(card) {
  const at = sorted().indexOf(card);
  const list = $("find-cards");
  list.insertBefore(cardElement(card), list.children[at] || null);
}

function drawEmpty() {
  const savedTab = search.tab === "saved";
  const count = savedTab ? saved.length : search.results.length;
  $("find-empty").hidden = count > 0;
  $("find-empty").textContent = savedTab ? "Save a seed from your results and it stays here in this browser."
    : search.running ? "Searching. Matches show up here as they are found."
      : search.tried ? "No matches yet." : "Matches show up here, each with a map of the start.";
  $("find-list-tools").hidden = !count;
  $("tab-saved").textContent = `Saved (${saved.length})`;
}

function showTab(tab) {
  search.tab = tab;
  $("tab-results").setAttribute("aria-pressed", String(tab === "results"));
  $("tab-saved").setAttribute("aria-pressed", String(tab === "saved"));
  drawCards();
}

$("tab-results").addEventListener("click", () => showTab("results"));
$("tab-saved").addEventListener("click", () => showTab("saved"));
$("find-sort").addEventListener("change", drawCards);

$("find-cards").addEventListener("click", event => {
  const button = event.target.closest("[data-save]");
  if (!button) return;
  const { card } = button.closest(".find-card");
  saved = isSaved(card) ? saved.filter(entry => entry.seed !== card.seed || entry.version !== card.version) : [...saved, card];
  writeStore("seed-finder-saved", saved);
  button.textContent = isSaved(card) ? "Saved" : "Save";
  button.setAttribute("aria-pressed", String(isSaved(card)));
  drawEmpty();
});

$("find-copy-all").addEventListener("click", event => {
  event.currentTarget.dataset.copy = sorted().map(card => card.seed).join("\n");
}, true);

$("find-download").addEventListener("click", () => {
  const cell = text => `"${String(text).replaceAll('"', '""')}"`;
  // The tab stops spreadsheets from rounding long seeds
  const rows = [["Seed", "Version", "Spawn X", "Spawn Z", "Details"], ...sorted().map(card =>
    [`\t${card.seed}`, card.version, ...card.spawn, card.facts.map(fact => `${fact.text}${fact.at ? ` (X ${fact.at[0]}, Z ${fact.at[1]})` : ""}`).join("; ")])];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([rows.map(row => row.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  link.download = "seeds.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

// Set-up

async function versionChanged() {
  search.version = SEED_VERSIONS.find(version => version.id === $("find-version").value);
  drawPresets();
  drawAdd();
  const version = search.version;
  const list = await maps("biomes", [version.engine, "0", 0]);
  if (version !== search.version) return;
  available = new Map(list);
  if ($("biome-dialog").open) drawBiomes();
  search.rules.filter(rule => rule.kind === "ore").forEach(rule => { if (rule.typical !== undefined) findTypical(rule); });
  rulesChanged();
}

function drawPresets() {
  $("find-presets").innerHTML = PRESETS.map((preset, i) => `
    <li><button type="button" data-preset="${i}"><canvas width="11" height="11" data-icon="${preset.icon}"></canvas><span><strong>${escapeHTML(preset.name)}</strong><span>${escapeHTML(preset.text)}${preset.since > search.version.engine ? `. Switches to ${SEED_VERSIONS[0].label}` : ""}</span></span></button></li>
  `).join("");
  fillIcons($("find-presets"));
}

$("find-presets").addEventListener("click", async event => {
  const button = event.target.closest("[data-preset]");
  if (!button) return;
  if (PRESETS[button.dataset.preset].since > search.version.engine) {
    $("find-version").value = SEED_VERSIONS[0].id;
    search.rules = [];
    await versionChanged();
  }
  setRules(PRESETS[button.dataset.preset].rules);
  $("rules-heading").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});

$("find-clear").addEventListener("click", () => setRules([]));

function optionsChanged() {
  $("find-point").hidden = $("find-from").value !== "point";
  $("find-first-box").hidden = searchMode() !== "order";
  $("find-list-box").hidden = searchMode() !== "list";
  $("find-goal").disabled = searchMode() === "list";
  rulesChanged();
}

for (const id of ["find-from", "find-mode", "find-x", "find-z", "find-first", "find-list", "find-power"]) $(id).addEventListener("change", optionsChanged);
$("find-goal").addEventListener("change", () => { search.goal = Math.max(Number($("find-goal").value), search.results.length + 1); });
$("find-version").addEventListener("change", versionChanged);

const own = ["1.20.1", "1.21.1", "1.19.2", "1.16.5", "1.12.2"];
fillVersions($("find-version"), own);
$("find-version").value = "1.21.1";

(async () => {
  let start = null;
  const shared = new URLSearchParams(location.search).get("search");
  if (shared) {
    try {
      start = unpack(decode(shared));
    } catch {
      problem("That search link is broken, so here is a fresh start.");
    }
  }
  start ||= (() => {
    const last = readStore("seed-finder-search", null);
    return last && Array.isArray(last.r) && last.r.length ? unpack(last) : null;
  })();
  const rules = start?.rules.length ? start.rules : PRESETS[0].rules;
  $("find-point").hidden = $("find-from").value !== "point";
  search.rules = rules.slice(0, MAX_RULES).map(makeRule);
  showTab("results");
  drawRules();
  drawState();
  try {
    await versionChanged();
    search.rules.filter(rule => rule.kind === "ore").forEach(findTypical);
  } catch (error) {
    problem(`${error.message} Try refreshing the page.`);
  }
})();
