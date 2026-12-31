// Medidas que comparten las piezas (solids.ts), la arena (sand.ts) y el dibujo. Van aparte para que
// solids.ts y sand.ts no se importen el uno al otro.

export type SolidId = 'canicas' | 'monedas' | 'dados' | 'arena';

/** Píxeles del motor por unidad de altura relativa del vaso (1 = el borde). */
export const SOLID_PX_PER_H = 250;
/** Radio del perfil r(h) = 1, en píxeles del motor (el vaso recto mide 155 de ancho). */
export const SOLID_PX_RADIUS = 77.5;
/** Altura de la mesa: el culo de cristal del vaso mide 20 px. */
export const TABLE_Y = -20;
/** Hacia dónde mira el agujero del vaso con fuga (rad): x = sen, z = cos; 0 mira a la cámara. */
export const HOLE_ANGLE = 0.75;

/** Lo que se ha salido del vaso: dónde está y cuánto mide (px). */
export interface Out { kind: SolidId; x: number; y: number; z: number; w: number; escaped?: boolean }
