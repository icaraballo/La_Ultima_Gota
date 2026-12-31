import * as THREE from 'three';
import { config } from '../core/config';
import type { Game } from '../core/game';
import { isSolid } from '../core/contents';
import type { LiquidId } from '../core/liquids';
import type { Parcel } from '../core/pour';
import { HOLE_ANGLE } from '../core/solids-geo';
import { SOLID_PX_PER_H } from '../core/solids';
import type { Vessel } from '../core/vessels';
import { Piezas3D, type HeapView } from './piezas-3d';
import { LIQUIDOS, TEMAS, type ColoresEscena, type TemaId } from './temas';

// La escena 3D en cartoon suave (v0.5.0): colores planos en dos tonos y contorno de tinta.
// El vaso y el líquido se tornean (LatheGeometry) con el mismo perfil r(h) que usa la lógica,
// así que lo que se ve sube exactamente como calcula core/. Nada de simulación de fluidos.
// Lo que más importa es que el borde se lea: aro blanco sobre tinta y contorno del cristal.

const H = 2;              // alto del vaso recto (el grifo y la cámara se miden con él)
/** Alto del vaso de esta ronda: H × vessel.height (el chupito es más bajo). Lo fija setVessel. */
let GH = H;
const R = 0.62;           // radio donde el perfil vale 1
const GLASS = 1.03;       // el cristal, un poco por fuera del líquido
const SPOUT_Y = H + 0.45; // boca del grifo
const PIPE_Y = H + 0.95;  // tubo del grifo
/** El menisco real es de pocos milímetros: se exagera para que se vea abombarse. */
const MENISCO_VISIBLE = 3;
const SEGMENTS = 64;
const MAX_DROPS = 60;
const MAX_STREAM = 160;
const MAX_SPLASH = 4;
const N_BUBBLES = 12;
/** Un píxel de un móvil de 390 de ancho, en unidades de la escena (el vaso ocupa ~44 %). */
const PX = 0.0075;
const WALL_Z = -2.4;
const TABLE_FRONT = 1.6;
const TILT = THREE.MathUtils.degToRad(9);
/** Píxeles del motor de las piezas → unidades de la escena (el vaso mide 250 px y H de alto). */
const SOLID_K = H / SOLID_PX_PER_H;
/** Jugando, la cámara mira más desde arriba que en la intro: hay que ver si algo cae delante o detrás. */
const TILT_PLAY = 0.36;
/** Meneo del vaso que enseña que se mueve: cuánto (unidades de la escena) y cuánto dura (s). */
const MENEO = 0.3;
const MENEO_S = 1.5;
/** Hasta dónde se inclina «Ver en 3D» (rad). */
const TILT_MAX = 1.05;

// Retoque de arte (v0.16.0, opción A y 4A del 26-10-2026). Solo aspecto: no son de jugabilidad.
/** Alto del culo de cristal grueso. La mesa baja lo mismo, así el vaso no se mueve. */
const BASE = 0.08 * H;
/** El líquido, al 95 % del radio: se ve la pared entre él y el contorno. */
const LIQ_R = 0.95;
/** Corona del desborde: gotas que saltan del borde una vez, y cuánto dura. */
const CORONA_N = 9;
const CORONA_S = 0.7;
/** Onda que se abre en el borde al desbordar. */
const ONDA_S = 0.6;
const ONDA_CRECE = 0.35;
/** Viñeta: transparente hasta esta fracción del radio, del todo en las esquinas. */
const VINETA_DESDE = 0.55;

/** Luz en espacio de cámara: de arriba a la izquierda, así la sombra cae a la derecha. */
const LUZ = new THREE.Vector3(-0.6, 0.3, 0.75).normalize();

const VS = /* glsl */ `
  varying vec3 vN;
  varying vec3 vCol;
  void main() {
    vec3 n = normal;
    vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      n = mat3(instanceMatrix) * n;
      p = instanceMatrix * p;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vCol = instanceColor;
    #else
      vCol = vec3(1.0);
    #endif
    vN = normalize(normalMatrix * n);
    gl_Position = projectionMatrix * modelViewMatrix * p;
  }`;
const FS_TOON = /* glsl */ `
  uniform vec3 uClaro;
  uniform vec3 uOscuro;
  uniform vec3 uLuz;
  uniform float uUmbral;
  varying vec3 vN;
  varying vec3 vCol;
  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    gl_FragColor = vec4((dot(n, uLuz) > uUmbral ? uClaro : uOscuro) * vCol, 1.0);
    #include <colorspace_fragment>
  }`;
/** Casco invertido: la misma malla, hinchada por la normal y vista por detrás = contorno. */
const VS_HULL = /* glsl */ `
  uniform float uGrosor;
  void main() {
    vec3 n = normal;
    vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      n = mat3(instanceMatrix) * n;
      p = instanceMatrix * p;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xyz + normalize(n) * uGrosor, 1.0);
  }`;
const FS_PLANO = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
  }`;

// Esmerilado (v0.16.0): la funda de escarcha. Lee la escena ya desenfocada (uBlur) en su píxel,
// le pone un velo del color del cristal, aclara los cantos, añade grano fijo y las manchas de la
// ronda (h de 0 a 1 en alto, s de −1 a 1 en ancho; radios a cero = sin mancha).
const MAX_SPOTS = 6;
const VS_FROST = /* glsl */ `
  uniform float uGH;
  uniform float uRad;
  varying float vH;
  varying float vS;
  void main() {
    vH = position.y / uGH;
    vS = position.x / uRad;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FS_FROST = /* glsl */ `
  uniform sampler2D uBlur;
  uniform vec2 uRes;
  uniform vec3 uCristal;
  uniform float uTint;
  uniform float uStrength;
  uniform float uSpotOpacity;
  uniform vec4 uSpots[${MAX_SPOTS}];
  varying float vH;
  varying float vS;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // Las capas se mezclan en sRGB, como en la maqueta (SVG): en lineal, el velo y el grano blanquean
  // mucho más de lo que se aprobó.
  vec3 aSrgb(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
  void main() {
    vec3 cristal = aSrgb(uCristal);
    vec3 col = aSrgb(texture2D(uBlur, gl_FragCoord.xy / uRes).rgb);
    col = mix(col, cristal, uTint * uStrength);
    col = mix(col, vec3(1.0), smoothstep(0.55, 1.0, abs(vS)) * 0.5 * (0.3 + 0.7 * uStrength));
    // Grano como el de la maqueta (ruido blanco con alfa 1,5·n − 0,62): dos muestras, para que se
    // agrupe en torno a la media como el fractalNoise.
    vec2 q = floor(gl_FragCoord.xy);
    float n = 0.5 * (hash(q) + hash(q + 17.0));
    col = mix(col, vec3(1.0), clamp(1.5 * n - 0.62, 0.0, 1.0) * (0.2 + 0.45 * uStrength));
    float w = 0.0;
    for (int i = 0; i < ${MAX_SPOTS}; i++) {
      vec4 m = uSpots[i];
      if (m.z <= 0.0) continue;
      float d = length(vec2((vH - m.x) / m.z, (vS - m.y) / m.w));
      w = max(w, 1.0 - smoothstep(0.55, 1.0, d));
    }
    col = mix(col, cristal, w * uSpotOpacity);
    gl_FragColor = vec4(pow(col, vec3(2.2)), 1.0);
    #include <colorspace_fragment>
  }`;
/** Gaussiano separable de una pasada (uDir: un téxel en horizontal o en vertical). */
const VS_QUAD = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;
const FS_BLUR = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec2 uDir;
  uniform float uSigma;
  varying vec2 vUv;
  void main() {
    vec4 s = vec4(0.0);
    float total = 0.0;
    for (int i = -15; i <= 15; i++) {
      float x = float(i);
      float w = exp(-x * x / (2.0 * uSigma * uSigma));
      s += texture2D(uTex, vUv + uDir * x) * w;
      total += w;
    }
    gl_FragColor = s / total;
    #include <colorspace_fragment>
  }`;
/** Sigma de una pasada como mucho (el núcleo llega a 3 sigmas: 15 téxeles). */
const BLUR_SIGMA_MAX = 5;

/** Dos tonos: claro hacia la luz, oscuro en el lado derecho. */
function toon(claro: string, oscuro: string, umbral = 0.43) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uClaro: { value: new THREE.Color(claro) },
      uOscuro: { value: new THREE.Color(oscuro) },
      uLuz: { value: LUZ },
      uUmbral: { value: umbral },
    },
    vertexShader: VS,
    fragmentShader: FS_TOON,
  });
}
function setToon(m: THREE.ShaderMaterial, claro: string, oscuro: string) {
  m.uniforms.uClaro.value.set(claro);
  m.uniforms.uOscuro.value.set(oscuro);
}
function hullMat(grosorPx: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uGrosor: { value: grosorPx * PX }, uColor: { value: new THREE.Color('#000') } },
    vertexShader: VS_HULL,
    fragmentShader: FS_PLANO,
    side: THREE.BackSide,
  });
}
const basic = (color: string, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color, ...extra });

/** Puntos del perfil (radio, altura) entre dos alturas relativas. */
function profile(vessel: Vessel, h0: number, h1: number, scale = 1, steps = 40): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const h = h0 + (h1 - h0) * (i / steps);
    pts.push(new THREE.Vector2(R * vessel.radius(h) * scale, GH * h));
  }
  return pts;
}

/** Ángulo de LatheGeometry para un lado: x = r·sin(φ), z = r·cos(φ) (φ = 0 mira a cámara). */
const phi = (s: number) => Math.asin(s);
/** Franja vertical del perfil entre dos «anchos» relativos (−1 izquierda, 1 derecha). */
function band(vessel: Vessel, h0: number, h1: number, s0: number, s1: number, scale: number) {
  const a0 = phi(s0), a1 = phi(s1);
  return new THREE.LatheGeometry(profile(vessel, h0, h1, scale, 30), 6, a0, a1 - a0);
}

/** Lágrima de radio 1: punta arriba (y = 1,9) y culo redondo (y = −1). */
function tearGeometry() {
  const pts: THREE.Vector2[] = [];
  const p0 = new THREE.Vector2(0, -1), c1 = new THREE.Vector2(1, -1), c2 = new THREE.Vector2(1.1, 0.4), p3 = new THREE.Vector2(0, 1.9);
  const curve = new THREE.CubicBezierCurve(p0, c1, c2, p3);
  for (let i = 0; i <= 16; i++) pts.push(curve.getPoint(i / 16));
  pts[0].x = pts[16].x = 0;
  return new THREE.LatheGeometry(pts, 16);
}

function ringGeometry(r: number, w: number) {
  return new THREE.RingGeometry(Math.max(0, r - w / 2), r + w / 2, 48);
}

/** Mancha radial para la sombra del vaso (alfa en el canal blanco). */
function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Viñeta (v0.16.0): transparente en el centro y opaca en las esquinas (el color va en el material). */
function vignetteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128 * Math.SQRT2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(VINETA_DESDE, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** Corona del desborde: ángulo en el frente del borde, velocidad hacia arriba y radio (px). Fijas,
 * así la repetición a cámara lenta sale igual. */
const CORONA = Array.from({ length: CORONA_N }, (_, i) => {
  const a = THREE.MathUtils.degToRad(-80 + 160 * i / (CORONA_N - 1));
  const k = (i * 0.618) % 1;
  return { a, vy: 1.2 + 0.6 * k, vh: 0.2 + 0.35 * Math.abs(Math.sin(a)), r: 5 + 1.5 * ((i * 0.37) % 1) };
});

interface Splash { t0: number; x: number; z: number }

export class Escena3D {
  showLimit = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private tema: ColoresEscena = TEMAS.noche.escena;
  private temaId: TemaId = 'noche';

  // Contornos: un material por grosor (en px de un móvil de 390).
  private ink = { faucet: hullMat(4.5), drop: hullMat(3), stream: hullMat(1.6), river: hullMat(3.4), tiny: hullMat(2) };
  private inkBasic = basic('#000');

  // Fondo
  private wallTex: THREE.CanvasTexture;
  private wallCanvas = document.createElement('canvas');
  private wall: THREE.Mesh;
  private tableTop = basic('#000');
  private tableLine = basic('#000');
  private tableLip = basic('#000');
  private tableEdge = basic('#000');
  private tableUnder = basic('#000');
  private shadowMat: THREE.MeshBasicMaterial;
  private shadow: THREE.Mesh;

  // Vaso
  // Solo la pared de atrás: tiñe lo que se ve por encima del líquido, nunca el líquido.
  private glassMat = basic('#fff', { transparent: true, opacity: 0.13, side: THREE.BackSide, depthWrite: false });
  private glass = new THREE.Mesh(undefined, this.glassMat);
  // Reflejos: el ancho y el fino de la izquierda, y el de la derecha (con su opacidad cada uno).
  private glassHiMats = [0.6, 0.55, 0.4].map(o => basic('#fff', { transparent: true, opacity: o, depthWrite: false }));
  private glassHi = this.glassHiMats.map(m => new THREE.Mesh(undefined, m));
  /** Franjas de pared en los laterales (la izquierda, más marcada). */
  private wallBandMats = [0.28, 0.18].map(o => basic('#fff', { transparent: true, opacity: o, depthWrite: false }));
  private wallBands = this.wallBandMats.map(m => new THREE.Mesh(undefined, m));
  /** Culo de cristal grueso y su brillo curvo delante. */
  private baseMat = basic('#fff', { transparent: true, depthWrite: false });
  private base = new THREE.Mesh(undefined, this.baseMat);
  private baseHiMat = basic('#fff', { transparent: true, opacity: 0.6, depthWrite: false });
  private baseHi = new THREE.Mesh(undefined, this.baseHiMat);
  private glassLine = new THREE.Mesh(undefined, this.inkBasic);
  private rimInkMat = basic('#000', { depthWrite: false });
  private rimInk = new THREE.Mesh(undefined, this.rimInkMat);
  private rimMat = basic('#fff');
  private rim = new THREE.Mesh(undefined, this.rimMat);

  // Líquido
  private liquidMat = toon('#000', '#000');
  private foamMat = toon('#000', '#000');
  private surfaceMat = basic('#000', { side: THREE.DoubleSide });
  private lineMat = basic('#000', { side: THREE.DoubleSide });
  private glossMat = basic('#000', { transparent: true, opacity: 0.7 });
  /** Brillo elíptico de la superficie. */
  private surfHiMat = basic('#000', { transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
  private surfHi = new THREE.Mesh(new THREE.CircleGeometry(1, 24), this.surfHiMat);
  private foamDotMat = basic('#000', { side: THREE.DoubleSide });
  private bubbleMat = basic('#000', { transparent: true, opacity: 0.8 });
  private liquidBody = new THREE.Mesh(undefined, this.liquidMat);
  private liquidGloss = new THREE.Mesh(undefined, this.glossMat);
  private foamBody = new THREE.Mesh(undefined, this.foamMat);
  private surface: THREE.Mesh;
  private surfaceRho: Float32Array;
  private contact = new THREE.Mesh(undefined, this.lineMat);
  private domeLine = new THREE.Mesh(undefined, this.inkBasic);
  private foamDots: THREE.Mesh[] = [];
  private bubbles: THREE.InstancedMesh;

  // Lo que cae
  private drops: THREE.InstancedMesh;
  private dropsInk: THREE.InstancedMesh;
  private dropsHi: THREE.InstancedMesh;
  private stream: THREE.InstancedMesh;
  private streamInk: THREE.InstancedMesh;
  private streamHi: THREE.InstancedMesh;
  private bits: THREE.InstancedMesh;     // gotitas que saltan
  private bitsInk: THREE.InstancedMesh;
  private ripples: THREE.Mesh[] = [];
  private rippleMats: THREE.MeshBasicMaterial[] = [];
  private splashes: Splash[] = [];
  private prevDrops = new Set<Parcel>();

  // Desborde
  private rivers: THREE.Mesh[] = [];
  private riversInk: THREE.Mesh[] = [];
  private puddleMat = basic('#000');
  private puddle = new THREE.Mesh(undefined, this.puddleMat);
  private puddleInk = new THREE.Mesh(undefined, this.inkBasic);
  private puddleHi = new THREE.Mesh(undefined, this.lineMat);
  /** Brillo fino en dos regueros (el lateral izquierdo y el de delante a la izquierda). */
  private riversHi = [new THREE.Mesh(undefined, this.lineMat), new THREE.Mesh(undefined, this.lineMat)];
  private waveMat = basic('#fff', { transparent: true, side: THREE.DoubleSide, depthWrite: false });
  private wave = new THREE.Mesh(undefined, this.waveMat);
  /** Viñeta: una segunda pasada encima de todo, con su cámara. */
  private vignetteMat: THREE.MeshBasicMaterial;
  private vignetteScene = new THREE.Scene();

  // Grifo
  private metal = toon('#000', '#000', 0.2);
  private metalHi = basic('#000');
  private knob = toon('#000', '#000', 0.2);
  private lever = new THREE.Group();
  private leverAngle = 0;
  private faucet = new THREE.Group();
  /** Con canicas o monedas, una tolva en lugar del grifo. */
  private hopper = new THREE.Group();

  // Canicas, monedas, dados y arena: color por pieza (instanceColor) sobre un toon blanco/gris.
  private pieceMat = toon('#ffffff', '#b4b4b4', 0.3);
  private piezas = new Piezas3D(this.pieceMat, this.ink.tiny);
  /** Aro que marca dónde va a caer lo que eches (v0.19.0). */
  private aimRingMat = basic('#fff', { transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
  private aimRing = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.1, 32), this.aimRingMat);
  /** La mesa y sus líneas: con el vaso movido, se desplazan con la cámara (el vaso no se mueve de sitio). */
  private table: { mesh: THREE.Object3D; z: number }[] = [];
  /** «Ver en 3D»: giro de lo de dentro e inclinación de la cámara que ha puesto el dedo, o null. */
  private libre: { yaw: number; tilt: number } | null = null;
  private tilt = TILT;
  private view = { x: 0, z: 0 };
  /** Lo que gira con «Ver en 3D» además de las piezas: el agujero, las burbujas, la espuma y el desborde. */
  private giro = new THREE.Group();
  /** Desde dónde salió cada gota o tramo de chorro: si se mueve el vaso, lo que ya cae no se mueve con el grifo. */
  private origen = new WeakMap<Parcel, { x: number; z: number }>();
  private camBase = { d: 10, yc: 1 };
  private meneoDesde = -10;
  private outRing: THREE.Mesh;
  private outRingMat = basic('#e8735f');

  /** Esmerilado (v0.16.0): la funda de escarcha, solo la cara de delante (por la boca se ve nítido). */
  private frostMat = new THREE.ShaderMaterial({
    uniforms: {
      uBlur: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) },
      uCristal: { value: new THREE.Color('#fff') }, uTint: { value: 0 }, uStrength: { value: 0 },
      uSpotOpacity: { value: 0 }, uGH: { value: H }, uRad: { value: R },
      uSpots: { value: Array.from({ length: MAX_SPOTS }, () => new THREE.Vector4()) },
    },
    vertexShader: VS_FROST,
    fragmentShader: FS_FROST,
    side: THREE.FrontSide,
    transparent: true,
    depthWrite: false,
  });
  private frost = new THREE.Mesh(new THREE.BufferGeometry(), this.frostMat);
  /** El desenfoque: la escena sin la funda a poca resolución y dos pasadas por repetición. */
  private blurRT = [0, 1, 2].map(() => {
    const rt = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    return rt;
  });
  private blurMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: null as THREE.Texture | null }, uDir: { value: new THREE.Vector2() }, uSigma: { value: 1 } },
    vertexShader: VS_QUAD,
    fragmentShader: FS_BLUR,
    depthTest: false,
    depthWrite: false,
  });
  private blurScene = new THREE.Scene();
  private blurCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** Vaso con fuga: el agujero (un disco de tinta en el cristal) y el chorrito que sale. */
  private holeMat = basic('#000', { side: THREE.DoubleSide });
  private hole = new THREE.Mesh(new THREE.CircleGeometry(0.07, 18), this.holeMat);
  private leakMat = basic('#4FA9E6');
  private leakStream = new THREE.Mesh(new THREE.BufferGeometry(), this.leakMat);
  private limitRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.01, 6, SEGMENTS), basic('#e8735f'));

  private vessel: Vessel | null = null;
  private liquidId: LiquidId | null = null;
  private lastGlass: unknown = null;
  private lastLiquid = -1;
  private lastFoamTop = -1;
  private lastSurfR = -1;
  private lastDome = -1;
  private overflowSince: number | null = null;
  private tmp = new THREE.Object3D();
  private wallKey = '';

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const { scene } = this;

    // Pared: un plano con el dibujo pintado (se repinta al cambiar de tamaño o de tema).
    this.wallTex = new THREE.CanvasTexture(this.wallCanvas);
    this.wallTex.colorSpace = THREE.SRGBColorSpace;
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), basic('#fff', { map: this.wallTex }));
    this.wall.position.z = WALL_Z;

    // Mesa: tablero con dos líneas de tabla, listón en el borde, canto y lo de debajo.
    const flat = (w: number, d: number, mat: THREE.Material, z: number, y = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, y, z);
      return m;
    };
    const depth = TABLE_FRONT - WALL_Z;
    // La mesa queda a −BASE para hacer sitio al culo grueso del vaso (v0.16.0).
    const top = flat(60, depth, this.tableTop, (TABLE_FRONT + WALL_Z) / 2, -BASE);
    const lines = [-0.85, 0.47].map(z => flat(60, 0.11, this.tableLine, z, -BASE + 0.001));
    const lip = flat(60, 0.13, this.tableLip, TABLE_FRONT - 0.065, -BASE + 0.001);
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(60, 0.28), this.tableEdge);
    edge.position.set(0, -BASE - 0.14, TABLE_FRONT);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(60, 20), this.tableUnder);
    under.position.set(0, -BASE - 10.28, TABLE_FRONT);
    this.shadowMat = basic('#000', { map: radialTexture(), transparent: true, opacity: 0.35, depthWrite: false });
    this.shadow = flat(2, 2, this.shadowMat, 0, -BASE + 0.002);
    this.shadow.renderOrder = 1;
    scene.add(this.wall, top, ...lines, lip, edge, under, this.shadow);
    this.table = [top, ...lines, lip, edge, under].map(mesh => ({ mesh, z: mesh.position.z }));

    this.buildFaucet();

    this.aimRing.rotation.x = -Math.PI / 2;
    this.aimRing.renderOrder = 7;
    scene.add(this.piezas.grupo, this.aimRing);
    this.outRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 40), this.outRingMat);
    this.outRing.visible = false;
    this.outRing.renderOrder = 6;
    (this.outRing.material as THREE.Material).depthTest = false;
    scene.add(this.outRing);

    // Superficie: disco de radio 1 con anillos, que se deforma en cada frame (ondas y cúpula).
    const rings: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) rings.push(new THREE.Vector2(i / 14, 0));
    const surf = new THREE.LatheGeometry(rings.reverse(), SEGMENTS);
    const pos = surf.attributes.position;
    this.surfaceRho = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) this.surfaceRho[i] = Math.hypot(pos.getX(i), pos.getZ(i));
    this.surface = new THREE.Mesh(surf, this.surfaceMat);

    const dotGeo = ringGeometry(1, 0.32);
    for (let i = 0; i < 5; i++) {
      const d = new THREE.Mesh(dotGeo, this.foamDotMat);
      d.rotation.x = -Math.PI / 2;
      this.foamDots.push(d);
    }
    this.bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), this.bubbleMat, N_BUBBLES);

    // Gotas en lágrima, chorro en tramos de cilindro y gotitas: cada una con su contorno.
    const tear = tearGeometry();
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    const ball = new THREE.SphereGeometry(1, 10, 8);
    this.drops = new THREE.InstancedMesh(tear, this.liquidMat, MAX_DROPS);
    this.dropsInk = new THREE.InstancedMesh(tear, this.ink.drop, MAX_DROPS);
    this.dropsHi = new THREE.InstancedMesh(ball, this.lineMat, MAX_DROPS);
    this.stream = new THREE.InstancedMesh(cyl, this.liquidMat, MAX_STREAM);
    this.streamInk = new THREE.InstancedMesh(cyl, this.ink.stream, MAX_STREAM);
    this.streamHi = new THREE.InstancedMesh(cyl, this.lineMat, MAX_STREAM);
    this.bits = new THREE.InstancedMesh(ball, this.liquidMat, MAX_SPLASH * 3 + 6 + CORONA_N);
    this.bitsInk = new THREE.InstancedMesh(ball, this.ink.tiny, MAX_SPLASH * 3 + 6 + CORONA_N);
    for (const m of [this.drops, this.dropsInk, this.dropsHi, this.stream, this.streamInk, this.streamHi, this.bits, this.bitsInk, this.bubbles]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Su volumen de recorte se calcula una vez y, si fue con 0 instancias, no se pintarían nunca.
      m.frustumCulled = false;
      m.count = 0;
    }
    for (let i = 0; i < MAX_SPLASH + 2; i++) {
      const mat = basic('#fff', { transparent: true, side: THREE.DoubleSide, depthWrite: false });
      const r = new THREE.Mesh(undefined, mat);
      r.rotation.x = -Math.PI / 2;
      r.visible = false;
      this.rippleMats.push(mat);
      this.ripples.push(r);
    }

    // Regueros del desborde: dos por los lados y dos por delante.
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(undefined, this.liquidMat);
      const ink = new THREE.Mesh(undefined, this.ink.river);
      r.visible = ink.visible = false;
      this.rivers.push(r);
      this.riversInk.push(ink);
    }
    for (const m of [this.puddle, this.puddleInk, this.puddleHi]) m.rotation.x = -Math.PI / 2;
    this.puddleInk.position.y = -BASE + 0.003;
    this.puddle.position.y = -BASE + 0.004;
    this.puddleHi.position.y = -BASE + 0.005;
    for (const m of this.riversHi) m.visible = false;
    this.wave.rotation.x = -Math.PI / 2;
    this.wave.visible = false;
    this.surfHi.rotation.x = -Math.PI / 2;
    this.surfHi.visible = false;
    // Viñeta: plano de 2×2 delante de una cámara ortográfica, con una textura radial.
    this.vignetteMat = basic('#000', { map: vignetteTexture(), transparent: true, depthTest: false, depthWrite: false });
    this.vignetteScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.vignetteMat));
    this.renderer.autoClear = false;

    this.limitRing.rotation.x = Math.PI / 2;
    this.frost.visible = false;
    this.frost.renderOrder = 2.5;
    this.blurScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMat));
    // El cristal y sus brillos, después de lo opaco; la tinta del aro, antes que el aro.
    this.glass.renderOrder = 2;
    for (const g of [...this.glassHi, ...this.wallBands, this.baseHi]) g.renderOrder = 3;
    this.base.renderOrder = 2;
    this.rimInk.renderOrder = 4;
    this.rim.renderOrder = 5;

    scene.add(this.liquidBody, this.liquidGloss, this.foamBody, this.surface, this.contact, this.domeLine,
      this.drops, this.dropsInk, this.dropsHi, this.stream, this.streamInk,
      this.streamHi, this.bits, this.bitsInk, ...this.ripples, this.giro, this.wave, this.surfHi, this.base, this.baseHi,
      ...this.wallBands, this.glass, ...this.glassHi, this.glassLine,
      this.rimInk, this.rim, this.limitRing, this.frost);
    this.giro.add(...this.foamDots, this.bubbles, ...this.rivers, ...this.riversInk, ...this.riversHi,
      this.puddleInk, this.puddle, this.puddleHi, this.hole, this.leakStream);
    this.setTema('noche');
  }

  /** Grifo: tubo que entra por la derecha, codo y caño hacia abajo; llave de palanca encima. */
  private buildFaucet() {
    const r = 8.5 * PX;
    const elbow = 0.27;
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(new THREE.LineCurve3(new THREE.Vector3(4, PIPE_Y, 0), new THREE.Vector3(elbow, PIPE_Y, 0)));
    path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(elbow, PIPE_Y, 0), new THREE.Vector3(0, PIPE_Y, 0), new THREE.Vector3(0, PIPE_Y - elbow, 0)));
    path.add(new THREE.LineCurve3(new THREE.Vector3(0, PIPE_Y - elbow, 0), new THREE.Vector3(0, SPOUT_Y + 0.12, 0)));
    const pipeGeo = new THREE.TubeGeometry(path, 80, r, 16, false);
    const pipe = new THREE.Mesh(pipeGeo, this.metal);
    const pipeInk = new THREE.Mesh(pipeGeo, this.ink.faucet);
    // Brillo: una línea fina por encima y a la izquierda del tubo.
    const hiPath = new THREE.CurvePath<THREE.Vector3>();
    const o = r * 0.55;
    hiPath.add(new THREE.LineCurve3(new THREE.Vector3(4, PIPE_Y + o, o), new THREE.Vector3(elbow, PIPE_Y + o, o)));
    hiPath.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(elbow, PIPE_Y + o, o), new THREE.Vector3(-o, PIPE_Y + o, o), new THREE.Vector3(-o, PIPE_Y - elbow, o)));
    const pipeHi = new THREE.Mesh(new THREE.TubeGeometry(hiPath, 60, 2 * PX, 6, false), this.metalHi);

    // Boquilla
    const nozzleGeo = new THREE.CylinderGeometry(14 * PX, 14 * PX, 20 * PX, 20);
    const nozzle = new THREE.Mesh(nozzleGeo, this.metal);
    nozzle.position.y = SPOUT_Y + 10 * PX;
    const nozzleInk = new THREE.Mesh(nozzleGeo, this.ink.faucet);
    nozzleInk.position.copy(nozzle.position);
    const nozzleHi = new THREE.Mesh(new THREE.BoxGeometry(5 * PX, 12 * PX, 2 * PX), this.metalHi);
    nozzleHi.position.set(-7 * PX, SPOUT_Y + 11 * PX, 13 * PX);

    // Llave: pie sobre el tubo, eje y palanca con pomo. Gira según el caudal (draw).
    const px = 95 * PX, py = PIPE_Y + 25 * PX;
    const postGeo = new THREE.BoxGeometry(16 * PX, 20 * PX, 16 * PX);
    const post = new THREE.Mesh(postGeo, this.metal);
    post.position.set(px, PIPE_Y + 12 * PX, 0);
    const postInk = new THREE.Mesh(postGeo, this.ink.faucet);
    postInk.position.copy(post.position);
    const hubGeo = new THREE.SphereGeometry(10 * PX, 16, 12);
    const hub = new THREE.Mesh(hubGeo, this.metal);
    const hubInk = new THREE.Mesh(hubGeo, this.ink.faucet);
    // Palanca acortada (v0.16.0, UB-07): con 28 px y el pomo a 42, a tope (65°) se salía por arriba.
    const barGeo = new THREE.CapsuleGeometry(6 * PX, 20 * PX, 4, 12);
    barGeo.rotateZ(Math.PI / 2);
    barGeo.translate(16 * PX, 0, 0);
    const bar = new THREE.Mesh(barGeo, this.metal);
    const barInk = new THREE.Mesh(barGeo, this.ink.faucet);
    const knobGeo = new THREE.SphereGeometry(11 * PX, 16, 12);
    knobGeo.translate(34 * PX, 0, 0);
    const knob = new THREE.Mesh(knobGeo, this.knob);
    const knobInk = new THREE.Mesh(knobGeo, this.ink.faucet);
    const knobHi = new THREE.Mesh(new THREE.SphereGeometry(3.5 * PX, 8, 6), basic('#fff', { transparent: true, opacity: 0.6 }));
    knobHi.position.set(31 * PX, 3 * PX, 9 * PX);
    this.lever.position.set(px, py, 0);
    this.lever.add(bar, barInk, knob, knobInk, knobHi, hub, hubInk);

    this.faucet.add(pipe, pipeInk, pipeHi, nozzle, nozzleInk, nozzleHi, post, postInk, this.lever);

    // Tolva: un tubo ancho y abierto que acaba a la altura de la boca del grifo.
    const tubeGeo = new THREE.CylinderGeometry(0.26, 0.2, 0.75, 28, 1, true);
    const tube = new THREE.Mesh(tubeGeo, this.metal);
    const tubeInk = new THREE.Mesh(tubeGeo, this.ink.faucet);
    const tubeIn = new THREE.Mesh(tubeGeo, basic('#000', { side: THREE.BackSide }));
    tubeIn.userData.oscuro = true;
    const tubeHi = new THREE.Mesh(new THREE.BoxGeometry(5 * PX, 0.5, 2 * PX), this.metalHi);
    tubeHi.position.set(-0.13, 0.02, 0.22);
    for (const m of [tube, tubeInk, tubeIn]) m.position.y = 0;
    this.hopper.add(tubeIn, tube, tubeInk, tubeHi);
    this.hopper.position.y = SPOUT_Y + 0.375;
    this.hopper.visible = false;
    this.scene.add(this.faucet, this.hopper);
  }

  setTema(id: TemaId) {
    this.temaId = id;
    const c = this.tema = TEMAS[id].escena;
    for (const m of Object.values(this.ink)) m.uniforms.uColor.value.set(c.tinta);
    this.inkBasic.color.set(c.tinta);
    this.rimInkMat.color.set(c.tinta);
    this.glassMat.color.set(c.cristal);
    this.glassMat.opacity = c.cristalOpacidad;
    for (const m of this.wallBandMats) m.color.set(c.cristal);
    this.baseMat.color.set(c.cristal);
    this.baseMat.opacity = Math.min(1, c.cristalOpacidad * 2.2);
    this.baseHiMat.color.set(c.aro);
    this.holeMat.color.set(c.tinta);
    this.vignetteMat.color.set(c.vineta);
    this.vignetteMat.opacity = c.vinetaOpacidad;
    this.frostMat.uniforms.uCristal.value.set(c.cristal);
    this.rimMat.color.set(c.aro);
    this.tableTop.color.set(c.tablero);
    this.tableLine.color.set(c.tableroLinea);
    this.tableLip.color.set(c.liston);
    this.tableEdge.color.set(c.canto);
    this.tableUnder.color.set(c.debajo);
    this.shadowMat.color.set(c.sombra);
    setToon(this.metal, c.metal, new THREE.Color(c.metal).multiplyScalar(0.78).getStyle());
    this.metalHi.color.set(c.metalBrillo);
    setToon(this.knob, c.pomo, new THREE.Color(c.pomo).multiplyScalar(0.75).getStyle());
    this.scene.background = new THREE.Color(c.debajo);
    this.hopper.traverse(o => {
      if (o.userData.oscuro) ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(c.tinta);
    });
    this.outRingMat.color.set(TEMAS[id].ui.peligro);
    this.aimRingMat.color.set(id === 'noche' ? c.aro : TEMAS[id].ui.acento);
    this.wallKey = '';
  }

  private fit() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false);
      const cam = this.camera;
      cam.aspect = w / h;
      // El vaso recto ocupa ~44 % del ancho y su borde queda a ~36 % del alto; si la pantalla es
      // muy apaisada, manda el alto (el vaso entero tiene que caber).
      const halfT = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      let visH = (2 * R * GLASS / 0.44) / cam.aspect;
      visH = Math.max(visH, H / 0.5);
      const d = visH / 2 / halfT;
      const yc = H - (0.5 - 0.36) * visH;
      this.camBase = { d, yc };
      this.placeCamera(TILT, 0, 0);
      cam.updateProjectionMatrix();
      this.wallKey = '';
    }
    const key = `${w}x${h}:${this.temaId}`;
    if (key !== this.wallKey) {
      this.wallKey = key;
      this.paintWall();
    }
  }

  /** Cámara a `tilt` de inclinación. El vaso movido se dibuja al revés: él se queda en su sitio y se
   * mueven la cámara, la pared, la mesa y la tolva. */
  private placeCamera(tilt: number, x: number, z: number) {
    const { d, yc } = this.camBase, cam = this.camera;
    // Mirando desde arriba, el centro baja hacia la mitad del vaso para que no se salga por abajo.
    const k = Math.min(1, Math.max(0, (tilt - TILT_PLAY) / (TILT_MAX - TILT_PLAY)));
    // Jugando sube un poco: a chorro, el pomo del grifo se salía por arriba (como el UB-07).
    const sube = 0.09 * Math.min(1, Math.max(0, (tilt - TILT) / (TILT_PLAY - TILT)));
    const y = yc + sube + (1.1 - yc - sube) * k;
    cam.position.set(x, y + d * Math.sin(tilt), z + d * Math.cos(tilt));
    cam.lookAt(x, y, z);
    this.wall.position.x = x;
    this.wall.position.z = WALL_Z + z;
    for (const t of this.table) { t.mesh.position.x = x; t.mesh.position.z = t.z + z; }
    for (const g of [this.hopper, this.faucet]) { g.position.x = x; g.position.z = z; }
  }

  /** «Ver en 3D»: con true, el dedo manda en el giro; con false, vuelve a la vista de jugar. */
  verLibre(si: boolean) {
    this.libre = si ? { yaw: 0.5, tilt: 0.5 } : null;
  }

  /** El vaso se menea a los lados y vuelve a su sitio: enseña que se puede mover. Solo es dibujo, no cambia dónde cae. */
  menear() { this.meneoDesde = performance.now() / 1000; }

  /** Gira lo de dentro (dx) e inclina la cámara (dy), en radianes. */
  girar(dx: number, dy: number) {
    if (!this.libre) return;
    this.libre.yaw += dx;
    this.libre.tilt = Math.min(TILT_MAX, Math.max(TILT, this.libre.tilt + dy));
  }

  /** Cuántos px del motor de las piezas son un px de pantalla, para arrastrar el vaso con el dedo. */
  get pxPorPixel(): number {
    const alto = 2 * this.camBase.d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return alto / Math.max(1, this.canvas.clientHeight) / SOLID_K;
  }

  /** Pinta la pared a la medida de lo que se ve: ladrillo y estantes (noche) o azulejo (día). */
  private paintWall() {
    const cam = this.camera;
    const dist = cam.position.z - WALL_Z;
    const halfT = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const visH = 2 * dist * halfT * 1.25, visW = visH * cam.aspect;
    const cy = cam.position.y - dist * Math.tan(TILT) * 1.05;
    this.wall.scale.set(visW, visH, 1);
    this.wall.position.y = cy;

    const scale = Math.min(160, 2048 / visW, 2048 / visH);
    const cv = this.wallCanvas;
    cv.width = Math.round(visW * scale);
    cv.height = Math.round(visH * scale);
    const ctx = cv.getContext('2d')!;
    const x0 = -visW / 2, y1 = cy + visH / 2;
    // Se dibuja en unidades de la escena (y hacia arriba).
    ctx.setTransform(scale, 0, 0, -scale, -x0 * scale, y1 * scale);
    const c = this.tema;
    // Lo que se ve de la pared en el plano del vaso, para colocar los adornos en los lados.
    const seenW = visW / 1.25 / 1.05, left = -seenW / 2;
    const fx = (f: number) => left + f * seenW;
    const top = cy + visH / 2.5;

    ctx.fillStyle = c.pared;
    ctx.fillRect(x0, cy - visH / 2, visW, visH);
    ctx.fillStyle = c.luz;
    if (this.temaId === 'noche') {
      // Halo de la lámpara detrás del vaso, a media altura (v0.16.0; antes, arriba a la izquierda).
      for (const [r, o] of [[0.6, 0.16], [0.36, 0.18]]) {
        ctx.globalAlpha = o;
        ctx.beginPath();
        ctx.arc(0, H / 2, r * seenW, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.globalAlpha = 0.25;
      for (const r of [0.62, 0.33]) {
        ctx.beginPath();
        ctx.arc(fx(0.2), top - 0.2, r * seenW, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.025;

    if (this.temaId === 'noche') {
      // Ladrillo con juntas alternas.
      ctx.strokeStyle = c.paredLinea;
      const bh = 0.27, bw = 0.54;
      ctx.beginPath();
      for (let r = 0, y = 0; y < y1; r++, y += bh) {
        ctx.moveTo(x0, y); ctx.lineTo(-x0, y);
        for (let x = x0 - (r % 2 ? bw / 2 : 0); x < -x0; x += bw) { ctx.moveTo(x, y); ctx.lineTo(x, y + bh); }
      }
      ctx.stroke();
      // Estantes con botellas, lejos del borde del vaso.
      const shelfY = 1.3;
      ctx.fillStyle = c.decoClaro;
      ctx.fillRect(x0, shelfY - 0.1, fx(0.25) - x0, 0.1);
      ctx.fillRect(fx(0.75), shelfY - 0.1, -x0 - fx(0.75), 0.1);
      let nb = 0;
      const bottle = (f: number, w: number, h: number) => {
        ctx.fillStyle = c.botellas[nb++ % c.botellas.length];
        const x = fx(f), b = shelfY;
        ctx.beginPath();
        ctx.moveTo(x, b);
        ctx.lineTo(x, b + h * 0.58);
        ctx.quadraticCurveTo(x, b + h * 0.76, x + w * 0.34, b + h * 0.8);
        ctx.lineTo(x + w * 0.34, b + h);
        ctx.lineTo(x + w * 0.66, b + h);
        ctx.lineTo(x + w * 0.66, b + h * 0.8);
        ctx.quadraticCurveTo(x + w, b + h * 0.76, x + w, b + h * 0.58);
        ctx.lineTo(x + w, b);
        ctx.fill();
      };
      bottle(0.026, 0.22, 0.78); bottle(0.097, 0.26, 0.64); bottle(0.18, 0.2, 0.86);
      bottle(0.77, 0.24, 0.7); bottle(0.846, 0.2, 0.9); bottle(0.918, 0.26, 0.6);
    } else {
      // Luz de la ventana en diagonal y azulejo en la mitad de abajo, con su listón.
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 0.55;
      const sx = seenW / 390, sy = 0.0105;
      const poly = (pts: number[][]) => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(left + x * sx, top - y * sy) : ctx.moveTo(left + x * sx, top - y * sy)));
        ctx.fill();
      };
      poly([[24, -40], [160, -40], [70, 200], [-66, 200]]);
      poly([[180, -40], [216, -40], [126, 200], [90, 200]]);
      ctx.globalAlpha = 1;
      const tileTop = 1.85;
      ctx.fillStyle = c.deco;
      ctx.fillRect(x0, 0, visW, tileTop);
      ctx.fillStyle = c.decoClaro;
      ctx.fillRect(x0, tileTop, visW, 0.09);
      ctx.strokeStyle = c.paredLinea;
      ctx.beginPath();
      for (let y = tileTop; y > 0; y -= 0.31) { ctx.moveTo(x0, y); ctx.lineTo(-x0, y); }
      for (let x = 0.15; x < -x0; x += 0.31) { ctx.moveTo(x, 0); ctx.lineTo(x, tileTop); ctx.moveTo(-x, 0); ctx.lineTo(-x, tileTop); }
      ctx.stroke();
    }
    this.wallTex.needsUpdate = true;
  }

  private setVessel(v: Vessel) {
    this.vessel = v;
    GH = H * v.height;
    // El cristal baja hasta −BASE: debajo del líquido, el culo grueso.
    const r0 = R * v.radius(0) * GLASS;
    const pts = [new THREE.Vector2(0, -BASE), new THREE.Vector2(r0, -BASE), ...profile(v, 0, 1, GLASS)];
    this.glass.geometry.dispose();
    this.glass.geometry = new THREE.LatheGeometry(pts, SEGMENTS);
    this.base.geometry.dispose();
    this.base.geometry = new THREE.LatheGeometry([new THREE.Vector2(0, -BASE), new THREE.Vector2(r0, -BASE), new THREE.Vector2(r0, 0), new THREE.Vector2(0, 0)], SEGMENTS);
    // El brillo curvo del culo: un arco de ≈120° por delante, a media altura.
    const arco: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = THREE.MathUtils.degToRad(-60 + 120 * i / 16);
      arco.push(new THREE.Vector3(Math.sin(a) * (r0 + 0.004), -BASE / 2, Math.cos(a) * (r0 + 0.004)));
    }
    this.baseHi.geometry.dispose();
    this.baseHi.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arco), 32, 1.5 * PX, 6, false);
    // Brillos del cristal: franja ancha y otra fina a la izquierda, y una fina a la derecha.
    const hi: [number, number, number, number][] = [[0.1, 0.9, -0.78, -0.62], [0.28, 0.8, 0.66, 0.73], [0.12, 0.82, -0.58, -0.54]];
    hi.forEach(([h0, h1, s0, s1], i) => {
      this.glassHi[i].geometry.dispose();
      this.glassHi[i].geometry = band(v, h0, h1, s0, s1, GLASS + 0.004);
    });
    // La pared: dos franjas de toda la altura en los laterales.
    ([[-0.99, -0.93], [0.93, 0.99]] as const).forEach(([s0, s1], i) => {
      this.wallBands[i].geometry.dispose();
      this.wallBands[i].geometry = band(v, 0, 1, s0, s1, GLASS + 0.004);
    });

    // Contorno del cristal: la silueta (lados y el arco delantero del fondo) como un tubo.
    const sil: THREE.Vector3[] = [];
    const rr = (h: number) => R * v.radius(h) * GLASS;
    for (let i = 40; i >= 0; i--) sil.push(new THREE.Vector3(-rr(i / 40), GH * i / 40, 0));
    sil.push(new THREE.Vector3(-r0, -BASE, 0));
    for (let i = 1; i < 24; i++) {
      const a = Math.PI * (1 - i / 24);
      sil.push(new THREE.Vector3(Math.cos(a) * r0, -BASE, Math.sin(a) * r0));
    }
    sil.push(new THREE.Vector3(r0, -BASE, 0));
    for (let i = 0; i <= 40; i++) sil.push(new THREE.Vector3(rr(i / 40), GH * i / 40, 0));
    this.glassLine.geometry.dispose();
    this.glassLine.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sil, false, 'centripetal'), 220, 1.75 * PX, 6, false);

    // Aro del borde: blanco cálido sobre tinta más gruesa.
    const rRim = rr(1);
    this.rimInk.geometry.dispose();
    this.rimInk.geometry = new THREE.TorusGeometry(rRim, 4.8 * PX, 8, SEGMENTS * 2);
    this.rim.geometry.dispose();
    this.rim.geometry = new THREE.TorusGeometry(rRim, 2.3 * PX, 8, SEGMENTS * 2);
    for (const m of [this.rimInk, this.rim]) {
      m.rotation.x = Math.PI / 2;
      m.position.y = GH;
    }

    // Esmerilado: la funda de escarcha, torneada con el perfil del cristal (también el culo), y los
    // brillos más suaves (los tres en la misma proporción que el 0,55 → 0,3 de la maqueta).
    [0.6, 0.55, 0.4].forEach((o, i) => { this.glassHiMats[i].opacity = o * (v.frosted ? 0.3 / 0.55 : 1); });
    if (v.frosted) {
      const funda = profile(v, 0, 1, GLASS + 0.002);
      funda.unshift(new THREE.Vector2(funda[0].x, -BASE));
      this.frost.geometry.dispose();
      this.frost.geometry = new THREE.LatheGeometry(funda, SEGMENTS);
      this.frostMat.uniforms.uGH.value = GH;
      this.frostMat.uniforms.uRad.value = R * v.radius(0.5) * (GLASS + 0.002);
    }

    // Agujero del vaso con fuga, girado hacia la derecha para que se vea de frente a medias.
    this.hole.visible = v.leaks;
    this.leakStream.visible = false;
    if (v.leaks) {
      const fi = HOLE_ANGLE, h = config.leak.height;
      const n = new THREE.Vector3(Math.sin(fi), 0, Math.cos(fi));
      const p = n.clone().multiplyScalar(R * v.radius(h) * GLASS + 0.004).setY(GH * h);
      this.hole.position.copy(p);
      this.hole.lookAt(p.clone().add(n));
      const fin = p.clone().add(n.clone().multiplyScalar(0.5)).setY(-BASE);
      const curva = new THREE.QuadraticBezierCurve3(p, p.clone().add(n.clone().multiplyScalar(0.3)), fin);
      this.leakStream.geometry.dispose();
      this.leakStream.geometry = new THREE.TubeGeometry(curva, 20, 2.4 * PX, 6, false);
    }

    const sr = R * v.radius(0) * 1.25 + 0.16;
    this.shadow.scale.set(sr, sr * 0.75, 1);
    this.lastLiquid = this.lastFoamTop = this.lastSurfR = this.lastDome = -1;
  }

  /** Las piezas o la arena y el aro de la que se ha salido. */
  private drawPile(game: Game, now: number) {
    const pile = game.pile;
    this.piezas.draw(pile as HeapView | null, game.glass.vessel, now);
    this.piezas.grupo.rotation.y = this.libre?.yaw ?? 0;
    const out = pile?.out;
    this.outRing.visible = !!out && !this.libre;
    if (out) {
      this.outRing.position.set(out.x * SOLID_K, out.y * SOLID_K, out.z * SOLID_K);
      this.outRing.lookAt(this.camera.position);
      this.outRing.scale.setScalar(((out.kind === 'canicas' || out.kind === 'arena' ? out.w : out.w / 2) + 7) * SOLID_K);
    }
  }

  private setLiquid(id: LiquidId) {
    this.liquidId = id;
    const l = LIQUIDOS[id];
    setToon(this.liquidMat, l.cuerpo, l.sombra);
    setToon(this.foamMat, l.espuma ?? l.superficie, l.espumaSombra ?? l.superficie);
    this.lineMat.color.set(l.linea);
    this.surfHiMat.color.set(l.linea);
    this.glossMat.color.set(l.reflejo);
    this.puddleMat.color.set(l.cuerpo);
    this.leakMat.color.set(l.cuerpo);
    this.foamDotMat.color.set(l.espumaSombra ?? l.linea);
    this.bubbleMat.color.set(l.burbujas ?? l.linea);
    for (const m of this.rippleMats) m.color.set(l.linea);
  }

  /** Cuerpo torneado del líquido (o de la espuma) entre dos alturas. */
  private lathe(mesh: THREE.Mesh, h0: number, h1: number, closeBottom: boolean) {
    mesh.geometry.dispose();
    if (h1 - h0 < 0.002) {
      mesh.visible = false;
      return;
    }
    const pts = profile(this.vessel!, h0, h1, LIQ_R, Math.max(2, Math.ceil((h1 - h0) * 40)));
    if (closeBottom) pts.unshift(new THREE.Vector2(0, GH * h0));
    mesh.geometry = new THREE.LatheGeometry(pts, SEGMENTS);
    mesh.visible = true;
  }

  private setInstance(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy = sx, sz = sx) {
    const m = this.tmp;
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.updateMatrix();
    mesh.setMatrixAt(i, m.matrix);
  }

  private setRipple(i: number, y: number, r: number, opacity: number, x: number, z: number) {
    const mesh = this.ripples[i];
    mesh.geometry.dispose();
    mesh.geometry = ringGeometry(r, 2.4 * PX);
    mesh.position.set(x, y + 0.004, z);
    this.rippleMats[i].opacity = opacity;
    mesh.visible = true;
  }

  /** Con `intro`, la pantalla de arranque: la cámara baja de siempre y sin el aro de dónde cae. */
  draw(game: Game, now: number, intro = false) {
    this.fit();
    const { glass, faucet } = game;
    // La vista va con suavidad hacia donde toca: cambia de turno (el vaso vuelve al centro) sin saltos.
    const aim = this.libre ? { x: 0, z: 0 } : { x: game.aimX * SOLID_K, z: game.aimZ * SOLID_K };
    // Dos vaivenes que se apagan; se corta en cuanto alguien echa o mira en 3D.
    const tm = (performance.now() / 1000 - this.meneoDesde) / MENEO_S;
    const menea = tm >= 0 && tm < 1 && !this.libre && !intro && game.phase === 'echando' && !game.pressing && !game.poured;
    if (menea) aim.x += Math.sin(tm * Math.PI * 4) * (1 - tm) * MENEO * Math.min(1, game.moveLimit * SOLID_K / MENEO);
    const tiltTo = this.libre?.tilt ?? (intro ? TILT : TILT_PLAY);
    if (Math.abs(tiltTo - this.tilt) > 0.001) this.lastDome = -1; // la silueta de la cúpula depende de la cámara
    this.tilt = intro ? TILT : this.tilt + (tiltTo - this.tilt) * 0.25;
    this.view.x += (aim.x - this.view.x) * 0.45;
    this.view.z += (aim.z - this.view.z) * 0.45;
    this.placeCamera(this.tilt, this.view.x, this.view.z);
    if (glass.vessel !== this.vessel) this.setVessel(glass.vessel);
    const solid = isSolid(game.contentId);
    const liquidId: LiquidId = isSolid(game.contentId) ? 'agua' : game.contentId;
    if (liquidId !== this.liquidId) this.setLiquid(liquidId);
    this.faucet.visible = !solid && !this.libre;
    this.giro.rotation.y = this.libre?.yaw ?? 0;
    this.hopper.visible = solid && !this.libre;
    this.drawPile(game, now);
    if (glass !== this.lastGlass) {
      this.lastGlass = glass;
      this.overflowSince = null;
      this.lastLiquid = this.lastFoamTop = this.lastSurfR = this.lastDome = -1;
      this.splashes = [];
      this.prevDrops.clear();
      const spots = this.frostMat.uniforms.uSpots.value as THREE.Vector4[];
      spots.forEach((m, i) => {
        const s = glass.spots[i];
        if (s) m.set(s.h, s.s, s.rh, s.rs); else m.set(0, 0, 0, 0);
      });
    }
    const v = this.vessel!;
    const l = LIQUIDOS[liquidId];

    // Alturas: líquido, espuma encima y, si pasa del borde, la cúpula del menisco.
    const top = glass.height;
    const liquidTop = Math.min(glass.liquidHeight, 1);
    const capped = Math.min(top, 1);
    const dome = Math.max(0, top - 1) * GH * MENISCO_VISIBLE;
    const hasFoam = capped - liquidTop >= 0.002;

    if (Math.abs(liquidTop - this.lastLiquid) > 0.001) {
      this.lastLiquid = liquidTop;
      this.lathe(this.liquidBody, 0, liquidTop, true);
      this.liquidGloss.geometry.dispose();
      const g0 = Math.min(0.03, liquidTop);
      this.liquidGloss.visible = liquidTop - g0 > 0.04;
      if (this.liquidGloss.visible) this.liquidGloss.geometry = band(v, g0, liquidTop - 0.01, -0.7, -0.56, LIQ_R + 0.005);
    }
    if (Math.abs(capped - this.lastFoamTop) > 0.001) {
      this.lastFoamTop = capped;
      this.lathe(this.foamBody, liquidTop, capped, false);
    }
    if (!hasFoam) this.foamBody.visible = false;

    // Superficie: ondas según lo que cae y cúpula si pasa del borde.
    const surf = this.surface;
    surf.visible = glass.total > 0.0005;
    this.surfaceMat.color.set(glass.foam > 0.002 || !l.espuma ? l.superficie : l.reflejo);
    const rTop = R * v.radius(capped) * LIQ_R;
    surf.scale.set(rTop, 1, rTop);
    surf.position.y = GH * capped;
    const amp = (0.003 + Math.min(0.02, faucet.flow * 0.18)) * (dome > 0 ? 0.3 : 1);
    const pos = surf.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const rho = this.surfaceRho[i];
      const wave = Math.sin(rho * 14 - now * 7) * amp * (1 - rho * 0.6);
      pos.setY(i, dome * (1 - rho * rho) + wave);
    }
    pos.needsUpdate = true;
    const surfaceY = GH * capped + dome;
    const ySurf = GH * capped;

    // Línea de contacto con el cristal (se oculta con la cúpula) y contorno de la cúpula.
    if (Math.abs(rTop - this.lastSurfR) > 0.002) {
      this.lastSurfR = rTop;
      this.contact.geometry.dispose();
      this.contact.geometry = ringGeometry(rTop - 1.2 * PX, 2.4 * PX);
      this.contact.rotation.x = -Math.PI / 2;
    }
    this.contact.position.y = ySurf + 0.004;
    this.contact.visible = surf.visible && dome < 0.004;
    if (Math.abs(dome - this.lastDome) > 0.002) {
      this.lastDome = dome;
      // Silueta de la cúpula vista desde la cámara (algo picada): donde el rayo la roza, que
      // queda por detrás del eje. Si la cúpula es baja, la silueta es el propio borde de atrás.
      const tanA = (this.camera.position.y - ySurf) / (this.camera.position.z - this.view.z);
      const zs = -Math.min(rTop * 0.97, rTop * rTop * tanA / (2 * Math.max(dome, 1e-4)));
      const xs = Math.sqrt(rTop * rTop - zs * zs);
      this.domeLine.visible = dome > 0.01;
      if (this.domeLine.visible) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const x = xs * (-1 + 2 * i / 24);
          const rho2 = (x * x + zs * zs) / (rTop * rTop);
          pts.push(new THREE.Vector3(x, ySurf + dome * (1 - rho2) + 1.5 * PX, zs));
        }
        this.domeLine.geometry.dispose();
        this.domeLine.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 1.5 * PX, 6, false);
      }
    }

    // Espuma: unas pompas dibujadas en la superficie. Burbujas subiendo dentro de la cerveza.
    const foamy = !!l.espuma && glass.foam > 0.004;
    const DOTS = [[-0.5, -0.2, 3], [-0.15, 0.25, 2.5], [0.25, -0.35, 3.5], [0.55, 0.15, 2.5], [0.05, -0.05, 2]];
    this.foamDots.forEach((d, i) => {
      d.visible = foamy;
      if (!foamy) return;
      const [fx, fz, r] = DOTS[i];
      const x = fx * rTop, z = (fz + 0.35) * rTop * 0.9;
      const rho = Math.hypot(x, z) / rTop;
      d.position.set(x, ySurf + dome * (1 - rho * rho) + 0.006, z);
      d.scale.setScalar(r * PX * 1.3);
    });
    // Brillo elíptico en la superficie (v0.16.0), arriba a la izquierda y algo hacia la cámara;
    // sigue la cúpula como las pompas. No con espuma a la vista.
    this.surfHi.visible = surf.visible && !foamy && !hasFoam;
    if (this.surfHi.visible) {
      const x = -0.35 * rTop, z = 0.2 * rTop;
      const rho = Math.hypot(x, z) / rTop;
      this.surfHi.position.set(x, ySurf + dome * (1 - rho * rho) + 0.007, z);
      this.surfHi.scale.set(0.27 * rTop, 0.05 * rTop, 1);
    }

    let nb = 0;
    if (l.burbujas && liquidTop > 0.06) {
      for (let i = 0; i < N_BUBBLES; i++) {
        const h = ((i * 0.618 + now * (0.05 + (i % 3) * 0.02)) % 1) * (liquidTop - 0.04) + 0.01;
        const s = ((i * 0.37) % 1) * 1.2 - 0.6;
        const rr = R * v.radius(h) * LIQ_R;
        const a = phi(s);
        this.setInstance(this.bubbles, nb++, Math.sin(a) * rr, GH * h, Math.cos(a) * rr, (1.6 + (i % 3) * 0.5) * PX);
      }
    }
    this.bubbles.count = nb;
    this.bubbles.instanceMatrix.needsUpdate = true;

    // Lo que está en el aire: chorro más ancho arriba y gotas en lágrima.
    const fall = (p: { emitted: number; arrival: number }) => {
      const t = Math.min(1, Math.max(0, (faucet.time - p.emitted) / (p.arrival - p.emitted)));
      return SPOUT_Y + (surfaceY - SPOUT_Y) * t * t;
    };
    // Dónde está lo que cae, a los lados: bajo donde estaba el grifo al salir. Si por debajo el vaso se
    // estrecha (la copa), resbala por el cristal en vez de atravesarlo.
    const lado = (o: { x: number; z: number }, y: number) => {
      const d = Math.hypot(o.x, o.z), max = y >= GH ? Infinity : Math.max(0, R * v.radius(Math.max(0, y / GH)) * LIQ_R - 0.05);
      const f = d > max ? max / d : 1;
      return { x: o.x * f, z: o.z * f };
    };
    const desde = (p: Parcel) => {
      let o = this.origen.get(p);
      if (!o) { o = { ...this.view }; this.origen.set(p, o); }
      return o;
    };
    // Donde llega ahora, sobre la superficie; y el aro que lo marca antes de echar.
    const cae = lado(this.view, Math.min(ySurf, GH - 1e-4));
    this.aimRing.visible = !intro && !menea && !this.libre && game.phase === 'echando' && !game.poured && !game.pressing;
    if (this.aimRing.visible) {
      const pile = game.pile, rho2 = (cae.x * cae.x + cae.z * cae.z) / (rTop * rTop);
      if (pile) this.aimRing.position.set(game.aimX * SOLID_K, pile.heightAt(game.aimX, game.aimZ) * SOLID_K + 0.02, game.aimZ * SOLID_K);
      else this.aimRing.position.set(cae.x, ySurf + dome * (1 - rho2) + 0.02, cae.z);
    }
    let nd = 0, ns = 0;
    const stream = faucet.inAir.filter(p => p.kind === 'stream');
    for (let i = 0; i < stream.length && ns < MAX_STREAM; i++) {
      const y0 = fall(stream[i]);
      const y1 = i + 1 < stream.length ? fall(stream[i + 1]) : SPOUT_Y;
      const flow = stream[i].volume * 60;
      const k = (SPOUT_Y - (y0 + y1) / 2) / Math.max(0.1, SPOUT_Y - surfaceY);
      const r = Math.min(0.08, Math.max(0.016, 0.2 * Math.sqrt(flow))) * (1 - 0.35 * k);
      const len = Math.abs(y1 - y0) + 0.004;
      const y = (y0 + y1) / 2;
      const { x, z } = lado(desde(stream[i]), y);
      this.setInstance(this.stream, ns, x, y, z, r, len, r);
      this.setInstance(this.streamInk, ns, x, y, z, r, len, r);
      this.setInstance(this.streamHi, ns, x - r * 0.4, y, z + r * 0.85, 1.5 * PX, len, 1.5 * PX);
      ns++;
    }
    const drops = new Set<Parcel>();
    for (const p of faucet.inAir) {
      if (p.kind !== 'drop' || nd >= MAX_DROPS) continue;
      drops.add(p);
      const r = 0.05 * Math.cbrt(p.volume / 0.025) + 0.012;
      const y = fall(p);
      const { x, z } = lado(desde(p), y);
      this.setInstance(this.drops, nd, x, y, z, r);
      this.setInstance(this.dropsInk, nd, x, y, z, r);
      this.setInstance(this.dropsHi, nd, x - r * 0.35, y, z + r * 0.75, r * 0.28);
      nd++;
    }
    // Gotas que acaban de llegar: anillo de salpicadura y tres gotitas.
    for (const p of this.prevDrops) {
      if (!drops.has(p) && p.arrival <= faucet.time + 1e-6) {
        this.splashes.push({ t0: now, ...lado(desde(p), Math.min(ySurf, GH - 1e-4)) });
        if (this.splashes.length > MAX_SPLASH) this.splashes.shift();
      }
    }
    this.prevDrops = drops;
    this.drops.count = this.dropsInk.count = this.dropsHi.count = nd;
    this.stream.count = this.streamInk.count = this.streamHi.count = ns;

    let nr = 0, nbits = 0;
    const bit = (x: number, y: number, r: number, z = 0) => {
      this.setInstance(this.bits, nbits, x, y, z + 0.05, r);
      this.setInstance(this.bitsInk, nbits, x, y, z + 0.05, r);
      nbits++;
    };
    // Corona del desborde (v0.16.0): una vez, al empezar; cuelga de overflowSince, como todo el
    // desborde, para que salga igual en la cámara lenta.
    const td = glass.overflowed && this.overflowSince !== null ? now - this.overflowSince : -1;
    if (td >= 0 && td < CORONA_S) {
      const rimR = R * v.radius(1) * GLASS;
      for (const c of CORONA) {
        const y = GH + c.vy * td - 2.5 * td * td;
        const rr = rimR + c.vh * td;
        this.setInstance(this.bits, nbits, Math.sin(c.a) * rr, y, Math.cos(c.a) * rr, c.r * PX);
        this.setInstance(this.bitsInk, nbits, Math.sin(c.a) * rr, y, Math.cos(c.a) * rr, c.r * PX);
        nbits++;
      }
    }
    // Las ondas no se salen de la superficie aunque caiga cerca del cristal.
    const cabe = (o: { x: number; z: number }) => Math.max(0.03, Math.min(rTop * 0.45, rTop - Math.hypot(o.x, o.z)));
    this.splashes = this.splashes.filter(s => now - s.t0 < 0.5);
    for (const s of this.splashes) {
      const t = (now - s.t0) / 0.5;
      this.setRipple(nr++, surfaceY, Math.min(cabe(s), 0.04 + 0.14 * t), 1 - t, s.x, s.z);
      for (const [vx, vy] of [[-0.35, 1.1], [0.32, 1.25], [0.05, 1.5]]) {
        const tt = t * 0.5;
        const y = surfaceY + vy * tt - 4.5 * tt * tt;
        if (y > surfaceY - 0.01) bit(s.x + vx * tt * 1.4, y, 2.4 * PX, s.z);
      }
    }
    // Chorro llegando: dos ondas concéntricas y gotitas que saltan.
    const arriving = stream.length > 0 && stream[0].arrival - faucet.time < 0.05;
    if (arriving) {
      const ph = (now * 2.2) % 1;
      const o = lado(desde(stream[0]), Math.min(ySurf, GH - 1e-4));
      this.setRipple(nr++, surfaceY, Math.min(cabe(o), 0.06 + 0.09 * ph), 0.9, o.x, o.z);
      this.setRipple(nr++, surfaceY, Math.min(Math.max(0.03, rTop - Math.hypot(o.x, o.z)), 0.14 + 0.12 * ph), 0.6, o.x, o.z);
      for (const [vx, vy, f] of [[-0.5, 1.0, 0], [0.55, 1.2, 0.33], [0.3, 1.45, 0.66]]) {
        const tt = ((now * 2.5 + f) % 1) * 0.42;
        const y = surfaceY + vy * tt - 5 * tt * tt;
        if (y > surfaceY) bit(o.x + vx * tt * 0.9 + Math.sign(vx) * 0.06, y, 2.2 * PX, o.z);
      }
    }
    for (let i = nr; i < this.ripples.length; i++) this.ripples[i].visible = false;
    this.bits.count = this.bitsInk.count = nbits;
    for (const m of [this.drops, this.dropsInk, this.dropsHi, this.stream, this.streamInk, this.streamHi, this.bits, this.bitsInk]) {
      m.instanceMatrix.needsUpdate = true;
    }

    // Llave del grifo: cerrada en horizontal, ≈14° con una gota, de 30° a 65° con chorro.
    const recentDrop = faucet.inAir.some(p => p.kind === 'drop' && faucet.time - p.emitted < 0.18);
    const target = faucet.flow > 0
      ? 30 + 35 * Math.min(1, faucet.flow / config.flowMax)
      : game.pressing || recentDrop ? 14 : 0;
    this.leverAngle += (target - this.leverAngle) * 0.25;
    this.lever.rotation.z = THREE.MathUtils.degToRad(this.leverAngle);

    // Desborde: regueros por fuera, gotas saltando del borde y un charco que crece.
    if (glass.overflowed) {
      this.overflowSince ??= now;
      const k = Math.min(1, (now - this.overflowSince) / 1.2);
      const RIV = [[-1, 0, 1], [1, 2, 0.72], [0.38, 4, 1], [-0.55, 1, 0.5]];
      RIV.forEach(([s, ph, len], i) => {
        const pts: THREE.Vector3[] = [];
        const a = phi(s);
        const L = Math.max(0.02, len * k);
        for (let j = 0; j <= 24; j++) {
          const h = 1 - L * j / 24;
          const rr = R * v.radius(Math.max(0, h)) * GLASS + 0.02;
          const wig = 0.012 * Math.sin(h * 11 + ph);
          // Del borde (h = 1) a la mesa, que está a −BASE (h = 0).
          const y = (GH + BASE) * h - BASE + 0.01;
          pts.push(new THREE.Vector3(Math.sin(a) * rr + Math.cos(a) * wig, y, Math.cos(a) * rr - Math.sin(a) * wig));
        }
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 4.5 * PX, 8, false);
        this.rivers[i].geometry.dispose();
        this.rivers[i].geometry = geo;
        this.riversInk[i].geometry = geo;
        this.rivers[i].visible = this.riversInk[i].visible = true;
        // El lateral izquierdo y el de delante a la izquierda: un brillo fino hacia la luz en su
        // primer tercio.
        const hiI = i === 0 ? 0 : i === 3 ? 1 : -1;
        if (hiI >= 0) {
          const luz = new THREE.Vector3(-Math.cos(a), 0, Math.sin(a)).multiplyScalar(-1.6 * PX).add(new THREE.Vector3(0, 0, 2.2 * PX));
          const tramo = pts.slice(0, 9).map(p => p.clone().add(luz));
          const m = this.riversHi[hiI];
          m.geometry.dispose();
          m.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tramo), 16, 1.2 * PX, 6, false);
          m.visible = true;
        }
      });
      const rimR = R * v.radius(1) * GLASS;
      for (const [x0, vx, o] of [[-rimR, -0.5, 0], [rimR, 0.55, 0.4], [rimR * 0.5, 0.25, 0.7]]) {
        const tt = ((now * 1.6 + o) % 1) * 0.5;
        bit(x0 + vx * tt, GH + 1.1 * tt - 5 * tt * tt + 0.03, 3.2 * PX);
      }
      this.bits.count = this.bitsInk.count = nbits;
      // Onda que se abre en el borde, una vez.
      const kw = td / ONDA_S;
      this.wave.visible = kw >= 0 && kw < 1;
      if (this.wave.visible) {
        this.wave.geometry.dispose();
        this.wave.geometry = ringGeometry(rimR * (1 + ONDA_CRECE * kw), 2.4 * PX);
        this.wave.position.y = GH + 0.006;
        this.waveMat.color.set(l.linea);
        this.waveMat.opacity = 0.55 * (1 - kw);
      }
      const pr = R * v.radius(0) + 0.15 + 0.55 * k;
      if (this.puddle.userData.r !== pr) {
        this.puddle.userData.r = pr;
        const shape = new THREE.Shape();
        for (let i = 0; i <= 36; i++) {
          const a = Math.PI * 2 * i / 36;
          const q = 1 + 0.1 * Math.sin(3 * a) + 0.07 * Math.sin(5 * a + 1);
          const x = Math.cos(a) * pr * q - 0.06, y = Math.sin(a) * pr * 0.75 * q - 0.12;
          if (i) shape.lineTo(x, y); else shape.moveTo(x, y);
        }
        const geo = new THREE.ShapeGeometry(shape, 4);
        this.puddle.geometry.dispose();
        this.puddle.geometry = geo;
        this.puddleInk.geometry = geo;
        this.puddleInk.scale.setScalar(1 + 0.045 / pr);
        this.puddleHi.geometry.dispose();
        const hi = new THREE.Shape();
        hi.ellipse(-pr * 0.55, -0.32 * pr, pr * 0.2, pr * 0.05, 0, Math.PI * 2, false, 0);
        const hi2 = new THREE.Shape();
        hi2.ellipse(pr * 0.5, -0.4 * pr, pr * 0.08, pr * 0.03, 0, Math.PI * 2, false, 0);
        this.puddleHi.geometry = new THREE.ShapeGeometry([hi, hi2]);
      }
      this.puddle.visible = this.puddleInk.visible = this.puddleHi.visible = true;
    } else {
      for (const m of [...this.rivers, ...this.riversInk, ...this.riversHi, this.wave]) m.visible = false;
      this.puddle.visible = this.puddleInk.visible = this.puddleHi.visible = false;
      this.puddle.userData.r = -1;
    }

    this.leakStream.visible = game.leaking;
    // Con canicas, monedas o dados el agujero es más grande: por ahí tienen que caber.
    const grande = game.pile && game.contentId !== 'arena' ? config.leak.sizePx / 2 * SOLID_K / 0.07 : 1;
    this.hole.scale.setScalar(grande);

    // Depuración: el límite oculto de la ronda.
    this.limitRing.visible = this.showLimit;
    if (this.showLimit) {
      this.limitRing.position.y = GH + (v.volumeToHeight(glass.limit) - 1) * GH * MENISCO_VISIBLE;
      this.limitRing.scale.setScalar(R * v.radius(1) * 1.15);
    }

    // Esmerilado: primero la escena sin la funda, desenfocada; luego la funda la lee.
    const frosted = v.frosted && config.frosted.strength > 0;
    this.frost.visible = false;
    if (frosted) {
      this.blurPass();
      this.frost.visible = true;
    }
    // autoClear va apagado por la viñeta: limpiar, la escena y la viñeta encima (v0.16.0).
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.render(this.vignetteScene, this.blurCam);
  }

  /** Desenfoca lo que hay detrás del cristal: la escena a 1/4 (o 1/8) y gaussianos separables. */
  private blurPass() {
    const f = config.frosted, r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    // Sigma en píxeles: una fracción del alto del vaso en pantalla.
    const a = new THREE.Vector3(0, 0, 0).project(this.camera), b = new THREE.Vector3(0, GH, 0).project(this.camera);
    const altoPx = Math.abs(b.y - a.y) / 2 * size.y;
    let div = 4, sigma = f.blur * f.strength * altoPx / div;
    // Si una pareja de pasadas no llega, se baja a 1/8: con la escarcha de serie (sigma ≈ 10 a 1/4
    // en un móvil de 390) eran 4 parejas y el esmerilado iba a la mitad de imágenes que el recto.
    if (sigma > BLUR_SIGMA_MAX) { div = 8; sigma /= 2; }
    const w = Math.max(1, Math.round(size.x / div)), h = Math.max(1, Math.round(size.y / div));
    for (const rt of this.blurRT) if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    const [escena, ida, vuelta] = this.blurRT;
    r.setRenderTarget(escena);
    r.clear();
    r.render(this.scene, this.camera);
    let src = escena;
    if (sigma > 0.3) {
      const pasadas = Math.ceil(sigma * sigma / (BLUR_SIGMA_MAX * BLUR_SIGMA_MAX));
      const u = this.blurMat.uniforms;
      u.uSigma.value = sigma / Math.sqrt(pasadas);
      for (let i = 0; i < pasadas; i++) {
        u.uTex.value = src.texture; u.uDir.value.set(1 / w, 0);
        r.setRenderTarget(ida); r.render(this.blurScene, this.blurCam);
        u.uTex.value = ida.texture; u.uDir.value.set(0, 1 / h);
        r.setRenderTarget(vuelta); r.render(this.blurScene, this.blurCam);
        src = vuelta;
      }
    }
    r.setRenderTarget(null);
    const fu = this.frostMat.uniforms;
    fu.uBlur.value = src.texture;
    fu.uRes.value.copy(size);
    fu.uTint.value = f.tint;
    fu.uStrength.value = f.strength;
    fu.uSpotOpacity.value = f.spotOpacity;
  }
}
