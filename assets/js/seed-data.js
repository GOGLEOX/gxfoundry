// Versions, biomes, structures, and ores for the seed map on seed-map.html.

// "engine" is the position in the VERSIONS list in tools-src/seed-map/seedmap.c.
const SEED_VERSIONS = [
  ["26.4", 27], ["26.3", 26], ["26.2", 25], ["26.1", 24], ["1.21.11", 23],
  ["1.21.9", 22, "1.21.9 to 1.21.10"], ["1.21.6", 21, "1.21.6 to 1.21.8"], ["1.21.5", 20], ["1.21.4", 19],
  ["1.21.2", 18, "1.21.2 to 1.21.3"], ["1.21.1", 17, "1.21 to 1.21.1"],
  ["1.20.2", 16, "1.20.2 to 1.20.6"], ["1.20.1", 15, "1.20 to 1.20.1"],
  ["1.19.4", 14, "1.19.3 to 1.19.4"], ["1.19.2", 13, "1.19 to 1.19.2"], ["1.18.2", 12, "1.18 to 1.18.2"],
  ["1.17.1", 11, "1.17 to 1.17.1"], ["1.16.5", 10, "1.16.2 to 1.16.5"], ["1.16.1", 9, "1.16 to 1.16.1"],
  ["1.15.2", 8, "1.15"], ["1.14.4", 7, "1.14"], ["1.13.2", 6, "1.13"], ["1.12.2", 5, "1.12"],
  ["1.11.2", 4, "1.11"], ["1.10.2", 3, "1.10"], ["1.9.4", 2, "1.9"], ["1.8.9", 1, "1.8"], ["1.7.10", 0, "1.7"]
].map(([id, engine, label]) => ({ id, engine, label: label || id }));

const ENGINE = { V1_13: 6, V1_14: 7, V1_16: 9, V1_17: 11, V1_18: 12 };

// id: [name, map colour]
const SEED_BIOMES = {
  0: ["Ocean", "#2f5f9e"], 1: ["Plains", "#93b55a"], 2: ["Desert", "#e3c981"], 3: ["Windswept Hills", "#7e8a7a"],
  4: ["Forest", "#4f8a3c"], 5: ["Taiga", "#3f7561"], 6: ["Swamp", "#5f6f3a"], 7: ["River", "#3f78b8"],
  8: ["Nether Wastes", "#7d2f2b"], 9: ["The End", "#d9dba0"], 10: ["Frozen Ocean", "#8fb0d6"], 11: ["Frozen River", "#a9c8e6"],
  12: ["Snowy Plains", "#e9eff3"], 13: ["Snowy Mountains", "#cfd6dc"], 14: ["Mushroom Fields", "#a5739b"], 15: ["Mushroom Shore", "#b98fb0"],
  16: ["Beach", "#efe0a6"], 17: ["Desert Hills", "#d3b56c"], 18: ["Wooded Hills", "#437a34"], 19: ["Taiga Hills", "#356654"],
  20: ["Mountain Edge", "#8a9684"], 21: ["Jungle", "#3f9426"], 22: ["Jungle Hills", "#357f20"], 23: ["Sparse Jungle", "#69a63c"],
  24: ["Deep Ocean", "#234b85"], 25: ["Stony Shore", "#96968e"], 26: ["Snowy Beach", "#f2ecd2"], 27: ["Birch Forest", "#7fa65f"],
  28: ["Birch Forest Hills", "#719855"], 29: ["Dark Forest", "#35582a"], 30: ["Snowy Taiga", "#a7c2bb"], 31: ["Snowy Taiga Hills", "#94b0a9"],
  32: ["Old Growth Pine Taiga", "#64704a"], 33: ["Giant Tree Taiga Hills", "#586340"], 34: ["Windswept Forest", "#5f7f58"],
  35: ["Savanna", "#b9ab55"], 36: ["Savanna Plateau", "#a89b50"], 37: ["Badlands", "#cb6a35"], 38: ["Wooded Badlands", "#a67a42"],
  39: ["Badlands Plateau", "#bd6f42"], 40: ["Small End Islands", "#a9a77a"], 41: ["End Midlands", "#cfd092"], 42: ["End Highlands", "#e6e7ae"],
  43: ["End Barrens", "#b0ae80"], 44: ["Warm Ocean", "#37a6b8"], 45: ["Lukewarm Ocean", "#3484b4"], 46: ["Cold Ocean", "#30589a"],
  47: ["Deep Warm Ocean", "#2b8ba0"], 48: ["Deep Lukewarm Ocean", "#296c9c"], 49: ["Deep Cold Ocean", "#25467f"], 50: ["Deep Frozen Ocean", "#7595c0"],
  127: ["The Void", "#000000"], 129: ["Sunflower Plains", "#b4c552"], 130: ["Desert Lakes", "#dcc27a"], 131: ["Windswept Gravelly Hills", "#8b8d88"],
  132: ["Flower Forest", "#6fa353"], 133: ["Taiga Mountains", "#4b8270"], 134: ["Swamp Hills", "#566635"], 140: ["Ice Spikes", "#bfe3ef"],
  149: ["Modified Jungle", "#449a2c"], 151: ["Modified Jungle Edge", "#73ae46"], 155: ["Old Growth Birch Forest", "#8bb169"],
  156: ["Tall Birch Hills", "#7ba25c"], 157: ["Dark Forest Hills", "#3d6130"], 158: ["Snowy Taiga Mountains", "#b3cbc5"],
  160: ["Old Growth Spruce Taiga", "#5a6b4c"], 161: ["Giant Spruce Taiga Hills", "#516043"], 162: ["Modified Gravelly Mountains", "#7d8077"],
  163: ["Windswept Savanna", "#c4b765"], 164: ["Shattered Savanna Plateau", "#b4a75c"], 165: ["Eroded Badlands", "#dd7a3c"],
  166: ["Modified Wooded Badlands", "#b0834a"], 167: ["Modified Badlands Plateau", "#c77b4d"], 168: ["Bamboo Jungle", "#7bac2f"],
  169: ["Bamboo Jungle Hills", "#6c9928"], 170: ["Soul Sand Valley", "#5b4a40"], 171: ["Crimson Forest", "#a3201f"], 172: ["Warped Forest", "#20857d"],
  173: ["Basalt Deltas", "#5b5960"], 174: ["Dripstone Caves", "#8a6a4f"], 175: ["Lush Caves", "#6f9a2e"], 177: ["Meadow", "#83bd78"],
  178: ["Grove", "#c3d8d6"], 179: ["Snowy Slopes", "#dbe6ea"], 180: ["Jagged Peaks", "#eef4f6"], 181: ["Frozen Peaks", "#cfe4f0"],
  182: ["Stony Peaks", "#aba79d"], 183: ["Deep Dark", "#123740"], 184: ["Mangrove Swamp", "#4f7d3b"], 185: ["Cherry Grove", "#f0a7c6"],
  186: ["Pale Garden", "#b3b6ae"], 187: ["Sulfur Caves", "#c9c443"], 188: ["Dappled Forest", "#d98f3a"], 189: ["Ice Caves", "#86d3e0"]
};

const SEED_OCEANS = new Set([0, 10, 24, 44, 45, 46, 47, 48, 49, 50, 7, 11]);

const ICON_COLOURS = {
  k: "#26262b", w: "#f8fafc", g: "#a1a1aa", d: "#62626c", b: "#a56a34", B: "#6b4220", o: "#f97316", y: "#ffd75e",
  r: "#d8432e", G: "#5bb04a", D: "#2f6c38", c: "#5fe0e6", C: "#1f8aa0", s: "#efd898", S: "#c9a65e", p: "#a868ec", P: "#66359f", u: "#3f7fe0"
};

// 11x11 pixel drawings, one string per row.
const SEED_ICONS = {
  spawn: ["...........", "..rrrrrr...", "..rrrrrrr..", "..rwwrrrr..", "..rrrrrrr..", "..rrrrrr...", "..g........", "..g........", "..g........", "..g........", ".ddd......."],
  village: [".....r.....", "....rrr....", "...rrrrr...", "..rrrrrrr..", ".rrrrrrrrr.", "..bbbbbbb..", "..bcbbbcb..", "..bbbBbbb..", "..bbBBBbb..", "..bbBBBbb..", "..........."],
  stronghold: ["...........", "..ggggggg..", ".ggDDDDDgg.", ".gDkkkkkDg.", ".gDkcGckDg.", ".gDkGyGkDg.", ".gDkcGckDg.", ".gDkkkkkDg.", ".ggDDDDDgg.", "..ggggggg..", "..........."],
  mansion: ["...........", "..d..d..d..", ".ddd.d.ddd.", ".ddddddddd.", ".BBBBBBBBB.", ".BwBwBwBwB.", ".BBBBBBBBB.", ".BwBBkBBwB.", ".BBBBkBBBB.", ".ggggkgggg.", "..........."],
  monument: [".....C.....", "....CCC....", "...CcCcC...", "..CCCCCCC..", "..C.CCC.C..", ".CC.CwC.CC.", ".CC.CCC.CC.", "CCCCCCCCCCC", "C.C.CkC.C.C", "C.C.CkC.C.C", "..........."],
  desert: ["...........", ".S.......S.", "SSS.....SSS", "SsS..s..SsS", "SsS.sss.SsS", "SsSsssssSsS", "SsssouossSS", "SssssosssSS", "SsssskssssS", "SssskkksssS", "..........."],
  jungle: ["...........", "....DDD....", "...DgggD...", "..ggGgggg..", "..gggkggG..", ".Ggggkgggg.", ".ggggkggGg.", "ggGggkggggg", "ggggkkkgggG", "gGggkkkgggg", "..........."],
  hut: ["...........", "...BBBBB...", "..BBBBBBB..", ".BBBBBBBBB.", "..bbbbbbb..", "..bkbbrbb..", "..bkbbbbb..", "..bkbbbbb..", "..B..B..B..", "..B..B..B..", ".DD.DD.DD.."],
  igloo: ["...........", "...........", "....www....", "..wwwwwww..", ".wwwcwwwww.", ".wwwwwwwww.", "wwwwwkwwwww", "wwwwkkkwwww", "wcwwkkkwwcw", "wwwwkkkwwww", "..........."],
  outpost: ["..BBBBBBB..", ".BBBBBBBBB.", "..bwbwbwb..", "..bbbbbbb..", "...BbbbB...", "...BbkbB...", "...BbbbB...", "...gbbbg...", "...ggkgg...", "..gggkggg..", "..........."],
  portal: ["...........", ".PPPPP.P...", ".PpppppP...", ".P.pppp.P..", "...pppppP..", ".Ppppp.pP..", ".PpppppPP..", ".P.ppppp...", ".PpppppPP..", ".PPPPPPPP..", "..d.d..dd.."],
  city: ["...........", ".CCCCCCCCC.", ".CkkkkkkkC.", ".CkckkkckC.", ".CkkkkkkkC.", ".CkkcccckC.", ".CkkkkkkkC.", ".Cc.....cC.", ".CC.....CC.", "CCC.....CCC", "..........."],
  trail: ["...........", "....bbb....", "...b.r.b...", "....rrr....", "...rrrrr...", "...ruuur...", "...rrrrr...", "....rrr....", "..SSSSSSS..", ".SSsSSsSSS.", "..........."],
  trial: ["...........", ".ooooooooo.", ".obkbkbkbo.", ".okbkbkbko.", ".obkcccbko.", ".okkcwckko.", ".obkcccbko.", ".okbkbkbko.", ".obkbkbkbo.", ".ooooooooo.", "..........."],
  camp: ["...........", ".....y.....", "....www....", "...wwwww...", "...wwkww...", "..wwkkkww..", "..wwkkkww..", ".wwkkkkkww.", ".wwkkkkkww.", "BBBBBBBBBBB", "..........."],
  shipwreck: ["....B......", "....Bw.....", "....Bwww...", "....Bwwww..", "....Bwww...", "....B......", "bbb.B...bb.", ".bbbbbbbbb.", "..bbBbBbb..", "...bbbbb...", "uuuuuuuuuuu"],
  ruin: ["...........", ".gg.....g..", ".gg....gg..", ".gg.g..gg..", ".gg.gg.gg..", ".ggggg.ggg.", ".gDgggggDg.", "ggggkkggggg", "gDggkkggggg", "uuuuuuuuuuu", "..........."],
  treasure: ["...........", "...........", "..bbbbbbb..", ".bbbbbbbbb.", ".bBBBBBBBb.", ".BBBByBBBB.", ".bbbbybbbb.", ".bbbbbbbbb.", ".bbbbbbbbb.", ".BBBBBBBBB.", "..........."],
  mineshaft: ["...........", "BBBBBBBBBBB", "bbbbbbbbbbb", ".bb.....bb.", ".bb..y..bb.", ".bb.....bb.", ".bb.....bb.", ".bb.g.g.bb.", ".bbBgBgBbb.", ".bb.g.g.bb.", ".bbBgBgBbb."],
  geode: ["...........", "...ddddd...", "..dwwwwwd..", ".dwpppppwd.", ".dwpkpkpwd.", ".dwppkppwd.", ".dwpkkkpwd.", ".dwpppppwd.", "..dwwwwwd..", "...ddddd...", "..........."],
  fortress: ["r.r.r.r.r.r", "rrrrrrrrrrr", ".rrrrrrrrr.", ".rkrrkrrkr.", ".rkrrkrrkr.", ".rrrrrrrrr.", ".rr..r..rr.", ".rr..r..rr.", ".rr..r..rr.", "ooooooooooo", "..........."],
  bastion: ["...........", ".dd.ddd.dd.", ".ddddddddd.", ".dkdddddkd.", ".ddddyyddd.", ".ddddyyddd.", ".dkdddddkd.", ".ddddkdddd.", ".ddddkdddd.", "ddddkkkdddd", "..........."],
  endcity: ["..PPPPPPP..", "..pwpwpwp..", "...ppppp...", "....pkp....", "....ppp....", "..PPPPPPP..", "..pwpwpwp..", "...ppppp...", "...ppkpp...", "..sssssss..", ".sssssssss."]
};

// type: structure number in the engine. near: how far to look for the closest one.
// every: starts in many chunks, so only drawn when zoomed in.
const SEED_STRUCTURES = [
  { key: "village", type: 5, dim: 0, since: 0, name: "Village", many: "villages", near: 8000, on: true },
  { key: "stronghold", dim: 0, since: 0, name: "Stronghold", many: "strongholds", on: true },
  { key: "portal", type: 11, dim: 0, since: 9, name: "Ruined portal", many: "ruined portals", near: 8000, on: true },
  { key: "trial", type: 25, dim: 0, since: 17, name: "Trial chambers", many: "trial chambers", near: 8000, on: true },
  { key: "city", type: 13, dim: 0, since: 13, name: "Ancient city", many: "ancient cities", near: 12000, on: true },
  { key: "outpost", type: 10, dim: 0, since: 7, name: "Pillager outpost", many: "pillager outposts", near: 12000, on: true },
  { key: "mansion", type: 9, dim: 0, since: 4, name: "Woodland mansion", many: "woodland mansions", near: 24000, on: true },
  { key: "monument", type: 8, dim: 0, since: 1, name: "Ocean monument", many: "ocean monuments", near: 12000, on: true },
  { key: "desert", type: 1, dim: 0, since: 0, name: "Desert pyramid", many: "desert pyramids", near: 12000, on: true },
  { key: "jungle", type: 2, dim: 0, since: 0, name: "Jungle temple", many: "jungle temples", near: 12000, on: true },
  { key: "hut", type: 3, dim: 0, since: 0, name: "Witch hut", many: "witch huts", near: 12000, on: true },
  { key: "igloo", type: 4, dim: 0, since: 2, name: "Igloo", many: "igloos", near: 12000, on: true },
  { key: "trail", type: 24, dim: 0, since: 15, name: "Trail ruins", many: "trail ruins", near: 12000, on: true },
  { key: "camp", type: 26, dim: 0, since: 26, name: "Abandoned camp", many: "abandoned camps", near: 12000, on: true },
  { key: "shipwreck", type: 7, dim: 0, since: 6, name: "Shipwreck", many: "shipwrecks", near: 8000 },
  { key: "ruin", type: 6, dim: 0, since: 6, name: "Ocean ruins", many: "ocean ruins", near: 8000 },
  { key: "treasure", type: 14, dim: 0, since: 6, name: "Buried treasure", many: "buried treasures", near: 3000, every: true },
  { key: "mineshaft", type: 15, dim: 0, since: 0, name: "Mineshaft", many: "mineshafts", near: 3000, every: true },
  { key: "geode", type: 17, dim: 0, since: 11, name: "Amethyst geode", many: "amethyst geodes", near: 1500, every: true },
  { key: "fortress", type: 18, dim: -1, since: 0, name: "Nether fortress", many: "fortresses", near: 8000, on: true },
  { key: "bastion", type: 19, dim: -1, since: 9, name: "Bastion remnant", many: "bastions", near: 8000, on: true },
  { key: "portal", type: 12, dim: -1, since: 9, name: "Ruined portal", many: "ruined portals", near: 8000, on: true },
  { key: "endcity", type: 21, dim: 1, since: 2, name: "End city", many: "end cities", near: 12000, on: true }
];

// kind: ore number in the engine. old: [lowest, highest, peak] for versions without
// exact ore positions. Levels are from the game's own ore settings.
const SEED_ORES = [
  { key: "diamond", kind: 7, dim: 0, name: "Diamond", colour: "#4fe3dd", old: [1, 15] },
  { key: "iron", kind: 3, dim: 0, name: "Iron", colour: "#e0a98a", old: [0, 63] },
  { key: "gold", kind: 4, dim: 0, name: "Gold", colour: "#ffd23f", old: [0, 31] },
  { key: "redstone", kind: 5, dim: 0, name: "Redstone", colour: "#ff3b2e", old: [0, 15] },
  { key: "lapis", kind: 6, dim: 0, name: "Lapis", colour: "#3d6bf0", old: [0, 30, 15] },
  { key: "copper", kind: 2, dim: 0, since: 11, name: "Copper", colour: "#e57c4b" },
  { key: "coal", kind: 1, dim: 0, name: "Coal", colour: "#0c0c0e", old: [0, 127] },
  { key: "emerald", kind: 8, dim: 0, name: "Emerald", colour: "#2fd65b", old: [4, 31] },
  { key: "debris", kind: 10, dim: -1, since: 9, name: "Ancient debris", colour: "#c08a6c" },
  { key: "quartz", kind: 9, dim: -1, name: "Nether quartz", colour: "#f2ebe2", old: [10, 117] },
  { key: "nethergold", kind: 4, dim: -1, since: 9, name: "Nether gold", colour: "#ffd23f" }
];
