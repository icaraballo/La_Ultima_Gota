import type { Config } from './config';
import type { Rng } from './rng';
import type { Vessel } from './vessels';
import { HOLE_ANGLE, SOLID_PX_PER_H, SOLID_PX_RADIUS, TABLE_Y, type Out } from './solids-geo';

// La arena (v0.19.0): un mapa de alturas visto desde arriba. Cada celda guarda hasta dónde llega la
// arena en ese punto, y lo que pasa de la ladera que aguanta (`sand.slope`) resbala a las celdas de al
// lado. Así hace conos y aludes en todas las direcciones por una fracción de lo que costaban mil
// granos con física. Los granos que se ven son del dibujo, salvo los que van por el aire.
// Unidades: píxeles del motor (el vaso recto mide 250 de alto y 77,5 de radio); y hacia arriba.

/** Celdas por lado. */
export const SAND_N = 44;
const G = 1000; // px/s²

export interface Grain { x: number; y: number; z: number; vx: number; vy: number; vz: number; n: number; fuera: boolean }

/** Lo que el dibujo necesita de la arena (la repetición guarda copias). */
export interface SandView {
  /** Lado de la celda (px). */
  cell: number;
  /** Altura de la arena en cada celda (px); igual a `floor` = vacía. */
  top: Float32Array;
  floor: Float32Array;
  /** 1 = la celda está dentro del vaso. */
  inside: Uint8Array;
  falling: Grain[];
  /** Granos que han acabado en la mesa. */
  table: Grain[];
  /** Cambia cada vez que cambia `top`: el dibujo solo rehace la malla entonces. */
  version: number;
}

export class Sand implements SandView {
  readonly kind = 'arena' as const;
  readonly pieces: never[] = [];
  out: Out | null = null;
  drops = 0;
  /** Dónde está la boca del grifo respecto al eje del vaso (px). */
  aimX = 0;
  aimZ = 0;

  readonly cell: number;
  readonly top = new Float32Array(SAND_N * SAND_N);
  readonly floor = new Float32Array(SAND_N * SAND_N);
  readonly inside = new Uint8Array(SAND_N * SAND_N);
  falling: Grain[] = [];
  table: Grain[] = [];
  version = 0;

  /** Lo que mira el dibujo: ella misma (en la repetición, una copia). */
  get arena(): SandView { return this; }

  /** Hasta dónde puede subir la arena en cada celda: bajo el hombro de la botella hay techo. */
  private ceil = new Float32Array(SAND_N * SAND_N);
  /** Celdas pegadas al borde del vaso: por ahí rebosa. */
  private rim: number[] = [];
  private holeCells: number[] = [];
  private readonly hPx: number;
  /** Volumen de un grano (px³). */
  private readonly grain: number;
  private readonly rMax: number;
  private calmFor = 0;
  private spilling = 0;
  private spill = 0;
  private leakAcc = 0;
  private count = 0;
  private active = false;

  constructor(readonly vessel: Vessel, private rng: Rng, private cfg: Config) {
    const N = SAND_N;
    this.hPx = SOLID_PX_PER_H * vessel.height;
    const rad = (y: number) => vessel.radius(Math.min(1, Math.max(0, y / this.hPx))) * SOLID_PX_RADIUS;
    let rMax = 0, vol = 0;
    for (let y = 0; y <= this.hPx; y++) { rMax = Math.max(rMax, rad(y)); vol += Math.PI * rad(y) ** 2; }
    this.rMax = rMax;
    this.cell = 2 * rMax / N;
    this.grain = vol * cfg.sand.clump / cfg.sand.grains;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, r = Math.hypot(this.center(i), this.center(j));
      let y = 0;
      while (y <= this.hPx && rad(y) < r) y++;
      if (y > this.hPx) continue;
      this.inside[k] = 1;
      this.floor[k] = this.top[k] = y;
      while (y <= this.hPx && rad(y) >= r) y++;
      this.ceil[k] = y > this.hPx ? Infinity : y;
    }
    for (let k = 0; k < N * N; k++) {
      if (!this.inside[k] || this.ceil[k] !== Infinity) continue;
      if ([k - 1, k + 1, k - N, k + N].some(q => !this.inside[q] || this.ceil[q] !== Infinity)) this.rim.push(k);
    }
    if (vessel.leaks) {
      const hy = cfg.leak.height * this.hPx, r = rad(hy);
      const hx = Math.sin(HOLE_ANGLE) * r, hz = Math.cos(HOLE_ANGLE) * r;
      for (let k = 0; k < N * N; k++) {
        if (this.inside[k] && Math.hypot(this.center(k % N) - hx, this.center(Math.floor(k / N)) - hz) < 14) this.holeCells.push(k);
      }
    }
  }

  private center(i: number) { return -this.rMax + (i + 0.5) * this.cell; }
  private at(x: number, z: number) {
    const f = (v: number) => Math.max(0, Math.min(SAND_N - 1, Math.floor((v + this.rMax) / this.cell)));
    return f(z) * SAND_N + f(x);
  }

  /** Un puñado: un chorrito de granos desde la boca del grifo. */
  drop() {
    this.drops++;
    const { rng, cfg: { sand: s, solids } } = this;
    const ancho = Math.min(9, this.vessel.radius(1) * SOLID_PX_RADIUS * 0.4);
    for (let i = 0; i < s.grains; i++) {
      this.falling.push({
        x: this.aimX + rng.signed() * ancho, y: solids.spawnHeight + i * s.stagger, z: this.aimZ + rng.signed() * ancho,
        vx: 0, vy: -100, vz: 0, n: this.count++, fuera: false,
      });
    }
    this.calmFor = 0;
  }

  /** Avanza dt segundos. Con `juzgar` a false (el pase del móvil) nadie pierde. */
  step(dt: number, juzgar = true) {
    if (this.vessel.leaks && !this.out) this.leak(dt);
    let cae = false;
    for (const g of this.falling) {
      g.vy -= G * dt;
      g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
      if (g.fuera) continue;
      cae = true;
      const k = this.at(g.x, g.z);
      if (g.y <= this.top[k]) { this.land(k); g.n = -1; }
    }
    const mesa = this.falling.filter(g => g.n >= 0 && g.fuera && g.y <= TABLE_Y + 3);
    for (const g of mesa) { g.n = this.settleOnTable(g); this.table.push(g); }
    while (this.table.length > this.cfg.sand.tableKept) this.table.shift();
    this.falling = this.falling.filter(g => g.n >= 0 && !(g.fuera && g.y <= TABLE_Y + 3) && !mesa.includes(g));

    const paso = this.active ? this.slide() : 0;
    this.active = paso > 0.05;
    // Por la fuga siempre se mueve algo: solo cuenta lo que resbala de verdad, o el turno no acabaría.
    const mueve = paso > (this.vessel.leaks ? 0.8 : 0.05);
    if (juzgar) this.judge(dt);
    if (this.out) this.pourOver();
    this.calmFor = cae || mueve ? 0 : this.calmFor + dt;
  }

  /** Un grano llega: se reparte en un corro, porque en una sola celda levantaría un pico. */
  private land(k: number) {
    const sitios: number[] = [];
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
      const q = k + b * SAND_N + a;
      if (a * a + b * b <= 10 && this.inside[q] && this.top[q] < this.ceil[q] && Math.abs(this.top[q] - this.top[k]) < 40) sitios.push(q);
    }
    if (!sitios.length) sitios.push(k);
    for (const q of sitios) this.top[q] += this.grain / (this.cell * this.cell) / sitios.length;
    this.active = true;
    this.version++;
  }

  /** Lo que pasa de la ladera que aguanta resbala a la celda de al lado. Da lo que más se ha movido (px). */
  private slide() {
    const { top, floor, ceil, inside } = this, N = SAND_N, m1 = this.cfg.sand.slope * this.cell;
    let mayor = 0;
    for (let vez = 0; vez < 5; vez++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      if (!inside[k]) continue;
      for (let v = 0; v < 4; v++) {
        const a = i + (v === 1 ? 0 : 1), b = j + (v === 0 ? 0 : v === 3 ? -1 : 1);
        if (a >= N || b >= N || b < 0) continue;
        const q = b * N + a;
        if (!inside[q]) continue;
        const d = top[k] - top[q], m = v < 2 ? m1 : m1 * Math.SQRT2;
        if (d <= m && d >= -m) continue;
        const alta = d > 0 ? k : q, baja = d > 0 ? q : k;
        const pasa = Math.min((Math.abs(d) - m) * 0.25, top[alta] - floor[alta], ceil[baja] - top[baja]);
        if (pasa <= 0.001) continue;
        top[alta] -= pasa; top[baja] += pasa;
        if (vez === 4 && pasa > mayor) mayor = pasa;
      }
    }
    this.version++;
    return mayor;
  }

  /** Rebosa por el borde o tapa la boca del grifo, un cuarto de segundo seguido. */
  private judge(dt: number) {
    if (this.out) return;
    const boca = this.at(this.aimX, this.aimZ);
    let peor = -1;
    if (this.top[boca] > this.cfg.solids.mouthHeight) peor = boca;
    else for (const k of this.rim) if (this.top[k] > this.hPx + 2.5 && (peor < 0 || this.top[k] > this.top[peor])) peor = k;
    this.spilling = peor < 0 ? 0 : this.spilling + dt;
    if (this.spilling < 0.25) return;
    this.out = { kind: 'arena', x: this.center(peor % SAND_N), y: this.top[peor], z: this.center(Math.floor(peor / SAND_N)), w: 5 };
  }

  /** Tras rebosar, lo que pasa del borde cae por fuera. */
  private pourOver() {
    for (const k of this.rim) {
      const sobra = this.top[k] - this.hPx;
      if (sobra <= 0) continue;
      this.top[k] = this.hPx;
      this.active = true;
      this.spill += sobra * this.cell * this.cell;
      if (this.spill < this.grain) continue;
      this.spill -= this.grain;
      const x = this.center(k % SAND_N), z = this.center(Math.floor(k / SAND_N)), r = Math.hypot(x, z) || 1;
      const f = (this.vessel.radius(1) * SOLID_PX_RADIUS + 6) / r;
      this.falling.push({ x: x * f, y: this.hPx, z: z * f, vx: x / r * 35, vy: 30, vz: z / r * 35, n: this.count++, fuera: true });
    }
  }

  /** Vaso con fuga: sale siempre, grano a grano, mientras haya arena a la altura del agujero. */
  private leak(dt: number) {
    const hy = this.cfg.leak.height * this.hPx;
    this.leakAcc = Math.min(1, this.leakAcc + this.cfg.sand.leakRate * dt);
    if (this.leakAcc < 1) return;
    const altas = this.holeCells.filter(k => this.top[k] > hy);
    if (!altas.length) return;
    this.leakAcc = 0;
    for (const k of altas) this.top[k] -= this.grain / (this.cell * this.cell) / altas.length;
    this.active = true;
    this.version++;
    const r = this.vessel.radius(this.cfg.leak.height) * SOLID_PX_RADIUS + 6, sx = Math.sin(HOLE_ANGLE), sz = Math.cos(HOLE_ANGLE);
    const v = 55 + this.rng.next() * 25;
    this.falling.push({ x: sx * r, y: hy, z: sz * r, vx: sx * v, vy: 0, vz: sz * v, n: this.count++, fuera: true });
  }

  /** Altura a la que queda en la mesa: encima de los que ya hay ahí. */
  private settleOnTable(g: Grain) {
    let y = TABLE_Y + 3;
    for (const o of this.table) if (Math.hypot(o.x - g.x, o.z - g.z) < 5) y = Math.max(y, o.y + 3);
    // Si la pila es alta, rueda hacia un lado.
    const alto = y - TABLE_Y;
    if (alto > 8) {
      const a = this.rng.next() * Math.PI * 2;
      g.x += Math.cos(a) * alto; g.z += Math.sin(a) * alto;
      y = TABLE_Y + 3 + this.rng.next() * 4;
    }
    g.y = y;
    return g.n;
  }

  get settled() { return this.calmFor >= this.cfg.solids.calmTime; }

  /** Altura de la arena bajo la boca del grifo (px), para el aro que marca dónde cae. */
  heightAt(x: number, z: number) { return this.top[this.at(x, z)]; }

  get fill() {
    let max = 0;
    for (let k = 0; k < this.top.length; k++) if (this.inside[k] && this.top[k] > this.floor[k] + 0.5) max = Math.max(max, this.top[k]);
    return { count: this.drops, height: max / this.hPx };
  }
}
