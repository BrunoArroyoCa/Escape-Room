/**
 * Sala 3D "La estación perdida": un módulo de estación orbital con el casco de
 * paneles, costillas, pasamanos y un ventanal por el que se ve la Tierra y entra
 * el sol (con sombras). Acabado realista: reflejos de entorno (PMREM), materiales
 * físicos con mapas de normales, sombras y resplandor (bloom) en luces y pantallas.
 *
 * 4 consolas con los objetos de las 4 preguntas (index1_4), y la esclusa de salida:
 *   1 Sistema solar   tocar un planeta y después su órbita; los colocados giran
 *   2 Eclipse solar   tocar una de las 8 posiciones para mover la Luna; su sombra cae de verdad
 *   3 Constelación    girar la cámara alrededor de las estrellas hasta el ángulo en que forman el Carro
 *   4 Gravedad lunar  báscula sobre suelo lunar con una caja de 54 N; − y + marcan el peso
 *   5 Esclusa         teclado del código de salida
 *
 * Misma interfaz que la sala 1 (RoomSceneOptions / RoomSceneHandle).
 */
import gsap from 'gsap';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  cargoCrate,
  deckPlate,
  earthMaps,
  glowTexture,
  hullPanels,
  planetTexture,
  regolith,
  seeded,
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
export const SPACE_STATION_HOW_TO: Record<number, string> = {
  1: 'Toca un planeta y después la órbita donde va. Toca un planeta colocado para escogerlo otra vez.',
  2: 'Toca uno de los números de la órbita para llevar allí la Luna.',
  3: 'Arrastra para girar la cámara alrededor de las estrellas hasta encontrar el ángulo en que forman una figura.',
  4: 'Usa − y + para marcar en la báscula cuánto pesa la caja.',
};

interface Mechanic {
  click: (part: string) => void;
  reset: () => void;
  state: () => PuzzleState;
  update?: (dt: number, t: number, active: boolean) => void;
}

/* Módulo: cilindro a lo largo de z, con el suelo plano en y = 0 */
const HULL_R = 4.6;
const AXIS_Y = 1.2;
const HALF_LEN = 9;
const DESK_H = 0.95;
/** Ventanal en el lado izquierdo, en la parte alta del casco (ángulos sobre el eje) */
const WINDOW = { from: -0.6, to: -0.08, z0: -6.5, z1: 1 };
const OVERVIEW = {
  camera: new THREE.Vector3(0, 2.75, 7.9),
  target: new THREE.Vector3(0, 1.15, -1.5),
};
/** Sol bajo, por detrás a la izquierda: entra rasante por el ventanal y cruza el módulo */
const SUN_DIR = new THREE.Vector3(-0.9, 0.25, -0.36).normalize();

/** Color HDR para lo que brilla (pasa del umbral del bloom) */
const glow = (hex: number | string, k: number) => new THREE.Color(hex).multiplyScalar(k);

function part<T extends THREE.Object3D>(obj: T, name: string): T {
  obj.userData.part = name;
  return obj;
}
const hitMaterial = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0,
  depthWrite: false,
});
const hitBox = (w: number, h: number, d: number) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMaterial);
const hitSphere = (r: number) => new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), hitMaterial);

/** Proyecta y en una sombra: todo lo que se ve recibe y da sombra */
function shadows<T extends THREE.Object3D>(obj: T, cast = true, receive = true): T {
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

export function createSpaceStation(container: HTMLElement, opts: RoomSceneOptions): RoomSceneHandle {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motion = (s: number) => (reduceMotion ? 0 : s);
  let paused = false;

  /* ───────────── Render, entorno y postproceso ───────────── */

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x010204);
  // Reflejos de un estudio neutro: dan vida al metal, al barniz y al cristal
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envMap;
  scene.environmentIntensity = 0.12;

  const camera = new THREE.PerspectiveCamera(48, 1, 0.03, 400);
  camera.position.copy(OVERVIEW.camera);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(OVERVIEW.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.6;
  controls.maxDistance = 11;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.screenSpacePanning = true;
  controls.update();

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
    }),
  );
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.5, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const accentHex = `#${new THREE.Color(opts.accent).getHexString()}`;
  const accent = new THREE.Color(accentHex);
  const markup = new THREE.Color(0xff3b2f);

  /* ───────────── Materiales ───────────── */

  const hullMaps = hullPanels([1, 1]);
  const hullMat = new THREE.MeshStandardMaterial({
    ...hullMaps,
    color: 0xf2f4f7,
    roughness: 0.62,
    metalness: 0.05,
    side: THREE.BackSide,
    shadowSide: THREE.DoubleSide,
  });
  const deckMaps = deckPlate([6, 12]);
  const deckMat = new THREE.MeshStandardMaterial({
    ...deckMaps,
    roughness: 0.55,
    metalness: 0.65,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: 0x9aa3ad,
    roughness: 0.32,
    metalness: 0.9,
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x2a3038,
    roughness: 0.45,
    metalness: 0.8,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xd4a017,
    roughness: 0.3,
    metalness: 1,
  });
  const whitePanel = new THREE.MeshPhysicalMaterial({
    color: 0xe7eaee,
    roughness: 0.38,
    metalness: 0.05,
    clearcoat: 0.5,
    clearcoatRoughness: 0.25,
  });
  const graphite = new THREE.MeshPhysicalMaterial({
    color: 0x1d2229,
    roughness: 0.42,
    metalness: 0.35,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  });
  const ventMat = new THREE.MeshStandardMaterial({
    map: canvasTexture(512, 104, (ctx, w, h) => {
      ctx.fillStyle = '#20252c';
      ctx.fillRect(0, 0, w, h);
      for (let y = 10; y < h - 8; y += 12) {
        const g = ctx.createLinearGradient(0, y, 0, y + 9);
        g.addColorStop(0, '#5b6570');
        g.addColorStop(1, '#14181d');
        ctx.fillStyle = g;
        ctx.fillRect(12, y, w - 24, 8);
      }
    }),
    roughness: 0.5,
    metalness: 0.6,
  });
  const accentGlow = new THREE.MeshBasicMaterial({
    color: glow(accentHex, 3.2),
  });

  /* ───────────── Casco con ventanal ───────────── */

  const LEFT = (Math.PI * 3) / 2;
  function hullSegment(z0: number, z1: number, thetaStart = 0, thetaLength = Math.PI * 2) {
    const len = z1 - z0;
    const geo = new THREE.CylinderGeometry(HULL_R, HULL_R, len, 96, 1, true, thetaStart, thetaLength);
    geo.rotateX(Math.PI / 2);
    // UV en baldosas (3 m a lo largo, 4,2 m alrededor) para que los tramos encajen y
    // los rótulos queden horizontales en las paredes
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, (z0 + v * len) / 3, ((thetaStart + u * thetaLength) * HULL_R) / 4.2);
    }
    const mesh = new THREE.Mesh(geo, hullMat);
    mesh.position.set(0, AXIS_Y, (z0 + z1) / 2);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
  }
  hullSegment(-HALF_LEN, WINDOW.z0);
  hullSegment(WINDOW.z0, WINDOW.z1, LEFT + WINDOW.to, Math.PI * 2 - (WINDOW.to - WINDOW.from));
  hullSegment(WINDOW.z1, HALF_LEN);

  // Punto del casco a un ángulo `a` del lado izquierdo (a < 0 sube)
  const hullPoint = (a: number, r = HULL_R) => new THREE.Vector3(-r * Math.cos(a), AXIS_Y - r * Math.sin(a), 0);

  // Marco y cristal del ventanal
  {
    const winLen = WINDOW.z1 - WINDOW.z0;
    const zMid = (WINDOW.z0 + WINDOW.z1) / 2;
    for (const a of [WINDOW.from, WINDOW.to]) {
      const p = hullPoint(a, HULL_R - 0.06);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, winLen + 0.16), darkSteel);
      bar.position.set(p.x, p.y, zMid);
      bar.rotation.z = -a;
      scene.add(shadows(bar));
    }
    for (let z = WINDOW.z0; z <= WINDOW.z1 + 0.01; z += winLen / 4) {
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(HULL_R - 0.06, 0.07, 10, 24, WINDOW.to - WINDOW.from),
        darkSteel,
      );
      arc.position.set(0, AXIS_Y, z);
      arc.rotation.z = Math.PI + WINDOW.from;
      scene.add(shadows(arc));
    }
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(
        HULL_R - 0.03,
        HULL_R - 0.03,
        winLen,
        32,
        1,
        true,
        LEFT + WINDOW.from,
        WINDOW.to - WINDOW.from,
      ),
      new THREE.MeshPhysicalMaterial({
        color: 0x9fc4ff,
        roughness: 0.04,
        metalness: 0,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    glass.geometry.rotateX(Math.PI / 2);
    glass.position.set(0, AXIS_Y, zMid);
    scene.add(glass);
  }

  // Tapas de los extremos (mamparos)
  const capMat = new THREE.MeshStandardMaterial({
    ...hullPanels([3, 2.2]),
    color: 0xe9ecf0,
    roughness: 0.6,
    metalness: 0.05,
    shadowSide: THREE.DoubleSide,
  });
  for (const z of [-HALF_LEN, HALF_LEN]) {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(HULL_R, 96), capMat);
    cap.castShadow = true;
    cap.position.set(0, AXIS_Y, z);
    cap.rotation.y = z < 0 ? 0 : Math.PI;
    cap.receiveShadow = true;
    scene.add(cap);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(HULL_R - 0.05, 0.12, 12, 96), steel);
    trim.position.set(0, AXIS_Y, z + (z < 0 ? 0.08 : -0.08));
    scene.add(trim);
  }

  // Costillas del casco cada 3 m (salvo sobre el ventanal, donde ya está el marco)
  for (let z = -7.5; z <= 7.5; z += 3) {
    const insideWindow = z > WINDOW.z0 && z < WINDOW.z1;
    const rib = new THREE.Mesh(
      insideWindow
        ? new THREE.TorusGeometry(HULL_R - 0.07, 0.09, 12, 96, Math.PI * 2 - (WINDOW.to - WINDOW.from))
        : new THREE.TorusGeometry(HULL_R - 0.07, 0.09, 12, 96),
      steel,
    );
    rib.position.set(0, AXIS_Y, z);
    if (insideWindow) rib.rotation.z = Math.PI + WINDOW.to;
    scene.add(shadows(rib));
  }

  // Suelo de chapa, con dos líneas de luz que marcan el pasillo
  const deckHalf = Math.sqrt(HULL_R ** 2 - AXIS_Y ** 2) - 0.02;
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(deckHalf * 2, HALF_LEN * 2), deckMat);
  deck.rotation.x = -Math.PI / 2;
  deck.receiveShadow = true;
  scene.add(deck);
  for (const x of [-1.05, 1.05]) {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.006, HALF_LEN * 2 - 1),
      new THREE.MeshBasicMaterial({ color: glow(0xbfe0ff, 1.6) }),
    );
    line.position.set(x, 0.004, 0);
    scene.add(line);
  }

  // Pasamanos dorados a los lados, con sus soportes
  for (const side of [-1, 1]) {
    const x = side * 4.18;
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, HALF_LEN * 2 - 1.2, 16), gold);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(x, 1.3, 0);
    scene.add(shadows(rail));
    for (let z = -7.6; z <= 7.6; z += 1.9) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 8), darkSteel);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(x + side * 0.15, 1.3, z);
      scene.add(arm);
    }
  }

  // Tiras de luz del techo y conductos
  for (const side of [-1, 1]) {
    const a = Math.PI + side * 0.3;
    const p = new THREE.Vector3(HULL_R * 0.985 * Math.sin(a), AXIS_Y - HULL_R * 0.985 * Math.cos(a), 0);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, HALF_LEN * 2 - 1.2), darkSteel);
    housing.position.copy(p);
    housing.rotation.z = -side * 0.3;
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.02, HALF_LEN * 2 - 1.4),
      new THREE.MeshBasicMaterial({ color: glow(0xeaf4ff, 3.5) }),
    );
    strip.position.copy(p).add(new THREE.Vector3(0, -0.045, 0));
    strip.rotation.z = -side * 0.3;
    scene.add(housing, strip);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, HALF_LEN * 2 - 0.4, 16), steel);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.55, AXIS_Y + HULL_R - 0.22, 0);
    scene.add(pipe);
  }

  /* ───────────── Luz ───────────── */

  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x1a1d22, 0.12));
  for (const z of [-6, -2, 2, 6]) {
    const light = new THREE.PointLight(0xeaf2ff, 7, 10, 1.6);
    light.position.set(0, 4.7, z);
    scene.add(light);
  }
  // El sol entra por el ventanal y proyecta sombras dentro del módulo
  const sun = new THREE.DirectionalLight(0xfff1dd, 4);
  sun.position
    .copy(SUN_DIR)
    .multiplyScalar(40)
    .add(new THREE.Vector3(0, 0, -2));
  sun.target.position.set(0, 0, -2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -13;
  sun.shadow.camera.right = 13;
  sun.shadow.camera.top = 13;
  sun.shadow.camera.bottom = -13;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);

  /* ───────────── Fuera: estrellas, el sol y la Tierra ───────────── */

  {
    const rand = seeded(99);
    const count = 2200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize().multiplyScalar(180);
      pos.set([v.x, v.y, v.z], i * 3);
      const c = new THREE.Color()
        .setHSL(0.58 + rand() * 0.1, 0.4, 0.75 + rand() * 0.25)
        .multiplyScalar(0.6 + rand() * 1.4);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    scene.add(
      new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          size: 1.6,
          sizeAttenuation: false,
          vertexColors: true,
          depthWrite: false,
        }),
      ),
    );
  }
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color: glow(0xfff3d6, 6),
      depthWrite: false,
      transparent: true,
    }),
  );
  sunSprite.position.copy(SUN_DIR).multiplyScalar(150);
  sunSprite.scale.setScalar(26);
  scene.add(sunSprite);

  const earth = new THREE.Group();
  earth.position.set(-34, -12, -62);
  {
    const maps = earthMaps();
    const surface = new THREE.Mesh(
      new THREE.SphereGeometry(22, 128, 96),
      new THREE.MeshStandardMaterial({
        map: maps.map,
        roughnessMap: maps.roughnessMap,
        metalness: 0,
        envMapIntensity: 0.2,
      }),
    );
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(22.2, 96, 64),
      new THREE.MeshStandardMaterial({
        map: maps.clouds,
        transparent: true,
        depthWrite: false,
        envMapIntensity: 0,
      }),
    );
    clouds.name = 'clouds';
    // Atmósfera: borde azul que brilla, más fuerte en el lado del sol
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(23.2, 96, 64),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { sunDir: { value: SUN_DIR } },
        vertexShader: `
          varying vec3 vNormal; varying vec3 vView; varying vec3 vWorldNormal;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 sunDir; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorldNormal;
          void main() {
            float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 3.5);
            float lit = smoothstep(-0.3, 0.6, dot(vWorldNormal, sunDir));
            gl_FragColor = vec4(vec3(0.32, 0.6, 1.0) * rim * (0.25 + lit * 2.2), 1.0);
          }`,
      }),
    );
    earth.add(surface, clouds, atmosphere);
    earth.rotation.z = 0.4;
  }
  scene.add(earth);

  // Polvo flotando en el aire (ingravidez)
  const dust = (() => {
    const rand = seeded(5);
    const count = 260;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos.set([rand() * 7 - 3.5, 0.3 + rand() * 4, rand() * 16 - 8], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.018,
        map: glowTexture(),
        color: 0xdde9ff,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    scene.add(points);
    return points;
  })();

  // Pantallas de telemetría en la pared derecha
  for (const [z, lines, warn] of [
    [-5.2, ['ESTACIÓN ORBITAL · MÓDULO 3', 'ÓRBITA  408 km', 'VELOCIDAD  7,66 km/s', 'O₂  20,9 %'], false],
    [4.6, ['⚠ NAVEGACIÓN', 'RUMBO PERDIDO', 'RESTAURA LOS 4 MÓDULOS', 'Y ABRE LA ESCLUSA'], true],
  ] as const) {
    const tex = canvasTexture(1024, 576, (ctx, w, h) => {
      ctx.fillStyle = '#050a10';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = warn ? '#ff7a45' : '#5ad1ff';
      ctx.lineWidth = 6;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.fillStyle = warn ? '#ff9b6a' : '#9fe3ff';
      lines.forEach((l, i) => {
        ctx.font = `700 ${i === 0 ? 70 : 64}px ${FONT_LABEL}`;
        ctx.fillText(l, 60, 120 + i * 120);
      });
      ctx.fillStyle = warn ? 'rgba(255,120,70,0.08)' : 'rgba(90,209,255,0.07)';
      for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    });
    const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.78, 1.32, 3, 0.03), graphite);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.675),
      new THREE.MeshBasicMaterial({ map: tex, color: glow(0xffffff, 1.5) }),
    );
    screen.rotation.y = -Math.PI / 2;
    screen.position.x = -0.045;
    const mount = new THREE.Group();
    mount.add(bezel, screen);
    mount.position.set(4.25, 2.05, z);
    mount.rotation.z = 0.22;
    scene.add(shadows(mount, true, false));
  }

  /* ───────────── Consolas de las preguntas ───────────── */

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
      height: 0.2,
      background: solved ? '#1B1F24' : accentHex,
      color: '#FBFBF9',
      border: solved ? accentHex : '#1B1F24',
    });
    tag.position.set(0, 2.1, 0);
    return tag;
  }

  function floorMarker(group: THREE.Group, radius: number, at = new THREE.Vector3()) {
    const marker = new THREE.Mesh(
      new THREE.RingGeometry(radius, radius + 0.05, 96),
      new THREE.MeshBasicMaterial({
        color: accent.clone(),
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.copy(at).setY(0.008);
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 96),
      new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.position.copy(at).setY(0.006);
    fill.visible = false;
    group.add(marker, fill);
    return { marker, fill };
  }

  /** Consola: mueble blanco lacado, tablero de grafito y una tira de luz del color de la sala */
  function station(
    index: number,
    x: number,
    z: number,
    build: (top: THREE.Group) => Mechanic,
    focusLocal = new THREE.Vector3(0, DESK_H + 0.25, 0),
    viewLocal = new THREE.Vector3(0, DESK_H + 1.0, 1.8),
  ) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = Math.atan2(0 - x, 10 - z);
    group.userData.station = index;

    const cabinet = new THREE.Mesh(new RoundedBoxGeometry(1.7, DESK_H - 0.06, 0.92, 4, 0.06), whitePanel);
    cabinet.position.y = (DESK_H - 0.06) / 2;
    const kick = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.86), darkSteel);
    kick.position.y = 0.04;
    const top = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.06, 1.0, 3, 0.025), graphite);
    top.position.y = DESK_H - 0.03;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.018, 0.01), accentGlow);
    strip.position.set(0, DESK_H - 0.13, 0.465);
    // Rejilla frontal de lamas
    const vent = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.2, 0.02, 2, 0.008), ventMat);
    vent.position.set(0, 0.32, 0.462);
    group.add(shadows(cabinet), kick, shadows(top), strip, vent);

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

  /* 1 · Sistema solar: los planetas se colocan en su órbita y empiezan a girar */
  station(
    1,
    -2.35,
    2.1,
    (top) => {
      const BASE = new THREE.Vector3(-0.26, 0, 0);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.47, 0.49, 0.03, 128),
        new THREE.MeshPhysicalMaterial({
          color: 0x070a10,
          roughness: 0.2,
          metalness: 0.4,
          clearcoat: 1,
          clearcoatRoughness: 0.08,
        }),
      );
      base.position.copy(BASE).setY(0.015);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.485, 0.008, 12, 128), steel);
      rim.rotation.x = Math.PI / 2;
      rim.position.copy(BASE).setY(0.03);
      top.add(shadows(base, false, true), rim);

      const sunBall = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 48, 32),
        new THREE.MeshBasicMaterial({ color: glow(0xffc46b, 2.2) }),
      );
      sunBall.position.copy(BASE).setY(0.1);
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture(),
          color: glow(0xffb347, 0.9),
          transparent: true,
          depthWrite: false,
        }),
      );
      halo.scale.setScalar(0.18);
      halo.position.copy(sunBall.position);
      const sunLight = new THREE.PointLight(0xffd6a0, 0.7, 1.2, 2);
      sunLight.position.copy(sunBall.position);
      top.add(sunBall, halo, sunLight);

      const ORBITS = 8;
      const radius = (i: number) => 0.12 + i * 0.043;
      const ringMat = new THREE.MeshBasicMaterial({
        color: glow(0x8fb8ff, 0.9),
        transparent: true,
        opacity: 0.55,
      });
      for (let i = 0; i < ORBITS; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(radius(i), 0.0016, 6, 160), ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(BASE).setY(0.05);
        const hit = part(new THREE.Mesh(new THREE.TorusGeometry(radius(i), 0.018, 6, 64), hitMaterial), `orbit:${i}`);
        hit.rotation.x = Math.PI / 2;
        hit.position.copy(ring.position);
        top.add(ring, hit);
      }

      const PLANETS = [
        {
          id: 'MERCURIO',
          name: 'Mercurio',
          r: 0.013,
          tex: planetTexture('rocky', ['#5d5a57', '#9b9590', '#c9c2ba'], 1),
        },
        {
          id: 'VENUS',
          name: 'Venus',
          r: 0.019,
          tex: planetTexture('cloudy', ['#b98a45', '#e6c98d', '#f4e3b5'], 2),
        },
        { id: 'TIERRA', name: 'Tierra', r: 0.02, tex: earthMaps().map },
        {
          id: 'MARTE',
          name: 'Marte',
          r: 0.016,
          tex: planetTexture('rocky', ['#6b2e16', '#b5522a', '#d98b5f'], 4),
        },
        {
          id: 'JUPITER',
          name: 'Júpiter',
          r: 0.035,
          tex: planetTexture('banded', ['#7a5a3c', '#d7b58c', '#f1e2c8', '#b07a4f'], 5),
        },
        {
          id: 'SATURNO',
          name: 'Saturno',
          r: 0.03,
          tex: planetTexture('banded', ['#a8865a', '#e3cf9f', '#f3e8c9'], 6),
          ring: true,
        },
        {
          id: 'URANO',
          name: 'Urano',
          r: 0.025,
          tex: planetTexture('ice', ['#7ec8d6', '#a9e2ea', '#c9f1f4'], 7),
        },
        {
          id: 'NEPTUNO',
          name: 'Neptuno',
          r: 0.024,
          tex: planetTexture('ice', ['#1f3f9e', '#3a66d4', '#6d94ee'], 8),
        },
      ];
      // Bandeja desordenada (no en el orden del sistema solar)
      const trayOrder = ['URANO', 'MARTE', 'JUPITER', 'MERCURIO', 'NEPTUNO', 'TIERRA', 'SATURNO', 'VENUS'];
      const trayPos = (k: number) => new THREE.Vector3(0.43 + (k % 2) * 0.22, 0.0, -0.3 + Math.floor(k / 2) * 0.2);
      const cupMat = new THREE.MeshPhysicalMaterial({
        color: 0x2b323b,
        roughness: 0.3,
        metalness: 0.7,
        clearcoat: 0.6,
      });
      trayOrder.forEach((_, k) => {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.02, 48), cupMat);
        cup.position.copy(trayPos(k)).setY(0.01);
        top.add(shadows(cup, false, true));
      });

      interface Planet {
        id: string;
        r: number;
        group: THREE.Group;
        tray: THREE.Vector3;
        orbit: number | null;
      }
      const planets: Planet[] = PLANETS.map((p) => {
        const group = part(new THREE.Group(), `planet:${p.id}`);
        const k = trayOrder.indexOf(p.id);
        const tray = trayPos(k).setY(0.02 + p.r + 0.012);
        group.position.copy(tray);
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(p.r, 48, 32),
          new THREE.MeshStandardMaterial({
            map: p.tex,
            roughness: 0.75,
            metalness: 0,
            emissive: 0x6fa8ff,
            emissiveIntensity: 0,
          }),
        );
        ball.castShadow = true;
        group.add(ball, hitSphere(Math.max(p.r * 1.5, 0.032)));
        if (p.ring) {
          const ringTex = canvasTexture(256, 8, (ctx, w) => {
            const g = ctx.createLinearGradient(0, 0, w, 0);
            g.addColorStop(0, 'rgba(200,180,140,0)');
            g.addColorStop(0.2, 'rgba(225,205,160,0.9)');
            g.addColorStop(0.5, 'rgba(160,140,100,0.5)');
            g.addColorStop(0.7, 'rgba(230,214,176,0.85)');
            g.addColorStop(1, 'rgba(200,180,140,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, 8);
          });
          const ringGeo = new THREE.RingGeometry(p.r * 1.35, p.r * 2.2, 64, 1);
          // UV radial para la textura de bandas
          const pos = ringGeo.attributes.position as THREE.BufferAttribute;
          const uv = ringGeo.attributes.uv as THREE.BufferAttribute;
          for (let i = 0; i < pos.count; i++) {
            const d = Math.hypot(pos.getX(i), pos.getY(i));
            uv.setXY(i, (d - p.r * 1.35) / (p.r * 0.85), 0.5);
          }
          const ring = new THREE.Mesh(
            ringGeo,
            new THREE.MeshStandardMaterial({
              map: ringTex,
              transparent: true,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          ring.rotation.x = -Math.PI / 2 + 0.45;
          group.add(ring);
        }
        const label = labelSprite(p.name, {
          height: 0.032,
          weight: 600,
          background: 'rgba(6, 9, 13, 0.78)',
        });
        label.position.y = p.r + 0.03;
        group.add(label);
        top.add(group);
        return { id: p.id, r: p.r, group, tray, orbit: null };
      });

      let picked: Planet | null = null;
      const angles = Array.from({ length: ORBITS }, (_, i) => i * 2.1);
      const occupant = (i: number) => planets.find((p) => p.orbit === i) ?? null;
      const target = new THREE.Vector3();
      const glowPicked = () =>
        planets.forEach((p) => {
          ((p.group.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity =
            p === picked ? 0.8 : 0;
        });

      return {
        click(name) {
          if (name.startsWith('planet:')) {
            const p = planets.find((q) => q.id === name.slice(7))!;
            picked = picked === p ? null : p;
          } else {
            const i = Number(name.slice(6));
            if (picked) {
              const other = occupant(i);
              if (other && other !== picked) other.orbit = null;
              picked.orbit = i;
              picked = null;
            } else if (occupant(i)) {
              picked = occupant(i);
            }
          }
          glowPicked();
        },
        reset() {
          planets.forEach((p) => (p.orbit = null));
          picked = null;
          glowPicked();
        },
        state() {
          const order = Array.from({ length: ORBITS }, (_, i) => occupant(i));
          const placed = order.filter(Boolean).length;
          const names = order.map((p) => (p ? PLANETS.find((q) => q.id === p.id)!.name : '—'));
          return {
            answer: placed === ORBITS ? order.map((p) => p!.id).join(',') : null,
            display: `${placed} de 8 en órbita · ${names.join(', ')}`,
          };
        },
        update(dt) {
          const k = 1 - Math.exp(-dt * 7);
          for (let i = 0; i < ORBITS; i++) if (!reduceMotion) angles[i] += dt * (0.9 / Math.pow(i + 1, 0.8));
          for (const p of planets) {
            if (p.orbit === null) target.copy(p.tray);
            else {
              const a = angles[p.orbit];
              const r = radius(p.orbit);
              target.set(BASE.x + Math.cos(a) * r, 0.05 + p.r * 0.2, BASE.z + Math.sin(a) * r);
            }
            if (p === picked) target.y += 0.07;
            p.group.position.lerp(target, k);
            p.group.children[0].rotation.y += dt * 0.6;
          }
        },
      };
    },
    new THREE.Vector3(0.05, DESK_H + 0.05, -0.02),
    new THREE.Vector3(0.05, DESK_H + 1.15, 1.6),
  );

  /* 2 · Eclipse solar: Sol, Tierra y Luna; la sombra de la Luna es real */
  station(
    2,
    -2.35,
    -2.7,
    (top) => {
      const plinth = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.03, 0.7, 3, 0.012), graphite);
      plinth.position.y = 0.015;
      top.add(shadows(plinth, false, true));
      const H = 0.3;
      // El Sol un poco adelantado: la cara de día de la Tierra mira a la cámara y se ve la sombra
      const SUN = new THREE.Vector3(-0.5, H, 0.22);
      const EARTH = new THREE.Vector3(0.3, H, 0);
      const R = 0.19;

      const stand = (p: THREE.Vector3) => {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, p.y - 0.03, 12), steel);
        rod.position.set(p.x, (p.y + 0.03) / 2, p.z);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.012, 32), darkSteel);
        foot.position.set(p.x, 0.036, p.z);
        top.add(rod, foot);
      };
      stand(SUN);
      stand(EARTH);
      const sunBall = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 48, 32),
        new THREE.MeshBasicMaterial({ color: glow(0xffc46b, 2.2) }),
      );
      sunBall.position.copy(SUN);
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture(),
          color: glow(0xffa53d, 1.0),
          transparent: true,
          depthWrite: false,
        }),
      );
      halo.scale.setScalar(0.24);
      halo.position.copy(SUN);
      // Foco desde el Sol hacia la Tierra: ilumina su cara de día y proyecta la sombra de la Luna
      const beam = new THREE.SpotLight(0xfff0d0, 7, 2.2, 0.32, 0.35, 0);
      beam.position.copy(SUN);
      beam.target.position.copy(EARTH);
      beam.castShadow = true;
      beam.shadow.mapSize.set(1024, 1024);
      beam.shadow.camera.near = 0.05;
      beam.shadow.camera.far = 2;
      beam.shadow.bias = -0.0002;
      top.add(sunBall, halo, beam, beam.target);

      const earthBall = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 64, 48),
        new THREE.MeshStandardMaterial({
          map: earthMaps().map,
          roughness: 0.7,
          envMapIntensity: 0.15,
        }),
      );
      earthBall.position.copy(EARTH);
      earthBall.receiveShadow = true;
      top.add(earthBall);

      const orbitRing = new THREE.Mesh(
        new THREE.TorusGeometry(R, 0.0016, 6, 160),
        new THREE.MeshBasicMaterial({
          color: glow(0x9cc4ff, 0.9),
          transparent: true,
          opacity: 0.6,
        }),
      );
      orbitRing.rotation.x = Math.PI / 2;
      orbitRing.position.copy(EARTH);
      top.add(orbitRing);

      // Posición k (1–8): la 4 queda justo entre el Sol y la Tierra
      const SUN_ANGLE = Math.atan2(-(SUN.z - EARTH.z), SUN.x - EARTH.x);
      const angleOf = (k: number) => SUN_ANGLE + (k - 4) * (Math.PI / 4);
      const at = (a: number, r = R) => new THREE.Vector3(EARTH.x + Math.cos(a) * r, H, EARTH.z - Math.sin(a) * r);
      for (let k = 1; k <= 8; k++) {
        const marker = part(new THREE.Group(), `pos:${k}`);
        marker.position.copy(at(angleOf(k)));
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(0.006, 12, 8),
          new THREE.MeshBasicMaterial({ color: glow(0x9cc4ff, 2) }),
        );
        const num = labelSprite(String(k), {
          height: 0.04,
          background: 'rgba(6, 9, 13, 0.85)',
          border: '#9cc4ff',
        });
        num.position
          .copy(at(angleOf(k), R + 0.055))
          .sub(marker.position)
          .setY(0.03);
        marker.add(dot, num, hitSphere(0.035));
        top.add(marker);
      }

      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(0.026, 48, 32),
        new THREE.MeshStandardMaterial({
          map: planetTexture('rocky', ['#4b4b4d', '#8d8c8a', '#bdbab5'], 31),
          roughness: 0.9,
        }),
      );
      moon.castShadow = true;
      top.add(moon);
      const START = 1;
      let pos = START;
      const anim = { a: angleOf(START) };
      const place = () => moon.position.copy(at(anim.a));
      place();
      const goTo = (k: number) => {
        pos = k;
        // Por el camino más corto
        let to = angleOf(k);
        while (to - anim.a > Math.PI) to -= Math.PI * 2;
        while (anim.a - to > Math.PI) to += Math.PI * 2;
        gsap.killTweensOf(anim);
        gsap.to(anim, {
          a: to,
          duration: motion(0.7),
          ease: 'power2.inOut',
          onUpdate: place,
          onComplete: place,
        });
      };

      return {
        click(name) {
          goTo(Number(name.slice(4)));
        },
        reset() {
          goTo(START);
        },
        state: () => ({
          answer: String(pos),
          display: `Luna en la posición ${pos}`,
        }),
        update(dt) {
          earthBall.rotation.y += dt * 0.15;
        },
      };
    },
    new THREE.Vector3(-0.1, DESK_H + 0.22, 0),
    new THREE.Vector3(-0.1, DESK_H + 0.8, 1.45),
  );

  /* 3 · Constelación: desde un único punto de vista, 7 estrellas forman el Carro */
  station(
    3,
    2.35,
    -2.7,
    (top) => {
      // Proyector holográfico
      const projector = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.07, 96), darkSteel);
      projector.position.y = 0.035;
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.01, 96),
        new THREE.MeshBasicMaterial({ color: glow(0x6fb6ff, 2.2) }),
      );
      lens.position.y = 0.075;
      const cone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.22, 0.75, 96, 1, true),
        new THREE.MeshBasicMaterial({
          color: glow(0x6fb6ff, 1),
          transparent: true,
          opacity: 0.045,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      cone.position.y = 0.45;
      top.add(shadows(projector), lens, cone);

      // Todo en el espacio del tablero; `eye` es el único punto desde donde se ve el Carro
      const C = new THREE.Vector3(0, 0.78, 0);
      const SECRET = new THREE.Vector3(-0.78, 0.5, -0.38).normalize();
      const eye = C.clone().addScaledVector(SECRET, 1.8);
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SECRET).normalize();
      const upV = new THREE.Vector3().crossVectors(SECRET, right).normalize();
      const DIPPER: [number, number][] = [
        [-0.3, 0.02], // Alkaid
        [-0.17, 0.075], // Mizar
        [-0.06, 0.065], // Alioth
        [0.05, 0.03], // Megrez
        [0.075, -0.085], // Phecda
        [0.245, -0.09], // Merak
        [0.245, 0.06], // Dubhe
      ];
      const rand = seeded(17);
      const starGroup = new THREE.Group();
      const starGeo = new THREE.SphereGeometry(1, 16, 12);
      // Cada estrella a una profundidad distinta sobre su rayo: desde otro ángulo se desordenan
      const dipperPos = DIPPER.map(([u, v]) =>
        eye.clone().lerp(C.clone().addScaledVector(right, u).addScaledVector(upV, v), 0.7 + rand() * 0.7),
      );
      const addStar = (p: THREE.Vector3, size: number, mat: THREE.MeshBasicMaterial) => {
        const star = new THREE.Mesh(starGeo, mat);
        star.position.copy(p);
        star.scale.setScalar(size);
        starGroup.add(star);
      };
      const dipperMat = new THREE.MeshBasicMaterial({
        color: glow(0xdfeeff, 2.6),
      });
      dipperPos.forEach((p) => addStar(p, 0.0085, dipperMat));
      for (let i = 0; i < 46;) {
        const p = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
        if (p.length() > 1) continue;
        addStar(
          p.multiplyScalar(0.36).add(C),
          0.005 + rand() * 0.005,
          new THREE.MeshBasicMaterial({
            color: glow(0xcfe2ff, 1.6 + rand() * 1.4),
          }),
        );
        i++;
      }
      const lineMat = new THREE.LineBasicMaterial({
        color: glow(0xffe7a8, 2.2),
        transparent: true,
        opacity: 0,
      });
      const links = [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 3].map((i) => dipperPos[i]);
      starGroup.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(links), lineMat));
      top.add(starGroup);

      let found = false;
      let pct = 0;
      const cWorld = new THREE.Vector3();
      const eyeWorld = new THREE.Vector3();
      const toCam = new THREE.Vector3();
      return {
        click() {},
        reset() {
          found = false;
          pct = 0;
          lineMat.opacity = 0;
          dipperMat.color.copy(glow(0xdfeeff, 2.6));
        },
        state: () =>
          found
            ? {
                answer: 'CARRO',
                display: 'Estrellas alineadas: forman una figura',
              }
            : { answer: null, display: `Alineación ${pct} %` },
        update(dt, _t, active) {
          lineMat.opacity += ((found ? 0.9 : 0) - lineMat.opacity) * Math.min(1, dt * 3);
          if (!active || found || paused) return;
          top.localToWorld(cWorld.copy(C));
          top.localToWorld(eyeWorld.copy(eye));
          toCam.subVectors(camera.position, cWorld);
          const angle = THREE.MathUtils.radToDeg(toCam.angleTo(eyeWorld.sub(cWorld)));
          const dist = toCam.length();
          const next = Math.round(Math.max(0, 1 - angle / 90) * 20) * 5;
          if (angle < 9 && dist > 0.9 && dist < 3.2) {
            found = true;
            dipperMat.color.copy(glow(0xfff2c4, 3.6));
          }
          if (found || next !== pct) {
            pct = next;
            const self = stations.find((st) => st.index === 3);
            if (self) emit(self);
          }
        },
      };
    },
    new THREE.Vector3(0, DESK_H + 0.78, 0),
    new THREE.Vector3(0, DESK_H + 0.95, 1.85),
  );

  /* 4 · Gravedad lunar: báscula sobre suelo lunar con una caja de 54 N */
  station(
    4,
    2.35,
    2.1,
    (top) => {
      const moonMaps = regolith();
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 0.68, 1, 1),
        new THREE.MeshStandardMaterial({
          ...moonMaps,
          roughness: 0.95,
          metalness: 0,
        }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = 0.004;
      ground.receiveShadow = true;
      const frame = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.03, 0.74, 2, 0.01), darkSteel);
      frame.position.y = -0.005;
      top.add(frame, ground);
      // Rocas
      const rand = seeded(8);
      for (let i = 0; i < 9; i++) {
        const geo = new THREE.IcosahedronGeometry(0.01 + rand() * 0.025, 1);
        const p = geo.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < p.count; k++)
          p.setXYZ(k, p.getX(k) * (0.8 + rand() * 0.4), p.getY(k) * 0.6, p.getZ(k) * (0.8 + rand() * 0.4));
        geo.computeVertexNormals();
        const rock = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x77767a, roughness: 1 }));
        const side = i % 2 ? 1 : -1;
        rock.position.set(side * (0.3 + rand() * 0.2), 0.008, -0.28 + rand() * 0.56);
        if (Math.abs(rock.position.x) < 0.45 && rock.position.z > 0.1) rock.position.z -= 0.3;
        top.add(shadows(rock));
      }

      // Báscula
      const SCALE = new THREE.Vector3(-0.15, 0, -0.04);
      const body = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.075, 0.34, 4, 0.02), steel);
      body.position.copy(SCALE).setY(0.04);
      const pad = new THREE.Mesh(
        new RoundedBoxGeometry(0.34, 0.018, 0.28, 3, 0.008),
        new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.9 }),
      );
      pad.position.copy(SCALE).setY(0.085);
      const crate = new THREE.Mesh(
        new RoundedBoxGeometry(0.2, 0.2, 0.2, 3, 0.012),
        new THREE.MeshStandardMaterial({
          map: cargoCrate('54 N'),
          roughness: 0.55,
          metalness: 0.2,
        }),
      );
      crate.position.copy(SCALE).setY(0.094 + 0.1);
      crate.rotation.y = 0.12;
      top.add(shadows(body), shadows(pad), shadows(crate));

      const lcdCanvas = document.createElement('canvas');
      lcdCanvas.width = 256;
      lcdCanvas.height = 96;
      const lcdTex = new THREE.CanvasTexture(lcdCanvas);
      lcdTex.colorSpace = THREE.SRGBColorSpace;
      const lcd = new THREE.Mesh(
        new THREE.PlaneGeometry(0.15, 0.056),
        new THREE.MeshBasicMaterial({
          map: lcdTex,
          color: glow(0xffffff, 1.6),
        }),
      );
      lcd.position.copy(SCALE).add(new THREE.Vector3(0, 0.04, 0.172));
      top.add(lcd);

      // Rueda y botones − / +
      const DIAL = new THREE.Vector3(0.33, 0, -0.04);
      const dialBase = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.095, 0.02, 64), darkSteel);
      dialBase.position.copy(DIAL).setY(0.012);
      const dial = new THREE.Group();
      dial.position.copy(DIAL).setY(0.045);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.074, 0.05, 48), steel);
      const pointer = new THREE.Mesh(
        new THREE.BoxGeometry(0.008, 0.004, 0.05),
        new THREE.MeshBasicMaterial({ color: glow(accentHex, 2.5) }),
      );
      pointer.position.set(0, 0.027, -0.035);
      dial.add(knob, pointer);
      for (let k = 0; k < 24; k++) {
        const tick = new THREE.Mesh(
          new THREE.BoxGeometry(0.003, 0.002, 0.012),
          new THREE.MeshBasicMaterial({ color: 0xcfd6de }),
        );
        const a = (k / 24) * Math.PI * 2;
        tick.position.set(DIAL.x + Math.sin(a) * 0.085, 0.023, DIAL.z - Math.cos(a) * 0.085);
        tick.rotation.y = -a;
        top.add(tick);
      }
      top.add(shadows(dialBase), shadows(dial));
      const buttons = new Map<string, THREE.Object3D>();
      for (const [name, text, x] of [
        ['minus', '−', 0.24],
        ['plus', '+', 0.42],
      ] as const) {
        const button = part(new THREE.Group(), name);
        button.position.set(x, 0, 0.19);
        const cap = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.03, 0.06, 3, 0.01), graphite);
        cap.position.y = 0.015;
        const label = labelPlane(text, 0.05, 0.045, { color: '#E8F4FF' });
        label.rotation.x = -Math.PI / 2;
        label.position.y = 0.031;
        cap.add(label);
        button.add(shadows(cap), hitBox(0.09, 0.06, 0.08));
        top.add(button);
        buttons.set(name, cap);
      }

      let value = 0;
      const draw = () => {
        const ctx = lcdCanvas.getContext('2d')!;
        ctx.fillStyle = '#0a1a10';
        ctx.fillRect(0, 0, 256, 96);
        ctx.fillStyle = '#7dff9e';
        ctx.font = `700 70px ${FONT_LABEL}`;
        ctx.textAlign = 'right';
        ctx.fillText(String(value).padStart(2, '0'), 180, 74);
        ctx.font = `700 40px ${FONT_LABEL}`;
        ctx.fillText('N', 230, 74);
        lcdTex.needsUpdate = true;
        gsap.to(dial.rotation, {
          y: -value * (Math.PI / 12),
          duration: motion(0.2),
          ease: 'power2.out',
        });
      };
      draw();
      return {
        click(name) {
          gsap.fromTo(buttons.get(name)!.position, { y: 0.006 }, { y: 0.015, duration: motion(0.18) });
          value = Math.min(60, Math.max(0, value + (name === 'plus' ? 1 : -1)));
          draw();
        },
        reset() {
          value = 0;
          draw();
        },
        state: () => ({
          answer: String(value),
          display: `${value} N en la báscula`,
        }),
      };
    },
    new THREE.Vector3(0.05, DESK_H + 0.1, 0),
    new THREE.Vector3(0.05, DESK_H + 0.85, 1.25),
  );

  /* ───────────── Esclusa de salida con teclado ───────────── */

  let doorState: DoorState = 'locked';
  let doorWrong = 0;
  const DOOR_W = 1.3;
  const DOOR_H = 2.25;
  const door = new THREE.Group();
  door.position.set(0, 0, -HALF_LEN + 0.03);
  door.userData.station = EXIT_INDEX;
  // Marco grueso con esquinas redondeadas
  const frameOuter = new THREE.Mesh(new RoundedBoxGeometry(DOOR_W + 0.42, DOOR_H + 0.3, 0.18, 4, 0.08), steel);
  frameOuter.position.set(0, (DOOR_H + 0.3) / 2, 0.02);
  const frameInner = new THREE.Mesh(
    new RoundedBoxGeometry(DOOR_W + 0.04, DOOR_H + 0.02, 0.2, 4, 0.06),
    new THREE.MeshBasicMaterial({ color: glow(0xeaf6ff, 3) }),
  );
  frameInner.position.set(0, DOOR_H / 2 + 0.01, 0.025);
  const exitLight = new THREE.PointLight(0xeaf6ff, 0, 7, 1.5);
  exitLight.position.set(0, 1.4, 1);
  const slab = new THREE.Group();
  slab.position.set(0, DOOR_H / 2, 0.14);
  {
    const panel = new THREE.Mesh(new RoundedBoxGeometry(DOOR_W - 0.02, DOOR_H - 0.02, 0.1, 4, 0.05), whitePanel);
    const porthole = new THREE.Mesh(
      new THREE.CircleGeometry(0.17, 64),
      new THREE.MeshPhysicalMaterial({
        color: 0x0b1522,
        roughness: 0.05,
        metalness: 0.2,
        clearcoat: 1,
      }),
    );
    porthole.position.set(0, 0.55, 0.052);
    const portRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 16, 64), steel);
    portRing.position.set(0, 0.55, 0.055);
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
    hazard.position.set(0, -DOOR_H / 2 + 0.2, 0.052);
    const sign = labelPlane('ESCLUSA · SALIDA', 0.8, 0.09, {
      color: '#1b1f24',
    });
    sign.position.set(0, 0.15, 0.052);
    slab.add(shadows(panel), porthole, portRing, hazard, sign);
  }
  const doorLightMat = new THREE.MeshBasicMaterial({
    color: glow(0xff3b2f, 3),
  });
  const doorLight = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.06, 0.04, 2, 0.02), doorLightMat);
  doorLight.position.set(0, DOOR_H + 0.25, 0.13);
  door.add(shadows(frameOuter), frameInner, exitLight, slab, doorLight);

  // Teclado a la derecha
  const keypad = new THREE.Group();
  keypad.position.set(DOOR_W / 2 + 0.5, 1.25, 0.12);
  keypad.add(shadows(new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.58, 0.06, 4, 0.025), graphite)));
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 512;
  screenCanvas.height = 200;
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  const keypadScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.117),
    new THREE.MeshBasicMaterial({
      map: screenTexture,
      color: glow(0xffffff, 1.7),
    }),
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
          ? 'ESCLUSA ABIERTA'
          : doorState === 'ready'
            ? 'MARCA EL CÓDIGO Y PULSA OK'
            : 'SISTEMAS SIN RESTAURAR',
      256,
      172,
    );
    screenTexture.needsUpdate = true;
  };
  const keyGeo = new RoundedBoxGeometry(0.085, 0.065, 0.025, 3, 0.01);
  const keyMat = new THREE.MeshPhysicalMaterial({
    color: 0x323a44,
    roughness: 0.35,
    metalness: 0.5,
    clearcoat: 0.6,
  });
  const okMat = new THREE.MeshPhysicalMaterial({
    color: 0x1f7a4d,
    roughness: 0.35,
    metalness: 0.3,
    clearcoat: 0.6,
  });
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
  const exitTag = labelSprite('SALIDA', {
    height: 0.22,
    background: '#1B1F24',
    color: '#FBFBF9',
    border: accentHex,
  });
  exitTag.position.set(0, DOOR_H + 0.62, 0.15);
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
      state: () => ({
        answer: code.length === 4 ? code : null,
        display: code.padEnd(4, '_').split('').join(' '),
      }),
    },
  };
  stations.push(exitStation);
  const DOOR_FOCUS = new THREE.Vector3(0, 1.2, 0).applyMatrix4(door.matrixWorld);
  const DOOR_VIEW = new THREE.Vector3(0.3, 1.5, 3.8).applyMatrix4(door.matrixWorld);

  /* ───────────── Interacción (igual que la sala 1) ───────────── */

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
      if (hit.object instanceof THREE.LineSegments) continue;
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

  // Con la ficha abierta (a la derecha, 24rem) la imagen se corre a la izquierda para que
  // el objeto quede centrado en el hueco libre
  const shift = { x: 0 };
  const applyShift = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if (shift.x > 0.5 && w && h) camera.setViewOffset(w, h, shift.x, 0, w, h);
    else camera.clearViewOffset();
  };

  function focus(index: number | null) {
    selected = index;
    const s = index === null ? null : byIndex(index);
    // Con la esclusa abierta la cámara se centra en la puerta (no en el teclado)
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
    gsap.to(shift, {
      x: s && wide ? 90 : 0,
      duration,
      ease: 'power3.inOut',
      onUpdate: applyShift,
    });
    gsap.to(controls.target, {
      x: target.x,
      y: target.y,
      z: target.z,
      duration,
      ease: 'power3.inOut',
    });
    gsap.to(camera.position, {
      x: view.x,
      y: view.y,
      z: view.z,
      duration,
      ease: 'power3.inOut',
    });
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
    // Con el campo de visión abierto las tiras del techo ocupan más: menos resplandor
    bloom.strength = w / h < 0.9 ? 0.22 : 0.45;
    camera.updateProjectionMatrix();
    applyShift();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const timer = new THREE.Timer();
  const camOffset = new THREE.Vector2();
  const clouds = earth.getObjectByName('clouds')!;

  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.1);
    const t = timer.getElapsed();

    if (!reduceMotion) {
      earth.rotation.y += dt * 0.006;
      clouds.rotation.y += dt * 0.003;
      dust.rotation.y = Math.sin(t * 0.05) * 0.05;
      dust.position.y = Math.sin(t * 0.3) * 0.05;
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
    // Dentro del cilindro: ni atraviesa el casco ni el suelo
    camOffset.set(camera.position.x, camera.position.y - AXIS_Y);
    if (camOffset.length() > HULL_R - 0.45) camOffset.setLength(HULL_R - 0.45);
    camera.position.x = camOffset.x;
    camera.position.y = Math.max(0.35, camOffset.y + AXIS_Y);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -HALF_LEN + 0.5, HALF_LEN - 0.4);
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -3.6, 3.6);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.2, 3.2);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -HALF_LEN + 0.6, HALF_LEN - 0.6);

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
      doorLightMat.color.copy(glow(state === 'open' ? 0x34e07a : state === 'ready' ? 0xffb020 : 0xff3b2f, 3));
      if (state === 'open') {
        exitStation.solved = true;
        exitStation.fill.visible = true;
        gsap.to(slab.position, {
          x: -DOOR_W - 0.05,
          duration: motion(1.8),
          ease: 'power2.inOut',
        });
        gsap.to(exitLight, { intensity: 14, duration: motion(1.8) });
        if (selected === EXIT_INDEX) focus(EXIT_INDEX);
      }
      drawScreen();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      gsap.killTweensOf([controls.target, camera.position, slab.position, exitLight]);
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
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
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
