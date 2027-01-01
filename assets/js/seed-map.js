// Seed map on seed-map.html. seed-worker.js does the world generation.

const $ = id => document.getElementById(id);
const canvas = $("seed-canvas");
const paint = canvas.getContext("2d");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

const state = {
  seed: "0",
  version: null,
  dim: 0,
  level: 320,
  x: 0,
  z: 0,
  zoom: 3, // blocks per pixel
  spawn: null,
  home: { x: 0, z: 0 },
  closest: new Map(),
  strongholds: null,
  hidden: new Set(SEED_STRUCTURES.filter(item => !item.on).map(placeId)),
  slime: false,
  place: null,
  ore: "diamond",
  survey: null
};

let run = 0; // goes up whenever the world changes, so late answers are dropped

function placeId(item) {
  return `${item.key}${item.dim}`;
}

// Workers: the first does single lookups, the rest draw the map.

class Pool {
  constructor(size) {
    this.next = 0;
    this.waiting = new Map();
    this.idle = [];
    for (let i = 0; i < size; i++) this.add();
  }

  add() {
    const worker = new Worker("assets/js/seed-worker.js?v=1");
    worker.onmessage = ({ data }) => {
      const { resolve, reject } = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      this.idle.push(worker);
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
      this.onidle();
    };
    worker.onerror = () => showError("The seed engine didn't start. Try refreshing the page, or use a current version of your browser.");
    this.idle.push(worker);
  }

  onidle() {}

  send(job, options) {
    const worker = this.idle.pop();
    const id = ++this.next;
    worker.postMessage({ id, job, world: world(), ...options });
    return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject }));
  }
}

function world() {
  return [state.version.engine, state.seed, state.dim];
}

const drawers = new Pool(Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));
const lookups = new Pool(1);
const lookupQueue = [];

// Runs one lookup at a time, in order. Urgent ones go first.
function lookup(job, options = {}, urgent = false) {
  return new Promise((resolve, reject) => {
    const entry = { job, options, run, resolve, reject };
    if (urgent) lookupQueue.unshift(entry);
    else lookupQueue.push(entry);
    nextLookup();
  });
}

function nextLookup() {
  while (lookups.idle.length && lookupQueue.length) {
    const entry = lookupQueue.shift();
    if (entry.run !== run) continue;
    lookups.send(entry.job, entry.options)
      .then(result => { if (entry.run === run) entry.resolve(result); })
      .catch(entry.reject);
  }
}

lookups.onidle = nextLookup;
drawers.onidle = () => fillMap();

function showError(text) {
  $("seed-error").textContent = text;
  $("seed-error").hidden = !text;
}

// Map tiles

const TILE = 128;
const CELL = 2048;
const tiles = new Map();
const cells = new Map();
const pending = new Set();
let wanted = [];

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const biomeRGB = Object.fromEntries(Object.entries(SEED_BIOMES).map(([id, [, colour]]) => [id, rgb(colour)]));
const WATER = rgb("#3f78b8");

const biomeName = id => (SEED_BIOMES[id] || ["Unknown"])[0];

function fineSteps() {
  return state.dim === 0 && state.version.engine >= ENGINE.V1_18;
}

function stepFor(zoom) {
  if (fineSteps()) return [4, 8, 16, 32, 64].find(step => step >= zoom * 1.6) || 64;
  return zoom < 5 ? 4 : zoom < 18 ? 16 : 64;
}

function tileKey(step, tx, tz) {
  return `${state.dim}|${state.level}|${step}|${tx},${tz}`;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function renderTile({ biomes, heights }, step, shaded) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = TILE;
  const context = tile.getContext("2d");
  const image = context.createImageData(TILE, TILE);
  const wide = TILE + 2;

  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      const at = (j + 1) * wide + i + 1;
      const biome = biomes[at];
      let [r, g, b] = biomeRGB[biome] || [40, 40, 40];
      let light = 1;

      if (heights && shaded) {
        const height = heights[at];
        const slope = (heights[at + 1] + heights[at + wide] - heights[at - 1] - heights[at - wide]) / (step * 2);
        light = clamp(1 + slope * 0.42, 0.66, 1.34);

        if (SEED_OCEANS.has(biome)) {
          light = clamp(1 + slope * 0.12, 0.9, 1.1) * clamp(1.04 - (60 - height) / 130, 0.7, 1.06);
        } else if (height < 60) {
          r = (r + WATER[0]) / 2;
          g = (g + WATER[1]) / 2;
          b = (b + WATER[2]) / 2;
          light = 1;
        } else {
          light *= clamp(1 + (height - 75) / 700, 0.97, 1.14);
        }
      }

      if (biomes[at - 1] !== biome || biomes[at - wide] !== biome) light *= shaded ? 0.94 : 0.82;

      const out = (j * TILE + i) * 4;
      image.data[out] = r * light;
      image.data[out + 1] = g * light;
      image.data[out + 2] = b * light;
      image.data[out + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  return tile;
}

function view() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  return {
    width,
    height,
    left: state.x - width / 2 * state.zoom,
    top: state.z - height / 2 * state.zoom,
    right: state.x + width / 2 * state.zoom,
    bottom: state.z + height / 2 * state.zoom
  };
}

function shownTypes() {
  return SEED_STRUCTURES.filter(item =>
    item.type !== undefined
    && item.dim === state.dim
    && state.version.engine >= item.since
    && !state.hidden.has(placeId(item))
    && state.zoom <= (item.every ? 3.2 : 16)
  );
}

// Works out what the current view still needs, nearest to the middle first.
function planMap() {
  if (!state.version) return;
  const area = view();
  const step = stepFor(state.zoom);
  const size = TILE * step;
  wanted = [];

  for (let tz = Math.floor(area.top / size); tz * size < area.bottom; tz++) {
    for (let tx = Math.floor(area.left / size); tx * size < area.right; tx++) {
      const key = tileKey(step, tx, tz);
      if (tiles.has(key) || pending.has(key)) continue;
      wanted.push({
        key, job: "tile", far: Math.hypot((tx + 0.5) * size - state.x, (tz + 0.5) * size - state.z),
        options: { x: tx * size, z: tz * size, size: TILE, step, y: state.level },
        done: result => {
          if (!result.biomes) return;
          tiles.set(key, renderTile(result, step, state.level === 320));
          if (tiles.size > 500) tiles.delete(tiles.keys().next().value);
        }
      });
    }
  }

  const types = shownTypes();
  for (let cz = Math.floor(area.top / CELL); cz * CELL < area.bottom; cz++) {
    for (let cx = Math.floor(area.left / CELL); cx * CELL < area.right; cx++) {
      const far = Math.hypot((cx + 0.5) * CELL - state.x, (cz + 0.5) * CELL - state.z);
      const missing = types.filter(item => !cells.has(`${item.type}|${cx},${cz}`) && !pending.has(`${item.type}|${cx},${cz}`));

      if (missing.length) {
        const keys = missing.map(item => `${item.type}|${cx},${cz}`);
        wanted.push({
          key: keys, job: "structures", far: far * 0.6,
          options: { types: missing.map(item => item.type), x: cx * CELL, z: cz * CELL, size: CELL },
          done: result => keys.forEach((key, index) => cells.set(key, result[index]))
        });
      }

      const slimeKey = `slime|${cx},${cz}`;
      if (slimeOn() && !cells.has(slimeKey) && !pending.has(slimeKey)) {
        wanted.push({
          key: slimeKey, job: "slime", far,
          options: { x: cx * CELL, z: cz * CELL, size: CELL },
          done: result => cells.set(slimeKey, result)
        });
      }
    }
  }

  wanted.sort((a, b) => a.far - b.far);
  fillMap();
}

function slimeOn() {
  return state.slime && state.dim === 0 && state.zoom <= 3.2;
}

function fillMap() {
  while (drawers.idle.length && wanted.length) {
    const { key, job, options, done } = wanted.shift();
    const keys = [].concat(key);
    const started = run;
    keys.forEach(item => pending.add(item));

    drawers.send(job, options)
      .then(result => {
        if (started !== run) return;
        keys.forEach(item => pending.delete(item));
        done(result);
        redraw();
      })
      .catch(error => { if (started === run) showError(error.message); });
  }
}

let frame = 0;

function redraw() {
  if (!frame) frame = requestAnimationFrame(drawMap);
}

function moved() {
  planMap();
  redraw();
}

// Icons

const icons = {};

function iconImage(key) {
  if (icons[key]) return icons[key];
  const image = document.createElement("canvas");
  image.width = image.height = 11;
  const context = image.getContext("2d");
  SEED_ICONS[key].forEach((row, y) => {
    [...row].forEach((letter, x) => {
      if (!ICON_COLOURS[letter]) return;
      context.fillStyle = ICON_COLOURS[letter];
      context.fillRect(x, y, 1, 1);
    });
  });
  return icons[key] = image;
}

function fillIcons(root) {
  root.querySelectorAll("canvas[data-icon]").forEach(image => {
    image.getContext("2d").drawImage(iconImage(image.dataset.icon), 0, 0);
  });
}

function toScreen(x, z) {
  return [(x - state.x) / state.zoom + canvas.clientWidth / 2, (z - state.z) / state.zoom + canvas.clientHeight / 2];
}

function drawIcon(key, x, z, chosen) {
  const [sx, sy] = toScreen(x, z);
  const size = state.zoom <= 4.5 || chosen ? 22 : 11;
  const half = size / 2 + 4;
  const cut = 5;
  if (sx < -half || sy < -half || sx > canvas.clientWidth + half || sy > canvas.clientHeight + half) return;

  const left = Math.round(sx - half);
  const top = Math.round(sy - half);
  const end = half * 2;
  paint.beginPath();
  paint.moveTo(left + cut, top);
  paint.lineTo(left + end, top);
  paint.lineTo(left + end, top + end - cut);
  paint.lineTo(left + end - cut, top + end);
  paint.lineTo(left, top + end);
  paint.lineTo(left, top + cut);
  paint.closePath();
  paint.fillStyle = "#121212";
  paint.fill();
  if (chosen) {
    paint.lineWidth = 2;
    paint.strokeStyle = "#f97316";
    paint.stroke();
  }
  paint.drawImage(iconImage(key), left + 4, top + 4, size, size);
}

// Every marker in view, as { item, x, z, biome, flags }
function visiblePlaces() {
  const area = view();
  const margin = 20 * state.zoom;
  const inView = (x, z) => x > area.left - margin && x < area.right + margin && z > area.top - margin && z < area.bottom + margin;
  const found = [];

  for (const item of shownTypes()) {
    for (let cz = Math.floor(area.top / CELL); cz * CELL < area.bottom; cz++) {
      for (let cx = Math.floor(area.left / CELL); cx * CELL < area.right; cx++) {
        const list = cells.get(`${item.type}|${cx},${cz}`);
        for (let i = 0; list && i < list.length; i += 4) {
          if (inView(list[i], list[i + 1])) found.push({ item, x: list[i], z: list[i + 1], biome: list[i + 2], flags: list[i + 3] });
        }
      }
    }
  }

  const stronghold = SEED_STRUCTURES.find(item => item.key === "stronghold");
  if (state.strongholds && state.dim === 0 && !state.hidden.has(placeId(stronghold))) {
    for (let i = 0; i < state.strongholds.length; i += 4) {
      const [x, z] = [state.strongholds[i], state.strongholds[i + 1]];
      if (inView(x, z)) found.push({ item: stronghold, x, z, flags: 0 });
    }
  }
  return found;
}

function drawMap() {
  frame = 0;
  const ratio = window.devicePixelRatio || 1;
  const { width, height, left, top, right, bottom } = view();
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  paint.setTransform(ratio, 0, 0, ratio, 0, 0);
  paint.imageSmoothingEnabled = false;
  paint.fillStyle = "#181818";
  paint.fillRect(0, 0, width, height);
  if (!state.version) return;

  // Coarser tiles stay underneath until the sharp ones arrive
  const current = stepFor(state.zoom);
  for (const step of [64, 32, 16, 8, 4]) {
    if (step < current) break;
    const size = TILE * step;
    for (let tz = Math.floor(top / size); tz * size < bottom; tz++) {
      for (let tx = Math.floor(left / size); tx * size < right; tx++) {
        const tile = tiles.get(tileKey(step, tx, tz));
        if (!tile) continue;
        const [x0, y0] = toScreen(tx * size, tz * size).map(Math.round);
        const [x1, y1] = toScreen((tx + 1) * size, (tz + 1) * size).map(Math.round);
        paint.drawImage(tile, x0, y0, x1 - x0, y1 - y0);
      }
    }
  }

  if (slimeOn()) {
    paint.fillStyle = "rgb(120 255 90 / 0.38)";
    for (const [key, list] of cells) {
      if (!key.startsWith("slime")) continue;
      for (let i = 0; i < list.length; i += 2) {
        const [x, y] = toScreen(list[i], list[i + 1]);
        const size = 16 / state.zoom;
        if (x > -size && y > -size && x < width && y < height) paint.fillRect(x, y, size - 0.5, size - 0.5);
      }
    }
  }

  if (state.survey && state.survey.dim === state.dim) {
    const { x, z, best } = state.survey;
    const from = toScreen(Math.floor(x / 16) * 16 - 80, Math.floor(z / 16) * 16 - 80);
    const size = 176 / state.zoom;
    paint.lineWidth = 4;
    paint.strokeStyle = "#121212";
    paint.strokeRect(...from, size, size);
    paint.lineWidth = 2;
    paint.strokeStyle = "#f97316";
    paint.strokeRect(...from, size, size);

    if (state.zoom <= 1.5 && best) {
      const ore = SEED_ORES.find(item => item.key === state.ore);
      for (const vein of best) {
        const [vx, vy] = toScreen(vein.x, vein.z);
        paint.fillStyle = "#121212";
        paint.fillRect(vx - 6, vy - 6, 12, 12);
        paint.fillStyle = ore.colour;
        paint.fillRect(vx - 4, vy - 4, 8, 8);
      }
    }
  }

  const places = visiblePlaces();
  places.filter(place => place.item.every).concat(places.filter(place => !place.item.every))
    .forEach(place => drawIcon(place.item.key, place.x, place.z));
  if (state.home) drawIcon("spawn", state.home.x, state.home.z);
  if (state.place && state.place.dim === state.dim) {
    if (state.place.item) drawIcon(state.place.item.key, state.place.x, state.place.z, true);
    else {
      const [x, y] = toScreen(state.place.x, state.place.z);
      paint.fillStyle = "#121212";
      paint.fillRect(x - 7, y - 3, 14, 6);
      paint.fillRect(x - 3, y - 7, 6, 14);
      paint.fillStyle = "#f97316";
      paint.fillRect(x - 5, y - 1, 10, 2);
      paint.fillRect(x - 1, y - 5, 2, 10);
    }
  }

  // Scale bar
  const blocks = [50, 100, 250, 500, 1000, 2500, 5000, 10000].find(length => length / state.zoom > 60) || 20000;
  const length = blocks / state.zoom;
  paint.font = '600 13px "Inter", sans-serif';
  const label = `${blocks.toLocaleString("en-US")} blocks`;
  const box = Math.max(length, paint.measureText(label).width) + 20;
  paint.fillStyle = "#121212";
  paint.fillRect(width - box, height - 36, box, 36);
  paint.fillStyle = "#f8fafc";
  paint.fillText(label, width - box + 10, height - 17);
  paint.fillRect(width - box + 10, height - 10, length, 3);

  const far = state.zoom > 16 ? " Zoom in to see structures." : "";
  const layers = !far && state.zoom > 3.2 && SEED_STRUCTURES.some(item => item.every && item.dim === state.dim && !state.hidden.has(placeId(item)))
    ? " Zoom in to see treasure, mineshafts, and geodes."
    : "";
  const hint = far || layers || (matchMedia("(hover: hover)").matches && document.activeElement !== canvas ? " Click the map, then scroll to zoom." : "");
  if (!pointerRead) $("seed-read").textContent = `Map center: X ${Math.round(state.x)}, Z ${Math.round(state.z)}.${hint}`;
}

// Moving around

let pointerRead = false;
const pointers = new Map();
let dragged = 0;
let pinch = 0;

function zoomAt(factor, px = canvas.clientWidth / 2, py = canvas.clientHeight / 2) {
  const zoom = clamp(state.zoom * factor, 0.4, 48);
  const dx = px - canvas.clientWidth / 2;
  const dy = py - canvas.clientHeight / 2;
  state.x += dx * (state.zoom - zoom);
  state.z += dy * (state.zoom - zoom);
  state.zoom = zoom;
  moved();
}

let flight = 0;

function flyTo(x, z, zoom = Math.min(state.zoom, 2.5)) {
  cancelAnimationFrame(flight);
  const from = { x: state.x, z: state.z, zoom: state.zoom };
  const began = performance.now();
  const time = reduceMotion.matches ? 0 : 500;

  const go = now => {
    const part = time ? clamp((now - began) / time, 0, 1) : 1;
    const ease = 1 - (1 - part) ** 3;
    state.x = from.x + (x - from.x) * ease;
    state.z = from.z + (z - from.z) * ease;
    state.zoom = from.zoom * (zoom / from.zoom) ** ease;
    if (part < 1) {
      flight = requestAnimationFrame(go);
      redraw();
    } else moved();
  };
  go(time ? began : began + 1);
}

function local(event) {
  const box = canvas.getBoundingClientRect();
  return [event.clientX - box.left, event.clientY - box.top];
}

function toWorld([px, py]) {
  return [
    Math.floor(state.x + (px - canvas.clientWidth / 2) * state.zoom),
    Math.floor(state.z + (py - canvas.clientHeight / 2) * state.zoom)
  ];
}

function placeAt([px, py]) {
  let best = null;
  let reach = 20;
  for (const place of visiblePlaces()) {
    const [x, y] = toScreen(place.x, place.z);
    const far = Math.hypot(x - px, y - py);
    if (far < reach) [best, reach] = [place, far];
  }
  return best;
}

canvas.addEventListener("pointerdown", event => {
  cancelAnimationFrame(flight);
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, local(event));
  if (pointers.size === 1) dragged = 0;
  pinch = 0;
});

canvas.addEventListener("pointermove", event => {
  const now = local(event);
  const before = pointers.get(event.pointerId);

  if (!before) {
    const [x, z] = toWorld(now);
    const place = placeAt(now);
    canvas.classList.toggle("on-place", Boolean(place));
    pointerRead = true;
    $("seed-read").textContent = `X ${x}, Z ${z}${place ? `. ${placeName(place)}` : ""}`;
    return;
  }

  dragged += Math.hypot(now[0] - before[0], now[1] - before[1]);
  pointers.set(event.pointerId, now);

  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
    dragged = 99;
    if (pinch) zoomAt(pinch / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = gap;
  } else if (dragged > 4) {
    canvas.classList.add("moving");
    state.x -= (now[0] - before[0]) * state.zoom;
    state.z -= (now[1] - before[1]) * state.zoom;
    moved();
  }
});

function pointerDone(event) {
  const was = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  pinch = 0;
  canvas.classList.remove("moving");
  if (event.type === "pointerup" && was && dragged <= 4) inspect(local(event));
}

canvas.addEventListener("pointerup", pointerDone);
canvas.addEventListener("pointercancel", pointerDone);
canvas.addEventListener("pointerleave", () => { pointerRead = false; redraw(); });

// Plain scrolling moves the page until the map is in use
canvas.addEventListener("wheel", event => {
  if (document.activeElement !== canvas && !event.ctrlKey) return;
  event.preventDefault();
  zoomAt(Math.exp(clamp(event.deltaY, -120, 120) * (event.ctrlKey ? 0.01 : 0.002)), ...local(event));
}, { passive: false });

canvas.addEventListener("keydown", event => {
  const step = 80 * state.zoom;
  const keys = {
    ArrowLeft: () => { state.x -= step; moved(); },
    ArrowRight: () => { state.x += step; moved(); },
    ArrowUp: () => { state.z -= step; moved(); },
    ArrowDown: () => { state.z += step; moved(); },
    "+": () => zoomAt(0.7),
    "=": () => zoomAt(0.7),
    "-": () => zoomAt(1.4),
    Enter: () => inspect([canvas.clientWidth / 2, canvas.clientHeight / 2]),
    Escape: closePlace
  };
  if (!keys[event.key] || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  keys[event.key]();
});

$("zoom-in").addEventListener("click", () => zoomAt(0.6));
$("zoom-out").addEventListener("click", () => zoomAt(1.6));
$("zoom-home").addEventListener("click", () => flyTo(state.home.x, state.home.z, 3));
new ResizeObserver(moved).observe(canvas);

// Words

const blocksText = value => `${Math.round(value).toLocaleString("en-US")} blocks`;

function direction(dx, dz) {
  const names = ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"];
  return names[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
}

function awayText(x, z) {
  const dx = x - state.home.x;
  const dz = z - state.home.z;
  const far = Math.hypot(dx, dz);
  return far < 24 ? "right here" : `${blocksText(far)} ${direction(dx, dz)}`;
}

function fromStart(x, z) {
  const text = awayText(x, z);
  return text === "right here" ? `At ${startName()}` : `${text} of ${startName()}`;
}

function villageStyle(biome) {
  return { 1: "plains", 2: "desert", 35: "savanna", 5: "taiga", 12: "snowy", 177: "plains", 30: "taiga" }[biome] || "";
}

function placeName({ item, biome, flags }) {
  if (item.key === "village") {
    const style = villageStyle(biome);
    const name = `${flags & 1 ? "abandoned " : ""}${style ? `${style} ` : ""}village`;
    return name[0].toUpperCase() + name.slice(1);
  }
  if (item.key === "portal" && flags & 4) return "Giant ruined portal";
  if (item.key === "igloo" && flags & 2) return "Igloo with basement";
  return item.name;
}

const startName = () => ({ 0: "spawn", "-1": "a portal built at spawn", 1: "the End's center" })[state.dim];

// Details for a place on the map

function inspect(point) {
  const place = placeAt(point);
  if (place) return openPlace(place);
  const [x, z] = toWorld(point);
  openPlace({ x, z });
}

function openPlace(place) {
  state.place = { ...place, dim: state.dim };
  redraw();
  const pop = $("seed-pop");
  const title = place.item ? placeName(place) : "This spot";
  pop.innerHTML = `
    <h4>${place.item ? `<canvas width="11" height="11" data-icon="${place.item.key}"></canvas>` : ""}<span>${escapeHTML(title)}</span></h4>
    <button type="button" class="close" aria-label="Close">&times;</button>
    <p>X ${place.x}, Z ${place.z}<br><span class="meta">${escapeHTML(fromStart(place.x, place.z))}</span></p>
    <p class="meta" data-biome>&nbsp;</p>
    <div class="actions">
      <button type="button" class="link" data-copy="/tp @s ${place.x} ~ ${place.z}">Copy teleport</button>
      ${state.dim === 1 ? "" : '<button type="button" class="link" data-survey>Check ores here</button>'}
    </div>
  `;
  pop.hidden = false;
  fillIcons(pop);

  const shown = state.place;
  const y = state.dim === 0 ? state.level : 64;
  lookup("biome", { x: place.x + (place.item ? 8 : 0), y, z: place.z + (place.item ? 8 : 0) }, true).then(biome => {
    if (state.place === shown) pop.querySelector("[data-biome]").textContent = `Biome: ${biomeName(biome)}`;
  }).catch(() => {});
}

function closePlace() {
  state.place = null;
  $("seed-pop").hidden = true;
  redraw();
}

$("seed-pop").addEventListener("click", event => {
  if (event.target.closest(".close")) {
    closePlace();
    canvas.focus({ preventScroll: true });
  }
  if (event.target.closest("[data-survey]")) {
    survey(state.place.x, state.place.z);
    $("seed-under").scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
  }
});

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  const label = button.textContent;
  if (label === "Copied") return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = "Copied";
  } catch {
    button.textContent = button.dataset.copy;
  }
  setTimeout(() => { button.textContent = label; }, 1800);
});

// Closest places

function currentTypes() {
  return SEED_STRUCTURES.filter(item => item.dim === state.dim && state.version.engine >= item.since);
}

function listPlaces() {
  const far = item => {
    const place = state.closest.get(placeId(item));
    return place ? Math.hypot(place.x - state.home.x, place.z - state.home.z) : place === null ? 1e9 : 1e8;
  };
  const types = currentTypes().sort((a, b) => far(a) - far(b));
  const active = document.activeElement.closest?.("#seed-places [data-place]")?.dataset.place;

  $("seed-places").innerHTML = types.map(item => {
    const id = placeId(item);
    const place = state.closest.get(id);
    const where = place
      ? `${awayText(place.x, place.z)}<br>X ${place.x}, Z ${place.z}`
      : place === null ? `None within ${blocksText(item.near || 0)}` : "Looking...";
    return `
      <li>
        <button type="button" data-place="${id}"${place ? "" : " disabled"}>
          <canvas width="11" height="11" data-icon="${item.key}"></canvas>
          <span><strong>${escapeHTML(place ? placeName({ item, ...place }) : item.name)}</strong><small>${where}</small></span>
        </button>
        <label><input type="checkbox" data-show="${id}" aria-label="Show ${escapeHTML(item.many)} on the map"${state.hidden.has(id) ? "" : " checked"}></label>
      </li>
    `;
  }).join("") + (state.dim === 0 ? `
      <li>
        <button type="button" disabled><i class="slime-key"></i><span><strong>Slime chunks</strong><small>Shown when zoomed in</small></span></button>
        <label><input type="checkbox" data-show="slime" aria-label="Show slime chunks on the map"${state.slime ? " checked" : ""}></label>
      </li>` : "");
  if (!types.length) $("seed-places").innerHTML = `<li><p class="meta">Nothing to find here in ${escapeHTML(state.version.label)}.</p></li>`;
  fillIcons($("seed-places"));
  if (active) $("seed-places").querySelector(`[data-place="${active}"]`)?.focus({ preventScroll: true });
}

$("seed-places").addEventListener("click", event => {
  const id = event.target.closest("[data-place]")?.dataset.place;
  if (!id) return;
  const item = SEED_STRUCTURES.find(entry => placeId(entry) === id);
  const place = state.closest.get(id);
  state.hidden.delete(id);
  const box = $("seed-places").querySelector(`[data-show="${id}"]`);
  if (box) box.checked = true;
  openPlace({ item, ...place });
  // On narrow screens the details cover the lower half, so aim above them
  const zoom = Math.min(state.zoom, 2.5);
  const cover = canvas.clientWidth < 560 ? $("seed-pop").offsetHeight + 12 : 0;
  flyTo(place.x, place.z + cover / 2 * zoom, zoom);
  if (matchMedia("(max-width: 1000px)").matches) $("seed-canvas-box").scrollIntoView({ block: "center", behavior: reduceMotion.matches ? "auto" : "smooth" });
});

$("seed-places").addEventListener("change", event => {
  const id = event.target.dataset.show;
  if (!id) return;
  if (id === "slime") state.slime = event.target.checked;
  else if (event.target.checked) state.hidden.delete(id);
  else state.hidden.add(id);
  if (event.target.checked && (id === "slime" || SEED_STRUCTURES.find(item => placeId(item) === id).every) && state.zoom > 3.2) flyTo(state.x, state.z, 2.5);
  moved();
});

function summarise() {
  const found = key => state.closest.get(key);
  const parts = [];

  if (state.dim === 0) {
    const biome = biomeName(state.spawn.biome);
    parts.push(`You start near X ${state.spawn.x}, Z ${state.spawn.z} in ${/^[AEIOU]/.test(biome) ? "an" : "a"} ${biome} biome.`);
    const village = found("village0");
    if (village) parts.push(`The closest village is ${awayText(village.x, village.z)}.`);
    else if (village === null) parts.push("There is no village within 8,000 blocks.");
    const near = currentTypes()
      .filter(item => item.type !== undefined && item.key !== "village" && !item.every)
      .map(item => [item, found(placeId(item))])
      .filter(([, place]) => place && Math.hypot(place.x - state.home.x, place.z - state.home.z) < 1000)
      .sort(([, a], [, b]) => Math.hypot(a.x - state.home.x, a.z - state.home.z) - Math.hypot(b.x - state.home.x, b.z - state.home.z))
      .slice(0, 4)
      .map(([item]) => ({ "Trial chambers": "trial chambers", "Trail ruins": "trail ruins", "Ocean ruins": "ocean ruins" })[item.name] || `${/^[AEIOU]/.test(item.name) ? "an" : "a"} ${item.name.toLowerCase()}`);
    if (near.length) parts.push(`Within 1,000 blocks you can also reach ${new Intl.ListFormat("en").format(near)}.`);
  } else if (state.dim === -1) {
    parts.push(`A portal built at spawn comes out near X ${state.home.x}, Z ${state.home.z}.`);
    const fortress = found("fortress-1");
    const bastion = found("bastion-1");
    if (fortress) parts.push(`The closest fortress is ${awayText(fortress.x, fortress.z)}.`);
    if (bastion) parts.push(`The closest bastion is ${awayText(bastion.x, bastion.z)}.`);
  } else {
    parts.push("You arrive on the main island at the center.");
    const city = found("endcity1");
    if (city) parts.push(`The closest end city is ${awayText(city.x, city.z)}, on the outer islands.`);
  }
  $("seed-summary").textContent = parts.join(" ");
}

// Loading a world

async function openDimension() {
  const mine = ++run;
  lookupQueue.length = 0;
  pending.clear();
  cells.clear();
  tiles.clear();
  state.closest = new Map();
  state.survey = null;
  showError("");
  closePlace();

  document.querySelectorAll("#seed-dims button").forEach(button => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.dim) === state.dim));
  });
  $("seed-level-label").hidden = state.dim !== 0 || state.version.engine < ENGINE.V1_18;
  if ($("seed-level-label").hidden) {
    state.level = 320;
    $("seed-level").value = "320";
  }
  $("seed-under").hidden = state.dim === 1;
  document.querySelector(".seed-places h3").textContent = state.dim === 0 ? "Closest to spawn" : state.dim === 1 ? "Closest to the center" : "Closest to a spawn portal";

  try {
    if (!state.spawn) {
      const [x, z, biome] = await lookup("spawn");
      if (mine !== run) return;
      state.spawn = { x, z, biome };
    }
    const scale = { 0: 1, "-1": 1 / 8, 1: 0 }[state.dim];
    state.home = { x: Math.round(state.spawn.x * scale), z: Math.round(state.spawn.z * scale) };
    state.x = state.home.x;
    state.z = state.home.z;
    state.zoom = state.dim === 1 ? 8 : 3;
    listPlaces();
    summarise();
    moved();

    const { x, z } = state.home;
    await Promise.all(currentTypes().filter(item => item.type !== undefined && !item.every).map(async item => {
      const place = await lookup("nearest", { type: item.type, x, z, radius: item.near });
      state.closest.set(placeId(item), place && { x: place[0], z: place[1], biome: place[2], flags: place[3] });
    }));
    listPlaces();
    summarise();
    if (state.dim !== 1) survey(x, z);

    for (const item of currentTypes().filter(entry => entry.every)) {
      const place = await lookup("nearest", { type: item.type, x, z, radius: item.near });
      state.closest.set(placeId(item), place && { x: place[0], z: place[1], biome: place[2], flags: place[3] });
    }

    if (state.dim === 0) {
      // The first three rings of strongholds, or all three before 1.9
      state.strongholds = await lookup("strongholds", { limit: 19 });
      let best = null;
      for (let i = 0; i < state.strongholds.length; i += 4) {
        const place = { x: state.strongholds[i], z: state.strongholds[i + 1], flags: 0 };
        if (!best || Math.hypot(place.x - x, place.z - z) < Math.hypot(best.x - x, best.z - z)) best = place;
      }
      state.closest.set("stronghold0", best);
    }
    listPlaces();
    redraw();
  } catch (error) {
    if (mine === run) showError(`${error.message} Try refreshing the page.`);
  }
}

// Same rule as the game: whole numbers are used as they are, anything else is hashed.
function readSeed(text) {
  const value = text.trim();
  if (/^[+-]?\d{1,20}$/.test(value)) {
    const number = BigInt(value.replace("+", ""));
    if (number === BigInt.asIntN(64, number)) return String(number);
  }
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (Math.imul(hash, 31) + value.charCodeAt(i)) | 0;
  return String(hash);
}

function randomSeed() {
  return String(crypto.getRandomValues(new BigInt64Array(1))[0]);
}

function openSeed(text, versionId, name) {
  state.version = SEED_VERSIONS.find(version => version.id === versionId) || SEED_VERSIONS.find(version => version.id === "1.21.1");
  const typed = text.trim() || randomSeed();
  state.seed = readSeed(typed);
  state.spawn = null;
  state.strongholds = null;
  state.dim = 0;
  $("seed-input").value = typed;
  if ($("seed-version").value !== state.version.id) $("seed-version").value = state.version.id;
  $("seed-title").textContent = name || `Seed ${typed}`;
  $("seed-summary").textContent = typed === state.seed ? "Working out the world..." : `The game turns this text into seed ${state.seed}.`;

  const link = new URL(location.href);
  link.search = "";
  link.searchParams.set("seed", typed);
  link.searchParams.set("version", state.version.id);
  history.replaceState(null, "", link);
  $("seed-share").dataset.copy = link.href.replace(/#.*$/, "");
  $("seed-number").dataset.copy = state.seed;

  document.querySelectorAll("#seed-picks button").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.seed === typed));
  });
  return openDimension();
}

$("seed-form").addEventListener("submit", event => {
  event.preventDefault();
  openSeed($("seed-input").value, $("seed-version").value);
});

$("seed-random").addEventListener("click", () => openSeed(randomSeed(), $("seed-version").value));
$("seed-version").addEventListener("change", () => openSeed($("seed-input").value, $("seed-version").value));

$("seed-dims").addEventListener("click", event => {
  const dim = event.target.closest("button")?.dataset.dim;
  if (dim === undefined || Number(dim) === state.dim) return;
  state.dim = Number(dim);
  state.ore = state.dim === -1 ? (state.version.engine >= ENGINE.V1_16 ? "debris" : "quartz") : "diamond";
  openDimension();
});

$("seed-level").addEventListener("change", event => {
  state.level = Number(event.target.value);
  moved();
});

// Underground

const SLICE = 176;
const ROWS = 384;

function lowest() {
  return state.dim === 0 && state.version.engine >= ENGINE.V1_18 ? -64 : 0;
}

function currentOres() {
  return SEED_ORES.filter(ore => ore.dim === state.dim && state.version.engine >= (ore.since || 0));
}

const exactOres = () => state.version.engine >= ENGINE.V1_13;

async function survey(x, z) {
  const mine = run;
  $("under-place").textContent = `Checking the ground around X ${x}, Z ${z}...`;
  $("ore-canvas").classList.add("busy");
  listOres();

  try {
    const result = await lookup("survey", { x, z }, true);
    const biome = await lookup("biome", { x, y: state.dim === 0 ? 320 : 64, z }, true);
    if (mine !== run) return;
    state.survey = { ...result, x, z, biome, dim: state.dim };
    $("ore-canvas").classList.remove("busy");
    $("under-place").textContent = `A slice through the ground at X ${x}, Z ${z} (${biomeName(biome)}), looking north. Ore counts cover the 176 by 176 blocks around it, outlined on the map.`;
    showOre();
  } catch (error) {
    if (mine === run) $("under-place").textContent = `${error.message} Try refreshing the page.`;
  }
}

function listOres() {
  const ores = currentOres();
  if (!ores.some(ore => ore.key === state.ore)) state.ore = ores[0].key;
  $("ore-tabs").innerHTML = ores.map(ore => `
    <button type="button" data-ore="${ore.key}" aria-pressed="${ore.key === state.ore}" style="--ore: ${ore.colour}"><i></i>${escapeHTML(ore.name)}</button>
  `).join("");
}

$("ore-tabs").addEventListener("click", event => {
  const key = event.target.closest("button")?.dataset.ore;
  if (!key) return;
  state.ore = key;
  document.querySelectorAll("#ore-tabs button").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.ore === key));
  });
  showOre();
});

// Blocks of the chosen ore on each level, lowest first
function oreLevels(ore) {
  if (exactOres()) return Array.from(state.survey.counts.subarray(ore.kind * ROWS, (ore.kind + 1) * ROWS));
  const levels = new Array(ROWS).fill(0);
  const [low, high, peak] = ore.old;
  for (let y = low; y <= high; y++) levels[y] = peak ? 1 + Math.min(y - low, high - y) : 1;
  return levels;
}

function bestLevel(levels) {
  let best = -1;
  let most = 0;
  // The bottom five levels are mostly bedrock
  for (let i = 5; i < levels.length; i++) {
    // A wide average, so one lucky vein doesn't decide it
    let sum = 0;
    let weight = 0;
    for (let j = Math.max(0, i - 11); j <= i + 11; j++) {
      const near = 12 - Math.abs(i - j);
      sum += (levels[j] || 0) * near;
      weight += near;
    }
    if (sum / weight > most) [best, most] = [i, sum / weight];
  }
  return best;
}

// Joins neighbouring cells of giant vein into one vein each
function giantVeins(kind) {
  const list = [];
  const { giants } = state.survey;
  for (let i = 0; i < giants.length; i += 5) {
    if (giants[i] === kind) list.push({ x: giants[i + 1], y: giants[i + 2], z: giants[i + 3], n: giants[i + 4] });
  }
  const veins = [];
  while (list.length) {
    const group = [list.pop()];
    for (let i = 0; i < group.length; i++) {
      for (let j = list.length - 1; j >= 0; j--) {
        if (Math.hypot(list[j].x - group[i].x, list[j].z - group[i].z) < 48) group.push(...list.splice(j, 1));
      }
    }
    const n = group.reduce((sum, part) => sum + part.n, 0);
    const main = group.reduce((a, b) => (b.n > a.n ? b : a));
    veins.push({ ...main, n });
  }
  return veins.filter(vein => vein.n >= 12)
    .sort((a, b) => Math.hypot(a.x - state.survey.x, a.z - state.survey.z) - Math.hypot(b.x - state.survey.x, b.z - state.survey.z));
}

const ORE_HINTS = {
  deepDiamond: "Across a whole world, diamonds get more common the deeper you go.",
  emerald: "Emerald only generates in mountain biomes. Check a spot in the windswept hills or near peaks.",
  gold: "Badlands have far more gold than anywhere else, even near the surface.",
  debris: "Ancient debris never touches air, so it has to be dug or blasted out."
};

function spotRow(vein, text) {
  return `
    <li>
      <span>X ${vein.x}, Y ${vein.y}, Z ${vein.z}<small>${text}</small></span>
      <button type="button" class="link" data-copy="/tp @s ${vein.x} ${vein.y} ${vein.z}" aria-label="Copy teleport command for X ${vein.x}, Y ${vein.y}, Z ${vein.z}">Copy</button>
    </li>
  `;
}

function showOre() {
  if (!state.survey) return;
  const ore = currentOres().find(item => item.key === state.ore);
  const levels = oreLevels(ore);
  const best = exactOres() ? bestLevel(levels) : ore.old[2] || (ore.old[1] === 15 ? 11 : -1);
  const veins = [];
  for (let i = 0; i < state.survey.veins.length; i += 5) {
    const [kind, x, y, z, blocks] = state.survey.veins.subarray(i, i + 5);
    if (kind === ore.kind) veins.push({ x, y, z, blocks });
  }
  veins.sort((a, b) => b.blocks - a.blocks);
  state.survey.best = veins.slice(0, 5);

  let text = `<h3>${escapeHTML(ore.name)}</h3>`;
  if (!exactOres()) {
    const [low, high, peak] = ore.old;
    text += `<p>${peak ? `<strong>Mine around Y ${peak}.</strong>` : `<strong>Mine between Y ${low} and Y ${high}.</strong>`}
      ${ore.key === "emerald" ? "It only generates in mountain biomes." : peak ? `It runs from Y ${low} to Y ${high}.` : "It is spread evenly across those levels."}
      ${low < 11 && high < 20 ? "Y 11 keeps you above most lava." : ""}</p>
      <p>Exact ore spots need Minecraft 1.13 or newer.</p>`;
  } else if (!veins.length) {
    text += `<p>None around this spot. ${ORE_HINTS[ore.key] || "Try another place on the map."}</p>`;
  } else {
    text += `<p><strong>Mine at Y ${best + lowest()}.</strong> That level has the most ${escapeHTML(ore.name.toLowerCase())} here. ${ORE_HINTS[ore.key === "diamond" && lowest() ? "deepDiamond" : ore.key] || ""}</p>
      <h4>Biggest veins nearby</h4>
      <ol>${state.survey.best.map(vein => spotRow(vein, `Up to ${vein.blocks} ${vein.blocks === 1 ? "block" : "blocks"}`)).join("")}</ol>`;
  }

  if ((ore.key === "iron" || ore.key === "copper") && state.version.engine >= ENGINE.V1_18) {
    const giants = giantVeins(ore.kind).slice(0, 2);
    text += `<h4>Giant ${ore.key} veins</h4>` + (giants.length
      ? `<ol>${giants.map(vein => spotRow(vein, `${blocksText(Math.hypot(vein.x - state.survey.x, vein.z - state.survey.z))} from this spot`)).join("")}</ol>`
      : `<p>None within about 380 blocks.</p>`);
  }
  $("ore-facts").innerHTML = text;
  drawSlice(ore, levels, best);
  redraw();
}

const SANDY = new Set([2, 16, 17, 130, 26]);
const SNOWY = new Set([11, 12, 13, 30, 31, 140, 158, 178, 179, 180, 181]);
const RED = new Set([37, 38, 39, 165, 166, 167]);

function drawSlice(ore, levels, best) {
  const board = $("ore-canvas");
  const ratio = window.devicePixelRatio || 1;
  const width = board.clientWidth;
  const low = lowest();
  const small = width < 560;
  const axis = small ? 40 : 52;
  const bars = small ? 70 : 130;
  const columns = Math.min(SLICE, Math.floor((width - axis - bars) / (small ? 2.4 : 3)));
  const size = (width - axis - bars) / columns;
  const skip = Math.floor((SLICE - columns) / 2);
  const { slice, surface, biome } = state.survey;
  const nether = state.dim === -1;

  const ground = Array.from({ length: SLICE }, (_, x) => surface[x * SLICE + 88]);
  const roof = nether ? 128 : Math.max(72, ...ground) + 14;
  const rows = roof - low;
  const height = Math.round(rows * size) + 28;

  board.style.height = `${height}px`;
  board.width = Math.round(width * ratio);
  board.height = Math.round(height * ratio);
  const context = board.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const image = context.createImageData(columns, rows);
  const colours = Object.fromEntries(currentOres().map(item => [item.kind, rgb(item.colour)]));
  const cap = SANDY.has(biome) ? [[222, 203, 142], [205, 186, 126]]
    : RED.has(biome) ? [[201, 106, 53], [160, 82, 45]]
      : SNOWY.has(biome) ? [[240, 246, 250], [122, 88, 58]]
        : [[103, 158, 70], [122, 88, 58]];
  const lava = nether ? 31 : low ? -55 : 10;
  const mix = (a, b, part) => a.map((value, i) => value + (b[i] - value) * part);

  for (let i = 0; i < columns; i++) {
    const x = i + skip;
    for (let row = 0; row < rows; row++) {
      const y = roof - 1 - row;
      const block = slice[(y - low) * SLICE + x];
      const grain = ((Math.imul(x + 31, 73856093) ^ Math.imul(y + 97, 19349663)) >>> 8) % 17 - 8;
      let colour;

      if (!block) {
        if (!nether && y > ground[x]) colour = y < 63 ? [47, 95, 158] : mix([27, 30, 38], [122, 68, 34], clamp(1 - (y - 62) / (roof - 62), 0, 1) ** 1.6);
        else if (y <= lava) colour = [242, 108, 20];
        else colour = nether ? [34, 14, 15] : [17, 17, 20];
      } else {
        const deep = ground[x] - y;
        let rock = nether ? [112, 44, 44] : mix([74, 74, 82], [126, 126, 130], low ? clamp((y + 4) / 12, 0, 1) : 1);
        if (!nether && deep < 1) rock = ground[x] < 62 ? [150, 138, 104] : cap[0];
        else if (!nether && deep < 4) rock = ground[x] < 62 ? [134, 122, 92] : cap[1];
        colour = rock.map(value => value + grain);

        const kind = block === 20 ? 2 : block === 21 ? 3 : block - 1;
        if (block > 1 && colours[kind]) colour = kind === ore.kind ? colours[kind] : mix(colour, colours[kind], 0.28);
      }
      const at = (row * columns + i) * 4;
      image.data.set([...colour, 255], at);
    }
  }

  const scratch = document.createElement("canvas");
  scratch.width = columns;
  scratch.height = rows;
  scratch.getContext("2d").putImageData(image, 0, 0);
  context.imageSmoothingEnabled = false;
  context.fillStyle = "#181818";
  context.fillRect(0, 0, width, height);
  context.drawImage(scratch, axis, 0, columns * size, rows * size);

  const lineAt = y => (roof - y - 0.5) * size;
  const start = axis + columns * size;
  context.font = '500 13px "Inter", sans-serif';
  context.textBaseline = "middle";

  // Height labels
  context.fillStyle = "#a1a1aa";
  context.textAlign = "right";
  for (let y = Math.ceil(low / 32) * 32; y < roof; y += 32) {
    if (lineAt(y) < 10 || (best >= 0 && Math.abs(y - best - low) * size < 18)) continue;
    context.fillText(y, axis - 8, Math.min(lineAt(y), rows * size - 7));
  }

  // Blocks per level
  const most = Math.max(...levels, 1);
  context.fillStyle = ore.key === "coal" ? "#8d8d98" : ore.colour;
  levels.forEach((count, i) => {
    if (count) context.fillRect(start + 8, lineAt(i + low) - size / 2, Math.max(1, count / most * (bars - 16)), Math.max(1, size - 0.5));
  });

  if (best >= 0) {
    const y = clamp(lineAt(best + low), 9, rows * size - 9);
    context.strokeStyle = "#f97316";
    context.lineWidth = 2;
    context.setLineDash([6, 5]);
    context.beginPath();
    context.moveTo(axis, y);
    context.lineTo(width, y);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = "#f97316";
    context.fillRect(0, y - 10, axis - 2, 20);
    context.fillStyle = "#000";
    context.font = '700 13px "Inter", sans-serif';
    context.fillText(`Y ${best + low}`, axis - 6, y + 0.5);
  }

  context.fillStyle = "#a1a1aa";
  context.font = '500 13px "Inter", sans-serif';
  context.textAlign = "left";
  context.fillText(small ? "Side view" : "Side view, 16 blocks deep", axis, rows * size + 15);
  context.fillText(small ? "Amount" : "Amount by height", start + 8, rows * size + 15);
  board.setAttribute("aria-label", `Side view of the ground at X ${state.survey.x}, Z ${state.survey.z}. ${best >= 0 ? `Most ${ore.name.toLowerCase()} is at Y ${best + low}.` : `No ${ore.name.toLowerCase()} here.`}`);
}

$("survey-center").addEventListener("click", () => survey(Math.round(state.x), Math.round(state.z)));
$("survey-spawn").addEventListener("click", () => survey(state.home.x, state.home.z));

let lastWidth = 0;
new ResizeObserver(([entry]) => {
  if (Math.abs(entry.contentRect.width - lastWidth) < 1) return;
  lastWidth = entry.contentRect.width;
  if (state.survey && !$("seed-under").hidden) showOre();
}).observe($("ore-canvas"));

// Start

const own = ["1.20.1", "1.21.1", "1.19.2", "1.16.5", "1.12.2"];
const choice = $("seed-version");
const group = (label, versions, exact) => {
  const box = document.createElement("optgroup");
  box.label = label;
  versions.forEach(version => box.append(new Option(exact ? version.id : version.label, version.id)));
  choice.append(box);
};
group("Foundry mod versions", own.map(id => SEED_VERSIONS.find(version => version.id === id)), true);
group("Other Java versions", SEED_VERSIONS.filter(version => !own.includes(version.id)));
fillIcons(document);

const asked = new URLSearchParams(location.search);

loadData("seeds").catch(() => []).then(picks => {
  $("seed-picks").innerHTML = picks.map(pick => `
    <li><button type="button" data-seed="${escapeHTML(pick.seed)}" aria-pressed="false">
      <img src="${escapeHTML(pick.image)}" alt="" width="320" height="200" loading="lazy">
      <span><strong>${escapeHTML(pick.name)}</strong><span>${escapeHTML(pick.text)}</span><span>Java ${escapeHTML(pick.label)}</span></span>
    </button></li>
  `).join("");

  const openPick = pick => {
    // Keep the chosen version when this seed looks the same in it
    const version = pick.versions.includes(choice.value) ? choice.value : pick.versions[0];
    return openSeed(pick.seed, version, pick.name);
  };
  $("seed-picks").addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    openPick(picks.find(pick => pick.seed === button.dataset.seed));
    document.querySelector(".seed-start").scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
  });

  if (asked.get("seed")) return openSeed(asked.get("seed"), asked.get("version") || "1.21.1");
  choice.value = "1.21.1";
  return picks.length ? openPick(picks[0]) : openSeed(randomSeed(), "1.21.1");
});
