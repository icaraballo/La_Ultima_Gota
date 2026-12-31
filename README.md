# La Última Gota

**Entre todos llenáis un vaso. Quien lo desborda, pierde.**

### ▶ [Jugar](https://icaraballo.github.io/La_Ultima_Gota/)

Juego móvil por turnos para jugar en grupo con un solo móvil, que va pasando de mano en mano.
Cada uno echa una vez por turno —una gota con un toque, un chorro manteniendo pulsado— y al
soltar le toca al siguiente. Nunca se controla del todo cuánto cae, no hay números en pantalla y el vaso
aguanta un poco por encima del borde… pero nadie sabe cuánto.

También en [Google Play](https://play.google.com/store/apps/details?id=icaraballo.laultimagota) (de momento, solo en España).

- **De 2 a 10 jugadores**, sin cuentas ni registros.
- **11 vasos:** recto, copa, botella, pecera, tarta, chupito, barril, tubo, matraz, esmerilado y con fuga.
- **9 contenidos:** agua, aceite, cerveza con espuma, leche al fuego, miel, canicas, monedas, dados y arena. El vaso se mueve bajo el grifo: con los cuatro últimos, tú eliges dónde cae.
- **3D en cartoon suave**, con modo noche (bar) y modo día (cocina), sonido y vibración.

## Desarrollo

```bash
npm install      # .npmrc lleva legacy-peer-deps por un fallo de npm con los peers de Vitest
npm run dev      # servidor en la red local: ábrelo desde el móvil con la IP del Mac
npm test         # Vitest
npm run build    # comprueba tipos y compila a dist/
npm run comprobar  # dist/ lleva licencias, CSP, vista previa del enlace y la versión buena
```

Cada push a `main` se publica solo en GitHub Pages (`.github/workflows/pages.yml`).

## Cómo está hecho

```
src/
├─ core/      lógica pura: física del líquido, vasos, turnos. Sin DOM ni Three.js
├─ render/    la escena 3D (Three.js), los temas noche/día y el vaso 2D de reserva (?2d)
├─ ui/        pantallas y botones, en HTML/CSS por encima del canvas
├─ audio/     sonido, sintetizado con Web Audio
├─ haptics/   vibración
├─ i18n/      todos los textos (castellano; inglés más adelante)
└─ main.ts
app-android/  la app de Android (Capacitor), que copia la web
tools/        simulador con bots (npm run simular) y la comprobación de la build
tests/        Vitest
```

La regla más importante: **`core/` no sabe nada de Three.js ni del DOM** (lo vigila
`tests/arquitectura.test.ts`). Todo número de jugabilidad va en `core/config.ts` y todo
azar sale de un generador con semilla, para poder repetir partidas.

## Privacidad

La Última Gota **no tiene servidor, ni cuentas, ni analítica, ni cookies**.

- Guarda en tu dispositivo (en el navegador o dentro de la app) los nombres y las opciones de la última partida, el tema elegido y
  los ajustes (sonido, vibración y pantalla encendida). **Nada de eso sale de tu móvil**; si borras los datos del sitio, se borran.
- Si mandas una opinión con «Opinar», va a un **formulario de Google** con la versión del juego
  y la partida (vaso, qué se echa y cuántos jugáis). Tu nombre y tu contacto, solo si los escribes.
  Lo recibe Google LLC y se guarda mientras sirva para mejorar el juego o hasta que se pida borrarlo.
  Es lo único que el juego envía fuera.
- GitHub, que aloja la página, y Google, si opinas, **ven tu dirección IP**, como cualquier web.
- **Para borrar una opinión**, escribe a inigo.caraballo.apps@gmail.com (o desde «Opinar») con el asunto «Borrar datos de La Última Gota» y la fecha aproximada. Se borra todo lo que se envió con ella, también de cualquier copia, en un máximo de 30 días. Más detalle en [Borrar tus datos](https://icaraballo.github.io/La_Ultima_Gota/privacidad.html#borrar-datos).

Lo mismo se lee dentro del juego: «Privacidad», en Ajustes (dentro de «Sobre este juego») y en la hoja de «Opinar», y en
una página propia para la web y la app de Android:
https://icaraballo.github.io/La_Ultima_Gota/privacidad.html

## Seguridad

Ver [SECURITY.md](SECURITY.md).

## Licencia

Todos los derechos reservados: ver [LICENSE](LICENSE). Hasta la v0.17.2 el código se publicó con
MIT; lo publicado entonces conserva esa licencia. Incluye [Three.js](https://threejs.org) y
[cannon-es](https://github.com/pmndrs/cannon-es) (MIT) y la letra Fredoka (SIL Open Font License
1.1). Las licencias completas se publican con el juego en
[licencias.txt](https://icaraballo.github.io/La_Ultima_Gota/licencias.txt).
