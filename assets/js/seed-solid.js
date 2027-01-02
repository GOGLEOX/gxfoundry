// The 3D view of the seed map. seed-map.js decides where to look, seed-mesh.js makes the blocks,
// and this file draws them with WebGL and answers where things are on the screen.

const SOLID_TILE = 128;
const SOLID_STEPS = [4, 8, 16, 32, 64, 128, 256];
const FIELD = 40 * Math.PI / 180;
const SEA_LEVEL = 63;

const LAND_SHADER = [`#version 300 es
precision highp float;
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 colour;
uniform mat4 camera;
uniform vec3 origin;
uniform vec2 size;
out vec4 tint;
out vec3 away;
out vec3 spot;
flat out float kind;
void main() {
  vec3 at = vec3(place.x * size.x, place.y / 16.0, place.z * size.x);
  spot = at;
  at.y *= size.y;
  away = at + origin;
  tint = colour;
  kind = place.w;
  gl_Position = camera * vec4(away, 1.0);
}`, `#version 300 es
precision highp float;
in vec4 tint;
in vec3 away;
in vec3 spot;
flat in float kind;
uniform vec3 eye;
uniform vec3 haze;
uniform vec3 zenith;
uniform vec2 fog;
uniform float grain;
uniform float sunk;
out vec4 result;
float speck(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
void main() {
  vec3 colour = tint.rgb;
  float alpha = tint.a;
  vec3 ray = away - eye;
  float far = length(ray);
  if (kind > 2.5) {
    // Water picks up more sky the flatter you look across it
    float low = 1.0 - clamp(-ray.y / far, 0.0, 1.0);
    float shine = pow(low, 4.0) * 0.6;
    colour = mix(colour, mix(haze, zenith, 0.4), shine);
    alpha = mix(alpha, 1.0, shine);
    colour *= 0.985 + 0.03 * speck(floor(vec3(spot.xz * 0.5, 7.0)));
  } else if (grain > 0.0) {
    // Close up, each block gets its own shade, like the game's textures
    vec3 cell = floor(spot * (kind > 1.5 ? 2.0 : 1.0) + 0.01);
    colour *= 1.0 + (speck(cell + 0.5) - 0.5) * 0.16 * grain;
  }
  // Seen through water
  if (sunk > 0.0) {
    colour = mix(colour, vec3(0.2, 0.44, 0.66), 0.42);
    alpha = sunk;
  }
  float mist = smoothstep(fog.x, fog.y, far);
  result = vec4(mix(colour, haze, mist), sunk > 0.0 ? alpha * (1.0 - mist) : mix(alpha, 1.0, mist));
}`];

const SKY_SHADER = [`#version 300 es
precision highp float;
out vec2 spot;
void main() {
  spot = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(spot, 1.0, 1.0);
}`, `#version 300 es
precision highp float;
in vec2 spot;
uniform vec3 forward;
uniform vec3 up;
uniform vec3 right;
uniform vec2 spread;
uniform vec3 haze;
uniform vec3 zenith;
uniform float stars;
out vec4 result;
float speck(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec3 ray = normalize(forward + right * spot.x * spread.x + up * spot.y * spread.y);
  vec3 colour = mix(haze, zenith, pow(clamp(ray.y * 1.7, 0.0, 1.0), 0.7));
  if (stars > 0.0) colour += step(0.9985, speck(floor(vec2(atan(ray.z, ray.x) * 330.0, ray.y * 360.0)))) * 0.45;
  result = vec4(colour, 1.0);
}`];

const SKIES = {
  0: { haze: [0.77, 0.86, 0.94], zenith: [0.36, 0.58, 0.86], stars: 0 },
  1: { haze: [0.1, 0.08, 0.14], zenith: [0.035, 0.03, 0.055], stars: 1 }
};

class SolidMap {
  constructor(board) {
    this.board = board;
    this.tiles = new Map();
    this.models = new Map();
    this.ready = false;
    this.yaw = 0; // 0 looks north
    this.pitch = 42 * Math.PI / 180;
    this.lift = SEA_LEVEL; // height of the spot the camera turns around
    this.frame = 0;
    // Smaller is sharper. Phones get a little less detail.
    this.detail = matchMedia("(pointer: coarse)").matches ? 4.6 : 3.2;
    try {
      this.start();
    } catch {
      this.ready = false;
    }
    board.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      this.ready = false;
      this.onlost?.();
    });
    board.addEventListener("webglcontextrestored", () => {
      this.tiles.clear();
      this.models.clear();
      this.start();
      this.onlost?.();
    });
  }

  start() {
    const gl = this.gl = this.board.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!gl) return;
    const program = ([vertex, fragment]) => {
      const made = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(made, shader);
      }
      gl.linkProgram(made);
      const at = {};
      for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
        const { name } = gl.getActiveUniform(made, i);
        at[name] = gl.getUniformLocation(made, name);
      }
      return { made, at };
    };
    this.land = program(LAND_SHADER);
    this.sky = program(SKY_SHADER);
    this.corners = gl.createBuffer();
    this.cornerRoom = 0;
    this.empty = gl.createVertexArray();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.ready = true;
  }

  // Every square uses the same pattern of corners, so all tiles share one list
  needCorners(quads) {
    if (quads <= this.cornerRoom) return;
    const { gl } = this;
    this.cornerRoom = Math.max(quads, 1 << 17);
    const list = new Uint32Array(this.cornerRoom * 6);
    for (let i = 0; i < this.cornerRoom; i++) list.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, list, gl.STATIC_DRAW);
  }

  pack(bytes) {
    const { gl } = this;
    const quads = bytes.length / 48;
    if (!quads) return null;
    this.needCorners(quads);
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.SHORT, false, 12, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 12, 8);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.corners);
    gl.bindVertexArray(null);
    return { array, buffer, quads };
  }

  add(key, { land, water, ground, floor, low, high }, x, z, step) {
    if (!this.ready) return;
    this.tiles.set(key, { x, z, step, ground, floor, low, high, land: this.pack(land), water: this.pack(water), used: this.frame });
    this.trim();
  }

  free(part) {
    if (!part) return;
    this.gl.deleteBuffer(part.buffer);
    this.gl.deleteVertexArray(part.array);
  }

  drop(key) {
    const tile = this.tiles.get(key);
    this.free(tile.land);
    this.free(tile.water);
    this.tiles.delete(key);
  }

  trim() {
    const most = this.detail > 4 ? 48 : 90;
    if (this.tiles.size <= most) return;
    const oldest = [...this.tiles].sort(([, a], [, b]) => a.used - b.used);
    for (const [key, tile] of oldest.slice(0, this.tiles.size - most)) if (tile.used < this.frame) this.drop(key);
  }

  clear() {
    for (const key of [...this.tiles.keys()]) this.drop(key);
    for (const model of this.models.values()) this.free(model.part);
    this.models.clear();
    this.lift = SEA_LEVEL;
  }

  // Picks the structures that are close enough to draw as buildings.
  // places = [{ key, x, z, options }]
  stand(places) {
    this.standing = [];
    const { look, eye } = this;
    const perBlock = look.height / 2 / this.spread[1];
    const near = [];
    for (const place of places) {
      const size = MODEL_SIZES[place.key];
      if (!size) continue;
      const far = Math.hypot(place.x - look.x - eye[0], eye[1], place.z - look.z - eye[2]);
      if (size * perBlock / far > 7 && this.seen(place.x - size, place.z - size, size * 2 + 16, 30, 320)) near.push([far, place]);
    }
    near.sort(([a], [b]) => a - b);
    for (const [, place] of near.slice(0, 150)) {
      const id = `${place.key}|${place.x},${place.z}`;
      const half = Math.min(48, MODEL_SIZES[place.key]);
      // Sharper land moves the ground a little, so the building is set down again
      const step = Math.max(...[[0, 0], [-half, -half], [half, -half], [-half, half], [half, half]].map(([i, j]) => this.tileAt(place.x + i, place.z + j)?.step ?? 999));
      let model = this.models.get(id);
      if (step < 999 && (!model || step < model.step)) {
        this.free(model?.part);
        const made = buildModel(place.key, place.x, place.z, (i, j, floor) => this.groundAt(place.x + i, place.z + j, floor), place.options);
        model = { step, x: place.x, z: place.z, top: made?.top, part: made && this.pack(made.bytes) };
        model.sunk = UNDER_WATER.has(place.key) && (this.groundAt(place.x + 8, place.z + 8) ?? 0) > (this.groundAt(place.x + 8, place.z + 8, true) ?? 0);
        this.models.set(id, model);
      }
      if (!model?.part) continue;
      model.used = this.frame;
      this.standing.push(model);
    }
    if (this.models.size > 400) {
      for (const [id, model] of this.models) {
        if (model.used >= this.frame - 1) continue;
        this.free(model.part);
        this.models.delete(id);
      }
    }
  }

  // Height of the roof, where a building is drawn
  topOf(key, x, z) {
    const model = this.models.get(`${key}|${x},${z}`);
    return model?.part && model.used >= this.frame - 1 ? Math.max(model.top, model.sunk ? SEA_LEVEL : model.top) : undefined;
  }

  // Where a marker goes on the screen: over the roof if there is a building, or else on the ground
  markerAt(key, x, z) {
    const top = this.topOf(key, x, z);
    const middle = top === undefined ? 0 : MODEL_MIDDLES[key] || 0;
    return this.toScreen(x + middle, z + middle, top);
  }

  tileAt(x, z) {
    for (const step of SOLID_STEPS) {
      const size = SOLID_TILE * step;
      const tile = this.tiles.get(`${step}|${Math.floor(x / size)},${Math.floor(z / size)}`);
      if (tile) return tile;
    }
    return undefined;
  }

  // Ground height at a block, from the sharpest tile there is
  groundAt(x, z, floor) {
    const tile = this.tileAt(x, z);
    if (!tile) return undefined;
    const value = (floor ? tile.floor : tile.ground)[Math.floor((z - tile.z) / tile.step) * SOLID_TILE + Math.floor((x - tile.x) / tile.step)];
    return value === -999 ? null : value;
  }

  // Works out the camera. look = { x, z, zoom, width, height, dim }
  aim(look) {
    const { width, height, zoom } = look;
    this.look = look;
    const half = Math.tan(FIELD / 2);
    this.distance = zoom * height / 2 / half;
    // Far away, hills would look flat at their true height
    this.stretch = Math.min(3, Math.max(1, 1 + Math.log2(Math.max(zoom, 0.1)) * 0.3));
    const [sy, cy, sp, cp] = [Math.sin(this.yaw), Math.cos(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch)];
    this.forward = [sy * cp, -sp, -cy * cp];
    this.right = [cy, 0, sy];
    this.up = [sy * sp, cp, -cy * sp];
    // Places are measured from the spot being looked at, which keeps far seeds steady
    this.eye = this.forward.map(part => -part * this.distance);
    const under = this.groundAt(look.x + this.eye[0], look.z + this.eye[2]);
    const floor = ((under ?? SEA_LEVEL) - this.lift) * this.stretch + Math.max(4, this.distance * 0.03);
    if (this.eye[1] < floor) this.eye[1] = floor;
    this.reach = Math.max(900, this.distance * 5.5);
    const [near, far] = [Math.max(0.5, this.distance * 0.04), this.reach * 1.2];
    const wide = half * width / height;
    this.spread = [wide, half];
    const row = (axis, scale) => [...axis.map(part => part * scale), -axis.reduce((sum, part, i) => sum + part * this.eye[i], 0) * scale];
    const [a, b, f] = [row(this.right, 1 / wide), row(this.up, 1 / half), row(this.forward, 1)];
    const [p, q] = [(far + near) / (far - near), -2 * far * near / (far - near)];
    const depth = f.map((part, i) => part * p + (i === 3 ? q : 0));
    this.matrix = new Float32Array([0, 1, 2, 3].flatMap(i => [a[i], b[i], depth[i], f[i]]));
  }

  // Turning point height follows the ground. True while it is still settling.
  settle(now) {
    const target = this.groundAt(this.look.x, this.look.z);
    if (target === undefined) return false;
    const goal = target ?? SEA_LEVEL;
    const gap = goal - this.lift;
    if (Math.abs(gap) < 0.2) return false;
    this.lift += now ? gap : gap * 0.18;
    return true;
  }

  seen(x, z, size, low, high) {
    const { look, matrix, lift, stretch } = this;
    const out = [0, 0, 0, 0, 0];
    for (let i = 0; i < 8; i++) {
      const px = x + (i & 1 ? size : 0) - look.x;
      const pz = z + (i & 2 ? size : 0) - look.z;
      const py = ((i & 4 ? high : low) - lift) * stretch;
      const at = k => matrix[k] * px + matrix[k + 4] * py + matrix[k + 8] * pz + matrix[k + 12];
      const [cx, cy, cw] = [at(0), at(1), at(3)];
      if (cx < -cw) out[0]++;
      if (cx > cw) out[1]++;
      if (cy < -cw) out[2]++;
      if (cy > cw) out[3]++;
      if (cw < 0) out[4]++;
    }
    return out.every(count => count < 8);
  }

  // Splits the land into tiles: small and sharp nearby, large and plain far away
  plan() {
    const { look, eye, reach } = this;
    const wanted = [];
    const top = SOLID_STEPS.length - 1;
    const perBlock = look.height / 2 / this.spread[1];

    const visit = (level, tx, tz) => {
      const step = SOLID_STEPS[level];
      const size = SOLID_TILE * step;
      const [x, z] = [tx * size, tz * size];
      const key = `${step}|${tx},${tz}`;
      const tile = this.tiles.get(key);
      if (!this.seen(x, z, size, tile?.low ?? -40, tile?.high ?? 260)) return null;
      const dx = Math.max(x - look.x - eye[0], 0, look.x + eye[0] - x - size);
      const dz = Math.max(z - look.z - eye[2], 0, look.z + eye[2] - z - size);
      const far = Math.hypot(dx, dz, eye[1]);
      if (Math.hypot(dx, dz) > reach) return null;
      const node = { key, step, x, z, far, tile, parts: null };
      if (level > 0 && step * perBlock / far > this.detail) {
        node.parts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => visit(level - 1, tx * 2 + i, tz * 2 + j)).filter(Boolean);
      }
      if (!node.parts) wanted.push(node);
      // A few plain tiles first, so there is something to see while the rest load
      else if (!tile && node.parts.some(part => part.parts && part.parts.some(small => !small.parts))) wanted.push({ ...node, far: far * 0.2 });
      node.covered = Boolean(tile) || Boolean(node.parts) && node.parts.every(part => part.covered);
      return node;
    };

    const size = SOLID_TILE * SOLID_STEPS[top];
    const roots = [];
    for (let tz = Math.floor((look.z + eye[2] - reach) / size); tz * size < look.z + eye[2] + reach; tz++) {
      for (let tx = Math.floor((look.x + eye[0] - reach) / size); tx * size < look.x + eye[0] + reach; tx++) {
        const node = visit(top, tx, tz);
        if (node) roots.push(node);
      }
    }

    // Draw the sharpest complete cover, without overlaps
    this.shown = [];
    const choose = node => {
      const whole = node.parts && node.parts.every(part => part.covered);
      if (node.parts && (whole || !node.tile)) node.parts.forEach(choose);
      else if (node.tile) this.shown.push(node);
    };
    roots.forEach(choose);
    return wanted.filter(node => !node.tile);
  }

  draw() {
    if (!this.ready) return;
    const { gl, look } = this;
    this.frame++;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [width, height] = [Math.round(look.width * ratio), Math.round(look.height * ratio)];
    if (this.board.width !== width || this.board.height !== height) Object.assign(this.board, { width, height });
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const sky = SKIES[look.dim] || SKIES[0];

    gl.useProgram(this.sky.made);
    gl.bindVertexArray(this.empty);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    for (const name of ["forward", "up", "right"]) gl.uniform3fv(this.sky.at[name], this[name]);
    gl.uniform2fv(this.sky.at.spread, this.spread);
    gl.uniform3fv(this.sky.at.haze, sky.haze);
    gl.uniform3fv(this.sky.at.zenith, sky.zenith);
    gl.uniform1f(this.sky.at.stars, sky.stars);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    const { at, made } = this.land;
    gl.useProgram(made);
    gl.uniformMatrix4fv(at.camera, false, this.matrix);
    gl.uniform3fv(at.eye, this.eye);
    gl.uniform3fv(at.haze, sky.haze);
    gl.uniform3fv(at.zenith, sky.zenith);
    gl.uniform2f(at.fog, this.reach * 0.45, this.reach * 0.98);
    gl.uniform1f(at.grain, Math.min(1, Math.max(0, 1.6 - look.zoom)));
    const paint = (node, part) => {
      if (!part) return;
      gl.uniform3f(at.origin, node.x - look.x, -this.lift * this.stretch, node.z - look.z);
      gl.uniform2f(at.size, node.step / 64, this.stretch);
      gl.bindVertexArray(part.array);
      gl.drawElements(gl.TRIANGLES, part.quads * 6, gl.UNSIGNED_INT, 0);
    };
    for (const node of this.shown) {
      node.tile.used = this.frame;
      paint(node, node.tile.land);
    }
    const build = model => {
      gl.uniform3f(at.origin, model.x - look.x, -this.lift * this.stretch, model.z - look.z);
      gl.uniform2f(at.size, 1 / 16, this.stretch);
      gl.bindVertexArray(model.part.array);
      gl.drawElements(gl.TRIANGLES, model.part.quads * 6, gl.UNSIGNED_INT, 0);
    };
    const buildings = this.standing || [];
    gl.uniform1f(at.sunk, 0);
    for (const model of buildings) if (!model.sunk || model.top > SEA_LEVEL) build(model);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    for (const node of [...this.shown].sort((a, b) => b.far - a.far)) paint(node, node.tile.water);
    gl.depthMask(true);
    // Sunken ones show through the water
    gl.uniform1f(at.sunk, 0.62);
    for (const model of buildings) if (model.sunk) build(model);
    gl.uniform1f(at.sunk, 0);
    gl.bindVertexArray(null);
  }

  // Screen place of a block: [x, y, how large things look there], or null behind the camera
  toScreen(x, z, y = this.groundAt(x, z) ?? SEA_LEVEL) {
    const { look, matrix } = this;
    const [px, py, pz] = [x - look.x, (y - this.lift) * this.stretch, z - look.z];
    const at = k => matrix[k] * px + matrix[k + 4] * py + matrix[k + 8] * pz + matrix[k + 12];
    const depth = at(3);
    if (depth < this.distance * 0.05 || Math.hypot(px - this.eye[0], pz - this.eye[2]) > this.reach * 0.9) return null;
    return [(at(0) / depth + 1) * look.width / 2, (1 - at(1) / depth) * look.height / 2, this.distance / depth];
  }

  ray(px, py) {
    const [sx, sy] = [(px / this.look.width * 2 - 1) * this.spread[0], (1 - py / this.look.height * 2) * this.spread[1]];
    const line = this.forward.map((part, i) => part + this.right[i] * sx + this.up[i] * sy);
    const length = Math.hypot(...line);
    return line.map(part => part / length);
  }

  // Where a screen point meets a flat plane at the turning height, for dragging
  onPlane(px, py) {
    const line = this.ray(px, py);
    const far = line[1] < -0.02 ? Math.min(-this.eye[1] / line[1], this.distance * 3) : this.distance * 3;
    return [this.look.x + this.eye[0] + line[0] * far, this.look.z + this.eye[2] + line[2] * far];
  }

  // The first ground a screen point touches, or null for sky
  toWorld(px, py) {
    const line = this.ray(px, py);
    const { eye, look, lift, stretch } = this;
    const pace = this.distance / 160;
    for (let far = this.distance * 0.1, last = 0; far < this.reach; last = far, far += pace * Math.max(1, far / this.distance)) {
      const hit = distance => {
        const [x, z] = [look.x + eye[0] + line[0] * distance, look.z + eye[2] + line[2] * distance];
        const ground = this.groundAt(x, z);
        return ground !== null && (eye[1] + line[1] * distance) / stretch + lift <= (ground ?? SEA_LEVEL) ? [x, z] : null;
      };
      if (!hit(far)) continue;
      let [low, high] = [last, far];
      for (let i = 0; i < 8; i++) hit((low + high) / 2) ? high = (low + high) / 2 : low = (low + high) / 2;
      return hit(high).map(Math.floor);
    }
    return null;
  }

  turn(yaw, pitch) {
    this.yaw = (this.yaw + yaw + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    this.pitch = Math.min(1.54, Math.max(0.2, this.pitch + pitch));
  }
}
