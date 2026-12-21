declare const __VERSION__: string;

/** La pieza común public/avisos-version.js (novedades y versión nueva), que se carga como script suelto. */
interface Window {
  AvisosVersion?: {
    iniciar(opciones: {
      app: string; nombre: string; version: string; novedades: Record<string, string[]>;
      usuarioPrevio?: () => boolean; cuando?: () => Promise<unknown>; icono?: string;
    }): void;
    mostrarNovedades(): void;
  };
}
