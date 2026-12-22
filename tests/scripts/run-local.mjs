import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const args = new Set(process.argv.slice(2));
const hostMode = args.has("--host");
const prepareOnly = args.has("--prepare-only");
const keepData = args.has("--keep-data");
const projectId = "Espacios-anso-test";
const dbContainer = `supabase_db_${projectId}`;
const restContainer = `supabase_rest_${projectId}`;

function log(message) {
  process.stdout.write(`\n[test-local] ${message}\n`);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    shell: options.shell ?? false,
  });
  if (result.error) {
    console.error(`[test-local] No se pudo ejecutar ${command}:`, result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    if (options.capture) {
      process.stderr.write(result.stdout ?? "");
      process.stderr.write(result.stderr ?? "");
    }
    if (!options.allowFailure) process.exit(result.status ?? 1);
  }
  return result;
}

function runNpx(commandArgs, options = {}) {
  return run("npx", commandArgs, { ...options, shell: true });
}

function readStatus() {
  const result = runNpx(["supabase", "status", "--workdir", "tests", "-o", "json"], {
    capture: true,
    allowFailure: true,
  });
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(output.slice(start, end + 1));
  } catch {
    return null;
  }
}

function findDbContainer() {
  const result = run("docker", ["ps", "--format", "{{.Names}}"], {
    capture: true,
    allowFailure: true,
  });
  const names = (result.stdout ?? "")
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  return (
    names.find((name) => name === dbContainer) ??
    names.find((name) => name.includes(projectId) && name.startsWith("supabase_db_")) ??
    null
  );
}

function applySql(container, file) {
  const base = path.basename(file);
  const copy = spawnSync("docker", ["cp", file, `${container}:/tmp/${base}`], {
    cwd: root,
    encoding: "utf8",
  });
  if (copy.status !== 0) {
    process.stderr.write(copy.stdout ?? "");
    process.stderr.write(copy.stderr ?? "");
    process.exit(copy.status ?? 1);
  }

  const psql = spawnSync(
    "docker",
    [
      "exec",
      container,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      `/tmp/${base}`,
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (psql.status !== 0) {
    process.stderr.write(psql.stdout ?? "");
    process.stderr.write(psql.stderr ?? "");
    process.exit(psql.status ?? 1);
  }
  process.stdout.write(`  ok ${base}\n`);
}

function applyMigrations(container) {
  // Las migraciones se aplican tal cual están en supabase/migrations, en orden
  // numérico, igual que en un proyecto de Supabase en la nube. 002_triggers.sql
  // ya es idempotente desde cero (antes hacía falta parchearlo: ver el histórico
  // de este fichero y tests/sql/000_bootstrap_recurrentes.sql, retirados).
  log("Aplicando migraciones de supabase/migrations en orden");
  const migrationsDir = path.join(root, "supabase", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => path.join(migrationsDir, name));

  // Único añadido propio de pruebas: los GRANT que la suite necesita.
  files.push(path.join(root, "tests", "sql", "099_test_grants.sql"));

  for (const file of files) applySql(container, file);

  process.stdout.write("  recargando el esquema de PostgREST...\n");
  run("docker", ["restart", restContainer], { capture: true });
  spawnSync("node", ["-e", "setTimeout(()=>{}, 3500)"], {
    cwd: root,
    stdio: "ignore",
  });
}

function seed(status) {
  log("Sembrando usuarios, roles, espacios y reservas sintéticas");
  run("node", ["tests/seed/seed.mjs"], {
    env: {
      SUPABASE_URL: status.API_URL,
      SUPABASE_ANON_KEY: status.ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    },
  });
}

function main() {
  if (!keepData) {
    const running = readStatus();
    if (!running) {
      log("Arrancando Supabase local aislado (puertos 55321/55322)");
      runNpx(["supabase", "start", "--workdir", "tests"]);
    } else {
      log(`Supabase de pruebas ya está arrancado (${running.API_URL})`);
    }

    log("Reiniciando la base de datos de pruebas");
    runNpx(["supabase", "db", "reset", "--local", "--workdir", "tests", "--no-seed"]);

    const container = findDbContainer();
    if (!container) throw new Error(`No se encontró el contenedor ${dbContainer}`);
    applyMigrations(container);
  }

  const status = readStatus();
  if (!status?.API_URL) throw new Error("No se pudo leer el estado de Supabase local.");
  if (!keepData) seed(status);

  const testEnv = {
    SUPABASE_URL: status.API_URL,
    SUPABASE_ANON_KEY: status.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  };

  log(`Supabase de pruebas listo: ${status.API_URL}`);
  if (prepareOnly) {
    // Salida pensada para usar este stack como base de datos REAL de la app
    // (modo demo del proyecto: tests/README.md): solo hay que pegarla en el .env.
    log("Para que la web use esta base de datos, copia en tu .env:");
    log(`  VITE_SUPABASE_URL=${status.API_URL}`);
    log(`  VITE_SUPABASE_ANON_KEY=${status.ANON_KEY}`);
    return;
  }

  if (hostMode) {
    log("Ejecutando pruebas unitarias en el host");
    run("npm", ["run", "test:unit:coverage"], { env: testEnv, shell: true });
    log("Ejecutando integración en el host contra el Supabase local");
    run("npm", ["run", "test:integration"], { env: testEnv, shell: true });
    log("Ejecutando aceptación en el host (Vite se arranca desde Playwright)");
    const acceptanceEnv = { ...testEnv };
    delete acceptanceEnv.PLAYWRIGHT_BASE_URL;
    run("npm", ["run", "test:acceptance"], {
      env: acceptanceEnv,
      shell: true,
    });
    return;
  }

  log("Ejecutando unitarias, integración y aceptación en Docker");
  const compose = run(
    "docker",
    [
      "compose",
      "-f",
      "tests/docker-compose.yml",
      "up",
      "--build",
      "--abort-on-container-exit",
      "--exit-code-from",
      "tests",
    ],
    {
      env: {
        ...testEnv,
        SUPABASE_TEST_URL_DOCKER: "http://host.docker.internal:55321",
        SUPABASE_TEST_ANON_KEY: status.ANON_KEY,
        SUPABASE_TEST_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
      },
      allowFailure: true,
    },
  );

  // El contenedor no monta los directorios de salida: así Vitest y
  // Playwright pueden limpiarlos sin chocar con un bind mount de Windows.
  // Los artefactos se copian al host cuando el contenedor ya ha terminado.
  log("Copiando artefactos de test al host");
  for (const directory of ["coverage", "playwright-report", "test-results"]) {
    const destination = path.join(root, "tests", directory);
    fs.mkdirSync(destination, { recursive: true });
    run(
      "docker",
      ["cp", `espacios-anso-tests:/app/tests/${directory}/.`, destination],
      { capture: true, allowFailure: true },
    );
  }

  if (compose.status !== 0) process.exit(compose.status ?? 1);
  log("Artefactos: tests/coverage, tests/playwright-report y tests/test-results");
}

try {
  main();
} catch (error) {
  console.error("[test-local] Error:", error.message);
  process.exit(1);
}
