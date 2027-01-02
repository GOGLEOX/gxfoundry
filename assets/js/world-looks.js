// Textures and models for world-viewer.html. Runs in its own worker.
// The built-in look is drawn here from a color for each block. Game files, mods, and texture packs
// that someone adds are opened here too, and never leave the browser.
// In:  { id, textures: [names], size } or { id, models: [states] } or { id, packs: [files] }

importScripts("world-zip.js?v=1", "world-data.js?v=1");

const packs = []; // later ones win
let best = 16;

// Drawing the built-in textures

function rough(x, y, salt) {
  let h = Math.imul(x + 31, 374761393) ^ Math.imul(y + 17, 668265263) ^ Math.imul(salt + 7, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function saltOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const unhex = text => [0, 2, 4].map(i => parseInt(text.slice(i, i + 2), 16));
const WOOD_LIKE = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry"];

// [dark, middle, light]. Blocks from mods borrow the color of the words in their name.
function paletteOf(name) {
  const line = TEXTURE_COLOURS[name];
  if (line) return [line.slice(0, 6), line.slice(6, 12), line.slice(12, 18)].map(unhex);
  const own = {
    gx_chest_side: "6b481ba3722ecb9a4c", gx_chest_lid: "6b481baa7832d1a154", gx_chest_top: "6b481ba87631cf9f52", gx_chest_ender_side: "0d1c1f1d3034385a57", gx_chest_ender_lid: "0d1c1f20353a3c625e",
    gx_chest_ender_top: "0d1c1f20353a3c625e", gx_chest_copper_side: "8a4530bf6b4fe39a7a", gx_chest_copper_lid: "8a4530c77253eba383", gx_chest_copper_top: "8a4530c77253eba383",
    gx_bell: "b3842bf0c648fff0a0", gx_end_sky: "0408120b18262d6b6a", gx_book: "8a6a44e8dcc0fffaf0", gx_grass_side: "5f4430866043a87f5c", bell_bottom: "b3842bf0c648fff0a0"
  }[name];
  if (own) return [own.slice(0, 6), own.slice(6, 12), own.slice(12)].map(unhex);

  const words = name.replace(/^.*[:/]/, "");
  const likely = [
    [/(log|wood|stem|bark|trunk)/, "log"], [/(plank|board|wooden|crate|barrel|drawer|shelf|table|chair)/, "planks"], [/(leaves|leaf|needles|foliage)/, "leaves"]
  ].find(([test]) => test.test(words));
  const luck = rough(saltOf(words), 3, 1);
  if (likely) {
    const wood = WOOD_LIKE.find(kind => words.includes(kind)) || WOOD_LIKE[Math.floor(luck * WOOD_LIKE.length)];
    if (likely[1] === "leaves") return ["24451a", "3d6f2b", "5d9642"].map(unhex);
    return paletteOf(`${wood}_${likely[1]}`);
  }
  const dye = ["light_blue", "light_gray", "orange", "magenta", "yellow", "lime", "pink", "gray", "cyan", "purple", "blue", "brown", "green", "red", "black", "white"].find(colour => words.includes(colour));
  if (dye) return paletteOf(/wool|carpet|cloth|couch|sofa|curtain/.test(words) ? `${dye}_wool` : `${dye}_concrete_powder`);
  for (const [test, like] of [
    [/deepslate/, "deepslate"], [/andesite/, "andesite"], [/diorite/, "diorite"], [/granite/, "granite"], [/basalt/, "basalt_side"], [/marble|limestone|quartz|chalk|plaster/, "calcite"], [/slate|shale/, "deepslate"],
    [/asphalt|road|tar|bitumen|coal/, "gray_concrete_powder"], [/brick/, "bricks"], [/sandstone/, "sandstone"], [/red_sand/, "red_sand"], [/sand/, "sand"], [/mud|peat/, "mud"], [/dirt|soil|loam/, "dirt"], [/grass|moss/, "moss_block"],
    [/gravel/, "gravel"], [/snow|frost/, "snow"], [/ice/, "packed_ice"], [/copper|bronze/, "copper_block"], [/brass|gold/, "gold_block"], [/iron|steel|aluminum|aluminium|tin|silver|nickel|lead|zinc|metal|machine|casing|engine|pipe|tank|pump|vent/, "iron_block"],
    [/diamond/, "diamond_block"], [/emerald|jade/, "emerald_block"], [/ruby|redstone/, "redstone_block"], [/lapis|sapphire/, "lapis_block"], [/uranium/, "slime_block"], [/netherrack|nether/, "netherrack"], [/end_/, "end_stone"],
    [/glass|window/, "light_blue_stained_glass"], [/flower|petal|blossom/, "pink_tulip"], [/mushroom|fung/, "red_mushroom_block"], [/clay/, "clay"], [/concrete|cement/, "light_gray_concrete_powder"], [/ore/, "stone"], [/stone|rock|cobble/, "stone"]
  ]) if (test.test(words)) return paletteOf(like);
  const hue = luck * 360;
  const tone = (light) => { const f = n => { const k = (n + hue / 30) % 12; return Math.round(255 * (light - 0.14 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; };
  return [tone(0.38), tone(0.5), tone(0.62)];
}

const S = 16;

function paint(name) {
  const out = new Uint8ClampedArray(S * S * 4);
  const palette = paletteOf(name);
  const plain = name.replace(/^.*[:/]/, "");
  const salt = saltOf(plain) % 100000;
  const noise = (x, y, k = 0) => rough(((x % S) + S) % S, ((y % S) + S) % S, salt + k);
  // v runs from 0 (dark) to 1 (light)
  const mix = v => {
    v = Math.max(0, Math.min(1, v)) * 2;
    const [a, b] = v < 1 ? [palette[0], palette[1]] : [palette[1], palette[2]];
    return a.map((value, i) => value + (b[i] - value) * (v % 1 || (v === 2 ? 1 : 0)));
  };
  const put = (x, y, colour, alpha = 255) => { if (x < 0 || y < 0 || x >= S || y >= S) return; out.set([...colour, alpha], (y * S + x) * 4); };
  const fill = (shade, alpha) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = shade(x, y); if (v !== null) put(x, y, Array.isArray(v) ? v : mix(v), alpha ? alpha(x, y) : 255); } };
  // Soft blotches that repeat across the edge
  const cloud = (x, y, size, k = 0) => {
    const n = S / size;
    const [fx, fy] = [x / size, y / size];
    const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
    const ease = t => t * t * (3 - 2 * t);
    const [tx, ty] = [ease(fx - x0), ease(fy - y0)];
    const g = (i, j) => rough(((i % n) + n) % n, ((j % n) + n) % n, salt + 50 + k);
    return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
  };
  const stone = (x, y) => 0.5 + (cloud(x, y, 4) - 0.5) * 0.7 + (noise(x, y) - 0.5) * 0.45;
  const is = test => test.test(plain);

  // Nearest of a few scattered points: [distance to it, to the next, which]
  const cells = count => {
    const points = Array.from({ length: count }, (_, i) => [rough(i, 1, salt) * S, rough(i, 2, salt) * S]);
    return (x, y) => {
      let [a, b, which] = [99, 99, 0];
      points.forEach(([px, py], i) => {
        const dx = Math.min(Math.abs(x - px), S - Math.abs(x - px));
        const dy = Math.min(Math.abs(y - py), S - Math.abs(y - py));
        const far = Math.hypot(dx, dy);
        if (far < a) [b, a, which] = [a, far, i]; else if (far < b) b = far;
      });
      return [a, b, which];
    };
  };

  const bricks = (wide, tall, edge = 0) => fill((x, y) => {
    const row = Math.floor(y / tall);
    const shift = row % 2 ? wide / 2 : 0;
    const bx = (x + shift) % wide;
    const which = Math.floor(((x + shift) % S) / wide) + row * 9;
    if (bx === wide - 1 || y % tall === tall - 1) return edge;
    const lit = bx === 0 || y % tall === 0 ? 0.16 : bx === wide - 2 || y % tall === tall - 2 ? -0.1 : 0;
    return 0.52 + lit + (rough(which, 0, salt) - 0.5) * 0.3 + (noise(x, y) - 0.5) * 0.2;
  });
  const planks = () => fill((x, y) => {
    const row = Math.floor(y / 4);
    const joint = Math.floor(rough(row, 4, salt) * 14) + 1;
    if (y % 4 === 3) return 0.08 + noise(x, y) * 0.12;
    if (x === joint) return 0.2;
    return 0.55 + (rough(row, x > joint ? 1 : 2, salt) - 0.5) * 0.25 + (rough(Math.floor(x / 3), y, salt) - 0.5) * 0.32 + (y % 4 === 0 ? 0.1 : 0);
  });
  const rings = bark => fill((x, y) => {
    const far = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    if (far > 7) return bark.map((v, i) => v * (0.85 + noise(x, y) * 0.3));
    return 0.55 + (Math.floor(far) % 2 ? 0.16 : -0.14) + (noise(x, y) - 0.5) * 0.22;
  });
  const leaves = () => fill((x, y) => 0.5 + (noise(x, y) - 0.5) * 0.9 + (cloud(x, y, 4) - 0.5) * 0.5, (x, y) => noise(x, y, 9) + cloud(x, y, 4, 3) * 0.5 < 0.52 ? 0 : 255);
  const cobble = () => {
    const at = cells(11);
    fill((x, y) => { const [a, b, which] = at(x, y); return b - a < 1.1 ? 0.06 + noise(x, y) * 0.1 : 0.5 + (rough(which, 5, salt) - 0.5) * 0.35 + (noise(x, y) - 0.5) * 0.22 + (b - a > 3 ? 0.12 : 0); });
  };
  const framed = (shade, edge = 0.15) => fill((x, y) => x === 0 || y === 0 || x === 15 || y === 15 ? edge : shade(x, y));
  const metal = () => fill((x, y) => x === 15 || y === 15 ? 0.1 : x === 0 || y === 0 ? 1 : 0.55 + ((x + y) % 16 < 2 ? 0.2 : 0) + (rough(0, y, salt) - 0.5) * 0.2);
  const line = (points, colour) => { for (const [x, y] of points) put(x, y, colour); };
  const greens = [[52, 92, 38], [74, 124, 50], [104, 156, 70]];

  // Plants are drawn as shapes on nothing
  const blade = (x, top, lean, colours) => { for (let y = 15; y >= top; y--) put(Math.round(x + lean * (15 - y) / 10), y, colours[y - top < 3 ? 2 : rough(x, y, salt) > 0.5 ? 1 : 0]); };
  const stemUp = (x, top) => { for (let y = 15; y >= top; y--) put(x, y, greens[rough(x, y, salt) > 0.5 ? 1 : 0]); put(x - 1, 13, greens[1]); put(x + 1, 12, greens[2]); put(x + 2, 11, greens[1]); };
  const bloom = (cx, cy, r, colours) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (Math.hypot(x, y) <= r + 0.3) put(cx + x, cy + y, colours[Math.min(2, Math.floor(rough(x + 5, y + 5, salt) * 3))]); };

  if (plain === "gx_plain") fill((x, y) => { const v = 232 + noise(x, y) * 23; return [v, v, v]; });
  else if (plain === "gx_grass_side") {
    // See-through spots mark where the grass color goes
    const dirt = ["5f4430", "866043", "a87f5c"].map(unhex);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const edge = 3 + Math.floor(rough(x, 3, 5) * 2.6);
      if (y < edge) { const v = 130 + noise(x, y) * 50; put(x, y, [v, v, v], 110); } else put(x, y, dirt[Math.min(2, Math.floor(noise(x, y) * 3))]);
    }
  } else if (is(/^(grass_block_top|moss_block|pale_moss_block|moss_carpet|.*nylium$|podzol_top|mycelium_top)$/)) fill((x, y) => 0.5 + (noise(x, y) - 0.5) * 0.85 + (cloud(x, y, 4) - 0.5) * 0.4);
  else if (is(/^(podzol_side|mycelium_side|grass_block_snow|dirt_path_side|.*nylium_side)$/)) {
    const top = { podzol_side: "podzol_top", mycelium_side: "mycelium_top", grass_block_snow: "snow", dirt_path_side: "dirt_path_top", crimson_nylium_side: "crimson_nylium", warped_nylium_side: "warped_nylium" }[plain] || "moss_block";
    const under = paletteOf(/nylium/.test(plain) ? "netherrack" : "dirt");
    const over = paletteOf(top);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) put(x, y, (y < 3 + Math.floor(rough(x, 3, 5) * 2.6) ? over : under)[Math.min(2, Math.floor(noise(x, y) * 3))]);
  } else if (is(/leaves$/)) leaves();
  else if (is(/azalea_(top|side)$|^azalea_plant$/)) leaves();
  else if (is(/^(short_grass|tall_grass_(top|bottom)|short_dry_grass|tall_dry_grass|bush|firefly_bush|seagrass|tall_seagrass_(top|bottom)|nether_sprouts|crimson_roots|warped_roots|hanging_roots|pale_hanging_moss.*|wheat_stage\d|large_fern_(top|bottom)|fern|bamboo_.*leaves|kelp.*|sugar_cane|.*_dry_.*|dead_bush|weeping_vines.*|twisting_vines.*|cave_vines.*|.*_grass|.*(reed|weed|cattail).*)$/) && !/block/.test(plain)) {
    const tall = is(/^short|sprouts|stage[0-3]$/) ? 7 : is(/top$|tip$/) ? 4 : is(/bottom|kelp|cane|plant$/) ? 0 : 2;
    const many = is(/cane|kelp/) ? 4 : 7;
    for (let i = 0; i < many; i++) blade(1 + Math.round(i * 13 / (many - 1)) + Math.round(rough(i, 1, salt)), tall + Math.floor(rough(i, 2, salt) * 5) * (tall ? 1 : 0), is(/cane|kelp|vine/) ? 0 : (rough(i, 3, salt) - 0.5) * 5, palette);
    if (is(/wheat_stage[5-7]/)) for (let i = 0; i < 7; i++) put(1 + i * 2, 3 + i % 3, palette[2]);
    if (is(/_lit$/)) for (let i = 0; i < 4; i++) bloom(3 + i * 3, 4 + (i * 5) % 9, 1, [[255, 190, 70], [255, 170, 50], [240, 130, 30]]);
  } else if (is(/(tulip|dandelion|poppy|orchid|allium|bluet|daisy|cornflower|valley|wither_rose|torchflower|eyeblossom|rose_bush|peony|lilac|sunflower|flower|blossom|petal|pitcher|cactus_flower|wildflowers|sapling|propagule|mushroom|fungus|_coral$|_coral_fan$|berry_bush|dripleaf_stem|dripleaf_top$|carrots|potatoes|beetroots|nether_wart_stage|stem$|cluster$|bud$|dripstone_|spore_blossom|tendril|cobweb|frogspawn|leaf_litter|lily_pad|dripleaf_top)/) && !is(/block|chorus|_top$.*big|hyphae|planks|log|(crimson|warped|mushroom)_stem/)) {
    const light = palette[2];
    if (is(/lily_pad|big_dripleaf_top/)) { bloom(7, 7, 7, palette); for (let i = 0; i < 7; i++) { out[((i * S) + 7) * 4 + 3] = plain === "lily_pad" ? 0 : 255; } } else if (is(/petals|wildflowers|leaf_litter|frogspawn/)) for (let i = 0; i < 12; i++) bloom(1 + Math.floor(rough(i, 1, salt) * 14), 1 + Math.floor(rough(i, 2, salt) * 14), 1, palette);
    else if (is(/cobweb/)) { for (let i = 0; i < S; i++) { line([[i, i], [15 - i, i], [7, i], [i, 7]], light); if (i > 3 && i < 12) line([[i, 4], [i, 11], [4, i], [11, i]], light); } } else if (is(/sapling|propagule/)) { stemUp(7, 8); for (let i = 0; i < 16; i++) put(4 + Math.floor(rough(i, 1, salt) * 8), 2 + Math.floor(rough(i, 2, salt) * 8), palette[i % 3]); bloom(7, 5, 3, palette); } else if (is(/mushroom|fungus/)) { for (let y = 15; y > 9; y--) line([[7, y], [8, y]], [214, 202, 180]); for (let y = 0; y < 4; y++) for (let x = -4 - (y > 1 ? 1 : 0); x <= 4 + (y > 1 ? 1 : 0); x++) put(7 + x + (x < 0 ? 0 : 1) * 0, 6 + y, palette[Math.floor(noise(x + 8, y) * 3)]); } else if (is(/coral|cluster|bud$|dripstone|tendril/)) {
      const from = is(/small|tendril/) ? 11 : is(/medium/) ? 8 : is(/large|middle|tip$/) ? 4 : 1;
      if (is(/dripstone/)) for (let y = 0; y < S; y++) { const wide = is(/base/) ? 5 : is(/middle/) ? 4 : is(/frustum/) ? 3 : 1 + (is(/down/) ? 15 - y : y) / 8; for (let x = Math.ceil(7.5 - wide); x <= 7.5 + wide; x++) put(x, y, palette[Math.floor(noise(x, y) * 3)]); } else for (let i = 0; i < 6; i++) blade(3 + i * 2, from + Math.floor(rough(i, 1, salt) * 5), (i - 2.5) * 0.9, palette);
    } else if (is(/carrots|potatoes|beetroots|nether_wart|stem/)) { const age = Number(plain.match(/\d/)?.[0] ?? 3); for (let i = 0; i < 6; i++) blade(2 + i * 2 + (i > 2 ? 1 : 0), 12 - age * 2, (rough(i, 3, salt) - 0.5) * 4, is(/wart/) ? palette : greens); if (age > 2) for (let i = 0; i < 4; i++) put(3 + i * 3, 14, palette[2]); } else if (is(/rose_bush|peony|lilac|berry_bush|pitcher/)) { for (let i = 0; i < 60; i++) put(2 + Math.floor(rough(i, 1, salt) * 12), (is(/top/) ? 3 : 0) + Math.floor(rough(i, 2, salt) * 13), greens[i % 3]); if (!is(/bottom/) || is(/rose|pitcher/)) for (let i = 0; i < 5; i++) bloom(3 + Math.floor(rough(i, 5, salt) * 10), 3 + Math.floor(rough(i, 6, salt) * 9), 1, palette.slice(1).concat([light])); } else {
      const many = is(/bluet|daisy|valley|cornflower/) ? 3 : 1;
      for (let i = 0; i < many; i++) { const x = many === 1 ? 7 : 4 + i * 4; const y = 4 + (i * 2) % 5; stemUp(x, y); bloom(x, y, many === 1 ? 2 : 1, [palette[1], light, light]); put(x, y, is(/daisy|bluet|dandelion/) ? [240, 200, 60] : palette[2]); }
      if (is(/sunflower_front/)) bloom(7, 7, 4, [[240, 190, 40], [250, 210, 60], [120, 76, 30]]);
    }
  } else if (is(/^(vine|glow_lichen|sculk_vein|resin_clump)$/)) fill((x, y) => 0.5 + (noise(x, y) - 0.5) * 0.8, (x, y) => cloud(x, y, 4) + noise(x, y, 4) * 0.5 > 0.72 ? 255 : 0);
  else if (is(/^ladder$/)) { for (let y = 0; y < S; y++) for (const x of [2, 3, 12, 13]) put(x, y, mix(0.4 + noise(x, y) * 0.4)); for (const y of [2, 6, 10, 14]) for (let x = 1; x < 15; x++) { put(x, y, mix(0.7 + noise(x, y) * 0.3)); put(x, y + 1, mix(0.2)); } } else if (is(/^(powered_|detector_|activator_)?rail(_on|_corner)?$/)) { for (const y of [1, 5, 9, 13]) for (let x = 1; x < 15; x++) { put(x, y, [121, 92, 52]); put(x, y + 1, [92, 68, 38]); } const c = is(/powered|activator/) ? [[150, 110, 30], [222, 178, 60]] : [[110, 110, 110], [180, 180, 180]]; for (let y = 0; y < S; y++) for (const x of [2, 12]) { put(x, y, c[1]); put(x + 1, y, c[0]); } } else if (is(/^redstone_dust/)) fill((x, y) => [230 + noise(x, y) * 25, 230, 230], (x, y) => noise(x, y, 2) > 0.3 ? 255 : 0);
  else if (is(/torch(_off)?$/)) { const head = is(/soul/) ? [[120, 240, 245], [60, 200, 210]] : is(/redstone_torch_off/) ? [[90, 30, 20], [70, 20, 14]] : is(/redstone/) ? [[255, 90, 70], [220, 30, 20]] : is(/copper/) ? [[190, 255, 170], [110, 220, 120]] : [[255, 245, 170], [255, 180, 60]]; for (let y = 6; y < S; y++) for (const x of [7, 8]) put(x, y, y < 8 ? head[y - 6] : [[118, 88, 50], [150, 116, 70]][x - 7]); } else if (is(/lantern$/) && !is(/sea|jack/)) { const glow = is(/soul/) ? [[90, 220, 225], [190, 255, 255]] : is(/copper/) ? [[150, 230, 130], [230, 255, 200]] : [[245, 160, 60], [255, 232, 150]]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) put(x, y, (x === 0 || x === 5 || y === 2 || y === 8 || y > 8 || y < 2 || x > 5) ? [58 + noise(x, y) * 20, 64 + noise(x, y) * 20, 78] : glow[(x + y) % 3 ? 1 : 0]); } else if (is(/(^|iron_|copper_)chain$/)) for (let y = 0; y < S; y++) for (let x = 0; x < 6; x++) { if ((y + (x > 2 ? 2 : 0)) % 4 !== 3 && !(x % 3 === 1 && y % 4 === 1)) put(x, y, mix(0.3 + noise(x, y) * 0.6)); }
  else if (is(/bars$/)) { for (let x = 0; x < S; x++) for (let y = 0; y < S; y++) if (x % 4 === 1 || y === 0 || y === 15 || y === 8) put(x, y, mix(x % 4 === 1 ? 0.7 : 0.35)); } else if (is(/fire(_0|_1)?$/)) for (let x = 0; x < S; x++) { const top = 3 + Math.floor(cloud(x, 3, 4) * 10); for (let y = top; y < S; y++) put(x, y, mix((y - top) / 9 + noise(x, y) * 0.3)); }
  else if (is(/glass|ice$|slime|honey_block/) && !is(/packed|blue_ice/)) {
    const clear = is(/stained|tinted|ice|slime|honey/);
    const alpha = is(/tinted/) ? 170 : is(/slime|honey/) ? 190 : is(/ice/) ? 165 : 125;
    fill((x, y) => x === 0 || y === 0 || x === 15 || y === 15 ? (clear ? 0.75 : [206, 226, 230]) : clear ? 0.5 + (x + y > 8 && x + y < 11 || x + y === 19 ? 0.35 : 0) : [225, 240, 244], (x, y) => x === 0 || y === 0 || x === 15 || y === 15 ? (clear ? Math.min(255, alpha + 60) : 255) : clear ? alpha : (x + y === 9 || x + y === 10 || x + y === 22) && x > 2 && y > 2 && x < 13 && y < 13 ? 255 : 0);
  } else if (is(/^water/)) fill((x, y) => 0.5 + (cloud(x, y, 4) - 0.5) * 0.7, () => 200);
  else if (is(/^lava|magma/)) { const at = cells(7); fill((x, y) => { const [a, b] = at(x, y); return is(/magma/) ? (b - a < 1.6 ? 1 : 0.15 + noise(x, y) * 0.25) : 0.35 + (b - a < 2 ? 0.6 : 0) + (noise(x, y) - 0.5) * 0.25; }); } else if (is(/^(stripped_.*_(log|stem)|stripped_bamboo_block)$/)) fill((x, y) => 0.5 + (rough(x, Math.floor(y / 5), salt) - 0.5) * 0.5 + (noise(x, y) - 0.5) * 0.12);
  else if (is(/(log|stem|bamboo_block|basalt|bone_block)_(top|side)$|_log_top|_stem_top|_end$/) && is(/top|end/)) { const bark = is(/basalt|bone/) ? palette[0] : paletteOf(plain.replace(/_top|_end/, ""))[1]; rings(bark); } else if (is(/(log|stem|bark|trunk|hyphae|_wood)$|campfire_log/) && !is(/mushroom/)) { const birch = is(/birch/); fill((x, y) => birch ? (rough(Math.floor((x + Math.floor(rough(y, 1, salt) * 16)) / 4), y, salt) > 0.86 && y % 3 === 0 ? 0 : 0.8 + noise(x, y) * 0.2) : 0.45 + (rough(x, Math.floor((y + rough(x, 9, salt) * 8) / 6), salt) - 0.5) * 0.75 + (noise(x, y) - 0.5) * 0.2 + (x % 4 === 0 ? -0.18 : 0)); if (is(/_lit$/)) for (let i = 0; i < 26; i++) put(Math.floor(rough(i, 1, 9) * 16), Math.floor(rough(i, 2, 9) * 16), [255, 150 + i * 2, 50]); } else if (is(/bookshelf/)) { const wood = paletteOf("oak_planks"); const books = ["8c3b2e", "3b5d8c", "4f7a3c", "a58a3c", "6b3f74", "b56b2f"].map(unhex); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const shelf = y % 8 === 0 || y % 8 === 7 || is(/_top|_side/); const book = Math.floor(rough(Math.floor((x + Math.floor(y / 8)) / 2), Math.floor(y / 8), salt) * 7); put(x, y, shelf ? wood[Math.floor(noise(x, y) * 3)] : book > 5 || y % 8 === 1 && rough(x >> 1, y >> 3, salt) > 0.5 || is(/empty/) ? [52, 38, 22] : books[book].map(v => v * (x % 2 ? 0.8 : 1.05))); } } else if (is(/door_(top|bottom)$|trapdoor$/)) {
    const windows = is(/trapdoor/) ? !is(/spruce|dark_oak|birch|warped|mangrove/) : is(/_top$/) && !is(/spruce|crimson|warped/);
    fill((x, y) => { const edge = x < 2 || x > 13 || (is(/_top$|trap/) && y < 2) || (is(/_bottom$|trap/) && y > 13); if (edge) return 0.45 + noise(x, y) * 0.3; if (is(/door_(top|bottom)/) && x === 12 && (is(/_bottom/) ? y < 2 : y > 14)) return [60, 60, 60]; return x === 7 || x === 8 || y === 7 || y === 8 ? 0.35 : 0.6 + (noise(x, y) - 0.5) * 0.3; }, (x, y) => windows && x > 2 && x < 13 && x !== 7 && x !== 8 && y > 2 && y < (is(/trap/) ? 13 : 12) && y !== 7 && y !== 8 ? 0 : 255);
  } else if (is(/^gx_chest|^gx_book/)) { fill((x, y) => x === 0 || y === 0 || x === 15 || y === 15 || is(/_side/) && y === 6 || is(/_lid/) && y === 11 ? 0.08 : 0.55 + (rough(Math.floor(x / 3), y, salt) - 0.5) * 0.4); } else if (plain === "gx_end_sky") fill((x, y) => noise(x, y) > 0.9 ? 1 : 0.25 * noise(x, y, 3));
  else if (is(/ore$/)) {
    const base = paletteOf(is(/deepslate/) ? "deepslate" : is(/nether|debris/) ? "netherrack" : "stone");
    const gem = { coal: "2b2b2b454545", iron: "b08a70e0b49a", copper: "b0663f5fb08a", gold: "e0b030ffe870", redstone: "b01010ff3030", emerald: "17a04560f090", lapis: "1a48a04a78e0", diamond: "30c0c0a0fff5", quartz: "d5cdc2fffaf2" }[Object.keys({ coal: 1, iron: 1, copper: 1, gold: 1, redstone: 1, emerald: 1, lapis: 1, diamond: 1, quartz: 1 }).find(key => plain.includes(key))] || [0, 1].map(i => paletteOf(plain.replace(/_?ore$|deepslate_|nether_/g, "") || "x")[1 + i].map(v => Math.round(v).toString(16).padStart(2, "0")).join("")).join("");
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) put(x, y, base[Math.max(0, Math.min(2, Math.floor(stone(x, y) * 3)))]);
    for (let i = 0; i < 6; i++) { const [x, y] = [2 + Math.floor(rough(i, 1, salt) * 11), 2 + Math.floor(rough(i, 2, salt) * 11)]; line([[x, y], [x + 1, y + 1]], unhex(gem.slice(6))); line([[x + 1, y], [x, y + 1], [x + 2, y]], unhex(gem.slice(0, 6))); }
  } else if (is(/planks$|_plank|crate|composter_side|barrel|^note_block|jukebox_side|crafting_table|cartography|fletching|loom|lectern|beehive|daylight_detector_side|board|scaffolding/)) { planks(); if (is(/barrel_(top|bottom)|_top$|crafting|cartography|fletching|loom|jukebox|note/)) for (let i = 0; i < S; i++) line([[i, 0], [i, 15], [0, i], [15, i]], mix(0.1)); if (is(/crafting_table_top/)) for (let i = 2; i < 14; i++) line([[i, 5], [i, 10], [5, i], [10, i]], mix(0)); } else if (is(/(brick|bricks)$|_brick_/)) bricks(8, is(/stone|deepslate|blackstone|prismarine|tuff|quartz|end_stone|mud/) ? 8 : 4);
  else if (is(/tiles$/)) bricks(8, 8);
  else if (is(/^(cobble|mossy_cobble)|cobblestone|cobbled|_cobble/)) { cobble(); if (is(/mossy/)) for (let i = 0; i < 70; i++) { const [x, y] = [Math.floor(rough(i, 1, salt) * 16), Math.floor(rough(i, 2, salt) * 16)]; if (cloud(x, y, 8, 5) > 0.45) put(x, y, [[78, 100, 50], [96, 122, 62], [64, 84, 42]][i % 3]); } } else if (is(/^(mossy_)?stone_bricks/)) bricks(8, 8);
  else if (is(/wool$|carpet|cloth/)) fill((x, y) => 0.5 + ((x + y) % 4 < 2 ? 0.14 : -0.14) + (noise(x, y) - 0.5) * 0.4);
  else if (is(/glazed_terracotta$/)) { const other = paletteOf(["white", "yellow", "light_blue", "orange"][salt % 4] + "_concrete"); fill((x, y) => { const [a, b] = [x < 8 ? x : 15 - x, y < 8 ? y : 15 - y]; const d = a + b; return d === 7 || d === 3 ? other[1] : a === b ? palette[2] : d < 3 ? palette[0] : palette[1]; }); } else if (is(/concrete$|terracotta$|^smooth_stone$|quartz|^snow$|mushroom_block|shulker|wax/)) { const quiet = is(/concrete$/) ? 0.12 : 0.4; fill((x, y) => 0.5 + (noise(x, y) - 0.5) * quiet + (cloud(x, y, 8) - 0.5) * quiet); if (is(/^smooth_stone|chiseled|quartz_block_top|quartz_pillar/)) for (let i = 0; i < S; i++) line([[i, 15], [15, i]], mix(0.05)); } else if (is(/cut_copper|copper_grate|copper_bulb|polished|smooth_basalt|dark_prismarine|chiseled|cut_|purpur|_pillar/)) { const half = is(/cut_copper|dark_prismarine|purpur_block/); framed((x, y) => half && (x === 7 || y === 7) ? 0.12 : half && (x === 8 || y === 8 || x === 1 || y === 1) ? 0.8 : 0.52 + (stone(x, y) - 0.5) * 0.6, 0.12); if (is(/chiseled/)) for (let i = 4; i < 12; i++) line([[i, 4], [i, 11], [4, i], [11, i]], mix(0.1)); } else if (is(/(iron|gold|diamond|emerald|netherite|lapis|redstone|copper|steel|brass|tin|silver|metal)_block$|^(exposed|weathered|oxidized)_copper$|casing|machine|tank/)) metal();
  else if (is(/hay_block_side/)) fill((x, y) => y === 4 || y === 11 ? [150, 60, 36] : 0.5 + (rough(x, Math.floor(y / 4), salt) - 0.5) * 0.9);
  else if (is(/(furnace|smoker|dispenser|dropper|observer|piston_side|piston_bottom|hopper|cauldron|anvil|stonecutter|grindstone|smithing)/)) { framed((x, y) => 0.5 + (stone(x, y) - 0.5) * 0.7, 0.2); if (is(/front/)) for (let y = 8; y < 14; y++) for (let x = 3; x < 13; x++) put(x, y, is(/_on$/) ? [255, 130 + (y - 8) * 18, 40] : [30, 28, 28]); } else if (is(/sea_lantern|glowstone|shroomlight|froglight|redstone_lamp|beacon|lamp/)) { const at = cells(8); fill((x, y) => { const [a, b] = at(x, y); return b - a < 1.2 ? 0.2 : 0.7 + (noise(x, y) - 0.5) * 0.4; }); } else if (is(/sand$|sandstone|concrete_powder|gravel|dirt|farmland|mud|clay|soul_|snow|dust/)) { const layered = is(/sandstone$/); fill((x, y) => 0.5 + (noise(x, y) - 0.5) * (is(/gravel|dirt/) ? 0.95 : 0.55) + (cloud(x, y, 4) - 0.5) * 0.3 + (layered ? (y === 2 || y === 7 || y === 13 ? -0.4 : y < 2 ? 0.15 : 0) : 0) + (is(/^farmland/) && x % 4 === 0 ? -0.35 : 0)); } else if (is(/^deepslate$|deepslate_side/)) fill((x, y) => 0.5 + (rough(Math.floor((x + y * 3) / 5), y, salt) - 0.5) * 0.7 + (noise(x, y) - 0.5) * 0.2);
  else if (is(/cake|pumpkin|melon|cactus/)) { fill((x, y) => 0.5 + (x % 4 === 0 ? -0.3 : 0) + (noise(x, y) - 0.5) * 0.35); if (is(/carved|jack/)) { const face = is(/jack/) ? [255, 214, 90] : [60, 34, 12]; for (const [x, y] of [[3, 5], [4, 5], [4, 4], [5, 5], [10, 5], [11, 5], [11, 4], [12, 5], [7, 8], [8, 8], [3, 10], [4, 11], [5, 11], [6, 12], [7, 12], [8, 12], [9, 12], [10, 11], [11, 11], [12, 10]]) line([[x, y], [x, y + 1]], face); } } else if (is(/spawner|grate/)) fill((x, y) => x % 4 === 0 || y % 4 === 0 ? 0.6 : null);
  else fill((x, y) => stone(x, y));

  return out;
}

// Packs, mods, and game files

async function openPacks(files) {
  const report = [];
  for (const file of files) {
    let zip;
    try { zip = await Zip.open(file); } catch { report.push({ name: file.name, bad: true }); continue; }
    const pack = { name: file.name, zip, root: "", textures: new Map(), states: new Map(), models: new Map() };
    for (const path of zip.names()) {
      const m = path.match(/^(.*?)assets\/([^/]+)\/(textures|blockstates|models)\/(.+)\.(png|json)$/);
      if (!m) continue;
      const [, , space, kind, rest, type] = m;
      if (kind === "textures" && type === "png") pack.textures.set(`${space}:${rest}`, path);
      else if (kind === "blockstates" && type === "json") pack.states.set(`${space}:${rest}`, path);
      else if (kind === "models" && type === "json") pack.models.set(`${space}:${rest}`, path);
    }
    if (!pack.textures.size && !pack.states.size) { report.push({ name: file.name, empty: true }); continue; }
    packs.push(pack);
    report.push({ name: file.name, textures: [...pack.textures.keys()].filter(key => /:blocks?\//.test(key)).length, game: pack.states.has("minecraft:stone") });
  }
  cache.clear();
  return report;
}

// Names from before 1.13, for older packs
function oldNames(name) {
  const wood = name.match(/^(oak|spruce|birch|jungle|acacia|dark_oak)_(planks|log|log_top|leaves)$/);
  if (wood) { const kind = wood[1] === "dark_oak" ? "big_oak" : wood[1]; return [{ planks: `planks_${kind}`, log: `log_${kind}`, log_top: `log_${kind}_top`, leaves: `leaves_${kind}` }[wood[2]]]; }
  const dyed = name.match(/^(.+)_(wool|stained_glass|terracotta|concrete|concrete_powder)$/);
  if (dyed) { const colour = dyed[1] === "light_gray" ? "silver" : dyed[1]; return [{ wool: `wool_colored_${colour}`, stained_glass: `glass_${colour}`, terracotta: `hardened_clay_stained_${colour}`, concrete: `concrete_${colour}`, concrete_powder: `concrete_powder_${colour}` }[dyed[2]]]; }
  return { grass_block_top: ["grass_top"], grass_block_snow: ["grass_side_snowed"], stone_bricks: ["stonebrick"], mossy_stone_bricks: ["stonebrick_mossy"], bricks: ["brick"], andesite: ["stone_andesite"], diorite: ["stone_diorite"], granite: ["stone_granite"], short_grass: ["tallgrass", "grass"], dirt_path_top: ["grass_path_top"], dirt_path_side: ["grass_path_side"], mossy_cobblestone: ["cobblestone_mossy"], poppy: ["flower_rose"], dandelion: ["flower_dandelion"], iron_chain: ["chain"], lily_pad: ["waterlily"], torch: ["torch_on"], terracotta: ["hardened_clay"], farmland: ["farmland_dry"], farmland_moist: ["farmland_wet"], snow: ["snow"], sandstone: ["sandstone_normal"], cobweb: ["web"] }[name] || [];
}

function findTexture(name) {
  const colon = name.indexOf(":");
  const space = colon < 0 ? "minecraft" : name.slice(0, colon);
  const rest = name.slice(colon + 1);
  const tries = rest.includes("/") ? [rest] : [`block/${rest}`, ...[rest, ...(colon < 0 ? oldNames(rest) : [])].map(other => `blocks/${other}`), ...(colon < 0 ? oldNames(rest).map(other => `block/${other}`) : [])];
  for (let i = packs.length - 1; i >= 0; i--) for (const path of tries) {
    const found = packs[i].textures.get(`${space}:${path}`);
    if (found) return { zip: packs[i].zip, path: found };
  }
  return null;
}

async function loadPicture({ zip, path }, size) {
  const picture = await createImageBitmap(new Blob([await zip.read(path)], { type: "image/png" }));
  const canvas = new OffscreenCanvas(size, size);
  const draw = canvas.getContext("2d", { willReadFrequently: true });
  // Moving textures are tall strips. Use the first frame.
  const edge = Math.min(picture.width, picture.height);
  draw.imageSmoothingEnabled = picture.width > size;
  draw.imageSmoothingQuality = "high";
  draw.drawImage(picture, 0, 0, edge, edge, 0, 0, size, size);
  return { data: draw.getImageData(0, 0, size, size).data, wide: edge };
}

function grown(data, size) {
  if (size === S) return data;
  const out = new Uint8ClampedArray(size * size * 4);
  const from = new Uint32Array(data.buffer);
  const to = new Uint32Array(out.buffer);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) to[y * size + x] = from[Math.floor(y * S / size) * S + Math.floor(x * S / size)];
  return out;
}

async function makeTexture(name, size) {
  let data;
  try {
    if (name === "gx_grass_side") {
      const [side, cover] = [findTexture("grass_block_side"), findTexture("grass_block_side_overlay")];
      if (side && cover) {
        data = (await loadPicture(side, size)).data;
        const over = (await loadPicture(cover, size)).data;
        for (let i = 0; i < data.length; i += 4) { if (over[i + 3] > 100) { data[i] = over[i]; data[i + 1] = over[i + 1]; data[i + 2] = over[i + 2]; data[i + 3] = 110; } else data[i + 3] = 255; }
      }
    } else {
      const found = findTexture(name);
      if (found) data = (await loadPicture(found, size)).data;
    }
  } catch { data = null; }
  if (!data) { try { data = grown(paint(name), size); } catch { data = grown(paint("stone"), size); } }

  // The average fills the see-through spots, so edges don't turn dark from far away
  let [r, g, b, n] = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  const mean = n ? [r / n, g / n, b / n].map(Math.round) : [128, 128, 128];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) { data[i] = mean[0]; data[i + 1] = mean[1]; data[i + 2] = mean[2]; }
  return { data, mean };
}

// The size most textures in the newest pack use
async function measure() {
  for (let i = packs.length - 1; i >= 0; i--) {
    for (const name of ["stone", "oak_planks", "dirt", "cobblestone"]) {
      const path = packs[i].textures.get(`minecraft:block/${name}`) || packs[i].textures.get(`minecraft:blocks/${name}`) || (name === "oak_planks" && packs[i].textures.get("minecraft:blocks/planks_oak"));
      if (!path) continue;
      const picture = await createImageBitmap(new Blob([await packs[i].zip.read(path)]));
      return picture.width;
    }
  }
  return 16;
}

// Model files

const cache = new Map();

async function readJson(kind, name) {
  const key = `${kind}|${name}`;
  if (cache.has(key)) return cache.get(key);
  let found = null;
  for (let i = packs.length - 1; i >= 0 && !found; i--) {
    const path = packs[i][kind].get(name);
    if (!path) continue;
    try { found = JSON.parse((await packs[i].zip.text(path)).replace(/^\s*\/\/.*$/gm, "")); } catch { /* try the next pack */ }
  }
  cache.set(key, found);
  return found;
}

const spaced = name => name.includes(":") ? name : `minecraft:${name}`;
const whole = looks => ({ elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: looks }] });
const six = (down, up, north, south, west, east) => whole({ down: { texture: down, cullface: "down" }, up: { texture: up }, north: { texture: north }, south: { texture: south }, west: { texture: west }, east: { texture: east } });

// Stand-ins for the game's shared models, for when only a mod was added
const SHARED = {
  cube: six("#down", "#up", "#north", "#south", "#west", "#east"), cube_all: six("#all", "#all", "#all", "#all", "#all", "#all"), leaves: six("#all", "#all", "#all", "#all", "#all", "#all"),
  cube_column: six("#end", "#end", "#side", "#side", "#side", "#side"), cube_column_horizontal: six("#end", "#end", "#side", "#side", "#side", "#side"), cube_bottom_top: six("#bottom", "#top", "#side", "#side", "#side", "#side"),
  cube_top: six("#side", "#top", "#side", "#side", "#side", "#side"), orientable: six("#top", "#top", "#front", "#side", "#side", "#side"), orientable_with_bottom: six("#bottom", "#top", "#front", "#side", "#side", "#side"),
  orientable_vertical: six("#side", "#front", "#side", "#side", "#side", "#side"), cube_mirrored_all: six("#all", "#all", "#all", "#all", "#all", "#all"),
  slab: { elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: { down: { texture: "#bottom" }, up: { texture: "#top" }, north: { texture: "#side" }, south: { texture: "#side" }, west: { texture: "#side" }, east: { texture: "#side" } } }] },
  slab_top: { elements: [{ from: [0, 8, 0], to: [16, 16, 16], faces: { down: { texture: "#bottom" }, up: { texture: "#top" }, north: { texture: "#side" }, south: { texture: "#side" }, west: { texture: "#side" }, east: { texture: "#side" } } }] }
};
const CROSSED = { elements: [45, -45].map(angle => ({ from: [0.8, 0, 8], to: [15.2, 16, 8], rotation: { origin: [8, 8, 8], axis: "y", angle, rescale: true }, faces: { north: { texture: "#cross", uv: [0, 0, 16, 16] }, south: { texture: "#cross", uv: [0, 0, 16, 16] } } })) };
SHARED.cross = SHARED.tinted_cross = CROSSED;

async function readModel(name) {
  const textures = {};
  let elements = null;
  let depth = 0;
  let next = spaced(name);
  while (next && depth++ < 20) {
    const model = await readJson("models", next) || SHARED[next.replace(/^minecraft:(block\/)?/, "")];
    if (!model) break;
    if (model.elements && !elements) elements = model.elements;
    for (const [key, value] of Object.entries(model.textures || {})) textures[key] ??= value?.sprite || value;
    if (!elements && model.loader && model.model?.parent) next = spaced(model.model.parent);
    else next = model.parent ? spaced(model.parent) : null;
  }
  if (!elements) return null;
  const real = text => { for (let i = 0; text && text[0] === "#" && i < 10; i++) text = textures[text.slice(1)]; return text ? spaced(text) : "minecraft:block/missing"; };
  return elements.map(part => ({
    from: part.from, to: part.to, rotation: part.rotation && { ...part.rotation, angle: part.rotation.angle || 0, axis: part.rotation.axis || "y", origin: part.rotation.origin || [8, 8, 8] }, shade: part.shade,
    faces: Object.fromEntries(Object.entries(part.faces || {}).map(([side, face]) => [side, { t: real(face.texture).replace(/^minecraft:block\//, ""), uv: face.uv, turn: (face.rotation || 0) / 90, tinted: face.tintindex !== undefined }]))
  }));
}

function fits(when, p) {
  if (!when) return true;
  if (when.OR) return when.OR.some(one => fits(one, p));
  if (when.AND) return when.AND.every(one => fits(one, p));
  return Object.entries(when).every(([key, value]) => String(value).split("|").includes(p[key]));
}

// { parts: [{ elements, x, y, lock }] } for a state, or null if no one added its files
async function modelFor({ space, name, p }) {
  const file = await readJson("states", `${space}:${name}`);
  if (!file) return null;
  let picks = [];
  if (file.variants) {
    let most = -1;
    for (const [key, value] of Object.entries(file.variants)) {
      const pairs = key && key !== "normal" ? key.split(",") : [];
      if (pairs.length > most && pairs.every(pair => { const at = pair.indexOf("="); return p[pair.slice(0, at)] === pair.slice(at + 1); })) { most = pairs.length; picks = [value]; }
    }
    if (!picks.length) picks = Object.values(file.variants).slice(0, 1);
  } else if (Array.isArray(file.multipart)) picks = file.multipart.filter(part => fits(part.when, p)).map(part => part.apply);
  const parts = [];
  for (let pick of picks) {
    if (Array.isArray(pick)) pick = pick[0];
    if (!pick?.model) continue;
    const elements = await readModel(pick.model) || (/^[^/]+$/.test(pick.model.replace(/^.*:/, "")) ? await readModel(pick.model.replace(/^(.*:)?/, "$1block/")) : null);
    if (elements) parts.push({ elements, x: pick.x || 0, y: pick.y || 0, lock: Boolean(pick.uvlock) });
  }
  return parts.length ? { parts } : null;
}

onmessage = async ({ data }) => {
  const { id } = data;
  try {
    if (data.forget) { packs.length = 0; cache.clear(); postMessage({ id, result: true }); } else if (data.packs) postMessage({ id, result: { report: await openPacks(data.packs), size: best = await measure(), game: packs.some(pack => pack.states.has("minecraft:stone")), spaces: [...new Set(packs.flatMap(pack => [...pack.states.keys()].map(key => key.split(":")[0])))] } });
    else if (data.textures) {
      const made = [];
      for (const name of data.textures) made.push(await makeTexture(name, data.size));
      postMessage({ id, result: made }, made.map(one => one.data.buffer));
    } else if (data.models) postMessage({ id, result: await Promise.all(data.models.map(modelFor)) });
  } catch (error) {
    postMessage({ id, error: String(error?.message || error) });
  }
};
