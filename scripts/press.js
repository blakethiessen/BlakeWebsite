/**
 * The printing press: draws clips as ink dots on coloured paper, or in full colour, with WebGL.
 * Every visible layer has one. They are reused, because browsers only allow a few.
 */
const VERTEX = 'attribute vec2 corner; void main() { gl_Position = vec4(corner, 0.0, 1.0); }';

const FRAGMENT = `
precision highp float;
uniform vec2 uScreen;     // canvas size
uniform vec2 uOrigin;     // where a dissolve starts
uniform vec4 uBox;        // left, top, right, bottom of the picture
uniform vec4 uCrop;       // the part of the picture to show: x, y, width, height
uniform sampler2D uPicture;
uniform float uHasPicture, uColour, uPitch, uDark, uLight, uInkAmount, uDissolve;
uniform vec3 uPaper, uInk;

float grey(vec2 at) { return dot(texture2D(uPicture, at).rgb, vec3(0.3, 0.59, 0.11)); }

void main() {
  vec2 px = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
  mat2 turn = mat2(0.70711, 0.70711, -0.70711, 0.70711);   // the dot grid sits at 45 degrees
  vec3 colour = uPaper;

  if (uHasPicture > 0.5) {
    vec2 size = uBox.zw - uBox.xy;
    vec2 here = uCrop.xy + (px - uBox.xy) / size * uCrop.zw;
    if (uColour > 0.5) {
      colour = texture2D(uPicture, here).rgb;
    } else {
      vec2 grid = turn * px / uPitch;
      vec2 cell = floor(grid) + 0.5;
      vec2 middle = uCrop.xy + clamp(((cell * uPitch) * turn - uBox.xy) / size, 0.0, 1.0) * uCrop.zw;
      // Mixing in the exact pixel keeps edges crisper than one sample per dot would.
      float light = smoothstep(uDark, uLight, mix(grey(here), grey(middle), 0.4));
      float radius = sqrt(1.0 - light) * 0.74;
      float soft = 1.1 / uPitch;
      float dot_ = 1.0 - smoothstep(radius - soft, radius + soft, length(grid - cell));
      colour = mix(uPaper, uInk, uInkAmount * dot_);
    }
  }

  float alpha = 1.0;
  if (uDissolve > 0.0) {
    // Holes open in a coarser grid, growing outwards from uOrigin.
    float pitch = uPitch * 5.0;
    vec2 grid = turn * px / pitch;
    float far = length(px - uOrigin) / length(uScreen);
    float hole = clamp(uDissolve * 1.9 - far * 0.95, 0.0, 1.0) * 0.78;
    if (hole > 0.0) {
      alpha = smoothstep(hole - 1.2 / pitch, hole + 1.2 / pitch, length(grid - floor(grid) - 0.5) + 0.001);
    }
  }
  gl_FragColor = vec4(colour * alpha, alpha);
}`;

const UNIFORMS = ['uScreen', 'uOrigin', 'uBox', 'uCrop', 'uHasPicture', 'uColour', 'uPitch', 'uDark', 'uLight',
  'uInkAmount', 'uDissolve', 'uPaper', 'uInk'];

const overlap = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

export class Press {
  constructor(onRestored) {
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!this.gl) throw new Error('WebGL is not available');
    // Phones throw the context away when the page is in the background for a while.
    this.canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.setUp();
      onRestored();
    });
    this.setUp();
  }

  setUp() {
    const { gl } = this;
    this.textures = new Map();
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`The print shader failed: ${gl.getProgramInfoLog(program)}`);
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
  }

  begin({ w, h }) {
    const { gl, canvas, at } = this;
    this.density = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(w * this.density);
    const height = Math.round(h * this.density);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.scissor(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(at.uScreen, width, height);
    gl.uniform1f(at.uPitch, (w < 700 || h < 500 ? 4 : 5.2) * this.density);
  }

  /** Limits drawing to a rectangle. Returns false when nothing of it is left. */
  limit(rect) {
    const [l, t, r, b] = rect.map((v) => Math.round(v * this.density));
    if (r <= l || b <= t) return false;
    this.gl.scissor(l, this.canvas.height - b, r - l, b - t);
    return true;
  }

  ink({ paper, ink }, dissolve = 0, origin = [0, 0]) {
    const { gl, at, density } = this;
    gl.uniform3fv(at.uPaper, paper);
    gl.uniform3fv(at.uInk, ink);
    gl.uniform1f(at.uDissolve, dissolve);
    gl.uniform2f(at.uOrigin, origin[0] * density, origin[1] * density);
  }

  /** Plain paper. Set the colours with ink() first. */
  paper(window) {
    const { gl, at } = this;
    gl.uniform1f(at.uHasPicture, 0);
    if (this.limit(window)) gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  texture(clip) {
    const { gl } = this;
    const { picture } = clip;
    let texture = this.textures.get(clip);
    if (!texture) {
      if (!picture) return null;
      texture = { id: gl.createTexture() };
      this.textures.set(clip, texture);
      gl.bindTexture(gl.TEXTURE_2D, texture.id);
      for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    }
    gl.bindTexture(gl.TEXTURE_2D, texture.id);
    if (picture && (texture.from !== picture || texture.version !== picture.version)) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture.element);
      texture.from = picture;
      texture.version = picture.version;
      texture.width = picture.width;
      texture.height = picture.height;
    }
    return texture;
  }

  /**
   * Draws a clip to cover `box`, or to fit in it when the clip must stay whole, inside `window`.
   * @param colour true for full colour, false for a print
   * @param amount how dark the ink is, 0 to 1
   * @returns the height the whole picture is drawn at, so the right file size can be loaded
   */
  picture(clip, box, window, { colour = false, amount = 1 } = {}) {
    const { gl, at, density } = this;
    const width = box[2] - box[0];
    const height = box[3] - box[1];
    const cover = (clip.whole ? Math.min : Math.max)(width / clip.width, height / clip.height);
    if (width < 1 || height < 1 || !this.limit(overlap(box, window))) return 0;
    if (!this.texture(clip)) return cover * clip.height;

    const focus = height > width * 1.3 ? clip.focusTall : clip.focus;
    const w = width / (clip.width * cover);
    const h = height / (clip.height * cover);
    // A whole clip leaves room at the sides, which its edge pixels fill.
    const start = (part, at) => (part > 1 ? (1 - part) / 2 : Math.min(1 - part, Math.max(0, at - part / 2)));
    const x = start(w, focus[0]);
    const y = start(h, focus[1]);
    gl.uniform4f(at.uBox, ...box.map((v) => v * density));
    gl.uniform4f(at.uCrop, x, y, w, h);
    gl.uniform1f(at.uHasPicture, 1);
    gl.uniform1f(at.uColour, colour ? 1 : 0);
    gl.uniform1f(at.uInkAmount, amount);
    gl.uniform1f(at.uDark, clip.levels[0]);
    gl.uniform1f(at.uLight, clip.levels[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return cover * clip.height;
  }

  /** Forgets the pictures so a reused press does not keep memory for another layer's clips. */
  clean() {
    for (const { id } of this.textures.values()) this.gl.deleteTexture(id);
    this.textures.clear();
    this.canvas.remove();
  }
}
