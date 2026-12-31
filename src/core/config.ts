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
   * Canicas, monedas y dados, en 3D desde la v0.19.0 (UG-DESIGN §7.4). Tamaños en píxeles del motor (el
   * vaso recto mide 250 de alto y 155 de ancho). interval (s): una tanda cada tanto al mantener. El turno
   * acaba cuando nada se mueve más rápido que calmSpeed (px/s) durante calmTime (s), o a los maxSettle s.
   * En 3D caben muchas más piezas que en el corte plano de antes: por eso son más grandes, y en los
   * vasos de cuello estrecho, donde no pueden crecer, cada toque echa varias (`solidCount`).
   */
  solids: {
    marbleMin: 20, marbleMax: 29, marbleBounce: 0.25, marbleFriction: 0.1,
    dieSize: 42, dieFriction: 0.35,
    coinScale: 3.2, coinFriction: 0.3,
    /** Vueltas del motor por paso: más, montones más firmes y más caros. */
    iterations: 12,
    interval: 0.3, spawnHeight: 306,
    /** Las canicas nacen dentro de la tolva y salen por la boca. Alturas absolutas (px sobre el fondo del
     * vaso): el grifo está siempre a la misma altura, sea cual sea el vaso. */
    marbleSpawnHeight: 345,
    /** Altura de la boca de la tolva (250 del vaso recto + 56): si el montón llega ahí, taponas y pierdes. */
    mouthHeight: 306,
    /** sleepSpeed: por debajo de esto (en centésimas y rad/s) una pieza posada se duerme y deja de costar. */
    calmSpeed: 8, sleepSpeed: 0.2, calmTime: 0.4, maxSettle: 8,
  },
  /** Tamaño de las piezas en cada vaso (×) y piezas por toque; lo que no está, 1. */
  solidScale: {
    canicas: { copa: 0.85, botella: 0.68, pecera: 1, tarta: 0.95, chupito: 0.6, fuga: 0.72, barril: 0.95, tubo: 0.66, matraz: 0.6 },
    monedas: { copa: 0.78, botella: 0.52, pecera: 0.9, tarta: 0.95, chupito: 0.78, barril: 0.95, tubo: 0.63, matraz: 0.41 },
    dados: { copa: 0.78, botella: 0.56, pecera: 0.9, tarta: 0.85, chupito: 0.6, barril: 0.88, tubo: 0.61, matraz: 0.48 },
  } as Record<'canicas' | 'monedas' | 'dados', Record<string, number>>,
  /** Grosor de las monedas (×; el real es 1). Más gordas donde el cuello las obliga a ser pequeñas: si no,
   * hacían falta más de 150 para llenar la botella. */
  coinFat: { botella: 3.8, matraz: 3.6 } as Record<string, number>,
  solidCount: {
    canicas: { botella: 2, matraz: 2, fuga: 3 },
    monedas: { cilindro: 2, copa: 2, botella: 4, pecera: 3, tarta: 2, fuga: 2, esmerilado: 2, barril: 2, tubo: 2, matraz: 3 },
    dados: { botella: 3, matraz: 3 },
  } as Record<'canicas' | 'monedas' | 'dados', Record<string, number>>,

  /**
   * Mover el vaso (v0.19.0), con todo; con líquidos es solo el gesto (31-12-2026, decisión de Iñigo): la boca del grifo se queda a `margin` px del borde
   * como poco, para que lo que cae entre.
   */
  move: { margin: 14 },

  /**
   * Arena (v0.19.0, mapa de alturas). clump: lo que echa un toque, en fracción de lo que cabe en el vaso
   * (así dura parecido en todos). grains: granos de cada puñado, solo a la vista. stagger: separación (px)
   * entre granos al caer. slope: ladera que aguanta (0,67 ≈ 34°). leakRate: granos por segundo que salen
   * por el agujero del vaso con fuga. tableKept: granos que se quedan en la mesa como mucho.
   */
  sand: { clump: 0.028, grains: 40, stagger: 2.4, slope: 0.67, leakRate: 1.1, tableKept: 260 },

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
   * hueco en la pared (px del motor): caben las canicas pequeñas (monedas y dados, no), una cada `piecePause` s
   * como mucho; las que salen por ahí no eliminan.
   */
  leak: { height: 0.45, rate: 0.002, sizePx: 44, piecePause: 5 },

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
