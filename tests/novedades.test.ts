import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NOVEDADES } from '../src/ui/novedades';

// Novedades y versión nueva (v0.17.13): cada versión lleva sus novedades ([] si no hay nada que
// contar), la app de Android dice la misma versión y lleva el plugin de Play, y la pieza común es
// igual que la del vault.
const raiz = join(import.meta.dirname, '..');
const leer = (f: string) => readFileSync(join(raiz, f), 'utf8');
const { version } = JSON.parse(leer('package.json'));

describe('novedades', () => {
  it(`la ${version} tiene sus novedades escritas`, () => {
    expect(NOVEDADES[version], `falta la entrada '${version}' en src/ui/novedades.ts`).toBeInstanceOf(Array);
  });
  it('cada línea empieza por «+ », «~ » o «- »', () => {
    for (const lineas of Object.values(NOVEDADES)) for (const l of lineas) expect(l).toMatch(/^[+~-] \S/);
  });
  it('la app de Android dice la misma versión y lleva el plugin de Play', () => {
    expect(leer('app-android/android/app/build.gradle')).toContain(`versionName "${version}"`);
    expect(JSON.parse(leer('app-android/package.json')).dependencies).toHaveProperty('@capawesome/capacitor-app-update');
  });
  it('public/avisos-version.js es igual que la del vault', () => {
    const vault = join(raiz, '..', 'Vault_Proyectos', 'Comun', 'avisos-version.js');
    if (!existsSync(vault)) return;
    expect(leer('public/avisos-version.js') === readFileSync(vault, 'utf8'), 'cópiala de Vault_Proyectos/Comun/').toBe(true);
  });
});
