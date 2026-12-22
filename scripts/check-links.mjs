// Comprueba que todos los enlaces internos (#ancla) de un Markdown apuntan a
// un encabezado que existe. Uso: node scripts/check-links.mjs README.md tests/README.md
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

const slug = (s) =>
  s.toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-"); // GitHub sustituye CADA espacio por un guion (sin juntarlos)

const githubSlug = (s, usados) => {
  let base = slug(s);
  if (usados.has(base)) {
    let i = 1;
    while (usados.has(`${base}-${i}`)) i++;
    base = `${base}-${i}`;
  }
  usados.add(base);
  return base;
};

let fallos = 0;
for (const fichero of process.argv.slice(2)) {
  const md = readFileSync(fichero, "utf8");
  const lineas = md.split("\n");

  // anclas disponibles (encabezados de este fichero)
  const anclas = new Set();
  const usados = new Set();
  for (const l of lineas) {
    const m = l.match(/^#{1,6}\s+(.*)$/);
    if (m) anclas.add(githubSlug(m[1].replace(/[*_`]/g, ""), usados));
  }

  // enlaces internos
  let n = 0;
  lineas.forEach((l, i) => {
    for (const m of l.matchAll(/\]\(#([^)]+)\)/g)) {
      n++;
      if (!anclas.has(m[1])) {
        fallos++;
        console.log(`  ✘ ${fichero}:${i + 1} → #${m[1]}`);
      }
    }
  });

  // enlaces relativos a otros ficheros del repo: comprueba que el fichero existe
  const base = resolve(fichero);
  for (const l of lineas) {
    for (const m of l.matchAll(/\]\((?!https?:|#)([^)#]+)(#[^)]*)?\)/g)) {
      const destino = resolve(dirname(base), m[1]);
      if (!existsSync(destino)) {
        fallos++;
        console.log(`  ✘ ${fichero} → fichero inexistente: ${m[1]}`);
      }
    }
  }

  console.log(`  ${fichero}: ${n} enlaces internos, ${anclas.size} anclas disponibles`);
}
console.log(fallos === 0 ? "\n✔ Todos los enlaces cuadran" : `\n✘ ${fallos} enlace(s) rotos`);
process.exit(fallos ? 1 : 0);
