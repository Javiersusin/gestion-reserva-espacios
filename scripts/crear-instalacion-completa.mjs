/**
 * Genera `supabase/INSTALACION_COMPLETA.sql` uniendo TODAS las migraciones
 * en orden numérico, para que quien no tiene experiencia con bases de datos
 * solo tenga que ejecutar UN archivo en el SQL Editor de Supabase.
 *
 *   node scripts/crear-instalacion-completa.mjs
 *
 * El archivo generado NO se edita a mano: si añades una migración nueva
 * (015_..., 016_...), vuelve a ejecutar este script.
 *
 * Las migraciones individuales se mantienen intactas: siguen siendo las que
 * usa `supabase db reset` / los entornos que ya están instalados.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const carpetaMigraciones = join(raiz, "supabase", "migrations");
const archivoSalida = join(raiz, "supabase", "INSTALACION_COMPLETA.sql");

/**
 * Muchas migraciones crean políticas RLS con `CREATE POLICY` sin un
 * `DROP POLICY IF EXISTS` delante (las de 001 sobre todo). En una instalación
 * nueva no pasa nada, pero si el archivo se ejecuta una segunda vez Postgres
 * responde "policy already exists" y, como todo va en una sola transacción,
 * se revierte TODO.
 *
 * Esta función añade el DROP que falta justo delante de cada CREATE POLICY,
 * para que el archivo único sea re-ejecutable. No toca las migraciones
 * originales ni los CREATE POLICY que ya llevan su DROP.
 */
function hacerReejecutable(sql) {
  const re = /CREATE POLICY\s+"([^"]+)"\s+ON\s+([A-Za-z_."]+)/g;
  let salida = "";
  let ultimo = 0;
  let insertadas = 0;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const [, nombre, tabla] = m;
    const antes = sql.slice(0, m.index);
    // Si el número de $$ es impar estamos dentro de un cuerpo $$ ... $$;
    // (función o bloque DO): ahí no se pueden insertar sentencias.
    const dentroDeCuerpo = (antes.match(/\$\$/g) || []).length % 2 === 1;
    // Si el DROP ya está en las líneas anteriores, no lo duplicamos.
    const lineasPrevias = antes.split("\n").slice(-6).join("\n");
    const yaLoTrae = lineasPrevias.includes(
      `DROP POLICY IF EXISTS "${nombre}" ON ${tabla}`,
    );
    if (!dentroDeCuerpo && !yaLoTrae) {
      salida += sql.slice(ultimo, m.index) + `DROP POLICY IF EXISTS "${nombre}" ON ${tabla};\n`;
      ultimo = m.index;
      insertadas++;
    }
  }
  salida += sql.slice(ultimo);
  return { sql: salida, insertadas };
}

let totalDrops = 0;
let totalDropsFunc = 0;

/**
 * Algunas migraciones cambian el TIPO DE RETORNO de una función que ya
 * existía (p. ej. `cancelar_reserva`: de VOID a TEXT) y por eso la
 * anteceden con `DROP FUNCTION ... CASCADE`. En una instalación nueva no
 * pasa nada, pero al re-ejecutar el archivo la función anterior sigue ahí y
 * Postgres responde "cannot change return type of existing function".
 *
 * Esta función localiza los `DROP FUNCTION` que ya traen las migraciones y
 * los replica delante de la PRIMERA definición de esa misma función (mismo
 * nombre y mismo número de argumentos), de modo que el orden final no cambia:
 * se dropea y se vuelve a crear exactamente igual que en la instalación real.
 *
 * Si el DROP no encaja (otra sobrecarga), no se inserta nada: como lleva
 * `IF EXISTS` no puede romper nada.
 */
function replicarDropsDeFunciones(sqlTotal) {
  const reDrop = /DROP FUNCTION IF EXISTS\s+([\w.]+)\s*\(([^)]*)\)\s*(CASCADE)?\s*;/g;
  const drops = [];
  let d;
  while ((d = reDrop.exec(sqlTotal)) !== null) {
    drops.push({
      sentencia: d[0],
      nombre: d[1].replace(/^public\./, "").toLowerCase(),
      argCount: d[2].trim() === "" ? 0 : d[2].split(",").length,
    });
  }

  // Punto de inserción = primera CREATE OR REPLACE de esa misma función
  // (mismo nombre y mismo número de argumentos).
  const inserciones = new Map(); // índice → [sentencias]
  for (const drop of drops) {
    const reCreate = new RegExp(
      `CREATE OR REPLACE FUNCTION\\s+(?:public\\.)?${drop.nombre}\\s*\\(([^)]*)\\)`,
      "gi",
    );
    let c;
    while ((c = reCreate.exec(sqlTotal)) !== null) {
      const argCount = c[1].trim() === "" ? 0 : c[1].split(",").length;
      if (argCount !== drop.argCount) continue;
      const lineasPrevias = sqlTotal
        .slice(Math.max(0, c.index - 600), c.index)
        .split("\n")
        .slice(-12)
        .join("\n");
      if (lineasPrevias.includes(drop.sentencia.trim())) break; // ya lo trae
      if (!inserciones.has(c.index)) inserciones.set(c.index, []);
      inserciones.get(c.index).push(drop.sentencia);
      break;
    }
  }

  // Aplicar de atrás hacia adelante para no desplazar los índices
  let salida = sqlTotal;
  for (const [indice, sentencias] of [...inserciones.entries()].sort((a, b) => b[0] - a[0])) {
    salida =
      salida.slice(0, indice) +
      sentencias.join("\n") +
      "\n\n" +
      salida.slice(indice);
    totalDropsFunc += sentencias.length;
  }
  return salida;
}

const migraciones = readdirSync(carpetaMigraciones)
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (migraciones.length === 0) {
  console.error("No se encontraron migraciones en supabase/migrations/");
  process.exit(1);
}

const cabecera = `-- ============================================================================
-- INSTALACIÓN COMPLETA — Gestión de Reservas de Espacios
-- ============================================================================
-- ARCHIVO GENERADO AUTOMÁTICAMENTE. NO LO EDITES A MANO.
--   · Origen: supabase/migrations/*.sql (orden numérico, sin tocar nada)
--   · Regenerar: node scripts/crear-instalacion-completa.mjs
--
-- CÓMO USARLO
--   1. Proyecto nuevo de Supabase → SQL Editor → New query
--   2. Pega TODO el contenido de este archivo
--   3. Pulsa RUN (▶) y espera a que termine sin errores
--
-- Contiene ${migraciones.length} migraciones aplicadas en orden. Las migraciones
-- posteriores sobreescriben (CREATE OR REPLACE / DROP IF EXISTS) lo que crearon
-- las anteriores: ese es el estado final correcto.
-- ============================================================================
`;

const secciones = migraciones.map((nombre) => {
  const sql = readFileSync(join(carpetaMigraciones, nombre), "utf8")
    .replace(/\r\n/g, "\n")
    .trimEnd();
  const reejecutable = hacerReejecutable(sql);
  totalDrops += reejecutable.insertadas;
  const linea = "-- ".repeat(26);
  return `\n\n${linea}\n-- MIGRACIÓN: ${nombre}\n${linea}\n\n${reejecutable.sql}\n`;
});

const contenidoFinal = replicarDropsDeFunciones(cabecera + secciones.join(""));
writeFileSync(archivoSalida, contenidoFinal, "utf8");

const lineas = contenidoFinal.split("\n").length;
console.log(`✔ ${migraciones.length} migraciones unidas → supabase/INSTALACION_COMPLETA.sql (${lineas} líneas)`);
console.log(`  + ${totalDrops} DROP POLICY y ${totalDropsFunc} DROP FUNCTION añadidos para que se pueda ejecutar más de una vez`);
console.log("  " + migraciones.join("\n  "));
