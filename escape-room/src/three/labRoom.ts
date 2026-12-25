/**
 * Sala 3D "El laboratorio sellado": un laboratorio de química con azulejo, suelo de vinilo,
 * falso techo con paneles LED (luces de área), bancadas de resina negra, armarios con
 * reactivos, tabla periódica y pizarra. Mismo acabado que la sala 2: materiales físicos,
 * vidrio que refracta (transmission), sombras, resplandor, y reflejos capturados del
 * propio laboratorio.
 *
 * 4 bancadas con los objetos de las 4 preguntas (index1_4) y la puerta de salida:
 *   1 Molécula        tocar átomos de la bandeja para unirlos a la molécula (tocarlos otra vez los quita)
 *   2 pH              tocar un vaso: se le echa jugo de col y queda escogido; − y + marcan el pH
 *   3 Color de llama  tocar una muestra para meterla en la llama del mechero
 *   4 Densidad        tocar un frasco para verterlo en la probeta (si el orden es malo, se enturbia)
 *   5 Salida          teclado del código de salida
 *
 * Misma interfaz que las otras salas (RoomSceneOptions / RoomSceneHandle).
 */
import gsap from 'gsap';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  ceilingTiles,
  labTiles,
  paintedWall,
  periodicTable,
  seeded,
  vinylFloor,
  whiteboard,
} from './proceduralTextures';
import {
  EXIT_INDEX,
  type DoorState,
  type PuzzleState,
  type RoomSceneHandle,
  type RoomSceneOptions,
} from './serverRoom';
import { canvasTexture, FONT_LABEL, labelPlane, labelSprite } from './textures';

/** Cómo se maneja cada objeto (se enseña en la ficha de la pregunta) */
export const LAB_ROOM_HOW_TO: Record<number, string> = {
  1: 'Toca un átomo de la bandeja para unirlo a la molécula. Toca un átomo de la molécula para devolverlo.',
  2: 'Toca un vaso para echarle jugo de col: cambia de color y queda escogido. Marca su pH con − y +.',
  3: 'Toca una muestra para acercarla a la llama del mechero y mira de qué color se pone.',
  4: 'Toca los frascos en el orden en que quieras verterlos en la probeta.',
};

interface Mechanic {
  click: (part: string) => void;
  reset: () => void;
  state: () => PuzzleState;
  update?: (dt: number, t: number, active: boolean) => void;
}

const ROOM = { w: 10, d: 14, h: 3.2 };
const DESK_H = 0.92;
const TILE_H = 1.3;
const OVERVIEW = { camera: new THREE.Vector3(0, 2.45, 6.4), target: new THREE.Vector3(0, 1.0, -1.4) };

/** Color HDR para lo que brilla (pasa del umbral del bloom) */
const glow = (hex: THREE.ColorRepresentation, k: number) => new THREE.Color(hex).multiplyScalar(k);

function part<T extends THREE.Object3D>(obj: T, name: string): T {
  obj.userData.part = name;
  return obj;
}
const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
const hitBox = (w: number, h: number, d: number) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMaterial);
const hitSphere = (r: number) => new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), hitMaterial);

function shadows<T extends THREE.Object3D>(obj: T, cast = true, receive = true): T {
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

/** Sólido de revolución a partir de un perfil [radio, altura] (vasos, frascos, botellas) */
const lathe = (pts: [number, number][], segments = 48) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );

/**
 * Líquido: opaco y brillante. Así entra en la imagen que usa el vidrio para refractar y se ve
 * a través de él (un líquido con transmission dentro de un vidrio con transmission no se pinta).
 */
const liquidMaterial = (color: string) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });

export function createLabRoom(container: HTMLElement, opts: RoomSceneOptions): RoomSceneHandle {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = (s: number) => (reduceMotion ? 0 : s);
  let paused = false;

  /* ───────────── Render y postproceso ───────────── */

  RectAreaLightUniformsLib.init();
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c0e10);
  const pmrem = new THREE.PMREMGenerator(renderer);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.02, 60);
  camera.position.copy(OVERVIEW.camera);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(OVERVIEW.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.5;
  controls.maxDistance = 10;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.screenSpacePanning = true;
  controls.update();

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
  );
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.5, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const accentHex = `#${new THREE.Color(opts.accent).getHexString()}`;
  const accent = new THREE.Color(accentHex);
  const markup = new THREE.Color(0xff3b2f);

  /* ───────────── Materiales ───────────── */

  const steel = new THREE.MeshStandardMaterial({ color: 0xa3abb3, roughness: 0.28, metalness: 0.95 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.45, metalness: 0.8 });
  const casework = new THREE.MeshPhysicalMaterial({
    color: 0xd9dee2,
    roughness: 0.42,
    clearcoat: 0.35,
    clearcoatRoughness: 0.3,
  });
  const epoxy = new THREE.MeshPhysicalMaterial({
    color: 0x15171a,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  const graphite = new THREE.MeshPhysicalMaterial({
    color: 0x22272e,
    roughness: 0.4,
    metalness: 0.3,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  });
  const whitePlastic = new THREE.MeshPhysicalMaterial({ color: 0xeef0f1, roughness: 0.35, clearcoat: 0.4 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.03,
    transmission: 1,
    thickness: 0.004,
    ior: 1.5,
    side: THREE.DoubleSide,
  });
  // Vidrio barato (sin refracción) para las puertas grandes de los armarios
  const paneGlass = new THREE.MeshPhysicalMaterial({
    color: 0xdfeeee,
    roughness: 0.05,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const accentGlow = new THREE.MeshBasicMaterial({ color: glow(accentHex, 3) });

  /* ───────────── Sala: suelo, paredes, techo ───────────── */

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM.w, ROOM.d),
    new THREE.MeshPhysicalMaterial({
      ...vinylFloor([ROOM.w / 2.2, ROOM.d / 2.2]),
      roughness: 0.45,
      clearcoat: 0.6,
      clearcoatRoughness: 0.18,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM.w, ROOM.d),
    new THREE.MeshStandardMaterial({ map: ceilingTiles([ROOM.w / 0.6, ROOM.d / 0.6]), roughness: 0.9 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.h;
  scene.add(ceiling);

  // Cada pared: pintura arriba, azulejo hasta TILE_H, un perfil de protección y el zócalo
  const tileMaps = (len: number) => labTiles([len / 1.2, TILE_H / 1.2]);
  const walls: [number, number, number, number][] = [
    [0, -ROOM.d / 2, 0, ROOM.w],
    [0, ROOM.d / 2, Math.PI, ROOM.w],
    [-ROOM.w / 2, 0, Math.PI / 2, ROOM.d],
    [ROOM.w / 2, 0, -Math.PI / 2, ROOM.d],
  ];
  for (const [x, z, ry, len] of walls) {
    const wall = new THREE.Group();
    wall.position.set(x, 0, z);
    wall.rotation.y = ry;
    const paint = new THREE.Mesh(
      new THREE.PlaneGeometry(len, ROOM.h),
      new THREE.MeshStandardMaterial({ map: paintedWall([len / 3, 1]), roughness: 0.85 }),
    );
    paint.position.y = ROOM.h / 2;
    const tiles = new THREE.Mesh(
      new THREE.PlaneGeometry(len, TILE_H),
      new THREE.MeshPhysicalMaterial({ ...tileMaps(len), clearcoat: 0.5, clearcoatRoughness: 0.1 }),
    );
    tiles.position.set(0, TILE_H / 2, 0.004);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.025), whitePlastic);
    rail.position.set(0, TILE_H + 0.02, 0.012);
    const skirting = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.02), darkSteel);
    skirting.position.set(0, 0.05, 0.01);
    wall.add(paint, shadows(tiles, false, true), rail, skirting);
    paint.receiveShadow = true;
    scene.add(wall);
  }

  /* ───────────── Luz: paneles LED del techo y una luz cenital con sombras ───────────── */

  const PANELS: [number, number][] = [
    [-2.3, -4.4],
    [2.3, -4.4],
    [-2.3, -0.5],
    [2.3, -0.5],
    [-2.3, 3.4],
    [2.3, 3.4],
  ];
  const panelGeo = new THREE.PlaneGeometry(1.2, 0.6);
  const panelMat = new THREE.MeshBasicMaterial({ color: glow(0xf4f8ff, 2.2) });
  for (const [x, z] of PANELS) {
    const light = new THREE.RectAreaLight(0xf2f6ff, 4.2, 1.2, 0.6);
    light.position.set(x, ROOM.h - 0.02, z);
    light.lookAt(x, 0, z);
    const panel = new THREE.Mesh(panelGeo, panelMat);
    panel.rotation.x = Math.PI / 2;
    panel.position.set(x, ROOM.h - 0.012, z);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.02, 0.66), steel);
    frame.position.set(x, ROOM.h - 0.005, z);
    scene.add(light, panel, frame);
  }
  scene.add(new THREE.HemisphereLight(0xeef4ff, 0x2a2d30, 0.35));
  const top = new THREE.DirectionalLight(0xffffff, 1.3);
  top.position.set(2.5, 9, 3.5);
  top.castShadow = true;
  top.shadow.mapSize.set(2048, 2048);
  Object.assign(top.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 2, far: 25 });
  top.shadow.bias = -0.0005;
  top.shadow.normalBias = 0.02;
  top.shadow.radius = 5;
  scene.add(top, top.target);

  /* ───────────── Mobiliario fijo ───────────── */

  // Bancadas perimetrales a los dos lados: armario bajo, encimera, armario alto de vidrio con reactivos
  const rand = seeded(77);
  const bottleShape = lathe([
    [0, 0],
    [0.028, 0],
    [0.03, 0.006],
    [0.03, 0.1],
    [0.018, 0.12],
    [0.011, 0.128],
    [0.011, 0.142],
  ]);
  const bottleColors = ['#7a4a12', '#7a4a12', '#e6eef2', '#2f5f8a', '#7a4a12', '#e6eef2'];
  const bottleMats = bottleColors.map(
    (c) =>
      new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.08,
        transparent: true,
        opacity: 0.88,
        clearcoat: 1,
      }),
  );
  const capGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.02, 20);
  const capMats = ['#1b1f24', '#f2f2f0', '#b3261e', '#2457a6'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }),
  );
  const labelMat = new THREE.MeshStandardMaterial({ color: 0xf7f5ee, roughness: 0.8 });
  const labelGeo = new THREE.CylinderGeometry(0.0305, 0.0305, 0.045, 24, 1, true, -0.9, 1.8);

  function bottle(at: THREE.Vector3, parent: THREE.Object3D) {
    const b = new THREE.Group();
    b.position.copy(at);
    b.rotation.y = rand() * 0.6 - 0.3;
    const body = new THREE.Mesh(bottleShape, bottleMats[Math.floor(rand() * bottleMats.length)]);
    const cap = new THREE.Mesh(capGeo, capMats[Math.floor(rand() * capMats.length)]);
    cap.position.y = 0.148;
    const label = new THREE.Mesh(labelGeo, labelMat);
    label.position.y = 0.055;
    b.add(body, cap, label);
    parent.add(shadows(b, true, false));
  }

  function perimeter(side: -1 | 1) {
    const L = 11;
    const g = new THREE.Group();
    g.position.set(side * (ROOM.w / 2 - 0.31), 0, 0);
    g.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(L, DESK_H - 0.1, 0.58), casework);
    base.position.set(0, 0.08 + (DESK_H - 0.1) / 2, -0.01);
    const kick = new THREE.Mesh(new THREE.BoxGeometry(L, 0.08, 0.52), darkSteel);
    kick.position.set(0, 0.04, -0.03);
    g.add(shadows(base), kick);
    // Frentes de puertas y tiradores, módulos de 0,6 m
    const doorGeo = new RoundedBoxGeometry(0.58, DESK_H - 0.2, 0.016, 2, 0.006);
    const handleGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.13, 10);
    const sinkAt = side < 0 ? 1.2 : 99;
    for (let x = -L / 2 + 0.3; x < L / 2; x += 0.6) {
      const front = new THREE.Mesh(doorGeo, casework);
      front.position.set(x, 0.12 + (DESK_H - 0.2) / 2, 0.285);
      const handle = new THREE.Mesh(handleGeo, steel);
      handle.position.set(x + 0.22, DESK_H - 0.22, 0.305);
      g.add(front, handle);
    }
    // Encimera de resina (con hueco para el fregadero en el lado izquierdo)
    const topY = DESK_H - 0.0175;
    const addTop = (x0: number, x1: number, z0 = -0.32, z1 = 0.34) => {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.035, z1 - z0), epoxy);
      slab.position.set((x0 + x1) / 2, topY, (z0 + z1) / 2);
      g.add(shadows(slab));
    };
    if (sinkAt < L) {
      addTop(-L / 2, sinkAt - 0.28);
      addTop(sinkAt + 0.28, L / 2);
      addTop(sinkAt - 0.28, sinkAt + 0.28, -0.32, -0.2);
      addTop(sinkAt - 0.28, sinkAt + 0.28, 0.2, 0.34);
      // Pila de acero: una caja vista por dentro
      const basin = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.22, 0.4),
        new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.35, metalness: 0.9, side: THREE.BackSide }),
      );
      basin.position.set(sinkAt, DESK_H - 0.11, 0);
      basin.receiveShadow = true;
      const tap = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0, -0.26),
            new THREE.Vector3(0, 0.3, -0.26),
            new THREE.Vector3(0, 0.38, -0.16),
            new THREE.Vector3(0, 0.3, -0.06),
            new THREE.Vector3(0, 0.22, -0.05),
          ]),
          40,
          0.012,
          12,
        ),
        steel,
      );
      tap.position.set(sinkAt, DESK_H, 0);
      g.add(basin, shadows(tap));
    } else addTop(-L / 2, L / 2);

    // Armario alto: caja abierta con estante, puertas de vidrio y botellas dentro
    const cab = new THREE.Group();
    cab.position.set(0, 1.55, -0.14);
    const back = new THREE.Mesh(new THREE.BoxGeometry(L, 0.82, 0.02), casework);
    back.position.set(0, 0.41, -0.16);
    const shelfGeo = new THREE.BoxGeometry(L, 0.02, 0.34);
    for (const y of [0, 0.4, 0.82]) {
      const shelf = new THREE.Mesh(shelfGeo, casework);
      shelf.position.y = y;
      cab.add(shadows(shelf));
    }
    cab.add(back);
    for (let x = -L / 2 + 0.6; x < L / 2; x += 1.2) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.78), paneGlass);
      pane.position.set(x, 0.41, 0.172);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.8, 0.012), steel);
      frame.position.set(x, 0.41, 0.166);
      frame.scale.set(1, 1, 1);
      // Solo el marco: un aro hecho con 4 listones
      const bar = (w: number, h: number, px: number, py: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.014), steel);
        m.position.set(x + px, 0.41 + py, 0.17);
        cab.add(m);
      };
      bar(1.18, 0.02, 0, 0.39);
      bar(1.18, 0.02, 0, -0.39);
      bar(0.02, 0.8, 0.58, 0);
      bar(0.02, 0.8, -0.58, 0);
      cab.add(pane);
      for (const sy of [0.01, 0.41]) {
        const n = 3 + Math.floor(rand() * 4);
        for (let k = 0; k < n; k++) bottle(new THREE.Vector3(x - 0.45 + k * 0.17 + rand() * 0.04, sy, -0.02), cab);
      }
    }
    g.add(cab);
    scene.add(g);
    return g;
  }
  const leftBench = perimeter(-1);
  const rightBench = perimeter(1);

  // Algunos objetos sobre las encimeras laterales (en su espacio local: x a lo largo de la pared)
  {
    const flask = lathe([
      [0, 0],
      [0.06, 0],
      [0.062, 0.01],
      [0.02, 0.13],
      [0.018, 0.17],
      [0.021, 0.175],
    ]);
    const addFlask = (parent: THREE.Group, x: number, color: string) => {
      const f = new THREE.Group();
      f.position.set(x, DESK_H, 0.05);
      const liquid = new THREE.Mesh(
        lathe([
          [0, 0.004],
          [0.056, 0.004],
          [0.058, 0.012],
          [0.042, 0.06],
          [0, 0.06],
        ]),
        liquidMaterial(color),
      );
      f.add(new THREE.Mesh(flask, glass), liquid);
      parent.add(f);
    };
    addFlask(leftBench, -2.4, '#2f9e5a');
    addFlask(leftBench, -2.15, '#d9a227');
    addFlask(rightBench, 2.6, '#3a6fd1');
    // Balanza de precisión
    const scale = new THREE.Group();
    scale.position.set(-0.6, DESK_H, 0.02);
    const sBody = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.08, 0.3, 3, 0.02), whitePlastic);
    sBody.position.y = 0.04;
    const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.006, 40), steel);
    pan.position.set(0, 0.085, -0.03);
    const lcd = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.03),
      new THREE.MeshBasicMaterial({
        map: canvasTexture(256, 80, (ctx, w, h) => {
          ctx.fillStyle = '#0b1a10';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#7dff9e';
          ctx.font = `700 60px ${FONT_LABEL}`;
          ctx.textAlign = 'right';
          ctx.fillText('0.000 g', w - 16, 62);
        }),
        color: glow(0xffffff, 1.4),
      }),
    );
    lcd.position.set(0, 0.05, 0.151);
    lcd.rotation.x = -0.3;
    scale.add(shadows(sBody), shadows(pan), lcd);
    rightBench.add(scale);
    // Gradilla con tubos de ensayo
    const rack = new THREE.Group();
    rack.position.set(1.4, DESK_H, 0.05);
    const rackBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.08), whitePlastic);
    rackBody.position.y = 0.035;
    rack.add(shadows(rackBody));
    const tube = lathe([
      [0, 0.0],
      [0.006, 0.001],
      [0.009, 0.008],
      [0.009, 0.14],
    ]);
    ['#d9452b', '#e6eef2', '#2457a6', '#e8b62a', '#2f9e5a', '#e6eef2'].forEach((c, i) => {
      const t = new THREE.Group();
      t.position.set(-0.13 + i * 0.052, 0.02, 0);
      const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.06, 16), liquidMaterial(c));
      fill.position.y = 0.035;
      t.add(new THREE.Mesh(tube, glass), fill);
      rack.add(t);
    });
    leftBench.add(rack);
  }

  // Pared del fondo: tabla periódica, señales, extintor, lavaojos
  {
    const back = -ROOM.d / 2 + 0.02;
    const poster = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 1.5),
      new THREE.MeshStandardMaterial({ map: periodicTable(), roughness: 0.6 }),
    );
    poster.position.set(-2.9, 1.95, back + 0.012);
    const pframe = new THREE.Mesh(new THREE.BoxGeometry(2.36, 1.56, 0.02), darkSteel);
    pframe.position.set(-2.9, 1.95, back + 0.001);
    scene.add(poster, pframe);

    const sign = (text: string, sub: string, bg: string, fg: string, x: number, y: number, w = 0.42, h = 0.3) => {
      const tex = canvasTexture(512, Math.round((512 * h) / w), (ctx, cw, ch) => {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, cw, ch);
        ctx.strokeStyle = fg;
        ctx.lineWidth = 10;
        ctx.strokeRect(14, 14, cw - 28, ch - 28);
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.round(ch * 0.28)}px ${FONT_LABEL}`;
        ctx.fillText(text, cw / 2, ch * 0.5);
        ctx.font = `600 ${Math.round(ch * 0.15)}px ${FONT_LABEL}`;
        ctx.fillText(sub, cw / 2, ch * 0.78);
      });
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }),
      );
      m.position.set(x, y, back + 0.01);
      scene.add(m);
    };
    sign('⚠ RIESGO QUÍMICO', 'USO OBLIGATORIO DE GAFAS', '#f2c230', '#1b1f24', 1.75, 2.05, 0.5, 0.32);
    sign('LAVAOJOS', 'EMERGENCIA', '#1f8a4c', '#ffffff', 3.4, 1.85, 0.42, 0.3);
    sign('LABORATORIO SELLADO', 'NIVEL DE CONTENCIÓN 2', '#b3261e', '#ffffff', 0, 2.92, 1.1, 0.22);

    // Extintor
    const ext = new THREE.Group();
    ext.position.set(2.15, 0.55, back + 0.12);
    const red = new THREE.MeshPhysicalMaterial({ color: 0xc0261c, roughness: 0.3, clearcoat: 1 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.46, 32), red);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.075, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), red);
    dome.position.y = 0.23;
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 16), darkSteel);
    valve.position.y = 0.33;
    const hose = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.33, 0),
          new THREE.Vector3(0.06, 0.3, 0.05),
          new THREE.Vector3(0.09, 0.0, 0.06),
          new THREE.Vector3(0.08, -0.15, 0.04),
        ]),
        24,
        0.008,
        8,
      ),
      new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7 }),
    );
    ext.add(body, dome, valve, hose);
    scene.add(shadows(ext));
    // Ducha lavaojos: tubería y cuenco verde
    const eyewash = new THREE.Group();
    eyewash.position.set(3.4, 0, back + 0.15);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 16), steel);
    pipe.position.y = 0.55;
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.08, 0.08, 32, 1, true),
      new THREE.MeshPhysicalMaterial({ color: 0x1f8a4c, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }),
    );
    bowl.position.y = 1.12;
    eyewash.add(shadows(pipe), shadows(bowl));
    scene.add(eyewash);
  }

  // Pared de delante: pizarra blanca
  {
    const front = ROOM.d / 2 - 0.02;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 1.5),
      new THREE.MeshPhysicalMaterial({ map: whiteboard(), roughness: 0.25, clearcoat: 0.8 }),
    );
    board.position.set(0, 1.6, front - 0.014);
    board.rotation.y = Math.PI;
    const bframe = new THREE.Mesh(new THREE.BoxGeometry(3.06, 1.56, 0.02), steel);
    bframe.position.set(0, 1.6, front - 0.004);
    const tray = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.03, 0.07), steel);
    tray.position.set(0, 0.83, front - 0.04);
    scene.add(board, bframe, tray);
  }

  /* ───────────── Bancadas de las preguntas ───────────── */

  interface Station {
    index: number;
    group: THREE.Group;
    mechanic: Mechanic;
    tag: THREE.Sprite;
    marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    fill: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    solved: boolean;
    wrong: number;
    focus: THREE.Vector3;
    view: THREE.Vector3;
  }
  const stations: Station[] = [];
  const emit = (s: Station) => opts.onState(s.index, s.mechanic.state());

  function tagSprite(text: string, solved: boolean) {
    const tag = labelSprite(text, {
      height: 0.18,
      background: solved ? '#1B1F24' : accentHex,
      color: '#FBFBF9',
      border: solved ? accentHex : '#1B1F24',
    });
    tag.position.set(0, 1.95, 0);
    return tag;
  }

  function floorMarker(group: THREE.Group, radius: number, at = new THREE.Vector3()) {
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(radius, radius + 0.045, 96),
      new THREE.MeshBasicMaterial({ color: accent.clone(), transparent: true, opacity: 0.35, depthWrite: false }),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.copy(at).setY(0.006);
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 96),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.12, depthWrite: false }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.copy(at).setY(0.004);
    fill.visible = false;
    group.add(marker, fill);
    return { marker, fill };
  }

  /** Bancada de laboratorio: armario con cajones y puertas, encimera de resina negra */
  function station(
    index: number,
    x: number,
    z: number,
    build: (top: THREE.Group) => Mechanic,
    focusLocal = new THREE.Vector3(0, DESK_H + 0.2, 0),
    viewLocal = new THREE.Vector3(0, DESK_H + 0.9, 1.5),
  ) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = Math.atan2(0 - x, 10 - z);
    group.userData.station = index;

    const body = new THREE.Mesh(new RoundedBoxGeometry(1.7, DESK_H - 0.12, 0.84, 3, 0.015), casework);
    body.position.y = 0.08 + (DESK_H - 0.12) / 2;
    const kick = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 0.78), darkSteel);
    kick.position.y = 0.04;
    const slab = new THREE.Mesh(new RoundedBoxGeometry(1.8, 0.035, 0.95, 2, 0.008), epoxy);
    slab.position.y = DESK_H - 0.0175;
    group.add(shadows(body), kick, shadows(slab));
    // Cajones arriba y puertas abajo, con tiradores de acero
    const handleGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.12, 10);
    for (let k = 0; k < 3; k++) {
      const dx = -0.56 + k * 0.56;
      const drawer = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.17, 0.016, 2, 0.006), casework);
      drawer.position.set(dx, DESK_H - 0.17, 0.425);
      const h = new THREE.Mesh(handleGeo, steel);
      h.rotation.z = Math.PI / 2;
      h.position.set(dx, DESK_H - 0.17, 0.445);
      group.add(drawer, h);
    }
    for (const dx of [-0.42, 0.42]) {
      const door = new THREE.Mesh(new RoundedBoxGeometry(0.82, DESK_H - 0.36, 0.016, 2, 0.006), casework);
      door.position.set(dx, 0.1 + (DESK_H - 0.36) / 2, 0.425);
      const h = new THREE.Mesh(handleGeo, steel);
      h.position.set(dx + (dx < 0 ? 0.36 : -0.36), DESK_H - 0.4, 0.445);
      group.add(door, h);
    }
    // Línea del color de la sala bajo el canto de la encimera
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.01, 0.006), accentGlow);
    strip.position.set(0, DESK_H - 0.045, 0.43);
    group.add(strip);

    const surface = new THREE.Group();
    surface.position.y = DESK_H;
    const mechanic = build(surface);
    group.add(surface);

    const tag = tagSprite(String(index).padStart(2, '0'), false);
    group.add(tag);
    const { marker, fill } = floorMarker(group, 1.05);
    scene.add(group);
    group.updateMatrixWorld();
    stations.push({
      index,
      group,
      mechanic,
      tag,
      marker,
      fill,
      solved: false,
      wrong: 0,
      focus: focusLocal.clone().applyMatrix4(group.matrixWorld),
      view: viewLocal.clone().applyMatrix4(group.matrixWorld),
    });
    return group;
  }

  /** Botones − / + y una pantalla LCD (báscula, pH-metro) */
  function plusMinus(parent: THREE.Group, at: THREE.Vector3, gap = 0.09) {
    const caps = new Map<string, THREE.Object3D>();
    for (const [name, text, dx] of [
      ['minus', '−', -gap / 2],
      ['plus', '+', gap / 2],
    ] as const) {
      const button = part(new THREE.Group(), name);
      button.position.set(at.x + dx, at.y, at.z);
      const cap = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.024, 0.05, 3, 0.008), graphite);
      cap.position.y = 0.012;
      const label = labelPlane(text, 0.04, 0.036, { color: '#E8F4FF' });
      label.rotation.x = -Math.PI / 2;
      label.position.y = 0.0245;
      cap.add(label);
      button.add(shadows(cap), hitBox(0.08, 0.06, 0.07));
      parent.add(button);
      caps.set(name, cap);
    }
    return (name: string) => gsap.fromTo(caps.get(name)!.position, { y: 0.005 }, { y: 0.012, duration: motion(0.18) });
  }

  function lcdScreen(w: number, h: number) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = Math.round((256 * h) / w);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex, color: glow(0xffffff, 1.5) }),
    );
    const draw = (big: string, small: string) => {
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0a1a10';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#7dff9e';
      ctx.textAlign = 'right';
      ctx.font = `700 ${Math.round(c.height * 0.72)}px ${FONT_LABEL}`;
      ctx.fillText(big, c.width * 0.74, c.height * 0.8);
      ctx.font = `700 ${Math.round(c.height * 0.36)}px ${FONT_LABEL}`;
      ctx.fillText(small, c.width - 12, c.height * 0.8);
      tex.needsUpdate = true;
    };
    return { mesh, draw };
  }

  /* 1 · Molécula: los átomos van de la bandeja a la molécula (tetraédrica alrededor del átomo central) */
  station(
    1,
    -2.3,
    1.7,
    (top) => {
      const tray = new THREE.Mesh(
        new RoundedBoxGeometry(0.64, 0.03, 0.34, 3, 0.012),
        new THREE.MeshStandardMaterial({ color: 0xd4d9dd, roughness: 0.7 }),
      );
      tray.position.set(-0.42, 0.015, 0.02);
      top.add(shadows(tray, false, true));
      const TYPES = {
        C: { r: 0.042, color: 0x1c1e21, name: 'C' },
        H: { r: 0.03, color: 0xf3f3f0, name: 'H' },
        O: { r: 0.04, color: 0xd0362a, name: 'O' },
      } as const;
      type AtomType = keyof typeof TYPES;
      const list: AtomType[] = ['C', 'C', 'O', 'O', 'H', 'H', 'H', 'H', 'H'];
      const homes = [
        [-0.64, -0.07],
        [-0.53, -0.07],
        [-0.33, -0.07],
        [-0.22, -0.07],
        [-0.65, 0.09],
        [-0.54, 0.09],
        [-0.43, 0.09],
        [-0.32, 0.09],
        [-0.21, 0.09],
      ];
      const wellGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.004, 24);
      const wellMat = new THREE.MeshStandardMaterial({ color: 0xaab2b9, roughness: 0.9 });
      const atoms = list.map((type, i) => {
        const T = TYPES[type];
        const home = new THREE.Vector3(homes[i][0], 0.032 + T.r * 0.8, homes[i][1]);
        const well = new THREE.Mesh(wellGeo, wellMat);
        well.position.set(homes[i][0], 0.031, homes[i][1]);
        top.add(well);
        const group = part(new THREE.Group(), `atom:${i}`);
        group.position.copy(home);
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(T.r, 40, 28),
          new THREE.MeshPhysicalMaterial({ color: T.color, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 }),
        );
        ball.castShadow = true;
        group.add(ball, hitSphere(Math.max(T.r * 1.3, 0.04)));
        top.add(group);
        return { type, r: T.r, group, home };
      });
      // Los rótulos de la bandeja
      for (const [text, x, z] of [
        ['C', -0.585, -0.135],
        ['O', -0.275, -0.135],
        ['H', -0.43, 0.165],
      ] as const) {
        const l = labelPlane(text, 0.05, 0.03, { color: '#4a525b' });
        l.rotation.x = -Math.PI / 2;
        l.position.set(x, 0.031, z);
        top.add(l);
      }

      // Soporte donde se arma la molécula
      const M = new THREE.Vector3(0.38, 0.3, 0);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.025, 64), graphite);
      stand.position.set(M.x, 0.0125, M.z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.004, 8, 96), accentGlow);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(M.x, 0.027, M.z);
      top.add(shadows(stand), ring);

      const DIRS = [
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0.943, -0.333, 0),
        new THREE.Vector3(-0.471, -0.333, 0.816),
        new THREE.Vector3(-0.471, -0.333, -0.816),
      ];
      DIRS.push(...DIRS.map((d) => d.clone().negate()));
      const bondMat = new THREE.MeshPhysicalMaterial({ color: 0xc9cdd2, roughness: 0.3, metalness: 0.4 });
      const bonds = DIRS.map(() => {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 12), bondMat);
        b.visible = false;
        b.castShadow = true;
        top.add(b);
        return b;
      });

      let inMol: number[] = [];
      let rot = 0;
      const target = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      const tmp = new THREE.Vector3();
      const centerOf = () =>
        inMol.find((i) => atoms[i].type === 'C') ?? inMol.find((i) => atoms[i].type === 'O') ?? inMol[0];
      const slotOf = (i: number) => {
        const c = centerOf();
        if (i === c) return M.clone();
        const k = inMol.filter((j) => j !== c).indexOf(i);
        const len = atoms[c].r + atoms[i].r + 0.06;
        return DIRS[k].clone().multiplyScalar(len).applyAxisAngle(up, rot).add(M);
      };

      return {
        click(name) {
          const i = Number(name.slice(5));
          inMol = inMol.includes(i) ? inMol.filter((j) => j !== i) : [...inMol, i];
        },
        reset() {
          inMol = [];
        },
        state() {
          const count = (t: AtomType) => inMol.filter((i) => atoms[i].type === t).length;
          const parts = (['C', 'H', 'O'] as const).filter((t) => count(t) > 0).map((t) => `${t}${count(t)}`);
          return {
            answer: parts.length ? parts.join('') : null,
            display: parts.length
              ? `Molécula: ${parts.map((p) => `${p.slice(1)} ${p[0]}`).join(' · ')}`
              : 'Molécula vacía',
          };
        },
        update(dt) {
          if (!reduceMotion) rot += dt * 0.5;
          const k = 1 - Math.exp(-dt * 8);
          atoms.forEach((a, i) => {
            target.copy(inMol.includes(i) ? slotOf(i) : a.home);
            a.group.position.lerp(target, k);
          });
          // Enlaces entre el átomo central y cada vecino (solo cuando ya han llegado)
          const c = centerOf();
          const neighbors = inMol.filter((j) => j !== c);
          bonds.forEach((b, k2) => {
            const i = neighbors[k2];
            if (i === undefined || c === undefined || atoms[i].group.position.distanceTo(slotOf(i)) > 0.03) {
              b.visible = false;
              return;
            }
            const p0 = atoms[c].group.position;
            const p1 = atoms[i].group.position;
            tmp.subVectors(p1, p0);
            const len = tmp.length();
            b.visible = true;
            b.position.copy(p0).addScaledVector(tmp, 0.5);
            b.scale.set(1, len, 1);
            b.quaternion.setFromUnitVectors(up, tmp.normalize());
          });
        },
      };
    },
    new THREE.Vector3(0.08, DESK_H + 0.18, 0),
    new THREE.Vector3(0.08, DESK_H + 0.85, 1.25),
  );

  /* 2 · pH: tres vasos con líquidos transparentes, jugo de col lombarda y un pH-metro */
  station(
    2,
    -2.3,
    -2.5,
    (top) => {
      const LIQUIDS = [
        { id: 'BICARBONATO', letter: 'A', color: '#1f9e8f' },
        { id: 'LIMON', letter: 'B', color: '#ff4f9a' },
        { id: 'AGUA', letter: 'C', color: '#6b3fa8' },
      ];
      const CLEAR = new THREE.Color('#aec4d0');
      const beakerGeo = lathe([
        [0, 0.001],
        [0.043, 0.001],
        [0.045, 0.005],
        [0.045, 0.108],
        [0.049, 0.113],
      ]);
      const marks = canvasTexture(256, 128, (ctx, _w, h) => {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 3;
        for (let k = 1; k <= 4; k++) {
          const y = h - k * 24;
          ctx.beginPath();
          ctx.moveTo(10, y);
          ctx.lineTo(k % 2 ? 40 : 60, y);
          ctx.stroke();
        }
        ctx.font = `600 18px ${FONT_LABEL}`;
        ctx.fillText('100 ml', 66, h - 92);
      });
      const marksMat = new THREE.MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false });
      const beakers = LIQUIDS.map((l, i) => {
        const group = part(new THREE.Group(), `beaker:${i}`);
        group.position.set(-0.42 + i * 0.2, 0, 0.06);
        const liquidMat = liquidMaterial('#aec4d0');
        const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.0415, 0.0415, 0.06, 40), liquidMat);
        liquid.position.y = 0.032;
        const print = new THREE.Mesh(new THREE.CylinderGeometry(0.0455, 0.0455, 0.1, 32, 1, true, -0.6, 1.2), marksMat);
        print.position.y = 0.055;
        group.add(new THREE.Mesh(beakerGeo, glass), liquid, print, hitBox(0.11, 0.14, 0.11));
        const label = labelPlane(l.letter, 0.05, 0.05, { color: '#1b1f24', background: '#f7f5ee' });
        label.rotation.x = -Math.PI / 2;
        label.position.set(group.position.x, 0.001, 0.15);
        top.add(group, label);
        return { ...l, group, liquidMat, colored: 0 };
      });
      // Anillo bajo el vaso escogido
      const pick = new THREE.Mesh(new THREE.RingGeometry(0.058, 0.066, 64), accentGlow);
      pick.rotation.x = -Math.PI / 2;
      pick.position.y = 0.002;
      pick.visible = false;
      top.add(pick);

      // Frasco cuentagotas con jugo de col y su pipeta
      const BOTTLE = new THREE.Vector3(-0.7, 0, -0.2);
      const dropBottle = new THREE.Group();
      dropBottle.position.copy(BOTTLE);
      const bottleGeo = lathe([
        [0, 0],
        [0.034, 0],
        [0.036, 0.006],
        [0.036, 0.075],
        [0.02, 0.095],
        [0.016, 0.1],
      ]);
      const juice = new THREE.Mesh(
        lathe([
          [0, 0.004],
          [0.032, 0.004],
          [0.032, 0.06],
          [0, 0.06],
        ]),
        liquidMaterial('#5b2a86'),
      );
      dropBottle.add(new THREE.Mesh(bottleGeo, glass), juice);
      const tag = labelPlane('COL LOMBARDA', 0.07, 0.018, { color: '#1b1f24', background: '#f7f5ee' });
      tag.position.set(0, 0.04, 0.0365);
      dropBottle.add(tag);
      top.add(dropBottle);
      const pipette = new THREE.Group();
      const REST = new THREE.Vector3(BOTTLE.x, 0.09, BOTTLE.z);
      pipette.position.copy(REST);
      const pTube = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.0025, 0.1, 16), glass);
      pTube.position.y = 0.05;
      const bulb = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.011, 0.025, 8, 16),
        new THREE.MeshPhysicalMaterial({ color: 0x8a1f1a, roughness: 0.5, clearcoat: 0.3 }),
      );
      bulb.position.y = 0.115;
      pipette.add(pTube, bulb);
      top.add(shadows(pipette, true, false));
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.005, 16, 12), liquidMaterial('#5b2a86'));
      drop.visible = false;
      top.add(drop);

      // pH-metro de sobremesa con electrodo en su soporte
      const METER = new THREE.Vector3(0.45, 0, -0.02);
      const meter = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.07, 0.22, 3, 0.015), whitePlastic);
      meter.position.set(METER.x, 0.035, METER.z);
      const lcd = lcdScreen(0.14, 0.05);
      lcd.mesh.position.set(METER.x, 0.071, METER.z - 0.035);
      lcd.mesh.rotation.x = -Math.PI / 2;
      const press = plusMinus(top, new THREE.Vector3(METER.x, 0.07, METER.z + 0.06), 0.1);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.36, 12), steel);
      rod.position.set(METER.x + 0.18, 0.18, METER.z - 0.08);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 12), steel);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(METER.x + 0.12, 0.33, METER.z - 0.08);
      const probe = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.15, 16), graphite);
      probe.position.set(METER.x + 0.06, 0.26, METER.z - 0.08);
      top.add(shadows(meter), lcd.mesh, shadows(rod), arm, shadows(probe));

      let selected: number | null = null;
      let ph = 0;
      const draw = () => lcd.draw(String(ph), 'pH');
      draw();
      const colorTo = (b: (typeof beakers)[number], color: THREE.Color, delay = 0) => {
        gsap.killTweensOf(b.liquidMat.color);
        gsap.to(b.liquidMat.color, { r: color.r, g: color.g, b: color.b, duration: motion(0.9), delay: motion(delay) });
      };

      return {
        click(name) {
          if (name === 'minus' || name === 'plus') {
            press(name);
            ph = Math.min(14, Math.max(0, ph + (name === 'plus' ? 1 : -1)));
            draw();
            return;
          }
          const i = Number(name.slice(7));
          const b = beakers[i];
          selected = i;
          pick.visible = true;
          pick.position.x = b.group.position.x;
          pick.position.z = b.group.position.z;
          if (b.colored) return;
          b.colored = 1;
          // La pipeta va al vaso, cae una gota y el líquido cambia de color
          const over = new THREE.Vector3(b.group.position.x, 0.16, b.group.position.z);
          gsap.killTweensOf(pipette.position);
          gsap
            .timeline()
            .to(pipette.position, { x: over.x, y: over.y, z: over.z, duration: motion(0.5), ease: 'power2.inOut' })
            .add(() => {
              drop.visible = true;
              drop.position.set(over.x, over.y - 0.005, over.z);
            })
            .to(drop.position, { y: 0.065, duration: motion(0.25), ease: 'power2.in' })
            .add(() => {
              drop.visible = false;
            })
            .to(
              pipette.position,
              { x: REST.x, y: REST.y, z: REST.z, duration: motion(0.5), ease: 'power2.inOut' },
              '+=0.15',
            );
          colorTo(b, new THREE.Color(b.color), 0.75);
        },
        reset() {
          selected = null;
          pick.visible = false;
          ph = 0;
          draw();
          beakers.forEach((b) => {
            b.colored = 0;
            colorTo(b, CLEAR);
          });
        },
        state() {
          const b = selected === null ? null : beakers[selected];
          return {
            answer: b ? `${b.id}:${ph}` : null,
            display: b ? `Vaso ${b.letter} · pH ${ph}` : `Toca un vaso · pH ${ph}`,
          };
        },
      };
    },
    new THREE.Vector3(0.14, DESK_H + 0.12, 0),
    new THREE.Vector3(0.14, DESK_H + 0.85, 1.3),
  );

  /* 3 · Color de la llama: mechero Bunsen y tres muestras numeradas */
  station(
    3,
    2.3,
    -2.5,
    (top) => {
      const BURNER = new THREE.Vector3(0.2, 0, -0.04);
      const mat = new THREE.Mesh(
        new RoundedBoxGeometry(0.3, 0.012, 0.3, 2, 0.004),
        new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.85 }),
      );
      mat.position.set(BURNER.x, 0.006, BURNER.z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.022, 48), darkSteel);
      base.position.set(BURNER.x, 0.023, BURNER.z);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.14, 24), steel);
      barrel.position.set(BURNER.x, 0.1, BURNER.z);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.025, 24), steel);
      collar.position.set(BURNER.x, 0.05, BURNER.z);
      const hose = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(BURNER.x - 0.05, 0.03, BURNER.z),
            new THREE.Vector3(BURNER.x - 0.16, 0.012, BURNER.z - 0.04),
            new THREE.Vector3(BURNER.x - 0.3, 0.012, BURNER.z - 0.25),
            new THREE.Vector3(BURNER.x - 0.36, 0.04, BURNER.z - 0.36),
          ]),
          48,
          0.0075,
          10,
        ),
        new THREE.MeshPhysicalMaterial({ color: 0xd2541e, roughness: 0.45, clearcoat: 0.4 }),
      );
      const valve = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.06, 0.04, 2, 0.008), steel);
      valve.position.set(BURNER.x - 0.37, 0.03, BURNER.z - 0.39);
      top.add(shadows(mat, false, true), shadows(base), shadows(barrel), collar, shadows(hose), shadows(valve));

      // Llama: conos aditivos con un degradado de transparencia; parpadea
      const fade = canvasTexture(16, 128, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
        g.addColorStop(1, 'rgba(255,255,255,1)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      const flameMat = (color: THREE.Color) =>
        new THREE.MeshBasicMaterial({
          color,
          alphaMap: fade,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        });
      const BASE_COLOR = new THREE.Color('#4f86ff');
      const COLORS: Record<string, THREE.Color> = {
        '1': new THREE.Color('#ffae2b'),
        '2': new THREE.Color('#2cf08a'),
        '3': new THREE.Color('#c48dff'),
      };
      const flame = new THREE.Group();
      flame.position.set(BURNER.x, 0.17, BURNER.z);
      const outerMat = flameMat(glow(BASE_COLOR, 1.6));
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.17, 32, 1, true), outerMat);
      outer.position.y = 0.085;
      const midMat = flameMat(glow(BASE_COLOR, 1.2));
      const mid = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.12, 32, 1, true), midMat);
      mid.position.y = 0.06;
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.045, 24, 1, true), flameMat(glow('#3d6dff', 3)));
      inner.position.y = 0.0225;
      flame.add(outer, mid, inner);
      const flameLight = new THREE.PointLight(0x4f86ff, 0.5, 1.4, 2);
      flameLight.position.set(BURNER.x, 0.26, BURNER.z);
      top.add(flame, flameLight);
      const flameColor = BASE_COLOR.clone();
      let flameTarget = BASE_COLOR;
      let strength = 0.45;

      // Gradilla con tres muestras (asa, hilo y lazo con el polvo)
      const RACK = new THREE.Vector3(-0.4, 0, 0.05);
      const rack = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.06, 0.08, 2, 0.01), whitePlastic);
      rack.position.set(RACK.x, 0.03, RACK.z);
      top.add(shadows(rack));
      const vial = lathe([
        [0, 0],
        [0.011, 0.001],
        [0.013, 0.008],
        [0.013, 0.08],
      ]);
      const powder = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 1 });
      const handleMat = new THREE.MeshStandardMaterial({ color: 0x3b4148, roughness: 0.6 });
      const samples = ['1', '2', '3'].map((n, i) => {
        const x = RACK.x - 0.09 + i * 0.09;
        const v = new THREE.Group();
        v.position.set(x, 0.01, RACK.z);
        const dust = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 16), powder);
        dust.position.y = 0.008;
        v.add(new THREE.Mesh(vial, glass), dust);
        top.add(v);
        const num = labelPlane(n, 0.035, 0.035, { color: '#1b1f24', background: '#f7f5ee' });
        num.position.set(x, 0.03, RACK.z + 0.041);
        top.add(num);
        // La muestra: el lazo queda en el origen del grupo
        const g = part(new THREE.Group(), `sample:${n}`);
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.11, 6), steel);
        wire.position.y = 0.062;
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 16), handleMat);
        handle.position.y = 0.16;
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0012, 6, 20), steel);
        loop.position.y = 0.006;
        const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 12, 8), powder);
        bead.position.y = 0.004;
        g.add(wire, handle, loop, bead, hitBox(0.05, 0.24, 0.05).translateY(0.1));
        const home = new THREE.Vector3(x, 0.02, RACK.z);
        g.position.copy(home);
        top.add(shadows(g, true, false));
        return { n, g, home };
      });
      const IN_FLAME = new THREE.Vector3(BURNER.x + 0.01, 0.26, BURNER.z);
      let inFlame: string | null = null;
      const place = () =>
        samples.forEach((s) => {
          const there = s.n === inFlame;
          gsap.killTweensOf([s.g.position, s.g.rotation]);
          const to = there ? IN_FLAME : s.home;
          gsap.to(s.g.position, { x: to.x, y: to.y, z: to.z, duration: motion(0.7), ease: 'power2.inOut' });
          gsap.to(s.g.rotation, { z: there ? 0.9 : 0, duration: motion(0.7), ease: 'power2.inOut' });
        });
      const setFlame = () => {
        flameTarget = inFlame ? COLORS[inFlame] : BASE_COLOR;
        strength = inFlame ? 1 : 0.45;
      };

      return {
        click(name) {
          const n = name.slice(7);
          inFlame = inFlame === n ? null : n;
          place();
          // El color cambia cuando el lazo llega a la llama
          gsap.delayedCall(motion(inFlame ? 0.6 : 0.1), setFlame);
        },
        reset() {
          inFlame = null;
          place();
          setFlame();
        },
        state: () => ({
          answer: inFlame,
          display: inFlame ? `Muestra ${inFlame} en la llama` : 'Ninguna muestra en la llama',
        }),
        update(dt, t) {
          const k = 1 - Math.exp(-dt * 5);
          flameColor.lerp(flameTarget, k);
          const flick = reduceMotion ? 1 : 1 + Math.sin(t * 13) * 0.06 + Math.sin(t * 23.7) * 0.04;
          const s = THREE.MathUtils.lerp(flame.scale.x, 0.6 + strength * 0.5, k);
          flame.scale.set(s, s * flick, s);
          if (!reduceMotion) flame.rotation.z = Math.sin(t * 7.3) * 0.03;
          outerMat.color.copy(flameColor).multiplyScalar(1.1 + strength * 1.2);
          midMat.color.copy(flameColor).multiplyScalar(0.8 + strength * 1.0);
          flameLight.color.copy(flameColor);
          flameLight.intensity = (0.35 + strength * 0.9) * flick;
        },
      };
    },
    new THREE.Vector3(-0.05, DESK_H + 0.16, 0),
    new THREE.Vector3(-0.05, DESK_H + 0.75, 1.2),
  );

  /* 4 · Densidad: probeta y tres frascos (miel, agua, aceite) */
  station(
    4,
    2.3,
    1.7,
    (top) => {
      const CYL = new THREE.Vector3(0.34, 0, 0);
      const R = 0.04;
      const foot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 0.014, 6),
        new THREE.MeshPhysicalMaterial({ color: 0x5aa0d8, roughness: 0.2, transmission: 0.6, thickness: 0.01 }),
      );
      foot.position.set(CYL.x, 0.007, CYL.z);
      const tube = new THREE.Mesh(
        lathe([
          [0, 0.014],
          [R + 0.002, 0.014],
          [R + 0.002, 0.42],
          [R + 0.008, 0.428],
        ]),
        glass,
      );
      tube.position.copy(CYL);
      const scaleTex = canvasTexture(128, 512, (ctx, _w, h) => {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = `600 22px ${FONT_LABEL}`;
        for (let k = 0; k <= 50; k++) {
          const y = h - 30 - k * 9;
          ctx.lineWidth = k % 10 === 0 ? 3 : 1.5;
          ctx.beginPath();
          ctx.moveTo(8, y);
          ctx.lineTo(k % 10 === 0 ? 56 : k % 5 === 0 ? 40 : 28, y);
          ctx.stroke();
          if (k % 10 === 0 && k) ctx.fillText(String(k * 2), 62, y + 8);
        }
      });
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(R + 0.0025, R + 0.0025, 0.38, 32, 1, true, -0.55, 1.1),
        new THREE.MeshBasicMaterial({ map: scaleTex, transparent: true, depthWrite: false }),
      );
      sleeve.position.set(CYL.x, 0.21, CYL.z);
      top.add(foot, tube, sleeve);

      const LIQ = {
        MIEL: { name: 'Miel', color: '#c27512', density: 3 },
        AGUA: { name: 'Agua', color: '#a9cfe8', density: 2 },
        ACEITE: { name: 'Aceite', color: '#e7b92c', density: 1 },
      } as const;
      type LiqId = keyof typeof LIQ;
      const LAYER = 0.075;
      const BOTTOM = 0.016;
      const layers = (Object.keys(LIQ) as LiqId[]).map(() => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.001, R - 0.001, 1, 40), liquidMaterial('#ffffff'));
        m.position.set(CYL.x, BOTTOM, CYL.z);
        m.scale.y = 0.0001;
        m.visible = false;
        top.add(m);
        return m;
      });
      const murkyMat = new THREE.MeshPhysicalMaterial({
        color: '#a88a55',
        roughness: 0.7,
      });
      const murky = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.001, R - 0.001, 1, 40), murkyMat);
      murky.position.set(CYL.x, BOTTOM, CYL.z);
      murky.visible = false;
      top.add(murky);
      const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 1, 12), liquidMaterial('#ffffff'));
      stream.visible = false;
      top.add(stream);

      // Frascos con su etiqueta
      const shapes: Record<LiqId, { glass: [number, number][]; fill: [number, number][]; cap: number; capY: number }> =
        {
          MIEL: {
            glass: [
              [0, 0],
              [0.046, 0],
              [0.048, 0.008],
              [0.048, 0.08],
              [0.04, 0.09],
            ],
            fill: [
              [0, 0.004],
              [0.044, 0.004],
              [0.044, 0.07],
              [0, 0.07],
            ],
            cap: 0.042,
            capY: 0.095,
          },
          AGUA: {
            glass: [
              [0, 0],
              [0.034, 0],
              [0.036, 0.008],
              [0.036, 0.12],
              [0.016, 0.15],
              [0.014, 0.17],
            ],
            fill: [
              [0, 0.004],
              [0.032, 0.004],
              [0.032, 0.11],
              [0, 0.11],
            ],
            cap: 0.016,
            capY: 0.178,
          },
          ACEITE: {
            glass: [
              [0, 0],
              [0.03, 0],
              [0.032, 0.008],
              [0.032, 0.15],
              [0.012, 0.19],
              [0.011, 0.21],
            ],
            fill: [
              [0, 0.004],
              [0.028, 0.004],
              [0.028, 0.14],
              [0, 0.14],
            ],
            cap: 0.013,
            capY: 0.218,
          },
        };
      const capColor: Record<LiqId, number> = { MIEL: 0xc9a227, AGUA: 0x2457a6, ACEITE: 0x2f7a3a };
      const order: LiqId[] = ['AGUA', 'ACEITE', 'MIEL'];
      const bottles = order.map((id, i) => {
        const L = LIQ[id];
        const S = shapes[id];
        const group = part(new THREE.Group(), `bottle:${id}`);
        const home = new THREE.Vector3(-0.6 + i * 0.22, 0, 0.02);
        group.position.copy(home);
        const fill = new THREE.Mesh(lathe(S.fill), liquidMaterial(L.color));
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(S.cap + 0.002, S.cap + 0.002, 0.02, 32),
          new THREE.MeshPhysicalMaterial({ color: capColor[id], roughness: 0.35, metalness: id === 'MIEL' ? 0.8 : 0 }),
        );
        cap.position.y = S.capY;
        const r = S.glass[2][0];
        const label = labelPlane(L.name.toUpperCase(), r * 1.7, 0.03, { color: '#1b1f24', background: '#f7f5ee' });
        label.position.set(0, 0.045, r + 0.002);
        group.add(
          new THREE.Mesh(lathe(S.glass), glass),
          fill,
          cap,
          label,
          hitBox(r * 2.4, S.capY + 0.03, r * 2.4).translateY(S.capY / 2),
        );
        top.add(shadows(group, true, false));
        fill.castShadow = false;
        return { id, group, home, fill };
      });

      let poured: LiqId[] = [];
      const shown = { n: 0 };
      const timers: gsap.core.Tween[] = [];
      const murkyNow = () => poured.some((id, i) => i > 0 && LIQ[id].density > LIQ[poured[i - 1]].density);
      const refresh = () => {
        const n = shown.n;
        const turbid = murkyNow() && n === poured.length;
        layers.forEach((m, i) => {
          const id = poured[i];
          m.visible = !turbid && i < n && !!id;
          if (!id) return;
          const mat = m.material as THREE.MeshPhysicalMaterial;
          mat.color.set(LIQ[id].color);
          m.scale.y = LAYER;
          m.position.y = BOTTOM + LAYER * (i + 0.5);
        });
        murky.visible = turbid;
        murky.scale.y = LAYER * n;
        murky.position.y = BOTTOM + (LAYER * n) / 2;
      };

      return {
        click(name) {
          const id = name.slice(7) as LiqId;
          if (poured.includes(id)) return;
          poured = [...poured, id];
          const b = bottles.find((x) => x.id === id)!;
          const n = poured.length;
          const surface = BOTTOM + LAYER * n;
          // El frasco va sobre la probeta, se inclina, cae el chorro y vuelve
          gsap.killTweensOf([b.group.position, b.group.rotation]);
          gsap
            .timeline()
            .to(b.group.position, { x: CYL.x - 0.12, y: 0.4, z: CYL.z, duration: motion(0.6), ease: 'power2.inOut' })
            .to(b.group.rotation, { z: -1.95, duration: motion(0.45), ease: 'power2.inOut' })
            .add(() => {
              const mat = stream.material as THREE.MeshPhysicalMaterial;
              mat.color.set(LIQ[id].color);
              stream.visible = true;
              stream.position.set(CYL.x, (surface + 0.44) / 2, CYL.z);
              stream.scale.y = 0.44 - surface;
              shown.n = n;
              refresh();
            })
            .to(b.fill.scale, { y: 0.25, duration: motion(0.6) })
            .add(() => {
              stream.visible = false;
            })
            .to(b.group.rotation, { z: 0, duration: motion(0.4), ease: 'power2.inOut' })
            .to(b.group.position, {
              x: b.home.x,
              y: b.home.y,
              z: b.home.z,
              duration: motion(0.6),
              ease: 'power2.inOut',
            });
        },
        reset() {
          poured = [];
          shown.n = 0;
          timers.forEach((tw) => tw.kill());
          stream.visible = false;
          bottles.forEach((b) => {
            gsap.killTweensOf([b.group.position, b.group.rotation, b.fill.scale]);
            gsap.to(b.group.position, { x: b.home.x, y: b.home.y, z: b.home.z, duration: motion(0.4) });
            gsap.to(b.group.rotation, { z: 0, duration: motion(0.4) });
            b.fill.scale.y = 1;
          });
          refresh();
        },
        state() {
          const names = poured.map((id) => LIQ[id].name);
          return {
            answer: poured.length === 3 ? poured.join(',') : null,
            display: poured.length
              ? `${murkyNow() ? 'Turbio' : 'Capas (de abajo arriba)'}: ${names.join(', ')}`
              : 'Probeta vacía',
          };
        },
      };
    },
    new THREE.Vector3(-0.05, DESK_H + 0.17, 0),
    new THREE.Vector3(-0.05, DESK_H + 0.8, 1.25),
  );

  /* ───────────── Puerta de salida con teclado ───────────── */

  let doorState: DoorState = 'locked';
  let doorWrong = 0;
  const DOOR_W = 1.3;
  const DOOR_H = 2.25;
  const door = new THREE.Group();
  door.position.set(0, 0, -ROOM.d / 2 + 0.03);
  door.userData.station = EXIT_INDEX;
  const frameOuter = new THREE.Mesh(new RoundedBoxGeometry(DOOR_W + 0.38, DOOR_H + 0.22, 0.16, 4, 0.05), steel);
  frameOuter.position.set(0, (DOOR_H + 0.22) / 2, 0.02);
  const frameInner = new THREE.Mesh(
    new RoundedBoxGeometry(DOOR_W + 0.04, DOOR_H + 0.02, 0.18, 4, 0.04),
    new THREE.MeshBasicMaterial({ color: glow(0xeaf6ff, 3) }),
  );
  frameInner.position.set(0, DOOR_H / 2 + 0.01, 0.025);
  const exitLight = new THREE.PointLight(0xeaf6ff, 0, 7, 1.5);
  exitLight.position.set(0, 1.4, 1);
  const slab = new THREE.Group();
  slab.position.set(0, DOOR_H / 2, 0.13);
  {
    const panel = new THREE.Mesh(new RoundedBoxGeometry(DOOR_W - 0.02, DOOR_H - 0.02, 0.08, 4, 0.03), casework);
    const windowPane = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), paneGlass);
    windowPane.position.set(0, 0.5, 0.042);
    const windowDark = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.36),
      new THREE.MeshPhysicalMaterial({ color: 0x0b1218, roughness: 0.05, clearcoat: 1 }),
    );
    windowDark.position.set(0, 0.5, 0.041);
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.4, 0.01), steel);
    winFrame.position.set(0, 0.5, 0.0405);
    const stripes = canvasTexture(512, 64, (ctx, w, h) => {
      ctx.fillStyle = '#1b1f24';
      ctx.fillRect(0, 0, w, h);
      for (let x = -64; x < w + 64; x += 48) {
        ctx.fillStyle = '#e9a400';
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + 24, h);
        ctx.lineTo(x + 64, 0);
        ctx.lineTo(x + 40, 0);
        ctx.fill();
      }
    });
    const hazard = new THREE.Mesh(
      new THREE.PlaneGeometry(DOOR_W - 0.14, 0.13),
      new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.5 }),
    );
    hazard.position.set(0, -DOOR_H / 2 + 0.2, 0.042);
    const sign = labelPlane('SALIDA · DESCONTAMINACIÓN', 0.9, 0.08, { color: '#1b1f24' });
    sign.position.set(0, 0.12, 0.042);
    const push = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.04), steel);
    push.position.set(0, -0.1, 0.06);
    slab.add(shadows(panel), winFrame, windowDark, windowPane, hazard, sign, shadows(push));
  }
  door.add(shadows(frameOuter), frameInner, exitLight, slab);

  // Balizas de aviso a los lados: rojas con el laboratorio sellado, ámbar listo, verdes abierto
  const beaconMat = new THREE.MeshBasicMaterial({ color: glow(0xff3b2f, 3) });
  const beaconLights: THREE.PointLight[] = [];
  for (const dx of [-1, 1]) {
    const bx = dx * (DOOR_W / 2 + 0.42);
    const baseB = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 24), darkSteel);
    baseB.rotation.x = Math.PI / 2;
    baseB.position.set(bx, DOOR_H + 0.05, 0.03);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), beaconMat);
    dome.rotation.x = Math.PI / 2;
    dome.position.set(bx, DOOR_H + 0.05, 0.045);
    const l = new THREE.PointLight(0xff3b2f, 0.8, 3.5, 2);
    l.position.set(bx, DOOR_H + 0.05, 0.25);
    beaconLights.push(l);
    door.add(baseB, dome, l);
  }

  const keypad = new THREE.Group();
  keypad.position.set(DOOR_W / 2 + 0.5, 1.25, 0.1);
  keypad.add(shadows(new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.58, 0.06, 4, 0.025), graphite)));
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 512;
  screenCanvas.height = 200;
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  const keypadScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.117),
    new THREE.MeshBasicMaterial({ map: screenTexture, color: glow(0xffffff, 1.7) }),
  );
  keypadScreen.position.set(0, 0.19, 0.032);
  keypad.add(keypadScreen);
  let code = '';
  const drawScreen = () => {
    const ctx = screenCanvas.getContext('2d')!;
    const wrong = doorWrong > 0;
    const color = wrong || doorState === 'locked' ? '#ff5a4f' : doorState === 'open' ? '#5cf09a' : '#ffc94a';
    ctx.fillStyle = '#04070a';
    ctx.fillRect(0, 0, 512, 200);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.font = `700 92px ${FONT_LABEL}`;
    ctx.fillText(doorState === 'open' ? 'OK' : code.padEnd(4, '_').split('').join(' '), 256, 110);
    ctx.font = `600 36px ${FONT_LABEL}`;
    ctx.fillText(
      wrong
        ? 'CÓDIGO INCORRECTO'
        : doorState === 'open'
          ? 'PUERTA ABIERTA'
          : doorState === 'ready'
            ? 'MARCA EL CÓDIGO Y PULSA OK'
            : 'LABORATORIO SELLADO',
      256,
      172,
    );
    screenTexture.needsUpdate = true;
  };
  const keyGeo = new RoundedBoxGeometry(0.085, 0.065, 0.025, 3, 0.01);
  const keyMat = new THREE.MeshPhysicalMaterial({ color: 0x323a44, roughness: 0.35, metalness: 0.5, clearcoat: 0.6 });
  const okMat = new THREE.MeshPhysicalMaterial({ color: 0x1f7a4d, roughness: 0.35, metalness: 0.3, clearcoat: 0.6 });
  const keys = new Map<string, THREE.Group>();
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].forEach((label, i) => {
    const key = part(new THREE.Group(), `key:${label}`);
    key.position.set(-0.1 + (i % 3) * 0.1, 0.07 - Math.floor(i / 3) * 0.08, 0.035);
    const text = labelPlane(label, 0.07, 0.04, { color: '#E8F4FF' });
    text.position.z = 0.0135;
    key.add(new THREE.Mesh(keyGeo, label === 'OK' ? okMat : keyMat), text);
    keypad.add(key);
    keys.set(label, key);
  });
  door.add(keypad);
  const exitTag = labelSprite('SALIDA', { height: 0.2, background: '#1B1F24', color: '#FBFBF9', border: accentHex });
  exitTag.position.set(0, DOOR_H + 0.48, 0.15);
  door.add(exitTag);
  const exitFloor = floorMarker(door, 1.0, new THREE.Vector3(0.3, 0, 1.25));
  scene.add(door);
  door.updateMatrixWorld();
  drawScreen();

  const exitStation: Station = {
    index: EXIT_INDEX,
    group: door,
    tag: exitTag,
    marker: exitFloor.marker,
    fill: exitFloor.fill,
    solved: false,
    wrong: 0,
    focus: new THREE.Vector3(0.75, 1.22, 0).applyMatrix4(door.matrixWorld),
    view: new THREE.Vector3(0.5, 1.4, 2.3).applyMatrix4(door.matrixWorld),
    mechanic: {
      click(name) {
        const label = name.slice(4);
        gsap.fromTo(keys.get(label)!.position, { z: 0.024 }, { z: 0.035, duration: motion(0.18), ease: 'power2.out' });
        if (label === 'OK') {
          if (code.length === 4) opts.onExit(code);
        } else if (label === '⌫') code = code.slice(0, -1);
        else if (code.length < 4) code += label;
        doorWrong = 0;
        drawScreen();
      },
      reset() {
        code = '';
        doorWrong = 0;
        drawScreen();
      },
      state: () => ({ answer: code.length === 4 ? code : null, display: code.padEnd(4, '_').split('').join(' ') }),
    },
  };
  stations.push(exitStation);
  const DOOR_FOCUS = new THREE.Vector3(0, 1.2, 0).applyMatrix4(door.matrixWorld);
  const DOOR_VIEW = new THREE.Vector3(0.3, 1.5, 3.8).applyMatrix4(door.matrixWorld);

  /* ───────────── Reflejos: el propio laboratorio ───────────── */

  // Se captura la sala una vez (sin entorno) y se usa como mapa de reflejos de todo
  const envMap = pmrem.fromScene(scene, 0.02, 0.05, 30, { position: new THREE.Vector3(0, 1.5, 0.5) }).texture;
  scene.environment = envMap;
  scene.environmentIntensity = 0.55;

  /* ───────────── Interacción (igual que las otras salas) ───────────── */

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let hovered: { station: number; part: string | null } | null = null;
  let selected: number | null = null;
  const byIndex = (index: number) => stations.find((s) => s.index === index);

  function pick(clientX: number, clientY: number): { station: number; part: string | null } | null {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(
      stations.map((s) => s.group),
      true,
    );
    let station: number | null = null;
    for (const hit of hits) {
      if (!hit.object.visible) continue;
      let partName: string | null = null;
      let obj: THREE.Object3D | null = hit.object;
      while (obj && obj.userData.station === undefined) {
        partName ??= (obj.userData.part as string | undefined) ?? null;
        obj = obj.parent;
      }
      if (!obj) continue;
      const index = obj.userData.station as number;
      station ??= index;
      if (index !== station) break;
      if (partName && index === selected) return { station: index, part: partName };
    }
    return station === null ? null : { station, part: null };
  }

  let down: { x: number; y: number; t: number } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!down || paused) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 500;
    down = null;
    if (moved > 6 || !quick || e.button !== 0) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    const s = byIndex(hit.station)!;
    if (hit.part) {
      if (s.solved) return;
      s.mechanic.click(hit.part);
      emit(s);
    } else if (hit.station !== selected) {
      opts.onSelect(hit.station);
    }
  };
  let moveQueued = false;
  const onPointerMove = (e: PointerEvent) => {
    if (moveQueued || e.pointerType !== 'mouse') return;
    moveQueued = true;
    requestAnimationFrame(() => {
      moveQueued = false;
      hovered = paused ? null : pick(e.clientX, e.clientY);
      const clickable =
        hovered !== null &&
        (hovered.station !== selected || (hovered.part !== null && !byIndex(hovered.station)!.solved));
      renderer.domElement.style.cursor = paused ? 'default' : clickable ? 'pointer' : 'grab';
    });
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.style.cursor = 'grab';

  // Con la ficha abierta la imagen se corre a la izquierda para que el objeto quede en el hueco libre
  const shift = { x: 0, y: 0 };
  const applyShift = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if ((shift.x > 0.5 || shift.y > 0.5) && w && h) camera.setViewOffset(w, h, shift.x, shift.y, w, h);
    else camera.clearViewOffset();
  };

  function focus(index: number | null) {
    selected = index;
    const s = index === null ? null : byIndex(index);
    const doorOpen = index === EXIT_INDEX && doorState === 'open';
    const target = (doorOpen ? DOOR_FOCUS : s ? s.focus : OVERVIEW.target).clone();
    const view = (doorOpen ? DOOR_VIEW : s ? s.view : OVERVIEW.camera).clone();
    if (s && camera.aspect < 0.9) {
      // En móvil el objeto queda entre la placa (arriba) y la ficha (abajo): solo se aleja
      view.add(view.clone().sub(s.focus).setY(0).normalize().multiplyScalar(0.9));
    }
    const duration = motion(1.2);
    gsap.killTweensOf([controls.target, camera.position, shift]);
    const wide = container.clientWidth >= 900 && camera.aspect >= 0.9;
    // En móvil la ficha ocupa la mitad de abajo: la imagen sube para que el objeto quede encima
    const tall = s && camera.aspect < 0.9 ? container.clientHeight * 0.12 : 0;
    gsap.to(shift, { x: s && wide ? 90 : 0, y: tall, duration, ease: 'power3.inOut', onUpdate: applyShift });
    gsap.to(controls.target, { x: target.x, y: target.y, z: target.z, duration, ease: 'power3.inOut' });
    gsap.to(camera.position, { x: view.x, y: view.y, z: view.z, duration, ease: 'power3.inOut' });
  }

  /* ───────────── Tamaño y bucle ───────────── */

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    camera.fov = w / h < 0.9 ? 66 : 48;
    bloom.strength = w / h < 0.9 ? 0.22 : 0.4;
    camera.updateProjectionMatrix();
    applyShift();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const timer = new THREE.Timer();
  const beaconColor = new THREE.Color();

  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.1);
    const t = timer.getElapsed();

    // Balizas: parpadean en rojo mientras el laboratorio está sellado
    const pulse = doorState === 'locked' && !reduceMotion ? 0.35 + 0.65 * Math.max(0, Math.sin(t * 4)) : 1;
    beaconColor.set(doorState === 'open' ? 0x34e07a : doorState === 'ready' ? 0xffb020 : 0xff3b2f);
    beaconMat.color.copy(beaconColor).multiplyScalar(0.6 + 2.6 * pulse);
    for (const l of beaconLights) {
      l.color.copy(beaconColor);
      l.intensity = 0.9 * pulse;
    }
    if (doorWrong > 0) {
      doorWrong = Math.max(0, doorWrong - dt);
      if (doorWrong === 0) drawScreen();
    }
    for (const s of stations) {
      s.mechanic.update?.(dt, t, s.index === selected);
      s.wrong = Math.max(0, s.wrong - dt);
      if (s.wrong > 0) {
        s.marker.material.color.copy(Math.sin(s.wrong * 22) > 0 ? markup : accent);
        s.marker.material.opacity = 1;
      } else {
        s.marker.material.color.copy(accent);
        const isSel = s.index === selected;
        const isHover = s.index === hovered?.station;
        s.marker.material.opacity = s.solved ? 0.9 : isSel ? 0.75 + 0.25 * Math.sin(t * 3) : isHover ? 0.85 : 0.3;
      }
    }

    controls.update();
    // Dentro de la sala: ni atraviesa paredes, ni el suelo, ni el techo
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -ROOM.w / 2 + 0.35, ROOM.w / 2 - 0.35);
    camera.position.y = THREE.MathUtils.clamp(camera.position.y, 0.35, ROOM.h - 0.2);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -ROOM.d / 2 + 0.4, ROOM.d / 2 - 0.3);
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -4.2, 4.2);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.2, 2.6);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -ROOM.d / 2 + 0.5, ROOM.d / 2 - 0.5);

    composer.render();
  });

  stations.forEach(emit);

  return {
    focus,
    setPaused(value) {
      paused = value;
      controls.enabled = !value;
      hovered = null;
      renderer.domElement.style.cursor = value ? 'default' : 'grab';
    },
    reset(index) {
      const s = byIndex(index);
      if (!s || s.solved) return;
      s.mechanic.reset();
      emit(s);
    },
    setSolved(index, digit) {
      const s = byIndex(index);
      if (!s || s.solved) return;
      s.solved = true;
      s.fill.visible = true;
      s.group.remove(s.tag);
      s.tag.material.map?.dispose();
      s.tag.material.dispose();
      s.tag = tagSprite(`${String(index).padStart(2, '0')} · ${digit ?? 'OK'}`, true);
      s.group.add(s.tag);
    },
    flashWrong(index) {
      const s = byIndex(index);
      if (s) s.wrong = 0.7;
      if (index === EXIT_INDEX) {
        code = '';
        doorWrong = 1.4;
        drawScreen();
        emit(exitStation);
      }
    },
    setDoor(state) {
      if (state === doorState) return;
      doorState = state;
      if (state === 'open') {
        exitStation.solved = true;
        exitStation.fill.visible = true;
        gsap.to(slab.position, { x: -DOOR_W - 0.05, duration: motion(1.8), ease: 'power2.inOut' });
        gsap.to(exitLight, { intensity: 14, duration: motion(1.8) });
        if (selected === EXIT_INDEX) focus(EXIT_INDEX);
      }
      drawScreen();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      gsap.killTweensOf([controls.target, camera.position, slab.position, exitLight, shift]);
      scene.traverse((obj) => {
        gsap.killTweensOf([obj.position, obj.rotation, obj.scale]);
        const mat = (obj as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
        if (mat?.color) gsap.killTweensOf([mat, mat.color, mat.attenuationColor]);
      });
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of materials) {
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          std.alphaMap?.dispose();
          m.dispose();
        }
      });
      composer.dispose();
      envMap.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
