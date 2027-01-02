// Loads the seed engine for seed-worker.js and finder-worker.js.

let engine;

const ready = fetch(`../wasm/seedmap.wasm?v=3`)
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
