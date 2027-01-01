// Runs the seed engine away from the page so the map stays smooth.
// Each message is { id, job, world: [engine, seed, dim], ...options }.

importScripts("seed-engine.js?v=1");

let world = "";

const jobs = {
  tile({ x, z, size, high = size, step, y }) {
    // One extra row and column on each side for shading across tile edges
    const wide = size + 2;
    const tall = high + 2;
    const made = engine.tile(x - step, z - step, wide, tall, step, y);
    return {
      biomes: made ? ints(engine.tile_biomes(), wide * tall) : null,
      heights: made === 2 ? new Float32Array(engine.memory.buffer, engine.tile_surface(), wide * tall).slice() : null
    };
  },

  structures({ types, x, z, size }) {
    return types.map(type => {
      const count = engine.structures(type, x, z, x + size, z + size);
      return ints(engine.result(), count * 4);
    });
  },

  slime({ x, z, size }) {
    const chunks = size / 16;
    const found = [];
    for (let j = 0; j < chunks; j++) {
      for (let i = 0; i < chunks; i++) {
        if (engine.slime(x / 16 + i, z / 16 + j)) found.push(x + i * 16, z + j * 16);
      }
    }
    return found;
  },

  spawn() {
    engine.spawn();
    return Array.from(ints(engine.result(), 3));
  },

  nearest({ type, x, z, radius }) {
    return engine.nearest(type, x, z, radius) ? Array.from(ints(engine.result(), 4)) : null;
  },

  strongholds({ limit }) {
    const count = engine.strongholds(limit);
    return ints(engine.result(), count * 4);
  },

  // Which biomes a version has, as [id, dimension] pairs
  biomes() {
    const list = [];
    for (let id = 0; id < 256; id++) {
      const dim = engine.biome_dim(Number(world.split(",")[0]), id);
      if (dim) list.push([id, dim - 2]);
    }
    return list;
  },

  // Ore blocks near the center of random worlds, lowest first
  typical({ kind, count }) {
    const [version, , dim] = world.split(",").map(Number);
    engine.find_setup(version, 0, 0, BigInt(Date.now()), 1n, 1, 0, 0);
    return Array.from({ length: count }, () => engine.typical_ore(kind, dim)).sort((a, b) => a - b);
  },

  biome({ x, y, z }) {
    return engine.biome_at(x, y, z);
  },

  survey({ x, z }) {
    const veins = engine.survey(x, z);
    const list = ints(engine.result(), veins * 5);
    const giants = engine.giant_veins(x, z, 384);
    return {
      veins: list,
      counts: ints(engine.ore_counts(), 11 * 384),
      slice: new Uint8Array(engine.memory.buffer, engine.slice_pixels(), 176 * 384).slice(),
      surface: ints(engine.surface(), 176 * 176),
      giants: ints(engine.result(), giants * 5)
    };
  }
};

onmessage = async ({ data }) => {
  try {
    await ready;
    const key = data.world.join();
    if (key !== world) {
      engine.init(data.world[0], BigInt.asUintN(64, BigInt(data.world[1])), data.world[2]);
      world = key;
    }
    postMessage({ id: data.id, result: jobs[data.job](data) });
  } catch (error) {
    world = "";
    postMessage({ id: data.id, error: error.message });
  }
};
