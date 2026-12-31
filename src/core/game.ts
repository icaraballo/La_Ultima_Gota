import { config as defaultConfig, type Config } from './config';
import { CONTENT_IDS, isSolid, type ContentId } from './contents';
import { Glass } from './glass-state';
import { getLiquid } from './liquids';
import { Faucet } from './pour';
import { createRng, type Rng } from './rng';
import { createHeap, SOLID_PX_RADIUS, type Heap } from './solids';
import { getVessel, VESSEL_IDS, type VesselId } from './vessels';

// La partida: jugadores, turnos, rondas y eliminación. Recibe pulsaciones (press/release) y
// avanza con step(dt) a paso fijo; quien dibuja solo lee su estado.
// Una sola pulsación por turno (decisión del 19-10-2026): al soltar, el turno acaba en cuanto
// termina de caer lo echado. Si eso desborda, pierde quien echó.
// Orden fijo (19-10-2026): el de la lista o sorteado una vez; tras un desborde empieza el
// siguiente al eliminado. Vaso y líquido se mantienen salvo que se pida otra combinación.
// Con canicas o monedas el vaso se queda vacío de líquido y manda `pile`: tocar echa una pieza,
// mantener echa un puñado, y desborda quien hace que una acabe fuera.

/**
 * - `turno`: pantalla «Turno de X», esperando a «¡Listo!» (para pasar el móvil).
 * - `echando`: el jugador echa (una pulsación); al soltar y caer todo, pasa al siguiente.
 * - `desborde`: alguien ha desbordado y está eliminado; esperando «Siguiente ronda».
 * - `fin`: queda uno, el ganador.
 */
export type Phase = 'turno' | 'echando' | 'desborde' | 'fin';

export interface Player {
  name: string;
  alive: boolean;
}

/** Lo que pasó en cada turno; de aquí saldrán las estadísticas del final (fase 4). */
export interface TurnRecord {
  round: number;
  player: number;
  /** Volumen que llegó al vaso en el turno (con sólidos, cuántas piezas echó). */
  poured: number;
  /** Cómo quedó el vaso al pasar (o al desbordar). */
  volumeAfter: number;
  /** Segundos desde «¡Listo!» hasta que empezó a echar (lo que dudó). */
  hesitation: number;
  /** Segundos que mantuvo pulsado. */
  held: number;
  overflowed: boolean;
  /** Lo cerca que quedó de desbordar, de 0 a 1 (null con canicas o monedas). */
  danger: number | null;
  /** Se le acabó el tiempo y la gota cayó sola. */
  timedOut: boolean;
}

export interface GameOptions {
  seed: number;
  /** Vaso y líquido, o 'aleatorio' (se sortea una vez, al crear la partida). Por defecto,
   * cilindro y agua. */
  vessel?: VesselId | 'aleatorio';
  content?: ContentId | 'aleatorio';
  /** Barajar el orden de la lista una sola vez, al crear la partida. */
  randomOrder?: boolean;
  /** Segundos para empezar a echar desde «¡Listo!» (0 o nada = sin límite). Si se agotan, cae
   * una gota sola (o una pieza): saltarse el turno sería un premio por esperar. */
  turnTime?: number;
}

const combo = (v: VesselId, c: ContentId) => `${v}:${c}`;

export class Game {
  readonly players: Player[];
  phase: Phase = 'turno';
  round = 0;
  /** Orden de toda la partida: la lista, o barajada una vez si se pidió. */
  readonly baseOrder: number[];
  /** Orden de esta ronda: los vivos de `baseOrder`, empezando por quien abre la ronda. */
  order: number[] = [];
  /** Posición en `order` de quien juega. */
  turn = 0;
  glass!: Glass;
  faucet!: Faucet;
  /** Las piezas, si se juega con canicas o monedas (si no, null). */
  pile: Heap | null = null;
  /** Lo que se juega en esta ronda (ya resuelto si era aleatorio). */
  vesselId!: VesselId;
  contentId!: ContentId;
  time = 0;
  /** El eliminado de la última ronda y el ganador al acabar. */
  loser: number | null = null;
  winner: number | null = null;
  readonly history: TurnRecord[] = [];
  /** Combinaciones de vaso y líquido ya jugadas en esta partida («copa:agua»). */
  readonly played = new Set<string>();
  /** Tiempo por turno (s); 0 = sin límite. */
  readonly turnTime: number;

  private rng: Rng;
  private pressedAt: number | null = null;
  /** Cuándo empezó la pulsación de este turno (no se borra al soltar). */
  private pressStartedAt: number | null = null;
  private releasedAt: number | null = null;
  private quietSince: number | null = null;
  /** Con piezas: quién echó la última. Si algo se cae antes de que el siguiente eche la suya, es
   * un derrumbe de lo de antes y la culpa es de ese, no del que acaba de coger el móvil (02-12-2026). */
  private lastDropper: number | null = null;
  private pouredThisTurn = 0;
  private turnStartedAt = 0;
  private lastDropAt = 0;
  /** Turnos ya jugados en esta ronda (la leche se calienta con ellos). */
  private turnsThisRound = 0;
  private timedOut = false;
  /** Se está escapando líquido por la fuga ahora mismo (para dibujar el chorrito). */
  leaking = false;
  /** Lo que duró la última pulsación (s), para el modo depuración. */
  lastHeld = 0;

  constructor(names: string[], options: GameOptions, private cfg: Config = defaultConfig) {
    if (names.length < cfg.minPlayers || names.length > cfg.maxPlayers) {
      throw new Error(`De ${cfg.minPlayers} a ${cfg.maxPlayers} jugadores`);
    }
    this.players = names.map(name => ({ name, alive: true }));
    this.rng = createRng(options.seed);
    const list = names.map((_, i) => i);
    this.turnTime = options.turnTime ?? 0;
    this.baseOrder = options.randomOrder ? this.rng.shuffle(list) : list;
    const { vessel = 'cilindro', content = 'agua' } = options;
    this.vesselId = vessel === 'aleatorio' ? VESSEL_IDS[Math.floor(this.rng.next() * VESSEL_IDS.length)] : vessel;
    this.contentId = content === 'aleatorio' ? CONTENT_IDS[Math.floor(this.rng.next() * CONTENT_IDS.length)] : content;
    this.startRound(null);
  }

  get current(): number {
    return this.order[this.turn];
  }

  get next(): number {
    return this.order[(this.turn + 1) % this.order.length];
  }

  get alive(): number[] {
    return this.players.flatMap((p, i) => (p.alive ? [i] : []));
  }

  /** Ha desbordado: el líquido pasa del límite o una pieza ha acabado fuera del vaso. */
  get overflowed(): boolean {
    return this.pile ? this.pile.out !== null : this.glass.overflowed;
  }

  /** Ya ha echado en este turno: no admite otra pulsación, solo espera a que caiga. */
  get poured(): boolean {
    return this.releasedAt !== null;
  }

  /** Está pulsando ahora mismo. */
  get pressing(): boolean {
    return this.pressedAt !== null;
  }

  /** Segundos que le quedan para empezar a echar, o null si no hay límite o ya ha empezado. */
  get timeLeft(): number | null {
    if (!this.turnTime || this.phase !== 'echando' || this.pressStartedAt !== null) return null;
    return Math.max(0, this.turnTime - (this.time - this.turnStartedAt));
  }

  /** «¡Listo!» en la pantalla de turno. */
  ready() {
    if (this.phase !== 'turno') return;
    this.phase = 'echando';
    this.aim(0, 0); // cada uno empieza con el vaso en el centro
    this.leaking = false;
    this.pouredThisTurn = 0;
    this.pressedAt = null;
    this.pressStartedAt = null;
    this.releasedAt = null;
    this.quietSince = null;
    this.timedOut = false;
    this.turnStartedAt = this.time;
  }

  /** Dónde está la boca del grifo respecto al eje del vaso (px). Con líquidos solo cambia el dibujo: el
   * nivel sube igual caiga donde caiga. */
  aimX = 0;
  aimZ = 0;

  /** Hasta dónde llega el grifo desde el eje del vaso (px). */
  get moveLimit(): number {
    return Math.max(0, this.glass.vessel.radius(1) * SOLID_PX_RADIUS - this.cfg.move.margin);
  }

  /** Mueve el vaso bajo el grifo: deja la boca en (x, z), en px desde el eje. Solo en tu turno. */
  aim(x: number, z: number) {
    if (this.phase !== 'echando') return;
    const d = Math.hypot(x, z), f = d > this.moveLimit ? this.moveLimit / d : 1;
    this.aimX = x * f;
    this.aimZ = z * f;
    if (this.pile) { this.pile.aimX = this.aimX; this.pile.aimZ = this.aimZ; }
  }

  press() {
    if (this.phase !== 'echando' || this.pressedAt !== null || this.poured) return;
    this.pressedAt = this.time;
    this.pressStartedAt = this.time;
    if (this.pile) {
      this.pile.drop();
      this.pouredThisTurn++;
      this.lastDropAt = this.time;
      this.lastDropper = this.current;
    }
  }

  release() {
    if (this.pressedAt === null) return;
    if (this.phase === 'echando') {
      if (this.pile) { /* las piezas ya han salido al pulsar y al mantener */ }
      else if (this.faucet.streaming) this.faucet.stopStream();
      else this.faucet.tap();
      this.releasedAt = this.time;
      this.lastHeld = this.time - this.pressedAt;
    }
    this.pressedAt = null;
  }

  /** «Siguiente ronda» tras un desborde: nueva ronda, o fin si solo queda uno. Con
   * `newCombination`, la ronda se juega con un vaso y un contenido sorteados entre los que aún no
   * se han jugado (si ya han salido todos, entre todos menos el de la ronda que acaba). */
  continue(newCombination = false) {
    if (this.phase !== 'desborde') return;
    const alive = this.alive;
    if (alive.length === 1) {
      this.winner = alive[0];
      this.phase = 'fin';
      return;
    }
    if (newCombination) {
      const all = VESSEL_IDS.flatMap(v => CONTENT_IDS.map(c => [v, c] as const));
      let choices = all.filter(([v, c]) => !this.played.has(combo(v, c)));
      if (!choices.length) choices = all.filter(([v, c]) => combo(v, c) !== combo(this.vesselId, this.contentId));
      [this.vesselId, this.contentId] = choices[Math.floor(this.rng.next() * choices.length)];
    }
    this.startRound(this.loser);
  }

  step(dt: number) {
    this.time += dt;
    const { cfg } = this;

    // Se acabó el tiempo sin empezar: cae una gota sola (un toque).
    if (this.timeLeft === 0) {
      this.timedOut = true;
      this.press();
      this.release();
    }

    const holding = this.phase === 'echando' && this.pressedAt !== null && !this.poured
      && (this.time - this.pressedAt) * 1000 >= cfg.tapThresholdMs;
    const { pile } = this;
    if (holding && !pile && !this.faucet.streaming) this.faucet.startStream();
    // Mantener con piezas: un puñado, una cada `interval`.
    if (holding && pile && this.time - this.lastDropAt >= cfg.solids.interval) {
      pile.drop();
      this.pouredThisTurn++;
      this.lastDropAt = this.time;
      this.lastDropper = this.current;
    }

    const wasOverflowed = this.overflowed;
    if (pile) {
      // Entre turnos el montón se queda quieto: solo se mueve mientras alguien echa (y al caer).
      if (this.phase === 'echando' || this.phase === 'desborde') pile.step(dt);
      // Salvo la arena en el vaso con fuga: se escapa siempre, también en el pase del móvil.
      else if (this.phase === 'turno' && pile.kind === 'arena' && pile.vessel.leaks) pile.step(dt, false);
    } else {
      const arrived = this.faucet.step(dt);
      this.glass.step(dt);
      this.glass.add(arrived, this.faucet.arrivedFoam);
      // Vaso con fuga (pedido de Iñigo, 31-12-2026): es un agujero, así que sale siempre, en el pase del móvil y mientras se
      // echa (dudando, apretando o soltando), sin tope; solo para al llegar al agujero o al desbordar.
      this.leaking = false;
      if (this.glass.vessel.leaks && (this.phase === 'turno' || this.phase === 'echando') && !this.overflowed) {
        const floor = this.glass.vessel.heightToVolume(cfg.leak.height);
        const sale = this.glass.leak(cfg.leak.rate * dt, floor);
        this.leaking = sale > 0;
      }
      // Leche al fuego: sube sola mientras el jugador duda, echa o aún cae algo, cada turno un poco más rápido.
      const { rise, riseGrow } = this.glass.liquid;
      if (rise > 0 && this.phase === 'echando' && (!this.poured || !this.faucet.quiet)) {
        const escala = cfg.milkRiseScaleByVessel[this.glass.vessel.id] ?? 1;
        this.glass.add(rise * escala * (1 + riseGrow * this.turnsThisRound) * dt);
      }
      if (this.phase === 'echando') this.pouredThisTurn += arrived;
    }

    if (!wasOverflowed && this.overflowed && this.phase === 'echando') {
      this.faucet.stopStream();
      this.pressedAt = null;
      // Con piezas, lo que se cae antes de que este jugador eche nada viene del turno anterior.
      const culpa = pile && this.pouredThisTurn === 0 && this.lastDropper !== null ? this.lastDropper : this.current;
      this.record(true, culpa);
      this.loser = culpa;
      this.players[culpa].alive = false;
      this.phase = 'desborde';
    }

    // Ya ha echado y no cae nada: tras una pausa corta para ver cómo queda, siguiente turno.
    const quiet = pile
      ? pile.settled || this.time - this.releasedAt! >= cfg.solids.maxSettle
      : this.faucet.quiet;
    if (this.phase === 'echando' && this.poured) {
      if (!quiet) this.quietSince = null; // si vuelve a moverse, la pausa empieza de cero
      else {
        this.quietSince ??= this.time;
        if (this.time - this.quietSince >= cfg.turnEndDelay) {
          this.record(false);
          this.turn = (this.turn + 1) % this.order.length;
          this.turnsThisRound++;
          this.phase = 'turno';
        }
      }
    }
  }

  /** Ronda nueva con los vivos en el orden de la partida. Tras un desborde, empieza el primer
   * vivo detrás del eliminado (en círculo). */
  private startRound(after: number | null) {
    this.round++;
    const base = this.baseOrder;
    let start = 0;
    if (after !== null) {
      const p = base.indexOf(after);
      for (let k = 1; k <= base.length; k++) {
        const i = (p + k) % base.length;
        if (this.players[base[i]].alive) { start = i; break; }
      }
    }
    this.order = [...base.slice(start), ...base.slice(0, start)].filter(i => this.players[i].alive);
    this.turn = 0;
    this.turnsThisRound = 0;
    this.loser = null;
    this.pressedAt = null;
    this.lastDropper = null;
    this.played.add(combo(this.vesselId, this.contentId));
    // Con sólidos, el vaso de líquido se queda vacío (lo usa el dibujo para el cristal).
    const id = this.contentId;
    const liquid = getLiquid(isSolid(id) ? 'agua' : id);
    const vessel = getVessel(this.vesselId);
    this.glass = new Glass(vessel, liquid, this.rng, this.cfg);
    this.faucet = new Faucet(liquid, this.rng, this.cfg);
    this.pile = isSolid(id) ? createHeap(id, vessel, this.rng, this.cfg) : null;
    this.phase = 'turno';
  }

  private record(overflowed: boolean, player = this.current) {
    this.history.push({
      round: this.round,
      player,
      poured: this.pouredThisTurn,
      volumeAfter: this.glass.volume,
      hesitation: (this.pressStartedAt ?? this.time) - this.turnStartedAt,
      held: this.releasedAt !== null ? this.lastHeld : this.time - (this.pressStartedAt ?? this.time),
      overflowed,
      danger: this.pile ? null : this.glass.danger,
      timedOut: this.timedOut,
    });
  }
}
