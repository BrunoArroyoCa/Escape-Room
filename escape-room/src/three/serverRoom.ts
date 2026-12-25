/**
 * Sala 3D "El servidor caído": un centro de datos a oscuras con racks, cables,
 * suelo técnico y el servidor principal en alarma. Delante, 4 puestos con los
 * objetos de las 4 preguntas (en el orden de index1_4), y todos se manejan:
 *   1 Binario           8 palancas que suben y bajan; su LED se enciende arriba
 *   2 Puertas lógicas   coger un chip (AND, OR, XOR) y ponerlo en un hueco; A, B y C se encienden para probar la luz
 *   3 Camino más corto  tocar los nodos desde A para trazar el camino; al llegar a E el paquete lo recorre
 *   4 Pila (stack)      PUSH mete el siguiente disco, POP saca el de arriba, ↺ empieza de nuevo
 *
 * El objeto escogido se maneja con clics; el resto se escoge con un clic.
 * Cámara orbital: arrastrar para girar 360°, rueda o pellizco para acercar,
 * botón derecho para desplazarse.
 */
import gsap from 'gsap';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { canvasTexture, FONT_LABEL, FONT_UI, labelPlane, labelSprite } from './textures';

/** Lo que el objeto tiene puesto ahora mismo */
export interface PuzzleState {
  /** La respuesta lista para enviar al servidor, o null si aún no está completa */
  answer: string | null;
  /** Cómo se lee en la ficha ("00010110", "A → C → B · 3 ms"…) */
  display: string;
}

/** Cómo se maneja cada objeto (se enseña en la ficha de la pregunta) */
export const SERVER_ROOM_HOW_TO: Record<number, string> = {
  1: 'Toca cada palanca para subirla (1) o bajarla (0).',
  2: 'Toca un chip y después un hueco para colocarlo. Toca A, B y C para probar la luz.',
  3: 'Toca los nodos empezando por A. Toca el último otra vez para deshacer.',
  4: 'PUSH mete el siguiente disco en el tubo y POP saca el de arriba. ↺ empieza de nuevo.',
};

export interface RoomSceneOptions {
  /** Color de la sala (su zona en el panel): marcas del suelo y números de los puestos */
  accent: string;
  /** El jugador escogió el objeto de la pregunta `index` (1 – 4) */
  onSelect: (index: number) => void;
  /** El objeto `index` cambió (al manejarlo o al reiniciarlo) */
  onState: (index: number, state: PuzzleState) => void;
  /** Se pulsó OK en el teclado de la puerta de salida con el código marcado */
  onExit: (code: string) => void;
}

/** La puerta de salida se escoge como un objeto más, con este índice */
export const EXIT_INDEX = 5;

/** Bloqueada (faltan preguntas), lista para el código o abierta (partida terminada) */
export type DoorState = 'locked' | 'ready' | 'open';

export interface RoomSceneHandle {
  /** Llevar la cámara al objeto `index`, o a la vista general con null */
  focus: (index: number | null) => void;
  /** En pausa no se puede mover la cámara ni tocar objetos */
  setPaused: (paused: boolean) => void;
  /** Dejar el objeto como al principio */
  reset: (index: number) => void;
  /** Pregunta resuelta: el objeto queda bloqueado y su número enseña el dígito */
  setSolved: (index: number, digit: number | null) => void;
  /** Respuesta incorrecta: la marca del suelo parpadea en rojo (en la puerta, también su pantalla) */
  flashWrong: (index: number) => void;
  /** Estado de la puerta de salida: su luz, su pantalla y, al abrirse, la hoja se desliza */
  setDoor: (state: DoorState) => void;
  dispose: () => void;
}

/** Cada objeto: qué hace al tocar una de sus piezas y qué respuesta tiene puesta */
interface Mechanic {
  click: (part: string) => void;
  reset: () => void;
  state: () => PuzzleState;
  update?: (dt: number, t: number, active: boolean) => void;
}

const ROOM = { w: 16, d: 17, h: 4.2 };
const DESK_H = 0.92;
const OVERVIEW = { camera: new THREE.Vector3(0, 3.4, 7.9), target: new THREE.Vector3(0, 1.0, -0.4) };

/* Colores del mundo 3D (la interfaz de papel queda fuera, en el HUD) */
const C = {
  background: 0x05070a,
  wall: 0x0c1016,
  metal: 0x161a20,
  metalLight: 0x232933,
  cable: 0x0a0c10,
  holo: 0x39d0ff,
  path: 0xffc94a,
  ledGreen: 0x34e07a,
  ledAmber: 0xffb020,
  ledRed: 0xff3b2f,
  ledOff: 0x14181d,
  markup: 0xff3b2f,
};

/** Pieza tocable de un objeto (la busca el raycaster subiendo por los padres) */
function part<T extends THREE.Object3D>(obj: T, name: string): T {
  obj.userData.part = name;
  return obj;
}

/** Caja invisible que agranda la zona tocable de una pieza pequeña */
const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
function hitBox(w: number, h: number, d: number) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMaterial);
}

export function createServerRoom(container: HTMLElement, opts: RoomSceneOptions): RoomSceneHandle {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = (seconds: number) => (reduceMotion ? 0 : seconds);
  let paused = false;

  /* ───────────── Render, cámara y controles ───────────── */

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(C.background);
  scene.fog = new THREE.Fog(C.background, 11, 26);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
  camera.position.copy(OVERVIEW.camera);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(OVERVIEW.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.7;
  controls.maxDistance = 10;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.screenSpacePanning = true;
  controls.update();

  /* ───────────── Luz ───────────── */

  scene.add(new THREE.HemisphereLight(0x9cc8ff, 0x0b0d10, 0.9));
  scene.add(new THREE.AmbientLight(0x7a9cc4, 0.35));
  // Tiras de luz del techo
  for (const z of [-3.5, 0.5, 4.5]) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM.w * 0.7, 0.04, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xbfe3ff, toneMapped: false }),
    );
    strip.position.set(0, ROOM.h - 0.03, z);
    scene.add(strip);
    const light = new THREE.PointLight(0xa8d4ff, 14, 11, 1.6);
    light.position.set(0, ROOM.h - 0.4, z);
    scene.add(light);
  }

  /* ───────────── Sala: suelo técnico, paredes y techo ───────────── */

  const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#1a1f26';
    ctx.fillRect(0, 0, w, h);
    // Baldosa perforada (rejilla de ventilación) en una de cada cuatro
    ctx.fillStyle = '#12161b';
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) ctx.fillRect(w / 2 + 14 + x * 14, 14 + y * 14, 6, 6);
    ctx.strokeStyle = '#0a0c0f';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(ROOM.w / 1.2, ROOM.d / 1.2);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM.w, ROOM.d),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.35 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const wallTex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#10151c';
    ctx.fillRect(0, 0, w / 2 - 2, h);
    ctx.fillStyle = '#080a0e';
    ctx.fillRect(w / 2 - 2, 0, 4, h);
  });
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(10, 1);
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM.w, ROOM.h, ROOM.d),
    new THREE.MeshStandardMaterial({ map: wallTex, color: C.wall, side: THREE.BackSide, roughness: 0.9 }),
  );
  shell.position.y = ROOM.h / 2 + 0.001;
  scene.add(shell);

  // Bandejas de cables del techo, de lado a lado
  for (const x of [-4.5, 4.5]) {
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.08, ROOM.d - 1),
      new THREE.MeshStandardMaterial({ color: 0x2a303a, metalness: 0.7, roughness: 0.4 }),
    );
    tray.position.set(x, ROOM.h - 0.45, 0);
    scene.add(tray);
  }

  /* ───────────── Racks con LEDs que parpadean ───────────── */

  const rackFaceTex = canvasTexture(256, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#0e1115';
    ctx.fillRect(0, 0, w, h);
    const units = 24;
    const u = h / units;
    for (let i = 0; i < units; i++) {
      const y = i * u;
      ctx.fillStyle = i % 5 === 0 ? '#191e25' : '#14181e';
      ctx.fillRect(10, y + 3, w - 20, u - 6);
      // Rejilla de ventilación
      ctx.fillStyle = '#0a0c0f';
      for (let k = 0; k < 9; k++) ctx.fillRect(70 + k * 16, y + u * 0.3, 8, u * 0.4);
      // Tornillos
      ctx.fillStyle = '#2a313b';
      ctx.fillRect(16, y + u / 2 - 3, 6, 6);
      ctx.fillRect(w - 22, y + u / 2 - 3, 6, 6);
    }
  });

  const rackGeo = new THREE.BoxGeometry(0.62, 2.1, 1.05);
  const rackMat = new THREE.MeshStandardMaterial({ color: C.metal, metalness: 0.6, roughness: 0.5 });
  const rackFaceGeo = new THREE.PlaneGeometry(0.56, 2.0);
  const rackFaceMat = new THREE.MeshStandardMaterial({ map: rackFaceTex, metalness: 0.4, roughness: 0.6 });
  const ledSlots: { position: THREE.Vector3; rotY: number; color: THREE.Color; phase: number; rate: number }[] = [];
  const ledPalette = [C.ledGreen, C.ledGreen, C.ledGreen, C.ledGreen, C.ledGreen, C.ledAmber, C.ledRed];

  function rack(x: number, z: number, rotY: number) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(rackGeo, rackMat);
    body.position.y = 1.05;
    const face = new THREE.Mesh(rackFaceGeo, rackFaceMat);
    face.position.set(0, 1.05, 0.526);
    group.add(body, face);
    group.position.set(x, 0, z);
    group.rotation.y = rotY;
    scene.add(group);
    group.updateMatrixWorld();
    // Dos columnas de LEDs a la derecha de cada unidad
    for (let i = 0; i < 12; i++) {
      for (const col of [0, 1]) {
        const local = new THREE.Vector3(0.19 + col * 0.04, 0.12 + i * 0.165, 0.53);
        ledSlots.push({
          position: local.applyMatrix4(group.matrixWorld),
          rotY,
          color: new THREE.Color(ledPalette[Math.floor(Math.random() * ledPalette.length)]),
          phase: Math.random() * Math.PI * 2,
          rate: 1.5 + Math.random() * 7,
        });
      }
    }
  }

  // Fila del fondo (mirando a la sala) y filas laterales
  for (let i = 0; i < 11; i++) rack(-3.2 + i * 0.64, -5.6, 0);
  for (let i = 0; i < 9; i++) {
    rack(-7.3, -4.2 + i * 0.66, Math.PI / 2);
    rack(7.3, -4.2 + i * 0.66, -Math.PI / 2);
  }

  const ledMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.022, 0.012, 0.008),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    ledSlots.length,
  );
  const ledMatrix = new THREE.Matrix4();
  const ledQuat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  ledSlots.forEach((slot, i) => {
    ledQuat.setFromAxisAngle(up, slot.rotY);
    ledMatrix.compose(slot.position, ledQuat, one);
    ledMesh.setMatrixAt(i, ledMatrix);
    ledMesh.setColorAt(i, slot.color);
  });
  scene.add(ledMesh);
  const ledOff = new THREE.Color(0x101418);

  /* ───────────── Servidor principal en alarma ───────────── */

  const SRV = new THREE.Vector3(0, 0, -3.3);
  const server = new THREE.Group();
  server.position.copy(SRV);
  const serverBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 2.45, 1.1),
    new THREE.MeshStandardMaterial({ color: C.metalLight, metalness: 0.65, roughness: 0.4 }),
  );
  serverBody.position.y = 1.225;
  const screenTex = canvasTexture(512, 768, (ctx, w, h) => {
    ctx.fillStyle = '#120405';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ff4a3d';
    ctx.font = `700 96px ${FONT_LABEL}`;
    ctx.fillText('SRV-01', 36, 120);
    ctx.font = `700 60px ${FONT_LABEL}`;
    ctx.fillText('ERROR CRÍTICO', 36, 210);
    ctx.fillStyle = '#ff8a80';
    ctx.font = `500 34px ${FONT_UI}`;
    const lines = [
      'Puerta bloqueada.',
      'Componentes dañados: 4',
      '',
      '01  Puerto de acceso',
      '02  Circuito de energía',
      '03  Ruta de red',
      '04  Pila de discos',
    ];
    lines.forEach((line, i) => ctx.fillText(line, 36, 300 + i * 54));
    ctx.fillStyle = 'rgba(255, 74, 61, 0.12)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
  });
  const serverScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 1.23),
    new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }),
  );
  serverScreen.position.set(0, 1.45, 0.556);
  const beaconBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.14, 0.08, 24),
    new THREE.MeshStandardMaterial({ color: 0x20242b }),
  );
  beaconBase.position.y = 2.49;
  const beaconMat = new THREE.MeshBasicMaterial({ color: C.ledRed, toneMapped: false });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), beaconMat);
  beacon.position.y = 2.53;
  const alarm = new THREE.PointLight(C.ledRed, 8, 9, 1.4);
  alarm.position.set(0, 2.8, 0.2);
  server.add(serverBody, serverScreen, beaconBase, beacon, alarm);
  scene.add(server);

  /* ───────────── Puestos de las 4 preguntas ───────────── */

  const accentHex = `#${new THREE.Color(opts.accent).getHexString()}`;
  const accent = new THREE.Color(accentHex);
  const markup = new THREE.Color(C.markup);
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, metalness: 0.55, roughness: 0.45 });
  const stripMat = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });

  interface Station {
    index: number;
    group: THREE.Group;
    mechanic: Mechanic;
    tag: THREE.Sprite;
    marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    fill: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
    solved: boolean;
    /** Segundos que le quedan al parpadeo rojo de respuesta incorrecta */
    wrong: number;
    focus: THREE.Vector3;
    view: THREE.Vector3;
  }
  const stations: Station[] = [];
  const emit = (s: Station) => opts.onState(s.index, s.mechanic.state());

  function tagSprite(index: number, digit?: number | null) {
    const num = String(index).padStart(2, '0');
    const solved = digit !== undefined;
    const tag = labelSprite(solved ? `${num} · ${digit ?? 'OK'}` : num, {
      height: 0.2,
      background: solved ? '#1B1F24' : accentHex,
      color: '#FBFBF9',
      border: solved ? accentHex : '#1B1F24',
    });
    tag.position.set(0, 2.15, 0);
    return tag;
  }

  function station(index: number, x: number, z: number, build: (top: THREE.Group) => Mechanic) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    // Mira hacia la entrada de la sala (donde empieza la cámara)
    group.rotation.y = Math.atan2(0 - x, 9 - z);
    group.userData.station = index;

    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.5, DESK_H, 0.85), deskMat);
    desk.position.y = DESK_H / 2;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.025, 0.005), stripMat);
    strip.position.set(0, DESK_H - 0.06, 0.428);
    group.add(desk, strip);

    const top = new THREE.Group();
    top.position.y = DESK_H;
    const mechanic = build(top);
    group.add(top);

    // Número del puesto flotando encima, como el recuadro de sala del panel
    const tag = tagSprite(index);
    group.add(tag);

    // Marca en el suelo: se ilumina al pasar por encima y al escogerlo; se rellena al resolverlo
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.06, 64),
      new THREE.MeshBasicMaterial({ color: accent.clone(), transparent: true, opacity: 0.35, toneMapped: false }),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = 0.006;
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(1.0, 64),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.14, toneMapped: false, depthWrite: false }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.004;
    fill.visible = false;
    group.add(marker, fill);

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
      focus: new THREE.Vector3(0, DESK_H + 0.25, 0).applyMatrix4(group.matrixWorld),
      view: new THREE.Vector3(0, DESK_H + 1.0, 1.9).applyMatrix4(group.matrixWorld),
    });
  }

  /* 1 · Binario: 8 palancas con su valor debajo y un LED encima */
  station(1, -3.7, 1.3, (top) => {
    const values = [128, 64, 32, 16, 8, 4, 2, 1];
    const W = 1.3;
    const H = 0.51;
    const slotX = (i: number) => 96 + i * 119;
    const toX = (px: number) => -W / 2 + px * (W / 1024);
    const toY = (py: number) => H / 2 - py * (H / 400);

    const stand = new THREE.Group();
    stand.position.set(0, 0.24, -0.1);
    stand.rotation.x = -0.45;
    const panelTex = canvasTexture(1024, 400, (ctx, w, h) => {
      ctx.fillStyle = '#1a2029';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#39d0ff';
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = '#9fdcff';
      ctx.font = `700 40px ${FONT_LABEL}`;
      ctx.fillText('PUERTO DE ACCESO · BINARIO', 40, 62);
      ctx.textAlign = 'center';
      values.forEach((v, i) => {
        const cx = slotX(i);
        ctx.fillStyle = '#0b0e12';
        ctx.fillRect(cx - 34, 135, 68, 140);
        ctx.fillStyle = '#E8F4FF';
        ctx.font = `700 48px ${FONT_LABEL}`;
        ctx.fillText(String(v), cx, 335);
      });
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.05), [
      deskMat,
      deskMat,
      deskMat,
      deskMat,
      new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.6 }),
      deskMat,
    ]);
    stand.add(panel);

    const bits = values.map(() => 0);
    const leverGeo = new THREE.BoxGeometry(0.032, 0.032, 0.1);
    const leverMat = new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 0.8, roughness: 0.25 });
    const ledGeo = new THREE.BoxGeometry(0.05, 0.022, 0.012);
    const pivots: THREE.Group[] = [];
    const leds: THREE.MeshBasicMaterial[] = [];
    values.forEach((_, i) => {
      const x = toX(slotX(i));
      // La palanca gira sobre su base: arriba = 1, abajo = 0
      const pivot = new THREE.Group();
      pivot.position.set(x, toY(205), 0.025);
      const lever = new THREE.Mesh(leverGeo, leverMat);
      lever.position.z = 0.05;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 16, 12), leverMat);
      knob.position.z = 0.1;
      pivot.add(lever, knob);
      pivot.rotation.x = 0.7;
      pivots.push(pivot);
      const ledMat = new THREE.MeshBasicMaterial({ color: C.ledOff, toneMapped: false });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(x, toY(110), 0.03);
      leds.push(ledMat);
      const hit = part(hitBox(0.11, 0.24, 0.16), `bit${i}`);
      hit.position.set(x, toY(205), 0.07);
      stand.add(pivot, led, hit);
    });
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.12), deskMat);
    foot.position.set(0, 0.12, -0.16);
    top.add(stand, foot);

    const show = (i: number) => {
      gsap.to(pivots[i].rotation, { x: bits[i] ? -0.7 : 0.7, duration: motion(0.18), ease: 'power2.out' });
      leds[i].color.setHex(bits[i] ? C.ledGreen : C.ledOff);
    };
    return {
      click(name) {
        const i = Number(name.slice(3));
        bits[i] = bits[i] ? 0 : 1;
        show(i);
      },
      reset() {
        bits.fill(0);
        bits.forEach((_, i) => show(i));
      },
      state: () => ({ answer: bits.join(''), display: bits.join('') }),
    };
  });

  /* 2 · Puertas lógicas: placa (A ▢ B) ▢ C → luz; los chips se cogen y se ponen en los huecos */
  station(2, -1.3, 2.2, (top) => {
    const BOARD = { x: -0.1, z: -0.02, w: 1.05, d: 0.7, y: 0.0375 };
    const toLocal = (cx: number, cy: number) =>
      new THREE.Vector3(BOARD.x + (cx / 1024 - 0.5) * BOARD.w, BOARD.y, BOARD.z + (cy / 680 - 0.5) * BOARD.d);

    const boardTex = canvasTexture(1024, 680, (ctx, w, h) => {
      ctx.fillStyle = '#0d4a30';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#c9a54a';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      const line = (pts: number[][]) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        pts.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.stroke();
      };
      // Entradas A, B, C → hueco 1 (A, B) → hueco 2 (hueco 1, C) → luz
      line([[150, 140], [380, 140], [380, 230]]);
      line([[150, 330], [380, 330], [380, 290]]);
      line([[460, 260], [600, 260], [600, 330]]);
      line([[150, 520], [600, 520], [600, 410]]);
      line([[680, 370], [880, 370]]);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Huecos vacíos (con línea discontinua) donde van los chips
      ctx.setLineDash([14, 10]);
      ctx.strokeStyle = '#E8F4FF';
      ctx.lineWidth = 5;
      ctx.strokeRect(330, 200, 130, 120);
      ctx.strokeRect(550, 310, 130, 120);
      ctx.setLineDash([]);
      ctx.fillStyle = '#E8F4FF';
      ctx.font = `700 64px ${FONT_LABEL}`;
      ctx.fillText('?', 395, 262);
      ctx.fillText('?', 615, 372);
      ctx.font = `700 44px ${FONT_LABEL}`;
      ctx.fillText('LUZ', 930, 300);
      ctx.font = `600 34px ${FONT_LABEL}`;
      ctx.fillStyle = '#9fd7b8';
      ctx.fillText('CIRCUITO DE ENERGÍA', w / 2, 620);
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(BOARD.w, 0.035, BOARD.d), [
      deskMat,
      deskMat,
      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.5 }),
      deskMat,
      deskMat,
      deskMat,
    ]);
    board.position.set(BOARD.x, 0.02, BOARD.z);
    top.add(board);

    // Bombilla a la salida: se enciende si el circuito da 1
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xbfc6cf,
      emissive: 0xffd36b,
      emissiveIntensity: 0,
      roughness: 0.15,
      transparent: true,
      opacity: 0.75,
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), bulbMat);
    bulb.position.copy(toLocal(930, 230)).setY(0.12);
    const bulbLight = new THREE.PointLight(0xffd36b, 0, 1.4, 2);
    bulbLight.position.copy(bulb.position);
    top.add(bulb, bulbLight);

    // Entradas A, B y C: botones que se encienden
    const inputs = [false, false, false];
    const inputMats = ['A', 'B', 'C'].map((letter, i) => {
      const mat = new THREE.MeshStandardMaterial({ color: 0xc9a54a, emissive: C.ledGreen, emissiveIntensity: 0 });
      const button = part(new THREE.Group(), `in${i}`);
      button.position.copy(toLocal(110, [140, 330, 520][i]));
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.024, 28), mat);
      body.position.y = 0.012;
      const label = labelPlane(letter, 0.05, 0.05, { color: '#07140e' });
      label.rotation.x = -Math.PI / 2;
      label.position.y = 0.0245;
      button.add(body, label, hitBox(0.09, 0.05, 0.09));
      top.add(button);
      return mat;
    });

    // Chips: en la bandeja o en un hueco; el escogido se levanta
    const NAMES = ['AND', 'OR', 'XOR'] as const;
    type Chip = (typeof NAMES)[number];
    const slotPos = [toLocal(395, 260), toLocal(615, 370)];
    const slots: (Chip | null)[] = [null, null];
    let picked: Chip | null = null;
    slotPos.forEach((p, k) => {
      const hit = part(hitBox(0.15, 0.04, 0.14), `slot${k}`);
      hit.position.copy(p);
      top.add(hit);
    });
    const pinMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.3 });
    const tray = NAMES.map((_, i) => ({ pos: new THREE.Vector3(0.6, 0.03, -0.22 + i * 0.22), rotY: -0.15 + i * 0.12 }));
    const chips = new Map<Chip, { group: THREE.Group; mat: THREE.MeshStandardMaterial }>();
    NAMES.forEach((name, i) => {
      const group = part(new THREE.Group(), `chip:${name}`);
      group.position.copy(tray[i].pos);
      group.rotation.y = tray[i].rotY;
      const mat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.4, emissive: C.holo, emissiveIntensity: 0 });
      group.add(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, 0.11), mat));
      for (let k = 0; k < 4; k++) {
        for (const side of [-1, 1]) {
          const pin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.02, 0.02), pinMat);
          pin.position.set(-0.05 + k * 0.033, -0.01, side * 0.062);
          group.add(pin);
        }
      }
      const label = labelPlane(name, 0.12, 0.05, { color: '#E8F4FF' });
      label.rotation.x = -Math.PI / 2;
      label.position.y = 0.019;
      group.add(label, hitBox(0.17, 0.06, 0.14));
      top.add(group);
      chips.set(name, { group, mat });
    });

    const gate = (name: Chip, a: boolean, b: boolean) => (name === 'AND' ? a && b : name === 'OR' ? a || b : a !== b);
    const lit = () => {
      const [first, second] = slots;
      if (!first || !second) return false;
      return gate(second, gate(first, inputs[0], inputs[1]), inputs[2]);
    };

    const layout = () => {
      NAMES.forEach((name, i) => {
        const { group, mat } = chips.get(name)!;
        const k = slots.indexOf(name);
        const target = k >= 0 ? slotPos[k].clone().setY(0.055) : tray[i].pos.clone();
        if (picked === name) target.y += 0.07;
        gsap.to(group.position, { x: target.x, y: target.y, z: target.z, duration: motion(0.25), ease: 'power2.out' });
        gsap.to(group.rotation, { y: k >= 0 ? 0 : tray[i].rotY, duration: motion(0.25) });
        mat.emissiveIntensity = picked === name ? 0.6 : 0;
      });
      inputMats.forEach((m, i) => (m.emissiveIntensity = inputs[i] ? 1.2 : 0));
      const on = lit();
      bulbMat.emissiveIntensity = on ? 2.4 : 0;
      bulbLight.intensity = on ? 2.5 : 0;
    };

    return {
      click(name) {
        if (name.startsWith('chip:')) {
          const chip = name.slice(5) as Chip;
          picked = picked === chip ? null : chip;
        } else if (name.startsWith('slot')) {
          const k = Number(name.slice(4));
          if (picked) {
            const from = slots.indexOf(picked);
            if (from >= 0) slots[from] = null;
            slots[k] = picked; // si había otro chip, vuelve a la bandeja
            picked = null;
          } else if (slots[k]) {
            slots[k] = null;
          }
        } else if (name.startsWith('in')) {
          const i = Number(name.slice(2));
          inputs[i] = !inputs[i];
        }
        layout();
      },
      reset() {
        slots.fill(null);
        inputs.fill(false);
        picked = null;
        layout();
      },
      state() {
        const [first, second] = slots;
        const formula = `(A ${first ?? '?'} B) ${second ?? '?'} C`;
        return {
          answer: first && second ? `${first},${second}` : null,
          display: first && second ? `${formula} · luz ${lit() ? 'encendida' : 'apagada'}` : formula,
        };
      },
    };
  });

  /* 3 · Camino más corto: red holográfica; se trazan los saltos tocando los nodos desde A */
  station(3, 1.3, 2.2, (top) => {
    const projector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.46, 0.06, 48),
      new THREE.MeshStandardMaterial({ color: 0x1d232b, metalness: 0.7, roughness: 0.3 }),
    );
    projector.position.y = 0.03;
    const lens = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.36, 48),
      new THREE.MeshBasicMaterial({ color: C.holo, toneMapped: false, side: THREE.DoubleSide }),
    );
    lens.rotation.x = -Math.PI / 2;
    lens.position.y = 0.062;
    top.add(projector, lens);

    const net = new THREE.Group();
    net.position.y = 0.72;
    const nodes: Record<string, THREE.Vector3> = {
      A: new THREE.Vector3(-0.55, -0.05, 0.05),
      C: new THREE.Vector3(-0.12, -0.22, 0.3),
      B: new THREE.Vector3(-0.02, 0.24, -0.18),
      D: new THREE.Vector3(0.38, 0.02, 0.12),
      E: new THREE.Vector3(0.62, -0.12, -0.2),
    };
    interface Edge {
      a: string;
      b: string;
      ms: number;
      mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
    }
    const edgeGeo = new THREE.CylinderGeometry(0.008, 0.008, 1, 8);
    const edges: Edge[] = (
      [
        ['A', 'B', 4],
        ['A', 'C', 1],
        ['C', 'B', 2],
        ['B', 'D', 1],
        ['C', 'D', 5],
        ['D', 'E', 3],
        ['C', 'E', 8],
      ] as const
    ).map(([a, b, ms]) => {
      const start = nodes[a];
      const end = nodes[b];
      const mesh = new THREE.Mesh(
        edgeGeo,
        new THREE.MeshBasicMaterial({ color: C.holo, transparent: true, opacity: 0.75, toneMapped: false }),
      );
      mesh.scale.y = start.distanceTo(end);
      mesh.position.copy(start).add(end).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(up, end.clone().sub(start).normalize());
      const label = labelSprite(`${ms} ms`, { height: 0.06, color: '#BFEFFF', weight: 600 });
      label.position.copy(mesh.position).add(new THREE.Vector3(0, 0.04, 0));
      net.add(mesh, label);
      return { a, b, ms, mesh };
    });
    const nodeMats: Record<string, THREE.MeshBasicMaterial> = {};
    for (const [name, pos] of Object.entries(nodes)) {
      const node = part(new THREE.Group(), `node:${name}`);
      node.position.copy(pos);
      nodeMats[name] = new THREE.MeshBasicMaterial({ color: 0xdff7ff, toneMapped: false });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.045, 24, 16), nodeMats[name]);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), hitMaterial);
      const label = labelSprite(name, { height: 0.085, background: 'rgba(57, 208, 255, 0.92)', color: '#05070A' });
      label.position.y = 0.1;
      node.add(sphere, hit, label);
      net.add(node);
    }
    // El paquete: recorre el camino cuando llega a E
    const packet = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 16, 12),
      new THREE.MeshBasicMaterial({ color: C.path, toneMapped: false }),
    );
    packet.visible = false;
    net.add(packet);
    // Cono de luz del proyector
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.34, 0.6, 48, 1, true),
      new THREE.MeshBasicMaterial({
        color: C.holo,
        transparent: true,
        opacity: 0.05,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    beam.position.y = 0.36;
    top.add(beam, net);

    const path: string[] = [];
    const edgeOf = (a: string, b: string) => edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    const total = () => path.slice(1).reduce((sum, n, i) => sum + edgeOf(path[i], n)!.ms, 0);
    const reached = () => path[path.length - 1] === 'E';

    const paint = () => {
      const inPath = new Set(path.slice(1).map((n, i) => edgeOf(path[i], n)));
      for (const edge of edges) {
        const on = inPath.has(edge);
        edge.mesh.material.color.setHex(on ? C.path : C.holo);
        edge.mesh.material.opacity = on ? 1 : path.length ? 0.3 : 0.75;
        edge.mesh.scale.x = edge.mesh.scale.z = on ? 2.4 : 1;
      }
      for (const name of Object.keys(nodes)) nodeMats[name].color.setHex(path.includes(name) ? C.path : 0xdff7ff);
      packet.visible = reached();
    };

    return {
      click(name) {
        const node = name.slice(5);
        const last = path[path.length - 1];
        if (!path.length) {
          if (node === 'A') path.push(node);
        } else if (node === last) {
          path.pop();
        } else if (!reached() && !path.includes(node) && edgeOf(last, node)) {
          path.push(node);
        }
        paint();
      },
      reset() {
        path.length = 0;
        paint();
      },
      state: () => ({
        answer: reached() ? path.join('-') : null,
        display: path.length ? `${path.join(' → ')} · ${total()} ms` : 'Empieza en A',
      }),
      update(dt, t, active) {
        // Gira despacio en la vista general; al manejarla vuelve de frente, con todos los nodos a la vista
        if (!active) {
          if (!reduceMotion) net.rotation.y += dt * 0.25;
        } else {
          const front = Math.round(net.rotation.y / (Math.PI * 2)) * Math.PI * 2;
          net.rotation.y += (front - net.rotation.y) * Math.min(1, dt * 5);
        }
        if (packet.visible) {
          // Recorre los tramos a velocidad constante y vuelve a empezar
          const legs = path.length - 1;
          const k = (t * 0.9) % legs;
          const leg = Math.floor(k);
          packet.position.lerpVectors(nodes[path[leg]], nodes[path[leg + 1]], k - leg);
        }
      },
    };
  });

  /* 4 · Pila: tubo abierto por arriba; los discos entran en orden (1, 2, 3, 4) */
  station(4, 3.7, 1.3, (top) => {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.06, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x232a34, metalness: 0.6, roughness: 0.35 }),
    );
    base.position.y = 0.03;
    top.add(base);
    const TUBE = new THREE.Vector3(-0.3, 0, -0.05);
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.075, 0.5, 40, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: 0xbfe8ff,
        transparent: true,
        opacity: 0.22,
        roughness: 0.05,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    tube.position.set(TUBE.x, 0.31, TUBE.z);
    const tubeBottom = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.03, 40),
      new THREE.MeshStandardMaterial({ color: 0x39414c }),
    );
    tubeBottom.position.set(TUBE.x, 0.075, TUBE.z);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.007, 8, 40),
      new THREE.MeshBasicMaterial({ color: C.holo, toneMapped: false }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(TUBE.x, 0.56, TUBE.z);
    top.add(tube, tubeBottom, rim);

    // Rótulos de las dos filas: los que esperan y los que han salido
    for (const [text, z] of [
      ['ENTRAN', -0.17],
      ['SALEN', 0.0],
    ] as const) {
      const label = labelPlane(text, 0.11, 0.035, { color: '#9fdcff' });
      label.rotation.x = -Math.PI / 2;
      label.position.set(-0.08, 0.062, z);
      top.add(label);
    }

    const waitPos = (i: number) => new THREE.Vector3(0.06 + i * 0.12, 0.085, -0.17);
    const outPos = (k: number) => new THREE.Vector3(0.06 + k * 0.12, 0.085, 0.0);
    const tubePos = (k: number) => new THREE.Vector3(TUBE.x, 0.115 + k * 0.052, TUBE.z);
    const ABOVE = 0.68;

    const discColors = [0xd9dee5, 0xaab3bf, 0x7d8896, 0x56606d];
    const discs = discColors.map((color, i) => {
      const disc = new THREE.Group();
      disc.position.copy(waitPos(i));
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.048, 32),
        new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.35 }),
      );
      const number = labelPlane(String(i + 1), 0.07, 0.07, { color: '#05070A' });
      number.rotation.x = -Math.PI / 2;
      number.position.y = 0.025;
      disc.add(body, number);
      top.add(disc);
      return disc;
    });

    const buttons = new Map<string, THREE.Object3D>();
    (
      [
        ['push', 'PUSH', 0x34e07a],
        ['pop', 'POP', 0xffb020],
        ['reset', '↺', 0x9aa4b1],
      ] as const
    ).forEach(([name, text, color], i) => {
      const button = part(new THREE.Group(), name);
      button.position.set(0.06 + i * 0.16, 0.06, 0.17);
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.05, 0.03, 32),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 }),
      );
      body.position.y = 0.015;
      const label = labelPlane(text, 0.13, 0.045, { color: '#E8F4FF' });
      label.rotation.x = -Math.PI / 2;
      label.position.set(0, 0.002, 0.085);
      button.add(body, label, hitBox(0.13, 0.06, 0.2));
      top.add(button);
      buttons.set(name, body);
    });

    let next = 0;
    const inTube: number[] = [];
    const out: number[] = [];

    const press = (name: string) => {
      const body = buttons.get(name)!;
      gsap.fromTo(body.position, { y: 0.004 }, { y: 0.015, duration: motion(0.2), ease: 'power2.out' });
    };
    // Sube por encima del tubo, se desplaza y baja a su sitio. El estado cambia al momento:
    // si el disco aún se movía, la animación se reencamina desde donde esté
    const move = (disc: THREE.Group, to: THREE.Vector3) => {
      gsap.killTweensOf(disc.position);
      if (reduceMotion) {
        disc.position.copy(to);
        return;
      }
      gsap
        .timeline()
        .to(disc.position, { y: ABOVE, duration: 0.18, ease: 'power2.out' })
        .to(disc.position, { x: to.x, z: to.z, duration: 0.2, ease: 'power1.inOut' })
        .to(disc.position, { y: to.y, duration: 0.22, ease: 'power2.in' });
    };
    const restart = () => {
      next = 0;
      inTube.length = 0;
      out.length = 0;
      discs.forEach((d, i) => {
        gsap.killTweensOf(d.position);
        d.position.copy(waitPos(i));
      });
    };

    return {
      click(name) {
        press(name);
        if (name === 'reset') return restart();
        if (name === 'push' && next < discs.length) {
          inTube.push(next);
          move(discs[next], tubePos(inTube.length - 1));
          next++;
        } else if (name === 'pop' && inTube.length) {
          const d = inTube.pop()!;
          out.push(d);
          move(discs[d], outPos(out.length - 1));
        }
      },
      reset: restart,
      state: () => ({
        answer: out.length === discs.length ? out.map((d) => d + 1).join(',') : null,
        display: `Han salido: ${out.map((d) => d + 1).join(', ') || 'ninguno'} · en el tubo: ${inTube.map((d) => d + 1).join(', ') || 'vacío'}`,
      }),
    };
  });

  /* Cables del servidor principal a cada puesto, por el suelo */
  const cableMat = new THREE.MeshStandardMaterial({ color: C.cable, roughness: 0.7 });
  for (const s of stations) {
    const end = s.group.position.clone();
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(SRV.x, 0.04, SRV.z + 0.5),
      new THREE.Vector3((SRV.x + end.x) * 0.5, 0.025, (SRV.z + end.z) * 0.5 + 0.3),
      new THREE.Vector3(end.x, 0.03, end.z - 0.45),
    ]);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.022, 8, false), cableMat));
  }

  /* ───────────── Puerta de salida con teclado ───────────── */

  // En la pared del fondo, a la izquierda de la fila de racks; se ve desde la vista general
  let doorState: DoorState = 'locked';
  let doorWrong = 0;
  const DOOR_W = 1.1;
  const DOOR_H = 2.2;
  const door = new THREE.Group();
  door.position.set(-5.5, 0, -ROOM.d / 2 + 0.02);
  door.userData.station = EXIT_INDEX;

  const frameMat = new THREE.MeshStandardMaterial({ color: C.metalLight, metalness: 0.7, roughness: 0.35 });
  for (const [w, h, x, y] of [
    [0.12, DOOR_H + 0.12, -DOOR_W / 2 - 0.06, (DOOR_H + 0.12) / 2],
    [0.12, DOOR_H + 0.12, DOOR_W / 2 + 0.06, (DOOR_H + 0.12) / 2],
    [DOOR_W + 0.24, 0.12, 0, DOOR_H + 0.06],
  ]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), frameMat);
    bar.position.set(x, y, 0.07);
    door.add(bar);
  }
  // Lo que hay al otro lado: luz blanca, solo se ve con la puerta abierta
  const outside = new THREE.Mesh(
    new THREE.PlaneGeometry(DOOR_W, DOOR_H),
    new THREE.MeshBasicMaterial({ color: 0xeaf6ff, toneMapped: false }),
  );
  outside.position.set(0, DOOR_H / 2, 0.005);
  const exitLight = new THREE.PointLight(0xeaf6ff, 0, 7, 1.5);
  exitLight.position.set(0, 1.4, 0.8);
  // Hoja de la puerta: se desliza hacia la izquierda al abrirse
  const slabTex = canvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#262c35';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1d222a';
    for (let y = 40; y < h; y += 56) ctx.fillRect(18, y, w - 36, 6);
    // Franjas de peligro abajo, en el color de la sala
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, h - 46, w, 30);
    ctx.clip();
    for (let x = -40; x < w + 40; x += 28) {
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(x, h - 16);
      ctx.lineTo(x + 14, h - 16);
      ctx.lineTo(x + 44, h - 46);
      ctx.lineTo(x + 30, h - 46);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#E8F4FF';
    ctx.font = `700 46px ${FONT_LABEL}`;
    ctx.textAlign = 'center';
    ctx.fillText('SALIDA', w / 2, 150);
  });
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(DOOR_W - 0.02, DOOR_H - 0.02, 0.06),
    new THREE.MeshStandardMaterial({ map: slabTex, metalness: 0.55, roughness: 0.45 }),
  );
  slab.position.set(0, DOOR_H / 2, 0.04);
  // Luz de estado encima de la puerta
  const doorLightMat = new THREE.MeshBasicMaterial({ color: C.ledRed, toneMapped: false });
  const doorLight = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.03), doorLightMat);
  doorLight.position.set(0, DOOR_H + 0.2, 0.06);
  door.add(outside, exitLight, slab, doorLight);

  // Teclado, a la derecha de la puerta
  const keypad = new THREE.Group();
  keypad.position.set(DOOR_W / 2 + 0.42, 1.25, 0.04);
  const keypadBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.56, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x1a1f26, metalness: 0.6, roughness: 0.4 }),
  );
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 512;
  screenCanvas.height = 200;
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  const keypadScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.117),
    new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }),
  );
  keypadScreen.position.set(0, 0.19, 0.026);
  keypad.add(keypadBody, keypadScreen);

  let code = '';
  const drawScreen = () => {
    const ctx = screenCanvas.getContext('2d')!;
    const wrong = doorWrong > 0;
    const color = wrong || doorState === 'locked' ? '#ff5a4f' : doorState === 'open' ? '#5cf09a' : '#ffc94a';
    ctx.fillStyle = '#06090c';
    ctx.fillRect(0, 0, 512, 200);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.font = `700 92px ${FONT_LABEL}`;
    const digits = doorState === 'open' ? 'OK' : code.padEnd(4, '_').split('').join(' ');
    ctx.fillText(digits, 256, 110);
    ctx.font = `600 36px ${FONT_LABEL}`;
    const status = wrong
      ? 'CÓDIGO INCORRECTO'
      : doorState === 'open'
        ? 'PUERTA ABIERTA'
        : doorState === 'ready'
          ? 'MARCA EL CÓDIGO Y PULSA OK'
          : 'FALTAN COMPONENTES';
    ctx.fillText(status, 256, 172);
    screenTexture.needsUpdate = true;
  };

  const keyGeo = new THREE.BoxGeometry(0.085, 0.065, 0.022);
  const keyMat = new THREE.MeshStandardMaterial({ color: 0x2c333d, metalness: 0.5, roughness: 0.4 });
  const okMat = new THREE.MeshStandardMaterial({ color: 0x1f6b45, metalness: 0.4, roughness: 0.4 });
  const keys = new Map<string, THREE.Group>();
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].forEach((label, i) => {
    const key = part(new THREE.Group(), `key:${label}`);
    key.position.set(-0.1 + (i % 3) * 0.1, 0.07 - Math.floor(i / 3) * 0.08, 0.03);
    const body = new THREE.Mesh(keyGeo, label === 'OK' ? okMat : keyMat);
    const text = labelPlane(label, 0.07, 0.04, { color: '#E8F4FF' });
    text.position.z = 0.0115;
    key.add(body, text);
    keypad.add(key);
    keys.set(label, key);
  });
  door.add(keypad);

  const exitTag = labelSprite('SALIDA', { height: 0.22, background: '#1B1F24', color: '#FBFBF9', border: accentHex });
  exitTag.position.set(0, DOOR_H + 0.55, 0.1);
  door.add(exitTag);
  const exitMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 0.96, 64),
    new THREE.MeshBasicMaterial({ color: accent.clone(), transparent: true, opacity: 0.35, toneMapped: false }),
  );
  exitMarker.rotation.x = -Math.PI / 2;
  exitMarker.position.set(0.3, 0.006, 1.1);
  const exitFill = new THREE.Mesh(
    new THREE.CircleGeometry(0.9, 64),
    new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.14, toneMapped: false, depthWrite: false }),
  );
  exitFill.rotation.x = -Math.PI / 2;
  exitFill.position.set(0.3, 0.004, 1.1);
  exitFill.visible = false;
  door.add(exitMarker, exitFill);
  scene.add(door);
  door.updateMatrixWorld();
  drawScreen();

  const exitStation: Station = {
    index: EXIT_INDEX,
    group: door,
    tag: exitTag,
    marker: exitMarker,
    fill: exitFill,
    solved: false,
    wrong: 0,
    focus: new THREE.Vector3(0.75, 1.25, 0).applyMatrix4(door.matrixWorld),
    view: new THREE.Vector3(0.35, 1.45, 1.9).applyMatrix4(door.matrixWorld),
    mechanic: {
      click(name) {
        const label = name.slice(4);
        const key = keys.get(label)!;
        gsap.fromTo(key.position, { z: 0.018 }, { z: 0.03, duration: motion(0.18), ease: 'power2.out' });
        if (label === 'OK') {
          if (code.length === 4) opts.onExit(code);
        } else if (label === '⌫') {
          code = code.slice(0, -1);
        } else if (code.length < 4) {
          code += label;
        }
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

  /* ───────────── Interacción ───────────── */

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let hovered: { station: number; part: string | null } | null = null;
  let selected: number | null = null;
  const byIndex = (index: number) => stations.find((s) => s.index === index);

  /** El puesto bajo el puntero y, si es el escogido, la pieza tocable más cercana */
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
      // Las piezas solo se tocan en el objeto escogido; si no, el clic lo escoge
      if (partName && index === selected) return { station: index, part: partName };
    }
    return station === null ? null : { station, part: null };
  }

  let down: { x: number; y: number; t: number } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  const onPointerUp = (e: PointerEvent) => {
    // Un clic (no un arrastre para girar la cámara) escoge el objeto o toca una pieza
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
        hovered !== null && (hovered.station !== selected || (hovered.part !== null && !byIndex(hovered.station)!.solved));
      renderer.domElement.style.cursor = paused ? 'default' : clickable ? 'pointer' : 'grab';
    });
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.style.cursor = 'grab';

  function focus(index: number | null) {
    selected = index;
    const s = index === null ? null : byIndex(index);
    const target = (s ? s.focus : OVERVIEW.target).clone();
    const view = (s ? s.view : OVERVIEW.camera).clone();
    // En vertical la ficha de la pregunta tapa la mitad de abajo: el objeto sube a la de arriba
    if (s && camera.aspect < 0.9) {
      target.y -= 0.55;
      view.add(view.clone().sub(s.focus).setY(0).normalize().multiplyScalar(0.5));
    }
    const duration = motion(1.1);
    gsap.killTweensOf([controls.target, camera.position]);
    gsap.to(controls.target, { x: target.x, y: target.y, z: target.z, duration, ease: 'power3.inOut' });
    gsap.to(camera.position, { x: view.x, y: view.y, z: view.z, duration, ease: 'power3.inOut' });
  }

  /* ───────────── Tamaño y bucle ───────────── */

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    // En pantallas estrechas se abre el ángulo para que quepan los 4 puestos
    camera.fov = w / h < 0.9 ? 68 : 50;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const timer = new THREE.Timer();
  let ledTimer = 0;
  const half = { x: ROOM.w / 2 - 0.35, z: ROOM.d / 2 - 0.35 };

  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.1);
    const t = timer.getElapsed();

    // LEDs: se recalculan 10 veces por segundo
    ledTimer += dt;
    if (ledTimer > 0.1) {
      ledTimer = 0;
      ledSlots.forEach((slot, i) => {
        const on = reduceMotion || Math.sin(t * slot.rate + slot.phase) > -0.35;
        ledMesh.setColorAt(i, on ? slot.color : ledOff);
      });
      if (ledMesh.instanceColor) ledMesh.instanceColor.needsUpdate = true;
    }

    // Alarma del servidor principal: se calma con cada componente reparado
    const repaired = stations.filter((s) => s.solved && s.index !== EXIT_INDEX).length;
    const pulse = reduceMotion ? 0.6 : 0.5 + 0.5 * Math.sin(t * 4.2);
    alarm.intensity = (3 + pulse * 14) * (1 - repaired * 0.2);
    beaconMat.color.setRGB(0.55 + pulse * 0.45, 0.08, 0.05);

    if (doorWrong > 0) {
      doorWrong = Math.max(0, doorWrong - dt);
      if (doorWrong === 0) drawScreen();
    }
    for (const s of stations) {
      s.mechanic.update?.(dt, t, s.index === selected || paused);
      // Marca del suelo: en reposo, al pasar, escogido, resuelto y respuesta incorrecta
      s.wrong = Math.max(0, s.wrong - dt);
      if (s.wrong > 0) {
        s.marker.material.color.copy(Math.sin(s.wrong * 22) > 0 ? markup : accent);
        s.marker.material.opacity = 1;
      } else {
        const isSel = s.index === selected;
        const isHover = s.index === hovered?.station;
        s.marker.material.color.copy(accent);
        s.marker.material.opacity = s.solved ? 0.9 : isSel ? 0.75 + 0.25 * Math.sin(t * 3) : isHover ? 0.85 : 0.3;
      }
    }

    controls.update();
    // La cámara no atraviesa las paredes, el suelo ni el techo
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -half.x, half.x);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -half.z, half.z);
    camera.position.y = THREE.MathUtils.clamp(camera.position.y, 0.35, ROOM.h - 0.25);
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -half.x + 0.5, half.x - 0.5);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -half.z + 0.5, half.z - 0.5);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.2, 2.6);

    renderer.render(scene, camera);
  });

  // Estado inicial de cada objeto para la ficha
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
      // El número del puesto pasa a enseñar el dígito conseguido
      s.group.remove(s.tag);
      s.tag.material.map?.dispose();
      s.tag.material.dispose();
      s.tag = tagSprite(index, digit);
      s.group.add(s.tag);
    },
    flashWrong(index) {
      const s = byIndex(index);
      if (s) s.wrong = 0.7;
      if (index === EXIT_INDEX) {
        // Código incorrecto: la pantalla lo dice en rojo y se borra
        code = '';
        doorWrong = 1.4;
        drawScreen();
        emit(exitStation);
      }
    },
    setDoor(state) {
      if (state === doorState) return;
      doorState = state;
      doorLightMat.color.setHex(state === 'open' ? C.ledGreen : state === 'ready' ? C.ledAmber : C.ledRed);
      if (state === 'open') {
        exitStation.solved = true;
        exitFill.visible = true;
        gsap.to(slab.position, { x: -DOOR_W - 0.02, duration: motion(1.6), ease: 'power2.inOut' });
        gsap.to(exitLight, { intensity: 10, duration: motion(1.6) });
      }
      drawScreen();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      gsap.killTweensOf([controls.target, camera.position]);
      scene.traverse((obj) => gsap.killTweensOf([obj.position, obj.rotation]));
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
          (m as THREE.MeshBasicMaterial).map?.dispose();
          m.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
