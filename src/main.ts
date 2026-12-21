import { startApp } from './ui/app';
import { iniciarNovedades } from './ui/novedades';

// Antes de arrancar: así sabe si quien abre ya jugaba antes (lo guardado de antes de esta versión).
iniciarNovedades();
startApp(document.getElementById('app')!);
