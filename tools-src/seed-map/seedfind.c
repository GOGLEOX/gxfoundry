// Seed search for seed-finder.html. Included by seedmap.c.
//
// Each seed goes through the cheapest checks first:
//   1. Structure positions, which need only the lower 48 bits and no biomes
//   2. Nether and End rules, and structure biomes near the world center
//   3. The real spawn point, then every rule measured from it

#include "features/stronghold.h"

#define MAX_RULES 16
#define RULE_INTS 20
#define MAX_POINTS 900

enum { R_STRUCT = 1, R_BIOME_AT, R_NEAR, R_COVER, R_VARIETY, R_PAIR, R_STRONGHOLD, R_FLAT, R_PEAK, R_ISLAND, R_SLIME, R_ORE, R_GIANT };
enum { MUST, AVOID, NICE };

typedef struct {
    int kind, want;
    int type, radius, amount;
    int style, flags;    // village or bastion style, and flags as in put_structure
    int other, distance; // second structure of a pair
    int dim;
    int spare[2];
    uint32_t mask[8];    // biomes
} Rule;

typedef struct { int ok, value, x, z, biome, flags; } Found;

// Sample points around the anchor, nearest first. Shared by rules with the same radius.
typedef struct {
    int radius, dim, step, n, levels, need_heights, old_scale;
    short dx[MAX_POINTS], dz[MAX_POINTS];
    int done;
    short ids[3][MAX_POINTS];
    float heights[MAX_POINTS];
} Grid;

typedef struct { Generator g; SurfaceNoise sn; int ready; } Dimension3;

static Rule rules[MAX_RULES];
static int order[MAX_RULES], grid_of[MAX_RULES], rule_count;
static Grid grids[MAX_RULES];
static int grid_count;
static Found found[MAX_RULES];
static int stats[2 + MAX_RULES * 2]; // seeds tried, seeds past step 1, then reached and passed per rule
static Dimension3 worlds[3];         // Nether, Overworld, End
static uint64_t seed_now, random_state, next_seed, seed_step;
static int find_mc, find_ore_mc, sequential, exact;
static int anchor_mode, anchor_x, anchor_z; // 0 spawn, 1 the given point
static int ax, az, spawn_known;
static Pos spawn_pos;
static uint64_t low_seen;
static int repeats_left;
static double tried, in_place; // for the whole search, while stats is cleared after each report

int *EXPORT(rule_buffer)(void) { return (int *) rules; }
int *EXPORT(found_buffer)(void) { return (int *) found; }
int *EXPORT(find_stats)(void) { return stats; }

static Dimension3 *in_dim(int dim) {
    Dimension3 *d = &worlds[dim + 1];
    if (!d->ready) {
        applySeed(&d->g, dim, seed_now);
        d->ready = 1;
        if (dim == DIM_END) initSurfaceNoise(&d->sn, DIM_END, seed_now, find_mc);
        else if (dim == DIM_OVERWORLD && find_mc <= MC_1_17) initSurfaceNoise(&d->sn, DIM_OVERWORLD, seed_now, find_mc);
    }
    return d;
}

static int anchor_for(int dim, int *z) {
    if (dim == DIM_END) { *z = 0; return 0; }
    *z = dim == DIM_NETHER ? floordiv(az, 8) : az;
    return dim == DIM_NETHER ? floordiv(ax, 8) : ax;
}

static double away2(int x, int z, int cx, int cz) {
    double dx = x - cx, dz = z - cz;
    return dx * dx + dz * dz;
}

static int has(const Rule *r, int id) { return id >= 0 && id < 256 && (r->mask[id >> 5] >> (id & 31) & 1); }

// Structures

static int cheap_count(int type, int cx, int cz, double radius, int stop) {
    StructureConfig c;
    if (!getStructureConfig(type, find_mc, &c)) return 0;
    int size = c.regionSize * 16, n = 0;
    int r = (int) radius;
    for (int j = floordiv(cz - r, size); j <= floordiv(cz + r, size); j++)
        for (int i = floordiv(cx - r, size); i <= floordiv(cx + r, size); i++) {
            Pos p;
            if (getStructurePos(type, find_mc, seed_now, i, j, &p) && away2(p.x, p.z, cx, cz) <= radius * radius && ++n >= stop) return n;
        }
    return n;
}

// Biome of a structure that really generates, or -1. Village biome is its style.
static int structure_at(const Rule *r, int type, int dim, Pos p, int *flags) {
    Dimension3 *d = in_dim(dim);
    *flags = 0;
    int id = isViableStructurePos(type, &d->g, p.x, p.z, 0);
    if (!id) return -1;
    if (type == End_City) { if (!isViableEndCityTerrain(&d->g, &d->sn, p.x, p.z)) return -1; }
    else if (!isViableStructureTerrain(type, &d->g, p.x, p.z)) return -1;
    if (type == Village) {
        StructureVariant v;
        if (getVariant(&v, type, find_mc, seed_now, p.x, p.z, id) && v.abandoned) *flags = 1;
        if (r && r->style && r->style - 1 != id) return -1;
    } else if (type == Igloo || type == Ruined_Portal || type == Bastion) {
        StructureVariant v;
        int b = type == Bastion ? 0 : getBiomeAt(&d->g, 4, (p.x + 8) >> 2, 80, (p.z + 8) >> 2);
        if (getVariant(&v, type, find_mc, seed_now, p.x, p.z, b)) {
            if (type == Bastion) { if (r && r->style && v.start != r->style - 1) return -1; id = v.start; }
            else *flags = (v.basement ? 2 : 0) | (v.giant ? 4 : 0);
        }
    }
    if (r && r->flags && !(*flags & r->flags)) return -1;
    return id;
}

// Counts real structures near a point. Fills f with the nearest one. Stops early if asked.
static int real_count(const Rule *r, int type, int dim, int cx, int cz, double radius, int stop, Found *f) {
    StructureConfig c;
    if (!getStructureConfig(type, find_mc, &c)) return 0;
    int size = c.regionSize * 16, n = 0, reach = (int) radius;
    double best = 1e18;
    for (int j = floordiv(cz - reach, size); j <= floordiv(cz + reach, size); j++)
        for (int i = floordiv(cx - reach, size); i <= floordiv(cx + reach, size); i++) {
            Pos p;
            int flags;
            if (!getStructurePos(type, find_mc, seed_now, i, j, &p)) continue;
            double d = away2(p.x, p.z, cx, cz);
            if (d > radius * radius) continue;
            int id = structure_at(r, type, dim, p, &flags);
            if (id < 0) continue;
            n++;
            if (f && d < best) { best = d; f->x = p.x; f->z = p.z; f->biome = id; f->flags = flags; }
            if (n >= stop) return n;
        }
    return n;
}

// Group of `amount` structures of two kinds with every one within `distance` of the first.
static int find_pair(const Rule *r, int cx, int cz, double radius, int real, Found *f) {
    StructureConfig c;
    if (!getStructureConfig(r->type, find_mc, &c)) return 0;
    int size = c.regionSize * 16, reach = (int) radius, best_group = 0;
    double best = 1e18;
    int need = r->amount < 2 ? 2 : r->amount;
    for (int j = floordiv(cz - reach, size); j <= floordiv(cz + reach, size); j++)
        for (int i = floordiv(cx - reach, size); i <= floordiv(cx + reach, size); i++) {
            Pos p;
            int flags;
            if (!getStructurePos(r->type, find_mc, seed_now, i, j, &p)) continue;
            double d = away2(p.x, p.z, cx, cz);
            if (d > radius * radius) continue;
            int same = r->other == r->type;
            int near = cheap_count(r->other, p.x, p.z, r->distance, need);
            if (near + !same < need) continue;
            if (!real) return need;
            if (structure_at(0, r->type, r->dim, p, &flags) < 0) continue;
            near = real_count(0, r->other, r->dim, p.x, p.z, r->distance, need, 0) + !same;
            if (near < need) continue;
            if (d < best) { best = d; best_group = near; f->x = p.x; f->z = p.z; f->flags = flags; }
        }
    return best_group;
}

// Biome and height samples

static void make_grid(Grid *q) {
    // Heights are slow before 1.18, so take fewer
    int step = q->radius / (q->need_heights && find_mc <= MC_1_17 ? 8 : 14);
    if (step < 8) step = 8;
    q->old_scale = 4;
    if (find_mc <= MC_1_17 && q->dim == DIM_OVERWORLD) q->old_scale = q->radius <= 300 ? 4 : q->radius <= 1500 ? 16 : 64;
    if (q->dim == DIM_END) q->old_scale = 16;
    step = (step + q->old_scale - 1) / q->old_scale * q->old_scale;
    q->step = step;
    q->n = 0;
    int reach = q->radius / step;
    static int keys[MAX_POINTS];
    for (int j = -reach; j <= reach; j++)
        for (int i = -reach; i <= reach; i++) {
            int d = i * i + j * j;
            if ((double) d * step * step > (double) q->radius * q->radius || q->n >= MAX_POINTS) continue;
            int k = q->n++;
            while (k && keys[k - 1] > d) { keys[k] = keys[k - 1]; q->dx[k] = q->dx[k - 1]; q->dz[k] = q->dz[k - 1]; k--; }
            keys[k] = d; q->dx[k] = i; q->dz[k] = j;
        }
}

static void sample(Grid *q, int upto) {
    if (upto > q->n) upto = q->n;
    if (q->done >= upto) return;
    int cz, cx = anchor_for(q->dim, &cz);
    Dimension3 *d = in_dim(q->dim);

    if (q->dim == DIM_OVERWORLD && find_mc >= MC_1_18) {
        static const int ys[3] = {320, 0, -51};
        static uint64_t dat[3];
        for (int k = q->done; k < upto; k++) {
            int64_t np[6];
            sampleBiomeNoise(&d->g.bn, np, floordiv(cx + q->dx[k] * q->step, 4), 0, floordiv(cz + q->dz[k] * q->step, 4), 0, SAMPLE_NO_BIOME);
            q->heights[k] = np[NP_DEPTH] / 76.0;
            int64_t depth = np[NP_DEPTH];
            for (int l = 0; l < 3; l++) {
                if (!(q->levels >> l & 1)) continue;
                np[NP_DEPTH] = depth - (int64_t) (10000.0 * ys[l] / 128.0);
                q->ids[l][k] = climateToBiome(find_mc, (const uint64_t *) np, &dat[l]);
            }
        }
        q->done = upto;
        return;
    }

    if (q->dim == DIM_NETHER) {
        for (int k = q->done; k < upto; k++)
            q->ids[0][k] = getBiomeAt(&d->g, 4, floordiv(cx + q->dx[k] * q->step, 4), 16, floordiv(cz + q->dz[k] * q->step, 4));
        q->done = upto;
        return;
    }

    // Older versions are far quicker in one block than point by point
    int s = q->old_scale, ratio = q->step / s, reach = q->radius / q->step * ratio, wide = reach * 2 + 1;
    Range r = {s, floordiv(cx, s) - reach, floordiv(cz, s) - reach, wide, wide, 16, 1};
    int *ids = allocCache(&d->g, r);
    genBiomes(&d->g, ids, r);
    for (int k = 0; k < q->n; k++) {
        q->ids[0][k] = ids[(q->dz[k] * ratio + reach) * wide + q->dx[k] * ratio + reach];
        if (q->need_heights) {
            q->heights[k] = 64;
            mapApproxHeight(&q->heights[k], 0, &d->g, &d->sn, floordiv(cx + q->dx[k] * q->step, 4), floordiv(cz + q->dz[k] * q->step, 4), 1, 1);
        }
    }
    free(ids);
    q->done = q->n;
}

static void point(const Grid *q, int k, Found *f) {
    int cz, cx = anchor_for(q->dim, &cz);
    f->x = cx + q->dx[k] * q->step;
    f->z = cz + q->dz[k] * q->step;
}

static int level_of(int id) {
    return id == deep_dark ? 2 : id == lush_caves || id == dripstone_caves || id == sulfur_caves || id == ice_caves ? 1 : 0;
}

static int levels_of(const Rule *r) {
    int levels = 0;
    for (int id = 0; id < 256; id++) if (has(r, id)) levels |= 1 << level_of(id);
    return levels ? levels : 1;
}

static int is_sea(int id) { return isOceanic(id) || id == river || id == frozen_river; }

static int biome_near(const Rule *r, Grid *q, Found *f) {
    int levels = levels_of(r);
    for (int k = 0; k < q->n; k++) {
        if (k >= q->done) sample(q, k + 24);
        for (int l = 0; l < 3; l++)
            if ((levels >> l & 1) && has(r, q->ids[l][k])) {
                point(q, k, f);
                f->biome = q->ids[l][k];
                return 1;
            }
    }
    return 0;
}

// Percent of the area covered. Gives up after a third if the target is out of reach.
static int biome_cover(const Rule *r, Grid *q, Found *f) {
    int levels = levels_of(r), l = levels & 1 ? 0 : levels & 2 ? 1 : 2, hits = 0, first = -1;
    for (int k = 0; k < q->n; k++) {
        if (k >= q->done) {
            if (r->want == MUST && hits + q->n - k < r->amount * q->n / 100.0) return hits * 100 / q->n;
            sample(q, k + 48);
        }
        if (!has(r, q->ids[l][k])) continue;
        hits++;
        if (first < 0) first = k;
    }
    if (first >= 0) { point(q, first, f); f->biome = q->ids[l][first]; }
    return (int) (hits * 100.0 / q->n + 0.5);
}

// Ores: blocks the game tries to place in 5x5 chunks

static int ore_blocks(int kind, int dim, int cx, int cz) {
    Dimension3 *d = in_dim(dim);
    int total = 0;
    for (int i = -2; i <= 2; i++)
        for (int j = -2; j <= 2; j++) {
            int chunk_x = floordiv(cx, 16) + i, chunk_z = floordiv(cz, 16) + j;
            OreConfig list[ORE_NUM * 2];
            int n = chunk_ores(&d->g, find_ore_mc, chunk_x, chunk_z, list);
            for (int t = 0; t < n; t++) {
                if (ore_kind(list[t].oreBlock) != kind) continue;
                RandomSource rnd;
                int repeat = start_ore(&d->g, &list[t], chunk_x, chunk_z, &rnd);
                for (int k = 0; k < repeat; k++) {
                    Pos3 p = generateBaseOrePosition(find_mc, &list[t], chunk_x, chunk_z, &rnd);
                    if (!ore_fits(&d->g, find_ore_mc, &list[t], p)) continue;
                    Pos3List vein;
                    createPos3List(&vein, 64);
                    generateOrePositions(&d->g, &d->sn, &list[t], p, &rnd, &vein);
                    total += vein.size;
                    freePos3List(&vein);
                }
            }
        }
    return total;
}

static int giant_near(int kind, int cx, int cz, int radius, Found *f) {
    OreVeinParameters p;
    if (!initOreVeinNoise(&p, seed_now, find_mc)) return 0;
    int low = kind == 2 ? 2 : -56, high = kind == 2 ? 48 : -10, cells = (radius + 31) / 32;
    double best = 1e18;
    for (int j = -cells; j < cells; j++)
        for (int i = -cells; i < cells; i++) {
            int x0 = cx + i * 32, z0 = cz + j * 32, hits = 0;
            double d = away2(x0 + 16, z0 + 16, cx, cz);
            if (d > (double) radius * radius || d >= best) continue;
            double sx = 0, sy = 0, sz = 0;
            for (int z = z0 + 3; z < z0 + 32; z += 6)
                for (int x = x0 + 3; x < x0 + 32; x += 6)
                    for (int y = low; y <= high; y += 6)
                        if (getOreVeinBlockAt(x, y, z, &p) >= 0) { hits++; sx += x; sy += y; sz += z; }
            if (hits < 5) continue;
            best = d;
            f->x = sx / hits; f->value = sy / hits; f->z = sz / hits;
        }
    return best < 1e18;
}

static int stronghold_eyes(Pos p) {
    static Piece pieces[1500];
    StructureSaltConfig salt = {0};
    getStructureSaltConfig(Stronghold, find_mc, plains, &salt);
    int n = getStrongholdLoot(pieces, 1500, salt, find_mc, seed_now, p.x >> 4, p.z >> 4);
    for (int i = 0; i < n; i++)
        if (pieces[i].type == SH_PORTAL_ROOM) return __builtin_popcount(pieces[i].additionalData & 0xfff);
    return 0;
}

// Checks one rule from the anchor and records what was found.
static int check_rule(int index) {
    const Rule *r = &rules[index];
    Found *f = &found[index];
    Grid *q = grid_of[index] >= 0 ? &grids[grid_of[index]] : 0;
    int cz, cx = anchor_for(r->dim, &cz), hit = 0;
    memset(f, 0, sizeof(*f));
    f->biome = -1;

    switch (r->kind) {
    case R_STRUCT:
        // Count them all so the result can say how many there are
        f->value = real_count(r, r->type, r->dim, cx, cz, r->radius, r->want == AVOID ? 1 : 99, f);
        hit = f->value >= (r->want == AVOID ? 1 : r->amount);
        break;
    case R_PAIR:
        f->value = find_pair(r, cx, cz, r->radius, 1, f);
        hit = f->value > 0;
        break;
    case R_BIOME_AT: {
        int l = level_of(0);
        int levels = levels_of(r);
        l = levels & 1 ? 320 : levels & 2 ? 0 : -51;
        f->biome = getBiomeAt(&in_dim(r->dim)->g, 4, floordiv(cx, 4), r->dim ? 16 : l >> 2, floordiv(cz, 4));
        f->x = cx; f->z = cz;
        hit = has(r, f->biome);
        break;
    }
    case R_NEAR:
        hit = biome_near(r, q, f);
        break;
    case R_COVER:
        f->value = biome_cover(r, q, f);
        hit = f->value >= r->amount;
        break;
    case R_VARIETY: {
        uint32_t seen[8] = {0};
        sample(q, q->n);
        for (int k = 0; k < q->n; k++) {
            int id = q->ids[0][k];
            if (!(seen[id >> 5] >> (id & 31) & 1)) { seen[id >> 5] |= 1u << (id & 31); f->value++; }
        }
        hit = f->value >= r->amount;
        break;
    }
    case R_FLAT: {
        // Share of the ground above water and within 5 blocks of the average height
        sample(q, q->n);
        double sum = 0;
        int n = 0, flat = 0;
        for (int k = 0; k < q->n; k++) if (q->heights[k] >= 62 && !is_sea(q->ids[0][k])) { sum += q->heights[k]; n++; }
        if (n * 100 < r->amount * q->n) break;
        for (int k = 0; k < q->n; k++) if (q->heights[k] >= 62 && !is_sea(q->ids[0][k]) && fabs(q->heights[k] - sum / n) <= 5) flat++;
        f->value = flat * 100 / q->n;
        f->x = cx; f->z = cz;
        hit = f->value >= r->amount;
        break;
    }
    case R_PEAK: {
        sample(q, q->n);
        int top_k = 0;
        for (int k = 1; k < q->n; k++) if (q->heights[k] > q->heights[top_k]) top_k = k;
        f->value = (int) q->heights[top_k];
        f->biome = q->ids[0][top_k];
        point(q, top_k, f);
        hit = f->value >= r->amount;
        break;
    }
    case R_ISLAND: {
        // Dry land in the middle, and sea all the way around past `radius`.
        // The grid reaches half as far again.
        sample(q, 1);
        if (is_sea(q->ids[0][0])) break;
        sample(q, q->n);
        int ring = 0, sea = 0, land = 0;
        for (int k = 0; k < q->n; k++) {
            double d2 = (double) (q->dx[k] * q->dx[k] + q->dz[k] * q->dz[k]) * q->step * q->step;
            int wet = isOceanic(q->ids[0][k]);
            if (d2 >= (double) r->radius * r->radius) { ring++; sea += wet; }
            else land += !wet;
        }
        f->value = land * 100 / q->n;
        f->x = cx; f->z = cz;
        hit = ring && sea >= ring * 0.97;
        break;
    }
    case R_SLIME: {
        int reach = r->radius / 16 + 1;
        for (int j = -reach; j <= reach; j++)
            for (int i = -reach; i <= reach; i++) {
                int x = floordiv(cx, 16) + i, z = floordiv(cz, 16) + j;
                if (away2(x * 16 + 8, z * 16 + 8, cx, cz) > (double) r->radius * r->radius || !isSlimeChunk(seed_now, x, z)) continue;
                if (!f->value++ || away2(x * 16 + 8, z * 16 + 8, cx, cz) < away2(f->x, f->z, cx, cz)) { f->x = x * 16 + 8; f->z = z * 16 + 8; }
            }
        hit = f->value >= r->amount;
        break;
    }
    case R_STRONGHOLD: {
        StrongholdIter it;
        initFirstStronghold(&it, find_mc, seed_now);
        for (int i = 0; i < 3; i++) {
            if (nextStronghold(&it, &in_dim(0)->g) < 0) break;
            if (away2(it.pos.x, it.pos.z, cx, cz) > (double) r->radius * r->radius) continue;
            int eyes = r->amount ? stronghold_eyes(it.pos) : 0;
            if (eyes < r->amount) continue;
            if (hit && away2(it.pos.x, it.pos.z, cx, cz) >= away2(f->x, f->z, cx, cz)) continue;
            f->x = it.pos.x; f->z = it.pos.z; f->value = eyes;
            hit = 1;
        }
        break;
    }
    case R_ORE:
        f->value = ore_blocks(r->type, r->dim, cx, cz);
        f->x = cx; f->z = cz;
        hit = f->value >= r->amount;
        break;
    case R_GIANT:
        hit = giant_near(r->type, cx, cz, r->radius, f);
        break;
    }
    return f->ok = hit;
}

static int passes(int index) {
    int hit = check_rule(index), want = rules[index].want;
    return want == MUST ? hit : want == AVOID ? !hit : 1;
}

// Step 1: can the structure positions work at all? Needs no biomes.
static int quick_ok(int slack) {
    for (int i = 0; i < rule_count; i++) {
        const Rule *r = &rules[order[i]];
        if (r->want != MUST) continue;
        int cz, cx = anchor_for(r->dim, &cz);
        double reach = r->radius + (r->dim == DIM_END ? 0 : r->dim == DIM_NETHER ? slack / 8 : slack);
        if (r->kind == R_STRUCT && cheap_count(r->type, cx, cz, reach, r->amount) < r->amount) return 0;
        if (r->kind == R_PAIR && !find_pair(r, cx, cz, reach, 0, 0)) return 0;
    }
    return 1;
}

// A rough scan for wanted surface biomes around the world center. It can miss
// small patches, so it only speeds up random searches.
static int biomes_likely(int slack) {
    if (find_mc < MC_1_18) return 1;
    Generator *gen = 0;
    for (int i = 0; i < rule_count; i++) {
        const Rule *r = &rules[order[i]];
        if (r->want != MUST || r->dim || (r->kind != R_NEAR && r->kind != R_COVER && r->kind != R_BIOME_AT) || !(levels_of(r) & 1)) continue;
        if (levels_of(r) != 1) continue;
        if (!gen) gen = &in_dim(0)->g;
        static uint64_t dat;
        int cz, cx = anchor_for(0, &cz), reach = r->radius + slack / 2, step = reach / 5 + 1, hit = 0;
        for (int ring = 0; ring <= 5 && !hit; ring++)
            for (int j = -ring; j <= ring && !hit; j++)
                for (int k = -ring; k <= ring && !hit; k += (abs(j) == ring || !ring) ? 1 : 2 * ring)
                    hit = has(r, sampleBiomeNoise(&gen->bn, 0, floordiv(cx + k * step, 4), 0, floordiv(cz + j * step, 4), &dat, SAMPLE_NO_SHIFT | SAMPLE_NO_DEPTH));
        stats[2 + order[i] * 2]++;
        if (!hit) return 0;
        stats[2 + order[i] * 2]--;
    }
    return 1;
}

static int full_check(int slack) {
    worlds[0].ready = worlds[1].ready = worlds[2].ready = 0;
    for (int i = 0; i < grid_count; i++) grids[i].done = 0;
    spawn_known = 0;
    ax = anchor_x; az = anchor_z;

    if (!anchor_mode) {
        // Step 2: a loose look around the world center before working out spawn.
        // Spawn can be further out, so this is left out when every seed counts.
        for (int i = 0; i < rule_count && !exact; i++) {
            const Rule *r = &rules[order[i]];
            if (r->want != MUST || r->kind != R_STRUCT || r->radius > 3000) continue;
            int cz, cx = anchor_for(r->dim, &cz);
            double reach = r->radius + (r->dim == DIM_END ? 0 : r->dim == DIM_NETHER ? slack / 8 : slack);
            stats[2 + order[i] * 2]++;
            if (real_count(r, r->type, r->dim, cx, cz, reach, r->amount, 0) < r->amount) return 0;
            stats[2 + order[i] * 2]--;
        }
        if (!exact && !biomes_likely(slack)) return 0;
        spawn_pos = getSpawn(&in_dim(0)->g);
        spawn_known = 1;
        ax = spawn_pos.x; az = spawn_pos.z;
    }

    // Step 3
    for (int pass = 0; pass < 2; pass++)
        for (int i = 0; i < rule_count; i++) {
            int k = order[i];
            if ((rules[k].want == NICE) != pass) continue;
            stats[2 + k * 2]++;
            int ok = passes(k);
            if (ok && (rules[k].want != NICE || found[k].ok)) stats[3 + k * 2]++;
            if (!ok) return 0;
        }
    if (!spawn_known) { spawn_pos = getSpawn(&in_dim(0)->g); spawn_known = 1; }
    return 1;
}

static uint64_t next_random(void) {
    uint64_t z = random_state += 0x9e3779b97f4a7c15ULL;
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

// Call after writing the rules. mode: 0 random from `start`, 1 in order from `start`.
int EXPORT(find_setup)(int version, int count, int mode, uint64_t start, uint64_t step, int from, int x, int z) {
    find_mc = VERSIONS[version];
    find_ore_mc = version == VERSION_1_20_1 ? MC_1_19_4 : find_mc;
    rule_count = count;
    sequential = exact = mode;
    tried = in_place = 0;
    random_state = next_seed = start;
    seed_step = step;
    anchor_mode = from; anchor_x = x; anchor_z = z;
    repeats_left = 0;
    memset(stats, 0, sizeof(stats));
    for (int i = 0; i < 3; i++) setupGenerator(&worlds[i].g, find_mc, 0);

    grid_count = 0;
    static const int cost[] = {0, 1, 0, 3, 4, 5, 2, 7, 5, 5, 4, 0, 9, 8};
    for (int i = 0; i < count; i++) {
        const Rule *r = &rules[i];
        int k = i;
        while (k && cost[rules[order[k - 1]].kind] * 10000 + rules[order[k - 1]].radius > cost[r->kind] * 10000 + r->radius) { order[k] = order[k - 1]; k--; }
        order[k] = i;

        grid_of[i] = -1;
        int terrain_rule = r->kind == R_FLAT || r->kind == R_PEAK;
        if (!terrain_rule && r->kind != R_NEAR && r->kind != R_COVER && r->kind != R_VARIETY && r->kind != R_ISLAND) continue;
        int radius = r->kind == R_ISLAND ? r->radius * 3 / 2 : r->radius;
        for (int j = 0; j < grid_count; j++)
            if (grids[j].radius == radius && grids[j].dim == r->dim && (find_mc >= MC_1_18 || grids[j].need_heights == terrain_rule)) grid_of[i] = j;
        if (grid_of[i] < 0) {
            grid_of[i] = grid_count;
            grids[grid_count] = (Grid) {.radius = radius, .dim = r->dim, .need_heights = terrain_rule};
            make_grid(&grids[grid_count++]);
        }
        Grid *q = &grids[grid_of[i]];
        q->levels |= r->kind == R_NEAR || r->kind == R_COVER ? levels_of(r) : 1;
    }
    return 1;
}

// Tries seeds until one fits or the work budget runs out. Returns 1 on a match.
int EXPORT(find)(int budget) {
    int slack = anchor_mode ? 0 : 320;
    while (budget > 0) {
        int again = repeats_left > 0;
        if (again) {
            // Same lower 48 bits, so the structure positions are known to fit
            repeats_left--;
            seed_now = low_seen | next_random() << 48;
        } else if (sequential) {
            seed_now = next_seed;
            next_seed += seed_step;
        } else seed_now = next_random();

        stats[0]++; tried++;
        budget--;
        ax = anchor_x; az = anchor_z;
        if (!again && !(exact && !anchor_mode) && !quick_ok(slack)) continue;
        if (!again) {
            stats[1]++; in_place++;
            // When good positions are rare, try them with more biome layouts
            double rarity = tried / in_place;
            if (!sequential && rarity >= 20) {
                low_seen = seed_now & 0xffffffffffffULL;
                repeats_left = rarity >= 400 ? 200 : (int) (rarity / 2);
            }
        }
        budget -= 40;
        if (full_check(slack)) { repeats_left = 0; return 1; }
    }
    return 0;
}

// Checks one given seed.
int EXPORT(find_one)(uint64_t seed) {
    seed_now = seed;
    exact = 1;
    stats[0]++; stats[1]++;
    ax = anchor_x; az = anchor_z;
    return full_check(0);
}

uint64_t EXPORT(find_seed)(void) { return seed_now; }
int EXPORT(find_spawn_x)(void) { return spawn_pos.x; }
int EXPORT(find_spawn_z)(void) { return spawn_pos.z; }

// Ore blocks around spawn for one random seed, to show what is typical.
int EXPORT(typical_ore)(int kind, int dim) {
    seed_now = next_random();
    worlds[0].ready = worlds[1].ready = worlds[2].ready = 0;
    return ore_blocks(kind, dim, 0, 0);
}

// 0 if the biome is not in this version, otherwise its dimension + 2
int EXPORT(biome_dim)(int version, int id) {
    int mc = VERSIONS[version];
    if (!biomeExists(mc, id)) return 0;
    int dim = getDimension(id);
    if (dim == DIM_OVERWORLD && !isOverworld(mc, id)) return 0;
    return dim == DIM_UNDEF ? 0 : dim + 2;
}
