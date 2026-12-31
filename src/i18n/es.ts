// Todos los textos del juego. Nada de cadenas sueltas en el código: así se traduce añadiendo
// un fichero hermano (en.ts) con las mismas claves.

// Hoja ⓘ (§5.4 del diseño, textos aprobados el 19-10-2026). Sin números. Si cambian los valores
// de un vaso o un líquido en config.ts, revisar que sigan siendo ciertos.
const infoVasos = {
  cilindro: { texto: 'Sube siempre al mismo ritmo, del fondo al borde. Lo que ves es lo que hay.', nota: 'El vaso para aprender.' },
  copa: { texto: 'Estrecha abajo y ancha arriba. Al principio sube muy rápido; arriba parece que no sube nada.', nota: 'Cuidado: arriba la gente se confía y suelta chorros largos.' },
  botella: { texto: 'Cuerpo ancho y cuello estrecho. Tarda muchísimo en subir, pero en el cuello cada gota se nota y casi no aguanta abombado.', nota: 'Cuidado: el cuello.' },
  pecera: { texto: 'Panza ancha y boca estrecha. A medio llenar parece que falta muchísimo; en la boca, cada toque sube un montón.', nota: 'Cuidado: la boca.' },
  tarta: { texto: 'Tres pisos, cada uno más estrecho que el de abajo. Cada vez que cambias de piso, lo mismo sube mucho más deprisa, y el último se llena en nada.', nota: 'Cuidado: el salto de piso.' },
  barril: { texto: 'Con panza: sube rápido abajo, se frena en la barriga y vuelve a acelerar arriba.', nota: 'El final llega antes de lo que parece.' },
  tubo: { texto: 'Muy estrecho: cada gota sube mucho el nivel.', nota: 'Partidas cortísimas.' },
  matraz: { texto: 'Una bola abajo y un cuello fino. La bola tarda mucho en llenarse y, cuando el líquido entra en el cuello, el nivel se dispara.', nota: 'El final llega de golpe.' },
  chupito: { texto: 'Pequeño y bajo: se llena en una vuelta, a veces ni eso.', nota: 'Para una rápida.' },
  // Esmerilado: aprobado por Iñigo el 26-10-2026 (escarcha y manchas, v0.16.0).
  esmerilado: { texto: 'Cristal esmerilado, con manchas que cambian cada ronda. El nivel se intuye, pero no se lee hasta que llega arriba.', nota: 'Fíate del oído.' },
  fuga: { texto: 'Tiene un agujero a media altura. El líquido y la arena se escapan siempre, despacio y nunca por debajo del agujero. Las canicas más pequeñas también se cuelan.', nota: 'Cuidado: no te fíes de que baje.' },
};
const infoLiquidos = {
  agua: { texto: 'La de referencia. Corta casi en seco al soltar y se abomba un poco sobre el borde antes de rebosar.', nota: '' },
  aceite: { texto: 'Sale más despacio, pero es espeso y al soltar sigue cayendo un buen rato. Casi no se abomba: desborda en cuanto pasa del borde.', nota: 'Cuidado: suelta antes de lo que crees.' },
  miel: { texto: 'Cae despacio y sigue cayendo un buen rato. Al llegar forma un montículo que tarda en bajar.', nota: 'Cuidado: lo que aún cae también sube el nivel.' },
  leche: { texto: 'Sube sola durante tu turno, desde «¡Listo!» hasta que sueltas, y cada turno de la ronda un poco más deprisa porque se va calentando.', nota: 'Cuidado: dudar también llena.' },
  cerveza: { texto: 'A chorro hace mucha espuma, y la espuma también desborda. Se asienta en unos segundos, y el siguiente la ve bajar. Las gotas casi no hacen espuma.', nota: 'Cuidado: un chorro fuerte, aunque quede hueco.' },
};
// Canicas y monedas (v0.7.0): textos aprobados por Iñigo el 10-11-2026.
const infoSolidos = {
  canicas: { texto: 'Se echan canicas: un toque, una (dos en los vasos de cuello estrecho); mantener, un puñado. Mueve el vaso para elegir dónde caen. Son de tamaños distintos, así que a veces caben más y a veces menos, y las de arriba pueden rodar y caerse.', nota: 'Pierde quien tira una fuera del vaso.' },
  arena: { texto: 'Cae en chorrito y se amontona en cono, con la punta por encima del resto. Mueve el vaso para repartirla: si cargas un lado, rebosa antes por ahí.', nota: 'Cuidado: basta con que rebose por un sitio.' },
  dados: { texto: 'Cubos que se apilan y se apoyan unos en otros. Ruedan menos que las canicas: donde los dejas caer, casi se quedan. Mueve el vaso para elegir el sitio.', nota: 'Pierde quien tira uno fuera del vaso.' },
  monedas: { texto: 'Las ocho monedas de euro, bien gordas, de dos en dos o de tres en tres según el vaso. Mueve el vaso para elegir dónde caen. Se quedan cruzadas, dejan huecos y el montón se vuelve inestable, como una torre de bloques.', nota: 'Cuidado: un puñado puede tirar las de arriba.' },
};

export const es = {
  titulo: 'La Última Gota',
  lema: 'Entre todos llenáis un vaso. Quien lo desborda, pierde.',
  version: (v: string) => `v${v}`,
  /** El botón dice el modo al que pasas. */
  modoNoche: 'Modo noche',
  modoDia: 'Modo día',

  jugadores: 'Jugadores',
  jugadorN: (n: number) => `Jugador ${n}`,
  anadirJugador: '+ Añadir jugador',
  quitarJugador: 'Quitar',
  empezar: 'Empezar',
  jugar: 'Jugar',
  vaso: 'Vaso',
  liquido: 'Qué se echa',
  vasoYContenido: 'Vaso y qué se echa',
  elegir: (nombre: string) => `Elegir: ${nombre}`,
  azarTexto: 'Se sortea al empezar la partida.',
  vasos: { cilindro: 'Recto', copa: 'Copa', botella: 'Botella', pecera: 'Pecera', tarta: 'Tarta', chupito: 'Chupito', fuga: 'Con fuga', esmerilado: 'Esmerilado', barril: 'Barril', tubo: 'Tubo', matraz: 'Matraz', aleatorio: 'Azar' },
  liquidos: { agua: 'Agua', aceite: 'Aceite', cerveza: 'Cerveza', leche: 'Leche al fuego', miel: 'Miel', canicas: 'Canicas', monedas: 'Monedas', dados: 'Dados', arena: 'Arena', aleatorio: 'Azar' },
  vasoAzar: 'Vaso al azar',
  liquidoAzar: 'Qué se echa, al azar',
  empezarAleatorio: 'Empezar en orden aleatorio',
  tiempoPorTurno: 'Tiempo por turno',
  segundos: (n: number) => `${n} s`,
  segundosParaEchar: (n: number) => `Quedan ${n} segundos para echar`,
  combinacion: (liquido: string, vaso: string) => `${liquido} · ${vaso}`,

  turnoDe: (nombre: string) => `Turno de ${nombre}`,
  pasaElMovil: 'Pásale el móvil',
  listo: '¡Listo!',
  despues: (nombre: string) => `Después: ${nombre}`,
  zonaEchar: 'Toca: gota · Mantén: chorro',
  zonaPiezas: 'Toca: echa · Mantén: sigue echando',
  zonaMover: 'Arrastra el vaso para elegir dónde cae',
  /** Con líquidos el nivel sube igual caiga donde caiga: no se promete otra cosa. */
  zonaMoverLiquido: 'Arrastra el vaso para moverlo',
  ver3d: 'Ver en 3D',
  volverDe3d: 'Volver',
  ver3dAyuda: 'Arrastra para girar o mirar desde arriba',
  vasoMovible: 'El vaso. Arrástralo para moverlo',
  cayendo: '…',

  eliminado: (nombre: string) => `${nombre} ha dejado caer la última gota`,
  eliminadoPieza: (nombre: string, pieza: 'canicas' | 'monedas' | 'dados' | 'arena') =>
    `${nombre} ha echado ${pieza === 'arena' ? 'el último puñado' : `la última ${pieza === 'canicas' ? 'canica' : pieza === 'dados' ? 'pieza' : 'moneda'}`}`,
  quedan: (n: number) => `Quedan ${n}`,
  /** Frases con humor al eliminar (§7.1): salen al azar, sin repetir la anterior. Aprobadas por
   * Iñigo el 10-11-2026. Sin dígitos y sin comillas (app.ts las pone con «»). */
  frasesEliminado: [
    'La gota que colmó el vaso',
    'Te ha temblado el pulso',
    'Eso ya no cabía',
    'Se veía venir',
    'El vaso avisó',
    'Hasta aquí llegó el vaso',
    'Con un poquito menos, ni se nota',
    'Había otra forma de hacerlo',
    'La última siempre duele',
  ],
  camaraLenta: 'Cámara lenta',
  verOtraVez: 'Verlo otra vez',
  siguienteRonda: 'Siguiente ronda',
  combinacionAleatoria: 'Otra combinación al azar',
  verGanador: 'Ver ganador',
  gana: (nombre: string) => `¡Gana ${nombre}!`,
  revancha: 'Revancha',
  // Resumen del final (§7.2). Sin números: solo quién.
  resumenTitulo: 'La partida en datos',
  statGeneroso: 'Más generoso',
  statGenerosoTexto: 'Quien más echaba en cada turno',
  statRata: 'Más rata',
  statRataTexto: 'Quien menos echaba',
  statLimite: 'Al límite',
  statLimiteTexto: 'Dejó el vaso más a punto de rebosar y se salvó',
  statIndeciso: 'Más indeciso',
  statIndecisoTexto: 'Quien más tardaba en empezar a echar',
  cambiarJugadores: 'Cambiar jugadores',

  ajustes: 'Ajustes',
  ajusteSonido: 'Sonido',
  ajusteSonidoTexto: 'Grifo, gotas, el desborde y el ganador',
  ajusteVibracion: 'Vibración',
  ajusteVibracionTexto: 'Con cada gota, con el chorro y al desbordar',
  ajusteCercania: 'Aviso de borde',
  ajusteCercaniaTexto: 'Vibra más a menudo cuanto más lleno se ve el vaso',
  sinVibracion: 'Este móvil no deja vibrar a las páginas web (pasa en los iPhone).',
  ajustePantalla: 'Pantalla encendida',
  ajustePantallaTexto: 'No se apaga durante la partida',
  sinPantalla: 'Este navegador no deja mantener la pantalla encendida.',
  info: 'Vasos y líquidos',
  cerrar: 'Cerrar',
  vasosTitulo: 'Vasos',
  liquidosTitulo: 'Líquidos',
  solidosTitulo: 'Canicas y monedas',
  infoVasos,
  infoLiquidos,
  infoSolidos,
  infoPie: 'El vaso aguanta un poco por encima del borde… pero nunca exactamente lo mismo.',

  // Opinar y Privacidad (v0.7.3). Las preguntas son las del formulario de Google, en su orden
  // (los `entry`, en ui/opinion.ts). La privacidad dice lo mismo que el README: si cambia qué se
  // guarda o qué se envía, cambiar los dos (lo vigila tests/ui.test.ts).
  opinar: 'Opinar',
  opinionTitulo: '¿Qué te parece?',
  opinionPreguntas: [
    { texto: '¿Qué te ha gustado?', largo: true },
    { texto: '¿Qué te ha confundido o te ha sobrado?', largo: true },
    { texto: '¿Has encontrado algo raro o «roto»?', largo: true },
    { texto: 'Cuéntame lo que quieras', ayuda: 'Ideas, quejas, lo que se te ocurra', largo: true },
    { texto: 'Tu nombre', ayuda: 'Opcional, si quieres que te responda', largo: false },
    { texto: 'Correo u otro contacto', ayuda: 'Opcional', largo: false },
  ] as { texto: string; ayuda?: string; largo: boolean }[],
  enviar: 'Enviar',
  enviando: 'Enviando…',
  opinionVacia: 'Escribe algo en alguna pregunta antes de enviar.',
  opinionEspera: (s: number) => `Acabas de enviar una opinión. Espera ${s} s para mandar otra.`,
  opinionSinRed: 'No se ha podido enviar: parece que no hay conexión. Lo escrito sigue aquí; inténtalo en un rato.',
  opinionPrivacidad: 'Se envía a un formulario de Google con la versión y la partida. Nombre y contacto, solo si los pones.',
  gracias: '¡Enviado!',
  graciasTexto: 'Lo leo todo. Tu opinión ayuda a que el juego mejore.',
  volverAlJuego: 'Volver al juego',
  privacidad: 'Privacidad',
  // «Sobre este juego», dentro de Ajustes (v0.17.2), con los mismos apartados que en los otros juegos. Lo de guardar y enviar repite la privacidad: si
  // cambia una, cambiar la otra.
  sobreTitulo: 'Sobre este juego',
  sobreQue: '<b>Qué es.</b> Un juego para jugar entre varios con un solo móvil: entre todos llenáis un vaso y quien lo desborda, pierde.',
  sobreGuarda: '<b>Tu partida.</b> Los nombres y las opciones de la última partida, el tema y los ajustes se guardan solo en este móvil. No hay cuentas, servidor ni analítica.',
  sobreCreditos: '© 2026 Iñigo Caraballo · Todos los derechos reservados',
  entendido: 'Entendido',
  si: 'Sí',
  no: 'No',
  // «Atrás» en la app de Android.
  salirTitulo: '¿Salir de La Última Gota?',
  salirTexto: 'Cuando quieras, vuelves.',
  dejarPartida: '¿Dejar la partida?',
  dejarPartidaTexto: 'Se pierde la partida en curso.',
  privacidadTexto: [
    'La Última Gota <b>no tiene servidor, ni cuentas, ni analítica, ni cookies</b>.',
    'Guarda en tu dispositivo (en el navegador o dentro de la app) los nombres y las opciones de la última partida, el tema elegido y los ajustes. <b>Nada de eso sale de tu móvil</b>; si borras los datos del sitio o desinstalas la app, se borran.',
    'Si mandas una opinión, va a un <b>formulario de Google</b> (Google LLC) con la versión del juego y la partida (vaso, qué se echa y cuántos jugáis). Tu nombre y tu contacto, solo si los escribes. Se guarda mientras sirva para mejorar el juego o hasta que pidas borrarla.',
    'GitHub, que aloja la página, y Google, si opinas, <b>ven tu dirección IP</b>, como cualquier web.',
    '<b>Para borrar una opinión</b>, escribe a inigo.caraballo.apps@gmail.com (o desde «Opinar») con el asunto «Borrar datos de La Última Gota» y la fecha aproximada. Se borra todo lo que se envió con ella, también de cualquier copia, en un máximo de 30 días. Más detalle: <a href="https://icaraballo.github.io/La_Ultima_Gota/privacidad.html#borrar-datos" target="_blank" rel="noopener">Borrar tus datos</a>.',
  ],
};

export type Textos = typeof es;
