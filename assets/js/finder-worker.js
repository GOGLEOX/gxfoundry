// Searches seeds for seed-finder.html. Runs in small slices so it can be paused.
// In:  { start: { version, rules, mode, seed, step, from, x, z, list } }, { go: true }, { stop: true }
// Out: { match }, { progress }, { done: true }, { error }

importScripts("seed-engine.js?v=2");

let going = false;
let setup = null;
let listAt = 0;
let budget = 400;
let reported = 0;
let turn = 0; // a new run ends the one before it

const signed = value => String(BigInt.asIntN(64, value));

function begin(options) {
  setup = options;
  listAt = 0;
  const { version, rules, mode, seed, step, from, x, z } = options;
  new Int32Array(engine.memory.buffer, engine.rule_buffer(), rules.length * 20).set(rules.flat());
  engine.find_setup(version, rules.length, mode === "random" ? 0 : 1, BigInt.asUintN(64, BigInt(seed)), BigInt(step), from, x, z);
}

function report() {
  const stats = new Int32Array(engine.memory.buffer, engine.find_stats(), 2 + setup.rules.length * 2);
  postMessage({ progress: Array.from(stats) });
  stats.fill(0);
  reported = performance.now();
}

function sendMatch() {
  postMessage({
    match: {
      seed: signed(engine.find_seed()),
      spawn: [engine.find_spawn_x(), engine.find_spawn_z()],
      found: Array.from(ints(engine.found_buffer(), setup.rules.length * 6))
    }
  });
}

function slice(mine) {
  if (mine !== turn) return;
  if (!going) return report();
  const began = performance.now();
  try {
    if (setup.mode === "list") {
      while (listAt < setup.list.length && performance.now() - began < 60) {
        if (engine.find_one(BigInt.asUintN(64, BigInt(setup.list[listAt++])))) sendMatch();
      }
      if (listAt >= setup.list.length) {
        going = false;
        report();
        return postMessage({ done: true });
      }
    } else {
      if (engine.find(budget)) sendMatch();
      // Aim for slices of about 50 ms
      const took = performance.now() - began;
      if (took < 25) budget = Math.min(budget * 2, 4000000);
      else if (took > 100) budget = Math.max(80, budget >> 1);
    }
  } catch (error) {
    going = false;
    return postMessage({ error: error.message });
  }
  if (performance.now() - reported > 250) report();
  setTimeout(slice, 0, mine);
}

onmessage = async ({ data }) => {
  try {
    await ready;
    if (data.start) {
      going = false;
      begin(data.start);
    }
    if (data.stop) going = false;
    if ((data.start || data.go) && !going) {
      going = true;
      slice(++turn);
    }
  } catch (error) {
    postMessage({ error: error.message });
  }
};
