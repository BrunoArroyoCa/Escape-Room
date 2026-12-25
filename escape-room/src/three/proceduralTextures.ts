/**
 * Texturas generadas en el navegador (sin descargar imágenes) para la sala
 * "La estación perdida": paneles del casco y suelo con su mapa de normales,
 * la Tierra con nubes, los planetas, el regolito lunar y la caja de carga.
 * Todo sale de un ruido con semilla, así cada carga se ve igual.
 */
import * as THREE from 'three';
import { FONT_LABEL, FONT_UI } from './textures';

/* ───────────── Ruido ───────────── */

/** Aleatorio con semilla (mulberry32) */
export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Ruido fractal (varias octavas de ruido de valor) en [0, 1], repetible en u y v (0–1)
 * para texturas sin costuras. Bucles y arrays tipados: se evalúa por cada píxel.
 */
function fbm(seed: number, octaves: number, base = 4) {
  const periods = new Int32Array(octaves);
  const amps = new Float32Array(octaves);
  const grids: Float32Array[] = [];
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    const p = base << i;
    periods[i] = p;
    amps[i] = 0.5 ** i;
    total += amps[i];
    const rand = seeded(seed + i * 101);
    const grid = new Float32Array(p * p);
    for (let k = 0; k < grid.length; k++) grid[k] = rand();
    grids.push(grid);
  }
  return (u: number, v: number) => {
    let sum = 0;
    for (let i = 0; i < octaves; i++) {
      const p = periods[i];
      const g = grids[i];
      const x = u * p;
      const y = v * p;
      const xf = Math.floor(x);
      const yf = Math.floor(y);
      let tx = x - xf;
      let ty = y - yf;
      tx = tx * tx * (3 - 2 * tx);
      ty = ty * ty * (3 - 2 * ty);
      const x0 = ((xf % p) + p) % p;
      const y0 = ((yf % p) + p) % p;
      const x1 = x0 + 1 === p ? 0 : x0 + 1;
      const r0 = y0 * p;
      const r1 = (y0 + 1 === p ? 0 : y0 + 1) * p;
      const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * tx;
      const b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * tx;
      sum += (a + (b - a) * ty) * amps[i];
    }
    return sum / total;
  };
}

/**
 * Capa de ruido calculada a baja resolución (`size`) que luego se escala al pintarla:
 * el grano de suciedad es de baja frecuencia y así cuesta 16 veces menos.
 */
function grainCanvas(
  size: number,
  noise: (u: number, v: number) => number,
  rgb: (n: number) => [number, number, number],
) {
  const { c, ctx } = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = rgb(noise(x / size, y / size));
      const i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function drawScaled(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, ctx.canvas.width, ctx.canvas.height);
}

/* ───────────── Utilidades de canvas ───────────── */

/**
 * Cada textura se genera una sola vez por carga de la página: al volver a entrar en la
 * sala (o con el doble montaje de React en desarrollo) se reutiliza. Al cerrar la escena
 * se liberan de la GPU y el siguiente renderer las vuelve a subir.
 */
const cache = new Map<string, unknown>();
function memo<A extends unknown[], R>(name: string, build: (...args: A) => R) {
  return (...args: A): R => {
    const key = name + JSON.stringify(args);
    if (!cache.has(key)) cache.set(key, build(...args));
    return cache.get(key) as R;
  };
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function toTexture(c: HTMLCanvasElement, color = true, repeat?: [number, number]) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

/** Mapa de normales a partir de un mapa de alturas (gris) */
function normalFromHeight(height: HTMLCanvasElement, strength: number) {
  const w = height.width;
  const h = height.height;
  const src = height.getContext('2d')!.getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h);
  for (let i = 0; i < H.length; i++) H[i] = src[i * 4] / 255;
  const { c, ctx } = canvas(w, h);
  const out = ctx.createImageData(w, h);
  const d = out.data;
  for (let y = 0; y < h; y++) {
    const up = ((y + h - 1) % h) * w;
    const row = y * w;
    const down = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const left = x === 0 ? w - 1 : x - 1;
      const right = x === w - 1 ? 0 : x + 1;
      const dx = (H[row + left] - H[row + right]) * strength;
      const dy = (H[up + x] - H[down + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (row + x) * 4;
      d[i] = (dx * inv * 0.5 + 0.5) * 255;
      d[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      d[i + 2] = inv * 127.5 + 127.5;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

export interface SurfaceMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

/* ───────────── Casco: paneles con juntas, remaches y rótulos ───────────── */

export const hullPanels = memo('hullPanels', (repeat: [number, number]): SurfaceMaps => {
  const S = 1024;
  const color = canvas(S, S);
  const height = canvas(S, S);
  const rough = canvas(S, S);
  const grain = fbm(7, 4, 8);
  const rand = seeded(11);

  // Base: blanco roto con un poco de suciedad (y la rugosidad, que sigue a la suciedad)
  drawScaled(
    color.ctx,
    grainCanvas(256, grain, (n) => [201 + n * 26, 205 + n * 26, 211 + n * 26]),
  );
  drawScaled(
    rough.ctx,
    grainCanvas(256, grain, (n) => [120 + n * 70, 120 + n * 70, 120 + n * 70]),
  );
  height.ctx.fillStyle = '#969696';
  height.ctx.fillRect(0, 0, S, S);

  // Paneles: 2 x 4 por baldosa, algunos más oscuros o con rejilla
  const cols = 2;
  const rows = 4;
  const pw = S / cols;
  const ph = S / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * pw;
      const y = r * ph;
      const kind = rand();
      if (kind < 0.18) {
        color.ctx.fillStyle = 'rgba(70, 80, 92, 0.22)';
        color.ctx.fillRect(x + 6, y + 6, pw - 12, ph - 12);
      }
      if (kind > 0.82) {
        // Rejilla de ventilación
        for (let k = 0; k < 10; k++) {
          const gy = y + ph * 0.25 + k * 9;
          color.ctx.fillStyle = '#5d6672';
          color.ctx.fillRect(x + pw * 0.2, gy, pw * 0.6, 4);
          height.ctx.fillStyle = '#4a4a4a';
          height.ctx.fillRect(x + pw * 0.2, gy, pw * 0.6, 4);
        }
      }
      // Junta: surco oscuro con bisel
      color.ctx.strokeStyle = 'rgba(40, 46, 54, 0.85)';
      color.ctx.lineWidth = 4;
      color.ctx.strokeRect(x + 2, y + 2, pw - 4, ph - 4);
      height.ctx.strokeStyle = '#000';
      height.ctx.lineWidth = 6;
      height.ctx.strokeRect(x + 2, y + 2, pw - 4, ph - 4);
      height.ctx.strokeStyle = '#d8d8d8';
      height.ctx.lineWidth = 3;
      height.ctx.strokeRect(x + 9, y + 9, pw - 18, ph - 18);
      // Remaches en las esquinas
      for (const [rx, ry] of [
        [x + 18, y + 18],
        [x + pw - 18, y + 18],
        [x + 18, y + ph - 18],
        [x + pw - 18, y + ph - 18],
      ]) {
        color.ctx.fillStyle = '#9aa2ac';
        color.ctx.beginPath();
        color.ctx.arc(rx, ry, 5, 0, Math.PI * 2);
        color.ctx.fill();
        const g = height.ctx.createRadialGradient(rx, ry, 0, rx, ry, 6);
        g.addColorStop(0, '#fff');
        g.addColorStop(1, '#969696');
        height.ctx.fillStyle = g;
        height.ctx.beginPath();
        height.ctx.arc(rx, ry, 6, 0, Math.PI * 2);
        height.ctx.fill();
      }
      // Rótulo técnico en algunos paneles
      if (rand() < 0.35) {
        color.ctx.fillStyle = 'rgba(40, 46, 54, 0.75)';
        color.ctx.font = `700 22px ${FONT_LABEL}`;
        color.ctx.fillText(
          `M-${String(Math.floor(rand() * 90) + 10)} · ${['O₂', 'H₂O', 'PWR', 'COM', 'N₂'][Math.floor(rand() * 5)]}`,
          x + 28,
          y + ph - 30,
        );
      }
    }
  }
  return {
    map: toTexture(color.c, true, repeat),
    normalMap: toTexture(normalFromHeight(height.c, 3.2), false, repeat),
    roughnessMap: toTexture(rough.c, false, repeat),
  };
});

/* ───────────── Suelo: chapa antideslizante oscura ───────────── */

export const deckPlate = memo('deckPlate', (repeat: [number, number]): SurfaceMaps => {
  const S = 512;
  const color = canvas(S, S);
  const height = canvas(S, S);
  const grain = fbm(3, 4, 8);
  drawScaled(
    color.ctx,
    grainCanvas(128, grain, (n) => [52 + n * 22, 55 + n * 22, 60 + n * 22]),
  );
  height.ctx.fillStyle = '#808080';
  height.ctx.fillRect(0, 0, S, S);
  // Relieve en lágrima, alternando dirección
  const step = 32;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      const flip = ((x + y) / step) % 2 === 0;
      for (const ctx of [height.ctx, color.ctx]) {
        ctx.save();
        ctx.translate(x + step / 2, y + step / 2);
        ctx.rotate(flip ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillStyle = ctx === height.ctx ? '#e0e0e0' : 'rgba(120, 130, 142, 0.35)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 11, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  // Juntas de las planchas
  color.ctx.strokeStyle = 'rgba(10, 12, 15, 0.9)';
  color.ctx.lineWidth = 4;
  color.ctx.strokeRect(0, 0, S, S);
  height.ctx.strokeStyle = '#000';
  height.ctx.lineWidth = 5;
  height.ctx.strokeRect(0, 0, S, S);
  return {
    map: toTexture(color.c, true, repeat),
    normalMap: toTexture(normalFromHeight(height.c, 2.4), false, repeat),
  };
});

/* ───────────── La Tierra ───────────── */

/** La Tierra (la usan el ventanal, la maqueta y el eclipse) */
export const earthMaps = memo('earth', () => {
  const W = 1024;
  const H = 512;
  const land = fbm(42, 5, 4);
  const detail = fbm(77, 4, 16);
  const { c, ctx } = canvas(W, H);
  const img = ctx.createImageData(W, H);
  const rough = canvas(W, H);
  const rimg = rough.ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = Math.abs(y / H - 0.5) * 2; // 0 ecuador, 1 polos
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const v = y / H;
      const dv = detail(u, v);
      const n = land(u, v * 0.5) * 0.8 + dv * 0.2;
      const i = (y * W + x) * 4;
      let r: number;
      let g: number;
      let b: number;
      let ocean = false;
      if (lat > 0.86 - n * 0.12) {
        // Hielo
        r = 236;
        g = 242;
        b = 248;
      } else if (n > 0.53) {
        // Tierra: desierto cerca del ecuador, verde en latitudes medias
        const dry = Math.max(0, 1 - Math.abs(lat - 0.3) * 3.5) * 0.7 + (1 - dv) * 0.3;
        const height = (n - 0.53) * 4;
        r = 60 + dry * 120 + height * 30;
        g = 92 + dry * 70 - height * 10;
        b = 46 + dry * 40;
      } else {
        // Océano: más claro en la costa
        ocean = true;
        const shallow = Math.max(0, (n - 0.45) / 0.08);
        r = 10 + shallow * 20;
        g = 38 + shallow * 50;
        b = 92 + shallow * 60;
      }
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
      // El mar refleja (rugosidad baja), la tierra no
      const rv = ocean ? 70 : 230;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rough.ctx.putImageData(rimg, 0, 0);

  // Nubes: blanco con transparencia
  const clouds = canvas(W, H);
  const cn = fbm(9, 4, 4);
  const cimg = clouds.ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n = cn(x / W, (y / H) * 0.5);
      const a = Math.max(0, Math.min(1, (n - 0.5) * 3.2));
      const i = (y * W + x) * 4;
      cimg.data[i] = cimg.data[i + 1] = cimg.data[i + 2] = 255;
      cimg.data[i + 3] = a * 235;
    }
  }
  clouds.ctx.putImageData(cimg, 0, 0);
  return {
    map: toTexture(c),
    roughnessMap: toTexture(rough.c, false),
    clouds: toTexture(clouds.c),
  };
});

/* ───────────── Planetas pequeños de la maqueta ───────────── */

type PlanetStyle = 'rocky' | 'cloudy' | 'earth' | 'banded' | 'ice';

export const planetTexture = memo('planet', (style: PlanetStyle, colors: string[], seed: number) => {
  const W = 256;
  const H = 128;
  const { c, ctx } = canvas(W, H);
  if (style === 'earth') {
    const e = earthMaps();
    return e.map;
  }
  const n = fbm(seed, 4, 4);
  const palette = colors.map((hex) => new THREE.Color(hex));
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const v = y / H;
      let t: number;
      if (style === 'banded') t = (Math.sin(v * 22 + n(u, v) * 5) + 1) / 2;
      else if (style === 'cloudy') t = n(u * 0.6, v * 1.4);
      else if (style === 'ice') t = 0.4 + n(u, v) * 0.3 + Math.sin(v * 9) * 0.05;
      else t = n(u, v);
      const k = Math.min(palette.length - 1.001, Math.max(0, t * (palette.length - 1)));
      const a = palette[Math.floor(k)];
      const b = palette[Math.ceil(k)];
      const col = a.clone().lerp(b, k - Math.floor(k));
      const i = (y * W + x) * 4;
      img.data[i] = col.r * 255;
      img.data[i + 1] = col.g * 255;
      img.data[i + 2] = col.b * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (style === 'rocky') {
    // Cráteres
    const rand = seeded(seed);
    for (let k = 0; k < 40; k++) {
      const x = rand() * W;
      const y = H * 0.15 + rand() * H * 0.7;
      const r = 2 + rand() * 7;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();
    }
  }
  return toTexture(c);
});

/* ───────────── Regolito lunar ───────────── */

export const regolith = memo('regolith', (): SurfaceMaps => {
  const S = 512;
  const color = canvas(S, S);
  const height = canvas(S, S);
  const n = fbm(5, 5, 8);
  const img = color.ctx.createImageData(S, S);
  const himg = height.ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = n(x / S, y / S);
      const i = (y * S + x) * 4;
      const g = 95 + v * 70;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g + 4;
      img.data[i + 3] = 255;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = v * 255;
      himg.data[i + 3] = 255;
    }
  }
  color.ctx.putImageData(img, 0, 0);
  height.ctx.putImageData(himg, 0, 0);
  // Cráteres: borde claro y fondo hundido
  const rand = seeded(21);
  for (let k = 0; k < 26; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 6 + rand() * 30;
    const g = height.ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.8, 'rgba(0,0,0,0.2)');
    g.addColorStop(0.92, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    height.ctx.fillStyle = g;
    height.ctx.beginPath();
    height.ctx.arc(x, y, r, 0, Math.PI * 2);
    height.ctx.fill();
    color.ctx.fillStyle = 'rgba(30, 30, 34, 0.18)';
    color.ctx.beginPath();
    color.ctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    color.ctx.fill();
  }
  return {
    map: toTexture(color.c),
    normalMap: toTexture(normalFromHeight(height.c, 4), false),
  };
});

/* ───────────── Caja de carga ───────────── */

export const cargoCrate = memo('cargoCrate', (text: string) => {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  const n = fbm(13, 4, 8);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const v = n(x / S, y / S);
      const i = (y * S + x) * 4;
      img.data[i] = 196 + v * 30;
      img.data[i + 1] = 200 + v * 26;
      img.data[i + 2] = 206 + v * 22;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = '#59616b';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, S - 22, S - 22);
  ctx.fillStyle = '#e9a400';
  ctx.fillRect(40, 70, S - 80, 60);
  ctx.fillStyle = '#1b1f24';
  ctx.font = `700 46px ${FONT_LABEL}`;
  ctx.textAlign = 'center';
  ctx.fillText('CARGA · CARGO', S / 2, 117);
  ctx.font = `700 120px ${FONT_LABEL}`;
  ctx.fillText(text, S / 2, 310);
  ctx.font = `600 40px ${FONT_LABEL}`;
  ctx.fillText('PESO EN LA TIERRA', S / 2, 380);
  return toTexture(c);
});

/** Textura radial para resplandores (sol, estrellas, partículas) */
export const glowTexture = memo(
  'glowTexture',
  (inner: string = 'rgba(255,255,255,1)', outer: string = 'rgba(255,255,255,0)') => {
    const S = 128;
    const { c, ctx } = canvas(S, S);
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.6)'));
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    return toTexture(c);
  },
);

/* ───────────── Laboratorio ───────────── */

/** Azulejo blanco brillante (15 cm) con juntas: color, relieve y rugosidad (la junta es mate) */
export const labTiles = memo('labTiles', (repeat: [number, number]): SurfaceMaps => {
  const S = 1024;
  const N = 8;
  const t = S / N;
  const color = canvas(S, S);
  const height = canvas(S, S);
  const rough = canvas(S, S);
  const rand = seeded(31);
  color.ctx.fillStyle = '#b9bdbf';
  color.ctx.fillRect(0, 0, S, S);
  height.ctx.fillStyle = '#202020';
  height.ctx.fillRect(0, 0, S, S);
  rough.ctx.fillStyle = '#d0d0d0';
  rough.ctx.fillRect(0, 0, S, S);
  const g = 5;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const v = 236 + Math.floor(rand() * 10);
      color.ctx.fillStyle = `rgb(${v - 2}, ${v}, ${v + 1})`;
      color.ctx.fillRect(x * t + g, y * t + g, t - 2 * g, t - 2 * g);
      // Canto redondeado del azulejo: sube rápido y queda plano
      const grad = height.ctx.createLinearGradient(0, y * t, 0, y * t + t);
      grad.addColorStop(0, '#606060');
      grad.addColorStop(0.06, '#e6e6e6');
      grad.addColorStop(0.94, '#e6e6e6');
      grad.addColorStop(1, '#606060');
      height.ctx.fillStyle = grad;
      height.ctx.fillRect(x * t + g, y * t + g, t - 2 * g, t - 2 * g);
      rough.ctx.fillStyle = '#262626';
      rough.ctx.fillRect(x * t + g, y * t + g, t - 2 * g, t - 2 * g);
    }
  }
  return {
    map: toTexture(color.c, true, repeat),
    normalMap: toTexture(normalFromHeight(height.c, 2), false, repeat),
    roughnessMap: toTexture(rough.c, false, repeat),
  };
});

/** Suelo de vinilo continuo, gris con motas (como los de laboratorio y hospital) */
export const vinylFloor = memo('vinylFloor', (repeat: [number, number]) => {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  drawScaled(
    ctx,
    grainCanvas(128, fbm(41, 4, 4), (n) => [128 + n * 18, 133 + n * 18, 137 + n * 18]),
  );
  const rand = seeded(42);
  for (let i = 0; i < 2600; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 0.6 + rand() * 1.6;
    const k = rand();
    ctx.fillStyle = k < 0.45 ? 'rgba(40,44,48,0.8)' : k < 0.8 ? 'rgba(235,236,236,0.85)' : 'rgba(95,110,120,0.8)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const rough = canvas(S, S);
  drawScaled(
    rough.ctx,
    grainCanvas(64, fbm(43, 3, 4), (n) => [70 + n * 60, 70 + n * 60, 70 + n * 60]),
  );
  return { map: toTexture(c, true, repeat), roughnessMap: toTexture(rough.c, false, repeat) };
});

/** Falso techo de placas de 60 cm con perfil metálico y perforaciones */
export const ceilingTiles = memo('ceilingTiles', (repeat: [number, number]) => {
  const S = 256;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#e4e6e6';
  ctx.fillRect(0, 0, S, S);
  const rand = seeded(5);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(120,124,128,${0.15 + rand() * 0.25})`;
    ctx.fillRect(rand() * S, rand() * S, 1.5, 1.5);
  }
  ctx.strokeStyle = '#c3c7ca';
  ctx.lineWidth = 6;
  ctx.strokeRect(0, 0, S, S);
  return toTexture(c, true, repeat);
});

/** Pintura de pared: blanco roto con un grano muy suave */
export const paintedWall = memo('paintedWall', (repeat: [number, number]) => {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  drawScaled(
    ctx,
    grainCanvas(128, fbm(51, 4, 4), (n) => [214 + n * 14, 219 + n * 14, 216 + n * 14]),
  );
  return toTexture(c, true, repeat);
});

/** Póster de la tabla periódica (7 periodos x 18 grupos, coloreada por familias) */
export const periodicTable = memo('periodicTable', () => {
  const W = 1536;
  const H = 1000;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = '#f6f4ee';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1b1f24';
  ctx.font = `700 64px ${FONT_LABEL}`;
  ctx.fillText('TABLA PERIÓDICA DE LOS ELEMENTOS', 60, 100);
  const rows: string[][] = [
    ['H', ...Array(16).fill(''), 'He'],
    ['Li', 'Be', ...Array(10).fill(''), 'B', 'C', 'N', 'O', 'F', 'Ne'],
    ['Na', 'Mg', ...Array(10).fill(''), 'Al', 'Si', 'P', 'S', 'Cl', 'Ar'],
    'K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr'.split(' '),
    'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe'.split(' '),
    'Cs Ba La Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn'.split(' '),
    'Fr Ra Ac Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' '),
  ];
  const starts = [1, 3, 11, 19, 37, 55, 87];
  const jumps: Record<string, number> = { Hf: 72, Rf: 104 };
  const family = (sym: string, group: number, period: number) => {
    if (sym === 'H') return '#9fd36b';
    if (group === 18) return '#c9a7e8';
    if (group === 17) return '#f2d46b';
    if (group === 1) return '#f29a8c';
    if (group === 2) return '#f5c08a';
    if (['B', 'Si', 'Ge', 'As', 'Sb', 'Te'].includes(sym)) return '#a9d8c9';
    if (['C', 'N', 'O', 'P', 'S', 'Se'].includes(sym)) return '#9fd36b';
    if (group >= 3 && group <= 12) return period >= 6 && group === 3 ? '#e8b6cf' : '#f3e2a6';
    return '#b9cde3';
  };
  const cw = 78;
  const ch = 110;
  const x0 = 64;
  const y0 = 150;
  rows.forEach((row, p) => {
    let z = starts[p];
    row.forEach((sym, gi) => {
      if (!sym) return;
      if (jumps[sym]) z = jumps[sym];
      const x = x0 + gi * (cw + 4);
      const y = y0 + p * (ch + 6);
      ctx.fillStyle = family(sym, gi + 1, p + 1);
      ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = '#59616b';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cw, ch);
      ctx.fillStyle = '#1b1f24';
      ctx.font = `600 20px ${FONT_LABEL}`;
      ctx.textAlign = 'left';
      ctx.fillText(String(z), x + 6, y + 24);
      ctx.font = `700 42px ${FONT_LABEL}`;
      ctx.textAlign = 'center';
      ctx.fillText(sym, x + cw / 2, y + 78);
      z++;
    });
  });
  ctx.textAlign = 'left';
  return toTexture(c);
});

/** Pizarra blanca con apuntes de la clase */
export const whiteboard = memo('whiteboard', () => {
  const W = 1536;
  const H = 768;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = '#fbfbf8';
  ctx.fillRect(0, 0, W, H);
  // Restos de borrado
  const rand = seeded(9);
  for (let i = 0; i < 18; i++) {
    ctx.fillStyle = 'rgba(120,130,150,0.05)';
    ctx.beginPath();
    ctx.ellipse(rand() * W, rand() * H, 120 + rand() * 200, 30 + rand() * 50, rand(), 0, Math.PI * 2);
    ctx.fill();
  }
  const lines: [string, string, number][] = [
    ['2 H₂ + O₂ → 2 H₂O', '#1c4fa8', 120],
    ['PV = nRT', '#1b1f24', 250],
    ['ρ = m / V', '#b3261e', 380],
    ['NaCl → Na⁺ + Cl⁻', '#1f7a4d', 510],
  ];
  ctx.font = `italic 500 76px ${FONT_UI}`;
  for (const [text, color, y] of lines) {
    ctx.fillStyle = color;
    ctx.fillText(text, 90, y);
  }
  ctx.strokeStyle = '#1b1f24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(90, 640);
  ctx.bezierCurveTo(400, 600, 700, 690, 1000, 630);
  ctx.stroke();
  return toTexture(c);
});
