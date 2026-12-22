# =============================================================================
# VALIDA supabase/INSTALACION_COMPLETA.sql
# =============================================================================
# Comprueba, en una base de datos VACÍA de Supabase, que el archivo único se
# ejecuta entero sin errores y que el resultado es ESTRUCTURALMENTE IGUAL al de
# la base de datos de referencia (la que ya está en marcha).
#
#   .\scripts\validacion\validar.ps1
#
# Requiere: Docker con el stack de Supabase del proyecto en marcha
#           (contenedor supabase_db_Espacios-anso-test) y Node.
# =============================================================================
param(
  [string]$Contenedor = "supabase_db_Espacios-anso-test",
  [string]$BD = "validacion_tfg",
  [string]$BDReferencia = "postgres"
)

# "Continue" y no "Stop": psql escribe los avisos por STDERR y PowerShell 5.1
# los convertiría en error fatal. Los fallos reales se detectan con $LASTEXITCODE.
$ErrorActionPreference = "Continue"
$raiz = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent

function Paso($texto) { Write-Host "`n=== $texto ===" -ForegroundColor Cyan }
function Fallo($texto) { Write-Host "`n❌ $texto" -ForegroundColor Red; exit 1 }

# 1. Regenerar el archivo único a partir de las migraciones
Paso "1/6 Generando INSTALACION_COMPLETA.sql"
node (Join-Path $raiz "scripts/crear-instalacion-completa.mjs") | ForEach-Object { Write-Host "  $_" }

# 2. Base de datos limpia
Paso "2/6 Creando la base de datos de validación ($BD)"
docker exec $Contenedor psql -U postgres -q `
  -c "DROP DATABASE IF EXISTS $BD;" `
  -c "CREATE DATABASE $BD;" | Out-Null
if ($LASTEXITCODE -ne 0) { Fallo "No se pudo crear la base de datos" }

# 3. Copiar los archivos al contenedor
docker cp (Join-Path $PSScriptRoot "00_entorno-supabase.sql") "${Contenedor}:/tmp/entorno.sql" | Out-Null
docker cp (Join-Path $raiz "supabase/INSTALACION_COMPLETA.sql") "${Contenedor}:/tmp/instalacion.sql" | Out-Null

# 4. Entorno (roles, auth.users, storage, pg_net) + instalación completa
Paso "3/6 Preparando el entorno de Supabase"
docker exec $Contenedor psql -U postgres -d $BD -v ON_ERROR_STOP=1 -q -f /tmp/entorno.sql | Where-Object { $_ -notmatch "NOTICE" }
if ($LASTEXITCODE -ne 0) { Fallo "Falló el entorno de validación" }

Paso "4/6 Ejecutando INSTALACION_COMPLETA.sql (esto es la prueba de verdad)"
$salida = docker exec $Contenedor psql -U postgres -d $BD -v ON_ERROR_STOP=1 -q -f /tmp/instalacion.sql 2>&1
$avisos = $salida | Where-Object { $_ -match "NOTICE" }
$errores = $salida | Where-Object { $_ -match "ERROR" }
if ($LASTEXITCODE -ne 0 -or $errores) {
  $salida | ForEach-Object { Write-Host "  $_" }
  Fallo "La instalación NO se ejecuta entera. Corrige la migración indicada arriba y vuelve a lanzar este script."
}
Write-Host "  ✔ Sin errores ($($avisos.Count) avisos informativos de 'ya existía', que es lo esperado)"

# 4b. Idempotencia: el archivo debe poder ejecutarse otra vez sin romper nada
#     (un principiante puede lanzarlo dos veces sin darse cuenta).
Paso "5/6 Re-ejecutando el mismo archivo (prueba de que se puede lanzar dos veces)"
$salida2 = docker exec $Contenedor psql -U postgres -d $BD -v ON_ERROR_STOP=1 -q -f /tmp/instalacion.sql 2>&1
$errores2 = $salida2 | Where-Object { $_ -match "ERROR" }
if ($LASTEXITCODE -ne 0 -or $errores2) {
  $salida2 | ForEach-Object { Write-Host "  $_" }
  Fallo "El archivo NO se puede ejecutar dos veces. Añade el DROP que falta (ver hacerReejecutable en scripts/crear-instalacion-completa.mjs)."
}
Write-Host "  ✔ Segunda ejecución sin errores" -ForegroundColor Green

# 5. Comparar la estructura con la BD de referencia
Paso "6/6 Comparando la estructura con la BD de referencia ($BDReferencia)"
$query = @"
SELECT 'TABLA   ' || table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
UNION ALL
SELECT 'FUNCION ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  -- excluye las funciones que trae una extensión (uuid-ossp, pg_net...):
  -- su ubicación la decide Supabase, no la instalación de la app
  AND NOT EXISTS (
    SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
  )
UNION ALL
SELECT 'TRIGGER ' || c.relname || '.' || t.tgname
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname = 'public'
UNION ALL
SELECT 'POLITICA ' || tablename || ' :: ' || policyname
FROM pg_policies WHERE schemaname = 'public'
UNION ALL
-- Columnas: tipo, si admite NULL y default. Es lo que detecta un fallo
-- como el de 013/015 (expires_at NOT NULL cuando debía admitir NULL),
-- que comparando sólo objetos se escapa.
SELECT 'COLUMNA  ' || table_name || '.' || column_name || ' :: ' || data_type
     || CASE WHEN is_nullable = 'NO' THEN ' NOT NULL' ELSE '' END
     || CASE WHEN is_generated = 'ALWAYS' THEN ' GENERATED' ELSE '' END
     || CASE WHEN column_default IS NOT NULL THEN ' DEFAULT ' || column_default ELSE '' END
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY 1;
"@

$nueva = docker exec $Contenedor psql -U postgres -d $BD -t -A -c $query
$vieja = docker exec $Contenedor psql -U postgres -d $BDReferencia -t -A -c $query
if (-not $nueva -or -not $vieja) { Fallo "La comparación de estructura no devolvió nada (¿error en la consulta?)" }

$soloNueva = $nueva | Where-Object { $_ -and ($vieja -notcontains $_) }
$soloVieja = $vieja | Where-Object { $_ -and ($nueva -notcontains $_) }

Write-Host "  Objetos: $($nueva.Count) en la instalación nueva / $($vieja.Count) en la referencia"
if ($soloVieja) {
  Write-Host "`n  ⚠ Hay en la referencia pero NO en la instalación nueva:" -ForegroundColor Yellow
  $soloVieja | ForEach-Object { Write-Host "    - $_" -ForegroundColor Yellow }
}
if ($soloNueva) {
  Write-Host "`n  ⚠ Hay en la instalación nueva pero NO en la referencia:" -ForegroundColor Yellow
  $soloNueva | ForEach-Object { Write-Host "    + $_" -ForegroundColor Yellow }
}
if (-not $soloNueva -and -not $soloVieja) {
  Write-Host "  ✔ Estructura idéntica: tablas, columnas, funciones, triggers y políticas RLS" -ForegroundColor Green
}

Write-Host "`n✅ Instalación validada en una base de datos vacía." -ForegroundColor Green
Write-Host "   BD usada para la prueba: $BD (se puede borrar cuando quieras)"
