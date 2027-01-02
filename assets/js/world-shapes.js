// What a block looks like, from its name and state. Runs in world-build.js.
// Parts use the same layout as the game's model files: boxes from 0 to 16, with a texture for each face.

const SIDES = ["down", "up", "north", "south", "west", "east"];
const FACING = { north: 0, east: 1, south: 2, west: 3 };
const FLAT = { up: 1, down: 0, north: 2, south: 3, west: 4, east: 5 };
const OPPOSITE = [1, 0, 3, 2, 5, 4];
const DYES = "white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black";
const WOODS = "oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak|bamboo|crimson|warped";
const has = name => TEXTURE_COLOURS[name] !== undefined;
const first = (...names) => names.find(has);

// A box. "look" is one texture, or textures by face with "all" and "side" for the rest.
function box(x0, y0, z0, x1, y1, z1, look, more) {
  const faces = {};
  for (const side of SIDES) {
    const own = typeof look === "string" ? look : look[side] ?? (side === "up" || side === "down" ? look.end : look.side) ?? look.all;
    if (own) faces[side] = typeof own === "string" ? { t: own } : { ...own };
  }
  return { from: [x0, y0, z0], to: [x1, y1, z1], faces, ...more };
}

// Quarter turns clockwise, seen from above
function turned(parts, turns) {
  turns &= 3;
  if (!turns) return parts;
  const way = { north: "east", east: "south", south: "west", west: "north" };
  return parts.map(part => {
    let { from, to, faces, planes, ...rest } = part;
    for (let i = 0; i < turns; i++) {
      if (planes) { planes = planes.map(plane => ({ ...plane, at: plane.at.map(([x, y, z]) => [16 - z, y, x]) })); continue; }
      [from, to] = [[16 - to[2], from[1], from[0]], [16 - from[2], to[1], to[0]]];
      faces = Object.fromEntries(Object.entries(faces).map(([side, face]) => [way[side] || side, face]));
    }
    return planes ? { planes, ...rest } : { from, to, faces, ...rest };
  });
}

// Top to bottom
function flipped(parts) {
  return parts.map(({ from, to, faces, ...rest }) => {
    const { up, down, ...sides } = faces;
    return { from: [from[0], 16 - to[1], from[2]], to: [to[0], 16 - from[1], to[2]], faces: { ...sides, ...(down && { up: down }), ...(up && { down: up }) }, ...rest };
  });
}

// Two crossed sheets, for flowers and grass
function cross(t, tint, low = 0, high = 16, half = 7.2) {
  const [a, b] = [8 - half, 8 + half];
  return [{ planes: [
    { at: [[a, high, a], [a, low, a], [b, low, b], [b, high, b]], t, tint },
    { at: [[a, high, b], [a, low, b], [b, low, a], [b, high, a]], t, tint }
  ] }];
}

// One sheet against a side
function sheet(side, t, tint, off = 0.4) {
  const faces = { [side]: { t, tint }, [SIDES[OPPOSITE[FLAT[side]]]]: { t, tint } };
  const [from, to] = [[0, 0, 0], [16, 16, 16]];
  const axis = { up: 1, down: 1, north: 2, south: 2, west: 0, east: 0 }[side];
  from[axis] = to[axis] = ["up", "south", "east"].includes(side) ? 16 - off : off;
  return { from, to, faces, thin: true };
}

let modded = false; // true while working on a block from a mod

// The full texture name for a block that is made of another, such as stairs
function madeOf(name) {
  name = name.replace(/^waxed_/, "").replace(/_copper_block$/, "_copper");
  const own = {
    brick: "bricks", nether_brick: "nether_bricks", red_nether_brick: "red_nether_bricks", quartz: "quartz_block_side", smooth_quartz: "quartz_block_bottom",
    smooth_sandstone: "sandstone_top", smooth_red_sandstone: "red_sandstone_top", purpur: "purpur_block", petrified_oak: "oak_planks", bamboo_mosaic: "bamboo_mosaic",
    light_weighted: "gold_block", heavy_weighted: "iron_block", stone: "stone", resin_brick: "resin_bricks", snow_block: "snow", infested_stone: "stone"
  }[name];
  const known = own || first(name, `${name}s`, `${name}_planks`, `${name}_block`, `${name}_side`, `${name}_block_side`);
  if (known || !modded) return known || name;
  // Mod pieces with no stone or metal in the name are nearly always wood
  return /stone|brick|rock|tile|slate|marble|polished|cobble|concrete|sand|copper|iron|steel|brass|metal|quartz|basalt|andesite|granite|diorite|roof|glass|mud|prismarine|plaster|chalk|argillite|planks|clay|wool|block/.test(name) ? name : `${name}_planks`;
}

const endsOf = base => ({ up: first(`${base}_top`) || base, down: first(`${base}_bottom`, `${base}_top`) || base, side: base });

function cube(look) { return [box(0, 0, 0, 16, 16, 16, look)]; }

// Each rule takes the block's state and returns { parts, turn, ... }.
// see: light and sight pass through. clear: drawn see-through. hide: nothing to draw.
function shapeOf(name, p, vanilla) {
  const facing = FACING[p.facing] ?? 0;
  const on = key => p[key] === "true";
  let m;

  // Nothing there
  if (/^(air|cave_air|void_air|light|barrier|structure_void|moving_piston|bubble_column|end_gateway)$/.test(name) || !vanilla && /invisible|(^|_)air$|light_source|phantom_light/.test(name)) return { hide: true };
  if (name === "water" || name === "flowing_water") return { hide: true, water: Number(p.level || 0) };
  if (name === "lava" || name === "flowing_lava") return { lava: Number(p.level || 0), hide: true, glow: 15 };

  // Plants
  if ((m = name.match(/^potted_(.+)$/))) {
    const plant = { azalea_bush: "azalea_plant", flowering_azalea_bush: "flowering_azalea_side", bamboo: "bamboo_stage0", cactus: "cactus_side", fern: "fern" }[m[1]] || m[1];
    return { parts: [...pot(), ...cross(plant, plant === "fern" ? "grass" : 0, 5, 16, 5.4)], see: true };
  }
  if (/_leaves$/.test(name) || !vanilla && /leaves/.test(name) && !/carpet|pile|wall|slab|stairs|hedge/.test(name)) {
    const t = name;
    const tint = { azalea_leaves: 0, flowering_azalea_leaves: 0, cherry_leaves: 0, pale_oak_leaves: 0, birch_leaves: "#80a755", spruce_leaves: "#619961" }[name] ?? (vanilla ? "foliage" : 0);
    return { parts: cube({ all: { t, tint } }), see: true, leaf: true, filter: 1 };
  }
  if ((m = name.match(/^(grass|short_grass|fern|dead_bush|seagrass|tall_seagrass|tall_grass|large_fern|bush|firefly_bush|short_dry_grass|tall_dry_grass|kelp|kelp_plant|sugar_cane|cave_vines|cave_vines_plant|weeping_vines|weeping_vines_plant|twisting_vines|twisting_vines_plant|nether_sprouts|crimson_roots|warped_roots|crimson_fungus|warped_fungus|brown_mushroom|red_mushroom|cobweb|hanging_roots|sweet_berry_bush|rose_bush|peony|lilac|sunflower|pitcher_plant|small_dripleaf|mangrove_propagule|cactus_flower|pale_hanging_moss|dandelion|poppy|blue_orchid|allium|azure_bluet|(red|orange|white|pink)_tulip|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower|open_eyeblossom|closed_eyeblossom|golden_dandelion|.*_sapling|.*_coral|.*_coral_fan|bamboo_sapling)$/))) {
    const upper = p.half === "upper";
    let t = name.replace(/^grass$/, "short_grass");
    if (has(`${name}_top`) && has(`${name}_bottom`)) t = `${name}_${upper ? "top" : "bottom"}`;
    if (name === "sunflower") t = upper ? "sunflower_front" : "sunflower_bottom";
    if (name === "sweet_berry_bush") t = `sweet_berry_bush_stage${p.age || 3}`;
    if (name === "bamboo_sapling") t = "bamboo_stage0";
    if (name === "small_dripleaf") t = `small_dripleaf_${upper ? "top" : "stem_bottom"}`;
    if (name === "pitcher_plant") t = `pitcher_crop_${upper ? "top" : "bottom"}_stage_4`;
    if (name === "tall_seagrass") t = `tall_seagrass_${upper ? "top" : "bottom"}`;
    if (/^cave_vines/.test(name) && on("berries")) t += "_lit";
    if (name === "pale_hanging_moss" && on("tip")) t += "_tip";
    const tint = /^(grass|short_grass|fern|tall_grass|large_fern|sugar_cane|bush)$/.test(name) ? "grass" : 0;
    return { parts: cross(t, tint), see: true, loose: true, wet: /^(tall_)?seagrass$|^kelp/.test(name), glow: on("berries") ? 14 : name === "firefly_bush" ? 2 : 0 };
  }
  if ((m = name.match(/^(.*_coral)_wall_fan$/))) return { parts: turned([box(0, 2, 8, 16, 2, 16, { up: `${m[1]}_fan`, down: `${m[1]}_fan` }, { thin: true })], facing), see: true, loose: true };
  if ((m = name.match(/^(wheat|carrots|potatoes|beetroots|nether_wart|torchflower_crop|pitcher_crop)$/))) {
    const age = Number(p.age || 0);
    const t = { wheat: `wheat_stage${age}`, carrots: `carrots_stage${[0, 0, 1, 1, 2, 2, 2, 3][age]}`, potatoes: `potatoes_stage${[0, 0, 1, 1, 2, 2, 2, 3][age]}`, beetroots: `beetroots_stage${age}`, nether_wart: `nether_wart_stage${[0, 1, 1, 2][age]}`, torchflower_crop: `torchflower_crop_stage${Math.min(1, age)}`, pitcher_crop: p.half === "upper" ? `pitcher_crop_top_stage_${Math.max(3, age)}` : `pitcher_crop_bottom_stage_${Math.max(1, age)}` }[name];
    const row = (x0, z0, x1, z1) => ({ at: [[x0, 15, z0], [x0, -1, z0], [x1, -1, z1], [x1, 15, z1]], t });
    return { parts: [{ planes: [row(4, 0, 4, 16), row(12, 0, 12, 16), row(0, 4, 16, 4), row(0, 12, 16, 12)] }], see: true, loose: true };
  }
  if (/^(attached_)?(melon|pumpkin)_stem$/.test(name)) return { parts: cross(name.replace("attached_", ""), "#9ac23c", -1, 2 * Number(p.age || 7) + 1), see: true, loose: true };
  if (name === "flower_pot") return { parts: pot(), see: true };
  if (/^(pink_petals|wildflowers|leaf_litter)$/.test(name)) {
    const count = Number(p.flower_amount || p.segment_amount || 4);
    const parts = [[0, 0], [0, 8], [8, 8], [8, 0]].slice(0, count).map(([x, z]) => box(x, name === "leaf_litter" ? 0.3 : 2.5, z, x + 8, name === "leaf_litter" ? 0.3 : 2.5, z + 8, { up: { t: name, tint: name === "leaf_litter" ? "#a17b4a" : 0 }, down: { t: name } }, { thin: true }));
    return { parts: turned(parts, facing), see: true, loose: true };
  }
  if (name === "lily_pad") return { parts: [box(0, 0.3, 0, 16, 0.3, 16, { up: { t: "lily_pad", tint: "#208030" }, down: { t: "lily_pad", tint: "#208030" } }, { thin: true })], see: true, loose: true };
  if (name === "cactus") return { parts: [box(1, 0, 1, 15, 16, 15, { up: "cactus_top", down: "cactus_bottom", side: "cactus_side" })], see: true };
  if (name === "bamboo") {
    const parts = [box(6.5, 0, 6.5, 9.5, 16, 9.5, { all: "bamboo_stalk" })];
    if (p.leaves && p.leaves !== "none") parts.push(...cross(`bamboo_${p.leaves}_leaves`));
    return { parts, see: true };
  }
  if (/^(flowering_)?azalea$/.test(name)) {
    const t = name === "azalea" ? "azalea" : "flowering_azalea";
    return { parts: [box(0, 15.9, 0, 16, 16, 16, { up: `${t}_top`, down: `${t}_top` }), box(0, 5, 0, 16, 16, 16, { side: `${t}_side` }, { thin: true }), ...cross("azalea_plant")], see: true };
  }
  if (name === "big_dripleaf" || name === "big_dripleaf_stem") {
    const parts = cross("big_dripleaf_stem", 0, 0, name === "big_dripleaf" ? 14 : 16, 3);
    if (name === "big_dripleaf") parts.push(box(0, p.tilt === "full" ? 6 : 15, 0, 16, p.tilt === "full" ? 6 : 15, 16, { up: "big_dripleaf_top", down: "big_dripleaf_top" }, { thin: true }));
    return { parts: turned(parts, facing), see: true };
  }
  if (name === "spore_blossom") return { parts: [box(1, 15.9, 1, 15, 15.9, 15, { down: "spore_blossom_base", up: "spore_blossom_base" }, { thin: true }), ...cross("spore_blossom", 0, 9, 16, 7)], see: true };
  if (name === "sea_pickle") {
    const spots = [[6, 6], [3, 10], [10, 9], [10, 3]].slice(0, Number(p.pickles || 1));
    return { parts: spots.map(([x, z], i) => box(x, 0, z, x + 4, 6 - i % 2, z + 4, "sea_pickle")), see: true, glow: p.waterlogged === "false" ? 0 : 3 + 3 * spots.length };
  }
  if (name === "turtle_egg" || name === "sniffer_egg" || name === "frogspawn") {
    if (name === "sniffer_egg") return { parts: [box(1, 0, 2, 15, 16, 14, { up: "sniffer_egg_not_cracked_top", down: "sniffer_egg_not_cracked_bottom", side: "sniffer_egg_not_cracked_north" })], see: true };
    if (name === "frogspawn") return { parts: [box(0, 0.3, 0, 16, 0.3, 16, { up: "frogspawn", down: "frogspawn" }, { thin: true })], see: true };
    return { parts: [[5, 4, 4, 7], [1, 7, 3, 5], [11, 7, 3, 4], [6, 12, 3, 4]].slice(0, Number(p.eggs || 1)).map(([x, z, wide, tall]) => box(x, 0, z, x + wide, tall, z + wide, "turtle_egg")), see: true };
  }
  if (name === "chorus_plant" || name === "chorus_flower") {
    if (name === "chorus_flower") return { parts: [box(2, 2, 2, 14, 14, 14, p.age === "5" ? "chorus_flower_dead" : "chorus_flower")], see: true };
    const parts = [box(4, 4, 4, 12, 12, 12, "chorus_plant")];
    for (const side of SIDES) if (on(side)) parts.push(arm(side, 4, 12, 4, "chorus_plant"));
    return { parts, see: true };
  }
  if (name === "pointed_dripstone") {
    const t = `pointed_dripstone_${p.vertical_direction || "up"}_${p.thickness || "tip"}`;
    return { parts: cross(has(t) ? t : "pointed_dripstone_up_tip"), see: true };
  }
  if (/amethyst_(cluster|bud)$|^small_amethyst_bud$/.test(name)) {
    const glow = { amethyst_cluster: 5, large_amethyst_bud: 4, medium_amethyst_bud: 2 }[name] || 1;
    return { parts: cross(name), tip: p.facing || "up", see: true, glow };
  }

  // Flat against things
  if (/^(vine|glow_lichen|sculk_vein|resin_clump)$/.test(name)) {
    const tint = name === "vine" ? "foliage" : 0;
    const sides = SIDES.filter(on);
    return { parts: (sides.length ? sides : ["down"]).map(side => sheet(side, name, tint)), see: true, loose: true, glow: name === "glow_lichen" ? 7 : 0 };
  }
  if (name === "ladder") return { parts: turned([sheet("south", "ladder", 0, 0.8)], facing), see: true };
  if (/^(rail|powered_rail|detector_rail|activator_rail)$/.test(name)) {
    const shape = p.shape || "north_south";
    const t = name === "rail" && /^(south|north)_(east|west)$/.test(shape) ? "rail_corner" : on("powered") && has(`${name}_on`) ? `${name}_on` : name;
    if (/^ascending/.test(shape)) {
      const parts = [{ planes: [{ at: [[0, 17, 0], [0, 1, 16], [16, 1, 16], [16, 17, 0]], t }] }];
      return { parts: turned(parts, FACING[shape.slice(10)]), see: true, loose: true };
    }
    const turn = { east_west: 1, south_east: 0, south_west: 1, north_west: 2, north_east: 3 }[shape] || 0;
    return { parts: [box(0, 1, 0, 16, 1, 16, { up: { t, turn }, down: { t, turn } }, { thin: true })], see: true, loose: true };
  }
  if (name === "redstone_wire") {
    const power = Number(p.power || 0);
    const tint = `#${Math.round(90 + power * 11).toString(16).padStart(2, "0")}${power > 12 ? "20" : "00"}00`;
    const sides = ["north", "east", "south", "west"].filter(side => p[side] && p[side] !== "none");
    const parts = [box(5, 0.3, 5, 11, 0.3, 11, { up: { t: "redstone_dust_dot", tint } }, { thin: true })];
    for (const side of sides) parts.push(...turned([box(6, 0.3, 0, 10, 0.3, 8, { up: { t: "redstone_dust_line0", tint } }, { thin: true })], FACING[side]));
    return { parts, see: true, loose: true };
  }
  if (name === "tripwire_hook") return { parts: turned([box(6, 1, 14, 10, 9, 16, "oak_planks"), box(7.4, 5, 8, 8.8, 6.4, 14, "oak_planks")], facing), see: true };
  if (name === "tripwire") return { parts: [box(0, 1.5, 7.5, 16, 1.5, 8, { up: "tripwire" }, { thin: true })], see: true, loose: true };
  if (/^(repeater|comparator)$/.test(name)) {
    const lit = on("powered") ? "_on" : "";
    const torch = (x, z) => box(x, 2, z, x + 2, 7, z + 2, lit ? "redstone_torch" : "redstone_torch_off", { stick: true });
    const back = name === "repeater" ? [torch(7, 2), torch(7, 4 + 2 * Number(p.delay || 1))] : [torch(4, 11), torch(10, 11), torch(7, 2)];
    return { parts: turned([box(0, 0, 0, 16, 2, 16, { up: `${name}${lit}`, all: "smooth_stone" }), ...back], facing + 2), see: true };
  }

  // Building pieces
  if ((m = name.match(/^(.+)_stairs$/))) {
    const look = /sandstone$/.test(m[1]) && !/^smooth/.test(m[1]) ? endsOf(madeOf(m[1])) : madeOf(m[1]);
    const parts = [box(0, 0, 0, 16, 8, 16, look)];
    const shape = p.shape || "straight";
    if (shape === "outer_left") parts.push(box(0, 8, 0, 8, 16, 8, look));
    else if (shape === "outer_right") parts.push(box(8, 8, 0, 16, 16, 8, look));
    else parts.push(box(0, 8, 0, 16, 16, 8, look));
    if (shape === "inner_left") parts.push(box(0, 8, 8, 8, 16, 16, look));
    if (shape === "inner_right") parts.push(box(8, 8, 8, 16, 16, 16, look));
    return { parts: turned(p.half === "top" ? flipped(parts) : parts, facing), block: true };
  }
  if ((m = name.match(/^(.+)_slab$/))) {
    const base = madeOf(m[1]);
    const look = name === "smooth_stone_slab" ? { end: "smooth_stone", side: "smooth_stone_slab_side" } : /sandstone$/.test(m[1]) && !/^smooth/.test(m[1]) ? endsOf(base) : base;
    if (p.type === "double") return { parts: cube(look) };
    return { parts: [p.type === "top" ? box(0, 8, 0, 16, 16, 16, look) : box(0, 0, 0, 16, 8, 16, look)], block: true };
  }
  if ((m = name.match(/^(.+)_wall$/))) {
    const t = madeOf(m[1]);
    const parts = p.up === "false" ? [] : [box(4, 0, 4, 12, 16, 12, t)];
    for (const side of ["north", "east", "south", "west"]) {
      if (!p[side] || p[side] === "none" || p[side] === "false") continue;
      parts.push(...turned([box(5, 0, 0, 11, p[side] === "tall" ? 16 : 14, 8, t)], FACING[side]));
    }
    return { parts, see: true, joins: "wall" };
  }
  if ((m = name.match(/^(.+)_fence$/))) {
    const t = name === "nether_brick_fence" ? "nether_bricks" : first(name) || madeOf(m[1]);
    const parts = [box(6, 0, 6, 10, 16, 10, t)];
    for (const side of ["north", "east", "south", "west"]) if (on(side)) parts.push(...turned([box(7, 12, 0, 9, 15, 6, t), box(7, 6, 0, 9, 9, 6, t)], FACING[side]));
    return { parts, see: true, joins: "fence" };
  }
  if ((m = name.match(/^(.+)_fence_gate$/))) {
    const t = first(name) || madeOf(m[1]);
    const low = on("in_wall") ? -3 : 0;
    const parts = [box(0, 5 + low, 7, 2, 16 + low, 9, t), box(14, 5 + low, 7, 16, 16 + low, 9, t)];
    if (on("open")) for (const x of [0, 14]) parts.push(box(x, 6 + low, 9, x + 2, 9 + low, 15, t), box(x, 12 + low, 9, x + 2, 15 + low, 15, t), box(x, 9 + low, 13, x + 2, 12 + low, 15, t));
    else parts.push(box(2, 6 + low, 7, 14, 9 + low, 9, t), box(2, 12 + low, 7, 14, 15 + low, 9, t), box(6, 9 + low, 7, 10, 12 + low, 9, t));
    return { parts: turned(parts, facing + 2), see: true };
  }
  if (/_pane$|_bars$/.test(name)) {
    const bars = /_bars$/.test(name);
    const t = bars ? name.replace("waxed_", "") : name.replace(/_pane$/, "");
    const edge = bars ? t : first(`${t}_pane_top`) || t;
    const sides = ["north", "east", "south", "west"].filter(on);
    const look = { end: edge, side: t };
    const parts = [box(7, 0, 7, 9, 16, 9, look)];
    for (const side of sides) parts.push(...turned([box(7, 0, 0, 9, 16, 7, { end: edge, east: t, west: t, north: edge })], FACING[side]));
    return { parts, see: true, clear: /stained/.test(name), joins: "pane" };
  }
  if (/_trapdoor$/.test(name)) {
    const t = name.replace("waxed_", "");
    if (on("open")) return { parts: turned([box(0, 0, 13, 16, 16, 16, t)], facing), see: true };
    return { parts: [p.half === "top" ? box(0, 13, 0, 16, 16, 16, t) : box(0, 0, 0, 16, 3, 16, t)], see: true };
  }
  if (/_door$/.test(name)) {
    const t = `${name.replace("waxed_", "")}_${p.half === "upper" ? "top" : "bottom"}`;
    const swing = on("open") ? (p.hinge === "right" ? 3 : 1) : 0;
    return { parts: turned([box(0, 0, 13, 16, 16, 16, { side: t, end: t })], facing + swing), see: true };
  }
  if ((m = name.match(/^(.+)_carpet$/)) || name === "moss_carpet") {
    const t = name === "moss_carpet" ? "moss_block" : name === "pale_moss_carpet" ? "pale_moss_carpet" : has(`${m[1]}_wool`) ? `${m[1]}_wool` : name;
    return { parts: [box(0, 0, 0, 16, 1, 16, t)], see: true };
  }
  if (name === "snow") {
    const tall = Number(p.layers || 1) * 2;
    return { parts: [box(0, 0, 0, 16, tall, 16, "snow")], see: tall < 16, filter: 0 };
  }
  if ((m = name.match(/^(.+)_button$/))) {
    const t = madeOf(m[1]);
    const deep = on("powered") ? 1 : 2;
    const parts = p.face === "floor" ? [box(5, 0, 6, 11, deep, 10, t)] : p.face === "ceiling" ? [box(5, 16 - deep, 6, 11, 16, 10, t)] : [box(5, 6, 16 - deep, 11, 10, 16, t)];
    return { parts: turned(parts, facing), see: true };
  }
  if ((m = name.match(/^(.+)_pressure_plate$/))) return { parts: [box(1, 0, 1, 15, on("powered") || Number(p.power) > 0 ? 0.5 : 1, 15, madeOf(m[1]))], see: true };
  if (name === "lever") {
    const parts = [box(5, 0, 4, 11, 3, 12, "cobblestone"), box(7, 1, 7, 9, 11, 9, "lever", { rotation: { origin: [8, 1, 8], axis: "x", angle: on("powered") ? -45 : 45 } })];
    if (p.face === "floor") return { parts, look: p.facing || "north", see: true };
    if (p.face === "ceiling") return { parts: turned(flipped([parts[0]]), facing), see: true };
    return { parts: turned([box(5, 4, 13, 11, 12, 16, "cobblestone"), box(7, 7, 5, 9, 9, 13, "lever")], facing), see: true };
  }
  if ((m = name.match(/^(.*?)(wall_)?(hanging_)?sign$/)) && name !== "sign_post") {
    const wood = name.replace(/_(wall_)?(hanging_)?sign$/, "");
    const t = has(`${wood}_planks`) ? `${wood}_planks` : "oak_planks";
    const hanging = /hanging_sign$/.test(name);
    const turn = p.rotation !== undefined ? Number(p.rotation) / 4 : facing;
    if (/wall_hanging/.test(name)) return { parts: turned([box(0, 14, 6, 16, 16, 10, t), box(1, 0, 7, 15, 10, 9, t), box(3, 10, 7.8, 4, 14, 8.2, "iron_chain"), box(12, 10, 7.8, 13, 14, 8.2, "iron_chain")], facing), see: true };
    if (hanging) return { parts: turned([box(1, 0, 7, 15, 10, 9, t), box(3, 10, 7.8, 4, 16, 8.2, "iron_chain"), box(12, 10, 7.8, 13, 16, 8.2, "iron_chain")], Math.round(turn)), see: true, spin: turn % 1 * 90 };
    if (/wall_sign$/.test(name)) return { parts: turned([box(0, 4.5, 14.2, 16, 12.5, 15.6, t)], facing), see: true };
    return { parts: turned([box(0, 9.3, 7.3, 16, 17.3, 8.7, t), box(7.3, 0, 7.3, 8.7, 9.3, 8.7, t)], Math.floor(turn)), see: true, spin: turn % 1 * 90 };
  }
  if ((m = name.match(new RegExp(`^(${DYES})_(wall_)?banner$`)))) {
    const t = `${m[1]}_wool`;
    if (m[2]) return { parts: turned([box(1.3, -14, 13.6, 14.7, 12.6, 14.4, t), box(1.3, 12.6, 13, 14.7, 14, 14.4, "oak_planks")], facing), see: true };
    const turn = Number(p.rotation || 0) / 4;
    return { parts: turned([box(7.3, 0, 7.3, 8.7, 28, 8.7, "oak_planks"), box(1.3, 28, 7.3, 14.7, 29.3, 8.7, "oak_planks"), box(1.3, 1, 8.8, 14.7, 28, 9.6, t)], Math.floor(turn) + 2), see: true, spin: turn % 1 * 90 };
  }
  if ((m = name.match(new RegExp(`^(${DYES})_bed$`)))) {
    const wool = `${m[1]}_wool`;
    const head = p.part === "head";
    const parts = [box(0, 3, 0, 16, 5, 16, "oak_planks"), head ? box(0, 5, 0, 16, 9, 9, "white_wool") : box(0, 5, 0, 16, 9, 9, wool), box(0, 5, 9, 16, 9, 16, wool)];
    const z = head ? 0 : 13;
    return { parts: turned([...parts, box(0, 0, z, 3, 3, z + 3, "oak_planks"), box(13, 0, z, 16, 3, z + 3, "oak_planks")], facing), see: true };
  }
  if (/(^|_)(ender_|trapped_|copper_)?chest$/.test(name)) {
    const t = /ender/.test(name) ? "gx_chest_ender" : /copper/.test(name) ? "gx_chest_copper" : "gx_chest";
    const [x0, x1] = [p.type === "right" ? 0 : 1, p.type === "left" ? 16 : 15];
    return { parts: turned([box(x0, 0, 1, x1, 10, 15, { side: `${t}_side`, end: `${t}_top` }), box(x0, 9.9, 1, x1, 14, 15, { side: `${t}_lid`, end: `${t}_top` }), ...(p.type && p.type !== "single" ? [] : [box(7, 7, 0, 9, 11, 1, "iron_block")])], facing), see: true, glow: /ender/.test(name) ? 7 : 0 };
  }
  if ((m = name.match(/^(.*?)_?(wall_)?(head|skull)$/)) && m[1] !== "piston") {
    const kind = { skeleton: "bone_block_side", wither_skeleton: "coal_block", zombie: "green_terracotta", creeper: "lime_terracotta", piglin: "pink_terracotta", dragon: "black_concrete", player: "brown_terracotta" }[m[1]] || "bone_block_side";
    if (m[2]) return { parts: turned([box(4, 4, 8, 12, 12, 16, kind)], facing), see: true };
    return { parts: [box(4, 0, 4, 12, 8, 12, kind)], see: true, spin: Number(p.rotation || 0) * 22.5 % 90 };
  }

  // Lights
  if ((m = name.match(/^(.*?)(wall_)?torch$/))) {
    const base = name.replace("wall_", "");
    const lit = p.lit !== "false";
    const t = base === "redstone_torch" && !lit ? "redstone_torch_off" : base;
    const stick = box(7, 0, 7, 9, 10, 9, t, { stick: true });
    const glow = !lit ? 0 : { redstone_torch: 7, soul_torch: 10 }[base] || 14;
    if (!m[2]) return { parts: [stick], see: true, loose: true, glow };
    return { parts: [{ ...stick, from: [7, 3.5, 15], to: [9, 13.5, 17], rotation: { origin: [8, 3.5, 16], axis: "x", angle: -22.5 } }], look: p.facing || "north", see: true, loose: true, glow };
  }
  if (/lantern$/.test(name) && !/^(sea_lantern|jack_o_lantern)$/.test(name)) {
    const up = on("hanging") ? 1 : 0;
    const t = name.replace("waxed_", "");
    const part = (x0, y0, z0, x1, y1, z1, uv) => box(x0, y0, z0, x1, y1, z1, { side: { t, uv }, end: { t, uv: [0, 9, 6, 15] } });
    const parts = [part(5, up, 5, 11, 7 + up, 11, [0, 2, 6, 9]), part(6, 7 + up, 6, 10, 9 + up, 10, [1, 0, 5, 2])];
    if (up) parts.push(box(7.3, 10, 7.3, 8.7, 16, 8.7, { side: first("iron_chain", "chain") }, { thin: true }));
    return { parts, see: true, glow: /^soul/.test(name) ? 10 : 15 };
  }
  if (/(^|_)candle(_cake)?$/.test(name)) {
    const glow = on("lit") ? 3 * Number(p.candles || 1) : 0;
    if (/_cake$/.test(name)) return { parts: [...cake(0), box(7, 8, 7, 9, 14, 9, { all: { t: name.replace("_cake", ""), uv: [0, 8, 2, 14] } })], see: true, glow };
    const spots = [[[7, 7, 6]], [[9, 6, 6], [5, 7, 5]], [[8, 9, 6], [5, 6, 5], [9, 5, 3]], [[9, 5, 6], [5, 5, 5], [8, 9, 5], [5, 9, 3]]][Number(p.candles || 1) - 1];
    return { parts: spots.map(([x, z, tall]) => box(x, 0, z, x + 2, tall, z + 2, { side: { t: on("lit") ? `${name}_lit` : name, uv: [0, 8, 2, 8 + tall] }, end: { t: name, uv: [0, 6, 2, 8] } })), see: true, loose: true, glow };
  }
  if (name === "end_rod" || name === "lightning_rod" || /_lightning_rod$/.test(name)) {
    const t = name.replace("waxed_", "");
    const parts = name === "end_rod" ? [box(6, 0, 6, 10, 1, 10, { all: { t, uv: [2, 2, 6, 6] } }), box(7, 1, 7, 9, 16, 9, { side: { t, uv: [0, 0, 2, 15] }, end: { t, uv: [2, 0, 4, 2] } })] : [box(6, 12, 6, 10, 16, 10, { all: { t, uv: [0, 0, 4, 4] } }), box(7, 0, 7, 9, 12, 9, { side: { t, uv: [0, 4, 2, 16] }, end: { t, uv: [0, 4, 2, 6] } })];
    return { parts, tip: p.facing || "up", see: true, glow: name === "end_rod" ? 14 : 0 };
  }
  if (name === "chain" || /_chain$/.test(name)) return { parts: [box(6.5, 0, 8, 9.5, 16, 8, { side: { t: first(name.replace("waxed_", ""), "iron_chain", "chain"), uv: [0, 0, 3, 16] } }, { thin: true }), box(8, 0, 6.5, 8, 16, 9.5, { side: { t: first(name.replace("waxed_", ""), "iron_chain", "chain"), uv: [3, 0, 6, 16] } }, { thin: true })], axis: p.axis || "y", see: true };
  if (/^(soul_)?campfire$/.test(name)) {
    const log = (x0, y0, z0, x1, y1, z1) => box(x0, y0, z0, x1, y1, z1, { all: "campfire_log" });
    const lit = p.lit !== "false";
    const parts = [log(1, 0, 0, 5, 4, 16), log(11, 0, 0, 15, 4, 16), log(0, 3, 1, 16, 7, 5), log(0, 3, 11, 16, 7, 15), box(5, 0, 0, 11, 1, 16, lit ? `${name}_log_lit` : "campfire_log")];
    if (lit) parts.push(...cross(`${name}_fire`, 0, 1, 17, 7));
    return { parts: turned(parts, facing), see: true, glow: lit ? (name === "campfire" ? 15 : 10) : 0 };
  }
  if (name === "fire" || name === "soul_fire") return { parts: [...cross(`${name}_0`, 0, 0, 20), sheet("north", `${name}_1`), sheet("south", `${name}_1`), sheet("west", `${name}_0`), sheet("east", `${name}_0`)], see: true, loose: true, glow: name === "fire" ? 15 : 10 };
  if (/^(redstone_lamp|.*copper_bulb)$/.test(name)) {
    let t = name.replace("waxed_", "");
    if (on("lit")) t += t === "redstone_lamp" ? "_on" : "_lit";
    if (on("powered") && has(`${t}_powered`)) t += "_powered";
    return { parts: cube(t), glow: on("lit") ? (/oxidized/.test(name) ? 4 : /weathered/.test(name) ? 8 : /exposed/.test(name) ? 12 : 15) : 0 };
  }

  // Odds and ends
  if (name === "farmland" || name === "dirt_path" || name === "grass_path") {
    const path = name !== "farmland";
    return { parts: [box(0, 0, 0, 16, 15, 16, path ? { up: "dirt_path_top", down: "dirt", side: "dirt_path_side" } : { up: p.moisture === "7" ? "farmland_moist" : "farmland", down: "dirt", side: "dirt" })], block: true };
  }
  if (/^(water_|lava_|powder_snow_)?cauldron$/.test(name)) {
    const wall = "cauldron_side";
    const parts = [box(0, 3, 0, 16, 16, 2, { all: wall, up: "cauldron_top" }), box(0, 3, 14, 16, 16, 16, { all: wall, up: "cauldron_top" }), box(0, 3, 2, 2, 16, 14, { all: wall, up: "cauldron_top" }), box(14, 3, 2, 16, 16, 14, { all: wall, up: "cauldron_top" }), box(2, 3, 2, 14, 4, 14, "cauldron_inner")];
    for (const x of [0, 12]) for (const z of [0, 12]) parts.push(box(x, 0, z, x + 4, 3, z + 4, wall));
    const fill = { water_cauldron: { t: "water_still", tint: "water" }, lava_cauldron: "lava_still", powder_snow_cauldron: "powder_snow" }[name];
    if (fill) parts.push(box(2, 6, 2, 14, name === "lava_cauldron" ? 15 : 6 + 3 * Number(p.level || 3), 14, { up: fill }));
    return { parts, see: true, glow: name === "lava_cauldron" ? 15 : 0 };
  }
  if (name === "composter") {
    const wall = { side: "composter_side", up: "composter_top", down: "composter_bottom" };
    return { parts: [box(0, 0, 0, 16, 16, 2, wall), box(0, 0, 14, 16, 16, 16, wall), box(0, 0, 2, 2, 16, 14, wall), box(14, 0, 2, 16, 16, 14, wall), box(2, 0, 2, 14, 1 + Math.min(14, Number(p.level || 0) * 2), 14, { up: Number(p.level) ? "composter_compost" : "composter_bottom" })], see: true };
  }
  if (name === "hopper") {
    const parts = [box(0, 10, 0, 16, 16, 2, "hopper_outside"), box(0, 10, 14, 16, 16, 16, "hopper_outside"), box(0, 10, 2, 2, 16, 14, "hopper_outside"), box(14, 10, 2, 16, 16, 14, "hopper_outside"), box(2, 10, 2, 14, 11, 14, "hopper_inside"), box(4, 4, 4, 12, 10, 12, "hopper_outside")];
    if (!p.facing || p.facing === "down") parts.push(box(6, 0, 6, 10, 4, 10, "hopper_outside"));
    else parts.push(...turned([box(6, 4, 0, 10, 8, 4, "hopper_outside")], facing));
    return { parts, see: true };
  }
  if (/anvil$/.test(name)) return { parts: turned([box(2, 0, 2, 14, 4, 14, "anvil"), box(4, 4, 3, 12, 5, 13, "anvil"), box(6, 5, 4, 10, 10, 12, "anvil"), box(3, 10, 0, 13, 16, 16, { up: `${name}_top`, all: "anvil" })], facing), see: true };
  if (name === "lectern") return { parts: [box(0, 0, 0, 16, 2, 16, { all: "lectern_base" }), box(4, 2, 4, 12, 15, 12, { side: "lectern_sides", north: "lectern_front" }), box(0, 12, 3, 16, 16, 16, { up: "lectern_top", down: "lectern_base", side: "lectern_sides" }, { rotation: { origin: [8, 8, 8], axis: "x", angle: -22.5 } })], look: p.facing || "north", see: true };
  if (name === "enchanting_table") return { parts: [box(0, 0, 0, 16, 12, 16, { up: "enchanting_table_top", down: "enchanting_table_bottom", side: "enchanting_table_side" }), box(4, 13.5, 3, 12, 15, 13, { up: "gx_book", all: "brown_wool" })], see: true, glow: 7 };
  if (name === "brewing_stand") return { parts: [box(7, 0, 7, 9, 14, 9, { all: { t: "brewing_stand", uv: [7, 2, 9, 16] } }), box(9, 0, 5, 15, 2, 11, "brewing_stand_base"), box(1, 0, 1, 7, 2, 7, "brewing_stand_base"), box(1, 0, 9, 7, 2, 15, "brewing_stand_base")], see: true, glow: 1 };
  if (name === "cake") return { parts: cake(Number(p.bites || 0)), see: true };
  if (name === "stonecutter") return { parts: turned([box(0, 0, 0, 16, 9, 16, { up: "stonecutter_top", down: "stonecutter_bottom", side: "stonecutter_side" }), box(1, 9, 8, 15, 16, 8, { north: "stonecutter_saw", south: "stonecutter_saw" }, { thin: true })], facing), see: true };
  if (name === "grindstone") {
    const parts = [box(4, 4, 2, 12, 16, 14, { side: "grindstone_side", end: "grindstone_round", north: "grindstone_round", south: "grindstone_round" }), box(2, 0, 6, 4, 13, 10, "dark_oak_log"), box(12, 0, 6, 14, 13, 10, "dark_oak_log")];
    return { parts: turned(p.face === "ceiling" ? flipped(parts) : parts, facing), see: true };
  }
  if (name === "bell") {
    const parts = [box(5, 6, 5, 11, 13, 11, "gx_bell"), box(4, 4, 4, 12, 6, 12, "gx_bell")];
    if (p.attachment === "floor") parts.push(box(2, 13, 7, 14, 15, 9, "dark_oak_planks"), box(0, 0, 6, 2, 16, 10, "stone"), box(14, 0, 6, 16, 16, 10, "stone"));
    else if (p.attachment === "ceiling") parts.push(box(7, 13, 7, 9, 16, 9, "dark_oak_planks"));
    else parts.push(box(7, 13, 0, 9, 15, p.attachment === "double_wall" ? 16 : 13, "dark_oak_planks"));
    return { parts: turned(parts, facing), see: true };
  }
  if (name === "scaffolding") {
    const parts = [box(0, 14, 0, 16, 16, 16, { up: "scaffolding_top", down: "scaffolding_top", side: "scaffolding_side" })];
    for (const x of [0, 14]) for (const z of [0, 14]) parts.push(box(x, 0, z, x + 2, 14, z + 2, "scaffolding_side"));
    return { parts, see: true };
  }
  if (name === "decorated_pot") return { parts: [box(1, 0, 1, 15, 16, 15, { side: "terracotta", end: "terracotta" }), box(5, 16, 5, 11, 17, 11, "terracotta"), box(4, 17, 4, 12, 20, 12, "terracotta")], see: true };
  if (name === "end_portal_frame") return { parts: turned([box(0, 0, 0, 16, 13, 16, { up: "end_portal_frame_top", down: "end_stone", side: "end_portal_frame_side" }), ...(on("eye") ? [box(4, 13, 4, 12, 16, 12, "end_portal_frame_eye")] : [])], facing), see: true, glow: 1 };
  if (name === "end_portal") return { parts: [box(0, 12, 0, 16, 12, 16, { up: "gx_end_sky", down: "gx_end_sky" }, { thin: true })], see: true, glow: 15 };
  if (name === "nether_portal") return { parts: turned([box(0, 0, 6, 16, 16, 10, { north: "nether_portal", south: "nether_portal" })], p.axis === "z" ? 1 : 0), see: true, clear: true, glow: 11 };
  if (name === "daylight_detector") return { parts: [box(0, 0, 0, 16, 6, 16, { up: on("inverted") ? "daylight_detector_inverted_top" : "daylight_detector_top", all: "daylight_detector_side" })], see: true };
  if (/^(calibrated_)?sculk_sensor$/.test(name)) return { parts: [box(0, 0, 0, 16, 8, 16, { up: "sculk_sensor_top", down: "sculk_sensor_bottom", side: "sculk_sensor_side" }), ...cross("sculk_sensor_tendril_inactive", 0, 8, 16, 8)], see: true, glow: 1 };
  if (name === "sculk_shrieker") return { parts: [box(0, 0, 0, 16, 8, 16, { up: "sculk_shrieker_inner_top", down: "sculk_shrieker_bottom", side: "sculk_shrieker_side" }), box(1, 8, 1, 15, 15, 15, { side: "sculk_shrieker_side", up: "sculk_shrieker_top" })], see: true };
  if (name === "dragon_egg") return { parts: [box(5, 14, 5, 11, 16, 11, "dragon_egg"), box(3, 11, 3, 13, 14, 13, "dragon_egg"), box(1, 3, 1, 15, 11, 15, "dragon_egg"), box(3, 0, 3, 13, 3, 13, "dragon_egg")], see: true, glow: 1 };
  if (name === "conduit") return { parts: [box(5, 5, 5, 11, 11, 11, "conduit")], see: true, glow: 15 };
  if (name === "heavy_core") return { parts: [box(4, 0, 4, 12, 8, 12, "heavy_core")], see: true };
  if (name === "beacon") return { parts: [box(0, 0, 0, 16, 16, 16, "glass"), box(2, 0.1, 2, 14, 3, 14, "obsidian"), box(3, 3, 3, 13, 14, 13, "beacon")], see: true, glow: 15 };
  if (name === "cocoa") {
    const age = Number(p.age || 0);
    const wide = 4 + age * 2;
    return { parts: turned([box(8 - wide / 2, 12 - 5 - age * 2, 1, 8 + wide / 2, 12, 1 + wide, `cocoa_stage${age}`)], facing), see: true };
  }
  if (name === "mangrove_roots") return { parts: cube({ side: "mangrove_roots_side", end: "mangrove_roots_top" }), see: true };
  if (/^(sticky_)?piston$/.test(name) || name === "piston_head") {
    const face = /sticky/.test(name) || p.type === "sticky" ? "piston_top_sticky" : "piston_top";
    if (name === "piston_head") return { parts: [box(0, 12, 0, 16, 16, 16, { up: face, down: "piston_top", side: { t: "piston_side", uv: [0, 0, 16, 4] } }), box(6, -4, 6, 10, 12, 10, { side: { t: "piston_side", uv: [0, 0, 16, 4], turn: 1 } })], tip: p.facing || "up", see: true };
    if (on("extended")) return { parts: [box(0, 0, 0, 16, 12, 16, { up: "piston_inner", down: "piston_bottom", side: "piston_side" })], tip: p.facing || "up", see: true };
    return { parts: cube({ up: face, down: "piston_bottom", side: "piston_side" }), tip: p.facing || "up" };
  }
  if (/_shelf$/.test(name) && vanilla && name !== "bookshelf") return { parts: turned([box(0, 0, 11, 16, 16, 16, has(name) ? name : "oak_planks")], facing), see: true };
  if (/_golem_statue$/.test(name)) return { parts: turned([box(4, 0, 5, 12, 5, 11, madeOf(name.replace(/_golem_statue$/, "").replace("waxed_", "") + "_block")), box(4, 5, 5, 12, 10, 11, "copper_block"), box(4, 10, 4, 12, 14, 12, "copper_block")], facing), see: true };
  if (name === "dried_ghast") return { parts: [box(3, 0, 3, 13, 10, 13, "bone_block_side")], see: true };
  if (name === "honey_block") return { parts: [box(1, 1, 1, 15, 15, 15, "honey_block_bottom"), box(0, 0, 0, 16, 16, 16, { up: "honey_block_top", down: "honey_block_bottom", side: "honey_block_side" })], see: true, clear: true };
  if (name === "slime_block") return { parts: [box(3, 3, 3, 13, 13, 13, "slime_block"), box(0, 0, 0, 16, 16, 16, "slime_block")], see: true, clear: true };
  if (name === "creaking_heart") return { parts: cube({ side: first("creaking_heart") || "pale_oak_log", end: first("creaking_heart_top") || "pale_oak_log_top" }), axis: p.axis || "y" };

  // Full blocks
  if (name === "grass_block") {
    if (on("snowy")) return { parts: cube({ up: "snow", down: "dirt", side: "grass_block_snow" }) };
    return { parts: cube({ up: { t: "grass_block_top", tint: "grass" }, down: "dirt", side: { t: "gx_grass_side", tint: "grass", part: true } }) };
  }
  if (/^(podzol|mycelium)$/.test(name)) return { parts: cube({ up: on("snowy") ? "snow" : `${name}_top`, down: "dirt", side: on("snowy") ? "grass_block_snow" : `${name}_side` }) };
  if (/^(crimson|warped)_nylium$/.test(name)) return { parts: cube({ up: name, down: "netherrack", side: `${name}_side` }) };
  if ((m = name.match(/^(stripped_)?(.+)_(log|wood|stem|hyphae)$/)) && !/^mushroom/.test(name)) {
    const bark = `${m[1] || ""}${m[2]}_${/^(crimson|warped)$/.test(m[2]) ? "stem" : "log"}`;
    const wood = /wood|hyphae/.test(m[3]);
    return { parts: cube({ side: bark, end: wood ? bark : vanilla ? `${bark}_top` : bark }), axis: p.axis || "y" };
  }
  if (/glass$/.test(name) || name === "frosted_ice" || name === "ice") {
    const t = name === "frosted_ice" ? "frosted_ice_0" : name;
    return { parts: cube(t), see: true, clear: name !== "glass", same: true, filter: name === "tinted_glass" ? 15 : /ice/.test(name) ? 1 : 0 };
  }
  if (/_glazed_terracotta$/.test(name)) return { parts: turned(cube({ all: name, up: { t: name, turn: facing } }), facing) };
  if (/^(infested_)/.test(name)) return shapeOf(name.slice(9), p, vanilla);
  if (/shulker_box$/.test(name)) return { parts: cube(first(name) || "shulker_box"), tip: p.facing || "up" };
  if (name === "powder_snow") return { parts: cube("powder_snow") };
  if (name === "mushroom_stem" || /_mushroom_block$/.test(name)) {
    const look = {};
    for (const side of SIDES) look[side] = p[side] === "false" ? "mushroom_block_inside" : name;
    return { parts: cube(look) };
  }
  if (name === "jigsaw" || /command_block$/.test(name)) return { parts: cube({ north: `${name}_${name === "jigsaw" ? "top" : "front"}`, south: `${name}_${name === "jigsaw" ? "bottom" : "back"}`, all: `${name}_side` }), look: p.facing || "north" };
  if (name === "structure_block") return { parts: cube(`structure_block_${p.mode || "save"}`) };
  if (name === "observer") return { parts: cube({ north: "observer_front", south: on("powered") ? "observer_back_on" : "observer_back", east: "observer_side", west: "observer_side", end: "observer_top" }), look: p.facing || "north" };
  if (name === "barrel") return { parts: cube({ up: on("open") ? "barrel_top_open" : "barrel_top", down: "barrel_bottom", side: "barrel_side" }), tip: p.facing || "up" };
  if (/^(dispenser|dropper)$/.test(name)) {
    if (p.facing === "up" || p.facing === "down") return { parts: cube({ all: "furnace_top", [p.facing]: `${name}_front_vertical` }) };
    return { parts: turned(cube({ north: `${name}_front`, side: "furnace_side", end: "furnace_top" }), facing) };
  }
  if (name === "crafter") return { parts: cube({ up: "crafter_top", down: "crafter_bottom", north: "crafter_north", south: "crafter_south", east: "crafter_east", west: "crafter_west" }), turnBy: facing };
  if (name === "respawn_anchor") return { parts: cube({ up: Number(p.charges) ? "respawn_anchor_top" : "respawn_anchor_top_off", down: "respawn_anchor_bottom", side: `respawn_anchor_side${p.charges || 0}` }), glow: [0, 3, 7, 11, 15][Number(p.charges || 0)] };
  if (name === "crafting_table") return { parts: cube({ up: "crafting_table_top", down: "oak_planks", north: "crafting_table_front", west: "crafting_table_front", east: "crafting_table_side", south: "crafting_table_side" }) };
  if (/^(cartography_table|smithing_table|fletching_table)$/.test(name)) {
    const front = name === "cartography_table" ? "cartography_table_side3" : `${name}_front`;
    return { parts: cube({ up: `${name}_top`, down: name === "fletching_table" ? "birch_planks" : name === "smithing_table" ? "smithing_table_bottom" : "dark_oak_planks", north: front, south: first(`${name}_side1`) || front, side: first(`${name}_side2`, `${name}_side`) }) };
  }
  if (/^(beehive|bee_nest)$/.test(name)) {
    const honey = p.honey_level === "5" ? "_honey" : "";
    return { parts: turned(cube(name === "beehive" ? { end: "beehive_end", north: `beehive_front${honey}`, side: "beehive_side" } : { up: "bee_nest_top", down: "bee_nest_bottom", north: `bee_nest_front${honey}`, side: "bee_nest_side" }), facing) };
  }
  if (name === "chiseled_bookshelf") return { parts: turned(cube({ north: [0, 1, 2, 3, 4, 5].some(i => on(`slot_${i}_occupied`)) ? "chiseled_bookshelf_occupied" : "chiseled_bookshelf_empty", side: "chiseled_bookshelf_side", end: "chiseled_bookshelf_top" }), facing) };
  if (name === "bookshelf") return { parts: cube({ side: "bookshelf", end: "oak_planks" }) };
  if (name === "melon" || name === "melon_block") return { parts: cube({ side: "melon_side", end: "melon_top" }) };
  if (/^(carved_pumpkin|jack_o_lantern)$/.test(name)) return { parts: turned(cube({ north: name, side: "pumpkin_side", end: "pumpkin_top" }), facing), glow: name === "jack_o_lantern" ? 15 : 0 };
  if (name === "quartz_block" || name === "chiseled_quartz_block" || name === "quartz_pillar") {
    const t = name === "quartz_block" ? "quartz_block_side" : name;
    return { parts: cube({ side: t, end: name === "quartz_block" ? "quartz_block_top" : `${name}_top` }), axis: p.axis };
  }
  if (/^smooth_(red_)?sandstone$|^smooth_quartz$/.test(name)) return { parts: cube(madeOf(name)) };
  if (name === "snow_block") return { parts: cube("snow") };
  if (name === "magma_block") return { parts: cube("magma"), glow: 3 };
  if ((m = name.match(/^(chiseled|cut)_((red_)?sandstone)$/))) return { parts: cube({ side: name, end: `${m[2]}_top` }) };
  if (/^suspicious_(sand|gravel)$/.test(name)) return { parts: cube(`${name}_${p.dusted || 0}`) };
  if (name === "test_block") return { parts: cube("test_block_start") };
  if (name === "dried_kelp_block") return { parts: cube({ up: "dried_kelp_top", down: "dried_kelp_bottom", side: "dried_kelp_side" }) };
  if (name === "reinforced_deepslate") return { parts: cube({ up: "reinforced_deepslate_top", down: "reinforced_deepslate_bottom", side: "reinforced_deepslate_side" }) };
  if (/^(trial_spawner|vault)$/.test(name)) return { parts: turned(cube({ up: first(`${name}_top_inactive`, `${name}_top`) || "tuff", down: first(`${name}_bottom`) || "tuff", north: first(`${name}_front_off`, `${name}_side_inactive`) || "tuff", side: first(`${name}_side_off`, `${name}_side_inactive`) || "tuff" }), facing), see: true, glow: 6 };
  if (name === "spawner" || name === "mob_spawner") return { parts: cube("spawner"), see: true, same: true };

  // Everything else: use the textures that share its name
  const t = name.replace(/^waxed_/, "");
  const lit = on("lit") ? "_on" : "";
  const GLOWS = { glowstone: 15, sea_lantern: 15, shroomlight: 15, ochre_froglight: 15, verdant_froglight: 15, pearlescent_froglight: 15, crying_obsidian: 10, sculk_catalyst: 6 };
  let glow = GLOWS[name] || (lit ? (/furnace|smoker/.test(name) ? 13 : 9) : 0);
  if (!vanilla && !glow && /lamp|lantern|glowstone|light/.test(name) && p.lit !== "false" && !/lightning|light_(blue|gray)/.test(name)) glow = 14;
  const look = {
    up: first(`${t}_top`, `${t}_end`), down: first(`${t}_bottom`, `${t}_top`, `${t}_end`),
    side: first(`${t}_side`, t, `${t}_block`) || t, north: first(`${t}_front${lit}`, `${t}_front`)
  };
  for (const key of Object.keys(look)) if (!look[key]) delete look[key];
  if (!look.up && look.side) look.all = look.side;
  const shape = { parts: cube(look), glow };
  if (look.north && p.facing) shape.parts = turned(shape.parts, facing);
  else if (p.axis) shape.axis = p.axis;
  if (!vanilla && /(glass|crystal)/.test(name)) Object.assign(shape, { see: true, same: true });
  if (!vanilla && /^(.*_)?(clover|petals|leaf_litter|leaf_pile)$/.test(name)) return { parts: [box(0, 0.6, 0, 16, 0.6, 16, { up: "pink_petals", down: "pink_petals" }, { thin: true })].map(part => { for (const face of Object.values(part.faces)) face.tint = /clover/.test(name) ? "grass" : 0; return part; }), see: true, loose: true };
  if (!vanilla && !/(_block|_pot|_bale|_crate|_ore|_log|_stem|_planks|_wood|_bricks?|bag|basket|farmland)$/.test(name) && /(flower|sapling|sprout|_grass$|^grass$|bush|weed|reed|_crop|crops|mushroom|shroom$|cattail|lavender|orchid|lily|blossom$|roots|vine|fern|berry|shrub|lupine|daisy|plant|_branch$|coneflower|rose|tulip|hyssop|mallow|thistle|dropleaf|foliage|wild_|onions|cabbages|tomatoes|^rice|panicles|tsubaki|tassel|_cluster$|_bud$|seaweed|coral$|speleothem)/.test(name)) return { parts: cross(t), see: true, loose: true };
  return shape;
}

function pot() {
  return [box(5, 0, 5, 11, 6, 11, { all: "flower_pot", up: { t: "flower_pot" } }), box(6, 5.9, 6, 10, 6.05, 10, { up: "dirt" })];
}

function cake(bites) {
  return [box(1 + bites * 2, 0, 1, 15, 8, 15, { up: "cake_top", down: "cake_bottom", side: "cake_side", west: bites ? "cake_inner" : "cake_side" })];
}

function arm(side, low, high, long, t) {
  const from = [low, low, low];
  const to = [high, high, high];
  const axis = { up: 1, down: 1, north: 2, south: 2, west: 0, east: 0 }[side];
  if (["up", "south", "east"].includes(side)) { from[axis] = 16 - long; to[axis] = 16; } else { from[axis] = 0; to[axis] = long; }
  return box(...from, ...to, t);
}

// From parts to squares with corners

const CORNERS = {
  up: (f, t) => [[f[0], t[1], f[2]], [f[0], t[1], t[2]], [t[0], t[1], t[2]], [t[0], t[1], f[2]]],
  down: (f, t) => [[f[0], f[1], t[2]], [f[0], f[1], f[2]], [t[0], f[1], f[2]], [t[0], f[1], t[2]]],
  north: (f, t) => [[t[0], t[1], f[2]], [t[0], f[1], f[2]], [f[0], f[1], f[2]], [f[0], t[1], f[2]]],
  south: (f, t) => [[f[0], t[1], t[2]], [f[0], f[1], t[2]], [t[0], f[1], t[2]], [t[0], t[1], t[2]]],
  west: (f, t) => [[f[0], t[1], f[2]], [f[0], f[1], f[2]], [f[0], f[1], t[2]], [f[0], t[1], t[2]]],
  east: (f, t) => [[t[0], t[1], t[2]], [t[0], f[1], t[2]], [t[0], f[1], f[2]], [t[0], t[1], f[2]]]
};
const SPREAD = {
  up: (f, t) => [f[0], f[2], t[0], t[2]], down: (f, t) => [f[0], 16 - t[2], t[0], 16 - f[2]],
  north: (f, t) => [16 - t[0], 16 - t[1], 16 - f[0], 16 - f[1]], south: (f, t) => [f[0], 16 - t[1], t[0], 16 - f[1]],
  west: (f, t) => [f[2], 16 - t[1], t[2], 16 - f[1]], east: (f, t) => [16 - t[2], 16 - t[1], 16 - f[2], 16 - f[1]]
};
const NORMALS = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];

function rotatePoint([x, y, z], { origin, axis, angle, rescale }) {
  const [ox, oy, oz] = origin;
  const [s, c] = [Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180)];
  const k = rescale ? 1 / Math.max(Math.abs(c), Math.abs(s)) : 1;
  const [a, b, d] = [x - ox, y - oy, z - oz];
  if (axis === "x") return [x, oy + (b * c - d * s) * k, oz + (b * s + d * c) * k];
  if (axis === "y") return [ox + (a * c + d * s) * k, y, oz + (-a * s + d * c) * k];
  return [ox + (a * c - b * s) * k, oy + (a * s + b * c) * k, z];
}

// Whole-model turns, the way state files write them
const aboutX = ([x, y, z]) => [x, z, 16 - y];
const aboutY = ([x, y, z]) => [16 - z, y, x];

// Points, texture spots, texture, tint, the side it touches (or -1), and which way it faces (6 is none)
function toSquares(parts, { x = 0, y = 0, lock = false, spin = 0 } = {}) {
  const out = [];
  const add = (points, uv, face, touching, facing) => {
    for (let i = 0; i < x / 90; i++) points = points.map(aboutX);
    for (let i = 0; i < y / 90; i++) points = points.map(aboutY);
    if (spin) points = points.map(point => rotatePoint(point, { origin: [8, 8, 8], axis: "y", angle: -spin }));
    const normal = crossOf(points);
    let way = 6;
    let most = 0.9;
    NORMALS.forEach((n, i) => { const dot = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2]; if (dot > most) { most = dot; way = i; } });
    if (facing === 6) way = 6;
    let side = -1;
    if (touching && way < 6) {
      const axis = [1, 1, 2, 2, 0, 0][way];
      const edge = way === 1 || way === 3 || way === 5 ? 16 : 0;
      if (points.every(point => Math.abs(point[axis] - edge) < 0.01)) side = way;
    }
    if (lock && way < 6) {
      const f = [0, 1, 2].map(i => Math.min(...points.map(point => point[i])));
      const t = [0, 1, 2].map(i => Math.max(...points.map(point => point[i])));
      const corners = CORNERS[SIDES[way]](f, t);
      const [u0, v0, u1, v1] = SPREAD[SIDES[way]](f, t);
      const flat = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
      uv = points.map(point => flat[corners.reduce((best, corner, i) => { const far = Math.hypot(...corner.map((v, k) => v - point[k])); return far < best[0] ? [far, i] : best; }, [99, 0])[1]]);
    }
    out.push({ points, uv, t: face.t, tint: face.tint || 0, part: face.part, side, way });
  };
  for (const part of parts) {
    if (part.planes) {
      for (const plane of part.planes) {
        const uv = [[0, 0], [0, 16], [16, 16], [16, 0]];
        add(plane.at, uv, plane, false, 6);
        add([...plane.at].reverse(), [...uv].reverse(), plane, false, 6);
      }
      continue;
    }
    for (const [name, face] of Object.entries(part.faces)) {
      const { from, to } = part;
      let points = CORNERS[name](from, to);
      let [u0, v0, u1, v1] = face.uv || SPREAD[name](from, to);
      if (part.stick && !face.uv) [u0, v0, u1, v1] = name === "up" ? [7, 6, 9, 8] : name === "down" ? [7, 14, 9, 16] : [7, 16 - (to[1] - from[1]), 9, 16];
      if (!face.uv && !part.stick) {
        // Parts that reach into the next block start their texture again
        const shift = Math.floor(Math.min(v0, v1) / 16) * 16;
        v0 -= shift;
        v1 -= shift;
      }
      let uv = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
      const turn = (face.turn || 0) & 3;
      if (turn) uv = [0, 1, 2, 3].map(i => uv[(i + turn) % 4]);
      if (part.rotation) points = points.map(point => rotatePoint(point, part.rotation));
      add(points, uv, face, !part.rotation && !spin, part.shade === false ? 6 : 0);
    }
  }
  return out;
}

function crossOf([a, b, c]) {
  const [u, v] = [b.map((value, i) => value - a[i]), c.map((value, i) => value - a[i])];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const long = Math.hypot(...n) || 1;
  return n.map(value => value / long);
}

const TIPS = { up: {}, down: { x: 180 }, north: { x: 90 }, south: { x: 90, y: 180 }, east: { x: 90, y: 90 }, west: { x: 90, y: 270 } };
const LOOKS = { north: {}, east: { y: 90 }, south: { y: 180 }, west: { y: 270 }, up: { x: 270 }, down: { x: 90 } };
const AXES = { y: {}, x: { x: 90, y: 90 }, z: { x: 90 } };

// "oak_stairs[facing=north]" and so on
function parseState(text) {
  const open = text.indexOf("[");
  const full = open < 0 ? text : text.slice(0, open);
  const p = {};
  if (open > 0) for (const pair of text.slice(open + 1, -1).split(",")) { const at = pair.indexOf("="); p[pair.slice(0, at)] = pair.slice(at + 1); }
  const colon = full.indexOf(":");
  const space = colon < 0 ? "minecraft" : full.slice(0, colon);
  return { space, name: colon < 0 ? full : full.slice(colon + 1), p };
}

function builtIn(text) {
  const { space, name, p } = parseState(text);
  modded = space !== "minecraft";
  const shape = shapeOf(name, p, !modded) || {};
  const placed = shape.tip ? TIPS[shape.tip] : shape.look ? LOOKS[shape.look] : shape.axis ? AXES[shape.axis] : {};
  const squares = shape.hide ? [] : toSquares(shape.parts, { ...placed, spin: shape.spin || 0, lock: false });
  if (space !== "minecraft") for (const square of squares) if (!has(square.t) && !square.t.includes(":")) square.t = `${space}:${square.t}`;
  return { ...shape, parts: undefined, squares, soaked: p.waterlogged === "true" || shape.wet };
}
