import * as THREE from 'three';
import { SAND_N, type SandView } from '../core/sand';
import { SOLID_PX_PER_H, SOLID_PX_RADIUS, type SolidId } from '../core/solids-geo';
import type { Piece } from '../core/solids';
import type { Vessel } from '../core/vessels';
import { SOLIDOS } from './temas';

// Las piezas y la arena de la escena 3D (v0.19.0). Las piezas se pintan donde las pone la física; la
// arena, que en core/ es un mapa de alturas, se viste con granos sueltos en la superficie y junto al
// cristal, que es lo único que se ve. Todo cuelga de `grupo`, que es lo que gira con «Ver en 3D».

/** Lo que se dibuja de un montón: el de la partida o la copia de la repetición. */
export interface HeapView {
  kind: SolidId;
  pieces: readonly Piece[];
  out: { kind: SolidId; x: number; y: number; z: number; w: number } | null;
  arena?: SandView;
}

/** Alto del vaso recto en la escena entre alto en píxeles del motor. */
const K = 2 / SOLID_PX_PER_H;
const MAX_PIECES = 260;
const MAX_SAND = 9000;
const MAX_LOOSE = 600;

/** Azar fijo por número de grano: el mismo grano sale siempre igual. */
const az = (n: number, k: number) => {
  const q = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453;
  return q - Math.floor(q);
};

/** Sitios de los granos de la piel de un vaso. */
interface Skin {
  vessel: Vessel;
  n: number;
  /** Matriz (16) y color (3) de cada uno. */
  mat: Float32Array;
  col: Float32Array;
  /** La celda de la arena que decide si se ve. */
  cell: Uint16Array;
  /** Lo que baja respecto a la superficie; 0 = pegado al cristal, no se mueve. */
  dy: Float32Array;
  y: Float32Array;
  /** Distancia al eje, y radio del vaso a cada altura (px). */
  r: Float32Array;
  rad: Float32Array;
}

export class Piezas3D {
  readonly grupo = new THREE.Group();
  private marbles: THREE.InstancedMesh;
  private marblesInk: THREE.InstancedMesh;
  private marblesHi: THREE.InstancedMesh;
  private coins: THREE.InstancedMesh;
  private coinsInk: THREE.InstancedMesh;
  /** El centro de las bimetálicas: un disco algo más fino y ancho, que asoma por las dos caras. */
  private coinCores: THREE.InstancedMesh;
  private dice: THREE.InstancedMesh;
  private diceInk: THREE.InstancedMesh;
  private sand: THREE.InstancedMesh;
  /** Granos por el aire y en la mesa: cambian en cada imagen. */
  private loose: THREE.InstancedMesh;
  private all: THREE.InstancedMesh[];
  private o = new THREE.Object3D();
  private color = new THREE.Color();
  private lastTop: Float32Array | null = null;
  private lastVersion = -1;
  private lastSandAt = 0;
  private skin: Skin | null = null;
  /** Los colores de la arena ya leídos: leer «#D8B274» en cada grano cuesta. */
  private sandColors = SOLIDOS.arena.map(c => new THREE.Color(c));

  constructor(body: THREE.Material, ink: THREE.Material) {
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, max: number, color = true) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      if (color) m.setColorAt(0, this.color.set('#fff'));
      m.count = 0;
      this.grupo.add(m);
      return m;
    };
    const ball = new THREE.SphereGeometry(1, 18, 12), disc = new THREE.CylinderGeometry(0.5, 0.5, 1, 24), cube = new THREE.BoxGeometry(1, 1, 1);
    this.marbles = mk(ball, body, MAX_PIECES);
    this.marblesInk = mk(ball, ink, MAX_PIECES, false);
    this.marblesHi = mk(ball, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.75 }), MAX_PIECES, false);
    this.coins = mk(disc, body, MAX_PIECES);
    this.coinsInk = mk(disc, ink, MAX_PIECES, false);
    this.coinCores = mk(disc, body, MAX_PIECES);
    this.dice = mk(cube, body, MAX_PIECES);
    this.diceInk = mk(cube, ink, MAX_PIECES, false);
    this.sand = mk(cube, body, MAX_SAND);
    this.loose = mk(cube, body, MAX_LOOSE);
    this.all = [this.marbles, this.marblesInk, this.marblesHi, this.coins, this.coinsInk, this.coinCores, this.dice, this.diceInk, this.sand, this.loose];
  }

  /** Solo cuenta lo que se dibuja: el resto de mallas, a cero. */
  private set(m: THREE.InstancedMesh, n: number) {
    m.count = n;
    if (!n) return;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  draw(h: HeapView | null, vessel: Vessel, now: number) {
    if (!h || h.kind !== 'arena') { this.lastTop = null; this.lastVersion = -1; }
    if (!h) { for (const m of this.all) this.set(m, 0); return; }
    if (h.arena) this.drawSand(h.arena, vessel, now);
    else this.drawPieces(h);
  }

  private drawPieces(h: HeapView) {
    const { o } = this;
    let nm = 0, nc = 0, ncc = 0, nd = 0;
    for (const p of h.pieces) {
      if (nm >= MAX_PIECES || nc >= MAX_PIECES || nd >= MAX_PIECES) break;
      o.position.set(p.x * K, p.y * K, p.z * K);
      o.quaternion.set(p.qx, p.qy, p.qz, p.qw);
      if (p.kind === 'canicas') {
        const r = p.w * K;
        o.scale.setScalar(r);
        o.updateMatrix();
        this.marbles.setMatrixAt(nm, o.matrix);
        this.marblesInk.setMatrixAt(nm, o.matrix);
        this.marbles.setColorAt(nm, this.color.set(SOLIDOS.canicas[p.variant % SOLIDOS.canicas.length]));
        o.position.set(p.x * K - r * 0.35, p.y * K + r * 0.4, p.z * K + r * 0.75);
        o.scale.setScalar(r * 0.22);
        o.updateMatrix();
        this.marblesHi.setMatrixAt(nm++, o.matrix);
      } else if (p.kind === 'dados') {
        o.scale.setScalar(p.w * K);
        o.updateMatrix();
        this.dice.setMatrixAt(nd, o.matrix);
        this.diceInk.setMatrixAt(nd, o.matrix);
        this.dice.setColorAt(nd++, this.color.set(SOLIDOS.dados[p.variant]));
      } else {
        const c = SOLIDOS.monedas[p.variant];
        o.scale.set(p.w * K, p.h * K, p.w * K);
        o.updateMatrix();
        this.coins.setMatrixAt(nc, o.matrix);
        this.coinsInk.setMatrixAt(nc, o.matrix);
        this.coins.setColorAt(nc++, this.color.set(c.aro ?? c.cuerpo));
        if (c.aro) {
          o.scale.set(p.w * K * 0.64, p.h * K * 1.08, p.w * K * 0.64);
          o.updateMatrix();
          this.coinCores.setMatrixAt(ncc, o.matrix);
          this.coinCores.setColorAt(ncc++, this.color.set(c.cuerpo));
        }
      }
    }
    this.set(this.marbles, nm); this.set(this.marblesInk, nm); this.set(this.marblesHi, nm);
    this.set(this.coins, nc); this.set(this.coinsInk, nc); this.set(this.coinCores, ncc);
    this.set(this.dice, nd); this.set(this.diceInk, nd);
    this.set(this.sand, 0); this.set(this.loose, 0);
  }

  /** Los sitios donde puede haber un grano a la vista en este vaso: su giro, su tamaño y su color no cambian,
   * así que se calculan una vez. Al caer arena solo se mira cuáles se ven y a qué altura (rehacerlos
   * enteros costaba 13 ms en el PC). */
  private skinOf(s: SandView, vessel: Vessel): Skin {
    if (this.skin?.vessel === vessel) return this.skin;
    const { o } = this;
    const N = SAND_N, half = N * s.cell / 2, hPx = SOLID_PX_PER_H * vessel.height;
    const radio = (y: number) => vessel.radius(Math.min(1, Math.max(0, y / hPx))) * SOLID_PX_RADIUS;
    const mat: number[] = [], col: number[] = [], cell: number[] = [], dy: number[] = [], ys: number[] = [], rs: number[] = [];
    const pon = (x: number, y: number, z: number, h: number, t: number, c: number, d: number) => {
      o.position.set(x * K, y * K, z * K);
      o.rotation.set(az(h, 4) * 3, az(h, 5) * 3, az(h, 6) * 3);
      o.scale.setScalar(t);
      o.updateMatrix();
      mat.push(...o.matrix.elements);
      this.color.set(SOLIDOS.arena[Math.floor(az(h, 7) * 4)]);
      col.push(this.color.r, this.color.g, this.color.b);
      cell.push(c); dy.push(d); ys.push(y); rs.push(Math.hypot(x, z));
    };
    // Por arriba: dos capas de granos por celda, que suben y bajan con la arena.
    for (let k = 0; k < N * N; k++) {
      if (!s.inside[k]) continue;
      for (let c = 0; c < 2; c++) {
        const h = k + c * 5000;
        pon(-half + (k % N + az(h, 1)) * s.cell, 0, -half + (Math.floor(k / N) + az(h, 2)) * s.cell, h, 0.052, k, -1.2 - c * 2.5);
      }
    }
    // Junto al cristal: anillos quietos, que se ven si la arena llega a su altura en ese lado.
    const at = (x: number, z: number) => {
      const f = (v: number) => Math.max(0, Math.min(N - 1, Math.floor((v + half) / s.cell)));
      return f(z) * N + f(x);
    };
    for (let y = 2, fila = 0; y < hPx + 4; y += 5.2, fila++) {
      const r = radio(y) - 3, vueltas = Math.max(6, Math.ceil(2 * Math.PI * r / 5.6));
      if (r < 2) continue;
      for (let i = 0; i < vueltas; i++) {
        const a = (i + (fila % 2) / 2) / vueltas * 2 * Math.PI, h = 20000 + fila * 100 + i;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        pon(x, y + (az(h, 1) - 0.5) * 3.5, z, h, 0.056, at(x * 0.95, z * 0.95), 0);
        ys[ys.length - 1] = y;
      }
    }
    const rad = Float32Array.from({ length: Math.ceil(hPx) + 80 }, (_, y) => radio(y));
    return this.skin = {
      vessel, n: cell.length, mat: Float32Array.from(mat), col: Float32Array.from(col), cell: Uint16Array.from(cell),
      dy: Float32Array.from(dy), y: Float32Array.from(ys), r: Float32Array.from(rs), rad,
    };
  }

  private drawSand(s: SandView, vessel: Vessel, now: number) {
    const { o } = this;
    for (const m of this.all) if (m !== this.sand && m !== this.loose) this.set(m, 0);
    let nl = 0;
    for (const lista of [s.falling, s.table]) for (const g of lista) {
      if (nl >= MAX_LOOSE) break;
      o.position.set(g.x * K, g.y * K, g.z * K);
      o.rotation.set(g.n, g.n * 2, lista === s.falling ? g.y * 0.03 : g.n * 3);
      o.scale.setScalar(0.05);
      o.updateMatrix();
      this.loose.setMatrixAt(nl, o.matrix);
      this.loose.setColorAt(nl++, this.sandColors[g.n % 4]);
    }
    this.set(this.loose, nl);

    // La piel son miles de granos: solo se rehace si la arena ha cambiado, y como mucho 25 veces por segundo.
    const otra = s.top !== this.lastTop;
    if (!otra && (s.version === this.lastVersion || now - this.lastSandAt < 0.04)) return;
    this.lastTop = s.top;
    this.lastVersion = s.version;
    this.lastSandAt = now;
    const p = this.skinOf(s, vessel);
    const mat = this.sand.instanceMatrix.array as Float32Array, col = this.sand.instanceColor!.array as Float32Array;
    let n = 0;
    for (let k = 0; k < p.n && n < MAX_SAND; k++) {
      const top = s.top[p.cell[k]];
      const y = p.dy[k] === 0 ? p.mat[k * 16 + 13] : (top + p.dy[k]) * K;
      if (p.dy[k] === 0 ? top <= p.y[k] : top - s.floor[p.cell[k]] < 0.5 || p.r[k] >= p.rad[Math.max(0, Math.min(p.rad.length - 1, Math.round(top + p.dy[k])))] - 2) continue;
      const a = k * 16, b = n * 16;
      for (let q = 0; q < 16; q++) mat[b + q] = p.mat[a + q];
      mat[b + 13] = y;
      col[n * 3] = p.col[k * 3]; col[n * 3 + 1] = p.col[k * 3 + 1]; col[n * 3 + 2] = p.col[k * 3 + 2];
      n++;
    }
    this.set(this.sand, n);
  }
}
