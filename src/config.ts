/**
 * Configuración del pueblo.
 *
 * TODA la personalización de la app vive aquí. Para llevar la aplicación a
 * otro pueblo basta con definir las variables VITE_* de `.env` (ver
 * `.env.example`); no hay que tocar ningún componente.
 *
 *   VITE_NOMBRE_PUEBLO          → "Ansó"
 *   VITE_CODIGO_POSTAL          → "22728"   (filtra el padrón de usuarios)
 *   VITE_EMAIL_AYUNTAMIENTO     → "ayuntamiento@anso.es"
 *   VITE_SITE_URL               → dominio público (SEO / auth redirects)
 *
 * Los valores por defecto son los de Ansó, de modo que la app sigue
 * funcionando igual que antes si no se define ninguna variable.
 */

const env = import.meta.env;

function read(key: string, fallback: string): string {
  const value = env[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

/** Nombre del pueblo, ej. "Ansó". */
export const nombrePueblo = read("VITE_NOMBRE_PUEBLO", "Ansó");

/** Nombre comercial completo, ej. "Ansó espacios". */
export const marca = `${nombrePueblo} espacios`;

/** Código postal del pueblo: se usa para filtrar "los vecinos" en el panel de usuarios. */
export const codigoPostal = read("VITE_CODIGO_POSTAL", "22728");

/** Email del ayuntamiento (solicitudes, contactos). */
export const emailAyuntamiento = read("VITE_EMAIL_AYUNTAMIENTO", "ayuntamiento@anso.es");

/** Ej. "Ayuntamiento de Ansó", usado en los textos de fianza. */
export const nombreAyuntamiento = `Ayuntamiento de ${nombrePueblo}`;

/** Dominio público del despliegue (SEO, canonical, auth redirects). */
export const siteUrl = read("VITE_SITE_URL", "https://espacios-anso.vercel.app");

export const config = {
  nombrePueblo,
  marca,
  codigoPostal,
  emailAyuntamiento,
  nombreAyuntamiento,
  siteUrl,
};

export default config;
