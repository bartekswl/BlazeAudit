import gsap from 'gsap';
import { onIntro } from '@/components/animation/intro';
import { $$, motionEnabled } from '@/utils/dom';

interface Pulse {
  x: number;
  y: number;
  born: number;
}

interface Mote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  temp: number;
  size: number;
  seed: number;
  kind: number;
  alive: number;
}

const BONE = '235, 233, 226';
const SIGNAL = '255, 91, 31';
const PULSE_LIFE = 2.8;
const PULSE_SPEED = 240;
const REPEL = 170;
const FLAME_CAP = 720;

function hash3(ix: number, iy: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const xf = x - x0;
  const yf = y - y0;
  const zf = z - z0;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const n000 = hash3(x0, y0, z0);
  const n100 = hash3(x0 + 1, y0, z0);
  const n010 = hash3(x0, y0 + 1, z0);
  const n110 = hash3(x0 + 1, y0 + 1, z0);
  const n001 = hash3(x0, y0, z0 + 1);
  const n101 = hash3(x0 + 1, y0, z0 + 1);
  const n011 = hash3(x0, y0 + 1, z0 + 1);
  const n111 = hash3(x0 + 1, y0 + 1, z0 + 1);
  return (
    lerp(
      lerp(lerp(n000, n100, u), lerp(n010, n110, u), v),
      lerp(lerp(n001, n101, u), lerp(n011, n111, u), v),
      w,
    ) *
      2 -
    1
  );
}

function fbm(x: number, y: number, z: number): number {
  return noise3(x, y, z) * 0.65 + noise3(x * 2.05 + 11, y * 2.05, z * 2.05 + 3) * 0.35;
}

function spriteCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.18, 'rgba(255,255,255,0.72)');
  glow.addColorStop(0.42, 'rgba(255,255,255,0.22)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return canvas;
}

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in float aTemp;
layout(location = 3) in float aAlpha;
layout(location = 4) in float aDepth;
uniform vec2 uRes;
uniform float uDpr;
out float vTemp;
out float vAlpha;
void main() {
  vec2 clip = vec2(aPos.x / uRes.x * 2.0 - 1.0, 1.0 - aPos.y / uRes.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
  float depth = mix(0.55, 1.45, aDepth);
  gl_PointSize = clamp(aSize * depth * uDpr, 1.0, 110.0);
  vTemp = aTemp;
  vAlpha = aAlpha;
}`;

const FRAG = `#version 300 es
precision highp float;
in float vTemp;
in float vAlpha;
uniform sampler2D uSprite;
out vec4 outColor;
void main() {
  float mask = texture(uSprite, gl_PointCoord).a;
  if (mask < 0.015) discard;
  float t = clamp(vTemp, 0.0, 1.0);
  vec3 col = mix(vec3(0.35, 0.02, 0.0), vec3(0.86, 0.14, 0.02), smoothstep(0.0, 0.24, t));
  col = mix(col, vec3(1.0, 0.42, 0.05), smoothstep(0.18, 0.46, t));
  col = mix(col, vec3(1.0, 0.78, 0.28), smoothstep(0.42, 0.7, t));
  col = mix(col, vec3(1.0, 0.95, 0.84), smoothstep(0.66, 0.86, t));
  col = mix(col, vec3(0.66, 0.84, 1.0), smoothstep(0.86, 1.0, t));
  outColor = vec4(col, mask * vAlpha);
}`;

interface ParticleFlame {
  alive: number;
  resize: (width: number, height: number, dpr: number) => void;
  update: (dt: number, x: number, y: number, power: number, wind: number, time: number) => void;
  draw: (alpha: number) => void;
}

function createParticleFlame(host: HTMLCanvasElement, mobile: boolean): ParticleFlame | null {
  const view = document.createElement('canvas');
  view.className = 'pointer-events-none absolute inset-0 -z-10 size-full';
  view.setAttribute('aria-hidden', 'true');
  host.after(view);
  const gl = view.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) {
    view.remove();
    return null;
  }

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) {
    view.remove();
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    view.remove();
    return null;
  }

  const sprite = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, sprite);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, spriteCanvas());

  const cap = mobile ? 300 : FLAME_CAP;
  const motes: Mote[] = Array.from({ length: cap }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    max: 1,
    temp: 0,
    size: 1,
    seed: 0,
    kind: 0,
    alive: 0,
  }));
  const buffer = gl.createBuffer();
  const data = new Float32Array(cap * 6);
  const uRes = gl.getUniformLocation(program, 'uRes');
  const uDpr = gl.getUniformLocation(program, 'uDpr');
  const uSprite = gl.getUniformLocation(program, 'uSprite');
  let cssWidth = 1;
  let cssHeight = 1;
  let pixelRatio = 1;
  let alive = 0;

  const ignite = (mote: Mote, x: number, y: number, wind: number) => {
    const roll = Math.random();
    mote.kind = roll < 0.14 ? 2 : roll < 0.4 ? 1 : 0;
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() ** 1.4;
    const spread = mote.kind === 1 ? 8 : mote.kind === 2 ? 5 : 18;
    mote.x = x + Math.cos(angle) * radius * spread;
    mote.y = y + (Math.random() - 0.4) * 8;
    mote.z = Math.random();
    mote.vx = Math.cos(angle) * radius * (mote.kind === 2 ? 18 : 36) + wind * 0.45;
    mote.vy = mote.kind === 2 ? -240 - Math.random() * 160 : -90 - Math.random() * 110;
    mote.vz = (Math.random() - 0.5) * 0.35;
    mote.life = 0;
    mote.max = mote.kind === 2 ? 0.4 + Math.random() * 0.28 : 0.72 + Math.random() * 0.5;
    mote.temp = mote.kind === 1 ? 0.94 + Math.random() * 0.06 : 0.78 + Math.random() * 0.2;
    mote.size = mote.kind === 1 ? 7 + Math.random() * 9 : mote.kind === 2 ? 2 + Math.random() * 2.2 : 18 + Math.random() * 26;
    mote.seed = Math.random() * 40;
    mote.alive = 1;
  };

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.useProgram(program);
  gl.uniform1i(uSprite, 0);

  return {
    get alive() {
      return alive;
    },
    resize(width, height, dpr) {
      cssWidth = Math.max(1, width);
      cssHeight = Math.max(1, height);
      pixelRatio = dpr;
      view.width = Math.round(cssWidth * dpr);
      view.height = Math.round(cssHeight * dpr);
      gl.viewport(0, 0, view.width, view.height);
    },
    update(dt, x, y, power, wind, time) {
      const flicker = 0.9 + Math.sin(time * 18.5) * 0.06 + Math.sin(time * 31.2) * 0.04;
      let budget = power * flicker * dt * (mobile ? 210 : 520);
      for (const mote of motes) {
        if (!mote.alive) {
          if (budget >= 1) {
            ignite(mote, x, y, wind);
            budget -= 1;
          }
          continue;
        }
        mote.life += dt;
        if (mote.life >= mote.max) {
          mote.alive = 0;
          if (budget >= 1 && power > 0.2) {
            ignite(mote, x, y, wind);
            budget -= 1;
          }
          continue;
        }
        const age = mote.life / mote.max;
        const rise = Math.max(0, y - mote.y);
        const nx = fbm(mote.x * 0.011 + mote.seed, mote.y * 0.009, time * 0.45);
        const ny = fbm(mote.seed + 8, mote.y * 0.012, time * 0.45 + 2.2);
        const turb = (mote.kind === 2 ? 40 : 90) * age * age;
        mote.vx += nx * turb * dt;
        mote.vy += (-36 + ny * 24) * dt;
        mote.vx += (x - mote.x) * (2.4 * (1 - age)) * dt;
        mote.vx += wind * (0.55 + age * 1.4) * dt * 0.35;
        mote.vx *= 1 - dt * 1.4;
        mote.x += mote.vx * dt;
        mote.y += mote.vy * dt;
        mote.z = Math.min(1, Math.max(0, mote.z + mote.vz * dt));
        const edge = Math.min(1, Math.abs(mote.x - x) / 70);
        mote.temp = Math.max(0, mote.temp - dt * (0.62 + edge * 0.7 + rise * 0.0015));
      }
    },
    draw(alpha) {
      gl.useProgram(program);
      gl.uniform2f(uRes, cssWidth, cssHeight);
      gl.uniform1f(uDpr, pixelRatio);
      gl.bindTexture(gl.TEXTURE_2D, sprite);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      let count = 0;
      for (const mote of motes) {
        if (!mote.alive) continue;
        const age = mote.life / mote.max;
        const fade = Math.sin(Math.min(1, age) * Math.PI);
        const grow = age < 0.18 ? age / 0.18 : 1 - (age - 0.18) / 0.82 * 0.45;
        const o = count * 6;
        data[o] = mote.x + (mote.z - 0.5) * 14;
        data[o + 1] = mote.y;
        data[o + 2] = mote.size * (0.55 + grow * 0.65);
        data[o + 3] = mote.temp;
        data[o + 4] = fade * alpha * (mote.kind === 1 ? 0.95 : mote.kind === 2 ? 0.8 : 0.55);
        data[o + 5] = mote.z;
        count += 1;
        if (count >= cap) break;
      }
      alive = count;
      if (!count) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * 6), gl.DYNAMIC_DRAW);
      const stride = 24;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 16);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 20);
      gl.drawArrays(gl.POINTS, 0, count);
    },
  };
}

function createField(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const host = canvas.parentElement ?? canvas;
  const animate = motionEnabled();
  const pulses: Pulse[] = [];
  const mouse = { x: 0, y: 0, tx: 0, ty: 0, power: 0, target: 0, burn: 0 };
  const flame = animate ? createParticleFlame(canvas, window.innerWidth < 768) : null;
  let wind = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let step = 0.016;
  const intro = { radius: animate ? 0 : 99999 };
  const origin = { x: 0, y: 0 };

  let width = 0;
  let height = 0;
  let gap = 26;
  let cols = 0;
  let rows = 0;
  let offsetX = 0;
  let offsetY = 0;
  let running = false;
  let visible = true;
  let frame = 0;
  let nextPulse = 1.2;
  let clock = 0;
  let last = performance.now();

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gap = width < 768 ? 22 : 26;
    cols = Math.ceil(width / gap) + 1;
    rows = Math.ceil(height / gap) + 1;
    offsetX = (width - (cols - 1) * gap) / 2;
    offsetY = (height - (rows - 1) * gap) / 2;
    origin.x = width / 2;
    origin.y = height / 2;
    flame?.resize(width, height, dpr);
    if (!animate) draw();
  };

  const spawn = (x?: number, y?: number) => {
    const px = x ?? width * (0.3 + Math.random() * 0.3);
    const py = y ?? height * (0.12 + Math.random() * 0.4);
    const snapX = offsetX + Math.round((px - offsetX) / gap) * gap;
    const snapY = offsetY + Math.round((py - offsetY) / gap) * gap;
    pulses.push({ x: snapX, y: snapY, born: clock });
    if (pulses.length > 4) pulses.shift();
  };

  const draw = () => {
    const t = clock;
    mouse.x += (mouse.tx - mouse.x) * 0.12;
    mouse.y += (mouse.ty - mouse.y) * 0.12;
    mouse.power += (mouse.target - mouse.power) * 0.08;
    ctx.clearRect(0, 0, width, height);

    const hot: number[] = [];
    ctx.fillStyle = `rgb(${BONE})`;

    for (let i = 0; i < cols; i++) {
      const bx = offsetX + i * gap;
      for (let j = 0; j < rows; j++) {
        const by = offsetY + j * gap;
        const fromOrigin = Math.hypot(bx - origin.x, by - origin.y);
        const shown = Math.min(1, Math.max(0, (intro.radius - fromOrigin) / 140));
        if (shown <= 0) continue;

        const wave =
          Math.sin(bx * 0.006 + t * 0.7) * Math.cos(by * 0.008 - t * 0.5) + Math.sin((bx + by) * 0.004 + t * 0.9) * 0.5;
        let x = bx;
        let y = by + wave * 5;
        let lift = 0;

        const mx = bx - mouse.x;
        const my = by - mouse.y;
        const distance = Math.hypot(mx, my);
        if (distance < REPEL && mouse.power > 0.01) {
          const force = (1 - distance / REPEL) ** 2 * mouse.power;
          const nx = distance ? mx / distance : 0;
          const ny = distance ? my / distance : 0;
          x += nx * force * 30;
          y += ny * force * 30;
          lift = force;
        }

        let heat = 0;
        const rise = mouse.y - by;
        if (mouse.power > 0.02 && rise > -28 && rise < 200 && Math.abs(mx) < 88) {
          const flameNear = Math.exp(-(mx * mx) / 2400 - (rise * rise) / 14000) * mouse.power;
          y -= flameNear * 14;
          lift = Math.max(lift, flameNear * 0.35);
          heat = flameNear * 0.28;
        }
        for (const pulse of pulses) {
          const age = t - pulse.born;
          if (age < 0 || age > PULSE_LIFE) continue;
          const ring = age * PULSE_SPEED;
          const d = Math.hypot(x - pulse.x, y - pulse.y);
          const band = Math.exp(-((d - ring) ** 2) / 1400) * (1 - age / PULSE_LIFE);
          const core = Math.exp(-(d * d) / 900) * Math.max(0, 1 - age / 1.2);
          heat = Math.max(heat, band, core);
        }

        const alpha = (0.1 + ((wave + 1.5) / 3) * 0.32 + lift * 0.45) * shown;
        const size = (width < 768 ? 1.4 : 1.7) + lift * 1.8 + heat * 1.4;
        if (heat > 0.04) {
          hot.push(x, y, size, Math.min(1, alpha + heat * 0.85));
          continue;
        }
        ctx.globalAlpha = alpha;
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }

    ctx.fillStyle = `rgb(${SIGNAL})`;
    for (let k = 0; k < hot.length; k += 4) {
      ctx.globalAlpha = hot[k + 3];
      ctx.fillRect(hot[k] - hot[k + 2] / 2, hot[k + 1] - hot[k + 2] / 2, hot[k + 2], hot[k + 2]);
    }

    const dx = mouse.x - lastPointerX;
    const dy = mouse.y - lastPointerY;
    const travel = Math.hypot(dx, dy) / Math.max(step, 0.008);
    const moving = Math.min(1, travel / 520);
    const burnRate = moving > mouse.burn ? 28 : 6;
    mouse.burn += ((mouse.target > 0 ? moving : 0) - mouse.burn) * (1 - Math.exp(-burnRate * step));
    const flamePower = mouse.burn < 0.12 ? 0 : mouse.burn;
    wind += (Math.max(-700, Math.min(700, dx / Math.max(step, 0.008))) - wind) * 0.2;
    lastPointerX = mouse.x;
    lastPointerY = mouse.y;
    if (flame && (flamePower > 0 || flame.alive > 0)) {
      flame.update(step, mouse.x, mouse.y, flamePower, wind, t);
      const reveal = Math.min(1, intro.radius / 260);
      if (reveal > 0.02) flame.draw(reveal * (0.3 + flamePower * 0.7));
    }

    for (const pulse of pulses) {
      const age = t - pulse.born;
      if (age < 0 || age > PULSE_LIFE) continue;
      const fade = 1 - age / PULSE_LIFE;
      ctx.globalAlpha = fade * 0.55;
      ctx.strokeStyle = `rgb(${SIGNAL})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, age * PULSE_SPEED, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = Math.max(0, 1 - age / 1.6);
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${SIGNAL})`;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const loop = (now: number) => {
    const delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += delta;
    step = delta;
    if (clock > nextPulse) {
      spawn();
      nextPulse = clock + 2.4 + Math.random() * 1.4;
    }
    draw();
    frame = requestAnimationFrame(loop);
  };

  const start = () => {
    if (running || !visible || document.hidden) return;
    running = true;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(frame);
  };

  resize();
  new ResizeObserver(resize).observe(canvas);

  if (!animate) {
    spawn(width * 0.72, height * 0.32);
    clock = 0.9;
    draw();
    return;
  }

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) start();
    else stop();
  }).observe(canvas);

  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  const toLocal = (clientX: number, clientY: number) => {
    const box = canvas.getBoundingClientRect();
    const scaleX = box.width / (width || 1);
    const scaleY = box.height / (height || 1);
    return { x: (clientX - box.left) / scaleX, y: (clientY - box.top) / scaleY, box };
  };

  host.addEventListener('pointermove', (event) => {
    const point = toLocal(event.clientX, event.clientY);
    mouse.tx = point.x;
    mouse.ty = point.y;
    if (mouse.power < 0.05) {
      mouse.x = mouse.tx;
      mouse.y = mouse.ty;
    }
    mouse.target = 1;
  });
  host.addEventListener('pointerleave', () => {
    mouse.target = 0;
  });
  host.addEventListener('click', (event) => {
    if ((event.target as Element).closest('a, button')) return;
    const point = toLocal(event.clientX, event.clientY);
    spawn(point.x, point.y);
  });

  document.addEventListener('site:pulse', (event) => {
    const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail;
    const point = toLocal(x, y);
    const box = point.box;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    spawn(point.x, point.y);
    nextPulse = clock + 2.6;
  });

  start();
  onIntro(() => {
    gsap.to(intro, { radius: Math.hypot(width, height), duration: 2.2, ease: 'power2.inOut' });
    nextPulse = clock + 1.1;
  });
}

export default function init() {
  $$<HTMLCanvasElement>('[data-signal-field]').forEach(createField);
}
