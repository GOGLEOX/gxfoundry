// Browser interface for the seed map on tools.html.
// Wraps cubiomes (https://github.com/xpple/cubiomes, MIT). See build.sh.

#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "finders.h"
#include "generator.h"
#include "terrainnoise.h"
#include "util.h"
#include "features/ore.h"

#define EXPORT(name) __attribute__((export_name(#name))) name

// The order matches the "engine" numbers in assets/js/seed-data.js.
static const int VERSIONS[] = {
    MC_1_7, MC_1_8, MC_1_9, MC_1_10, MC_1_11, MC_1_12, MC_1_13, MC_1_14,
    MC_1_15, MC_1_16_1, MC_1_16_5, MC_1_17, MC_1_18, MC_1_19_2, MC_1_19_4,
    MC_1_20, MC_1_20, MC_1_21_1, MC_1_21_3, MC_1_21_4, MC_1_21_5, MC_1_21_6,
    MC_1_21_9, MC_1_21_11, MC_26_1, MC_26_2, MC_26_3, MC_26_4,
};

// 1.20.2 added more diamonds and shifted the ore order. cubiomes only knows the
// 1.20.6 numbers, so 1.20 and 1.20.1 use the 1.19.4 ore settings.
#define VERSION_1_20_1 15

static Generator g;
static int ore_mc;
static SurfaceNoise sn;
static TerrainNoise *terrain;
static int terrain_ready;

static int *out;
static int out_cap, out_len;

static void put(int value) {
    if (out_len == out_cap) {
        out_cap = out_cap ? out_cap * 2 : 4096;
        out = realloc(out, out_cap * sizeof(int));
    }
    out[out_len++] = value;
}

int *EXPORT(result)(void) { return out; }

int EXPORT(init)(int version, uint64_t seed, int dim) {
    if (version < 0 || version >= (int) (sizeof(VERSIONS) / sizeof(*VERSIONS))) return 0;
    int mc = VERSIONS[version];
    ore_mc = version == VERSION_1_20_1 ? MC_1_19_4 : mc;
    setupGenerator(&g, mc, 0);
    applySeed(&g, dim, seed);
    initSurfaceNoise(&sn, dim == DIM_NETHER ? DIM_OVERWORLD : dim, seed, mc);
    terrain_ready = 0;
    return mc;
}

// Biome ids for w*h samples, one every `scale` blocks. Returns the buffer or 0.
int *EXPORT(biomes)(int x, int z, int w, int h, int scale, int y) {
    static int *cache;
    Range r = {scale, x, z, w, h, scale == 1 ? y : y >> 2, 1};
    free(cache);
    cache = allocCache(&g, r);
    return genBiomes(&g, cache, r) ? 0 : cache;
}

// Approximate surface heights for the same samples. Older versions only
// support one sample every 4 blocks.
float *EXPORT(heights)(int x, int z, int w, int h, int scale) {
    static float *ys;
    if (g.dim != DIM_OVERWORLD) return 0;
    ys = realloc(ys, w * h * sizeof(float));
    if (scale == 4) return mapApproxHeight(ys, 0, &g, &sn, x, z, w, h) ? 0 : ys;
    if (g.mc < MC_1_18) return 0;
    int step = scale / 4;
    for (int j = 0; j < h; j++)
        for (int i = 0; i < w; i++)
            mapApproxHeight(&ys[j * w + i], 0, &g, &sn, (x + i) * step, (z + j) * step, 1, 1);
    return ys;
}

// Map tile: biome ids and surface heights sampled every `step` blocks, starting
// at block (x, z). Heights are 0 where there is no estimate. Returns 2 if the
// tile has heights, 1 if it only has biomes, 0 on failure.
static int *tile_ids;
static float *tile_heights;
int *EXPORT(tile_biomes)(void) { return tile_ids; }
float *EXPORT(tile_surface)(void) { return tile_heights; }

int EXPORT(tile)(int x, int z, int w, int h, int step, int y) {
    tile_ids = realloc(tile_ids, w * h * sizeof(int));
    tile_heights = realloc(tile_heights, w * h * sizeof(float));
    if (g.dim == DIM_OVERWORLD && g.mc >= MC_1_18) {
        uint64_t dat = 0;
        for (int j = 0; j < h; j++)
            for (int i = 0; i < w; i++) {
                int64_t np[6];
                sampleBiomeNoise(&g.bn, np, floordiv(x + i * step, 4), 0, floordiv(z + j * step, 4), 0, SAMPLE_NO_BIOME);
                tile_heights[j * w + i] = np[NP_DEPTH] / 76.0;
                np[NP_DEPTH] -= (int64_t) (10000.0 * y / 128.0);
                tile_ids[j * w + i] = climateToBiome(g.mc, (const uint64_t *) np, &dat);
            }
        return 2;
    }
    int *ids = biomes(floordiv(x, step), floordiv(z, step), w, h, step, y);
    if (!ids) return 0;
    memcpy(tile_ids, ids, w * h * sizeof(int));
    if (step == 4 && g.dim == DIM_OVERWORLD) {
        float *ys = heights(x >> 2, z >> 2, w, h, 4);
        if (ys) { memcpy(tile_heights, ys, w * h * sizeof(float)); return 2; }
    }
    return 1;
}

// Like tile, but always with heights, for the 3D view. Works for every version
// in the Overworld and the End. In the End a height of 0 means open space.
// Returns 0 in the Nether, which has no surface.
int EXPORT(relief)(int x, int z, int w, int h, int step) {
    if (g.dim == DIM_NETHER) return 0;
    if (g.dim == DIM_OVERWORLD && g.mc >= MC_1_18) return tile(x, z, w, h, step, 320);
    tile_ids = realloc(tile_ids, w * h * sizeof(int));
    tile_heights = realloc(tile_heights, w * h * sizeof(float));
    if (g.dim == DIM_END) {
        if (step <= 8) {
            if (mapEndSurfaceHeight(tile_heights, &g.en, &sn, floordiv(x, step), floordiv(z, step), w, h, step, 0)) return 0;
        } else {
            for (int j = 0; j < h; j++)
                for (int i = 0; i < w; i++) {
                    // Each sample is slow to work out, so far away one stands for four
                    if (i & 1 || j & 1) { tile_heights[j * w + i] = tile_heights[(j & ~1) * w + (i & ~1)]; continue; }
                    // Nothing big enough to see generates in the gaps between islands
                    tile_heights[j * w + i] = 0;
                    if (g.mc >= MC_1_9 && getBiomeAt(&g, 4, (x + i * step) >> 2, 16, (z + j * step) >> 2) == small_end_islands) continue;
                    mapEndSurfaceHeight(&tile_heights[j * w + i], &g.en, &sn, floordiv(x + i * step, 8), floordiv(z + j * step, 8), 1, 1, 8, 0);
                }
        }
        for (int j = 0; j < h; j++)
            for (int i = 0; i < w; i++)
                tile_ids[j * w + i] = tile_heights[j * w + i] > 0 ? getBiomeAt(&g, 4, (x + i * step) >> 2, 16, (z + j * step) >> 2) : 127;
        return 2;
    }
    if (step == 4) return mapApproxHeight(tile_heights, tile_ids, &g, &sn, x >> 2, z >> 2, w, h) ? 0 : 2;
    for (int j = 0; j < h; j++)
        for (int i = 0; i < w; i++)
            if (mapApproxHeight(&tile_heights[j * w + i], &tile_ids[j * w + i], &g, &sn, (x + i * step) >> 2, (z + j * step) >> 2, 1, 1)) return 0;
    return 2;
}

static int viable(int type, Pos p) {
    if (!isViableStructurePos(type, &g, p.x, p.z, 0)) return 0;
    if (type == End_City) return isViableEndCityTerrain(&g, &sn, p.x, p.z) != 0;
    return isViableStructureTerrain(type, &g, p.x, p.z);
}

static int surface_biome(int x, int z) {
    return getBiomeAt(&g, 4, x >> 2, g.dim == DIM_OVERWORLD ? 80 : 16, z >> 2);
}

// x, z, biome, flags (1 = abandoned village, 2 = igloo with basement, 4 = giant portal)
static void put_structure(int type, Pos p) {
    int biome = surface_biome(p.x + 8, p.z + 8), flags = 0;
    if (type == Village) {
        StructureVariant v;
        // The start piece decides the village style, so try the biome it checked.
        int b = isViableStructurePos(type, &g, p.x, p.z, 0);
        if (b > 0) biome = b;
        if (getVariant(&v, type, g.mc, g.seed, p.x, p.z, biome)) {
            if (v.abandoned) flags |= 1;
            if (v.biome > 0) biome = v.biome;
        }
    } else if (type == Igloo || type == Ruined_Portal) {
        StructureVariant v;
        if (getVariant(&v, type, g.mc, g.seed, p.x, p.z, biome)) {
            if (v.basement) flags |= 2;
            if (v.giant) flags |= 4;
        }
    }
    put(p.x); put(p.z); put(biome); put(flags);
}

// All structures of a type with a start inside the block area. Returns the count.
int EXPORT(structures)(int type, int x0, int z0, int x1, int z1) {
    StructureConfig c;
    out_len = 0;
    if (!getStructureConfig(type, g.mc, &c) || c.dim != g.dim) return 0;
    int size = c.regionSize * 16;
    for (int rz = floordiv(z0, size); rz <= floordiv(z1 - 1, size); rz++)
        for (int rx = floordiv(x0, size); rx <= floordiv(x1 - 1, size); rx++) {
            Pos p;
            if (!getStructurePos(type, g.mc, g.seed, rx, rz, &p)) continue;
            if (p.x < x0 || p.x >= x1 || p.z < z0 || p.z >= z1) continue;
            if (viable(type, p)) put_structure(type, p);
        }
    return out_len / 4;
}

// Nearest structure to a point, searched ring by ring. Returns 1 if found.
int EXPORT(nearest)(int type, int x, int z, int radius) {
    StructureConfig c;
    out_len = 0;
    if (!getStructureConfig(type, g.mc, &c) || c.dim != g.dim) return 0;
    int size = c.regionSize * 16;
    int cx = floordiv(x, size), cz = floordiv(z, size);
    double best = (double) radius * radius;
    Pos found;
    int ok = 0;
    for (int ring = 0; (double) (ring - 1) * size <= sqrt(best); ring++)
        for (int j = -ring; j <= ring; j++)
            for (int i = -ring; i <= ring; i += (abs(j) == ring || !ring) ? 1 : 2 * ring) {
                Pos p;
                if (!getStructurePos(type, g.mc, g.seed, cx + i, cz + j, &p)) continue;
                double dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz;
                if (d >= best || !viable(type, p)) continue;
                best = d; found = p; ok = 1;
            }
    if (ok) put_structure(type, found);
    return ok;
}

int EXPORT(strongholds)(int limit) {
    StrongholdIter it;
    out_len = 0;
    if (g.dim != DIM_OVERWORLD) return 0;
    initFirstStronghold(&it, g.mc, g.seed);
    for (int i = 0; i < limit; i++) {
        int more = nextStronghold(&it, &g);
        put(it.pos.x); put(it.pos.z); put(0); put(0);
        if (more <= 0) break;
    }
    return out_len / 4;
}

int EXPORT(spawn)(void) {
    out_len = 0;
    Pos p = getSpawn(&g);
    put(p.x); put(p.z); put(surface_biome(p.x, p.z));
    return 1;
}

int EXPORT(biome_at)(int x, int y, int z) {
    return getBiomeAt(&g, 4, x >> 2, y >> 2, z >> 2);
}

// Underground survey

#define CHUNKS 11
#define WIDE (CHUNKS * 16)
#define TALL 384
#define ORE_KINDS 11

static uint8_t solid[WIDE * WIDE][TALL];
static uint8_t placed[WIDE * WIDE][TALL];
static int top[WIDE * WIDE];
static int counts[ORE_KINDS][TALL];
static uint8_t slice[WIDE * TALL];

static int ore_kind(int block) {
    switch (block) {
    case COAL_ORE: return 1;
    case COPPER_ORE: return 2;
    case IRON_ORE: return 3;
    case GOLD_ORE: return 4;
    case REDSTONE_ORE: return 5;
    case LAPIS_ORE: return 6;
    case DIAMOND_ORE: return 7;
    case EMERALD_ORE: return 8;
    case NETHER_QUARTZ_ORE: return 9;
    case NETHER_GOLD_ORE: return 4;
    case ANCIENT_DEBRIS: return 10;
    default: return 0;
    }
}

static int world_min(void) { return g.dim == DIM_OVERWORLD && g.mc >= MC_1_18 ? -64 : 0; }
static int world_tall(void) { return g.dim != DIM_OVERWORLD ? 128 : g.mc >= MC_1_18 ? 384 : 256; }

int *EXPORT(ore_counts)(void) { return &counts[0][0]; }
uint8_t *EXPORT(slice_pixels)(void) { return slice; }
int *EXPORT(surface)(void) { return top; }

static void make_ground(int cx, int cz) {
    int low = world_min(), tall = world_tall();
    memset(solid, 0, sizeof(solid));
    if (g.mc >= MC_1_14) {
        if (!terrain_ready) {
            if (!terrain) terrain = malloc(sizeof(*terrain));
            memset(terrain, 0, sizeof(*terrain));
            setupTerrainNoise(terrain, g.mc, 0);
            initTerrainNoise(terrain, g.seed, g.dim);
            terrain_ready = 1;
        }
        uint8_t (*blocks)[tall] = malloc((size_t) WIDE * WIDE * tall);
        generateRegion(terrain, cx, cz, CHUNKS, CHUNKS, (void *) blocks, 0, tall / 8, 0, 0);
        for (int i = 0; i < WIDE * WIDE; i++) memcpy(solid[i], blocks[i], tall);
        free(blocks);
    } else if (g.dim == DIM_OVERWORLD) {
        // No block-level terrain before 1.14, so fill up to the estimated surface.
        for (int i = 0; i < WIDE / 4; i++)
            for (int j = 0; j < WIDE / 4; j++) {
                float y = 64;
                mapApproxHeight(&y, 0, &g, &sn, cx * 4 + i, cz * 4 + j, 1, 1);
                int h = (int) y < 1 ? 1 : (int) y > tall ? tall : (int) y;
                for (int a = 0; a < 16; a++)
                    memset(solid[(i * 4 + a / 4) * WIDE + j * 4 + a % 4], 1, h);
            }
    } else {
        memset(solid, 1, sizeof(solid));
    }
    for (int i = 0; i < WIDE * WIDE; i++) {
        int y = tall - 1;
        while (y >= 0 && !solid[i][y]) y--;
        top[i] = y + low;
    }
}

static int touches_air(int x, int y, int z, int tall) {
#define AIR(a, b, c) ((a) >= 0 && (a) < WIDE && (c) >= 0 && (c) < WIDE && (b) >= 0 && (b) < tall && !solid[(a) * WIDE + (c)][b])
    return AIR(x - 1, y, z) || AIR(x + 1, y, z) || AIR(x, y - 1, z) || AIR(x, y + 1, z) || AIR(x, y, z - 1) || AIR(x, y, z + 1);
#undef AIR
}

// Places a vein and reports it as: kind, x, y, z, blocks
static void place(const Pos3 *pos, int n, int kind, int buried, int x0, int z0) {
    int low = world_min(), tall = world_tall(), count = 0;
    double sx = 0, sy = 0, sz = 0;
    for (int i = 0; i < n; i++) {
        int x = pos[i].x - x0, y = pos[i].y - low, z = pos[i].z - z0;
        if (x < 0 || x >= WIDE || z < 0 || z >= WIDE || y < 0 || y >= tall) continue;
        int col = x * WIDE + z;
        // The top few blocks are grass, dirt, or sand rather than stone.
        if (g.dim == DIM_OVERWORLD && pos[i].y > top[col] - 4) continue;
        if (!solid[col][y] || placed[col][y]) continue;
        if (buried && touches_air(x, y, z, tall)) continue;
        placed[col][y] = kind;
        counts[kind][y]++;
        count++;
        sx += pos[i].x; sy += pos[i].y; sz += pos[i].z;
    }
    if (!count) return;
    put(kind);
    put((int) round(sx / count)); put((int) round(sy / count)); put((int) round(sz / count));
    put(count);
}

// Ore settings used in a chunk, in the order the game applies them.
static int chunk_ores(const Generator *gen, int mc, int chunk_x, int chunk_z, OreConfig *list) {
    int biome = gen->mc >= MC_1_18 ? plains : getBiomeForOreGen(gen, chunk_x, chunk_z, 0);
    if (gen->dim == DIM_NETHER) biome = getBiomeForOreGen(gen, chunk_x, chunk_z, 0);
    // From 26.4, ice caves have their own ore settings. A chunk can hold both
    // kinds of biome, so list both and let the biome check pick by position.
    int split = gen->mc >= MC_26_4 && gen->dim == DIM_OVERWORLD;
    int n = 0;
    for (int t = 0; t < ORE_NUM * (1 + split); t++) {
        OreConfig c;
        int from = !split ? biome : t < ORE_NUM ? plains : ice_caves;
        if (!getOreConfig(t % ORE_NUM, mc, from, &c) || c.dim != gen->dim || !ore_kind(c.oreBlock)) continue;
        int known = 0;
        for (int k = 0; k < n; k++) known |= list[k].oreType == c.oreType && list[k].index == c.index && list[k].step == c.step;
        if (known) continue;
        int k = n++;
        while (k && (list[k - 1].step > c.step || (list[k - 1].step == c.step && list[k - 1].index > c.index))) {
            list[k] = list[k - 1];
            k--;
        }
        list[k] = c;
    }
    return n;
}

// Starts an ore's random sequence in a chunk and returns how many veins it tries.
static int start_ore(const Generator *gen, const OreConfig *c, int chunk_x, int chunk_z, RandomSource *rnd) {
    rnd->type = gen->mc <= MC_1_17 ? JAVA_RANDOM : XOROSHIRO_J;
    absSetSeed(rnd, getPopulationSeed(gen->mc, gen->seed, chunk_x * 16, chunk_z * 16) + c->index + 10000 * c->step);
    if (c->oreType == LargeDiamondOre) return absNextFloat(rnd) < 1.0F / c->repeatCount;
    if (c->oreType == LowerGoldOre) return absNextIntBetween(rnd, 0, 1);
    return c->repeatCount;
}

static int ore_fits(const Generator *gen, int mc, const OreConfig *c, Pos3 p) {
    int b = getBiomeAt(gen, 1, p.x, p.y, p.z);
    if (!isViableOreBiome(gen->mc, c->oreType, b)) return 0;
    if (gen->mc < MC_26_4) return 1;
    OreConfig local;
    return getOreConfig(c->oreType, mc, b, &local) && local.index == c->index && local.step == c->step;
}

// Surveys 11x11 chunks around a block. Returns the number of veins.
// ore_counts, slice_pixels, and surface hold the rest of the result.
int EXPORT(survey)(int bx, int bz) {
    int cx = floordiv(bx, 16) - CHUNKS / 2, cz = floordiv(bz, 16) - CHUNKS / 2;
    int low = world_min(), tall = world_tall();
    out_len = 0;
    memset(placed, 0, sizeof(placed));
    memset(counts, 0, sizeof(counts));
    make_ground(cx, cz);

    for (int i = -1; i <= CHUNKS && g.mc >= MC_1_13; i++)
        for (int j = -1; j <= CHUNKS; j++) {
            int chunk_x = cx + i, chunk_z = cz + j;
            OreConfig list[ORE_NUM * 2];
            int n = chunk_ores(&g, ore_mc, chunk_x, chunk_z, list);
            for (int t = 0; t < n; t++) {
                const OreConfig *c = &list[t];
                RandomSource rnd;
                // Same order of random calls as generateOres, kept apart per vein.
                int repeat = start_ore(&g, c, chunk_x, chunk_z, &rnd);
                for (int r = 0; r < repeat; r++) {
                    Pos3 p = generateBaseOrePosition(g.mc, c, chunk_x, chunk_z, &rnd);
                    if (!ore_fits(&g, ore_mc, c, p)) continue;
                    Pos3List vein;
                    createPos3List(&vein, 64);
                    generateOrePositions(&g, &sn, c, p, &rnd, &vein);
                    int buried = c->discardChanceOnAirExposure >= 1.0F || ore_kind(c->oreBlock) == 10;
                    if (c->oreType == EmeraldOre && g.mc <= MC_1_17)
                        for (int k = 0; k < vein.size; k++) place(&vein.pos3s[k], 1, 8, buried, cx * 16, cz * 16);
                    else
                        place(vein.pos3s, vein.size, ore_kind(c->oreBlock), buried, cx * 16, cz * 16);
                    freePos3List(&vein);
                }
            }
        }

    // Side view: terrain through the middle, ores from the middle chunk (16 deep).
    // 0 = air, 1 = rock, 2+ = ore kind + 1, 20 + = giant vein (20 copper, 21 iron)
    OreVeinParameters giant;
    int has_giant = g.dim == DIM_OVERWORLD && initOreVeinNoise(&giant, g.seed, g.mc);
    memset(slice, 0, sizeof(slice));
    int mid = CHUNKS / 2 * 16 + 8;
    for (int x = 0; x < WIDE; x++)
        for (int y = 0; y < tall; y++) {
            int v = solid[x * WIDE + mid][y];
            if (v) {
                v = 1;
                if (has_giant && y + low >= -60 && y + low <= 50) {
                    int b = getOreVeinBlockAt(cx * 16 + x, y + low, cz * 16 + mid, &giant);
                    if (b == COPPER_ORE || b == RAW_COPPER_BLOCK) v = 20;
                    if (b == IRON_ORE || b == RAW_IRON_BLOCK) v = 21;
                }
                for (int z = mid - 8; z < mid + 8; z++)
                    if (placed[x * WIDE + z][y]) v = placed[x * WIDE + z][y] + 1;
            }
            slice[y * WIDE + x] = v;
        }
    return out_len / 5;
}

// Giant copper and iron veins (1.18+) in 32-block cells around a point.
// Writes: kind (2 copper, 3 iron), x, y, z, samples
int EXPORT(giant_veins)(int bx, int bz, int radius) {
    OreVeinParameters p;
    out_len = 0;
    if (g.dim != DIM_OVERWORLD || !initOreVeinNoise(&p, g.seed, g.mc)) return 0;
    for (int cz = bz - radius; cz < bz + radius; cz += 32)
        for (int cx = bx - radius; cx < bx + radius; cx += 32) {
            int n[2] = {0, 0};
            double sx[2] = {0, 0}, sy[2] = {0, 0}, sz[2] = {0, 0};
            for (int z = cz; z < cz + 32; z += 4)
                for (int x = cx; x < cx + 32; x += 4)
                    for (int y = -58; y <= 50; y += 4) {
                        int b = getOreVeinBlockAt(x, y, z, &p);
                        if (b < 0) continue;
                        int k = y < -4;
                        n[k]++; sx[k] += x; sy[k] += y; sz[k] += z;
                    }
            for (int k = 0; k < 2; k++)
                if (n[k] >= 6) {
                    put(k + 2); put(sx[k] / n[k]); put(sy[k] / n[k]); put(sz[k] / n[k]); put(n[k]);
                }
        }
    return out_len / 5;
}

// Biome names and colours for the page's data file (used at build time).
const char *EXPORT(biome_name)(int version, int id) { return biome2str(VERSIONS[version], id); }
int EXPORT(slime)(int cx, int cz) { return isSlimeChunk(g.seed, cx, cz); }

#include "seedfind.c"
