import { Sonido } from '../audio/sonido';
import { config } from '../core/config';
import { Observador } from '../core/eventos';
import { Game, type GameOptions, type Phase } from '../core/game';
import { computeStats } from '../core/stats';
import { CONTENT_IDS, isSolid, type ContentId } from '../core/contents';
import { LIQUID_IDS, type LiquidId } from '../core/liquids';
import { SOLID_IDS, type SolidId } from '../core/solids';
import { VESSEL_IDS, type VesselId } from '../core/vessels';
import { t } from '../i18n';
import { Barra2D } from '../render/barra-2d';
import { Escena3D } from '../render/escena-3d';
import { Grabadora, REPETICION } from '../render/repeticion';
import { aplicarTemas, guardarTema, LIQUIDOS, SOLIDOS, temaGuardado, type TemaId } from '../render/temas';
import { puedeVibrar, vibra, Vibracion } from '../haptics/vibracion';
import { sanearAjustes, type Ajustes } from './ajustes';
import { createDebug } from './debug';
import { esc } from './html';
import { iconos } from './iconos';
import { Demo, htmlIntro } from './intro';
import { botonOpinar, createOpinion, type DatosOpinion } from './opinion';
import { enApp, plugin, type PluginApp } from './nativo';
import { aEjesDeJuego, mantenerVertical } from './orientacion';
import { pedir as pedirPantalla, puedeMantener, soltar as soltarPantalla, volverAPedir } from './pantalla';
import { MAX_NOMBRE, sanearPreparacion, TIEMPOS, type Preparacion } from './preparacion';

// Pantallas: intro (al abrir), jugadores (con vaso y líquido, opciones y la hoja ⓘ), «Turno de X», el vaso,
// eliminado y el final (ganador, resumen y revancha), y la hoja de Ajustes (sonido y vibración).
// Sin «Cómo jugar» (decisión del 23-10-2026).

const DT = 1 / config.stepsPerSecond;

const K_PARTIDA = 'ultima-gota:partida';
function loadPrep(): Preparacion {
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem(K_PARTIDA) ?? 'null'); } catch { /* sin almacenamiento o JSON roto */ }
  return sanearPreparacion(saved);
}
function savePrep(p: Preparacion) {
  try { localStorage.setItem(K_PARTIDA, JSON.stringify(p)); } catch { /* sin almacenamiento */ }
}

const K_AJUSTES = 'ultima-gota:ajustes';
function loadAjustes(): Ajustes {
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem(K_AJUSTES) ?? 'null'); } catch { /* sin almacenamiento o JSON roto */ }
  return sanearAjustes(saved);
}
function saveAjustes(a: Ajustes) {
  try { localStorage.setItem(K_AJUSTES, JSON.stringify(a)); } catch { /* sin almacenamiento */ }
}

/** Punto del color de lo que se echa. */
const puntoContenido = (id: ContentId) =>
  `<span class="punto con-borde" style="background:${isSolid(id) ? SOLIDOS.punto[id] : LIQUIDOS[id].cuerpo}"></span>`;

/** Punto de color de cada jugador (por su posición en la lista). */
const punto = (i: number) => `<span class="punto" style="background:var(--punto-${i % 10})"></span>`;

type Grupo = 'vessel' | 'liquid';
/** Qué tiene un vaso o lo que se echa (hoja ⓘ y desplegables). */
function infoDe(grupo: Grupo, id: string): { texto: string; nota: string } {
  if (id === 'aleatorio') return { texto: t.azarTexto, nota: '' };
  if (grupo === 'vessel') return t.infoVasos[id as VesselId];
  return isSolid(id as ContentId) ? t.infoSolidos[id as SolidId] : t.infoLiquidos[id as LiquidId];
}
/** Icono o punto y nombre de una opción. */
function cabezaDe(grupo: Grupo, id: string) {
  if (grupo === 'vessel') return [id === 'aleatorio' ? iconos.dado : iconos.vasos[id as VesselId], t.vasos[id as VesselId | 'aleatorio']];
  return [id === 'aleatorio' ? iconos.dado : puntoContenido(id as ContentId), t.liquidos[id as ContentId | 'aleatorio']];
}
const primeraFrase = (texto: string) => texto.split(/(?<=\.) /)[0];

export function startApp(root: HTMLElement) {
  mantenerVertical();
  let tema: TemaId = temaGuardado();
  aplicarTemas(tema);
  const prep = loadPrep();
  let names = prep.names;
  let game: Game | null = null;
  let shownPhase: Phase | null = null;

  // Sonido y vibración: el observador dice qué ha pasado en cada imagen y ellos responden.
  const ajustes = loadAjustes();
  const sonido = new Sonido();
  const vibracion = new Vibracion();
  const observador = new Observador(config.flowMax);
  function aplicarAjustes() {
    sonido.activo = ajustes.sonido;
    vibracion.activa = ajustes.vibracion;
    vibracion.cercania = ajustes.cercania;
    if (!ajustes.sonido) sonido.callar();
    if (!ajustes.vibracion) vibracion.parar();
    // Pantalla encendida: al cambiar el ajuste a media partida, se aplica al momento.
    if (!ajustes.pantalla) void soltarPantalla();
    else if (game) void pedirPantalla();
  }
  aplicarAjustes();
  // El navegador no deja sonar hasta el primer toque.
  root.addEventListener('pointerdown', () => sonido.despertar(), { capture: true });

  root.innerHTML = `
    <section class="pantalla" id="p-jugadores"></section>
    <section class="pantalla juego" id="p-juego" hidden>
      <header class="cabecera">
        <div class="reloj" id="j-reloj" hidden></div>
        <div class="turno-de" id="j-turno"></div>
        <div class="camara-lenta" id="j-lenta" hidden>${iconos.repetir}${t.camaraLenta}</div>
        <div class="despues" id="j-despues"></div>
      </header>
      <canvas id="j-vaso"></canvas>
      <div class="sobre-mesa">
        <button class="boton-3d" id="j-3d" aria-label="${t.ver3d}" hidden>${iconos.cubo}3D</button>
        <button class="marca-mover" id="j-mover" hidden>${iconos.mover}<span></span></button>
      </div>
      <footer class="controles">
        <button class="zona" id="j-zona"></button>
      </footer>
      <div class="volver-3d">
        <p class="pequeno">${t.ver3dAyuda}</p>
        <button class="boton principal" id="volver-3d">${t.volverDe3d}</button>
      </div>
      <div class="capa" id="j-capa" hidden></div>
    </section>
    <section class="pantalla intro" id="p-intro" hidden>${htmlIntro()}</section>
    <div class="hoja-fondo salir-fondo" id="salir" hidden>
      <section class="salir-caja" role="alertdialog" aria-modal="true" aria-labelledby="salir-titulo" aria-describedby="salir-texto">
        <h2 id="salir-titulo"></h2>
        <p id="salir-texto"></p>
        <div class="salir-botones">
          <button class="boton" id="salir-no">${t.no}</button>
          <button class="boton principal" id="salir-si">${t.si}</button>
        </div>
      </section>
    </div>
    <div class="hoja-fondo" id="hoja" hidden></div>
    <div class="version">${t.version(__VERSION__)}<span class="fuera-de-juego"> · <button class="enlace-priv" id="abrir-privacidad">${t.privacidad}</button></span></div>
  `;
  const $ = (id: string) => document.getElementById(id)!;
  const pJugadores = $('p-jugadores'), pJuego = $('p-juego'), pIntro = $('p-intro'), capa = $('j-capa');
  const zona = $('j-zona');
  // 3D por defecto; ?2d vuelve al vaso plano de la fase 1 (útil para afinar el tacto). Sin
  // WebGL 2, Three.js no arranca: se juega con el vaso plano, que es jugable entero.
  const canvas = $('j-vaso') as HTMLCanvasElement;
  let vista: Escena3D | Barra2D;
  if (new URLSearchParams(location.search).has('2d')) vista = new Barra2D(canvas);
  else {
    try { vista = new Escena3D(canvas); } catch (e) {
      console.warn('Sin WebGL: se usa el vaso 2D.', e);
      vista = new Barra2D(canvas);
    }
  }
  vista.setTema(tema);
  const debug = createDebug(root, vista);
  const opinion = createOpinion(root);
  $('abrir-privacidad').addEventListener('click', () => opinion.abrirPrivacidad());

  // Lo que acompaña a una opinión (los campos que no se ven del formulario): la partida en curso
  // o, en la pantalla de jugadores, la que está preparada. No se traduce: es para Iñigo.
  let partidas = 0;
  function datosOpinion(): DatosOpinion {
    const vaso = game ? game.vesselId : prep.vessel;
    const contenido = game ? game.contentId : prep.liquid;
    const jugadores = game ? game.players.length : names.length;
    const modo = [t.vasos[vaso], t.liquidos[contenido], `${jugadores} jugadores`, tema, vista instanceof Escena3D ? '3D' : '2D'].join(' · ');
    const momento = game ? (game.phase === 'fin' ? `Acabada · ${game.round} ${game.round === 1 ? 'ronda' : 'rondas'}` : `Ronda ${game.round}`)
      : partidas ? `Inicio, tras ${partidas} ${partidas === 1 ? 'partida' : 'partidas'}` : 'Inicio';
    return { version: `v${__VERSION__}`, modo, momento };
  }

  let zonaUsada: boolean | null = null;
  function setZona(usada: boolean) {
    if (usada === zonaUsada) return;
    zonaUsada = usada;
    zona.classList.toggle('usada', usada);
    const piezas = game?.pile != null;
    zona.innerHTML = usada ? `<span>${t.cayendo}</span>` : `${iconos.gota}<span>${piezas ? t.zonaPiezas : t.zonaEchar}</span>`;
  }

  const botonTema = () => tema === 'noche'
    ? `<button class="redondo" id="tema" aria-label="${t.modoDia}">${iconos.sol}</button>`
    : `<button class="redondo" id="tema" aria-label="${t.modoNoche}">${iconos.luna}</button>`;
  function cambiarTema() {
    tema = tema === 'noche' ? 'dia' : 'noche';
    guardarTema(tema);
    aplicarTemas(tema);
    vista.setTema(tema);
    $('tema').outerHTML = botonTema();
  }

  // ── Jugadores ──────────────────────────────────────────────
  /** Fila desplegable (v0.8.0, opción B): lo elegido y una línea de qué tiene; abre la hoja. */
  function selector(grupo: Grupo) {
    const id = prep[grupo];
    const [icono, nombre] = cabezaDe(grupo, id);
    return `<button class="selector" data-abrir="${grupo}" aria-haspopup="dialog" aria-label="${grupo === 'vessel' ? t.vaso : t.liquido}: ${nombre}">
      <span class="selector-icono">${icono}</span>
      <span class="selector-nombre">${nombre}<small>${primeraFrase(infoDe(grupo, id).texto)}</small></span>
      <span class="selector-flecha" aria-hidden="true">▾</span>
    </button>`;
  }
  // ── Intro: solo al cargar la página; Revancha y «Cambiar jugadores» van directos a Jugadores ──
  let demo: Demo | null = null;
  function mostrarIntro() {
    demo = new Demo();
    document.body.classList.add('en-intro');
    pJugadores.hidden = true;
    pJuego.hidden = false;
    pIntro.hidden = false;
  }
  function salirDeLaIntro() {
    if (!demo) return;
    demo = null;
    document.body.classList.remove('en-intro');
    pIntro.hidden = true;
  }
  pIntro.addEventListener('click', e => {
    const el = (e.target as HTMLElement).closest('button');
    if (el?.id === 'intro-jugar') showPlayers();
    else if (el?.id === 'intro-ajustes') abrirAjustes();
  });

  function showPlayers() {
    game = null;
    void soltarPantalla();
    sonido.callar();
    vibracion.parar();
    document.body.classList.remove('en-juego');
    salirDeLaIntro();
    pJuego.hidden = true;
    pJugadores.hidden = false;
    const scroll = pJugadores.querySelector('.desplazable')?.scrollTop ?? 0;
    pJugadores.innerHTML = `
      <div class="desplazable">
      <div class="esquinas">
        <button class="redondo" id="abrir-info" aria-label="${t.info}">${iconos.info}</button>
        <div class="esquina-dcha">
          <button class="redondo" id="abrir-ajustes" aria-label="${t.ajustes}">${iconos.ajustes}</button>
          ${botonTema()}
        </div>
      </div>
      <div class="titulo">
        ${iconos.gotaTitulo}
        <h1 class="logo" id="logo">${t.titulo}</h1>
        <p class="lema">${t.lema}</p>
      </div>
      <h2>${t.jugadores}</h2>
      <ol class="lista">
        ${names.map((n, i) => `
          <li class="campo">
            ${punto(i)}
            <input data-i="${i}" maxlength="${MAX_NOMBRE}" aria-label="${t.jugadorN(i + 1)}" placeholder="${t.jugadorN(i + 1)}" value="${esc(n)}">
            ${names.length > config.minPlayers ? `<button class="quitar" data-quitar="${i}" aria-label="${t.quitarJugador}">×</button>` : ''}
          </li>`).join('')}
      </ol>
      ${names.length < config.maxPlayers ? `<button class="anadir" id="anadir">${t.anadirJugador}</button>` : ''}
      <h2>${t.vasoYContenido}</h2>
      ${selector('vessel')}
      ${selector('liquid')}
      <label class="check"><input type="checkbox" id="orden-aleatorio" ${prep.randomOrder ? 'checked' : ''}> ${t.empezarAleatorio}</label>
      <div class="fila-tiempo">
        <label class="check"><input type="checkbox" id="con-tiempo" ${prep.turnTime ? 'checked' : ''}> ${t.tiempoPorTurno}</label>
        ${prep.turnTime ? `<div class="segmentos" role="group" aria-label="${t.tiempoPorTurno}">
          ${TIEMPOS.map(s => `<button class="segmento${prep.turnTime === s ? ' elegida' : ''}" data-tiempo="${s}" aria-pressed="${prep.turnTime === s}">${t.segundos(s)}</button>`).join('')}
        </div>` : ''}
      </div>
      <div class="pie-fila"><button class="boton principal" id="empezar">${t.empezar}</button></div>
      <div class="opinar-fila">${botonOpinar('opinar')}</div>
      </div>
    `;
    pJugadores.querySelector('.desplazable')!.scrollTop = scroll;
  }
  pJugadores.addEventListener('input', e => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.i) names[+el.dataset.i] = el.value;
    if (el.id === 'orden-aleatorio') prep.randomOrder = el.checked;
    if (el.dataset.i || el.id === 'orden-aleatorio') savePrep(prep);
    if (el.id === 'con-tiempo') {
      prep.turnTime = el.checked ? TIEMPOS[0] : 0;
      showPlayers();
    }
  });
  pJugadores.addEventListener('click', e => {
    const el = (e.target as HTMLElement).closest('button');
    if (!el) return;
    if (el.dataset.abrir) {
      abrirElegir(el.dataset.abrir as Grupo);
    } else if (el.dataset.tiempo) {
      prep.turnTime = +el.dataset.tiempo;
      showPlayers();
    } else if (el.dataset.quitar) {
      names.splice(+el.dataset.quitar, 1);
      showPlayers();
    } else if (el.id === 'anadir') {
      names.push('');
      showPlayers();
      (pJugadores.querySelector(`input[data-i="${names.length - 1}"]`) as HTMLInputElement)?.focus();
    } else if (el.id === 'empezar') {
      start();
    } else if (el.id === 'tema') {
      cambiarTema();
    } else if (el.id === 'abrir-info') {
      abrirInfo();
    } else if (el.id === 'abrir-ajustes') {
      abrirAjustes();
    } else if (el.id === 'opinar') {
      opinion.abrir(datosOpinion());
    }
  });

  // ── Hoja ⓘ: qué tiene cada vaso y cada líquido (solo fuera de la partida) ──
  const hoja = $('hoja');
  function abrirInfo() {
    const tarjeta = (elegida: boolean, cabeza: string, info: { texto: string; nota: string }) => `
      <li class="tarjeta-info${elegida ? ' elegida' : ''}">
        <h4>${cabeza}</h4>
        <p>${info.texto}${info.nota ? ` <em>${info.nota}</em>` : ''}</p>
      </li>`;
    hoja.innerHTML = `
      <section class="hoja" role="dialog" aria-modal="true" aria-labelledby="hoja-titulo">
        <header class="hoja-cab">
          <h2 id="hoja-titulo">${t.info}</h2>
          <button class="redondo" id="cerrar-info" aria-label="${t.cerrar}">×</button>
        </header>
        <div class="hoja-cuerpo">
          <h3>${t.vasosTitulo}</h3>
          <ul>${VESSEL_IDS.map(id => tarjeta(prep.vessel === id, `${iconos.vasos[id]}${t.vasos[id]}`, t.infoVasos[id])).join('')}</ul>
          <h3>${t.liquidosTitulo}</h3>
          <ul>${LIQUID_IDS.map(id => tarjeta(prep.liquid === id, `${puntoContenido(id)}${t.liquidos[id]}`, t.infoLiquidos[id])).join('')}</ul>
          <h3>${t.solidosTitulo}</h3>
          <ul>${SOLID_IDS.map(id => tarjeta(prep.liquid === id, `${puntoContenido(id)}${t.liquidos[id]}`, t.infoSolidos[id])).join('')}</ul>
          <p class="hoja-pie">${t.infoPie}</p>
        </div>
      </section>`;
    hoja.hidden = false;
    // «Atrás» del móvil también la cierra.
    try { history.pushState({ hoja: true }, ''); } catch { /* sin historial */ }
    ($('cerrar-info') as HTMLButtonElement).focus();
  }
  /** Hoja de Ajustes: un interruptor por ajuste (el aviso de borde, solo con vibración). */
  function abrirAjustes() {
    const vibra = puedeVibrar();
    const fila = (id: keyof Ajustes, titulo: string, texto: string, apagado = false) => `
      <li><label class="interruptor${apagado ? ' apagado' : ''}">
        <span><b>${titulo}</b><small>${texto}</small></span>
        <input type="checkbox" role="switch" data-ajuste="${id}" ${ajustes[id] ? 'checked' : ''} ${apagado ? 'disabled' : ''}>
      </label></li>`;
    hoja.innerHTML = `
      <section class="hoja" role="dialog" aria-modal="true" aria-labelledby="hoja-titulo">
        <header class="hoja-cab">
          <h2 id="hoja-titulo">${t.ajustes}</h2>
          <button class="redondo" id="cerrar-info" aria-label="${t.cerrar}">×</button>
        </header>
        <div class="hoja-cuerpo">
          <ul>
            ${fila('sonido', t.ajusteSonido, t.ajusteSonidoTexto)}
            ${fila('vibracion', t.ajusteVibracion, t.ajusteVibracionTexto, !vibra)}
            ${fila('cercania', t.ajusteCercania, t.ajusteCercaniaTexto, !vibra || !ajustes.vibracion)}
            ${fila('pantalla', t.ajustePantalla, t.ajustePantallaTexto, !puedeMantener())}
          </ul>
          ${vibra ? '' : `<p class="hoja-pie">${t.sinVibracion}</p>`}
          ${puedeMantener() ? '' : `<p class="hoja-pie">${t.sinPantalla}</p>`}
          <h3>${t.sobreTitulo}</h3>
          <div class="sobre">
            <p>${t.sobreQue}</p>
            <p>${t.sobreGuarda}</p>
            <p>${t.sobreCreditos}</p>
          </div>
        </div>
      </section>`;
    hoja.hidden = false;
    try { history.pushState({ hoja: true }, ''); } catch { /* sin historial */ }
    ($('cerrar-info') as HTMLButtonElement).focus();
  }
  hoja.addEventListener('change', e => {
    const el = e.target as HTMLInputElement;
    const id = el.dataset.ajuste as keyof Ajustes | undefined;
    if (!id) return;
    ajustes[id] = el.checked;
    saveAjustes(ajustes);
    aplicarAjustes();
    if (id === 'vibracion') {
      const cerca = hoja.querySelector<HTMLInputElement>('[data-ajuste="cercania"]')!;
      cerca.disabled = !el.checked;
      cerca.closest('.interruptor')!.classList.toggle('apagado', !el.checked);
      if (el.checked && puedeVibrar()) vibra(40); // para notar que vibra
    }
  });

  /** Hoja desde abajo con todas las opciones de un grupo. Tocar una solo la marca y enseña qué
   * tiene (v0.14.1, a petición de Iñigo: antes elegía y cerraba, y para leer otra había que
   * volver a abrir). «Elegir» o tocar otra vez la marcada confirma; cerrar deja lo de antes.
   * Usa el mismo fondo que la hoja ⓘ. */
  let marcado: { grupo: Grupo; id: string } | null = null;
  const textoInfo = (grupo: Grupo, id: string) => {
    const info = infoDe(grupo, id);
    return `<b>${cabezaDe(grupo, id)[1]}</b> · ${info.texto}${info.nota ? ` <em>${info.nota}</em>` : ''}`;
  };
  function abrirElegir(grupo: Grupo) {
    const ids = [...(grupo === 'vessel' ? VESSEL_IDS : CONTENT_IDS), 'aleatorio'];
    marcado = { grupo, id: prep[grupo] };
    const titulo = grupo === 'vessel' ? t.vaso : t.liquido;
    hoja.innerHTML = `
      <section class="hoja" role="dialog" aria-modal="true" aria-labelledby="hoja-titulo">
        <header class="hoja-cab">
          <h2 id="hoja-titulo">${titulo}</h2>
          <button class="redondo" id="cerrar-info" aria-label="${t.cerrar}">×</button>
        </header>
        <div class="hoja-cuerpo">
          <div class="opciones tres${grupo === 'vessel' ? ' vasos' : ''}">
            ${ids.map(id => {
              const [icono, nombre] = cabezaDe(grupo, id);
              return `<button class="opcion${prep[grupo] === id ? ' elegida' : ''}" data-elegir="${grupo}" data-valor="${id}" aria-pressed="${prep[grupo] === id}">${icono}${nombre}</button>`;
            }).join('')}
          </div>
          <p class="elegir-info" aria-live="polite">${textoInfo(grupo, prep[grupo])}</p>
        </div>
        <footer class="hoja-pie-boton">
          <button class="boton principal" id="confirmar-eleccion">${t.elegir(cabezaDe(grupo, prep[grupo])[1])}</button>
        </footer>
      </section>`;
    hoja.hidden = false;
    try { history.pushState({ hoja: true }, ''); } catch { /* sin historial */ }
    (hoja.querySelector('.opcion.elegida') as HTMLButtonElement | null)?.focus();
  }
  function marcar(id: string) {
    if (!marcado) return;
    marcado.id = id;
    for (const b of hoja.querySelectorAll<HTMLElement>('[data-elegir]')) {
      const si = b.dataset.valor === id;
      b.classList.toggle('elegida', si);
      b.setAttribute('aria-pressed', String(si));
    }
    hoja.querySelector('.elegir-info')!.innerHTML = textoInfo(marcado.grupo, id);
    $('confirmar-eleccion').textContent = t.elegir(cabezaDe(marcado.grupo, id)[1]);
  }
  function confirmarEleccion() {
    if (!marcado) return;
    (prep[marcado.grupo] as string) = marcado.id;
    marcado = null;
    cerrarInfo();
    showPlayers();
  }
  function cerrarInfo() {
    if (hoja.hidden) return;
    if (history.state?.hoja) history.back();
    else hoja.hidden = true;
  }
  window.addEventListener('popstate', () => {
    if (history.state?.hoja !== true) hoja.hidden = true;
    // «Adelante» a una entrada de hoja con la hoja cerrada: se neutraliza, o el siguiente «atrás» no haría nada.
    else if (hoja.hidden) { try { history.replaceState(null, ''); } catch { /* sin historial */ } }
  });
  hoja.addEventListener('click', e => {
    const el = e.target as HTMLElement;
    const opcion = el.closest<HTMLElement>('[data-elegir]');
    if (opcion) {
      if (marcado?.id === opcion.dataset.valor) confirmarEleccion();
      else marcar(opcion.dataset.valor!);
    } else if (el.closest('#confirmar-eleccion')) confirmarEleccion();
    else if (el === hoja || el.closest('#cerrar-info')) cerrarInfo();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarInfo(); });

  function start() {
    const finalNames = names.map((n, i) => n.trim() || t.jugadorN(i + 1));
    prep.names = names;
    savePrep(prep);
    const options: GameOptions = {
      seed: (Math.random() * 2 ** 32) >>> 0,
      vessel: prep.vessel,
      content: prep.liquid,
      randomOrder: prep.randomOrder,
      turnTime: prep.turnTime,
    };
    game = new Game(finalNames, options);
    partidas++;
    if (ajustes.pantalla) void pedirPantalla();
    document.body.classList.add('en-juego');
    zonaUsada = null;
    shownPhase = null;
    pJugadores.hidden = true;
    pJuego.hidden = false;
  }

  // ── «Atrás» del móvil (solo en la app de Android, como en La Colmena y Chromalchemy) ──
  // Sube un escalón: cierra la hoja de encima; en una partida pregunta «¿Dejar la partida?» (se
  // pierde); en la intro y en Jugadores pregunta «¿Salir?». Sin la pregunta, un gesto de atrás sin
  // querer cerraría la app. En la web no hace falta: el navegador ya tiene su «atrás».
  const salir = $('salir');
  let salirPara: 'app' | 'partida' | null = null;
  function abrirSalir(para: 'app' | 'partida') {
    salirPara = para;
    $('salir-titulo').textContent = para === 'app' ? t.salirTitulo : t.dejarPartida;
    $('salir-texto').textContent = para === 'app' ? t.salirTexto : t.dejarPartidaTexto;
    salir.hidden = false;
    $('salir-no').focus({ preventScroll: true });
    soltarSiPulsa();
  }
  function cerrarSalir() { salir.hidden = true; salirPara = null; }
  salir.addEventListener('click', e => {
    const el = e.target as HTMLElement;
    if (el === salir || el.closest('#salir-no')) cerrarSalir();
    else if (el.closest('#salir-si')) {
      const para = salirPara;
      cerrarSalir();
      if (para === 'partida') showPlayers();
      else try { plugin<PluginApp>('App')?.exitApp(); } catch { /* no hay plugin */ }
    }
  });
  /** true si hizo algo. */
  function atras(): boolean {
    if (!salir.hidden) { cerrarSalir(); return true; }
    if (viendo3d) { ver3d(false); return true; }
    // Las hojas (ⓘ, Ajustes, elegir, Opinar y Privacidad) meten una entrada en el historial al abrir.
    if (history.state?.hoja) { history.back(); return true; }
    if (game && !pJuego.hidden) {
      if (game.phase === 'fin') showPlayers();
      else abrirSalir('partida');
      return true;
    }
    abrirSalir('app'); // intro o Jugadores
    return true;
  }
  if (enApp()) {
    try { plugin<PluginApp>('App')?.addListener('backButton', () => { if (!atras()) plugin<PluginApp>('App')?.exitApp(); }); }
    catch { /* sin el plugin, «atrás» hace lo de siempre */ }
  }

  // ── Juego ──────────────────────────────────────────────────
  const press = (e: PointerEvent) => {
    e.preventDefault();
    zona.setPointerCapture(e.pointerId);
    zona.classList.add('pulsada');
    game?.press();
  };
  const release = () => {
    zona.classList.remove('pulsada');
    game?.release();
  };
  zona.addEventListener('pointerdown', press);
  zona.addEventListener('pointerup', release);
  zona.addEventListener('pointercancel', release);
  zona.addEventListener('contextmenu', e => e.preventDefault());
  // Salir a otra app con el dedo puesto no siempre manda pointerup ni pointercancel: sin esto,
  // al volver el chorro seguía abierto y el turno no acababa (UB-05).
  const soltarSiPulsa = () => { if (game?.pressing) release(); };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { if (game && ajustes.pantalla) void volverAPedir(); return; }
    soltarSiPulsa();
    sonido.callar();
    vibracion.parar();
  });
  window.addEventListener('pagehide', soltarSiPulsa);
  window.addEventListener('blur', soltarSiPulsa);

  // ── Mover el vaso y «Ver en 3D» (v0.19.0), con todo lo que se echa ──
  canvas.classList.add('movible');
  canvas.setAttribute('aria-label', t.vasoMovible);
  let dedo: number | null = null, dx0 = 0, dy0 = 0;
  // La etiqueta «Arrastra el vaso»: en cada turno, hasta que lo mueve o echa.
  const marca = $('j-mover'), boton3d = $('j-3d');
  let movido = false;
  let meneada: Game | null = null;
  function pintarMarca(g: Game) {
    if (g.phase !== 'echando') movido = false;
    // «Ver en 3D» también a la vista en tu turno, antes de echar. Ahí el juego no se para (ni el reloj ni la leche).
    boton3d.hidden = g.phase !== 'echando' || g.pressing || g.poured || !puedeVer3d(g);
    // Si mirando se acaba el tiempo o la leche se sale, se vuelve solo al juego.
    if (viendo3d && turno3d && (g.phase !== 'echando' || g.poured)) ver3d(false);
    // Al empezar la partida el vaso se menea una vez: enseña que se puede mover.
    if (g !== meneada && g.phase === 'echando') { meneada = g; menear(); }
    const oculta = g.phase !== 'echando' || movido || g.pressing || g.poured;
    if (marca.hidden === oculta) return;
    marca.hidden = oculta;
    if (!oculta) marca.querySelector('span')!.textContent = g.pile ? t.zonaMover : t.zonaMoverLiquido;
  }
  /** El dedo empezó en la etiqueta: si no arrastra, es un toque y el vaso enseña que se mueve. */
  let enMarca = false;
  const cogerVaso = (e: PointerEvent) => {
    if (!game || dedo !== null) return;
    e.preventDefault();
    dedo = e.pointerId; dx0 = e.clientX; dy0 = e.clientY;
    enMarca = e.currentTarget === marca;
    canvas.setPointerCapture(e.pointerId); // también desde la etiqueta, que se esconde al mover
  };
  canvas.addEventListener('pointerdown', cogerVaso);
  marca.addEventListener('pointerdown', cogerVaso);
  const menear = () => { if (vista instanceof Escena3D) vista.menear(); };
  marca.addEventListener('click', e => { if (e.detail === 0) menear(); }); // con el teclado
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== dedo || !game) return;
    // Con el móvil tumbado la interfaz va girada: el arrastre se lee en los ejes de la pantalla de juego.
    const [dx, dy] = aEjesDeJuego(e.clientX - dx0, e.clientY - dy0);
    if (enMarca && Math.hypot(dx, dy) < 6) return;
    enMarca = false;
    dx0 = e.clientX; dy0 = e.clientY;
    if (viendo3d) { if (vista instanceof Escena3D) vista.girar(dx * 0.011, dy * 0.006); return; }
    // El vaso sigue al dedo, así que la boca del grifo va al revés. Hacia el fondo se ve encogido: va más deprisa.
    const k = vista.pxPorPixel;
    game.aim(game.aimX - dx * k, game.aimZ - dy * k * 1.6);
    movido = true;
  });
  const soltarVaso = (e: PointerEvent) => {
    if (e.pointerId !== dedo) return;
    dedo = null;
    if (enMarca && e.type === 'pointerup') menear();
    enMarca = false;
  };
  canvas.addEventListener('pointerup', soltarVaso);
  canvas.addEventListener('pointercancel', soltarVaso);

  let viendo3d = false;
  /** Se ha entrado desde el turno de alguien: el juego sigue corriendo. */
  let turno3d = false;
  /** Se puede mirar cuando nadie echa. En el esmerilado, solo al acabar la ronda: por la boca se vería lo que tapa. */
  const puedeVer3d = (g: Game) => vista instanceof Escena3D && (g.phase === 'desborde' || !g.glass.vessel.frosted);
  const botonVer3d = (g: Game) => puedeVer3d(g) ? `<button class="boton con-icono" id="ver-3d">${iconos.cubo}${t.ver3d}</button>` : '';
  function ver3d(si: boolean) {
    if (!(vista instanceof Escena3D)) return;
    viendo3d = si;
    turno3d = si && game?.phase === 'echando';
    dedo = null;
    vista.verLibre(si);
    capa.hidden = si || game?.phase === 'echando';
    pJuego.classList.toggle('viendo-3d', si);
    (si ? $('volver-3d') : capa.hidden ? boton3d : document.getElementById('ver-3d'))?.focus({ preventScroll: true });
  }
  $('volver-3d').addEventListener('click', () => ver3d(false));
  boton3d.addEventListener('click', () => ver3d(true));

  // Modo depuración: solo con ?debug en la URL (sin gesto oculto: no se activa sin querer ni a escondidas).

  // Si la capa aparece con el dedo aún en la zona (desborde), al soltar no debe pulsar nada:
  // solo vale un toque que empiece con la capa ya a la vista (o el teclado, detail = 0).
  let capaArmada = false;
  capa.addEventListener('pointerdown', () => { capaArmada = true; });
  capa.addEventListener('input', e => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'revancha-aleatorio') {
      prep.randomOrder = el.checked;
      savePrep(prep);
    }
  });
  capa.addEventListener('click', e => {
    const el = (e.target as HTMLElement).closest('button');
    if (!el || !game || (!capaArmada && e.detail !== 0)) return;
    if (el.id === 'listo') {
      grabadora.reset();
      game.ready();
      setZona(false);
    }
    else if (el.id === 'otra-vez') empezarRepeticion();
    else if (el.closest('#ver-3d')) ver3d(true);
    else if (el.id === 'seguir') game.continue();
    else if (el.id === 'seguir-azar') game.continue(true);
    else if (el.id === 'revancha') start();
    else if (el.id === 'jugadores') showPlayers();
    else if (el.id === 'opinar-fin') opinion.abrir(datosOpinion());
  });

  function showPhase(g: Game) {
    const nombre = (i: number) => esc(g.players[i].name);
    $('j-turno').innerHTML = g.phase === 'echando' ? `${punto(g.current)}<span>${t.turnoDe(nombre(g.current))}</span>` : '';
    $('j-despues').textContent = g.phase === 'echando' ? t.despues(g.players[g.next].name) : '';
    capa.hidden = g.phase === 'echando';
    capaArmada = false;
    capa.className = 'capa ' + g.phase;
    if (g.phase === 'turno') zonaUsada = null; // el texto cambia si la ronda pasa a piezas
    if (g.phase === 'turno') {
      // Vaso con fuga y líquido (v0.15.1) o arena: se escapa mientras se pasa el móvil, así que
      // la pantalla deja ver el vaso detrás y lo de pasar el móvil va en una tarjeta abajo.
      const conVaso = g.glass.vessel.leaks && (!g.pile || g.contentId === 'arena');
      capa.classList.toggle('con-vaso', conVaso);
      const dentro = `
        <p class="pequeno">${t.pasaElMovil}</p>
        <h1 class="grande">${punto(g.current)}${t.turnoDe(nombre(g.current))}</h1>
        <p class="combinacion">${t.combinacion(t.liquidos[g.contentId], t.vasos[g.vesselId])}</p>
        <button class="boton principal" id="listo">${t.listo}</button>
        ${botonVer3d(g)}`;
      capa.innerHTML = conVaso ? `<div class="tarjeta tarjeta-turno">${dentro}</div>` : dentro;
    } else if (g.phase === 'desborde') {
      const quedan = g.alive.length;
      capa.innerHTML = `
        <div class="tarjeta">
          <p class="frase">«${elegirFrase()}»</p>
          <h2>${isSolid(g.contentId) ? t.eliminadoPieza(nombre(g.loser!), g.contentId) : t.eliminado(nombre(g.loser!))}</h2>
          ${quedan > 1 ? `<p>${t.quedan(quedan)}</p>` : ''}
          <button class="boton principal" id="seguir">${quedan > 1 ? t.siguienteRonda : t.verGanador}</button>
          ${quedan > 1 ? `<button class="boton con-icono" id="seguir-azar">${iconos.dado}${t.combinacionAleatoria}</button>` : ''}
          ${botonVer3d(g)}
          <button class="enlace-otra-vez con-icono" id="otra-vez" hidden>${iconos.repetir}${t.verOtraVez}</button>
        </div>`;
    } else if (g.phase === 'fin') {
      const s = computeStats(g.history);
      const fila = (icono: string, titulo: string, texto: string, d: { player: number } | null) => d ? `
        <li class="stat">
          <span class="stat-icono" aria-hidden="true">${icono}</span>
          <span class="stat-texto"><b>${titulo}</b><small>${texto}</small></span>
          <span class="stat-quien">${punto(d.player)}${nombre(d.player)}</span>
        </li>` : '';
      const filas = [
        fila(iconos.ola, t.statGeneroso, t.statGenerosoTexto, s.generoso),
        fila(iconos.gotita, t.statRata, t.statRataTexto, s.rata),
        fila(iconos.limite, t.statLimite, t.statLimiteTexto, s.alLimite),
        fila(iconos.reloj, t.statIndeciso, t.statIndecisoTexto, s.indeciso),
      ].join('');
      capa.innerHTML = `
        <h1 class="grande">${t.gana(nombre(g.winner!))}</h1>
        ${filas ? `<section class="resumen"><h2>${t.resumenTitulo}</h2><ul>${filas}</ul></section>` : ''}
        <div class="fin-botones">
          <button class="boton principal" id="revancha">${t.revancha}</button>
          <label class="check"><input type="checkbox" id="revancha-aleatorio" ${prep.randomOrder ? 'checked' : ''}> ${t.empezarAleatorio}</label>
          <button class="boton secundario" id="jugadores">${t.cambiarJugadores}</button>
          ${botonOpinar('opinar-fin')}
        </div>`;
    }
  }

  // Cuenta atrás para empezar a echar (solo con tiempo por turno). Se repinta al cambiar de segundo.
  const reloj = $('j-reloj');
  let segundoVisto: number | null = null;
  function pintarReloj(g: Game) {
    const left = g.timeLeft;
    const seg = left === null ? null : Math.ceil(left);
    if (seg === segundoVisto) return;
    segundoVisto = seg;
    reloj.hidden = seg === null;
    if (seg === null) return;
    reloj.textContent = String(seg);
    reloj.setAttribute('aria-label', t.segundosParaEchar(seg));
    reloj.classList.toggle('apurado', seg <= 3);
    if (seg <= 3 && seg > 0) sonido.tic(seg === 1);
  }

  // Frase al eliminar: al azar, sin repetir la anterior (si hay más de una).
  let ultimaFrase = -1;
  function elegirFrase() {
    const fs = t.frasesEliminado;
    let i = Math.floor(Math.random() * fs.length);
    if (fs.length > 1 && i === ultimaFrase) i = (i + 1) % fs.length;
    ultimaFrase = i;
    return fs[i];
  }

  // ── Repetición a cámara lenta del desborde ──
  // Al desbordar se ve en directo; en cuanto está grabado lo de después, se repite despacio
  // (con su propio reloj, también lento) y se queda en la última imagen hasta seguir.
  const grabadora = new Grabadora(DT);
  let repeticion: ((t: number) => Game) | null = null;
  let repeDesde = 0;
  let repeVista = false;
  function empezarRepeticion() {
    if (!game || !grabadora.lista) return;
    repeticion = grabadora.reproductor(game);
    repeDesde = performance.now() / 1000;
    repeVista = true;
    $('j-lenta').hidden = false;
    capa.querySelector<HTMLElement>('#otra-vez')?.setAttribute('hidden', '');
  }
  function pararRepeticion() {
    repeticion = null;
    repeVista = false;
    $('j-lenta').hidden = true;
  }

  // ── Bucle: lógica a paso fijo, dibujo a lo que dé la pantalla ──
  let last = performance.now();
  let acc = 0;
  let errorVisto = false;
  /** «Pásale el móvil» y el final tapan el vaso entero: dibujarlo ahí solo gasta batería. */
  const tapado = () => !capa.hidden && !capa.classList.contains('con-vaso') && !capa.classList.contains('desborde');
  function frame(nowMs: number) {
    try {
      acc += Math.min(0.25, (nowMs - last) / 1000);
      last = nowMs;
      acc = Math.min(acc, 5 * DT); // en un móvil lento, descartar tiempo en vez de acumular pasos
      if (game) {
        // Con «¿Dejar la partida?» a la vista el juego espera (el tiempo por turno y la leche no corren).
        // Y mientras alguien mira el vaso en 3D entre turnos, también.
        if (!salir.hidden || (viendo3d && !turno3d)) acc = 0;
        while (acc >= DT) {
          game.step(DT);
          if (game.phase === 'echando' || game.phase === 'desborde') grabadora.grabar(game);
          acc -= DT;
        }
        if (game.phase !== shownPhase) {
          shownPhase = game.phase;
          if (game.phase !== 'desborde') pararRepeticion();
          showPhase(game);
        }
        setZona(game.poured);
        pintarReloj(game);
        pintarMarca(game);
        if (game.phase === 'desborde' && !repeVista && grabadora.lista) empezarRepeticion();
        for (const ev of observador.eventos(game)) {
          sonido.sonar(ev);
          vibracion.vibrar(ev);
        }
        const estado = observador.estado(game);
        sonido.actualizar(estado);
        vibracion.actualizar(estado, nowMs);
        const now = nowMs / 1000;
        if (repeticion && !viendo3d) {
          const t = now - repeDesde;
          if (t > grabadora.duracion) {
            $('j-lenta').hidden = true;
            capa.querySelector<HTMLElement>('#otra-vez')?.removeAttribute('hidden');
          }
          vista.draw(repeticion(t), repeDesde + t * REPETICION.velocidad);
        } else if (!tapado()) vista.draw(game, now);
        debug.update(game);
      } else if (demo) {
        // La intro: la escena de demostración, sin sonido ni vibración.
        while (acc >= DT) { demo.step(DT); acc -= DT; }
        if (vista instanceof Escena3D) vista.draw(demo.game, nowMs / 1000, true);
        else vista.draw(demo.game, nowMs / 1000);
      } else {
        acc = 0;
      }
    } catch (e) {
      // Un fallo en un frame no puede congelar el juego: se apunta una vez y se sigue.
      if (!errorVisto) console.error(e);
      errorVisto = true;
      acc = 0; // si el fallo fue en step(), que no se acumule tiempo sin consumir
    } finally {
      requestAnimationFrame(frame);
    }
  }
  requestAnimationFrame(frame);

  mostrarIntro();
}
