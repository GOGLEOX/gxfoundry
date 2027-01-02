// Turns biomes and heights into blocks for the 3D seed map. Runs inside seed-worker.js.
// Every corner is 12 bytes: x, y, z (1/16 steps, as 16-bit numbers), a kind, and a colour.
// Across, one unit is a quarter of a sample. Up, it is one block.

const MESH_EDGE = 12; // extra samples on each side, so shadows can cross from tile to tile
const SEA = 63;
const hex = text => [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16));
const MESH_COLOURS = Object.fromEntries(Object.entries(SEED_BIOMES).map(([id, [, colour]]) => [id, hex(colour)]));

const STONE = hex("#85858a");
const DIRT = hex("#7d5d3f");
const SANDS = new Set([2, 16, 17, 130, 26, 9, 40, 41, 42, 43]);
const SNOWS = new Set([12, 13, 140, 178, 179, 180, 181, 30, 31, 158]);
const ROCKS = new Set([25, 182, 131, 162]);
const CLAYS = new Set([37, 38, 39, 165, 166, 167]);
const CLAY_BANDS = ["#c4622d", "#b5552a", "#d98a4e", "#a34a28", "#c96b34", "#e0b287", "#9c5136", "#bf5f2f"].map(hex);
const ICY = new Set([10, 11, 50]);
const ICE = hex("#a9cdf0");

// Plants: [kind, how many for each 4 by 4 blocks, leaf colour]
const PLANTS = {};
const plant = (ids, kind, many, colour) => ids.forEach(id => { PLANTS[id] = [kind, many, hex(colour)]; });
plant([4, 18, 34, 132], "oak", 0.11, "#3f7a2c");
plant([1, 129, 177], "oak", 0.004, "#4b8734");
plant([27, 28, 155, 156], "birch", 0.11, "#6c9c46");
plant([29, 157], "dark", 0.2, "#2d5220");
plant([5, 19, 133, 3], "spruce", 0.1, "#2e5c44");
plant([3], "spruce", 0.012, "#3a5f45");
plant([30, 31, 158], "spruce", 0.09, "#4f7869");
plant([178], "spruce", 0.07, "#8fb0a6");
plant([12], "spruce", 0.003, "#44695a");
plant([32, 33, 160, 161], "pine", 0.1, "#3c5c36");
plant([21, 22, 149, 168, 169], "jungle", 0.17, "#2f7d1c");
plant([23, 151], "jungle", 0.03, "#4a8f2c");
plant([35, 36, 163, 164], "acacia", 0.018, "#8a9a3a");
plant([6, 134], "oak", 0.06, "#4a6130");
plant([184], "jungle", 0.14, "#3d6e2c");
plant([38, 166], "oak", 0.05, "#7b7a35");
plant([2, 17, 130], "cactus", 0.006, "#4e7d33");
plant([185], "cherry", 0.06, "#f2b3cf");
plant([186], "dark", 0.15, "#9da097");
plant([188], "oak", 0.11, "#d98a33");
plant([14], "mushroom", 0.014, "#b3312c");
plant([140], "spike", 0.018, "#a5d3f2");
plant([42], "chorus", 0.016, "#8a5d8f");

// The same number for the same spot every time
function chance(x, z, salt) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class Blocks {
  constructor(quads) {
    this.grow(quads);
    this.count = 0;
  }

  grow(quads) {
    const bytes = new ArrayBuffer(quads * 48);
    if (this.bytes) new Uint8Array(bytes).set(this.bytes);
    this.room = quads;
    this.bytes = new Uint8Array(bytes);
    this.numbers = new Int16Array(bytes);
  }

  // Four corners in order, seen from outside. Each is x, y, z.
  quad(kind, [r, g, b], light, alpha, ...corners) {
    if (this.count === this.room) this.grow(this.room * 2);
    for (let i = 0; i < 4; i++) {
      const at = (this.count * 4 + i) * 12;
      this.numbers[at / 2] = corners[i * 3] * 16;
      this.numbers[at / 2 + 1] = corners[i * 3 + 1] * 16;
      this.numbers[at / 2 + 2] = corners[i * 3 + 2] * 16;
      this.numbers[at / 2 + 3] = kind;
      this.bytes[at + 8] = Math.min(255, r * light);
      this.bytes[at + 9] = Math.min(255, g * light);
      this.bytes[at + 10] = Math.min(255, b * light);
      this.bytes[at + 11] = alpha;
    }
    this.count++;
  }

  top(kind, colour, light, alpha, x0, z0, x1, z1, y) {
    this.quad(kind, colour, light, alpha, x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
  }

  // side: 0 west, 1 east, 2 north, 3 south
  side(side, kind, colour, light, x0, z0, x1, z1, low, high, soft = 0) {
    const shade = light * (SIDE_LIGHT[side] + (1 - SIDE_LIGHT[side]) * soft);
    if (side === 0) this.quad(kind, colour, shade, 255, x0, high, z0, x0, low, z0, x0, low, z1, x0, high, z1);
    if (side === 1) this.quad(kind, colour, shade, 255, x1, high, z1, x1, low, z1, x1, low, z0, x1, high, z0);
    if (side === 2) this.quad(kind, colour, shade, 255, x1, high, z0, x1, low, z0, x0, low, z0, x0, high, z0);
    if (side === 3) this.quad(kind, colour, shade, 255, x0, high, z1, x0, low, z1, x1, low, z1, x1, high, z1);
  }

  // "wide" turns blocks into units
  box(colour, light, x, z, half, low, high, wide) {
    const [x0, x1, z0, z1] = [x - half * wide, x + half * wide, z - half * wide, z + half * wide];
    this.top(2, colour, light * 1.06, 255, x0, z0, x1, z1, high);
    for (let side = 0; side < 4; side++) this.side(side, 2, colour, light, x0, z0, x1, z1, low, high);
  }

  done() {
    return this.bytes.slice(0, this.count * 48);
  }
}

// The sun is low in the west-northwest
const SIDE_LIGHT = [0.94, 0.64, 0.8, 0.72];

function addPlant(mesh, kind, colour, light, x, z, y, wide, pick) {
  const bark = kind === "birch" ? [214, 210, 196] : kind === "cherry" ? [74, 48, 54] : kind === "dark" ? [70, 52, 34] : [104, 78, 48];
  const box = (shade, half, low, high, own = colour) => mesh.box(own, light * shade, x, z, half, y + low, y + high, wide);
  const tall = Math.floor(pick * 3);
  const tint = 0.9 + pick * 0.2;
  if (kind === "oak" || kind === "birch") {
    box(1, 0.5, 0, 3 + tall, bark);
    box(tint, 2.4, 2 + tall, 4 + tall);
    box(tint * 1.08, 1.4, 4 + tall, 6 + tall);
  } else if (kind === "dark") {
    box(1, 0.9, 0, 4 + tall, bark);
    box(tint, 3.2, 3 + tall, 6 + tall);
    box(tint * 1.08, 2.1, 6 + tall, 7 + tall);
  } else if (kind === "cherry") {
    box(1, 0.5, 0, 4, bark);
    box(tint, 3.4, 4, 6 + tall);
    box(tint * 1.05, 2.4, 6 + tall, 7.5 + tall);
  } else if (kind === "spruce") {
    box(1, 0.5, 0, 2, bark);
    box(tint * 0.92, 2.5, 1.5, 3.5 + tall);
    box(tint, 1.7, 3.5 + tall, 6 + tall);
    box(tint * 1.1, 0.9, 6 + tall, 8.5 + tall);
  } else if (kind === "pine") {
    box(1, 0.9, 0, 9 + tall * 2, bark);
    box(tint * 0.92, 2.9, 8 + tall * 2, 11 + tall * 2);
    box(tint, 2, 11 + tall * 2, 14 + tall * 2);
    box(tint * 1.1, 1, 14 + tall * 2, 17 + tall * 2);
  } else if (kind === "jungle") {
    const high = 5 + tall * 3;
    box(1, 0.7, 0, high, bark);
    box(tint, 3, high - 1, high + 1.5);
    box(tint * 1.1, 1.9, high + 1.5, high + 3);
  } else if (kind === "acacia") {
    box(1, 0.5, 0, 5 + tall, bark);
    box(tint, 3.4, 5 + tall, 6 + tall);
    box(tint * 1.05, 2, 6 + tall, 7 + tall);
  } else if (kind === "cactus") {
    box(1, 0.5, 0, 2 + tall);
  } else if (kind === "mushroom") {
    box(1, 0.5, 0, 5 + tall, [214, 206, 190]);
    box(1, 2.5, 4 + tall, 6.5 + tall, pick > 0.5 ? colour : [150, 110, 80]);
  } else if (kind === "spike") {
    const high = 8 + Math.floor(pick * 24);
    box(1, 1.9, 0, high * 0.45);
    box(1.05, 1.1, high * 0.45, high * 0.8);
    box(1.1, 0.5, high * 0.8, high);
  } else if (kind === "chorus") {
    box(1, 0.5, 0, 4 + tall * 2);
    box(1.15, 1.2, 4 + tall * 2, 5.5 + tall * 2, [178, 140, 178]);
  }
}

function buildMesh({ biomes, heights, x, z, size, step }) {
  const wide = size + MESH_EDGE * 2;
  const end = biomes.some(id => id === 9 || id >= 40 && id <= 43);
  const ground = new Int16Array(wide * wide);
  const wet = new Uint8Array(wide * wide); // 1 water, 2 ice
  const cellX = Math.floor(x / step);
  const cellZ = Math.floor(z / step);

  for (let j = 0; j < wide; j++) {
    for (let i = 0; i < wide; i++) {
      const at = j * wide + i;
      const id = biomes[at];
      let height = Math.round(heights[at]);
      if (end) {
        ground[at] = height > 0 ? height : -999;
        continue;
      }
      const luck = chance(cellX + i - MESH_EDGE, cellZ + j - MESH_EDGE, 5);
      if (SEED_OCEANS.has(id)) {
        height = Math.min(height, id === 7 || id === 11 ? 59 : 61);
        wet[at] = id === 11 || ICY.has(id) && luck < 0.8 ? 2 : 1;
      } else if (height < 60 || (id === 6 || id === 184) && height < 64 && luck < 0.35) {
        height = Math.min(height, 61);
        wet[at] = 1;
      } else height = Math.max(height, SEA);
      ground[at] = height;
    }
  }

  const land = new Blocks(size * size * 2);
  const water = new Blocks(1024);
  const rise = step * Math.hypot(1, 0.5) * 0.62; // blocks the sunlight climbs for each sample
  const unit = 4 / step; // one block, in units

  for (let j = 0; j < size; j++) {
    let run = null;
    const endRun = () => {
      if (run) water.top(3, run.colour, 1, run.alpha, run.from * 4, j * 4, run.to * 4, j * 4 + 4, SEA - 0.12);
      run = null;
    };

    for (let i = 0; i < size; i++) {
      const at = (j + MESH_EDGE) * wide + i + MESH_EDGE;
      const height = ground[at];
      if (height === -999) continue;
      const id = biomes[at];
      const px = cellX + i;
      const pz = cellZ + j;
      const near = [ground[at - 1], ground[at + 1], ground[at - wide], ground[at + wide]];

      // A short walk toward the sun finds what throws a shadow here
      let light = 1;
      for (let k = 1; k <= MESH_EDGE; k++) {
        const over = ground[at - k - Math.round(k * 0.5) * wide] - height - k * rise;
        if (over > 0) {
          light = 1 - Math.min(0.34, 0.14 + over * 0.05);
          break;
        }
      }
      // Ground that faces the sun is brighter, and dips are darker
      if (!end) {
        const slope = ((near[1] - near[0]) * 0.8 + (near[3] - near[2]) * 0.5) / (step * 2);
        light *= Math.min(1.12, Math.max(0.86, 1 + slope * 0.3));
      }
      light *= 0.965 + chance(px, pz, 1) * 0.07;

      const own = MESH_COLOURS[id] || [90, 90, 90];
      const clay = CLAYS.has(id) && !wet[at];
      const band = y => CLAY_BANDS[Math.floor((y + 40 + chance(px >> 4, pz >> 4, 9) * 1.5) / 2) % CLAY_BANDS.length];
      const steep = Math.max(...near.map(other => other === -999 ? 0 : height - other)) / step;
      let top = own;
      if (wet[at]) top = height > 52 ? [188, 176, 128] : [112, 116, 112];
      else if (clay) top = id === 38 || id === 166 ? own : band(height);
      else if (!end && steep > 0.9 && !SANDS.has(id)) {
        const mix = Math.min(0.85, (steep - 0.9) * 1.1);
        top = own.map((value, k) => value + (STONE[k] - value) * mix);
      }

      const [x0, z0, x1, z1] = [i * 4, j * 4, i * 4 + 4, j * 4 + 4];
      land.top(0, top, light, 255, x0, z0, x1, z1, height);

      const soil = wet[at] || SANDS.has(id) || SNOWS.has(id) || ROCKS.has(id) ? top.map(value => value * 0.96) : top.map((value, k) => value + (DIRT[k] - value) * (height - Math.min(...near) > 1 ? 0.45 : 0.16));
      const under = SANDS.has(id) ? (end ? [206, 207, 150] : [205, 184, 126]) : STONE;
      for (let side = 0; side < 4; side++) {
        const edge = [i === 0, i === size - 1, j === 0, j === size - 1][side];
        let low = near[side];
        if (low === -999) low = height - 5 - Math.round(chance(px, pz, 3) * 9 + chance(px >> 2, pz >> 2, 4) * 16);
        // Tiles with different detail meet here, so go deeper to close the gap
        if (edge && low > -900) low = Math.min(low, height - Math.max(3, step));
        if (low >= height) continue;
        if (clay) {
          for (let high = height; high > low;) {
            const next = Math.max(low, height - high > 16 ? low : Math.floor((high - 0.01) / 2) * 2);
            land.side(side, 1, band(high - 0.5), light, x0, z0, x1, z1, next, high);
            high = next;
          }
          continue;
        }
        const first = Math.max(low, height - 1);
        // Single steps on gentle hills stay quiet, and real drops stand out
        land.side(side, 1, soil, light, x0, z0, x1, z1, first, height, height - near[side] === 1 ? 0.45 : 0);
        if (first > low) {
          const second = end || wet[at] || SANDS.has(id) || SNOWS.has(id) || ROCKS.has(id) ? first : Math.max(low, height - 3);
          if (second < first) land.side(side, 1, DIRT, light, x0, z0, x1, z1, second, first);
          if (second > low) land.side(side, 1, under, light, x0, z0, x1, z1, low, second);
        }
      }

      if (wet[at] === 2) {
        endRun();
        land.top(0, ICE, light, 255, x0, z0, x1, z1, SEA);
        for (let side = 0; side < 4; side++) {
          if (wet[at + [-1, 1, -wide, wide][side]] !== 2) land.side(side, 1, ICE, light * 0.9, x0, z0, x1, z1, SEA - 1, SEA);
        }
      } else if (wet[at]) {
        const sea = SEED_OCEANS.has(id) ? own : [63, 120, 184];
        const alpha = Math.min(244, 150 + Math.round((SEA - height) / 3) * 3 * 5);
        if (!run || run.id !== id || run.alpha !== alpha) {
          endRun();
          run = { id, alpha, colour: sea, from: i, to: i };
        }
        run.to = i + 1;
      } else {
        endRun();
        const row = PLANTS[id];
        // Coarser samples stand for more ground, but get fewer plants than that
        if (row && step <= 8 && steep < 1.5 && chance(px, pz, 2) < row[1] * (step === 8 ? 2.6 : 1)) {
          const shift = step === 8 ? (chance(px, pz, 6) - 0.5) * 2 : 0;
          addPlant(land, row[0], row[2], light, x0 + 2 + shift, z0 + 2 + shift, height, unit, chance(px, pz, 7));
        }
      }
    }
    endRun();
  }

  const inner = new Int16Array(size * size);
  const floor = new Int16Array(size * size); // the sea floor, where there is water
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const at = (j + MESH_EDGE) * wide + i + MESH_EDGE;
      inner[j * size + i] = wet[at] ? SEA : ground[at];
      floor[j * size + i] = ground[at];
    }
  }
  let low = 999;
  let high = -999;
  for (const value of inner) {
    if (value === -999) continue;
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return { land: land.done(), water: water.done(), ground: inner, floor, low: low - 40, high: high + 24 };
}
