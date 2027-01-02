// World viewer on world-viewer.html. world-read.js opens saves, world-build.js makes the blocks in workers,
// world-looks.js makes the textures, and world-draw.js draws everything.

const $ = id => document.getElementById(id);
const canvas = $("world-canvas");
const paint = canvas.getContext("2d");
const box = $("world-box");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const touch = matchMedia("(pointer: coarse)").matches;
const view = new WorldView($("world-solid"));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const number = value => Math.round(value).toLocaleString("en-US");

const PREVIEW = {
  url: "assets/world/showcase/",
  name: "GX Foundry Showcase",
  about: "A hand-planned island made to test and show off the GX Foundry textures and shaders. Explore it here, or open a world of your own.",
  // Eye, turn, tilt, and how far ahead the view turns around
  places: [
    ["The Overlook", "The whole island", [75, 112, 224], 348, 12, 160],
    ["The Island", "Everything from above", [60, 470, 360], 0, 46, 560],
    ["The Castle", "Stone walls and long shadows", [92, 142, -20], 32, 10, 110],
    ["Throne Room", "Gold, candles, and polished floors", [155.5, 120.6, -142], 0, 2, 22],
    ["The Cathedral", "Stained glass", [112, 124, 46], 124, 19, 90],
    ["The Village", "Timber houses around a fountain", [31.5, 70, 60.5], 90, 4, 30],
    ["Mega Mansion", "White walls and an infinity pool", [-162, 106, 216], 299, 19, 62],
    ["Mountain Cottage", "Snow, pines, and a waterfall", [-193.5, 124, -151.5], 322, 2, 30],
    ["Crystal Grotto", "Lava, amethyst, and ores", [25.5, 76.6, -180.5], 0, 0, 16],
    ["Foundry Gallery", "Every full block on display", [187.5, 75, 290.5], 90, 3, 24],
    ["The Lighthouse", "A small island off the coast", [-26, 90, 300], 224, 7, 62]
  ]
};

const state = {
  mode: "orbit",
  far: 160, // from the eye to the spot it turns around
  detail: touch ? 128 : 256,
  cut: null,
  place: null,
  found: [],
  labels: []
};
let world = null; // the open save
let dim = null; // its open dimension
let run = 0;

function showError(text) {
  $("world-error").textContent = text || "";
  $("world-error").hidden = !text;
}

// Textures and models

const looks = new Worker("assets/js/world-looks.js?v=1");
const lookJobs = new Map();
let lookNumber = 0;
looks.onmessage = ({ data }) => { const job = lookJobs.get(data.id); lookJobs.delete(data.id); data.error ? job.reject(new Error(data.error)) : job.resolve(data.result); };
looks.onerror = () => showError("The viewer didn't start. Refresh the page, or use a current version of your browser.");
const askLooks = options => new Promise((resolve, reject) => { const id = ++lookNumber; lookJobs.set(id, { resolve, reject }); looks.postMessage({ id, ...options }); });

let sheets = new Map(); // texture name to a promise of its number and average color
let packSpaces = null;

function needSheets(names) {
  const missing = names.filter(name => !sheets.has(name));
  if (missing.length) {
    const made = askLooks({ textures: missing, size: view.sheetSize });
    missing.forEach((name, i) => sheets.set(name, made.then(list => ({ layer: view.addSheet(list[i].data), mean: list[i].mean }))));
  }
  return Promise.all(names.map(name => sheets.get(name)));
}

// Workers

const crew = [];
let wanted = [];
const pending = new Set();
const crewSize = clamp((navigator.hardwareConcurrency || 4) - 1, 1, touch ? 2 : 4);

function startCrew() {
  while (crew.length < crewSize) {
    const member = { worker: new Worker("assets/js/world-build.js?v=2"), jobs: new Map(), busy: 0, next: 0 };
    member.send = (job, options = {}) => new Promise((resolve, reject) => {
      const id = ++member.next;
      member.jobs.set(id, { resolve, reject });
      member.worker.postMessage({ id, job, ...options });
    });
    member.worker.onmessage = async ({ data }) => {
      if (data.ask) {
        let result;
        try { result = data.kind === "textures" ? await needSheets(data.list) : await askLooks({ models: data.list }); } catch { result = data.list.map(() => data.kind === "textures" ? { layer: 0, mean: [128, 128, 128] } : null); }
        member.worker.postMessage({ answer: data.ask, result });
        return;
      }
      const job = member.jobs.get(data.id);
      member.jobs.delete(data.id);
      if (data.error) job.reject(new Error(data.error)); else job.resolve(data.result);
    };
    member.worker.onerror = () => showError("The viewer didn't start. Refresh the page, or use a current version of your browser.");
    crew.push(member);
  }
}

const isFar = key => key[0] === "f";
const turnOf = (x, z) => ((x * 7 + z * 3) % crew.length + crew.length) % crew.length;

// What to load next: full detail close by, then simpler land
const blank = new Set(); // places with nothing saved

function plan() {
  if (!dim || !view.ready || !view.matrix) return;
  const [ex, , ez] = view.eye;
  const spot = focus();
  const list = [];
  const high = state.mode === "orbit" ? state.far : 0;
  const reach = high > 900 ? 0 : high > 450 ? state.detail * 0.5 : state.detail;
  const keep = reach + 128;
  const [cx, cz] = [Math.floor(spot[0] / 64), Math.floor(spot[2] / 64)];
  const n = Math.ceil(reach / 64);
  if (reach) for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const [x, z] = [(cx + i) * 64, (cz + j) * 64];
    const far = Math.hypot(x + 32 - spot[0], z + 32 - spot[2]);
    if (far > reach + 24) continue;
    if (!dim.regions[`${Math.floor(x / 512)},${Math.floor(z / 512)}`]) continue;
    const key = `t${x},${z}`;
    if (view.tiles.has(`${x},${z}`) || pending.has(key) || blank.has(key)) continue;
    list.push({ key, rank: far * (view.seen(x, z, 64, -64, 320) ? 1 : 2.5), job: "tile", x, z, options: { x, z, cut: state.cut ?? 9999 } });
  }
  for (const [key, tile] of view.tiles) {
    if (Math.hypot(tile.x + 32 - spot[0], tile.z + 32 - spot[2]) > keep) view.dropTile(key);
  }

  if (state.cut === null) {
    const most = view.reach;
    for (let rz = Math.floor((ez - most) / 512); rz <= Math.floor((ez + most) / 512); rz++) for (let rx = Math.floor((ex - most) / 512); rx <= Math.floor((ex + most) / 512); rx++) {
      const name = `${rx},${rz}`;
      if (!dim.regions[name]) continue;
      const dx = Math.max(rx * 512 - ex, 0, ex - rx * 512 - 512);
      const dz = Math.max(rz * 512 - ez, 0, ez - rz * 512 - 512);
      const far = Math.hypot(dx, dz, Math.max(0, view.eye[1] - 150));
      if (Math.hypot(dx, dz) > most) continue;
      const step = (far < 520 ? 2 : far < 1300 ? 4 : far < 3200 ? 8 : 16) * (touch ? 2 : 1);
      const have = view.far.get(name);
      const key = `f${name}|${step}`;
      if (have && have.step <= step && have.step * 4 > step || pending.has(key) || blank.has(`f${name}`)) continue;
      list.push({ key, rank: 130 + far * 0.6 + (have ? 400 : 0) + (view.seen(rx * 512, rz * 512, 512, -64, 320) ? 0 : 700), job: "relief", x: rx, z: rz, options: { x: rx, z: rz, step }, own: turnOf(rx, rz) });
    }
  }
  for (const [key, region] of view.far) if (Math.hypot(region.x + 256 - ex, region.z + 256 - ez) > view.reach + 900) view.dropFar(key);
  wanted = list.sort((a, b) => a.rank - b.rank);
  feed();
}

function feed() {
  for (const [i, member] of crew.entries()) {
    while (member.busy < 1) {
      const at = wanted.findIndex(one => one.own === undefined || one.own === i);
      if (at < 0) break;
      const [one] = wanted.splice(at, 1);
      const mine = run;
      pending.add(one.key);
      member.busy++;
      member.send(one.job, one.options).then(made => {
        if (mine !== run) return;
        if (one.job === "tile") {
          if (!made) blank.add(one.key);
          else view.addTile(`${one.x},${one.z}`, one.x, one.z, made);
        } else if (made.empty) blank.add(`f${one.x},${one.z}`);
        else view.addFar(`${one.x},${one.z}`, one.x * 512, one.z * 512, one.options.step, made);
      }).catch(error => {
        console.error(error);
        if (mine === run) blank.add(one.job === "tile" ? one.key : `f${one.x},${one.z}`);
      }).finally(() => {
        if (mine === run) pending.delete(one.key);
        member.busy--;
        planSoon();
        redraw();
      });
    }
  }
  const left = [...pending, ...wanted.map(one => one.key)].filter(key => !isFar(key)).length;
  $("world-busy").hidden = !left && !(pending.size && !view.tiles.size);
  $("world-busy").textContent = left > 2 ? `Building ${number(left)} areas` : "Building...";
}

let planned = 0;
function planSoon() {
  if (planned) return;
  planned = setTimeout(() => { planned = 0; plan(); }, 60);
}

// Camera. The eye can turn around a spot ahead of it, or fly.

const focus = () => state.mode === "fly" ? view.eye : view.eye.map((v, i) => v + (view.forward?.[i] ?? 0) * Math.min(state.far, 1500));
const pivot = () => view.eye.map((v, i) => v + view.forward[i] * state.far);

function redraw() { if (!frame) frame = requestAnimationFrame(draw); }
let frame = 0;

function moved() {
  closeIfFar();
  redraw();
  planSoon();
}

function draw(now) {
  frame = 0;
  const [width, height] = [canvas.clientWidth, canvas.clientHeight];
  if (!width) return;
  const ratio = devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) Object.assign(canvas, { width: Math.round(width * ratio), height: Math.round(height * ratio) });
  steer(now);
  view.aim(width, height);
  const spot = focus();
  const cover = clamp(state.mode === "orbit" ? state.far * 1.15 + 30 : 110, 60, state.detail + 40);
  // Shadows matter most in front of the eye
  view.draw(state.mode === "fly" ? spot.map((v, i) => v + view.forward[i] * cover * 0.7) : spot, cover);
  paint.setTransform(ratio, 0, 0, ratio, 0, 0);
  paint.clearRect(0, 0, width, height);
  drawLabels(width, height);
  $("world-north").firstElementChild.style.transform = `rotate(${-view.yaw}rad)`;
  if (!hovered) showSpot();
}

function showSpot() {
  const [x, y, z] = state.mode === "fly" ? view.eye : pivot();
  const way = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(((view.yaw / Math.PI * 4) % 8 + 8)) % 8];
  const hint = state.mode === "fly" ? (touch ? "Drag to look. Use the stick to move." : "Drag to look. W, A, S, D to move, Q and E for height.") : touch ? "Use two fingers to turn, tilt, and zoom." : "Drag to move. Right-drag to turn and tilt.";
  $("world-read").textContent = `X ${Math.round(x)}, Y ${Math.round(y)}, Z ${Math.round(z)}, facing ${way}. ${hint}`;
}

function drawLabels(width, height) {
  const taken = [];
  const tag = (text, x, y, z, colour, always) => {
    const at = view.toScreen(x, y, z);
    if (!at || !always && at[2] < 26 || at[2] > 2400 || at[0] < -40 || at[0] > width + 40 || at[1] < 0 || at[1] > height) return;
    paint.font = '600 14px "Inter", sans-serif';
    const wide = paint.measureText(text).width + 16;
    const spot = [at[0] - wide / 2, at[1] - 34, wide, 24];
    if (taken.some(([a, b, c, d]) => a < spot[0] + spot[2] && spot[0] < a + c && b < spot[1] + spot[3] && spot[1] < b + d)) return;
    taken.push(spot);
    paint.fillStyle = "#121212";
    paint.fillRect(...spot);
    paint.fillRect(at[0] - 1.5, at[1] - 10, 3, 10);
    paint.fillStyle = colour;
    paint.textBaseline = "middle";
    paint.fillText(text, spot[0] + 8, spot[1] + 12.5);
  };
  if (state.place) {
    const at = view.toScreen(state.place.x + 0.5, state.place.y + 0.5, state.place.z + 0.5);
    if (at) {
      // The edges of the block that was picked
      const p = (i) => view.toScreen(state.place.x + (i & 1), state.place.y + (i >> 1 & 1), state.place.z + (i >> 2));
      const c = [0, 1, 2, 3, 4, 5, 6, 7].map(p);
      if (c.every(Boolean)) for (const [colour, line] of [["#121212", 4], ["#f97316", 2]]) {
        paint.strokeStyle = colour;
        paint.lineWidth = line;
        paint.beginPath();
        for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) { paint.moveTo(c[a][0], c[a][1]); paint.lineTo(c[b][0], c[b][1]); }
        paint.stroke();
      }
    }
  }
  for (const [x, y, z] of state.found.slice(0, 200)) {
    const at = view.toScreen(x + 0.5, y + 0.5, z + 0.5);
    if (!at || at[2] > 900) continue;
    const size = clamp(300 / at[2], 5, 14);
    paint.fillStyle = "#121212";
    paint.fillRect(at[0] - size / 2 - 2, at[1] - size / 2 - 2, size + 4, size + 4);
    paint.fillStyle = "#f97316";
    paint.fillRect(at[0] - size / 2, at[1] - size / 2, size, size);
  }
  for (const label of state.labels) tag(label.name, ...label.at, "#f8fafc");
}

// Smooth trips

let flight = 0;
function flyTo({ eye, yaw = view.yaw, pitch = view.pitch, far = state.far }, quick) {
  cancelAnimationFrame(flight);
  const from = { eye: [...view.eye], yaw: view.yaw, pitch: view.pitch, far: state.far };
  const turn = ((yaw - from.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  const long = Math.hypot(...eye.map((v, i) => v - from.eye[i]));
  const time = quick || still.matches || long > 20000 ? 0 : clamp(500 + long * 1.6, 500, 1700);
  const began = performance.now();
  const go = now => {
    const part = time ? clamp((now - began) / time, 0, 1) : 1;
    const ease = part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2;
    // Rise a little on longer trips, to clear hills
    const hop = long > 80 ? Math.sin(ease * Math.PI) * Math.min(90, long * 0.16) : 0;
    view.eye = from.eye.map((v, i) => v + (eye[i] - v) * ease + (i === 1 ? hop : 0));
    view.yaw = from.yaw + turn * ease;
    view.pitch = from.pitch + (pitch - from.pitch) * ease;
    state.far = from.far * (far / from.far) ** ease;
    if (part < 1) { flight = requestAnimationFrame(go); redraw(); planSoon(); } else moved();
  };
  go(time ? began : began + 1);
}

// Look at a spot from nearby
function lookAt(x, y, z, far = 34) {
  const pitch = state.mode === "fly" ? 0.45 : clamp(view.pitch, 0.4, 0.9);
  const forward = [Math.sin(view.yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(view.yaw) * Math.cos(pitch)];
  flyTo({ eye: [x, y, z].map((v, i) => v - forward[i] * far), pitch, far });
}

function zoomBy(factor, px = canvas.clientWidth / 2, py = canvas.clientHeight / 2) {
  if (state.mode === "fly") {
    const ray = view.rayAt(px, py);
    const step = (1 - factor) * 40;
    view.eye = view.eye.map((v, i) => v + ray[i] * step);
    return moved();
  }
  const next = clamp(state.far * factor, 3, 3200);
  // Keep the spot under the pointer in place
  const ray = view.rayAt(px, py);
  const level = pivot()[1];
  const reach = ray[1] < -0.02 ? Math.min((level - view.eye[1]) / ray[1], state.far * 3) : state.far;
  const part = 1 - next / state.far;
  view.eye = view.eye.map((v, i) => v + ray[i] * reach * part);
  state.far = next;
  moved();
}

function turnBy(yaw, pitch) {
  const keep = pivot();
  view.yaw += yaw;
  view.pitch = clamp(view.pitch + pitch, state.mode === "fly" ? -1.5 : -0.35, 1.5);
  if (state.mode === "orbit") {
    view.aim(canvas.clientWidth, canvas.clientHeight);
    view.eye = keep.map((v, i) => v - view.forward[i] * state.far);
  }
  moved();
}

// Drag the land so the spot under the pointer stays under it
function dragFrom(before, now) {
  const level = pivot()[1];
  const hit = ([px, py]) => {
    const ray = view.rayAt(px, py);
    const far = ray[1] < -0.04 ? Math.min((level - view.eye[1]) / ray[1], state.far * 4) : state.far * 4;
    return [view.eye[0] + ray[0] * far, view.eye[2] + ray[2] * far];
  };
  if (view.eye[1] > level + 2 && view.pitch > 0.12) {
    const [a, b] = [hit(before), hit(now)];
    const most = state.far * 0.6;
    view.eye[0] += clamp(a[0] - b[0], -most, most);
    view.eye[2] += clamp(a[1] - b[1], -most, most);
  } else {
    const scale = state.far * 2 * view.spread[1] / canvas.clientHeight;
    view.eye = view.eye.map((v, i) => v - view.right[i] * (now[0] - before[0]) * scale + view.up[i] * (now[1] - before[1]) * scale);
  }
  moved();
}

// Keys and the on-screen stick move a little every frame

const held = new Set();
const stick = { x: 0, y: 0, lift: 0 };
let last = 0;

function steer(now = performance.now()) {
  const time = Math.min(60, now - last) / 1000;
  last = now;
  const on = key => held.has(key) ? 1 : 0;
  const ahead = on("w") + on("arrowup") - on("s") - on("arrowdown") - stick.y;
  const right = on("d") + on("arrowright") - on("a") - on("arrowleft") + stick.x;
  const lift = on("e") + on(" ") - on("q") + stick.lift;
  if (!ahead && !right && !lift) return;
  const speed = (state.mode === "fly" ? 24 : clamp(state.far * 0.9, 12, 900)) * (held.has("shift") ? 4 : 1) * Math.min(0.05, time || 0.016);
  const level = state.mode === "fly" ? [Math.sin(view.yaw) * Math.cos(view.pitch), -Math.sin(view.pitch), -Math.cos(view.yaw) * Math.cos(view.pitch)] : [Math.sin(view.yaw), 0, -Math.cos(view.yaw)];
  view.eye = [view.eye[0] + (level[0] * ahead + Math.cos(view.yaw) * right) * speed, view.eye[1] + (level[1] * ahead + lift) * speed, view.eye[2] + (level[2] * ahead + Math.sin(view.yaw) * right) * speed];
  closeIfFar();
  planSoon();
  redraw();
}

canvas.addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === "+" || key === "=") zoomBy(0.8);
  else if (key === "-") zoomBy(1.25);
  else if (key === "r") turnBy(0, 0.08);
  else if (key === "f") turnBy(0, -0.08);
  else if (key === "z") turnBy(-0.12, 0);
  else if (key === "x") turnBy(0.12, 0);
  else if (key === "enter") inspect([canvas.clientWidth / 2, canvas.clientHeight / 2]);
  else if (key === "escape") closePlace();
  else if (/^(w|a|s|d|q|e| |arrow(up|down|left|right))$/.test(key)) { if (!held.size) last = performance.now(); held.add(key); redraw(); } else return;
  event.preventDefault();
});
addEventListener("keydown", event => { if (event.key === "Shift") held.add("shift"); });
addEventListener("keyup", event => held.delete(event.key.toLowerCase()));
addEventListener("blur", () => held.clear());

// Pointers

const pointers = new Map();
let dragged = 0;
let pinch = 0;
let twist = 0;
let turning = false;
let hovered = false;
const local = event => { const at = canvas.getBoundingClientRect(); return [event.clientX - at.left, event.clientY - at.top]; };

canvas.addEventListener("pointerdown", event => {
  cancelAnimationFrame(flight);
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, local(event));
  if (pointers.size === 1) dragged = 0;
  turning = event.button === 2 || event.button === 1 || event.shiftKey || event.ctrlKey;
  pinch = 0;
  if (event.button === 1) event.preventDefault();
});

canvas.addEventListener("pointermove", event => {
  const before = pointers.get(event.pointerId);
  const now = local(event);
  if (!before) return;
  pointers.set(event.pointerId, now);
  const [dx, dy] = [now[0] - before[0], now[1] - before[1]];
  dragged += Math.abs(dx) + Math.abs(dy);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (pinch) {
      const change = (angle - twist + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      turnBy(-change, dy * 0.0035);
      zoomBy(pinch / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    pinch = gap;
    twist = angle;
    return;
  }
  if (dragged <= 4) return;
  canvas.classList.add("moving");
  if (state.mode === "fly") turnBy(-dx * 0.0042, -dy * 0.0042);
  else if (turning) turnBy(dx * 0.006, dy * 0.005);
  else dragFrom(before, now);
});

function pointerDone(event) {
  const was = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  pinch = 0;
  canvas.classList.remove("moving");
  if (event.type === "pointerup" && was && dragged <= 4 && !turning) inspect(was);
}
canvas.addEventListener("pointerup", pointerDone);
canvas.addEventListener("pointercancel", pointerDone);
canvas.addEventListener("contextmenu", event => event.preventDefault());
canvas.addEventListener("wheel", event => {
  if (document.activeElement !== canvas && !document.fullscreenElement) return;
  event.preventDefault();
  zoomBy(Math.exp(clamp(event.deltaY * (event.deltaMode ? 30 : 1), -240, 240) * 0.0016), ...local(event));
}, { passive: false });

// Each press turns a little, and holding keeps going
let spinning = 0;
$("world-turn").addEventListener("pointerdown", event => {
  const way = event.target.closest("[data-turn]")?.dataset.turn;
  if (!way) return;
  const [yaw, pitch] = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] }[way];
  let before = performance.now();
  const go = now => { const time = Math.min(50, now - before) / 1000; before = now; turnBy(yaw * time * 1.5, pitch * time); spinning = requestAnimationFrame(go); };
  spinning = requestAnimationFrame(go);
});
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => cancelAnimationFrame(spinning));
$("world-turn").addEventListener("click", event => {
  const way = event.target.closest("[data-turn]")?.dataset.turn;
  if (way && event.detail === 0) turnBy(...{ left: [-0.3, 0], right: [0.3, 0], up: [0, 0.12], down: [0, -0.12] }[way]);
});
$("world-north").addEventListener("click", () => turnBy(-view.yaw, 0));
$("world-in").addEventListener("click", () => zoomBy(0.7));
$("world-out").addEventListener("click", () => zoomBy(1.43));
if (!box.requestFullscreen) $("world-full").hidden = true;
$("world-full").addEventListener("click", () => document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen().then(() => canvas.focus()));

const pad = $("world-stick");
pad.addEventListener("pointerdown", event => { pad.setPointerCapture(event.pointerId); pushStick(event); });
pad.addEventListener("pointermove", event => { if (pad.hasPointerCapture(event.pointerId)) pushStick(event); });
for (const type of ["pointerup", "pointercancel"]) pad.addEventListener(type, () => { stick.x = stick.y = 0; pad.firstElementChild.style.transform = ""; });
function pushStick(event) {
  const at = pad.getBoundingClientRect();
  let [x, y] = [(event.clientX - at.left) / at.width * 2 - 1, (event.clientY - at.top) / at.height * 2 - 1];
  const long = Math.max(1, Math.hypot(x, y));
  [stick.x, stick.y] = [x / long, y / long];
  pad.firstElementChild.style.transform = `translate(${stick.x * 38}px, ${stick.y * 38}px)`;
  redraw();
}
$("world-lift").addEventListener("pointerdown", event => { const way = event.target.closest("[data-lift]"); if (way) { stick.lift = Number(way.dataset.lift); redraw(); } });
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => { stick.lift = 0; });
$("world-lift").addEventListener("contextmenu", event => event.preventDefault());

function setMode(mode) {
  if (mode === state.mode) return;
  state.mode = mode;
  if (mode === "orbit") {
    // Turn around whatever is ahead
    state.far = clamp(state.far, 8, 120);
    view.pitch = clamp(view.pitch, -0.35, 1.5);
  } else if (state.far > 220) {
    // From high above, come down first
    const [x, y, z] = pivot();
    flyTo({ eye: [x, y + 40, z], pitch: 0.35, far: 30 });
  }
  for (const button of document.querySelectorAll("#world-modes button")) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  box.classList.toggle("flying", mode === "fly");
  box.classList.toggle("sticks", mode === "fly" && touch);
  $("world-stick").hidden = $("world-lift").hidden = !(mode === "fly" && touch);
  moved();
}
$("world-modes").addEventListener("click", event => { const mode = event.target.closest("button")?.dataset.mode; if (mode) { setMode(mode); canvas.focus({ preventScroll: true }); } });

// Picking a block

async function inspect([px, py]) {
  if (!dim) return;
  const mine = run;
  const made = await crew[0].send("pick", { from: view.eye, ray: view.rayAt(px, py), far: 1400, cut: state.cut ?? 9999 }).catch(() => null);
  if (mine !== run) return;
  if (!made) return closePlace();
  openPlace(made);
}

const spoken = text => text.replace(/^.*:/, "").replace(/_/g, " ").replace(/^./, c => c.toUpperCase());

function openPlace(place) {
  state.place = place;
  const [name, rest] = place.state.split("[");
  const space = name.includes(":") ? name.split(":")[0] : "";
  const details = rest ? rest.slice(0, -1).split(",").filter(pair => !/^(waterlogged|distance|persistent|powered|occupied|signal_fire|enabled|triggered|locked)=/.test(pair)).map(pair => pair.replace("=", ": ").replace(/_/g, " ")).join(", ") : "";
  $("world-pop").innerHTML = `
    <h4><span>${escapeHTML(spoken(name))}</span></h4>
    <button type="button" class="close" aria-label="Close">&times;</button>
    <p>X ${place.x}, Y ${place.y}, Z ${place.z}<br><span class="meta">${escapeHTML(spoken(place.biome))}${space ? `, from ${escapeHTML(space)}` : ""}</span></p>
    ${details ? `<code>${escapeHTML(details)}</code>` : ""}
    <div class="actions">
      <button type="button" class="link" data-copy="/tp @s ${place.x} ${place.y + 1} ${place.z}">Copy teleport</button>
      <button type="button" class="link" data-look>Go here</button>
    </div>`;
  $("world-pop").hidden = false;
  redraw();
}

function closePlace() {
  state.place = null;
  $("world-pop").hidden = true;
  redraw();
}
function closeIfFar() { if (state.place && Math.hypot(...["x", "y", "z"].map((k, i) => state.place[k] - view.eye[i])) > 1600) closePlace(); }

$("world-pop").addEventListener("click", event => {
  if (event.target.closest(".close")) { closePlace(); canvas.focus({ preventScroll: true }); }
  if (event.target.closest("[data-look]")) lookAt(state.place.x + 0.5, state.place.y + 0.5, state.place.z + 0.5, 12);
});

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  const label = button.dataset.label ||= button.textContent;
  if (button.id === "world-link") button.dataset.copy = viewLink();
  try { await navigator.clipboard.writeText(button.dataset.copy); button.textContent = "Copied"; } catch { button.textContent = "Couldn't copy"; }
  setTimeout(() => { button.textContent = label; }, 1600);
});

// Opening saves

const SAVE_FILE = /(^|\/)(region\/r\.-?\d+\.-?\d+\.mca|region\/c\.-?\d+\.-?\d+\.mcc|level\.dat|playerdata\/[^/]+\.dat|players\/data\/[^/]+\.dat|icon\.png)$/;

// files: [{ path, file }], where file is a File or { zip, path }
function sortWorlds(files) {
  const worlds = new Map();
  const tops = files.filter(one => /(^|\/)level\.dat$/.test(one.path)).map(one => one.path.slice(0, -9)).sort((a, b) => b.length - a.length);
  const worldOf = top => {
    if (!worlds.has(top)) worlds.set(top, { top, name: top.split("/").filter(Boolean).pop() || "World", dims: new Map(), players: [] });
    return worlds.get(top);
  };
  for (const { path, file } of files) {
    if (file.size === 0) continue;
    const m = path.match(/^(.*?)(?:region\/)?([rc])\.(-?\d+)\.(-?\d+)\.(mca|mcc)$/);
    if (m) {
      if (/(^|\/)(entities|poi)\/[^/]*$/.test(path)) continue;
      const top = tops.find(one => m[1].startsWith(one)) ?? m[1].replace(/(DIM-?\d+|dimensions\/[^/]+\/.+)\/$/, "");
      const rest = m[1].slice(top.length).replace(/\/$/, "");
      const id = rest === "" || rest === "dimensions/minecraft/overworld" ? "overworld" : /^(DIM-1|dimensions\/minecraft\/the_nether)$/.test(rest) ? "nether" : /^(DIM1|dimensions\/minecraft\/the_end)$/.test(rest) ? "end" : rest.replace(/^dimensions\//, "").replace("/", ":");
      const owner = worldOf(top);
      if (!owner.dims.has(id)) owner.dims.set(id, { id, regions: {}, extra: {} });
      if (m[2] === "r") owner.dims.get(id).regions[`${Number(m[3])},${Number(m[4])}`] = file;
      else owner.dims.get(id).extra[`c.${m[3]}.${m[4]}.mcc`] = file;
      continue;
    }
    const top = tops.find(one => path.startsWith(one));
    if (top === undefined) continue;
    const rest = path.slice(top.length);
    if (rest === "level.dat") worldOf(top).level = file;
    else if (rest === "icon.png") worldOf(top).icon = file;
    else if (/^(playerdata|players\/data)\/[^/]+\.dat$/.test(rest)) worldOf(top).players.push(file);
  }
  return [...worlds.values()].filter(one => [...one.dims.values()].some(part => Object.keys(part.regions).length));
}

const zips = new Map();
async function bytesOf(file) {
  if (!file.zip) return new Uint8Array(await file.arrayBuffer());
  if (!zips.has(file.zip)) zips.set(file.zip, Zip.open(file.zip));
  return (await zips.get(file.zip)).read(file.path);
}
async function readDat(file) {
  const bytes = await bytesOf(file);
  return Nbt.read(bytes[0] === 31 ? await unpack(bytes, "gzip") : bytes);
}

async function openFiles(list) {
  showError("");
  const files = [];
  let bedrock = false;
  for (const { path, file } of list) {
    if (/\.mcworld$/i.test(path) || /(^|\/)levelname\.txt$/.test(path)) bedrock = true;
    if (/\.zip$/i.test(path)) {
      try {
        const zip = await (zips.set(file, Zip.open(file)).get(file));
        for (const name of zip.names()) {
          if (SAVE_FILE.test(name)) files.push({ path: name, file: { zip: file, path: name, size: zip.entries.get(name).size } });
          if (/(^|\/)levelname\.txt$/.test(name)) bedrock = true;
        }
      } catch (error) { showError(`${file.name} didn't open: ${error.message}.`); return; }
    } else if (SAVE_FILE.test(path) || /^(.*\/)?r\.-?\d+\.-?\d+\.mca$/.test(path)) files.push({ path, file });
  }
  const worlds = sortWorlds(files);
  if (!worlds.length) {
    showError(bedrock ? "That's a Bedrock world. This viewer opens Java Edition worlds only." : "No Java Edition world was found there. Open the folder that has level.dat inside it, or your whole saves folder.");
    return;
  }
  for (const one of worlds) await readLevel(one);
  worlds.sort((a, b) => (b.played || 0) - (a.played || 0));
  listWorlds(worlds);
  await openWorld(worlds[0]);
  $("world-name").scrollIntoView({ block: "start", behavior: still.matches ? "auto" : "smooth" });
}

async function readLevel(one) {
  one.spots = [];
  if (!one.level) return;
  try {
    const root = await readDat(one.level);
    const data = root.Data || root;
    one.name = data.LevelName || one.name;
    one.version = data.Version?.Name;
    one.played = Number(data.LastPlayed || 0);
    const seed = data.WorldGenSettings?.seed ?? data.RandomSeed;
    if (seed !== undefined) one.seed = String(seed);
    const spawn = data.spawn?.pos ? [...data.spawn.pos] : data.SpawnX !== undefined ? [data.SpawnX, data.SpawnY, data.SpawnZ] : null;
    if (spawn) one.spots.push({ name: "Spawn", text: "Where new players start", at: spawn, dim: dimOf(data.spawn?.dimension) });
    if (data.Player?.Pos) one.spots.unshift({ name: "You", text: "Where you last stood", at: data.Player.Pos, dim: dimOf(data.Player.Dimension) });
    // Before 1.13, mods got their block numbers when the world was made
    const list = root.FML?.Registries?.["minecraft:blocks"]?.ids || root.fml?.Registries?.["minecraft:blocks"]?.ids || root.FML?.ItemData?.filter(row => row.K?.charCodeAt(0) === 1).map(row => ({ K: row.K.slice(1), V: row.V }));
    if (list) one.ids = Object.fromEntries(list.map(row => [row.V, row.K]));
  } catch (error) { console.warn(error); }
  const more = one.players.slice(0, 40);
  for (const [i, file] of more.entries()) {
    try {
      const { Pos, Dimension } = await readDat(file);
      if (!Pos || one.spots.some(spot => spot.at.every((v, k) => Math.abs(v - Pos[k]) < 2))) continue;
      one.spots.push({ name: more.length > 1 ? `Player ${i + 1}` : "Player", text: "Last position", at: Pos, dim: dimOf(Dimension) });
    } catch { /* leave this one out */ }
  }
}

function dimOf(value) {
  if (value === undefined || value === null || value === 0 || value === "minecraft:overworld") return "overworld";
  if (value === -1 || value === "minecraft:the_nether") return "nether";
  if (value === 1 || value === "minecraft:the_end") return "end";
  return typeof value === "number" ? `DIM${value}` : String(value);
}

function listWorlds(worlds) {
  const list = $("world-list");
  list.hidden = worlds.length < 2;
  list.innerHTML = worlds.map((one, i) => `<li><button type="button" data-world="${i}"><i></i><div><strong>${escapeHTML(one.name)}</strong><span>${one.version ? `Java ${escapeHTML(one.version)}` : "Java Edition"}</span></div></button></li>`).join("");
  list.onclick = event => { const at = event.target.closest("[data-world]")?.dataset.world; if (at !== undefined) openWorld(worlds[at]); };
  worlds.forEach(async (one, i) => {
    if (!one.icon || list.hidden) return;
    const picture = new Image();
    picture.alt = "";
    picture.src = URL.createObjectURL(new Blob([await bytesOf(one.icon)], { type: "image/png" }));
    list.querySelector(`[data-world="${i}"] i`)?.replaceWith(picture);
  });
  list.worlds = worlds;
}

const DIM_NAMES = { overworld: "Overworld", nether: "Nether", end: "End" };

async function openWorld(one) {
  world = one;
  const list = $("world-list");
  (list.worlds || []).forEach((other, i) => list.querySelector(`[data-world="${i}"]`)?.setAttribute("aria-pressed", String(other === one)));
  const dims = [...one.dims.values()].filter(part => Object.keys(part.regions).length).sort((a, b) => ["overworld", "nether", "end"].indexOf(b.id) < 0 ? -1 : ["overworld", "nether", "end"].indexOf(a.id) < 0 ? 1 : ["overworld", "nether", "end"].indexOf(a.id) - ["overworld", "nether", "end"].indexOf(b.id));
  one.order = dims;
  $("world-dims").innerHTML = dims.map(part => `<button type="button" data-dim="${escapeHTML(part.id)}">${escapeHTML(DIM_NAMES[part.id] || spoken(part.id))}</button>`).join("");
  $("world-name").textContent = one.name;
  const count = dims.reduce((sum, part) => sum + Object.keys(part.regions).length, 0);
  $("world-about").textContent = one.about || `${one.version ? `Made for Java ${one.version}. ` : ""}${one.seed ? `Seed ${one.seed}. ` : ""}${number(count)} region ${count === 1 ? "file" : "files"} in ${dims.length === 1 ? "one dimension" : `${dims.length} dimensions`}.`;
  const link = $("world-seed");
  link.hidden = !one.seed || one.seed === "0";
  if (!link.hidden) link.href = `seed-map.html?seed=${encodeURIComponent(one.seed)}${/^[\d.]+$/.test(one.version || "") ? `&version=${one.version}` : ""}`;
  $("world-preview").hidden = Boolean(one.preview);
  $("world-link").hidden = !one.preview;
  await openDim(dims[0].id);
}

async function openDim(id, keep) {
  run++;
  dim = world.dims.get(id);
  wanted = [];
  pending.clear();
  blank.clear();
  view.clear();
  state.found = [];
  state.place = null;
  $("world-pop").hidden = true;
  $("find-list").hidden = true;
  $("find-note").textContent = "Searches the land around where you are.";
  for (const button of $("world-dims").children) button.setAttribute("aria-pressed", String(button.dataset.dim === id));
  view.place = id === "nether" ? "nether" : id === "end" ? "end" : "overworld";
  startCrew();
  const plain = { kind: world.preview ? "preview" : "files", regions: dim.regions, extra: dim.extra, ids: world.ids, palette: world.palette, biomes: world.biomes, url: world.preview && new URL(PREVIEW.url, location.href).href, models: packSpaces };
  await Promise.all(crew.map(member => member.send("world", { world: plain, fresh: true })));
  sheets = sheets || new Map();
  listPlaces();
  // The Nether has a roof, so start with it off
  const roofed = id === "nether";
  setCut(roofed ? 100 : null, true);
  if (!keep) {
    const spot = world.preview ? null : world.spots.find(one => one.dim === id) || await middleOf(dim);
    if (spot) startAt(spot);
  }
  view.aim(canvas.clientWidth, canvas.clientHeight);
  moved();
}

// The explored chunk nearest the middle of the closest region
async function middleOf(part) {
  const list = Object.keys(part.regions).map(key => key.split(",").map(Number)).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const [rx, rz] of list.slice(0, 12)) {
    const file = part.regions[`${rx},${rz}`];
    const head = file.zip ? await bytesOf(file) : new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const found = [];
    for (let i = 0; i < 1024 && i * 4 + 3 < head.length; i++) if (head[i * 4] || head[i * 4 + 1] || head[i * 4 + 2]) found.push([i % 32, i >> 5]);
    if (!found.length) continue;
    const [mx, mz] = [0, 1].map(k => found.reduce((sum, one) => sum + one[k], 0) / found.length);
    const [cx, cz] = found.sort((a, b) => Math.hypot(a[0] - mx, a[1] - mz) - Math.hypot(b[0] - mx, b[1] - mz))[0];
    return { at: [rx * 512 + cx * 16 + 8, 70, rz * 512 + cz * 16 + 8] };
  }
  return { at: [0, 80, 0] };
}

function startAt({ at: [x, y, z] }) {
  setMode("orbit");
  view.yaw = 0.6;
  view.pitch = 0.62;
  state.far = 120;
  const [s, c] = [Math.sin(view.pitch), Math.cos(view.pitch)];
  view.eye = [x - Math.sin(view.yaw) * c * 120, y + 4 + s * 120, z + Math.cos(view.yaw) * c * 120];
}

$("world-dims").addEventListener("click", event => { const id = event.target.closest("[data-dim]")?.dataset.dim; if (id && id !== dim.id) openDim(id); });

// Places

const places = [];
function listPlaces() {
  places.length = 0;
  if (world.preview) for (const [name, text, eye, yaw, pitch, far] of PREVIEW.places) {
    places.push({ name, text, pose: { eye, yaw: yaw * Math.PI / 180, pitch: pitch * Math.PI / 180, far } });
  } else for (const spot of world.spots) places.push(spot);
  $("world-places").innerHTML = places.length ? places.map((place, i) => `<li><button type="button" data-place="${i}"><div><strong>${escapeHTML(place.name)}</strong><small>${escapeHTML(place.text)}${place.at ? `. X ${Math.round(place.at[0])}, Y ${Math.round(place.at[1])}, Z ${Math.round(place.at[2])}` : ""}${place.dim && place.dim !== "overworld" ? `, ${escapeHTML(DIM_NAMES[place.dim] || spoken(place.dim))}` : ""}</small></div></button></li>`).join("") : '<li><p class="meta">This world has no level.dat, so spawn and player spots aren\'t known.</p></li>';
  state.labels = world.preview ? [] : places.filter(place => place.dim === dim.id).map(place => ({ name: place.name, at: [place.at[0], place.at[1] + 2, place.at[2]] }));
}

$("world-places").addEventListener("click", async event => {
  const place = places[event.target.closest("[data-place]")?.dataset.place];
  if (!place) return;
  if (place.pose) {
    setCut(null);
    // These are views from the ground, so flying suits them
    if (place.pose.far < 100) setMode("fly"); else setMode("orbit");
    flyTo(place.pose);
  } else {
    if (place.dim !== dim.id && world.dims.has(place.dim)) await openDim(place.dim, true);
    lookAt(...place.at, 60);
  }
  showCanvas();
});

function showCanvas() { if (matchMedia("(max-width: 1000px)").matches) box.scrollIntoView({ block: "center", behavior: still.matches ? "auto" : "smooth" }); }

$("world-go").addEventListener("submit", event => {
  event.preventDefault();
  const [x, y, z] = ["x", "y", "z"].map(name => event.target[name].value.trim());
  if (x === "" || z === "" || [x, y, z].some(v => v && !Number.isFinite(Number(v)))) return;
  const level = y === "" ? view.groundAt(Number(x), Number(z)) ?? 80 : Number(y);
  lookAt(Number(x) + 0.5, level, Number(z) + 0.5, 60);
  showCanvas();
});

// Finding blocks

const IDEAS = ["chest", "barrel", "shulker box", "spawner", "trial spawner", "vault", "diamond ore", "ancient debris", "emerald ore", "gold ore", "nether portal", "end portal frame", "beacon", "enchanting table", "bed", "bell", "bookshelf", "hopper", "furnace", "sign", "amethyst cluster", "suspicious sand", "sculk shrieker", "lava"];
$("block-ideas").innerHTML = IDEAS.map(idea => `<option value="${idea}">`).join("");

$("world-find").addEventListener("submit", async event => {
  event.preventDefault();
  const text = event.target.block.value.trim().toLowerCase().replace(/^.*:/, "");
  if (!text || !dim) return;
  const mine = run;
  const words = `(^|_)${text.replace(/[^a-z0-9_ ]/g, "").replace(/s$/, "").replace(/ /g, "_")}s?($|_)`;
  const [x, , z] = focus();
  const near = Object.keys(dim.regions).map(key => key.split(",").map(Number)).map(([rx, rz]) => ({ rx, rz, far: Math.hypot(Math.max(rx * 512 - x, 0, x - rx * 512 - 512), Math.max(rz * 512 - z, 0, z - rz * 512 - 512)) })).filter(one => one.far < 600).sort((a, b) => a.far - b.far);
  const note = $("find-note");
  let [done, total, all] = [0, 0, []];
  note.textContent = "Searching...";
  await Promise.all(near.map(async one => {
    const made = await crew[turnOf(one.rx, one.rz)].send("find", { x: one.rx, z: one.rz, words, limit: 3000 }).catch(() => ({ found: [], total: 0 }));
    if (mine !== run) return;
    total += made.total;
    all = all.concat(made.found);
    note.textContent = `Searching... ${++done} of ${near.length}`;
  }));
  if (mine !== run) return;
  const sorted = all.map(row => [...row, Math.hypot(row[0] - x, row[2] - z)]).sort((a, b) => a[4] - b[4]);
  state.found = sorted.slice(0, 200);
  note.textContent = total ? `Found ${number(total)}. ${total > 60 ? "The 60 closest are listed." : "Closest first."}` : `No ${text} within about 600 blocks of here.`;
  $("find-list").hidden = !total;
  $("find-list").innerHTML = sorted.slice(0, 60).map((row, i) => `<li><button type="button" data-found="${i}"><div><strong>${escapeHTML(spoken(row[3]))}</strong><small>X ${row[0]}, Y ${row[1]}, Z ${row[2]}, ${number(row[4])} blocks away</small></div></button></li>`).join("");
  redraw();
});

$("find-list").addEventListener("click", async event => {
  const row = state.found[event.target.closest("[data-found]")?.dataset.found];
  if (!row) return;
  const [x, y, z, name] = row;
  // Cut down to buried ones
  setCut(await crew[0].send("covered", { x, y, z }).catch(() => false) ? y + 1 : null);
  lookAt(x + 0.5, y + 0.5, z + 0.5, 22);
  openPlace({ x, y, z, state: name, biome: "" });
  showCanvas();
});

// Settings

function setTime(value) {
  view.time = value;
  $("set-time").value = value;
  for (const button of $("world-times").children) button.setAttribute("aria-pressed", String(Math.abs(Number(button.dataset.time) - value) < 0.006));
  redraw();
}
$("set-time").addEventListener("input", event => setTime(Number(event.target.value)));
$("world-times").addEventListener("click", event => { const time = event.target.closest("[data-time]")?.dataset.time; if (time) setTime(Number(time)); });

let cutting = 0;
function setCut(height, quiet) {
  const before = state.cut;
  state.cut = height;
  view.cut = height ?? 9999;
  $("set-cut").checked = height !== null;
  $("cut-height").disabled = height === null;
  if (height !== null) $("cut-height").value = height;
  $("cut-read").textContent = `Y ${$("cut-height").value}`;
  if (before === height || quiet) return;
  // Keep showing the old cut until the new one is ready
  clearTimeout(cutting);
  cutting = setTimeout(() => {
    run++;
    pending.clear();
    blank.clear();
    wanted = [];
    for (const key of [...view.tiles.keys()]) view.dropTile(key);
    moved();
  }, 120);
}
$("set-cut").addEventListener("change", event => {
  if (!event.target.checked) return setCut(null);
  setCut(clamp(Math.round(state.mode === "fly" ? view.eye[1] : pivot()[1]), -64, 319));
});
$("cut-height").addEventListener("input", event => setCut(Number(event.target.value)));

function showDetail() { $("set-detail").value = state.detail; $("detail-read").textContent = `${state.detail} blocks`; }
$("set-detail").addEventListener("input", event => { state.detail = Number(event.target.value); showDetail(); moved(); });

// Packs

async function addPacks(files) {
  const note = $("pack-note");
  note.textContent = `Opening ${files.length === 1 ? files[0].name : `${number(files.length)} files`}...`;
  const made = await askLooks({ packs: files }).catch(error => ({ report: [], error: error.message }));
  const good = made.report.filter(one => !one.bad && !one.empty);
  if (!good.length) { note.textContent = made.error ? `That didn't work: ${made.error}.` : "No textures were found in there. Add a texture pack zip, mod files, or a game jar."; return; }
  const textures = good.reduce((sum, one) => sum + one.textures, 0);
  const skipped = made.report.length - good.length;
  note.textContent = `Using ${number(textures)} block textures from ${good.length === 1 ? good[0].name : `${number(good.length)} files`}.${skipped ? ` ${number(skipped)} had none.` : ""}`;
  packSpaces = made.game ? made.spaces : made.spaces.filter(space => space !== "minecraft");
  const size = clamp(2 ** Math.round(Math.log2(made.size || 16)), 16, touch ? 32 : 64);
  sheets = new Map();
  view.clearSheets(size);
  $("clear-packs").hidden = false;
  const cut = state.cut;
  await openDim(dim.id, true);
  if (cut !== null) setCut(cut, true);
  moved();
}
$("add-packs").addEventListener("click", () => $("pack-input").click());
$("pack-input").addEventListener("change", event => { const files = [...event.target.files]; event.target.value = ""; if (files.length) addPacks(files); });
$("clear-packs").addEventListener("click", async () => {
  await askLooks({ forget: true });
  packSpaces = null;
  sheets = new Map();
  view.clearSheets(16);
  $("clear-packs").hidden = true;
  $("pack-note").textContent = "";
  await openDim(dim.id, true);
});

// Files in

$("open-folder").addEventListener("click", () => $("folder-input").click());
$("open-zip").addEventListener("click", () => $("zip-input").click());
if (touch && !("webkitdirectory" in $("folder-input"))) $("open-folder").hidden = true;
$("folder-input").addEventListener("change", event => { const list = [...event.target.files].map(file => ({ path: file.webkitRelativePath || file.name, file })); event.target.value = ""; if (list.length) openFiles(list); });
$("zip-input").addEventListener("change", event => { const list = [...event.target.files].map(file => ({ path: file.name, file })); event.target.value = ""; if (list.length) openFiles(list); });

let over = 0;
addEventListener("dragenter", event => { if ([...event.dataTransfer?.types || []].includes("Files")) { over++; document.body.classList.add("dropping"); } });
addEventListener("dragleave", () => { if (--over <= 0) { over = 0; document.body.classList.remove("dropping"); } });
addEventListener("dragover", event => event.preventDefault());
addEventListener("drop", async event => {
  event.preventDefault();
  over = 0;
  document.body.classList.remove("dropping");
  const entries = [...event.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
  const list = [];
  const walk = async (entry, path, deep) => {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject)).catch(() => null);
      if (file) list.push({ path: path + entry.name, file });
      return;
    }
    if (deep > 7 || /^(entities|poi|advancements|stats|datapacks|logs|mods|config|resourcepacks|shaderpacks)$/.test(entry.name)) return;
    const reader = entry.createReader();
    for (;;) {
      const some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject)).catch(() => []);
      if (!some.length) break;
      for (const one of some) await walk(one, `${path}${entry.name}/`, deep + 1);
    }
  };
  for (const entry of entries) await walk(entry, "", 0);
  if (!list.length) return;
  // Mods and packs can be dropped too
  if (list.every(one => /\.jar$/i.test(one.path))) return addPacks(list.map(one => one.file));
  if (list.length === 1 && /\.zip$/i.test(list[0].path)) {
    const zip = await Zip.open(list[0].file).catch(() => null);
    if (zip && zip.has("pack.mcmeta") && !zip.names().some(name => /(^|\/)level\.dat$/.test(name))) return addPacks([list[0].file]);
  }
  openFiles(list);
});

// Saving and sharing

$("world-picture").addEventListener("click", () => {
  cancelAnimationFrame(frame);
  frame = 0;
  draw(performance.now());
  const picture = document.createElement("canvas");
  const { width, height } = $("world-solid");
  Object.assign(picture, { width, height });
  picture.getContext("2d").drawImage($("world-solid"), 0, 0);
  picture.toBlob(blob => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${world.name.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "world"}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }, "image/png");
});

function viewLink() {
  const link = new URL(location.pathname, location.href);
  link.searchParams.set("at", [...view.eye.map(v => v.toFixed(1)), view.yaw.toFixed(2), view.pitch.toFixed(2), Math.round(state.far), view.time.toFixed(2), state.mode === "fly" ? 1 : 0].join(","));
  return link.href;
}

// Start with the preview world

async function openPreview(first) {
  showError("");
  const index = await (await fetch(`${PREVIEW.url}index.json?v=1`)).json();
  listWorlds([]);
  await openWorld({ preview: true, name: PREVIEW.name, about: PREVIEW.about, spots: [], palette: index.palette, biomes: index.biomes, dims: new Map([["overworld", { id: "overworld", regions: index.regions, extra: {} }]]) });
  const at = first && new URLSearchParams(location.search).get("at")?.split(",").map(Number);
  if (at?.length === 8 && at.every(Number.isFinite)) {
    setMode(at[7] ? "fly" : "orbit");
    setTime(clamp(at[6], 0, 1));
    flyTo({ eye: at.slice(0, 3), yaw: at[3], pitch: clamp(at[4], -1.5, 1.5), far: clamp(at[5], 3, 3200) }, true);
  } else {
    setMode("orbit");
    flyTo(places[0].pose, true);
  }
}
$("world-preview").addEventListener("click", () => openPreview());

view.onrestore = () => { run++; pending.clear(); blank.clear(); moved(); };
new ResizeObserver(redraw).observe(canvas);
document.fonts?.ready.then(redraw);
showDetail();
setTime(view.time);
if (!view.ready) {
  $("world-name").textContent = "This browser can't show 3D";
  $("world-about").textContent = "The world viewer needs WebGL 2. Use a current version of Chrome, Edge, Firefox, or Safari, and check that hardware acceleration is on.";
  for (const button of document.querySelectorAll("#open-folder, #open-zip, #add-packs, .world-top button, .world-board button, .world-board input")) button.disabled = true;
} else openPreview(true).catch(() => showError("The preview world didn't load. Check your connection, or open a world of your own."));
