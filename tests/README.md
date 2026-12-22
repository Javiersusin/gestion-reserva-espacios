# Pruebas de Espacios Ansó

Esta carpeta contiene una suite pequeña y reproducible para comprobar los flujos
principales de la aplicación y las APIs que usa. Todo se ejecuta contra un
**Supabase local en Docker**, con usuarios y datos sintéticos, sin tocar el
proyecto de producción.

## Estructura

```text
tests/
├── unit/                 # Funciones y componentes aislados (Vitest)
├── integration/          # API real contra Supabase local (Vitest + supabase-js)
├── acceptance/           # Flujos de usuario en navegador (Playwright)
├── support/              # Credenciales y datos sintéticos compartidos
├── seed/                 # Crea usuarios, roles, espacios y reservas de prueba
├── sql/                  # GRANTs de prueba (099_test_grants.sql)
├── supabase/             # Configuración aislada del stack local
├── scripts/run-local.mjs # Arranca la base, aplica migraciones, siembra y ejecuta
├── Dockerfile            # Imagen de la app y de la suite
├── docker-compose.yml    # App + tests en Docker
├── vitest.config.ts
├── vitest.integration.config.ts
└── playwright.config.ts
```

Las tres capas están separadas a propósito:

| Capa | Qué comprueba | Qué no comprueba |
| --- | --- | --- |
| Unitaria | Cálculos, mappers y renderizado de un componente aislado | Base de datos, RLS, navegador |
| Integración | Autenticación, consultas, RPC y RLS contra Supabase local | Interfaz visual completa |
| Aceptación | Login, reservas, confirmación, cancelación y pantallas reales | Carga, concurrencia o correo real |

## Puesta en marcha

Requisitos: Node.js, Docker Desktop y el CLI de Supabase (se usa con `npx`).

```bash
npm install
```

Comandos principales:

```bash
# Unitarias, sin base de datos
npm test
npm run test:unit:coverage

# Suite completa: unitarias + integración + aceptación
# En Docker (recomendado para reproducir el entorno)
npm run test:local

# La misma suite, ejecutando Vitest y Playwright en el host
npm run test:local:host

# Sólo preparar el Supabase local y los datos sintéticos
npm run test:prepare
```

`npm run test:integration` y `npm run test:acceptance` existen para ejecutar una
capa concreta, pero necesitan que el stack local esté preparado y que las
variables `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY`
apunten al Supabase de pruebas. La forma sencilla de obtener ese entorno es
usar `npm run test:local` o `npm run test:local:host`.

### Qué hace el runner

1. Usa el proyecto Supabase `Espacios-anso-test`, en los puertos **55321** (API)
   y **55322** (PostgreSQL). No ejecuta `supabase link`.
2. Reinicia la base local y aplica las migraciones de `supabase/migrations`.
3. Añade una pieza sólo para pruebas:
   - `tests/sql/099_test_grants.sql`: GRANTs mínimos para los roles de la API.
4. Siembra usuarios (`admin@anso.test`, `usuario@anso.test`, `otro@anso.test`),
   roles, cuatro espacios y reservas en estados conocidos.
5. Ejecuta unitarias, integración y aceptación.

> Las migraciones se aplican **tal cual** están en `supabase/migrations`, sin
> parches: `002_triggers.sql` arranca desde cero desde que se corrigieron sus
> dos erratas (un `ALTER TABLE` anterior a su `CREATE TABLE` y un
> `RETURNING id INTO v_id;` perdido).

### Docker

El compose levanta una app Vite y un contenedor de pruebas. El navegador usa
`http://host.docker.internal:5173` en lugar de `http://app:5173` porque Chromium
aplica HSTS al nombre corto `app` y redirige la navegación a HTTPS. Por el mismo
motivo Vite permite explícitamente ese Host.

El runner copia al host los artefactos generados:

- `tests/coverage/index.html`
- `tests/playwright-report/index.html`
- `tests/test-results/`

Si hace falta limpiar los contenedores de la suite:

```bash
docker compose -f tests/docker-compose.yml down --remove-orphans
```

## Modo demo: probar la app entera en tu PC

Esto no es una prueba: es la aplicación **funcionando** con una base de datos
Supabase local y la web en Docker, sin tocar la nube. Sirve para verla, hacer
una demo o enseñarla. Los datos son de prueba y **no se ven desde otros
equipos** (el despliegue real está en el README principal: [Ruta A](../README.md#3-ruta-a--supabase-y-web-en-la-nube-recomendada)
= nube, [Ruta B](../README.md#4-ruta-b--todo-en-tu-servidor-producción) = tu
servidor).

Requisitos: Node.js, Docker Desktop arrancado y el código clonado. Si partes
de cero:

```bash
git clone -b openresource https://github.com/Javiersusin/gestion-reserva-espacios.git
cd gestion-reserva-espacios
npm install
```

1. Arranca la base de datos local y los datos de prueba:

   ```bash
   npm run local:db
   ```

   Al terminar imprime **las dos líneas que necesitas**:

   ```text
   VITE_SUPABASE_URL=http://127.0.0.1:55321
   VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
   ```

2. Copia `.env.example` a `.env`, pega esas dos líneas y pon
   `VITE_SITE_URL=http://localhost:8080` (el valor de ejemplo apunta al 5173
   de desarrollo).

3. Arranca la web:

   ```bash
   docker compose up -d --build
   ```

4. Abre **http://localhost:8080** (o el puerto `PUERTO` de tu `.env`).

| Email | Contraseña | Rol |
|---|---|---|
| `admin@anso.test` | `Admin123!` | Administrador |
| `usuario@anso.test` | `Usuario123!` | Vecino |
| `otro@anso.test` | `Otro123!` | Segundo vecino |

Notas:

- `npm run local:db` **borra y recrea** la base de datos en cada ejecución: es
  una base de pruebas.
- En este modo **no salen emails** (no hay Resend ni edge functions).
- Cambios en `.env` → `docker compose up -d --build` (el front se recompila).
- Para pararlo: `docker compose down` y `npx supabase stop --workdir tests`.

## Resultados comprobados

Última ejecución completa sobre el Supabase local (`npm run test:prepare` y
después las tres capas en el host):

| Capa | Archivos | Pruebas | Resultado |
| --- | ---: | ---: | ---: |
| Unitarias | 3 | 27 | 27 correctas |
| Integración | 5 | 30 | 30 correctas |
| Aceptación | 4 | 11 | 11 correctas (9 pasan y 2 fallos esperados) |
| **Total** | **12** | **68** | **66 correctas + 2 fallos esperados** |

> **La aceptación deja la BD tocada.** `booking.spec` confirma la solicitud
> sembrada y `cancellation.spec` cancela la reserva sembrada, así que una
> segunda ejecución sin re-siembrar falla en esas dos pruebas (les falta el
> estado inicial). Antes de repetir la capa de aceptación: `npm run
> test:prepare`. El runner `npm run test:local` ya hace reset + seed en cada
> pasada.

La cobertura se calcula sólo sobre los módulos seleccionados en
`tests/vitest.config.ts`:

| Métrica | Cobertura |
| --- | ---: |
| Statements | 99,25 % |
| Branches | 80,00 % |
| Functions | 88,46 % |
| Lines | 99,25 % |

**Qué mide:** `src/lib/utils.ts`, `src/lib/supabase/mappers.ts` y
`src/pages/LoginPage.tsx`. **Qué no mide:** el resto de la aplicación, las
políticas RLS, las migraciones, la concurrencia, la entrega de correo ni la
disponibilidad real.

## Fallos conocidos y fallos esperados

Estas pruebas usan `test.fail` para que la suite termine correctamente cuando el
defecto sigue presente. Si alguien corrige el defecto, la prueba fallará y
avisará de que hay que quitar la marca.

| ID | Comprobación | Situación observada |
| --- | --- | --- |
| SEC-01 | Insertar directamente una reserva de pago como gratuita | Con `estado = "confirmada"` PostgREST responde `400` desde la migración `016` (antes `201`). Sigue fallando la prueba porque espera `401/403`. Insertándola como `pendiente` con `es_gratuito = true` y `estado_pago = "pagado"` **sigue devolviendo `201`**: la RLS de INSERT sólo comprueba `usuario_id`. |
| SEC-02 | Leer una reserva confirmada de otro usuario | El usuario normal puede leerla; la política `reservas_select` permite estados `confirmada` y `pendiente` sin comprobar el propietario. |

Estos hallazgos son evidencias de la suite, no cambios aplicados al proyecto.

> **DB-01 resuelto.** «Crear una reserva gratuita desde la interfaz» fallaba
> porque `reservar_espacio` insertaba `expires_at = NULL` en una columna que
> seguía siendo `NOT NULL` (la UI mostraba *No se ha podido crear la reserva.*).
> La migración `015_expira_null.sql` lo arregló y la prueba ya es normal: ya no
> usa `test.fail` y comprueba que la reserva se crea y se navega a la
> confirmación. La encontró la validación de la Ruta B (Supabase self-hosted).

> **016 aplicado.** La migración nueva `016_bloqueo_escalada_privilegios.sql`
> impide que un usuario no administrador (a) pase su reserva a `confirmada` o la
> inserte ya confirmada y (b) toque `baneado`, `canc_max_por_mes`,
> `canc_usadas_mes` ni `canc_mes` de su propio perfil. Distingue la escritura
> directa de la API (`current_user = 'authenticated'`) de la escritura interna
> (RPC `SECURITY DEFINER`, `service_role`, consola), así que **no toca ninguna
> RPC**: `reservar_espacio`, `cancelar_reserva` y las recurrentes siguen igual.
> Comprobado sólo en Supabase local: `npm run test:prepare` +
> `npm run test:integration` → **18/18** (10 nuevas en
> `tests/integration/privileges-api.test.ts`) y `npm run test:unit` → **27/27**.

> **017 aplicado.** La migración nueva `017_atomicidad_aforo_horario.sql`
> hace cinco cosas, todas en servidor:
>
> 1. **Aforo con bloqueo.** Toda creación o confirmación de reserva bloquea la
>    fila del espacio (`SELECT ... FOR UPDATE`) y vuelve a contar el aforo en la
>    misma transacción: INSERT directo (trigger nuevo sobre `reservas`),
>    confirmación del administrador (redefinición del trigger de la `006`) y
>    materialización recurrente (`materializar_recurrente`, que además bloquea
>    la fila del bloque para que no se materialice dos veces).
> 2. **Horario validado en el servidor.** La franja tiene que caer dentro de
>    `espacio_horario` para esa fecha; la fianza sigue pudiéndose pedir de
>    00:00 a 23:59, que es lo que ofrece la interfaz. Las fechas ya materializadas
>    de un bloque recurrente quedan exentas para no dejarlas sin confirmar si el
>    administrador cambió el horario.
> 3. **Bloques duplicados.** No se crea dos veces el mismo bloque recurrente
>    (mismo espacio, usuario, días, franja y periodo), ni se confirma dos veces.
> 4. **Ediciones simultáneas.** `espacios.updated_at` con su trigger y la nueva
>    RPC `guardar_espacio`, que guarda espacio + horarios + roles en una sola
>    transacción y devuelve un error si el formulario trae una marca vieja.
> 5. **Roles atómicos.** La nueva RPC `actualizar_roles_usuario` reemplaza el
>    DELETE + INSERT con rollback manual que hacía la interfaz.
>
> La interfaz usa esas dos RPC (`useSpaces.saveSpace`, `useRoles.updateUserRoles`)
> y traduce los mensajes nuevos de horario y de bloque duplicado.
> Comprobado sólo en Supabase local: `npm run test:prepare` +
> `npm run test:integration` → **30/30** (12 nuevas en
> `tests/integration/atomicidad-api.test.ts`) y `npm run test:unit` → **27/27**.
> Dos de esas pruebas lanzan peticiones **simultáneas** (cuatro confirmaciones
> de la misma franja y dos confirmaciones del mismo bloque recurrente); se
> comprobó que la de aforo **falla si se quita el `FOR UPDATE`** a mano, o sea
> que detecta la carrera de verdad. Las franjas de las pruebas existentes se
> movieron a los horarios reales del seed (09:00–10:00, 11:00–12:00, 17:00–18:00),
> porque el trigger nuevo rechaza las que están fuera.

## Límites actuales

- No se prueba la entrega real de correo ni la Edge Function: `edge_runtime`
  está desactivado y `notif_function_url` queda vacío.
- Las reservas recurrentes tienen cobertura de **creación, lectura RLS y
  confirmación doble en paralelo** (017); sigue sin probarse el flujo completo
  de rechazo y cancelación de bloque.
- No hay pruebas de carga, concurrencia, accesibilidad ni navegadores distintos
  de Chromium.
- Los porcentajes de cobertura no demuestran que la aplicación completa esté
  cubierta.

## Seguridad

- No se usan credenciales, URL ni claves de producción.
- La integración comprueba que `SUPABASE_URL` sea local (`localhost`,
  `127.0.0.1`, `::1` o `host.docker.internal`) antes de crear clientes.
- La `service_role` sólo se usa en el seed y en la preparación/limpieza de
  escenarios de integración, nunca en el navegador.
- No se envían correos reales.
