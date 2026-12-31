// Novedades y versión nueva (v0.17.13). Usa la pieza común public/avisos-version.js (copia de
// Vault_Proyectos/Comun/, no se edita aquí), que index.html carga antes que el juego:
// - la primera vez que se abre una versión nueva, un bocadillo con lo que ha cambiado;
// - en la app de Android, si Play tiene una versión más nueva, hay que actualizar;
// - en la web, si se ha publicado otra versión (version.json, lo genera vite.config.ts), ofrece recargar.
// Cada versión lleva aquí su entrada: «+ » añadido, «~ » cambiado, «- » quitado; [] si no hay nada
// que contar. tests/novedades.test.ts comprueba que la versión de package.json tiene su entrada.

export const NOVEDADES: Record<string, string[]> = {
  // Quien se salta versiones las ve todas juntas: aquí solo lo de cada una, y corto.
  '0.19.0': [
    '+ Ahora mueves el vaso: arrástralo a los lados, adelante o atrás. Con canicas, monedas, dados y arena, eliges dónde cae.',
    '+ Botón «3D»: gira el vaso y míralo desde arriba.',
    '~ Las canicas, las monedas y los dados llenan el vaso entero, con fondo de verdad.',
  ],
  '0.18.1': [
    '+ En el vaso con fuga, la arena también se escapa por el agujero, grano a grano.',
  ],
  '0.18.0': [
    '+ Tres vasos nuevos: el barril, el tubo y el matraz.',
    '+ Dos cosas nuevas que echar: la miel, que cae despacio y hace un montículo, y los dados, que se apilan en torres.',
    '+ La arena, con granos de verdad: caen en chorrito, hacen un cono y se apelmazan.',
    '~ En el vaso con fuga, el agujero deja salir líquido siempre: dudando, apretando o soltando.',
  ],
  '0.17.13': [
    '+ Al abrir una versión nueva, aquí verás lo que ha cambiado.',
    '+ La app te avisa cuando hay una versión nueva en Google Play y se actualiza sin salir del juego.',
  ],
};

/** Quien ya tiene algo guardado de La Última Gota viene de una versión anterior. */
function usuarioPrevio(): boolean {
  for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith('ultima-gota:')) return true;
  return false;
}

export function iniciarNovedades(): void {
  window.AvisosVersion?.iniciar({
    app: 'ultima-gota', nombre: 'La Última Gota', version: __VERSION__, novedades: NOVEDADES,
    usuarioPrevio, icono: 'favicon.svg',
  });
}
