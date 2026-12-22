// =============================================================================
// PRUEBA DE NAVEGADOR DE LA RUTA B (Supabase autoalojado + web en el mismo dominio)
// =============================================================================
// Comprueba con un navegador real lo que documenta el README en la Ruta B:
//   1. La web carga desde el dominio.
//   2. El login funciona contra la API de Supabase (mismo dominio, sin CORS).
//   3. Tras entrar se ve la pantalla de administración.
//
// Uso (con la topología de la Ruta B levantada):
//   node scripts/validacion/e2e-ruta-b.mjs
//   node scripts/validacion/e2e-ruta-b.mjs http://localhost:8088
//
// Variables opcionales: RUTA_B_URL, RUTA_B_EMAIL, RUTA_B_PASS, RUTA_B_SHOT
// =============================================================================
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? process.env.RUTA_B_URL ?? "http://localhost:8088";
const EMAIL = process.env.RUTA_B_EMAIL ?? "admin@anso.test";
const PASS = process.env.RUTA_B_PASS ?? "Admin123!";
const SHOT = process.env.RUTA_B_SHOT ?? null;

let fallos = 0;
const ok = (m) => console.log(`  ✔ ${m}`);
const mal = (m) => { fallos++; console.log(`  ✘ ${m}`); };

const browser = await chromium.launch();
const page = await browser.newPage();
const erroresConsola = [];
page.on("pageerror", (e) => erroresConsola.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") erroresConsola.push(m.text()); });

try {
  console.log(`\nRuta B — navegador contra ${BASE}\n`);

  // 1. La web carga
  await page.goto(BASE, { waitUntil: "networkidle", timeout: 45000 });
  const titulo = await page.title();
  titulo.toLowerCase().includes("espacios")
    ? ok(`La web carga (título: "${titulo}")`)
    : mal(`Título inesperado: "${titulo}"`);

  // 2. Login
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 45000 });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[placeholder="••••••••"]', PASS);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("login"), { timeout: 30000 }),
    page.click('button[type="submit"]'),
  ]);
  ok(`Login correcto → ${new URL(page.url()).pathname}`);

  // 3. Se ve la aplicación (con datos reales de la base de datos)
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(3000); // los datos llegan de Supabase después del HTML
  const texto = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  texto.length > 200
    ? ok(`Pantalla con contenido (${texto.length} caracteres)`)
    : mal(`La pantalla salió vacía → "${texto.slice(0, 300)}"`);

  if (SHOT) {
    await page.screenshot({ path: SHOT, fullPage: false });
    ok(`Captura guardada en ${SHOT}`);
  }

  // 4. Errores de consola (uno tolerado: el aviso de Vite en desarrollo)
  const reales = erroresConsola.filter((e) => !/ResizeObserver|favicon/i.test(e));
  reales.length === 0
    ? ok("Sin errores de JavaScript en consola")
    : mal(`Errores en consola: ${reales.slice(0, 3).join(" | ")}`);
} catch (e) {
  mal(`Excepción: ${e.message}`);
} finally {
  await browser.close();
}

console.log(fallos === 0 ? "\n✅ RUTA B: todo OK en navegador\n" : `\n❌ ${fallos} comprobación(es) fallida(s)\n`);
process.exit(fallos === 0 ? 0 : 1);
