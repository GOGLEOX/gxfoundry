// Runs the seed engine away from the page so the map stays smooth.
// Each message is { id, job, world: [engine, seed, dim], ...options }.

let engine;
let world = "";

const ready = fetch(`../wasm/seedmap.wasm?v=1`)
  .then(response => {
    if (!response.ok) throw new Error("The seed engine didn't load.");
    return response.arrayBuffer();
  })
  .then(bytes => WebAssembly.compile(bytes))
  .then(module => {
    // The engine never touches files. These only answer the C library's start-up questions.
    const imports = {};
    for (const { module: group, name } of WebAssembly.Module.imports(module)) {
      (imports[group] ||= {})[name] = () => 8;
    }
    const wasi = imports.wasi_snapshot_preview1 ||= {};
    wasi.environ_sizes_get = (count, size) => {
      const view = new DataView(engine.memory.buffer);
      view.setUint32(count, 0, true);
      view.setUint32(size, 0, true);
      return 0;
    };
    wasi.environ_get = () => 0;
    wasi.proc_exit = () => { throw new Error("The seed engine stopped."); };
    return WebAssembly.instantiate(module, imports);
  })
  .then(instance => {
    engine = instance.exports;
    if (engine._initialize) engine._initialize();
  });

const ints = (pointer, length) => new Int32Array(engine.memory.buffer, pointer, length).slice();

const jobs = {
  tile({ x, z, size, step, y }) {
    // One extra row and column on each side for shading across tile edges
    const wide = size + 2;
    const made = engine.tile(x - step, z - step, wide, wide, step, y);
    return {
      biomes: made ? ints(engine.tile_biomes(), wide * wide) : null,
      heights: made === 2 ? new Float32Array(engine.memory.buffer, engine.tile_surface(), wide * wide).slice() : null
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
