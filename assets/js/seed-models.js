// Block models of structures for the 3D seed map. seed-map.js asks for one at a place,
// and seed-solid.js draws it. Layouts are stand-ins: the game picks its own pieces.

const shadeOf = text => [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16));
const PAINTS = {};
const MODEL_LIGHT = [0.94, 0.64, 0.8, 0.72]; // west, east, north, south, like the land

// The same number for the same place every time
function modelChance(x, z, salt) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class Model {
  constructor() {
    this.faces = [];
    this.at(0, 0, 0, 0);
    this.top = -999;
  }

  // Where the next boxes go: an origin, and quarter turns around it
  at(x, y, z, turn = 0) {
    Object.assign(this, { ox: x, oy: y, oz: z, turn: turn & 3 });
    return this;
  }

  // A box from its lowest corner. Colours are hex text.
  box(x, y, z, wide, tall, deep, colour, light = 1) {
    let [x0, z0, x1, z1] = [x, z, x + wide, z + deep];
    for (let i = 0; i < this.turn; i++) [x0, z0, x1, z1] = [-z1, x0, -z0, x1];
    x0 += this.ox;
    x1 += this.ox;
    z0 += this.oz;
    z1 += this.oz;
    const [low, high] = [y + this.oy, y + tall + this.oy];
    const own = PAINTS[colour] ||= shadeOf(colour);
    const face = (shade, ...corners) => this.faces.push([own, light * shade, corners]);
    face(1.06, x0, high, z0, x0, high, z1, x1, high, z1, x1, high, z0);
    face(MODEL_LIGHT[0], x0, high, z0, x0, low, z0, x0, low, z1, x0, high, z1);
    face(MODEL_LIGHT[1], x1, high, z1, x1, low, z1, x1, low, z0, x1, high, z0);
    face(MODEL_LIGHT[2], x1, high, z0, x1, low, z0, x0, low, z0, x0, high, z0);
    face(MODEL_LIGHT[3], x0, high, z1, x0, low, z1, x1, low, z1, x1, high, z1);
    face(0.5, x0, low, z1, x0, low, z0, x1, low, z0, x1, low, z1);
    this.top = Math.max(this.top, high);
    return this;
  }

  // A pitched roof in one-block steps, with the ridge running along z
  roof(x, y, z, wide, deep, colour) {
    for (let i = 0; i * 2 < wide; i++) this.box(x + i, y + i, z, wide - i * 2, 1, deep, colour, 1 - (i % 2) * 0.05);
    return this;
  }

  // Posts on the corners of a square
  posts(x, y, z, wide, tall, deep, colour, thick = 1) {
    for (const px of [x, x + wide - thick]) for (const pz of [z, z + deep - thick]) this.box(px, y, pz, thick, tall, thick, colour);
    return this;
  }

  done() {
    const bytes = new Uint8Array(this.faces.length * 48);
    const numbers = new Int16Array(bytes.buffer);
    this.faces.forEach(([colour, light, corners], n) => {
      for (let i = 0; i < 4; i++) {
        const at = (n * 4 + i) * 12;
        for (let k = 0; k < 3; k++) {
          numbers[at / 2 + k] = Math.round(corners[i * 3 + k] * 16);
          bytes[at + 8 + k] = Math.min(255, colour[k] * light);
        }
        numbers[at / 2 + 3] = 1;
        bytes[at + 11] = 255;
      }
    });
    return bytes;
  }
}

const VILLAGE_LOOKS = {
  plains: { wall: "#b8945c", post: "#6b5030", base: "#82827f", roof: "#86623a", path: "#a58c56" },
  desert: { wall: "#dccc98", post: "#c9b67c", base: "#d2c08a", roof: "#e3d6a6", path: "#cdb986", flat: true },
  savanna: { wall: "#b9633a", post: "#6a6459", base: "#a8613d", roof: "#9a4a28", path: "#a58c56" },
  taiga: { wall: "#80603c", post: "#3d2b1a", base: "#767a75", roof: "#553b22", path: "#8f7a4c" },
  snowy: { wall: "#8c6c48", post: "#d8e4ea", base: "#9fb4c4", roof: "#eef4f8", path: "#b9ad8c" }
};
const LIT = "#ffd98a";
const DARK = "#2b2620";

// Ground under a footprint around a spot. Null over empty space.
function footing(ground, x, z, half) {
  const all = [[0, 0], [-half, -half], [half, -half], [-half, half], [half, half]].map(([i, j]) => ground(x + i, z + j));
  if (all.some(value => value === null || value === undefined)) return null;
  const middle = [...all].sort((a, b) => a - b)[2];
  const low = Math.min(...all);
  const high = Math.max(...all);
  return { y: Math.min(high, middle + 2), low, rough: high - low };
}

function house(m, look, spot, x, z, turn, large, old) {
  const [wide, deep, tall] = large ? [9, 11, 5] : [7, 7, 4];
  const [hx, hz] = [-wide / 2, -deep / 2];
  const sink = spot.y - spot.low + 1;
  const pane = old ? DARK : LIT;
  m.at(x, spot.y, z, turn);
  m.box(hx, -sink, hz, wide, sink + 1, deep, look.base);
  m.box(hx, 1, hz, wide, tall, deep, look.wall);
  m.posts(hx - 0.1, 0, hz - 0.1, wide + 0.2, tall + 1, deep + 0.2, look.post);
  m.box(-0.5, 1, hz + deep, 1, 2, 0.12, DARK);
  for (const wall of [hx - 0.1, hx + wide - 0.1]) {
    for (let k = 2; k < deep - 2; k += 3) m.box(wall, 2.5, hz + k, 0.2, 1.3, 1, pane);
  }
  for (const k of [-2.5, 1.5]) m.box(k, 2.5, hz + deep, 1, 1.3, 0.12, pane);
  if (look.flat) {
    m.box(hx - 0.2, tall + 1, hz - 0.2, wide + 0.4, 0.8, deep + 0.4, look.roof);
    m.box(hx + 1, tall + 1.8, hz + 1, wide - 2, 0.1, deep - 2, look.base, 0.85);
    return;
  }
  m.roof(hx - 1, tall + 1, hz - 1, wide + 2, deep + 2, look.roof);
  if (large && !old) m.box(hx + 1, tall, hz + 2, 1.6, 6, 1.6, look.base);
}

function farm(m, look, spot, x, z, turn, old) {
  m.at(x, spot.y, z, turn);
  m.box(-4.5, -2, -4.5, 9, 2.6, 9, look.flat ? look.base : look.post);
  m.box(-3.5, 0, -3.5, 7, 0.7, 7, "#5d4128");
  m.box(-0.5, 0, -3.5, 1, 0.75, 7, "#3f76c4");
  if (!old) for (const row of [-3.2, -1.9, 0.9, 2.2]) m.box(row, 0.7, -3.5, 0.9, 0.7, 7, row < 0 ? "#c9ae45" : "#6fa03a");
}

const MODELS = {
  village(m, ground, pick, { style, old }) {
    const look = VILLAGE_LOOKS[style] || VILLAGE_LOOKS.plains;
    const taken = new Set();
    const cell = (x, z) => `${Math.round(x / 4)},${Math.round(z / 4)}`;
    // Streets sit on the same 4-block squares as the land
    const street = (x, z) => {
      const [gx, gz] = [Math.round(x / 4) * 4, Math.round(z / 4) * 4];
      if (taken.has(cell(gx, gz))) return;
      const y = ground(gx + 2, gz + 2);
      if (y === null || y === undefined || y <= 63) return;
      taken.add(cell(gx, gz));
      m.at(0, y, 0).box(gx, -0.5, gz, 4, 0.65, 4, look.path, 0.97 + pick(gx * 7 + gz) * 0.06);
    };
    const middle = footing(ground, 2, 2, 5);
    if (!middle) return;
    for (const x of [-4, 0, 4]) for (const z of [-4, 0, 4]) street(x, z);
    m.at(2, middle.y, 2);
    m.box(-3, -3, -3, 6, 4, 6, look.base).box(-2, 0.9, -2, 4, 0.2, 4, "#3f76c4");
    m.posts(-3, 1, -3, 6, 3, 6, look.post).box(-3.5, 4, -3.5, 7, 1, 7, look.roof);
    const built = [[2, 2, 7]];
    let farms = 0;
    for (let arm = 0; arm < 4; arm++) {
      const long = 28 + Math.floor(pick(arm + 10) * 30);
      let drift = 0;
      const [dx, dz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][arm];
      for (let out = 8; out < long; out += 4) {
        if (pick(arm * 40 + out) < 0.18) drift += pick(arm * 41 + out) < 0.5 ? -4 : 4;
        const [x, z] = [dx * out - dz * drift, dz * out + dx * drift];
        street(x, z);
        if (pick(arm * 40 + out) < 0.18) street(x - dz * 4, z + dx * 4);
        for (const side of [-1, 1]) {
          const luck = pick(arm * 97 + out * 3 + side);
          if (luck > 0.6) continue;
          const plot = luck < 0.13 && farms < 4;
          const large = !plot && luck < 0.27;
          const gap = (large ? 11 : 9) * side;
          const [px, pz] = [x + 2 - dz * gap, z + 2 + dx * gap];
          const need = large ? 7 : 6;
          if (built.some(([bx, bz, size]) => Math.max(Math.abs(bx - px), Math.abs(bz - pz)) < size + need)) continue;
          const spot = footing(ground, px, pz, 4);
          if (!spot || spot.y <= 63 || spot.rough > (plot ? 2 : 7)) continue;
          // Doors face the street
          const turn = [[1, 3], [2, 0], [3, 1], [0, 2]][arm][side === 1 ? 1 : 0];
          if (plot) {
            farm(m, look, spot, px, pz, turn, old);
            farms++;
          } else house(m, look, spot, px, pz, turn, large, old);
          built.push([px, pz, need]);
        }
      }
    }
  },

  outpost(m, ground) {
    const spot = footing(ground, 8, 8, 7);
    if (!spot) return;
    const [log, plank, stone] = ["#45301b", "#5b4128", "#7f807c"];
    m.at(8, spot.y, 8).box(-7, spot.low - spot.y - 2, -7, 14, spot.y - spot.low + 3, 14, stone);
    m.box(-5, 1, -5, 10, 5, 10, stone).posts(-6, 1, -6, 12, 19, 12, log);
    m.box(-4.5, 6, -4.5, 9, 7, 9, plank).box(-6, 6, -6, 12, 0.8, 12, log).box(-6, 13, -6, 12, 0.8, 12, log);
    m.posts(-4, 13, -4, 8, 7, 8, log).box(-7, 19, -7, 14, 1, 14, plank);
    for (const z of [-7, 6.3]) m.box(-7, 20, z, 14, 1.2, 0.7, log);
    for (const x of [-7, 6.3]) m.box(x, 20, -7, 0.7, 1.2, 14, log);
    m.roof(-6, 23, -7, 12, 14, "#3c2816").posts(-6, 20, -6, 12, 3, 12, log);
    for (let turn = 0; turn < 4; turn++) m.at(8, spot.y, 8, turn).box(-1, 8, 4.5, 2, 3, 0.2, DARK).box(-0.9, 14, 6.1, 1.8, 3.6, 0.25, "#d9dbd8").box(-0.5, 15.2, 6.35, 1, 1.4, 0.05, "#4d5350");
    for (const [x, z] of [[24, 4], [-10, 20]]) {
      const low = ground(x, z);
      if (low === null || low === undefined || low <= 63) continue;
      m.at(x, low, z).box(-2.5, -1, -2.5, 5, 1.3, 5, log).posts(-2.5, 0, -2.5, 5, 4, 5, log, 0.6).box(-2.5, 4, -2.5, 5, 0.6, 5, log);
    }
  },

  mansion(m, ground) {
    const spot = footing(ground, 8, 8, 18);
    if (!spot) return;
    const [log, plank, stone, roof] = ["#35240f", "#5a3d20", "#7c7d7a", "#4a3a2b"];
    m.at(8, Math.max(64, spot.y), 8);
    const sink = Math.max(64, spot.y) - spot.low + 2;
    const wing = (x, z, wide, deep, floors) => {
      m.box(x, -sink, z, wide, sink + 1, deep, stone).box(x, 1, z, wide, floors * 7, deep, plank);
      for (let floor = 1; floor <= floors; floor++) m.box(x - 0.3, floor * 7 + 0.2, z - 0.3, wide + 0.6, 0.9, deep + 0.6, log);
      for (let px = 0; px <= wide - 1; px += 7) for (const pz of [z - 0.4, z + deep - 0.6]) m.box(x + px, 0, pz, 1, floors * 7 + 1, 1, log);
      for (let pz = 0; pz <= deep - 1; pz += 7) for (const px of [x - 0.4, x + wide - 0.6]) m.box(px, 0, z + pz, 1, floors * 7 + 1, 1, log);
      for (let floor = 0; floor < floors; floor++) {
        for (let px = 3; px < wide - 2; px += 7) for (const pz of [z - 0.15, z + deep - 0.05]) m.box(x + px, floor * 7 + 3, pz, 2.5, 3, 0.2, "#cfe0e6");
        for (let pz = 3; pz < deep - 2; pz += 7) for (const px of [x - 0.15, x + wide - 0.05]) m.box(px, floor * 7 + 3, z + pz, 0.2, 3, 2.5, "#cfe0e6");
      }
      const high = floors * 7 + 1;
      for (let i = 0; i < 6 && i * 4 < Math.min(wide, deep); i++) m.box(x - 1 + i * 2, high + i, z - 1 + i * 2, wide + 2 - i * 4, 1, deep + 2 - i * 4, roof, 1 - (i % 2) * 0.06);
    };
    wing(-22, -15, 43, 29, 3);
    wing(-15, 10, 29, 15, 2);
    wing(-29, -8, 15, 22, 2);
    m.box(-3, 1, 25, 6, 5, 2.5, stone).box(-1.5, 1, 27.5, 3, 4, 0.15, DARK);
  },

  monument(m) {
    const [dark, pale, mid, lamp] = ["#3a6a5b", "#7cc0ae", "#5f9f90", "#e4f4ec"];
    m.at(0, 39, 0).box(-29, 0, -29, 58, 2, 58, mid);
    m.posts(-29, -6, -29, 58, 8, 58, dark, 5);
    for (const x of [-29, 13]) m.box(x, 2, 2, 16, 7, 25, pale).box(x + 2, 9, 4, 12, 3, 21, mid).box(x + 5, 12, 8, 6, 2, 13, dark);
    m.box(-22, 2, -24, 44, 6, 30, pale).box(-17, 8, -22, 34, 5, 26, mid).box(-11, 13, -19, 22, 5, 20, pale);
    m.box(-6, 18, -14, 12, 3, 11, mid).posts(-7, 18, -15, 14, 5, 13, dark, 2).box(-4, 21, -12, 8, 1, 7, lamp);
    for (const x of [-9, -3, 3, 9]) m.box(x - 1, 2, 5, 2, 11, 2, dark).box(x - 0.6, 7, 7, 1.2, 1.2, 0.2, lamp);
  },

  desert(m, ground) {
    const spot = footing(ground, 10, 10, 9);
    if (!spot) return;
    const [sand, pale, clay, blue] = ["#dcc98f", "#e8dcaf", "#c4672e", "#3a5ab0"];
    m.at(10.5, spot.y, 10.5).box(-10.5, spot.low - spot.y - 2, -10.5, 21, spot.y - spot.low + 3, 21, sand);
    for (let i = 0; i < 9; i++) m.box(-9.5 + i, 1 + i, -9.5 + i, 19 - i * 2, 1, 19 - i * 2, i % 2 ? sand : pale);
    for (const x of [-10.5, 5.5]) {
      m.box(x, 1, 5.5, 5, 9, 5, pale).box(x - 0.3, 9.6, 5.2, 5.6, 1, 5.6, sand);
      m.box(x + 1, 4, 10.5, 3, 3, 0.12, clay).box(x + 2, 5, 10.62, 1, 1, 0.1, blue).box(x + 2, 1.2, 10.5, 1, 2, 0.12, clay);
    }
    m.box(-3, 1, 7.5, 6, 5, 3, sand).box(-1, 1, 10.5, 2, 3, 0.12, DARK).box(-0.5, 4.6, 10.5, 1, 1, 0.12, clay);
  },

  jungle(m, ground) {
    const spot = footing(ground, 6, 7, 6);
    if (!spot) return;
    const [stone, moss] = ["#7d807a", "#62794f"];
    m.at(6, spot.y, 7.5).box(-6, spot.low - spot.y - 2, -7.5, 12, spot.y - spot.low + 6, 15, moss);
    m.box(-5, 4, -6.5, 10, 4, 13, stone).box(-4, 8, -5, 8, 3, 10, moss).box(-3, 11, -4, 6, 1, 8, stone);
    m.box(-1.5, 1, 7.5, 3, 3, 0.12, DARK).posts(-5, 8, -6.5, 10, 1, 13, moss);
    for (let i = 0; i < 4; i++) m.box(-2, 4 - i - 1, 7.5 + i, 4, 1, 1, stone);
  },

  hut(m, ground) {
    const spot = footing(ground, 3, 4, 3);
    if (!spot) return;
    const y = Math.max(63, spot.y);
    m.at(3.5, y, 4.5).posts(-3, spot.low - y - 3, -3.5, 6, y - spot.low + 7, 7, "#5a4427", 0.9);
    m.box(-3.5, 1.5, -4.5, 7, 0.8, 9, "#6f5634").box(-2.5, 2.3, -3, 5, 3, 5.5, "#80633d");
    m.box(-3.5, 5.3, -4, 7, 0.9, 8, "#4e3a22").box(-2.5, 6.2, -3, 5, 0.6, 6, "#4e3a22");
    m.box(-0.5, 2.3, 2.5, 1, 2, 0.12, DARK).box(-2.6, 3.4, -1, 0.15, 1, 1.2, DARK);
  },

  igloo(m, ground) {
    const spot = footing(ground, 3, 3, 3);
    if (!spot) return;
    const [snow, ice] = ["#f4f9fc", "#b7d3ee"];
    m.at(3.5, spot.y, 3.5).box(-3.5, spot.low - spot.y - 1, -3.5, 7, spot.y - spot.low + 3, 7, snow);
    m.box(-3, 2, -3, 6, 1, 6, snow, 0.97).box(-2, 3, -2, 4, 0.9, 4, snow).box(-1.5, -1, 3.5, 3, 3.4, 2, snow);
    m.box(-0.5, 0, 5.5, 1, 1.8, 0.1, DARK).box(3.5, 0.9, -0.6, 0.1, 1, 1.2, ice).box(-3.6, 0.9, -0.6, 0.1, 1, 1.2, ice);
  },

  portal(m, ground, pick, { giant }) {
    const spot = footing((i, j) => ground(i, j, true), 5, 5, giant ? 6 : 3);
    if (!spot) return;
    const [black, rack, stone, gold, magma] = ["#2a1b40", "#7a2f2f", "#74786f", "#f5cf3c", "#d9661f"];
    const [wide, tall] = giant ? [8, 13] : [4, 6];
    m.at(5, spot.y, 5, Math.floor(pick(1) * 4));
    for (let i = 0; i < (giant ? 46 : 20); i++) {
      const [x, z] = [(pick(i * 3 + 20) + pick(i * 3 + 90) - 1) * wide * 1.3, (pick(i * 3 + 21) + pick(i * 3 + 91) - 1) * wide * 1.3];
      m.box(Math.round(x), -2, Math.round(z), 1, 2.25 + Math.floor(pick(i + 200) * 1.3), 1, [rack, rack, stone, magma, rack][i % 5]);
    }
    m.box(-wide / 2 - 1, -1, -1.5, wide + 2, 1.5, 3, stone);
    for (let y = 0; y < tall; y++) for (const x of [-wide / 2, wide / 2 - 1]) if (y < 2 || pick(y * 2 + x + 300) > 0.18) m.box(x, y + 0.5, -0.5, 1, 1, 1, black);
    for (let x = -wide / 2; x < wide / 2; x++) {
      m.box(x, 0.5, -0.5, 1, 1, 1, black);
      if (pick(x + 400) > 0.35) m.box(x, tall + 0.5, -0.5, 1, 1, 1, black);
    }
    m.box(wide / 2 + 1, -1, 0.5, 1, 2, 1, gold);
  },

  camp(m, ground) {
    const spot = footing(ground, 8, 8, 4);
    if (!spot) return;
    m.at(8, spot.y, 8);
    for (let i = 0; i < 3; i++) m.box(-5 + i, i - (i ? 0 : 1), -3, 6 - i * 2, i ? 1 : 2, 5, i % 2 ? "#d8d2c2" : "#c9c2b0");
    m.box(-2.6, 0, 2, 1.2, 1.7, 0.1, DARK).box(3, -0.5, 1, 1.4, 0.9, 1.4, "#5b4226").box(3.4, 0.4, 1.4, 0.6, 0.7, 0.6, "#f08a2c");
    m.box(1.6, -0.5, 4, 3.4, 1, 1, "#6b5030").box(5.6, -0.5, -2, 1, 1.4, 1, "#a87b3c");
  },

  trail(m, ground, pick) {
    for (let i = 0; i < 16; i++) {
      const [x, z] = [Math.round(pick(i + 1) * 22 - 3), Math.round(pick(i + 60) * 22 - 3)];
      const y = ground(x, z);
      if (y === null || y === undefined) continue;
      const long = 1 + Math.floor(pick(i + 120) * 3);
      m.at(x, y, z, i).box(0, -1, 0, long, 1.3 + Math.floor(pick(i + 180) * 1.6), 1, ["#8f6b58", "#7b7471", "#a5532f", "#9a8b83", "#6d5d55"][i % 5]);
    }
  },

  shipwreck(m, ground, pick) {
    const y = ground(8, 8, true);
    if (y === null || y === undefined) return;
    const [hull, deck, mast] = ["#5d4427", "#8d6c40", "#4a351e"];
    m.at(8, y, 8, Math.floor(pick(1) * 4));
    for (let i = 0; i < 4; i++) m.box(-2 - i * 0.7, i - 1, -11 + (3 - i), 4 + i * 1.4, 1, 20 + i * 1.6, hull, 0.9 + i * 0.05);
    m.box(-3.6, 3, -10, 7.2, 0.5, 19, deck).box(-3.8, 3.4, 5, 7.6, 3, 5.5, hull).box(-3.8, 6.4, 5, 7.6, 0.5, 5.5, deck);
    m.box(-0.5, 3, -3, 1, 13, 1, mast).box(-4, 12, -2.9, 8, 0.7, 0.7, mast).box(-0.4, 3, -13.5, 0.8, 1.2, 4, mast);
  },

  ruin(m, ground, pick) {
    for (let i = 0; i < 5; i++) {
      const [x, z] = i ? [Math.round(pick(i) * 34 - 9), Math.round(pick(i + 9) * 34 - 9)] : [8, 8];
      const y = ground(x, z, true);
      if (y === null || y === undefined) continue;
      const [stone, moss] = i % 2 ? ["#8b908a", "#6c7d63"] : ["#7c827c", "#77876b"];
      m.at(x, y, z, i).box(-3.5, -1, -3.5, 7, 1.4, 7, moss);
      m.box(-3.5, 0, -3.5, 1, 2 + Math.floor(pick(i + 20) * 4), 7, stone).box(-3.5, 0, -3.5, 7, 1 + Math.floor(pick(i + 30) * 4), 1, moss);
      m.box(2.5, 0, -3.5, 1, 1 + Math.floor(pick(i + 40) * 3), 5, stone);
    }
  },

  endcity(m, ground, pick) {
    const y = ground(8, 8);
    if (y === null || y === undefined) return;
    const [wall, pillar, brick, glass] = ["#a678a6", "#b98bb9", "#dde2a6", "#8d4fa0"];
    const turn = Math.floor(pick(1) * 4);
    m.at(8, y, 8, turn);
    const tower = (x, z, from, floors, half) => {
      for (let i = 0; i < floors; i++) {
        const low = from + i * 8;
        m.box(x - half, low, z - half, half * 2, 7, half * 2, wall).box(x - half - 0.6, low + 7, z - half - 0.6, half * 2 + 1.2, 1, half * 2 + 1.2, brick);
        m.posts(x - half - 0.2, low, z - half - 0.2, half * 2 + 0.4, 7, half * 2 + 0.4, pillar);
        for (const side of [-half - 0.1, half - 0.05]) m.box(x - 0.6, low + 2.5, z + side, 1.2, 2.5, 0.15, glass).box(x + side, low + 2.5, z - 0.6, 0.15, 2.5, 1.2, glass);
      }
      return from + floors * 8;
    };
    m.box(-6, -4, -6, 12, 4, 12, brick);
    let high = tower(0, 0, 0, 1, 5);
    high = tower(0, 0, high, 2 + Math.floor(pick(2) * 2), 3.5);
    const fat = half => tower(0, 0, high, 1, half);
    high = fat(7);
    m.posts(-7.6, high, -7.6, 15.2, 2.5, 15.2, pillar, 1.4);
    // Bridges lead to more towers, which hang over the edge like in the game
    const arms = 2 + Math.floor(pick(3) * 2);
    for (let i = 0; i < arms; i++) {
      const long = 12 + Math.floor(pick(i + 5) * 10);
      const rise = high - 8 + i * 2;
      m.at(8, y, 8, turn + i);
      m.box(-1.5, rise, 7, 3, 0.9, long, brick).box(-1.5, rise + 0.9, 7, 0.4, 0.9, long, pillar).box(1.1, rise + 0.9, 7, 0.4, 0.9, long, pillar);
      const top = tower(0, 7 + long + 4, rise - 8, 3 + Math.floor(pick(i + 9) * 2), 3.5);
      const wide = tower(0, 7 + long + 4, top, 1, 5.5);
      m.posts(-6.1, wide, 7 + long + 4 - 6.1, 12.2, 2, 12.2, pillar, 1.2);
    }
  }
};

// How far from its middle each one reaches, and where the marker stands
const MODEL_SIZES = { village: 64, outpost: 16, mansion: 34, monument: 40, desert: 15, jungle: 10, hut: 6, igloo: 6, portal: 9, camp: 8, trail: 14, shipwreck: 14, ruin: 24, endcity: 36 };
const UNDER_WATER = new Set(["monument", "shipwreck", "ruin", "portal"]);
// Buildings stand beside the corner the game measures from
const MODEL_MIDDLES = { village: 2, outpost: 8, mansion: 8, desert: 10, jungle: 6, hut: 4, igloo: 4, portal: 5, camp: 8, trail: 8, shipwreck: 8, ruin: 8, endcity: 8 };

// ground(x, z, floor) gives the land height at an offset from the place. Null if it can't stand there.
function buildModel(key, x, z, ground, options) {
  const m = new Model();
  MODELS[key](m, ground, salt => modelChance(x, z, Math.round(salt)), options);
  return m.faces.length ? { bytes: m.done(), top: m.top } : null;
}
