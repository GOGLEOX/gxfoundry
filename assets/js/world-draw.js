// Draws the world for world-viewer.html with WebGL 2. world-viewer.js decides what to show and where to look.

const BLOCK_SHADER = [`#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 place;
layout(location = 1) in uint sheet;
layout(location = 2) in vec2 spot;
layout(location = 3) in vec4 tint;
layout(location = 4) in vec4 light;
uniform mat4 camera;
uniform mat4 sunView;
uniform vec3 origin;
uniform vec2 shift;
out vec3 at;
out vec3 uv;
out vec3 colour;
out vec3 lit;
out vec3 shadowAt;
out vec2 world;
flat out int side;
flat out int flags;
void main() {
  vec3 p = place / 16.0;
  at = p + origin;
  world = p.xz + shift;
  uv = vec3(spot / 256.0, float(sheet));
  colour = pow(tint.rgb, vec3(2.2));
  side = int(tint.a * 255.0 + 0.5);
  lit = light.rgb;
  flags = int(light.a * 255.0 + 0.5);
  shadowAt = (sunView * vec4(at, 1.0)).xyz * 0.5 + 0.5;
  gl_Position = camera * vec4(at, 1.0);
}`, `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler2DShadow;
in vec3 at;
in vec3 uv;
in vec3 colour;
in vec3 lit;
in vec3 shadowAt;
in vec2 world;
flat in int side;
flat in int flags;
uniform sampler2DArray sheets;
uniform sampler2DShadow shadow;
uniform vec3 sun;
uniform vec3 sunColour;
uniform vec3 skyColour;
uniform vec3 haze;
uniform vec3 zenith;
uniform vec3 base;
uniform vec2 fog;
uniform float lamps;
uniform float clear;
uniform float shadows;
uniform float sheetSize;
out vec4 result;
const vec3 WAYS[7] = vec3[7](vec3(0, -1, 0), vec3(0, 1, 0), vec3(0, 0, -1), vec3(0, 0, 1), vec3(-1, 0, 0), vec3(1, 0, 0), vec3(0, 1, 0));
float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float soft(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(speck(i), speck(i + vec2(1, 0)), f.x), mix(speck(i + vec2(0, 1)), speck(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 steps = uv.xy * sheetSize;
  float level = 0.5 * log2(max(dot(dFdx(steps), dFdx(steps)), dot(dFdy(steps), dFdy(steps))) + 1e-6);
  // Crisp pixels up close, with soft edges between them
  vec3 spot = uv;
  if (sheetSize < 40.0 && level < 0.0) {
    vec2 seam = floor(steps + 0.5);
    spot.xy = (seam + clamp((steps - seam) / max(fwidth(steps), 1e-4), -0.5, 0.5)) / sheetSize;
  }
  vec4 look = textureGrad(sheets, spot, dFdx(uv.xy), dFdy(uv.xy));
  vec3 tint = colour;
  float alpha = 1.0;
  if ((flags & 1) != 0) tint = mix(vec3(1.0), colour, clamp((1.0 - look.a) * 1.8, 0.0, 1.0));
  else if (clear > 0.5) alpha = look.a;
  // See-through leaves and grass fill in with distance instead of fading away
  else if ((flags & 16) != 0) tint *= mix(0.3, 1.0, smoothstep(0.3, 0.7, look.a));
  else if (look.a < clamp(0.5 - level * 0.13, 0.12, 0.5)) discard;

  vec3 normal = WAYS[side];
  float far = length(at);
  vec3 ray = at / far;
  vec3 paint = pow(look.rgb, vec3(2.2)) * tint;
  bool water = (flags & 4) != 0;
  if (water && side == 1) {
    float a = soft(world * 0.35) + soft(world * 0.9 + 9.0) * 0.5;
    float b = soft(world * 0.35 + 40.0) + soft(world * 0.9 + 70.0) * 0.5;
    float calm = 0.1 * smoothstep(900.0, 60.0, far);
    normal = normalize(vec3((a - 0.75) * calm, 1.0, (b - 0.75) * calm));
  }

  float facing = side == 6 ? 0.55 + 0.25 * sun.y : max(dot(normal, sun), 0.0);
  float shade = 1.0;
  if (shadows > 0.5 && facing > 0.0) {
    vec3 s = shadowAt;
    float edge = max(abs(s.x - 0.5), abs(s.y - 0.5));
    if (edge < 0.5 && s.z < 1.0) {
      float lean = 0.0006 + 0.0012 * (1.0 - facing);
      float sum = 0.0;
      vec2 cell = 1.0 / vec2(textureSize(shadow, 0));
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += texture(shadow, vec3(s.xy + vec2(i, j) * cell, s.z - lean));
      shade = mix(sum / 9.0, 1.0, smoothstep(0.42, 0.5, edge));
    }
  }
  float day = lit.x / (3.0 - 2.0 * lit.x);
  float lamp = lit.y / (3.4 - 2.4 * lit.y);
  float ao = lit.z * lit.z * 0.55 + lit.z * 0.45;
  float tone = side == 1 || side == 6 ? 1.0 : side == 0 ? 0.55 : side < 4 ? 0.82 : 0.72;
  vec3 glow = skyColour * day * tone * ao + sunColour * facing * shade * smoothstep(0.35, 0.95, lit.x) * mix(ao, 1.0, 0.5)
    + vec3(1.0, 0.62, 0.3) * lamp * lamps * ao + base * ao * tone;
  vec3 shown = paint * glow;
  if ((flags & 2) != 0) shown = max(shown, paint * (0.9 + 0.7 * lamps));
  if (water) {
    float flat1 = 1.0 - clamp(-dot(ray, normal), 0.0, 1.0);
    float shine = side == 1 ? 0.03 + 0.97 * pow(flat1, 5.0) : 0.05;
    vec3 back = reflect(ray, normal);
    vec3 above = mix(haze, zenith, pow(clamp(back.y * 1.6, 0.0, 1.0), 0.6));
    if (clear > 0.5) { shown *= 0.55; alpha = 0.66; }
    shown = mix(shown, above * max(day, 0.08), shine * 0.8);
    shown += sunColour * pow(max(dot(back, sun), 0.0), 260.0) * 2.2 * shade * day;
    alpha = mix(alpha, 1.0, shine);
  }
  float mist = smoothstep(fog.x, fog.y, far);
  mist = mist * mist;
  shown = mix(shown, haze, mist);
  if (clear > 0.5) alpha = mix(alpha, 1.0, mist);
  shown = shown * (1.0 + shown * 0.12) / (1.0 + shown * 0.72);
  result = vec4(pow(shown, vec3(1.0 / 2.2)), alpha);
}`];

const SHADOW_SHADER = [`#version 300 es
precision highp float;
layout(location = 0) in vec3 place;
layout(location = 1) in uint sheet;
layout(location = 2) in vec2 spot;
layout(location = 4) in vec4 light;
uniform mat4 sunView;
uniform vec3 origin;
out vec3 uv;
flat out int flags;
void main() {
  uv = vec3(spot / 256.0, float(sheet));
  flags = int(light.a * 255.0 + 0.5);
  gl_Position = sunView * vec4(place / 16.0 + origin, 1.0);
}`, `#version 300 es
precision mediump float;
precision highp sampler2DArray;
in vec3 uv;
flat in int flags;
uniform sampler2DArray sheets;
void main() { if ((flags & 1) == 0 && textureLod(sheets, uv, 0.0).a < 0.5) discard; }`];

const HEAVEN_SHADER = [`#version 300 es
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
uniform vec3 sun;
uniform vec3 sunColour;
uniform vec3 eye;
uniform float stars;
uniform float clouds;
out vec4 result;
float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float soft(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(speck(i), speck(i + vec2(1, 0)), f.x), mix(speck(i + vec2(0, 1)), speck(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec3 ray = normalize(forward + right * spot.x * spread.x + up * spot.y * spread.y);
  vec3 c = mix(haze, zenith, pow(clamp(ray.y * 1.6, 0.0, 1.0), 0.6));
  float near = max(dot(ray, sun), 0.0);
  c += sunColour * (pow(near, 8.0) * 0.06 + pow(near, 90.0) * 0.16);
  // The sun and moon are square, like in the game
  vec3 side = normalize(cross(sun, vec3(0.0, 0.0, 1.0)));
  vec3 top = cross(side, sun);
  float a = dot(ray, sun);
  if (a > 0.9) { vec2 q = abs(vec2(dot(ray, side), dot(ray, top))) / a; if (max(q.x, q.y) < 0.055) c = mix(c, vec3(1.0, 0.95, 0.8) * (1.5 + sunColour * 0.5), smoothstep(-0.06, 0.02, ray.y)); }
  if (a < -0.9) { vec2 q = abs(vec2(dot(ray, side), dot(ray, top))) / -a; if (max(q.x, q.y) < 0.04) c = mix(c, vec3(0.75, 0.8, 0.9), stars); }
  if (stars > 0.0 && ray.y > -0.1) {
    vec3 n = abs(ray);
    vec2 p = n.y > n.x && n.y > n.z ? ray.xz / n.y : n.x > n.z ? ray.yz / n.x + 7.0 : ray.xy / n.z + 13.0;
    vec2 cell = floor(p * 90.0);
    c += step(0.9955, speck(cell)) * speck(cell + 3.0) * stars * 0.9;
  }
  if (clouds > 0.0) {
    float high = 196.0 - eye.y;
    float far = high / ray.y;
    if (far > 0.0 && far < 6000.0) {
      vec2 p = floor((eye.xz + ray.xz * far) / 12.0);
      float puff = soft(p * 0.14) * 0.65 + soft(p * 0.4 + 20.0) * 0.35;
      c = mix(c, (vec3(0.5) * zenith + haze * 0.5 + sunColour * 0.34) * 1.05, smoothstep(0.55, 0.57, puff) * 0.82 * smoothstep(6000.0, 1200.0, far) * clouds);
    }
  }
  c = c * (1.0 + c * 0.12) / (1.0 + c * 0.72);
  result = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`];

const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Sky and light for a time of day. 0 is sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight.
function skyAt(time, place) {
  if (place === "nether") return { sun: [0.3, 0.9, 0.3], sunColour: [0, 0, 0], skyColour: [0.5, 0.3, 0.26], haze: [0.12, 0.025, 0.015], zenith: [0.09, 0.02, 0.015], base: [0.3, 0.2, 0.17], stars: 0, clouds: 0, lamps: 1, shadows: false };
  if (place === "end") return { sun: [0.3, 0.9, 0.3], sunColour: [0.34, 0.3, 0.42], skyColour: [0.4, 0.36, 0.5], haze: [0.035, 0.022, 0.055], zenith: [0.012, 0.009, 0.022], base: [0.1, 0.09, 0.12], stars: 0.6, clouds: 0, lamps: 1, shadows: true };
  const turn = time * Math.PI * 2;
  const lean = 0.42;
  const sun = [Math.cos(turn), Math.sin(turn) * Math.cos(lean), Math.sin(turn) * Math.sin(lean)];
  const high = sun[1];
  const day = Math.max(0, Math.min(1, (high + 0.08) / 0.34));
  const dusk = Math.max(0, 1 - Math.abs(high - 0.04) / 0.3);
  const night = { haze: [0.018, 0.027, 0.055], zenith: [0.005, 0.008, 0.02], skyColour: [0.05, 0.07, 0.13] };
  const noon = { haze: [0.62, 0.77, 0.95], zenith: [0.13, 0.33, 0.78], skyColour: [0.5, 0.62, 0.82] };
  const moon = high < -0.02;
  return {
    sun: moon ? sun.map(v => -v) : sun, disc: sun,
    sunColour: moon ? [0.06, 0.08, 0.14].map(v => v * Math.min(1, -high * 4)) : blend([2.1, 0.85, 0.32], [1.75, 1.6, 1.36], Math.max(0, Math.min(1, high * 2.4))).map(v => v * Math.max(0, Math.min(1, high * 7 + 0.1))),
    skyColour: blend(blend(night.skyColour, noon.skyColour, day), [0.5, 0.4, 0.42], dusk * 0.4),
    haze: blend(blend(night.haze, noon.haze, day), [0.95, 0.5, 0.26], dusk * 0.62), zenith: blend(blend(night.zenith, noon.zenith, day), [0.24, 0.24, 0.5], dusk * 0.45),
    base: blend([0.022, 0.025, 0.034], [0.055, 0.056, 0.062], day), stars: 1 - day, clouds: 1, lamps: 1.5 - day * 0.7, shadows: true
  };
}

class WorldView {
  constructor(board) {
    this.board = board;
    this.tiles = new Map(); // full detail, by "x,z"
    this.far = new Map(); // whole regions, by "x,z"
    this.sheets = []; // textures, kept so they can be sent again
    this.sheetSize = 16;
    this.ready = false;
    this.time = 0.36;
    this.place = "overworld";
    this.cut = 9999;
    this.reach = 2600;
    this.phone = matchMedia("(pointer: coarse)").matches;
    this.eye = [0, 80, 0];
    this.yaw = 0;
    this.pitch = 0.4;
    this.field = 60 * Math.PI / 180;
    try { this.start(); } catch (error) { console.error(error); }
    board.addEventListener("webglcontextlost", event => { event.preventDefault(); this.ready = false; });
    board.addEventListener("webglcontextrestored", () => {
      this.tiles.clear();
      this.far.clear();
      this.start();
      this.onrestore?.();
    });
  }

  start() {
    const gl = this.gl = this.board.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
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
      if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(made));
      const at = {};
      for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(made, i); at[name] = gl.getUniformLocation(made, name); }
      return { made, at };
    };
    this.blocks = program(BLOCK_SHADER);
    this.shade = program(SHADOW_SHADER);
    this.heaven = program(HEAVEN_SHADER);
    this.empty = gl.createVertexArray();
    this.corners = gl.createBuffer();
    this.cornerRoom = 0;
    this.book = gl.createTexture();
    this.room = 0;
    this.most = Math.min(2048, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS));
    this.smooth = gl.getExtension("EXT_texture_filter_anisotropic");

    this.shadowSize = this.phone ? 1536 : 3072;
    this.shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowFrame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFrame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.ready = true;
    this.sendSheets();
    this.shadowStale = true;
  }

  // Textures

  clearSheets(size) {
    this.sheets = [];
    this.sheetSize = size;
    this.room = 0;
    this.sheetsStale = true;
  }

  // Returns the number of a new texture
  addSheet(data) {
    if (this.sheets.length >= this.most) return this.most - 1;
    this.sheets.push(data);
    this.sheetsStale = true;
    return this.sheets.length - 1;
  }

  sendSheets() {
    if (!this.ready || !this.sheets.length) return;
    const { gl, sheetSize: size } = this;
    const need = Math.min(this.most, Math.max(256, 2 ** Math.ceil(Math.log2(this.sheets.length))));
    gl.activeTexture(gl.TEXTURE0);
    let from = this.sent || 0;
    if (need > this.room || this.sentSize !== size) {
      gl.deleteTexture(this.book);
      this.book = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.book);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, gl.RGBA8, size, size, need);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (this.smooth) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.smooth.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      this.room = need;
      this.sentSize = size;
      from = 0;
    } else gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.book);
    for (let i = from; i < this.sheets.length; i++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(this.sheets[i].buffer));
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.sent = this.sheets.length;
    this.sheetsStale = false;
  }

  // Land

  pack(bytes) {
    const quads = bytes ? bytes.length / 80 : 0;
    if (!quads) return null;
    const { gl } = this;
    if (quads > this.cornerRoom) {
      this.cornerRoom = Math.max(quads, 1 << 17);
      const list = new Uint32Array(this.cornerRoom * 6);
      for (let i = 0; i < this.cornerRoom; i++) { const k = i * 6; const v = i * 4; list[k] = v; list[k + 1] = v + 1; list[k + 2] = v + 2; list[k + 3] = v; list[k + 4] = v + 2; list[k + 5] = v + 3; }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.corners);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, list, gl.STATIC_DRAW);
    }
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
    for (let i = 0; i < 5; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 20, 0);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, 20, 6);
    gl.vertexAttribPointer(2, 2, gl.SHORT, false, 20, 8);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 20, 12);
    gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 20, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.corners);
    gl.bindVertexArray(null);
    return { array, buffer, quads };
  }

  free(part) {
    if (!part) return;
    this.gl.deleteBuffer(part.buffer);
    this.gl.deleteVertexArray(part.array);
  }

  addTile(key, x, z, made) {
    this.dropTile(key);
    this.tiles.set(key, { x, z, low: made.low, high: made.high, ground: made.ground, land: this.pack(made.land), clear: this.pack(made.clear) });
    this.shadowStale = true;
  }

  dropTile(key) {
    const tile = this.tiles.get(key);
    if (!tile) return;
    this.free(tile.land);
    this.free(tile.clear);
    this.tiles.delete(key);
    this.shadowStale = true;
  }

  addFar(key, x, z, step, made) {
    this.dropFar(key);
    this.far.set(key, { x, z, step, low: made.low, high: made.high, starts: made.starts, land: this.pack(made.land) });
  }

  dropFar(key) {
    const one = this.far.get(key);
    if (one) this.free(one.land);
    this.far.delete(key);
  }

  clear() {
    for (const key of [...this.tiles.keys()]) this.dropTile(key);
    for (const key of [...this.far.keys()]) this.dropFar(key);
  }

  // The lowest spot open to the sky, where it's known
  groundAt(x, z) {
    const [tx, tz] = [Math.floor(x / 64) * 64, Math.floor(z / 64) * 64];
    const tile = this.tiles.get(`${tx},${tz}`);
    return tile?.ground ? tile.ground[(Math.floor(z) - tz) * 64 + Math.floor(x) - tx] : undefined;
  }

  // Camera

  aim(width, height) {
    this.width = width;
    this.height = height;
    const half = Math.tan(this.field / 2);
    const [sy, cy, sp, cp] = [Math.sin(this.yaw), Math.cos(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch)];
    this.forward = [sy * cp, -sp, -cy * cp];
    this.right = [cy, 0, sy];
    this.up = [sy * sp, cp, -cy * sp];
    this.spread = [half * width / height, half];
    const [near, far] = [0.1, this.reach * 1.3];
    const [a, b, f] = [this.right.map(v => v / this.spread[0]), this.up.map(v => v / half), this.forward];
    const [p, q] = [(far + near) / (far - near), -2 * far * near / (far - near)];
    this.matrix = new Float32Array([a[0], b[0], f[0] * p, f[0], a[1], b[1], f[1] * p, f[1], a[2], b[2], f[2] * p, f[2], 0, 0, q, 0]);
  }

  // Is any of this box in view
  seen(x, z, size, low, high, matrix = this.matrix) {
    const out = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 8; i++) {
      const px = x + (i & 1 ? size : 0) - this.eye[0];
      const pz = z + (i & 2 ? size : 0) - this.eye[2];
      const py = (i & 4 ? high : low) - this.eye[1];
      const at = k => matrix[k] * px + matrix[k + 4] * py + matrix[k + 8] * pz + matrix[k + 12];
      const [cx, cy, cz, cw] = [at(0), at(1), at(2), at(3)];
      if (cx < -cw) out[0]++;
      if (cx > cw) out[1]++;
      if (cy < -cw) out[2]++;
      if (cy > cw) out[3]++;
      if (cz < -cw) out[4]++;
      if (cz > cw) out[5]++;
    }
    return out.every(count => count < 8);
  }

  // The direction under a point on the screen
  rayAt(px, py) {
    const [a, b] = [(px / this.width * 2 - 1) * this.spread[0], (1 - py / this.height * 2) * this.spread[1]];
    const ray = this.forward.map((v, i) => v + this.right[i] * a + this.up[i] * b);
    const long = Math.hypot(...ray);
    return ray.map(v => v / long);
  }

  toScreen(x, y, z) {
    const d = [x - this.eye[0], y - this.eye[1], z - this.eye[2]];
    const depth = d[0] * this.forward[0] + d[1] * this.forward[1] + d[2] * this.forward[2];
    if (depth < 0.5) return null;
    const a = (d[0] * this.right[0] + d[1] * this.right[1] + d[2] * this.right[2]) / depth / this.spread[0];
    const b = (d[0] * this.up[0] + d[1] * this.up[1] + d[2] * this.up[2]) / depth / this.spread[1];
    return [(a + 1) * this.width / 2, (1 - b) * this.height / 2, depth];
  }

  // Drawing

  drawShadows(sky, focus, cover) {
    const { gl } = this;
    const f = sky.sun.map(v => -v);
    const side = Math.abs(f[1]) > 0.99 ? [1, 0, 0] : (() => { const long = Math.hypot(f[2], f[0]); return [-f[2] / long, 0, f[0] / long]; })();
    const top = [side[1] * f[2] - side[2] * f[1], side[2] * f[0] - side[0] * f[2], side[0] * f[1] - side[1] * f[0]];
    // Move in whole steps, so edges don't crawl
    const cell = cover * 2 / this.shadowSize;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const [cx, cy] = [Math.round(dot(focus, side) / cell) * cell, Math.round(dot(focus, top) / cell) * cell];
    const cz = dot(focus, f);
    const deep = cover * 2 + 500;
    const e = this.eye;
    this.sunView = new Float32Array([side[0] / cover, top[0] / cover, f[0] / deep, 0, side[1] / cover, top[1] / cover, f[1] / deep, 0, side[2] / cover, top[2] / cover, f[2] / deep, 0, (dot(e, side) - cx) / cover, (dot(e, top) - cy) / cover, (dot(e, f) - cz) / deep, 1]);
    const made = [cx, cy, cz, cover, ...sky.sun].map(v => v.toFixed(3)).join();
    if (!this.shadowStale && made === this.shadowMade) return;
    this.shadowMade = made;
    this.shadowStale = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFrame);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shade.made);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    gl.uniformMatrix4fv(this.shade.at.sunView, false, this.sunView);
    gl.uniform1i(this.shade.at.sheets, 0);
    for (const tile of this.tiles.values()) {
      if (!tile.land || !this.seen(tile.x, tile.z, 64, tile.low, tile.high, this.sunView)) continue;
      gl.uniform3f(this.shade.at.origin, tile.x - e[0], -e[1], tile.z - e[2]);
      gl.bindVertexArray(tile.land.array);
      gl.drawElements(gl.TRIANGLES, tile.land.quads * 6, gl.UNSIGNED_INT, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // focus: where the sharpest shadows go
  draw(focus, cover) {
    if (!this.ready) return;
    const { gl } = this;
    if (this.sheetsStale) this.sendSheets();
    const ratio = Math.min(devicePixelRatio || 1, this.phone ? 1.6 : 2) * (this.quality || 1);
    const [width, height] = [Math.round(this.width * ratio), Math.round(this.height * ratio)];
    if (this.board.width !== width || this.board.height !== height) Object.assign(this.board, { width, height });
    const sky = skyAt(this.time, this.place);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.book);
    if (sky.shadows) this.drawShadows(sky, focus, cover);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.heaven.made);
    gl.bindVertexArray(this.empty);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const h = this.heaven.at;
    for (const name of ["forward", "up", "right", "eye"]) gl.uniform3fv(h[name], this[name]);
    gl.uniform2fv(h.spread, this.spread);
    for (const name of ["haze", "zenith", "sunColour"]) gl.uniform3fv(h[name], sky[name]);
    gl.uniform3fv(h.sun, sky.disc || [0, -1, 0.01]);
    gl.uniform1f(h.stars, sky.stars);
    gl.uniform1f(h.clouds, sky.clouds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    const { at, made } = this.blocks;
    gl.useProgram(made);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.uniform1i(at.sheets, 0);
    gl.uniform1i(at.shadow, 1);
    gl.uniformMatrix4fv(at.camera, false, this.matrix);
    gl.uniformMatrix4fv(at.sunView, false, this.sunView || this.matrix);
    for (const name of ["sun", "sunColour", "skyColour", "haze", "zenith", "base"]) gl.uniform3fv(at[name], sky[name]);
    gl.uniform1f(at.lamps, sky.lamps);
    gl.uniform1f(at.shadows, sky.shadows ? 1 : 0);
    gl.uniform1f(at.sheetSize, this.sheetSize);
    gl.uniform1f(at.clear, 0);
    const closed = this.place === "nether" ? 420 : this.reach;
    gl.uniform2f(at.fog, closed * 0.25, closed);

    const near = [];
    const e = this.eye;
    for (const tile of this.tiles.values()) if (this.seen(tile.x, tile.z, 64, tile.low, tile.high)) near.push([Math.hypot(tile.x + 32 - e[0], tile.z + 32 - e[2]), tile]);
    near.sort(([a], [b]) => a - b);
    const place = (x, z) => {
      gl.uniform3f(at.origin, x - e[0], -e[1], z - e[2]);
      gl.uniform2f(at.shift, ((x % 4096) + 4096) % 4096, ((z % 4096) + 4096) % 4096);
    };
    this.count = 0;
    for (const [, tile] of near) {
      if (!tile.land) continue;
      place(tile.x, tile.z);
      gl.bindVertexArray(tile.land.array);
      gl.drawElements(gl.TRIANGLES, tile.land.quads * 6, gl.UNSIGNED_INT, 0);
      this.count += tile.land.quads;
    }
    if (this.cut > 9000) for (const region of this.far.values()) {
      if (!region.land || !this.seen(region.x, region.z, 512, region.low, region.high)) continue;
      place(region.x, region.z);
      gl.bindVertexArray(region.land.array);
      // Leave out the parts already drawn in full
      let from = -1;
      for (let cell = 0; cell <= 64; cell++) {
        const skip = cell === 64 || this.tiles.has(`${region.x + (cell & 7) * 64},${region.z + (cell >> 3) * 64}`);
        if (!skip && from < 0) from = cell;
        if (skip && from >= 0) {
          const quads = region.starts[cell] - region.starts[from];
          if (quads) gl.drawElements(gl.TRIANGLES, quads * 6, gl.UNSIGNED_INT, region.starts[from] * 24);
          this.count += quads;
          from = -1;
        }
      }
    }
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.uniform1f(at.clear, 1);
    for (let i = near.length - 1; i >= 0; i--) {
      const tile = near[i][1];
      if (!tile.clear) continue;
      place(tile.x, tile.z);
      gl.bindVertexArray(tile.clear.array);
      gl.drawElements(gl.TRIANGLES, tile.clear.quads * 6, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
