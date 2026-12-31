// Todos los números de jugabilidad (§10 del documento de arranque). Nada de valores a fuego en
// el resto del código: se ajustan aquí o, desde la fase 2, con los sliders del modo depuración.
// Volúmenes relativos a la capacidad del vaso: 1 = lleno hasta el borde.

export const config = {
  /** Pasos de lógica por segundo (paso fijo, igual en un móvil lento que en uno rápido). */
  stepsPerSecond: 60,

  /** Por debajo de esto (ms) la pulsación es un toque; por encima, chorro. */
  tapThresholdMs: 180,

  /** Volumen base de una gota (~40 gotas para llenar un cilindro). Era 0,006 (el documento):
   * con una pulsación por turno, «solo tocar» alargaba la ronda de 4 a ~31 vueltas; con 0,025,
   * ~7,5 si todos tocan y ~2,3 si echan chorro (objetivo: 3–6). Bots, 19-10-2026. */
  dropVolume: 0.0345,
  /** Variación de cada gota: ±30 %. */
  dropVariance: 0.30,
  /** Probabilidad de que un toque suelte 1, 2 o 3 gotas. Una sola desde v0.17.12: los testers
   * veían «a veces echa dos gotas» como un fallo. dropVolume pasó de 0,025 a 0,0345 (= 0,025 × el
   * 1,38 gotas que echaba de media un toque) para que la duración de la ronda no cambie. */
  dropCountWeights: [1, 0, 0],
  /** Separación entre las gotas de un mismo toque (s). */
  dropInterval: 0.09,

  /** Caudal máximo del chorro (volumen/s): lleno en unos 8 s a tope. */
  flowMax: 0.12,
  /** Lo que tarda el chorro en coger fuerza (s): caudal(t) = máx · (1 − e^(−t/τ)). */
  flowRampTau: 0.6,
  /** Fluctuación suave del caudal: ±15 %. */
  flowNoise: 0.15,
  /** Cuántas veces por segundo cambia de rumbo la fluctuación. */
  flowNoiseRate: 1.5,
  /** Por debajo de este caudal (volumen/s) el grifo se da por cerrado al soltar. */
  flowCutoff: 0.002,

  /** Lo que tarda el líquido en caer del grifo al vaso (s). */
  fallTime: 0.35,

  /** Pausa tras caer lo echado antes de pasar al siguiente turno (s), para ver cómo queda. */
  turnEndDelay: 0.8,

  /** Variación oculta del menisco en cada ronda: ±50 % (era ±10 %; v0.17.11, para que el abombado no delate la última gota). */
  meniscusVariance: 0.5,
  /** Desde qué llenado empieza la vibración de cercanía (fase 6). */
  nearBrimHapticStart: 0.85,

  minPlayers: 2,
  maxPlayers: 10,

  /**
   * flowMul: multiplica el caudal. inertia (s): al soltar sigue cayendo caudal × inercia.
   * meniscus: cuánto se abomba sobre el borde, en ALTURA relativa (1 = alto del vaso): en el
   * cuello de la botella ese margen es muy poco volumen. foamPerFlow: espuma por volumen echado
   * a caudal máximo (las gotas, un 5 %). foamDecay (1/s): lo rápido que se asienta.
   * rise (volumen/s): sube sola durante el turno, de «¡Listo!» a soltar (leche al fuego, v0.9.0);
   * riseGrow: cuánto más rápido en cada turno de la ronda (0,15 = +15 % por turno).
   */
  /**
   * Canicas y monedas (UG-DESIGN §7.4), valores de serie del prototipo. Tamaños en píxeles del
   * motor (el vaso mide 250 de alto y 155 de ancho). interval (s): una pieza cada tanto al
   * mantener. spawnHeight: altura absoluta (sobre el fondo del vaso) donde nacen las monedas. El turno acaba cuando nada se
   * mueve más rápido que calmSpeed durante calmTime (s), o a los maxSettle s de soltar.
   * calmSpeed 0.05 y calmTime 0.6 (eran 0.15 y 0.3, 02-12-2026): con los de antes el montón se daba
   * por quieto mientras una pieza aún se deslizaba, y se caía ya en el turno del siguiente.
   * coinScale 2.4 (era 1.6, decidido el 20-10-2026): con 1.6 una ronda de monedas en el recto
   * pedía ~260 piezas y ~55 turnos. Con 2.4, ~90 en el recto, ~57 en la copa y 12–22 en la
   * botella (las grandes se atascan en el cuello), y el paso de física cuesta un tercio.
   * coinScale 3.2 (v0.15.0, simulador de bots del 23-10-2026): con 2.4 las monedas daban 7–10
   * vueltas en los vasos anchos (bot aleatorio, 4 jugadores); con 3.2, 3–5.
   */
  solids: {
    marbleMin: 12, marbleMax: 19, marbleBounce: 0.3, marbleFriction: 0.04,
    coinScale: 3.2, coinFriction: 0.45, wallFriction: 0.25,
    interval: 0.22, spawnHeight: 300,
    /** Las canicas nacen dentro de la tolva y salen por la boca. Las tres alturas son absolutas (px
     * del motor sobre el fondo del vaso): el grifo está siempre a la misma altura, sea cual sea el
     * vaso (el chupito, más bajo, tiene la boca mucho más arriba que su borde). */
    marbleSpawnHeight: 345,
    /** Altura de la boca de la tolva (250 del vaso recto + 56): si el montón llega ahí, taponas y pierdes. */
    mouthHeight: 306,
    calmSpeed: 0.05, calmTime: 0.6, maxSettle: 10,
  },

  /** Arena (boceto 31-12-2026): granos de polígono, mucho roce y nada de rebote, para que hagan cono y se
   * apelmacen. Cada toque (o cada `solids.interval` mantenido) echa un chorrito de `clump` granos en columna. */
  sand: { grainMin: 3, grainMax: 4.6, clump: 30, stagger: 5.5, friction: 0.9, frictionStatic: 1.2, frictionAir: 0.012,
    /** Vaso con fuga: granos por segundo que salen por el agujero, siempre (como el líquido), mientras haya arena a esa altura. */
    leakRate: 1,
    /** Los granos escapados que se quedan en la mesa como mucho: al pasar, desaparece el más antiguo. */
    leakKept: 60,
  },

  /** Granos por puñado en los vasos que no usan `sand.clump`: en los pequeños, 30 llenan demasiado deprisa.
   * En el de fuga, 36 para compensar lo que se escapa. Simulado el 31-12-2026: aleatorio, de 3,0 a 3,7 vueltas. */
  sandClumpByVessel: { chupito: 10, tubo: 15, matraz: 15, copa: 20, botella: 24, tarta: 26, fuga: 36 } as Record<string, number>,

  /**
   * Tamaño de las monedas en los vasos que no usan `solids.coinScale` (v0.15.0). La botella va al
   * revés que los demás: las monedas grandes se atascan en el cuello y la ronda se acaba enseguida
   * (×2.4: 1,6 vueltas; ×3.2: 0,7 y el 30 % lo pierde el primero; ×2.0: 5,0). Es muy sensible.
   * v0.17.12: con el tapón en la boca del grifo (el montón que la toca pierde) las monedas dan
   * rondas más cortas en los vasos que amontonan por encima del borde; se achican en copa (2.4),
   * pecera y tarta (2.8) y botella (1.8). Simulador del 20-12-2026, 16 rondas (ver la nota de la versión).
   */
  coinScaleByVessel: { botella: 1.8, copa: 2.4, pecera: 2.8, tarta: 2.8 } as Record<string, number>,

  /**
   * Multiplicador de `rise` de la leche en los vasos que no suben al ritmo de serie (v0.17.0,
   * simulador del 12-11-2026, ver la nota de la versión). Solo la botella: el cuello deja muy poco
   * margen y la leche, que sube sola, la desbordaba el asiento 1 más de lo justo.
   */
  milkRiseScaleByVessel: { botella: 0.6 } as Record<string, number>,

  /**
   * Vaso con fuga: agujero a `height` (1 = borde). Es un agujero, así que se escapa `rate` por segundo
   * (volumen de vaso recto; 0,002 tras simular: a 0,006 el prudente tardaba 145 vueltas) siempre: en el pase del móvil y mientras se echa, apretando o no, sin tope y
   * nunca por debajo del agujero (31-12-2026; antes había un tope por pase). Con piezas, `sizePx` es el
   * hueco en la pared (px del motor): caben las canicas pequeñas y alguna moneda; las que salen por ahí
   * no eliminan.
   */
  leak: { height: 0.45, rate: 0.002, sizePx: 30 },

  /**
   * Esmerilado (v0.16.0, decisión de Iñigo del 26-10-2026; sustituye al desvío de la v0.11.0):
   * escarcha que desenfoca lo que hay detrás del cristal y manchas más opacas, distintas en cada
   * ronda. Solo cambia lo que se ve, no cuándo desborda.
   * strength: cuánta escarcha, de 0 (cristal normal) a 1 (a tope; de serie).
   * blur: desenfoque a tope (sigma de un gaussiano), en alto del vaso. tint: velo del color del
   * cristal a tope (0–1). Los dos se multiplican por strength.
   * spots: manchas por ronda. La primera cae entre dangerZone[0] y dangerZone[1] de alto (la zona
   * de peligro); las demás, entre zone[0] y zone[1]. spotX: el centro cae entre −spotX y spotX de
   * ancho (−1 izquierda, 1 derecha). spotH / spotS: radio de cada mancha en alto (fracción del
   * vaso) y en ancho, mínimo y máximo; spotScale los multiplica. spotOpacity: cuánto tapa el centro.
   */
  frosted: {
    strength: 1, blur: 0.075, tint: 0.4,
    spots: 3, dangerZone: [0.62, 0.9], zone: [0.08, 0.92], spotX: 0.55,
    spotH: [0.08, 0.17], spotS: [0.4, 0.72], spotScale: 1, spotOpacity: 0.9,
  },

  /**
   * Pantalla de arranque (v0.17.0, decisión de Iñigo del 10-11-2026): un vaso recto con agua que
   * no sube, con una gota que cae cada tanto. level: altura relativa del agua (1 = borde; a tres
   * cuartos, sin cúpula). dropEvery (s): segundos entre gota y gota.
   */
  intro: { level: 0.75, dropEvery: 2.4 },

  liquids: {
    agua: { flowMul: 1, inertia: 0.15, meniscus: 0.025, foamPerFlow: 0, foamDecay: 0.5, rise: 0, riseGrow: 0 },
    aceite: { flowMul: 0.8, inertia: 0.35, meniscus: 0.008, foamPerFlow: 0, foamDecay: 0.5, rise: 0, riseGrow: 0 },
    cerveza: { flowMul: 1, inertia: 0.15, meniscus: 0.02, foamPerFlow: 0.9, foamDecay: 0.5, rise: 0, riseGrow: 0 },
    // Leche al fuego: medio volumen de gota por segundo de duda al principio; +15 % por turno.
    leche: { flowMul: 1, inertia: 0.15, meniscus: 0.02, foamPerFlow: 0, foamDecay: 0.5, rise: 0.012, riseGrow: 0.15 },
    // Miel (30-12-2026, aprobada), con la maquinaria de la espuma: un montículo que baja despacio.
    miel: { flowMul: 0.5, inertia: 0.9, meniscus: 0.03, foamPerFlow: 0.45, foamDecay: 0.3, rise: 0, riseGrow: 0 },
  },
};

export type Config = typeof config;
