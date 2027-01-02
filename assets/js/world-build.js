// Turns saved chunks into blocks to draw, for world-viewer.html. Runs in a few workers at once.
// In:  { id, job, ...options }. "world" opens a save, "tile" builds 64 by 64 blocks in full detail,
//      "relief" builds a whole region seen from far away, "pick" finds the block under a pointer, "find" searches.
// It asks the page for texture numbers and for models from mods: { ask, kind, list }.

importScripts("world-zip.js?v=1", "world-data.js?v=1", "world-old.js?v=1", "world-shapes.js?v=1", "world-read.js?v=1");

const EDGE = 64;
const PAD = 16;
const WIDE = EDGE + PAD * 2;

let regions = null;
let world = null;
const texts = ["air"];
const numbers = new Map([["air", 0], ["cave_air", 0], ["void_air", 0]]);
const infos = [{ hide: true, squares: [], names: [], filter: 0, ready: true }];

function stateNumber(text) {
  let number = numbers.get(text);
  if (number === undefined) {
    number = texts.length;
    if (number > 65000) return 0;
    texts.push(text);
    numbers.set(text, number);
  }
  return number;
}

// Questions for the page

let asked = 0;
const waiting = new Map();
function ask(kind, list) {
  const number = ++asked;
  postMessage({ ask: number, kind, list });
  return new Promise(resolve => waiting.set(number, resolve));
}

const layers = new Map(); // texture name to { layer, mean }

async function needLayers(names) {
  const missing = [...new Set(names)].filter(name => !layers.has(name));
  if (!missing.length) return;
  const got = await ask("textures", missing);
  missing.forEach((name, i) => layers.set(name, got[i]));
}

// What each state looks like, worked out once
async function prepare(list) {
  const fresh = list.filter(number => !infos[number]);
  if (fresh.length) {
    const made = fresh.map(number => builtIn(texts[number]));
    if (world.models) {
      const spaces = new Set(world.models);
      const from = fresh.map((number, i) => i).filter(i => { const { space, name } = parseState(texts[fresh[i]]); return spaces.has(space) && !/^(water|lava|air|cave_air|light|barrier|.*(chest|_bed|_sign|_banner|_head|_skull|shulker_box|decorated_pot|conduit|bell))$/.test(space === "minecraft" ? name : "x"); });
      const models = from.length ? await ask("models", from.map(i => parseState(texts[fresh[i]]))) : [];
      from.forEach((i, k) => { if (models[k]) made[i] = fromModel(models[k], made[i], texts[fresh[i]]); });
    }
    fresh.forEach((number, i) => finish(number, made[i]));
  }
  await needLayers(list.flatMap(number => infos[number].names));
  for (const number of list) {
    const info = infos[number];
    if (info.ready) continue;
    for (const square of info.squares) square.layer = layers.get(square.t).layer;
    const top = info.squares.find(square => square.way === 1 && square.side === 1) || info.squares.find(square => square.way === 1) || info.squares[0];
    info.mean = top ? layers.get(top.t).mean : [128, 128, 128];
    info.meanTint = top ? top.tint : 0;
    info.ready = true;
  }
}

function fromModel({ parts }, built, text) {
  const { name, space } = parseState(text);
  const squares = [];
  for (const { elements, x, y, lock } of parts) {
    for (const part of elements) for (const face of Object.values(part.faces)) {
      if (face.tinted) face.tint = /leaves|vine/.test(name) ? { birch_leaves: "#80a755", spruce_leaves: "#619961" }[name] || "foliage" : /water/.test(face.t) ? "water" : /redstone_wire/.test(name) ? "#c01000" : /stem$/.test(name) ? "#9ac23c" : /lily_pad/.test(name) ? "#208030" : "grass";
    }
    squares.push(...toSquares(elements, { x, y, lock }));
  }
  if (!squares.length) return built;
  const closed = [0, 1, 2, 3, 4, 5].every(way => squares.some(square => square.side === way && square.points.every(point => point.every(v => v < 0.01 || v > 15.99))));
  const see = !closed || built.see || /glass|leaves|ice$|grate|spawner/.test(name);
  // The grass edge is a second sheet on the same spot. Fold it into the first.
  if (name === "grass_block" && space === "minecraft" && !/snowy=true/.test(text)) return built;
  return { ...built, squares, see, leaf: built.leaf || /leaves/.test(name), same: built.same || closed && see && !/leaves/.test(name), block: !see ? false : built.block, hide: false, glow: built.glow };
}

function finish(number, info) {
  const { squares } = info;
  const cube = squares.length === 6 && squares.every(square => square.side === square.way && square.points.every(point => point.every(v => v === 0 || v === 16)));
  info.full = cube && !info.see;
  info.cube = cube;
  info.solid = info.full || Boolean(info.block);
  info.filter = info.solid ? 15 : info.filter || 0;
  info.fluid = info.water !== undefined ? 1 : info.lava !== undefined ? 2 : info.soaked ? 1 : 0;
  info.fall = info.water ?? info.lava ?? 0;
  info.glow ||= 0;
  info.names = [...new Set(squares.map(square => square.t)), ...(info.fluid === 1 ? ["water_still"] : info.fluid === 2 ? ["lava_still"] : [])];
  if (cube) {
    info.faces = [];
    for (const square of squares) {
      const corners = CORNERS[SIDES[square.way]]([0, 0, 0], [16, 16, 16]);
      square.spots = corners.map(corner => square.uv[square.points.findIndex(point => point.every((v, i) => v === corner[i]))]);
      info.faces[square.way] = square;
    }
  }
  infos[number] = info;
}

// Biome colors

const mixed = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hexed = text => [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16));
function climateColour(name, hot, dry, cold) {
  let known = CLIMATE[name];
  if (!known) {
    const like = [[/desert|dune|mesa|badland/, "desert"], [/snow|ice|frozen|arctic|tundra|glacier/, "snowy_plains"], [/jungle|rainforest|tropic/, "jungle"], [/swamp|marsh|bog|wetland/, "swamp"], [/savanna|outback|shrub|prairie/, "savanna"], [/taiga|boreal|spruce|pine|conifer/, "taiga"], [/forest|wood|grove/, "forest"]].find(([test]) => test.test(name));
    known = CLIMATE[like ? like[1] : "plains"];
  }
  const warm = Math.max(0, Math.min(1, known[0]));
  const wet = Math.max(0, Math.min(1, known[1])) * warm;
  return [0, 1, 2].map(i => cold[i] + (dry[i] - cold[i]) * warm + (hot[i] - dry[i]) * wet);
}
const biomeLooks = new Map();
function biomeLook(name = "plains") {
  name = String(name).replace("minecraft:", "");
  let look = biomeLooks.get(name);
  if (!look) {
    const short = name.replace(/^.*:/, "");
    const grass = { swamp: "#6a7039", mangrove_swamp: "#6a7039", badlands: "#90814d", eroded_badlands: "#90814d", wooded_badlands: "#90814d", cherry_grove: "#b6db61", pale_garden: "#778272" }[short];
    const leaf = { swamp: "#6a7039", mangrove_swamp: "#8db127", badlands: "#9e814d", eroded_badlands: "#9e814d", wooded_badlands: "#9e814d", cherry_grove: "#b6db61", pale_garden: "#878d76" }[short];
    const water = { swamp: "#617b64", mangrove_swamp: "#3a7a6a", cherry_grove: "#5db7ef", warm_ocean: "#43d5ee", lukewarm_ocean: "#45adf2", deep_lukewarm_ocean: "#45adf2", cold_ocean: "#3d57d6", deep_cold_ocean: "#3d57d6", snowy_taiga: "#3d57d6", snowy_beach: "#3d57d6", frozen_ocean: "#3938c9", deep_frozen_ocean: "#3938c9", frozen_river: "#3938c9", meadow: "#0e4ecf", pale_garden: "#76889d" }[short] || "#3f76e4";
    const g = grass ? hexed(grass) : climateColour(short, [71, 205, 51], [191, 183, 85], [128, 180, 151]);
    look = { grass: short === "dark_forest" ? mixed(g, [40, 52, 10], 0.5) : g, foliage: leaf ? hexed(leaf) : climateColour(short, [26, 191, 0], [174, 164, 42], [96, 161, 123]), water: hexed(water) };
    biomeLooks.set(name, look);
  }
  return look;
}

// The biome near the ground, for one 4 by 4 spot of a chunk
function biomeOf(chunk, i, j, y) {
  if (!chunk) return "plains";
  if (chunk.flat) {
    const { flat } = chunk;
    const id = flat.length === 256 ? flat[j * 4 * 16 + i * 4] : flat[Math.max(0, Math.min(63, y >> 2)) * 16 + j * 4 + i];
    return OLD_BIOMES[id & 255] || "plains";
  }
  for (let s = y >> 4; s > (y >> 4) - 4; s--) {
    const part = chunk.sections.get(s);
    if (part?.biomes) return part.biomeCells ? part.biomes[part.biomeCells[((y >> 2) & 3) * 16 + j * 4 + i]] : part.biomes[0];
  }
  for (const part of chunk.sections.values()) if (part.biomes) return part.biomes[0];
  return "plains";
}

// Corners: x, y, z, layer, u, v, color, side, sky, lamp, shade, flags. 20 bytes each.
class Squares {
  constructor(room) { this.count = 0; this.grow(room); }

  grow(room) {
    const buffer = new ArrayBuffer(room * 80);
    if (this.u8) new Uint8Array(buffer).set(this.u8);
    this.room = room;
    this.u8 = new Uint8Array(buffer);
    this.i16 = new Int16Array(buffer);
    this.u16 = new Uint16Array(buffer);
  }

  next() { if (this.count === this.room) this.grow(this.room * 2); return this.count++ * 80; }
  done() { return this.u8.slice(0, this.count * 80); }
}

function corner(mesh, at, x, y, z, layer, u, v, tint, side, sky, lamp, shade, flags) {
  const { i16, u16, u8 } = mesh;
  const h = at >> 1;
  i16[h] = x;
  i16[h + 1] = y;
  i16[h + 2] = z;
  u16[h + 3] = layer;
  i16[h + 4] = u;
  i16[h + 5] = v;
  u8[at + 12] = tint >> 16;
  u8[at + 13] = tint >> 8 & 255;
  u8[at + 14] = tint & 255;
  u8[at + 15] = side;
  u8[at + 16] = sky;
  u8[at + 17] = lamp;
  u8[at + 18] = shade;
  u8[at + 19] = flags;
}

const packed = ([r, g, b]) => Math.round(r) << 16 | Math.round(g) << 8 | Math.round(b);
const FLAG = { part: 1, glow: 2, water: 4, loose: 8, leaf: 16 };

// Large lists are kept between tiles
let cells = new Uint16Array(0);
let sky = new Uint8Array(0);
let lamp = new Uint8Array(0);
let open = new Uint8Array(0); // spaces someone could see into, even if they're dark
const NOTHING = 65535; // where no chunk was saved

async function tile({ x, z, cut = 9999 }) {
  const [cx0, cz0] = [(x - PAD) >> 4, (z - PAD) >> 4];
  const across = WIDE >> 4;
  const chunks = await Promise.all(Array.from({ length: across * across }, (_, i) => regions.chunk(cx0 + i % across, cz0 + Math.floor(i / across))));
  let [low, high] = [999, -999];
  const used = new Set();
  let inside = false;
  chunks.forEach((chunk, i) => {
    if (!chunk) return;
    const middle = i % across > 0 && i % across < across - 1 && i >= across && i < across * (across - 1);
    for (const [y, part] of chunk.sections) {
      if (y * 16 > cut || (part.palette.length === 1 && !part.palette[0])) continue;
      if (middle) inside = true;
      low = Math.min(low, y);
      high = Math.max(high, y);
      for (const number of part.palette) used.add(number);
    }
  });
  if (!inside) return null;
  await prepare([...used]);

  const base = low * 16;
  const tall = (high - low + 1) * 16 + 1;
  const layer = WIDE * WIDE;
  const size = layer * tall;
  if (cells.length < size) { cells = new Uint16Array(size); sky = new Uint8Array(size); lamp = new Uint8Array(size); open = new Uint8Array(size); }
  cells.fill(0, 0, size);
  sky.fill(0, 0, size);
  lamp.fill(0, 0, size);
  open.fill(0, 0, size);
  const lamps = [];
  let old = false;

  chunks.forEach((chunk, i) => {
    const [ox, oz] = [i % across * 16, Math.floor(i / across) * 16];
    if (!chunk) {
      for (let y = 0; y < tall; y++) for (let k = 0; k < 16; k++) cells.fill(NOTHING, (y * WIDE + oz + k) * WIDE + ox, (y * WIDE + oz + k) * WIDE + ox + 16);
      return;
    }
    old ||= chunk.old;
    for (const [sy, { palette, cells: own }] of chunk.sections) {
      if (sy * 16 > cut) continue;
      const y0 = (sy - low) * 16;
      if (!own) {
        if (!palette[0]) continue;
        for (let y = 0; y < 16; y++) for (let k = 0; k < 16; k++) { const at = ((y0 + y) * WIDE + oz + k) * WIDE + ox; cells.fill(palette[0], at, at + 16); }
        if (infos[palette[0]].glow) for (let k = 0; k < 4096; k++) lamps.push(((y0 + (k >> 8)) * WIDE + oz + (k >> 4 & 15)) * WIDE + ox + (k & 15));
        continue;
      }
      const bright = [...palette].map(number => infos[number].glow > 0);
      const any = bright.includes(true);
      for (let k = 0, y = 0; y < 16; y++) for (let j = 0; j < 16; j++) {
        const at = ((y0 + y) * WIDE + oz + j) * WIDE + ox;
        for (let n = 0; n < 16; n++, k++) { const v = own[k]; cells[at + n] = palette[v]; if (any && bright[v]) lamps.push(at + n); }
      }
    }
  });
  if (cut < 9999) { const from = Math.max(0, cut + 1 - base); if (from < tall) cells.fill(0, from * layer, size); }
  if (old) await joinOld(size, layer);

  // Quick lookups by state
  const many = texts.length;
  const filter = new Uint8Array(65536).fill(15);
  const full = new Uint8Array(65536);
  const fluid = new Uint8Array(65536);
  for (let i = 0; i < many; i++) { const info = infos[i]; if (!info) continue; filter[i] = info.filter + (info.fluid === 1 && info.filter < 15 ? 1 : 0); full[i] = info.full ? 1 : 0; fluid[i] = info.fluid; }
  full[NOTHING] = 1;

  // Daylight falls straight down, then spreads
  const ends = new Int32Array(layer); // lowest full daylight in each column
  const stops = new Int32Array(layer);
  for (let c = 0; c < layer; c++) {
    let light = 15;
    let y = tall - 1;
    let end = tall;
    for (; y >= 0; y--) {
      const at = y * layer + c;
      const f = filter[cells[at]];
      if (f) { light -= f; if (light <= 0) break; }
      if (light === 15) end = y;
      sky[at] = light;
    }
    ends[c] = end;
    stops[c] = y + 1;
  }
  const steps = [1, -1, WIDE, -WIDE, layer, -layer];
  const spread = (light, queue) => {
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head];
      const now = light[at];
      if (now < 2) continue;
      const cx = at % WIDE;
      const cz = Math.floor(at / WIDE) % WIDE;
      for (let d = 0; d < 6; d++) {
        if (d === 0 && cx === WIDE - 1 || d === 1 && cx === 0 || d === 2 && cz === WIDE - 1 || d === 3 && cz === 0) continue;
        const to = at + steps[d];
        if (to < 0 || to >= size) continue;
        const f = filter[cells[to]];
        if (f > 14) continue;
        const next = now - 1 - f;
        if (next > light[to]) { light[to] = next; queue.push(to); }
      }
    }
  };
  const queue = [];
  for (let j = 0; j < WIDE; j++) for (let i = 0; i < WIDE; i++) {
    const c = j * WIDE + i;
    const most = Math.max(i ? ends[c - 1] : 0, i < WIDE - 1 ? ends[c + 1] : 0, j ? ends[c - WIDE] : 0, j < WIDE - 1 ? ends[c + WIDE] : 0, stops[c] + 1);
    for (let y = stops[c]; y < Math.min(most, tall); y++) queue.push(y * layer + c);
  }
  spread(sky, queue);
  const glowing = [];
  for (const at of lamps) { const glow = infos[cells[at]]?.glow; if (glow) { lamp[at] = glow; glowing.push(at); } }
  spread(lamp, glowing);

  // Sealed caves are left out, but dark rooms are not. A dark space counts if it's above the
  // ground outside, or if a lit space leads into it.
  const levels = Int32Array.from(stops).sort();
  const outside = levels[Math.floor(layer * 0.1)];
  const DEEP = 40;
  const edge = [];
  for (let at = 0; at < size; at++) {
    if (filter[cells[at]] > 14) continue;
    if (sky[at] || lamp[at]) {
      open[at] = DEEP;
      if (sky[at] < 3 && lamp[at] < 3) edge.push(at);
    } else if (at >= outside * layer) open[at] = 1;
  }
  for (let head = 0; head < edge.length; head++) {
    const at = edge[head];
    const now = open[at];
    if (now < 2) continue;
    const cx = at % WIDE;
    const cz = Math.floor(at / WIDE) % WIDE;
    for (let d = 0; d < 6; d++) {
      if (d === 0 && cx === WIDE - 1 || d === 1 && cx === 0 || d === 2 && cz === WIDE - 1 || d === 3 && cz === 0) continue;
      const to = at + steps[d];
      if (to < 0 || to >= size || filter[cells[to]] > 14 || open[to] >= now - 1) continue;
      open[to] = now - 1;
      edge.push(to);
    }
  }

  // Ground colors, softened where biomes meet
  const spots = WIDE / 4;
  const looks = [];
  for (let j = 0; j < spots; j++) for (let i = 0; i < spots; i++) {
    const c = (j * 4 + 2) * WIDE + i * 4 + 2;
    looks.push(biomeLook(biomeOf(chunks[(j >> 2) * across + (i >> 2)], i & 3, j & 3, base + Math.max(0, stops[c]))));
  }
  const soft = {};
  for (const kind of ["grass", "foliage", "water"]) {
    soft[kind] = new Int32Array(spots * spots);
    for (let j = 0; j < spots; j++) for (let i = 0; i < spots; i++) {
      const own = looks[j * spots + i];
      let [r, g, b, n] = [0, 0, 0, 0];
      for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const [a, d] = [i + p, j + q]; if (a < 0 || d < 0 || a >= spots || d >= spots) continue; const look = looks[d * spots + a][kind]; r += look[0]; g += look[1]; b += look[2]; n++; }
      soft[kind][j * spots + i] = looks.every(look => look === own) ? packed(own[kind]) : packed([r / n, g / n, b / n]);
    }
  }
  const tintAt = (tint, i, j) => !tint ? 0xffffff : tint[0] === "#" ? parseInt(tint.slice(1), 16) : soft[tint][(j >> 2) * spots + (i >> 2)];

  const land = new Squares(6000);
  const clear = new Squares(1000);

  // Light and corner shade for the face of a block
  // side: the step to the cell in front, and the two directions along the face
  const WAYS = [[-layer, 1, WIDE], [layer, 1, WIDE], [-WIDE, 1, layer], [WIDE, 1, layer], [-1, WIDE, layer], [1, WIDE, layer]];
  // For each side, which way each corner points along those two directions
  const TURNS = [
    [[-1, 1], [-1, -1], [1, -1], [1, 1]], [[-1, -1], [-1, 1], [1, 1], [1, -1]], [[1, 1], [1, -1], [-1, -1], [-1, 1]],
    [[-1, 1], [-1, -1], [1, -1], [1, 1]], [[-1, 1], [-1, -1], [1, -1], [1, 1]], [[1, 1], [1, -1], [-1, -1], [-1, 1]]
  ];
  const got = new Uint8Array(12);
  const lightFace = (at, side) => {
    const [out, a, b] = WAYS[side];
    const front = at + out;
    const [s0, l0] = front >= 0 && front < size ? [sky[front], lamp[front]] : [15, 0];
    for (let k = 0; k < 4; k++) {
      const [p, q] = TURNS[side][k];
      const [c1, c2, c3] = [front + a * p, front + b * q, front + a * p + b * q];
      const in1 = c1 >= 0 && c1 < size; const in2 = c2 >= 0 && c2 < size; const in3 = c3 >= 0 && c3 < size;
      const f1 = in1 && filter[cells[c1]] > 14; const f2 = in2 && filter[cells[c2]] > 14;
      const f3 = f1 && f2 || in3 && filter[cells[c3]] > 14;
      let s = s0; let l = l0;
      s += f1 || !in1 ? s0 : sky[c1]; l += f1 || !in1 ? l0 : lamp[c1];
      s += f2 || !in2 ? s0 : sky[c2]; l += f2 || !in2 ? l0 : lamp[c2];
      s += f3 || !in3 ? s0 : sky[c3]; l += f3 || !in3 ? l0 : lamp[c3];
      got[k] = s * 4.25;
      got[k + 4] = l * 4.25;
      got[k + 8] = f1 && f2 ? 90 : 255 - ((f1 ? 1 : 0) + (f2 ? 1 : 0) + (f3 ? 1 : 0)) * 50;
    }
  };

  // First look: which faces show
  const shows = new Map(); // plane to a list of cells
  const odd = [];
  const planeFor = (side, at, cx, y, cz) => {
    const number = side * 4096 + (side < 2 ? y : side < 4 ? cz : cx);
    let list = shows.get(number);
    if (!list) shows.set(number, list = []);
    list.push(at);
  };
  for (let y = 0; y < tall; y++) for (let j = PAD; j < PAD + EDGE; j++) {
    let at = (y * WIDE + j) * WIDE + PAD;
    for (let i = PAD; i < PAD + EDGE; i++, at++) {
      const number = cells[at];
      if (!number || number === NOTHING) continue;
      const around = [at - layer, at + layer, at - WIDE, at + WIDE, at - 1, at + 1];
      if (full[number] && (y === 0 || full[cells[around[0]]]) && full[cells[around[1]]] && full[cells[around[2]]] && full[cells[around[3]]] && full[cells[around[4]]] && full[cells[around[5]]]) continue;
      const info = infos[number];
      if (!info.cube || info.fluid || info.clear && !info.cube) {
        if (info.squares.length || info.fluid) odd.push(at);
        if (!info.cube) continue;
      }
      for (let side = 0; side < 6; side++) {
        const to = around[side];
        if (to < 0) continue;
        const other = cells[to];
        if (full[other] || to < size && !open[to]) continue;
        if (!info.full && (info.same && other === number || info.leaf && infos[other].leaf)) continue;
        planeFor(side, at, i, y, j);
      }
    }
  }

  // Flat areas with even light become one large square
  const AXES2 = [[0, 2], [0, 2], [0, 1], [0, 1], [2, 1], [2, 1]]; // across, down the face: x 0, y 1, z 2
  const grid = new Map();
  for (const [number, list] of shows) {
    const side = Math.floor(number / 4096);
    const [across1, down] = AXES2[side];
    grid.clear();
    for (const at of list) {
      const spot = [at % WIDE, Math.floor(at / layer), Math.floor(at / WIDE) % WIDE];
      const info = infos[cells[at]];
      const face = info.faces[side];
      lightFace(at, side);
      const tint = tintAt(face.tint, spot[0], spot[2]);
      const flags = (face.part ? FLAG.part : 0) | (info.glow > 9 ? FLAG.glow : 0) | (info.leaf ? FLAG.leaf : 0);
      const even = got[0] === got[1] && got[1] === got[2] && got[2] === got[3] && got[4] === got[5] && got[5] === got[6] && got[6] === got[7] && got[8] === got[9] && got[9] === got[10] && got[10] === got[11];
      if (!even) { place(info.clear ? clear : land, side, spot, 1, 1, face, tint, flags, got); continue; }
      const key = `${face.layer}|${tint}|${got[0]}|${got[4]}|${got[8]}|${flags}|${info.clear ? 1 : 0}|${face.spots[0]}`;
      grid.set(spot[down] * 4096 + spot[across1], { key, spot, face, tint, flags, sky: got[0], lamp: got[4], shade: got[8], clear: info.clear });
    }
    for (const where of [...grid.keys()].sort((a, b) => a - b)) {
      const one = grid.get(where);
      if (!one) continue;
      let w = 1;
      while (grid.get(where + w)?.key === one.key) w++;
      let h = 1;
      grow: for (;; h++) for (let k = 0; k < w; k++) if (grid.get(where + h * 4096 + k)?.key !== one.key) break grow;
      for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) grid.delete(where + q * 4096 + p);
      got.fill(one.sky, 0, 4);
      got.fill(one.lamp, 4, 8);
      got.fill(one.shade, 8, 12);
      place(one.clear ? clear : land, side, one.spot, w, h, one.face, one.tint, one.flags, got);
    }
  }

  function place(mesh, side, [px, py, pz], w, h, face, tint, flags, light) {
    const from = [(px - PAD) * 16, (py + base) * 16, (pz - PAD) * 16];
    const to = [...from];
    const [a, d] = AXES2[side];
    for (let i = 0; i < 3; i++) to[i] += 16 * (i === a ? w : i === d ? h : 1);
    const corners = CORNERS[SIDES[side]](from, to);
    const level = face.spots[0][0] !== face.spots[3][0]; // does u run along the face, or down it
    const [su, sv] = level ? [w, h] : [h, w];
    const at = mesh.next();
    // Split along the brighter pair, so corner shade looks even
    const first = light[8] + light[10] + light[0] + light[2] < light[9] + light[11] + light[1] + light[3] ? 1 : 0;
    for (let k = 0; k < 4; k++) {
      const c = (k + first) & 3;
      corner(mesh, at + k * 20, corners[c][0], corners[c][1], corners[c][2], face.layer, face.spots[c][0] * su * 16, face.spots[c][1] * sv * 16, tint, side, light[c], light[c + 4], light[c + 8], flags);
    }
  }

  // Everything that isn't a plain cube
  for (const at of odd) {
    const number = cells[at];
    const info = infos[number];
    const spot = [at % WIDE, Math.floor(at / layer), Math.floor(at / WIDE) % WIDE];
    const around = [at - layer, at + layer, at - WIDE, at + WIDE, at - 1, at + 1];
    let [ownSky, ownLamp] = [sky[at], lamp[at]];
    if (!open[at] && !(info.filter > 14 && around.some(to => to >= size || to >= 0 && open[to]))) continue;
    if (info.filter > 14) for (const to of around) if (to >= 0) { if (to >= size) ownSky = 15; else { ownSky = Math.max(ownSky, sky[to]); ownLamp = Math.max(ownLamp, lamp[to]); } }
    if (info.fluid) pour(at, spot, info);
    if (info.cube) continue;
    const mesh = info.clear ? clear : land;
    const flags = (info.glow > 9 ? FLAG.glow : 0) | (info.loose ? FLAG.loose : 0);
    const [ox, oy, oz] = [(spot[0] - PAD) * 16, (spot[1] + base) * 16, (spot[2] - PAD) * 16];
    for (const square of info.squares) {
      let [s, l] = [ownSky, ownLamp];
      if (square.side >= 0) {
        const to = around[square.side];
        if (to < 0) continue;
        const other = cells[to];
        if (full[other]) continue;
        if (info.same && other === number) continue;
        if (info.filter > 14 && to < size) { s = sky[to]; l = lamp[to]; if (filter[other] > 14) { s = ownSky; l = ownLamp; } else if (!open[to]) continue; }
      } else if (info.filter > 14 && square.way < 6) {
        const to = around[square.way];
        if (to >= 0 && to < size && filter[cells[to]] < 15 && sky[to] + lamp[to] > 0) { s = sky[to]; l = lamp[to]; }
      }
      const tint = tintAt(square.tint, spot[0], spot[2]);
      const to = mesh.next();
      for (let k = 0; k < 4; k++) corner(mesh, to + k * 20, ox + square.points[k][0] * 1, oy + square.points[k][1], oz + square.points[k][2], square.layer, square.uv[k][0] * 16, square.uv[k][1] * 16, tint, square.way, s * 17, l * 17, square.way === 0 ? 215 : 255, flags | (square.part ? FLAG.part : 0));
    }
  }

  function pour(at, spot, info) {
    const kind = info.fluid;
    const above = at + layer;
    const same = to => to >= 0 && to < size && fluid[cells[to]] === kind;
    const levelOf = to => { const other = infos[cells[to]]; return other.soaked || other.fall >= 8 || !other.fall ? 8 : 8 - other.fall; };
    const covered = same(above);
    const highAt = (dx, dz) => {
      if (covered) return 16;
      let [sum, n] = [0, 0];
      for (const step of [0, dx, dz * WIDE, dx + dz * WIDE]) {
        const to = at + step;
        if (!same(to)) continue;
        if (same(to + layer)) return 16;
        const level = levelOf(to);
        if (level === 8) { sum += 14.2 * 10; n += 10; } else { sum += level * 14.2 / 8; n++; }
      }
      return n ? sum / n : 14.2;
    };
    const tops = [highAt(-1, -1), highAt(-1, 1), highAt(1, 1), highAt(1, -1)]; // nw, sw, se, ne
    const layerNumber = layers.get(kind === 1 ? "water_still" : "lava_still").layer;
    const tint = kind === 1 ? tintAt("water", spot[0], spot[2]) : 0xffffff;
    const mesh = kind === 1 ? clear : land;
    const flags = kind === 1 ? FLAG.water : FLAG.glow;
    const [ox, oy, oz] = [(spot[0] - PAD) * 16, (spot[1] + base) * 16, (spot[2] - PAD) * 16];
    const light = to => to >= size ? [15, 0] : [sky[to], lamp[to]];
    const quad = (side, points, [s, l]) => {
      const to = mesh.next();
      points.forEach(([px, py, pz], k) => corner(mesh, to + k * 20, ox + px, oy + Math.round(py * 1), oz + pz, layerNumber, (side < 2 || side > 1 && side < 4 ? px : pz) * 16, (side < 2 ? pz : 16 - py) * 16, tint, side, s * 17, l * 17, 255, flags));
    };
    if (!covered && !(above < size && full[cells[above]] && tops.every(top => top > 15.9))) {
      const lit = light(above);
      if (above < size && filter[cells[above]] > 14) { lit[0] = sky[at]; lit[1] = lamp[at]; }
      if (tops.every(top => top === tops[0])) flatTops.push([at, spot, kind, tint, lit, tops[0]]);
      else quad(1, [[0, tops[0], 0], [0, tops[1], 16], [16, tops[2], 16], [16, tops[3], 0]], lit);
    }
    const sides = [[2, at - WIDE, [[16, tops[3], 0], [16, 0, 0], [0, 0, 0], [0, tops[0], 0]]], [3, at + WIDE, [[0, tops[1], 16], [0, 0, 16], [16, 0, 16], [16, tops[2], 16]]], [4, at - 1, [[0, tops[0], 0], [0, 0, 0], [0, 0, 16], [0, tops[1], 16]]], [5, at + 1, [[16, tops[2], 16], [16, 0, 16], [16, 0, 0], [16, tops[3], 0]]]];
    for (const [side, to, points] of sides) {
      const other = cells[to];
      if (same(to) || full[other] || other === NOTHING || infos[other]?.same) continue;
      const lit = light(to);
      if (to >= size || open[to]) quad(side, points, lit);
    }
    const below = at - layer;
    if (below >= 0 && !same(below) && !full[cells[below]] && open[below]) quad(0, [[0, 0, 16], [0, 0, 0], [16, 0, 0], [16, 0, 16]], light(below));
  }

  // Calm water in large squares too
  {
    const tops = new Map();
    for (const one of flatTops) tops.set(one[1][1] * 65536 + one[1][2] * 256 + one[1][0], one);
    for (const where of [...tops.keys()].sort((a, b) => a - b)) {
      const one = tops.get(where);
      if (!one) continue;
      const alike = other => other && other[2] === one[2] && other[3] === one[3] && other[4][0] === one[4][0] && other[4][1] === one[4][1] && other[5] === one[5];
      let w = 1;
      while (alike(tops.get(where + w))) w++;
      let h = 1;
      grow: for (;; h++) for (let k = 0; k < w; k++) if (!alike(tops.get(where + h * 256 + k))) break grow;
      for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) tops.delete(where + q * 256 + p);
      const [, [px, py, pz], kind, tint, [s, l], top] = one;
      const mesh = kind === 1 ? clear : land;
      const to = mesh.next();
      const [ox, oy, oz] = [(px - PAD) * 16, (py + base) * 16 + Math.round(top), (pz - PAD) * 16];
      [[0, 0], [0, h], [w, h], [w, 0]].forEach(([a, b], k) => corner(mesh, to + k * 20, ox + a * 16, oy, oz + b * 16, layers.get(kind === 1 ? "water_still" : "lava_still").layer, a * 256, b * 256, tint, 1, s * 17, l * 17, 255, kind === 1 ? FLAG.water : FLAG.glow));
    }
    flatTops.length = 0;
  }

  let [floor, roof] = [9999, -9999];
  for (const mesh of [land, clear]) for (let i = 0; i < mesh.count * 4; i++) { const y = mesh.i16[i * 10 + 1]; if (y < floor) floor = y; if (y > roof) roof = y; }
  const ground = new Int16Array(EDGE * EDGE);
  for (let j = 0; j < EDGE; j++) for (let i = 0; i < EDGE; i++) ground[j * EDGE + i] = stops[(j + PAD) * WIDE + i + PAD] + base;
  return { land: land.done(), clear: clear.done(), low: floor / 16, high: roof / 16, ground };
}
const flatTops = [];

// Before 1.13, saves left out some details that depend on the blocks nearby
async function joinOld(size, layer) {
  const changes = [];
  const textAt = at => at >= 0 && at < size && cells[at] !== NOTHING ? texts[cells[at]] : "air";
  const swap = (text, key, value) => text.replace(new RegExp(`(\\[|,)${key}=[^,\\]]*`), `$1${key}=${value}`);
  for (let at = 0; at < size; at++) {
    const number = cells[at];
    if (!number || number === NOTHING) continue;
    const info = infos[number];
    const text = texts[number];
    if (info.joins) {
      const name = text.split("[")[0];
      const link = (to, side) => {
        const other = cells[to];
        if (to < 0 || to >= size || !other || other === NOTHING) return false;
        if (infos[other].full) return !/leaves|pumpkin|melon/.test(texts[other]);
        return infos[other].joins === info.joins && (info.joins !== "fence" || /nether/.test(name) === /nether/.test(texts[other])) || /fence_gate|_glass$|^glass$/.test(texts[other]) && info.joins !== "pane" || info.joins === "pane" && /glass/.test(texts[other]);
      };
      const sides = { north: link(at - WIDE), south: link(at + WIDE), west: link(at - 1), east: link(at + 1) };
      const value = on => info.joins === "wall" ? (on ? "low" : "none") : String(on);
      const straight = info.joins === "wall" && (sides.north && sides.south && !sides.east && !sides.west || sides.east && sides.west && !sides.north && !sides.south) && !cells[at + layer];
      changes.push([at, `${name}[${Object.entries(sides).map(([side, on]) => `${side}=${value(on)}`).sort().join(",")}${info.joins === "wall" ? `,up=${!straight}` : ""}]`]);
    } else if (/_door\[/.test(text)) {
      const upper = /half=upper/.test(text);
      const pair = textAt(upper ? at - layer : at + layer);
      if (!/_door\[/.test(pair)) continue;
      const from = upper ? pair : text;
      const top = upper ? text : pair;
      let made = from;
      made = swap(made, "hinge", (top.match(/hinge=(\w+)/) || [, "left"])[1]);
      changes.push([at, swap(made, "half", upper ? "upper" : "lower")]);
    } else if (/^(sunflower|lilac|tall_grass|large_fern|rose_bush|peony)\[half=upper/.test(text)) {
      const below = textAt(at - layer);
      if (/half=lower/.test(below)) changes.push([at, below.replace("half=lower", "half=upper")]);
    } else if (/^(grass_block|mycelium|podzol)\b/.test(text) && /^snow\b/.test(textAt(at + layer))) changes.push([at, `${text.split("[")[0]}[snowy=true]`]);
  }
  const fresh = changes.map(([at, text]) => [at, stateNumber(text)]);
  await prepare([...new Set(fresh.map(([, number]) => number))]);
  for (const [at, number] of fresh) cells[at] = number;
}

// Far land: one height and one color for each column of a region

const surveys = new Map();

function survey(rx, rz) {
  const key = `${rx},${rz}`;
  let made = surveys.get(key);
  if (!made) {
    made = surveyRegion(rx, rz);
    surveys.set(key, made);
    if (surveys.size > 14) surveys.delete(surveys.keys().next().value);
  }
  return made;
}

async function surveyRegion(rx, rz) {
  const heights = new Int16Array(512 * 512).fill(-9999);
  const colours = new Uint8Array(512 * 512 * 3);
  const wet = new Uint8Array(512 * 512);
  // A few chunks at a time keeps memory even
  for (let row = 0; row < 32; row += 2) {
    const list = await Promise.all(Array.from({ length: 64 }, (_, i) => {
      const [cx, cz] = [rx * 32 + i % 32, rz * 32 + row + (i >> 5)];
      return regions.readChunk(cx, cz).catch(() => null);
    }));
    const used = new Set();
    for (const chunk of list) if (chunk) for (const part of chunk.sections.values()) for (const number of part.palette) used.add(number);
    await prepare([...used]);
    list.forEach((chunk, i) => {
      if (!chunk) return;
      const order = [...chunk.sections.keys()].sort((a, b) => b - a);
      const [ox, oz] = [i % 32 * 16, (row + (i >> 5)) * 16];
      for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
        const to = (oz + z) * 512 + ox + x;
        let sea = -9999;
        search: for (const sy of order) {
          const { palette, cells: own } = chunk.sections.get(sy);
          if (!own && infos[palette[0]].hide && !infos[palette[0]].fluid) continue;
          for (let y = 15; y >= 0; y--) {
            const info = infos[own ? palette[own[y << 8 | z << 4 | x]] : palette[0]];
            if (info.fluid === 1 && sea === -9999) sea = sy * 16 + y;
            if (info.hide && info.fluid !== 2 || info.loose || info.fluid === 1 && !info.cube) continue;
            const top = sy * 16 + y;
            const tint = info.fluid === 2 ? 0 : info.meanTint;
            let colour = info.fluid === 2 ? [230, 110, 30] : info.mean;
            if (tint) { const look = tint[0] === "#" ? hexed(tint) : biomeLook(biomeOf(chunk, x >> 2, z >> 2, top))[tint]; colour = colour.map((v, k) => v * look[k] / 255); }
            if (info.leaf) colour = colour.map(v => v * 0.86);
            if (sea > -9999) {
              const water = biomeLook(biomeOf(chunk, x >> 2, z >> 2, sea)).water;
              const mix = Math.min(0.95, 0.55 + (sea - top) * 0.035);
              colour = colour.map((v, k) => v + (water[k] * 0.72 - v) * mix);
              wet[to] = 1;
            }
            heights[to] = sea > -9999 ? sea : top;
            colours.set(colour, to * 3);
            break search;
          }
        }
        if (heights[to] === -9999 && sea > -9999) { heights[to] = sea; wet[to] = 1; colours.set(biomeLook(biomeOf(chunk, x >> 2, z >> 2, sea)).water, to * 3); }
      }
    });
  }
  return { heights, colours, wet };
}

async function relief({ x, z, step }) {
  const { heights, colours, wet } = await survey(x, z);
  await needLayers(["gx_plain"]);
  const plain = layers.get("gx_plain").layer;
  const mesh = new Squares(20000);
  const n = 512 / step;
  const half = step >> 1;
  const spot = (i, j) => Math.min(511, j * step + half) * 512 + Math.min(511, i * step + half);
  const at = (i, j) => i < 0 || j < 0 || i >= n || j >= n ? null : heights[spot(i, j)];
  const starts = [];
  const per = 64 / step;
  let [low, high] = [9999, -9999];
  for (let cell = 0; cell < 64; cell++) {
    starts.push(mesh.count);
    const [ci, cj] = [(cell & 7) * per, (cell >> 3) * per];
    for (let j = cj; j < cj + per; j++) for (let i = ci, run = null; i < ci + per; i++) {
      const here = spot(i, j);
      const height = heights[here];
      if (height === -9999) { run = null; continue; }
      low = Math.min(low, height);
      high = Math.max(high, height);
      const tint = colours[here * 3] << 16 | colours[here * 3 + 1] << 8 | colours[here * 3 + 2];
      const flags = wet[here] ? FLAG.water : 0;
      const y = (height + (wet[here] ? 0.88 : 1)) * 16;
      const near = [at(i, j - 1), at(i, j + 1), at(i - 1, j), at(i + 1, j)];
      // Ground under taller neighbors gets a little shade
      let over = 0;
      for (const other of near) if (other !== null && other > height) over += Math.min(3, other - height);
      const shade = 255 - Math.min(80, over * 9);
      const [x0, z0, x1, z1] = [i * step * 16, j * step * 16, (i + 1) * step * 16, (j + 1) * step * 16];
      // Level land of one color becomes one long piece
      const key = `${y}|${tint}|${shade}|${flags}`;
      if (run && run.key === key) for (const k of [2, 3]) { mesh.i16[(run.at + k * 20) / 2] = x1; mesh.i16[(run.at + k * 20) / 2 + 4] = x1; }
      else {
        const to = mesh.next();
        [[x0, z0], [x0, z1], [x1, z1], [x1, z0]].forEach(([px, pz], k) => corner(mesh, to + k * 20, px, y, pz, plain, px, pz, tint, 1, 255, 0, shade, flags));
        run = { key, at: to };
      }
      const edges = [j === cj, j === cj + per - 1, i === ci, i === ci + per - 1];
      for (let d = 0; d < 4; d++) {
        let bottom = near[d] === null ? height - step * 2 : near[d] === -9999 ? height : near[d];
        if (edges[d] && near[d] !== -9999) bottom = Math.min(bottom, height - Math.max(2, step)); // covers the seam to sharper land
        if (bottom >= height) continue;
        const b = Math.max(bottom, height - 90) * 16 + 16;
        const points = [[[x1, y, z0], [x1, b, z0], [x0, b, z0], [x0, y, z0]], [[x0, y, z1], [x0, b, z1], [x1, b, z1], [x1, y, z1]], [[x0, y, z0], [x0, b, z0], [x0, b, z1], [x0, y, z1]], [[x1, y, z1], [x1, b, z1], [x1, b, z0], [x1, y, z0]]][d];
        const side = mesh.next();
        points.forEach(([px, py, pz], k) => corner(mesh, side + k * 20, px, py, pz, plain, (d < 2 ? px : pz), py, tint, d + 2, 235, 0, k === 1 || k === 2 ? 190 : 235, 0));
      }
    }
  }
  starts.push(mesh.count);
  return { land: mesh.done(), starts, low: low === 9999 ? 0 : low - 90, high: high + 1, empty: !mesh.count };
}

// Questions about single blocks

async function blockAt(x, y, z) {
  const chunk = await regions.chunk(x >> 4, z >> 4);
  const part = chunk?.sections.get(y >> 4);
  if (!part) return 0;
  return part.cells ? part.palette[part.cells[(y & 15) << 8 | (z & 15) << 4 | (x & 15)]] : part.palette[0];
}

async function pick({ from, ray, far, cut = 9999 }) {
  let [x, y, z] = from.map(Math.floor);
  const step = ray.map(Math.sign);
  const delta = ray.map(v => v ? Math.abs(1 / v) : Infinity);
  const next = from.map((v, i) => ray[i] > 0 ? (Math.floor(v) + 1 - v) * delta[i] : ray[i] < 0 ? (v - Math.floor(v)) * delta[i] : Infinity);
  let gone = 0;
  for (let i = 0; i < 4000 && gone < far; i++) {
    if (y <= cut) {
      const number = await blockAt(x, y, z);
      if (number) {
        await prepare([number]);
        const info = infos[number];
        if (!info.hide || info.fluid) return describe(x, y, z, number);
      }
    }
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    gone = next[axis];
    next[axis] += delta[axis];
    if (axis === 0) x += step[0]; else if (axis === 1) y += step[1]; else z += step[2];
    if (y < -2040 && step[1] < 0 || y > 2040 && step[1] > 0) break;
  }
  return null;
}

async function describe(x, y, z, number) {
  const chunk = await regions.chunk(x >> 4, z >> 4);
  return { x, y, z, state: texts[number], biome: String(biomeOf(chunk, (x & 15) >> 2, (z & 15) >> 2, y)).replace("minecraft:", "") };
}

async function find({ x, z, words, limit = 400 }) {
  const found = [];
  let total = 0;
  const test = new RegExp(words);
  for (let row = 0; row < 32; row += 2) {
    const list = await Promise.all(Array.from({ length: 64 }, (_, i) => regions.readChunk(x * 32 + i % 32, z * 32 + row + (i >> 5)).catch(() => null)));
    list.forEach((chunk, i) => {
      if (!chunk) return;
      for (const [sy, { palette, cells: own }] of chunk.sections) {
        const match = [...palette].map(number => test.test(texts[number].split("[")[0].replace(/^.*:/, "")));
        if (!match.includes(true)) continue;
        for (let k = 0; k < 4096; k++) {
          const v = own ? own[k] : 0;
          if (!match[v]) continue;
          total++;
          if (found.length < limit) found.push([(x * 32 + i % 32) * 16 + (k & 15), sy * 16 + (k >> 8), (z * 32 + row + (i >> 5)) * 16 + (k >> 4 & 15), texts[palette[v]].split("[")[0]]);
        }
      }
    });
  }
  return { found, total };
}

const jobs = {
  world(options) {
    world = options.world;
    regions = new Regions(world, stateNumber);
    surveys.clear();
    if (options.fresh) { layers.clear(); infos.length = 1; }
    return true;
  },
  tile, relief, pick, find,
  // Is there anything solid above this block
  async covered({ x, y, z }) {
    for (let up = y + 1; up < y + 300; up++) {
      const number = await blockAt(x, up, z);
      if (!number) continue;
      await prepare([number]);
      if (infos[number].solid) return true;
    }
    return false;
  }
};

// Tiles share their lists, so they take turns
let turn = Promise.resolve();

onmessage = ({ data }) => {
  if (data.answer) { waiting.get(data.answer)(data.result); waiting.delete(data.answer); return; }
  const run = async () => {
    try {
      const result = await jobs[data.job](data);
      postMessage({ id: data.id, result }, result?.land ? [result.land.buffer, ...(result.clear ? [result.clear.buffer] : []), ...(result.ground ? [result.ground.buffer] : [])] : []);
    } catch (error) {
      postMessage({ id: data.id, error: String(error?.stack || error) });
    }
  };
  if (data.job === "pick" || data.job === "covered") run();
  else turn = turn.then(run);
};
