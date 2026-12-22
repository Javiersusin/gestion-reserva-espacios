# Espacios — Gestión de reservas de espacios municipales

Aplicación web para que un ayuntamiento publique sus espacios (polideportivo,
sala de actos, aulas…) y los vecinos los reserven online, con aprobación del
ayuntamiento, calendarios, pagos/fianzas y avisos por email.

**Está pensada para usarse en cualquier pueblo:** el nombre, el código postal y
el email del ayuntamiento se cambian en un archivo de configuración, sin tocar
código (ver [Poner el nombre de tu pueblo](#5-poner-el-nombre-y-el-código-postal-de-tu-pueblo)).

## Índice

1. [Qué necesitas](#1-qué-necesitas)
2. [Las dos rutas de uso](#2-las-dos-rutas-de-uso)
3. [RUTA A — Supabase y web en la nube (recomendada)](#3-ruta-a--supabase-y-web-en-la-nube-recomendada)
4. [RUTA B — Todo en tu servidor (producción)](#4-ruta-b--todo-en-tu-servidor-producción)
5. [Poner el nombre y el código postal de tu pueblo](#5-poner-el-nombre-y-el-código-postal-de-tu-pueblo)
6. [Activar los emails (opcional)](#6-activar-los-emails-opcional)
7. [Errores típicos y cómo resolverlos](#7-errores-típicos-y-cómo-resolverlos)
8. [Referencia técnica](#8-referencia-técnica)

---

## 1. Qué necesitas

| | **RUTA A** (nube) | **RUTA B** (tu servidor) |
|---|---|---|
| **La base de datos** (Supabase) | Cuenta gratis en [supabase.com](https://supabase.com) | **En tu servidor**, con Docker |
| **La web** (front) | [Vercel](https://vercel.com) (gratis) | **En tu servidor**, con Docker |
| **Servidor** | No hace falta | Sí: un VPS con Ubuntu, 2 vCPU y 4 GB de RAM (~4–10 €/mes) |
| **Dominio** | Opcional (~10 €/año) | Sí (~10 €/año) |
| **GitHub** | Sí (gratis) | Sí (gratis) |
| **Node.js y Docker** | No (los usa Vercel) | No en el servidor (Docker compila); en tu PC si quieres las pruebas |
| **Emails** | [Resend](https://resend.com) (3.000/mes gratis) | Resend (igual) |
| **Tiempo la primera vez** | 15–30 min | 1–2 h |
| **Quién gestiona copias, actualizaciones y certificados** | Ellos | **Tú** |

> **Resumen:** quieres publicar el pueblo en internet sin instalar nada →
> **[Ruta A](#3-ruta-a--supabase-y-web-en-la-nube-recomendada)**.
> Quieres **el control total**: tus servidores, tus datos, tu dominio, sin
> depender de Vercel ni de Supabase → **[Ruta B](#4-ruta-b--todo-en-tu-servidor-producción)**.

---

## 2. Las dos rutas de uso

La aplicación es **la misma** en las dos rutas: mismos archivos, mismas
migraciones, misma configuración. Lo único que cambia es **dónde corre cada
pieza**.

| | Base de datos, login y fotos | La web (front) | ¿Se usa desde internet? | Para qué sirve |
|---|---|---|---|---|
| **[RUTA A](#3-ruta-a--supabase-y-web-en-la-nube-recomendada)** | **Supabase en la nube** (supabase.com) | **Vercel** (en la nube) | **Sí** — la usan tus vecinos desde el móvil | Publicar el pueblo en internet en media hora, sin servidor |
| **[RUTA B](#4-ruta-b--todo-en-tu-servidor-producción)** | **Supabase en tu servidor** (Docker) | **En tu servidor** (Docker + Caddy) | **Sí** — con tu dominio y tu HTTPS | Tenerlo **todo autoalojado**: tu VPS, tu dominio, tus datos |

```text
  RUTA A (todo en la nube)                RUTA B (todo en tu servidor)

  vecinos ──▶ Vercel ──▶ Supabase         vecinos ──▶ Caddy (HTTPS)
                (web)      (BD)                         │
             internet   internet              ┌─────────┴──────────┐
                                              ▼                    ▼
                                        /rest/v1  /auth/v1      el resto
                                        /storage/v1            (la web)
                                        /functions/v1
                                              │
                                              ▼
                                        Supabase (en tu VPS):
                                        Postgres · Auth · Storage
```

- En las **dos** rutas se configura igual: un archivo `.env` con el nombre del
  pueblo, el código postal y las claves de Supabase.
- En la Ruta A las claves las da supabase.com; en la Ruta B las genera tu
  propio Supabase (paso [B5](#b5-monta-supabase-base-de-datos-login-y-fotos)).
- En la Ruta B **todo va bajo un solo dominio** (`https://tupueblo.es`), así
  que no hay CORS que configurar: la web y la API comparten origen.

---

## 3. RUTA A — Supabase y web en la nube (recomendada)

Al final: la web queda en `https://tu-proyecto.vercel.app`, la base de datos en
`https://xxxx.supabase.co`, y **cualquiera puede entrar desde el móvil**.

### A1. Crea la base de datos (Supabase, en la nube)

1. Entra en [supabase.com](https://supabase.com) y regístrate (con GitHub o con tu email).
2. Pulsa **New Project** y rellena:
   - **Name**: el nombre del pueblo (ej. `espacios-biel`).
   - **Database Password**: una contraseña. **Guárdala**, no la pierdas.
   - **Region**: `Europe (Frankfurt)`.
   - Pulsa **Create new project** y espera ~2 minutos a que esté verde.
3. En el menú de la izquierda, **SQL Editor** → **New query**.
4. Abre el archivo **`supabase/INSTALACION_COMPLETA.sql`** de este repositorio,
   selecciónalo entero (`Ctrl+A`), cópialo (`Ctrl+C`) y pégalo en el editor.
5. Pulsa **RUN** (▶, abajo a la derecha). Tiene que terminar **sin mensajes
   rojos**. Si ves algo rojo, mira [Errores típicos](#7-errores-típicos-y-cómo-resolverlos).
6. Ve a **Project Settings** (icono de llave) → **API** y copia a un bloc de notas:
   - **Project URL** (algo como `https://abcdxyz.supabase.co`)
   - **anon public** (la clave larga que empieza por `eyJ…`)

> ⚠️ `INSTALACION_COMPLETA.sql` está pensado para una base de datos **nueva y
> vacía**. Es un archivo generado que une en orden las 15 migraciones de
> `supabase/migrations/`; se puede ejecutar más de una vez sin romper nada
> (está validado), pero si la base de datos ya tiene datos de otra instalación,
> crea un proyecto nuevo.


### A2. Sube el código a GitHub

Si todavía no tienes cuenta, créala en [github.com](https://github.com) (gratis).

Desde una terminal, dentro de la carpeta del proyecto:

```bash
git init
git add .
git commit -m "Versión inicial"
```

Luego en GitHub: **New repository** → ponle un nombre → **Create repository** →
copia el bloque que dice *"…or push an existing repository from the command
line"* y pégalo en la terminal:

```bash
git remote add origin https://github.com/TU-USUARIO/TU-REPO.git
git branch -M main
git push -u origin main
```

### A3. Prepara las variables de entorno

Copia el ejemplo y edítalo con el bloc de notas:

```bash
copy .env.example .env
```

> En macOS o Linux el comando es `cp .env.example .env`.

Rellena `.env` con los datos del **A1** y el de tu pueblo:

```env
VITE_NOMBRE_PUEBLO=Tu Pueblo
VITE_CODIGO_POSTAL=22000
VITE_EMAIL_AYUNTAMIENTO=ayuntamiento@tupueblo.es

VITE_SUPABASE_URL=https://abcdxyz.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...copia-la-aqui...

VITE_SITE_URL=https://TU-REPO.vercel.app
```

> Estas variables se **incrustan al compilar**: si cambias una, hay que volver
> a desplegar (Vercel lo hace solo al hacer `git push`).

### A4. Despliega en Vercel

1. Entra en [vercel.com](https://vercel.com) → **Sign up with GitHub**.
2. **Add New…** → **Project** → busca tu repositorio → **Import**.
3. En **Environment Variables** añade, una por una, las claves del `.env`
   (`VITE_NOMBRE_PUEBLO`, `VITE_CODIGO_POSTAL`, `VITE_EMAIL_AYUNTAMIENTO`,
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`).
4. Deja el resto de opciones como vienen (Vercel detecta Vite solo) y pulsa
   **Deploy**. Espera ~1 minuto.
5. Cuando termine, pulsa **Open** → ya tienes la web funcionando.

**Actualizarla:** cambia lo que necesites en el código, `git add . && git commit
-m "cambio" && git push` y Vercel vuelve a desplegar solo.

### A5. Ajustes finales en Supabase

- **Confirmación de email**: en Supabase → **Authentication** → **Sign In / Up**
  → **Email** → desactiva *Confirm email* mientras no tengas Resend configurado;
  si no, los usuarios no podrán validar su cuenta.
- **Fotos**: en **Storage** debe existir el bucket público `espacios` (lo crea
  el SQL del A1; si no está, **New bucket** → nombre `espacios` → marca
  **Public bucket**).
- **Hacerte administrador**: el SQL crea los roles, pero **no hay ninguna
  cuenta precreada**: la primera que registres es la que se hace
  administradora. En tres pasos:

  1. **Regístrate en la web** con el email que vayas a usar como
     administrador (ej. `ayuntamiento@tupueblo.es`) y entra.
  2. En el **SQL Editor** de Supabase ejecuta, **con ese mismo email**:

     ```sql
     INSERT INTO usuario_roles (usuario_id, rol_id)
     SELECT u.id, r.id FROM perfiles u CROSS JOIN roles r
     WHERE u.email = 'tu@email.com' AND r.nombre = 'admin'
     ON CONFLICT DO NOTHING;
     ```

  3. **Recarga la página** → ya aparece el panel de administración
     (Usuarios, Espacios, Solicitudes…).

  > Para añadir más administradores después, entra con el primero y da el
  > rol desde **Usuarios** (botón de roles de cada fila): ya no hace
  > falta tocar SQL.

---

## 4. RUTA B — Todo en tu servidor (producción)

Aquí **no dependes de nadie**: la base de datos, el login, las fotos, los
emails y la web corren en **tu servidor**, bajo **tu dominio**, con **tu
HTTPS**. Es la ruta de quien quiere autoalojarlo todo.

Arquitectura (lo que vas a montar):

```text
        INTERNET
           │  solo puertos 80 y 443 abiertos
           ▼
     ┌───────────────────────── TU VPS (Ubuntu) ─────────────────────────┐
     │  Caddy  →  HTTPS automático (Let's Encrypt)                       │
     │     ├─ /rest/v1  /auth/v1  /storage/v1  /functions/v1  ─▶ Supabase │
     │     └─ el resto ────────────────────────────────────────▶ web      │
     │                                                                    │
     │  Supabase (compose oficial): Postgres · Auth · Storage · API ·     │
     │                             Realtime · Edge Functions · Studio     │
     └────────────────────────────────────────────────────────────────────┘
```

### B1. Compra el servidor y el dominio

- **Servidor (VPS)** con Ubuntu: Hetzner, OVH, DigitalOcean, AWS… Mínimo
  **2 vCPU y 4 GB de RAM** (si puedes, 8 GB: Supabase son ~10 contenedores).
  Un VPS pequeño sale por 4–10 €/mes.
- **Dominio** para el pueblo (`tupueblo.es`): ~10 €/año.
- En el panel del proveedor, **abre solo los puertos 80 y 443**. Todo lo demás
  (5432, 8000, 3000…) debe quedarse **cerrado hacia internet**: por ahí solo
  tiene que entrar Caddy.

### B2. Apunta el dominio al servidor

En el panel de tu gestor de dominios, crea un registro **A**:

| Nombre | Valor |
|---|---|
| `@` (o vacío) | `LA-IP-DEL-SERVIDOR` |

Propaga en unos minutos. Comprueba con `ping tupueblo.es`.

### B3. Instala Docker en el servidor

Conectado por SSH (`ssh usuario@LA-IP-DEL-SERVIDOR`):

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
exit        # sal y vuelve a entrar para que el grupo surta efecto
docker --version
docker compose version
```

### B4. Sube el código

```bash
git clone -b openresource https://github.com/Javiersusin/gestion-reserva-espacios.git /opt/espacios
```

> No hace falta Node.js en el servidor: la imagen Docker compila la web.

### B5. Monta Supabase (base de datos, login y fotos)

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/supabase/supabase.git /opt/supabase
cd /opt/supabase
git sparse-checkout set docker
cd docker
cp .env.example .env
sh utils/generate-keys.sh --update-env
```

`generate-keys.sh` rellena en `.env` el `POSTGRES_PASSWORD`, el `JWT_SECRET`
y las claves `ANON_KEY` / `SERVICE_ROLE_KEY`. **Guarda esos valores**: el
`ANON_KEY` lo necesitas en el paso [B7](#b7-configura-la-web).

Ahora edita `/opt/supabase/docker/.env` y cambia esta línea, para que el
registro no dependa de un servidor de correo que todavía no existe:

```env
ENABLE_EMAIL_AUTOCONFIRM=true
```

> `true` = al registrarse no pide confirmar el email (si luego montas un SMTP
> real, vuelve a `false`). Sin esto, el registro devuelve
> *"Error sending confirmation email"*.

Arranca el stack oficial:

```bash
docker compose up -d --wait
docker compose ps        # todo debe decir "healthy"
```

> La primera vez descarga ~7 GB de imágenes y tarda unos minutos.

### B6. Instala la base de datos de la app

```bash
docker exec -i supabase-db psql -U postgres -d postgres < /opt/espacios/supabase/INSTALACION_COMPLETA.sql
```

Tiene que terminar **sin errores** (los avisos de «ya existía» son normales).
Comprueba que están las tablas:

```bash
docker exec supabase-db psql -U postgres -d postgres -t -A \
  -c "select count(*) from information_schema.tables where table_schema='public';"
# → 11
```

### B7. Configura la web

```bash
cd /opt/espacios
cp .env.example .env
```

Edita `.env`:

```env
VITE_NOMBRE_PUEBLO=Tu Pueblo
VITE_CODIGO_POSTAL=22000
VITE_EMAIL_AYUNTAMIENTO=ayuntamiento@tupueblo.es

VITE_SUPABASE_URL=https://tupueblo.es
VITE_SUPABASE_ANON_KEY=EL-ANON_KEY-DEL-PASO-B5
VITE_SITE_URL=https://tupueblo.es

DOMINIO=https://tupueblo.es
```

> En la Ruta B la web y la API comparten dominio: por eso las tres URLs son la
> misma. `DOMINIO` es lo que Caddy escucha (y de ahí saca el certificado).

### B8. Arranca la web con HTTPS

```bash
docker compose -f docker-compose.ruta-b.yml up -d --build
```

Abre **`https://tupueblo.es`**. La primera vez Caddy pide el certificado a
Let's Encrypt (~30 segundos) y a partir de ahí se renueva solo.

| Qué necesitas hacer | Comando |
|---|---|
| Cambiar el nombre/CP del pueblo | Editar `.env` y `docker compose -f docker-compose.ruta-b.yml up -d --build` |
| Ver la web | `docker compose -f docker-compose.ruta-b.yml logs -f web` |
| Ver Caddy (certificados, rutas) | `docker compose -f docker-compose.ruta-b.yml logs -f caddy` |
| Ver Supabase | `cd /opt/supabase/docker && docker compose logs -f` |
| Parar la web | `docker compose -f docker-compose.ruta-b.yml down` |
| Parar todo | lo anterior + `cd /opt/supabase/docker && docker compose down` |
| Cambiar el puerto (pruebas locales) | `PUERTO_HTTP=8088 DOMINIO=http://localhost VITE_SUPABASE_URL=http://localhost:8088 VITE_SITE_URL=http://localhost:8088 docker compose -f docker-compose.ruta-b.yml up -d --build` |

### B9. Regístrate y hazte administrador

1. Entra en `https://tupueblo.es` → **Regístrate** con tu email. No hay
   ninguna cuenta precreada: **la primera que registres será la
   administradora**.
2. En el servidor, dale el rol de administrador (cambia el email por el
   tuyo, el mismo con el que te acabas de registrar):

   ```bash
   docker exec -i supabase-db psql -U postgres -d postgres <<'SQL'
   INSERT INTO usuario_roles (usuario_id, rol_id)
   SELECT u.id, r.id FROM perfiles u CROSS JOIN roles r
   WHERE u.email = 'TU@EMAIL' AND r.nombre = 'admin'
   ON CONFLICT DO NOTHING;
   SQL
   ```

3. Recarga la web: ya aparecen **Usuarios**, **Espacios**, **Solicitudes**…

### B10. Los emails (Resend)

1. Crea la cuenta en [resend.com](https://resend.com) y verifica tu dominio
   (Domain → Add Domain): te da unos registros **TXT** que añades en el panel
   del dominio. Copia la API key (`re_…`).
2. Copia la función al stack de Supabase:

   ```bash
   cp -r /opt/espacios/supabase/functions/enviar-notificaciones /opt/supabase/docker/volumes/functions/
   docker restart supabase-edge-functions
   ```

3. Copia el fichero de secretos de este repositorio y actívalo:

   ```bash
   cp /opt/espacios/docker/docker-compose.secrets.yml /opt/supabase/docker/
   ```

   Añade al `/opt/supabase/docker/.env`:

   ```env
   COMPOSE_FILE=docker-compose.yml:docker-compose.secrets.yml
   RESEND_API_KEY=re_tu_clave
   AYUNTAMIENTO_EMAIL=ayuntamiento@tupueblo.es
   FROM_EMAIL=TuPueblo Espacios <noreply@tupueblo.es>
   ```

   ```bash
   cd /opt/supabase/docker && docker compose up -d functions
   ```

4. Dile a la base de datos la URL de la función:

   ```bash
   docker exec -i supabase-db psql -U postgres -d postgres <<'SQL'
   INSERT INTO configuracion (clave, valor)
   VALUES ('notif_function_url', 'https://tupueblo.es/functions/v1/enviar-notificaciones')
   ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor;
   SQL
   ```

Listo: cada solicitud de reserva avisa al ayuntamiento y cada aceptación o
rechazo avisa al vecino. Más detalle en [paso 6](#6-activar-los-emails-opcional).

### B11. Copias de seguridad y actualizaciones

**Copia de seguridad** (guárdala fuera del servidor; añádelo a `crontab -e`):

```bash
mkdir -p /respaldos
docker exec supabase-db pg_dump -U postgres -d postgres | gzip > /respaldos/espacios-$(date +%F).sql.gz
```

**Actualizar** (Supabase y la web):

```bash
cd /opt/supabase && git pull --ff-only
cd docker && docker compose pull && docker compose up -d --wait

cd /opt/espacios && git pull
docker compose -f docker-compose.ruta-b.yml up -d --build
```

**Si aparece una migración nueva** en `supabase/migrations/`, aplícala en la
base de datos existente:

```bash
docker exec -i supabase-db psql -U postgres -d postgres < /opt/espacios/supabase/migrations/0XX_nuevo_arreglo.sql
```

---

## 5. Poner el nombre y el código postal de tu pueblo

Todo está en **`src/config.ts`** y se lee de `.env`. **No hay que tocar ningún
componente.**

| Variable | Qué cambia | Ejemplo |
|---|---|---|
| `VITE_NOMBRE_PUEBLO` | Nombre en la barra, los textos, el título de la pestaña y el SEO | `Biel` |
| `VITE_CODIGO_POSTAL` | Filtro "vecinos del pueblo" en la pantalla de Usuarios + el ejemplo del campo del registro | `22486` |
| `VITE_EMAIL_AYUNTAMIENTO` | Email de contacto que se muestra en la app | `ayuntamiento@biel.es` |
| `VITE_SITE_URL` | Dominio público (SEO y redirecciones de login) | `https://biel.es` |

Se derivan automáticamente: la marca **`{pueblo} espacios`**, los textos
«Ayuntamiento de {pueblo}», el `<title>`, el `og:url`, el canonical y el
JSON-LD de `index.html`.

**Después de cambiar el `.env`:**

- Vercel (Ruta A): haz `git push` (vuelve a desplegar solo).
- Servidor (Ruta B): `docker compose -f docker-compose.ruta-b.yml up -d --build`.

---

## 6. Activar los emails (opcional)

Los correos salen de la base de datos (triggers) → una *edge function* →
Resend. Sin configurar, **la app funciona igual pero no envía nada**.

Qué se envía:

- **Al ayuntamiento** (`VITE_EMAIL_AYUNTAMIENTO`): cada nueva solicitud de reserva.
- **Al usuario**: cuando el ayuntamiento acepta o rechaza su solicitud.

**El dominio hay que verificarlo en Resend** (Domain → Add Domain + registros
TXT en tu gestor), o los correos no llegan.

### En la Ruta A (Supabase en la nube)

1. Copia la API key (`re_…`) de [resend.com](https://resend.com).
2. Despliega la función y sus secretos (desde la carpeta del proyecto, necesita
   Node instalado):

   ```bash
   npm install                  # solo la primera vez
   npx supabase functions deploy enviar-notificaciones --no-verify-jwt
   npx supabase secrets set RESEND_API_KEY=re_tu_clave \
     AYUNTAMIENTO_EMAIL=ayuntamiento@tupueblo.es \
     FROM_EMAIL="TuPueblo Espacios <noreply@tupueblo.es>"
   ```

   (También se pueden añadir desde el dashboard: **Project Settings → Edge
   Functions → Secrets**.)

   La bandera `--no-verify-jwt` es necesaria porque la función la llama la base
   de datos, no el navegador.

3. Indica a la base de datos la URL de la función. En el **SQL Editor** de
   Supabase, ejecuta (cambia `TU_PROJECT_REF` por el de tu proyecto, el que
   aparece en `https://TU_PROJECT_REF.supabase.co`):

   ```sql
   INSERT INTO configuracion (clave, valor)
   VALUES ('notif_function_url',
           'https://TU_PROJECT_REF.supabase.co/functions/v1/enviar-notificaciones')
   ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor;
   ```

### En la Ruta B (tu servidor)

Los mismos tres pasos, pero con comandos de servidor: ver
[paso B10](#b10-los-emails-resend) (copiar la función, activar
`docker/docker-compose.secrets.yml` y poner `notif_function_url` a
`https://tupueblo.es/functions/v1/enviar-notificaciones`).

---

## 7. Errores típicos y cómo resolverlos

### En las dos rutas

| Mensaje / síntoma | Causa | Solución |
|---|---|---|
| `permission denied to create extension` | Falta una extensión de Postgres | **Ruta A:** Supabase → **Database → Extensions** → busca `pg_net` y `uuid-ossp` → **Enable**. Vuelve a lanzar el SQL. **Ruta B:** esas extensiones ya vienen en la imagen oficial de Supabase; revisa que `INSTALACION_COMPLETA.sql` se lanzó en el paso B6. |
| `policy … already exists` o `cannot change return type of existing function` | Estás ejecutando el SQL en una base de datos que ya tiene cosas | **Ruta A:** crea un proyecto nuevo y ejecuta `INSTALACION_COMPLETA.sql` ahí. **Ruta B:** el archivo es re-ejecutable; si insiste, monta una base de datos nueva. |
| `null value in column "expires_at" … violates not-null constraint` | Instalación anterior a la migración `015` | Ejecuta `supabase/migrations/015_expira_null.sql` (Ruta A: en el SQL Editor; Ruta B: con `docker exec -i … psql … < …`). |
| `relation "public.reservas" does not exist` (u otra tabla que falta) | No se ejecutó el SQL de instalación | Ruta A: paso [A1](#a1-crea-la-base-de-datos-supabase-en-la-nube) · Ruta B: paso [B6](#b6-instala-la-base-de-datos-de-la-app). |
| Entré con mi cuenta pero **no veo el panel de administración** | Todavía no te has dado el rol (no hay cuenta precreada) | Ejecuta el SQL de [A5](#a5-ajustes-finales-en-supabase) o [B9](#b9-regístrate-y-hazte-administrador) con **tu email** y **recarga la página**. |
| Al registrarse: *"Error sending confirmation email"* | No hay servidor de correo configurado | **Ruta A:** Supabase → **Authentication → Sign In / Up → Email** → desactiva *Confirm email*. **Ruta B:** `ENABLE_EMAIL_AUTOCONFIRM=true` en `/opt/supabase/docker/.env` y `docker compose up -d auth`. |
| Entra pero no veo mis cambios / me sale el pueblo viejo | Variables incrustadas al compilar | Vercel: `git push`. Servidor: `docker compose -f docker-compose.ruta-b.yml up -d --build`. |
| No se suben las fotos | Falta el bucket | Ruta A: Supabase → **Storage → New bucket** → nombre `espacios` → **Public bucket**. Ruta B: lo crea el SQL del B6. |

### Ruta A

| Mensaje / síntoma | Causa | Solución |
|---|---|---|
| `docker: command not found` | Docker Desktop no está instalado | Solo lo necesitas para los tests: instala [Docker Desktop](https://www.docker.com/products/docker-desktop/). |
| La web no conecta / *"Failed to fetch"* | El `.env` no tiene las claves o no se recompiló | Comprueba `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` y vuelve a desplegar. |
| Los emails no llegan | Falta algún secreto o la URL de la función | Mira **Edge Functions → Logs** en Supabase; comprueba `RESEND_API_KEY` y la fila `notif_function_url` de la tabla `configuracion`. |

### Ruta B

| Mensaje / síntoma | Causa | Solución |
|---|---|---|
| `network supabase_default declared as external could not be found` | Supabase no está arrancado | `cd /opt/supabase/docker && docker compose up -d --wait`. |
| `502 Bad Gateway` en el navegador | La web o Supabase están paradas | `docker compose -f docker-compose.ruta-b.yml ps` y `cd /opt/supabase/docker && docker compose ps`; arranca lo que falte. |
| El navegador avisa de *"conexión no segura"* / no hay certificado | Puertos 80/443 cerrados o dominio mal apuntado | Abre 80 y 443 en el firewall del VPS y comprueba el registro **A** (paso B2). Caddy registra el intento en `docker compose -f docker-compose.ruta-b.yml logs caddy`. |
| `Cannot connect to the Docker daemon` | Docker no está instalado o la sesión no se reinició | Repite el paso [B3](#b3-instala-docker-en-el-servidor) y vuelve a entrar por SSH. |
| `out of memory` / contenedores que se reinician solos | El servidor no llega con 4 GB | Cierra servicios que no uses o sube a 8 GB. |
| Los emails no llegan | Falta Resend o la URL de la función | Paso [B10](#b10-los-emails-resend): comprueba `RESEND_API_KEY`, que el contenedor está recreado (`docker compose up -d functions`) y la fila `notif_function_url`. |
| `Bind for 0.0.0.0:8080 failed: port is already allocated` | Otro programa usa ese puerto (solo pasa en local) | Pon `PUERTO=8090` en `.env` y recrea. |

---

## 8. Referencia técnica

### Estructura del proyecto

```
├── index.html                # Marcadores %MARCA% y %SITE_URL% (los sustituye Vite)
├── vite.config.ts            # Plugin que inyecta la marca en el HTML
├── src/
│   ├── config.ts             # ★ Configuración del pueblo (nombre, CP, email, URL)
│   ├── app/App.tsx           # Raíz: routing y estado global
│   ├── pages/                # Pantallas de admin y de usuario
│   ├── components/           # ui/ (Btn, Card, Modal…), layout/, features/
│   ├── lib/supabase/         # Cliente, hooks (auth, reservas, espacios…) y storage
│   ├── constants/  types/  hooks/  styles/
├── supabase/
│   ├── INSTALACION_COMPLETA.sql  # ★ UN SOLO ARCHIVO para instalar desde cero
│   ├── migrations/               # Las 15 migraciones originales, en orden
│   └── functions/enviar-notificaciones/   # Emails vía Resend
├── docker/
│   ├── nginx.conf            # Fallback SPA del contenedor de la web
│   ├── Caddyfile             # ★ Ruta B: HTTPS + enrutado web/API
│   └── docker-compose.secrets.yml  # ★ Ruta B: secretos de los emails
├── Dockerfile                # Compila el front y lo sirve con nginx
├── docker-compose.yml        # Web suelta (demo local): docker compose up -d --build
├── docker-compose.ruta-b.yml # ★ Ruta B: web + Caddy en tu servidor
├── scripts/
│   ├── crear-instalacion-completa.mjs  # Regenera el archivo único
│   └── validacion/           # validar.ps1 (estructura) + e2e-ruta-b.mjs (navegador)
└── tests/                    # Unitarias (Vitest), integración, Playwright y el
                              # Supabase local del modo demo (tests/README.md)
```

### Variables de entorno

Copia `.env.example` a `.env`:

| Variable | Obligatoria | Para qué |
|---|---|---|
| `VITE_NOMBRE_PUEBLO` | No (por defecto `Ansó`) | Nombre del pueblo |
| `VITE_CODIGO_POSTAL` | No (por defecto `22728`) | Filtro de vecinos |
| `VITE_EMAIL_AYUNTAMIENTO` | No (por defecto `ayunta@anso.es`) | Contacto |
| `VITE_SUPABASE_URL` | **Sí** | Ruta A: `https://xxxx.supabase.co` · Ruta B: `https://tupueblo.es` |
| `VITE_SUPABASE_ANON_KEY` | **Sí** | Clave pública de Supabase (la da supabase.com o tu `ANON_KEY`) |
| `VITE_SITE_URL` | Recomendado | Dominio público (Ruta A: `https://TU-REPO.vercel.app` · Ruta B: `https://tupueblo.es`) |
| `DOMINIO` | Ruta B | Lo que escucha Caddy (producción `https://tupueblo.es`) |
| `PUERTO` | No (8080) | Puerto de la web en el modo demo local |
| `PUERTO_HTTP` / `PUERTO_HTTPS` | No (80 / 443) | Puertos de Caddy en la Ruta B |
| `RESEND_API_KEY` | Solo si envías emails | Secreto de la edge function |

### Base de datos: migraciones y archivo único

- **`supabase/migrations/`** contiene las migraciones **en orden numérico**
  (`001` → `015`). Cada una asume que la anterior ya está aplicada. Las usa la
  Ruta B (`INSTALACION_COMPLETA.sql` y las sueltas) y los entornos ya instalados.
- **`supabase/INSTALACION_COMPLETA.sql`** es **un único archivo** con todas
  ellas unidas, para quien no tiene experiencia y solo quiere ejecutar una vez
  (lo usan las dos rutas). Se genera, no se edita a mano:

  ```bash
  node scripts/crear-instalacion-completa.mjs
  ```

  El generador, además de unir en orden, añade los `DROP POLICY IF EXISTS` y
  `DROP FUNCTION IF EXISTS` que faltan para que el archivo **se pueda ejecutar
  dos veces** sin error (si no, Postgres revierte todo porque va en una sola
  transacción).

- **Validación** (requiere Docker con el stack de Supabase del proyecto):

  ```powershell
  .\scripts\validacion\validar.ps1
  ```

  Comprueba 6 cosas: genera el archivo, lo ejecuta en una base de datos
  **vacía** sin errores, lo ejecuta **otra vez** (idempotencia) y compara el
  resultado con la base de datos real: **155/155 objetos idénticos** (tablas,
  **columnas**, funciones, triggers y políticas RLS).

  > Esta validación ha detectado tres fallos reales y están corregidos en las
  > migraciones: dos en `002_triggers.sql` (un `ALTER TABLE` antes de crear la
  > tabla y un `RETURNING id INTO v_id;` borrado) y uno en `013` (**`expires_at`
  > seguía como `NOT NULL`**, con lo que crear una reserva fallaba siempre en
  > una instalación nueva → migración `015`). Ese último era el fallo conocido
  > **DB-01** de la suite de aceptación: ya está resuelto y la prueba es normal.

- **Enlaces de la documentación**: comprueba que todos los `#enlaces` del
  README apuntan a un encabezado real:

  ```bash
  node scripts/check-links.mjs README.md tests/README.md
  ```

- **Ruta B comprobada de punta a punta** (Supabase self-hosted + web + Caddy en
  el mismo dominio): `node scripts/validacion/e2e-ruta-b.mjs` abre la web en un
  navegador real, entra con un usuario y comprueba que el panel carga sin
  errores de JavaScript.

### Pruebas

```bash
npm run test:unit          # unitarias (Vitest)
npm run test:integration   # integración contra el Supabase local
npm run test:acceptance    # Playwright en navegador
npm run test:local         # prepara el Supabase local y ejecuta las tres capas
```

Detalles, y **cómo probar la app entera en tu PC** (modo demo), en
[`tests/README.md`](tests/README.md).

### Notificaciones por email

Los correos se envían desde la base de datos mediante triggers (`pg_net` →
edge function → Resend), de modo que llegan aunque el usuario cierre la
pestaña. Configuración en el [paso 6](#6-activar-los-emails-opcional).

### Tareas programadas (cron-job.org)

No hace falta ningún cron para la lógica de la app: `cron-job.org` solo se usa para mantener despierto un
proyecto Supabase gratuito en la Ruta A; en la Ruta B no hace falta porque la
base de datos está en tu servidor (allí lo único programable es la copia de
seguridad del paso B11).

### Pendientes

- `public/PRIVACIDAD.pdf` sigue hablando de Ansó: regenerarlo por pueblo.
