import * as CANNON from 'cannon-es';
import type { Config } from './config';
import type { Rng } from './rng';
import { Sand } from './sand';
import { HOLE_ANGLE, SOLID_PX_PER_H, SOLID_PX_RADIUS, TABLE_Y, type SolidId } from './solids-geo';
import type { Vessel } from './vessels';

// Canicas, monedas y dados (UG-DESIGN §7.4): se echan piezas en el vaso vacío y pierde quien hace que
// una acabe fuera. Desde la v0.19.0 la física es en 3D (cannon-es), porque el vaso se mueve bajo el
// grifo a los lados, adelante y atrás; la arena va aparte, en sand.ts. Paso fijo y azar de rng.ts: la
// misma semilla y las mismas pulsaciones dan la misma partida.
// Hacia fuera todo va en píxeles del motor (el vaso recto mide 250 de alto y 77,5 de radio), con y
// hacia arriba y z hacia la cámara. Dentro del motor, en centésimas (U), que es donde trabaja bien.

export { SOLID_PX_PER_H, SOLID_PX_RADIUS, type SolidId } from './solids-geo';
export const SOLID_IDS: SolidId[] = ['canicas', 'monedas', 'dados', 'arena'];

const U = 0.01;
const G = 10; // 1000 px/s²
/** Grosor de la pared y planchas por vuelta. */
const WALL = 12;
const PLATES = 24;
/** Lados del prisma con el que chocan las monedas. */
const COIN_SIDES = 8;
/** Por encima de esta velocidad (px/s) una pieza va cayendo, no es montón. */
const FALLING = 60;
/** Una pieza que se aparta más de esto (px) en `calmTime` aún se mueve. */
const STILL = 2.5;
/** Radio (px) de la boca de la tolva: lo que está más a un lado no la tapona. */
const MOUTH_R = 26;
/** El agujero de la fuga, en el ángulo de las planchas (x = cos, z = sen). */
const HOLE = Math.PI / 2 - HOLE_ANGLE;
const angleTo = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Las ocho monedas de euro: diámetro y grosor en mm (de 1 céntimo a 2 €). */
export const COINS = [
  { d: 16.25, t: 1.67 }, { d: 18.75, t: 1.67 }, { d: 21.25, t: 1.67 },
  { d: 19.75, t: 1.93 }, { d: 22.25, t: 2.14 }, { d: 24.25, t: 2.38 },
  { d: 23.25, t: 2.33 }, { d: 25.75, t: 2.2 },
];

export interface Piece {
  kind: SolidId;
  /** Canica y dado: índice de color. Moneda: índice en COINS. */
  variant: number;
  /** Canica: radio. Dado: lado. Moneda: ancho (diámetro) y alto (grosor), en px del motor. */
  w: number;
  h: number;
  /** Se ha colado por el agujero del vaso con fuga: está fuera, pero no elimina a nadie. */
  escaped?: boolean;
  /** Posición (px, desde el eje y el fondo del vaso) y giro (cuaternión). */
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  /** Dónde estaba la última vez que algo se movía. */
  rx: number; ry: number; rz: number;
  body: CANNON.Body;
}

/** Solo compara lo que se mueve con lo demás: las planchas del vaso son cientos y no chocan entre sí. */
class Broad extends CANNON.Broadphase {
  collisionPairs(world: CANNON.World, p1: CANNON.Body[], p2: CANNON.Body[]) {
    const fijos: CANNON.Body[] = [], vivos: CANNON.Body[] = [];
    for (const b of world.bodies) {
      if (b.aabbNeedsUpdate) b.updateAABB();
      (b.type === CANNON.Body.STATIC ? fijos : vivos).push(b);
    }
    for (let i = 0; i < vivos.length; i++) {
      const a = vivos[i], dormido = a.sleepState === CANNON.Body.SLEEPING;
      if (!dormido) for (const f of fijos) if (a.aabb.overlaps(f.aabb)) { p1.push(a); p2.push(f); }
      for (let j = i + 1; j < vivos.length; j++) {
        const b = vivos[j];
        if (dormido && b.sleepState === CANNON.Body.SLEEPING) continue;
        if (a.aabb.overlaps(b.aabb)) { p1.push(a); p2.push(b); }
      }
    }
  }
}

/** Una moneda para chocar: prisma de COIN_SIDES lados con el eje en y. */
function coinShape(r: number, h: number) {
  const n = COIN_SIDES, vertices: CANNON.Vec3[] = [], faces: number[][] = [];
  for (let s = 0; s < 2; s++) for (let i = 0; i < n; i++) {
    const a = i / n * 2 * Math.PI;
    vertices.push(new CANNON.Vec3(Math.cos(a) * r, (s - 0.5) * h, Math.sin(a) * r));
  }
  faces.push(Array.from({ length: n }, (_, i) => i));             // abajo
  faces.push(Array.from({ length: n }, (_, i) => n + n - 1 - i)); // arriba
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([i, i + n, j + n, j]); }
  const s = new CANNON.ConvexPolyhedron({ vertices, faces });
  // Direcciones distintas que hay que probar: sin esto, repite las paralelas y va varias veces más lento.
  const medio = Array.from({ length: n / 2 }, (_, i) => (i + 0.5) / n * 2 * Math.PI);
  s.uniqueAxes = [new CANNON.Vec3(0, 1, 0), ...medio.map(a => new CANNON.Vec3(Math.cos(a), 0, Math.sin(a)))];
  s.uniqueEdges = [new CANNON.Vec3(0, 1, 0), ...medio.map(a => new CANNON.Vec3(-Math.sin(a), 0, Math.cos(a)))];
  return s;
}

const box = (x: number, y: number, z: number) => new CANNON.Box(new CANNON.Vec3(x * U, y * U, z * U));

/** El vaso con piezas de una ronda. */
export class Pile {
  readonly pieces: Piece[] = [];
  /** La primera pieza que acaba fuera del vaso (desborde), o null. */
  out: Piece | null = null;
  /** Veces que se ha echado (cada una puede ser más de una pieza: el sonido va por tanda). */
  drops = 0;
  /** Dónde está la boca del grifo respecto al eje del vaso (px). */
  aimX = 0;
  aimZ = 0;
  private world = new CANNON.World({ gravity: new CANNON.Vec3(0, -G, 0), allowSleep: true });
  private calmFor = 0;
  /** Piezas de esta tanda que aún no han salido de la tolva. */
  private queue = 0;
  private plugged: Piece | null = null;
  private leakWait = 0;
  /** Alto de este vaso en px del motor (el chupito es más bajo). */
  private readonly hPx: number;
  /** Alturas (px) entre las que la pared tiene el agujero, o null. */
  private readonly holeBand: [number, number] | null;

  constructor(readonly kind: Exclude<SolidId, 'arena'>, readonly vessel: Vessel, private rng: Rng, private cfg: Config) {
    const s = cfg.solids, { world } = this;
    this.hPx = SOLID_PX_PER_H * vessel.height;
    world.broadphase = new Broad();
    (world.solver as CANNON.GSSolver).iterations = s.iterations;
    world.defaultContactMaterial.friction = kind === 'canicas' ? s.marbleFriction : kind === 'dados' ? s.dieFriction : s.coinFriction;
    world.defaultContactMaterial.restitution = kind === 'canicas' ? s.marbleBounce : 0.05;
    const hole = vessel.leaks ? cfg.leak.height * this.hPx : null;
    this.holeBand = hole === null ? null : [hole - cfg.leak.sizePx / 2, hole + cfg.leak.sizePx / 2];
    this.build();
  }

  private radius(y: number) { return this.vessel.radius(Math.min(1, Math.max(0, y / this.hPx))) * SOLID_PX_RADIUS; }

  private fixed(shape: CANNON.Shape, x: number, y: number, z: number, q?: CANNON.Quaternion) {
    const b = new CANNON.Body({ type: CANNON.Body.STATIC, mass: 0, shape, position: new CANNON.Vec3(x * U, y * U, z * U) });
    if (q) {
      b.quaternion.copy(q);
      b.aabbNeedsUpdate = true; // cannon la calcula al crearlo, sin el giro: sin esto se saltaba choques
    }
    this.world.addBody(b);
  }

  /** Fondo, mesa y paredes: el perfil en los tramos rectos justos, y cada tramo en PLATES planchas por fuera del cristal. */
  private build() {
    const r0 = this.radius(0);
    this.fixed(box(r0 + WALL, -TABLE_Y / 2, r0 + WALL), 0, TABLE_Y / 2, 0);
    this.fixed(box(900, 40, 900), 0, TABLE_Y - 40, 0);
    const pts = this.profile(), h = this.holeBand;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      if (h && a.y < h[0] && b.y > h[1]) {
        // Con fuga, el tramo se parte para dejar el hueco a la altura del agujero.
        const r = (y: number) => a.r + (b.r - a.r) * (y - a.y) / (b.y - a.y);
        this.ring(a.y, h[0], a.r, r(h[0]), false);
        this.ring(h[0], h[1], r(h[0]), r(h[1]), true);
        this.ring(h[1], b.y, r(h[1]), b.r, false);
      } else this.ring(a.y, b.y, a.r, b.r, false);
    }
  }

  private ring(y0: number, y1: number, r0: number, r1: number, hole: boolean) {
    const paso = 2 * Math.PI / PLATES;
    const incl = Math.atan2(r1 - r0, y1 - y0); // 0 = vertical
    const nr = Math.cos(incl), ny = -Math.sin(incl); // hacia fuera del vaso
    const shape = box(WALL / 2, Math.hypot(y1 - y0, r1 - r0) / 2, Math.max(r0, r1) * Math.tan(paso / 2) + 1);
    const r = (r0 + r1) / 2 + nr * WALL / 2, y = (y0 + y1) / 2 + ny * WALL / 2;
    for (let k = 0; k < PLATES; k++) {
      const ang = k * paso;
      if (hole && angleTo(ang, HOLE) < paso * 1.01) continue;
      const q = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), -ang)
        .mult(new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 0, 1), -incl));
      this.fixed(shape, Math.cos(ang) * r, y, Math.sin(ang) * r, q);
    }
  }

  /** El perfil con los puntos justos: se quitan los que se apartan menos de 1,2 px de la recta. */
  private profile() {
    const N = 100;
    const todos = Array.from({ length: N + 1 }, (_, i) => ({ y: i / N * this.hPx, r: this.vessel.radius(i / N) * SOLID_PX_RADIUS }));
    const parte = (i: number, j: number): typeof todos => {
      const a = todos[i], b = todos[j], len = Math.hypot(b.y - a.y, b.r - a.r);
      let peor = 0, k = -1;
      for (let m = i + 1; m < j; m++) {
        const d = Math.abs((b.y - a.y) * (todos[m].r - a.r) - (b.r - a.r) * (todos[m].y - a.y)) / len;
        if (d > peor) { peor = d; k = m; }
      }
      return peor < 1.2 ? [a] : [...parte(i, k), ...parte(k, j)];
    };
    return [...parte(0, N), todos[N]];
  }

  /** Echa una tanda desde la boca del grifo: las piezas salen de una en una. */
  drop() {
    this.drops++;
    this.queue += this.cfg.solidCount[this.kind][this.vessel.id] ?? 1;
    this.release();
  }

  /** Saca la siguiente pieza de la cola si la boca está libre. */
  private release() {
    if (!this.queue) return;
    const { rng, kind, cfg: { solids: s } } = this;
    const y = kind === 'canicas' ? s.marbleSpawnHeight : s.spawnHeight + 30;
    const scale = this.cfg.solidScale[kind][this.vessel.id] ?? 1;
    // Espera a que se aparte la anterior, que aún está saliendo.
    if (this.pieces.some(p => p.body.velocity.y / U < -FALLING && p.y > y - 2 * this.half(p) - 24
      && Math.hypot(p.x - this.aimX, p.z - this.aimZ) < MOUTH_R)) return;
    this.queue--;
    let shape: CANNON.Shape, variant: number, w: number, h: number;
    if (kind === 'canicas') {
      w = h = (s.marbleMin + rng.next() * Math.max(0, s.marbleMax - s.marbleMin)) * scale;
      variant = Math.floor(rng.next() * 7);
      shape = new CANNON.Sphere(w * U);
    } else if (kind === 'dados') {
      w = h = s.dieSize * scale;
      variant = Math.floor(rng.next() * 6);
      shape = box(w / 2, w / 2, w / 2);
    } else {
      variant = Math.floor(rng.next() * COINS.length);
      w = COINS[variant].d * s.coinScale * scale;
      h = Math.max(4, COINS[variant].t * s.coinScale * scale * (this.cfg.coinFat[this.vessel.id] ?? 1.6));
      shape = coinShape(w / 2 * U, h * U);
    }
    const body = new CANNON.Body({
      mass: 1, shape, position: new CANNON.Vec3((this.aimX + rng.signed() * 2) * U, y * U, (this.aimZ + rng.signed() * 2) * U),
      velocity: new CANNON.Vec3(0, -1.2, 0), linearDamping: 0.05, angularDamping: kind === 'canicas' ? 0.3 : 0.2,
      allowSleep: true, sleepSpeedLimit: s.sleepSpeed, sleepTimeLimit: 0.4,
    });
    // Las monedas salen casi de canto, como de una ranura: planas y anchas no cabrían por el cuello.
    if (kind === 'monedas') body.quaternion.setFromEuler(Math.PI / 2 + rng.signed() * 0.35, rng.next() * Math.PI, 0, 'YXZ');
    else body.quaternion.setFromEuler(rng.next() * Math.PI, rng.next() * Math.PI, rng.next() * Math.PI);
    this.world.addBody(body);
    const p: Piece = { kind, variant, w, h, body, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, rx: 0, ry: 0, rz: 0 };
    this.read(p);
    // El montón llega a la boca del grifo: la pieza no sale limpia, taponas y pierdes. Se anota aquí y se
    // aplica en el siguiente paso, que es cuando el juego mira si se ha desbordado.
    if (!this.plugged && this.blocked()) this.plugged = p;
    this.pieces.push(p);
    this.calmFor = 0;
  }

  private read(p: Piece) {
    const { position: o, quaternion: q } = p.body;
    p.x = o.x / U; p.y = o.y / U; p.z = o.z / U;
    p.qx = q.x; p.qy = q.y; p.qz = q.z; p.qw = q.w;
  }

  private half(p: Piece) { return p.kind === 'canicas' ? p.w : p.w / 2; }

  /** Algo del montón quieto asoma hasta la boca de la tolva. */
  private blocked() {
    return this.pieces.some(p => p !== this.out && !p.escaped && p.body.velocity.length() / U < FALLING
      && Math.hypot(p.x - this.aimX, p.z - this.aimZ) < MOUTH_R && p.y + this.half(p) > this.cfg.solids.mouthHeight);
  }

  /** Vaso con fuga: las piezas se traban entre sí y ninguna saldría sola. Se empuja hacia fuera a la que está
   * delante del agujero y cabe, como mucho una cada `piecePause` s. */
  private leak(dt: number) {
    const { height, sizePx, piecePause } = this.cfg.leak;
    this.leakWait -= dt;
    if (this.leakWait > 0 || this.out) return;
    const y = height * this.hPx, r = this.radius(y), cx = Math.cos(HOLE), cz = Math.sin(HOLE);
    for (const p of this.pieces) {
      const m = this.half(p);
      if (p.escaped || m > sizePx / 2 - 3) continue;
      if (Math.abs(p.y - y) > sizePx / 2 - m / 2 || Math.hypot(p.x - cx * r, p.z - cz * r) > m + 12) continue;
      p.body.wakeUp();
      p.body.velocity.set(cx * 1.6, 0.25, cz * 1.6);
      if (Math.hypot(p.x, p.z) > r - 2) {
        this.leakWait = piecePause; // ya está en el hueco: sale, y las de encima se quedan sin apoyo
        for (const q of this.pieces) if (q.y > p.y - m && Math.hypot(q.x - p.x, q.z - p.z) < 60) q.body.wakeUp();
      }
      return;
    }
  }

  /** Avanza dt segundos. */
  step(dt: number) {
    this.release();
    if (this.holeBand) this.leak(dt);
    this.world.step(dt);
    if (this.plugged && !this.out) this.out = this.plugged;
    let calm = this.queue === 0;
    for (const p of this.pieces) {
      this.read(p);
      // Quieta = no se aparta de donde estaba. Con la velocidad no vale: el motor deja un temblor que no la mueve.
      if (Math.hypot(p.x - p.rx, p.y - p.ry, p.z - p.rz) > STILL) calm = false;
      // Ese temblor se frena, para que el montón se duerma y deje de costar.
      if (p.body.sleepState !== CANNON.Body.SLEEPING && p.body.velocity.length() / U < this.cfg.solids.calmSpeed) {
        p.body.velocity.scale(0.85, p.body.velocity);
        p.body.angularVelocity.scale(0.85, p.body.angularVelocity);
      }
      if (!this.out && !p.escaped && this.isOutside(p)) {
        // Si sale por primera vez a la altura del agujero y por su lado, se ha colado: no cuenta como desborde.
        const b = this.holeBand, m = this.half(p);
        if (b && p.y > b[0] - m && p.y < b[1] + m && angleTo(Math.atan2(p.z, p.x), HOLE) < 0.6) p.escaped = true;
        else this.out = p;
      }
    }
    if (!calm) for (const p of this.pieces) { p.rx = p.x; p.ry = p.y; p.rz = p.z; }
    this.calmFor = calm ? this.calmFor + dt : 0;
  }

  /** Ninguna pieza se mueve desde hace un rato. */
  get settled() { return this.calmFor >= this.cfg.solids.calmTime; }

  /** Por debajo del borde y con el centro fuera del perfil del vaso: se ha salido. */
  private isOutside(p: Piece) {
    return p.y < this.hPx - 4 && Math.hypot(p.x, p.z) > this.radius(p.y) + 2;
  }

  /** Lo más alto que hay bajo un punto (px), para el aro que marca dónde cae. */
  heightAt(x: number, z: number) {
    let y = 0;
    for (const p of this.pieces) {
      const r = this.half(p), d = Math.hypot(p.x - x, p.z - z);
      if (d >= r || p.y > this.hPx + 60) continue;
      y = Math.max(y, p.y + (p.kind === 'canicas' ? Math.sqrt(r * r - d * d) : p.kind === 'dados' ? r : p.h / 2));
    }
    return y;
  }

  /** Piezas dentro del vaso y altura del montón (1 = el borde), para la depuración y el sonido. */
  get fill() {
    const dentro = this.pieces.filter(p => p !== this.out && !p.escaped && Math.hypot(p.x, p.z) <= this.radius(p.y)
      && p.body.velocity.length() / U < FALLING);
    return { count: dentro.length, height: dentro.reduce((m, p) => Math.max(m, p.y + this.half(p)), 0) / this.hPx };
  }
}

/** Lo que hay en el vaso en una ronda de piezas o de arena. */
export type Heap = Pile | Sand;
export const createHeap = (kind: SolidId, vessel: Vessel, rng: Rng, cfg: Config): Heap =>
  kind === 'arena' ? new Sand(vessel, rng, cfg) : new Pile(kind, vessel, rng, cfg);
