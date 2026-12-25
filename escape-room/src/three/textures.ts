import * as THREE from 'three';

/** Las mismas fuentes que la interfaz (cargadas en styles/fonts.css) */
export const FONT_LABEL = '"Barlow Condensed", "Barlow", system-ui, sans-serif';
export const FONT_UI = '"Barlow", system-ui, sans-serif';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** Textura dibujada en un canvas 2D (rótulos, pantallas, suelo…) */
export function canvasTexture(w: number, h: number, draw: Draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

interface LabelOptions {
  /** Alto del rótulo en metros */
  height?: number;
  color?: string;
  background?: string;
  border?: string;
  font?: string;
  weight?: number;
}

/** Rótulo que siempre mira a la cámara (letras de los nodos, latencias…) */
export function labelSprite(text: string, opts: LabelOptions = {}) {
  const { height = 0.12, color = '#E8F4FF', background = 'rgba(6, 8, 11, 0.82)', border, font = FONT_LABEL } = opts;
  const weight = opts.weight ?? 700;
  const px = 96;
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = `${weight} ${px}px ${font}`;
  const textW = Math.ceil(measure.measureText(text).width);
  const w = textW + px * 0.6;
  const h = px * 1.3;
  const texture = canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
    }
    ctx.font = `${weight} ${px}px ${font}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + px * 0.04);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set((height * w) / h, height, 1);
  return sprite;
}

/** Placa plana con texto (etiquetas pegadas a un objeto) */
export function labelPlane(text: string, width: number, height: number, opts: LabelOptions = {}) {
  const { color = '#E8F4FF', background = 'transparent', font = FONT_LABEL } = opts;
  const weight = opts.weight ?? 700;
  const scale = 512 / width;
  const w = 512;
  const h = Math.max(16, Math.round(height * scale));
  const texture = canvasTexture(w, h, (ctx) => {
    if (background !== 'transparent') {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.font = `${weight} ${Math.round(h * 0.72)}px ${font}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + h * 0.04);
  });
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
  );
}
