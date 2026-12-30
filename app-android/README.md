# La Última Gota · app de Android

El juego de la carpeta de arriba, empaquetado con [Capacitor](https://capacitorjs.com/) para Android.
La web es el original: aquí no se edita el juego, sólo se construye, se copia y se empaqueta.

```
npm install      # la primera vez
npm run apk      # APK firmado, para instalar en un móvil
npm run aab      # AAB firmado, para Google Play

Antes de fabricar pasa las pruebas de la web (`PRUEBAS` en `construir.mjs`); si alguna falla, no sale ni APK ni AAB.
Para saltarlas en un caso urgente: `npm run apk -- --sin-tests` (avisa en voz alta).
```

Necesita Java 21 y el Android SDK (plataforma 36). La clave de firma vive fuera del repo
(`~/Claves_Android/la_ultima_gota.properties`); sin ella, `construir.mjs` se para.

- `copiar-web.mjs`: construye la web (`npm run build` de arriba) y copia `dist/` a `www/`.
- `construir.mjs`: copia, sincroniza y fabrica.
- `iconos/dibujar.mjs`: dibuja los originales del icono en `assets/`; los tamaños los saca
  `npx @capacitor/assets generate --android` (ya no está instalado: npx lo baja al usarlo).
