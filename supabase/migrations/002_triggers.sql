-- =============================================================
-- TRIGGERS, FUNCTIONS & STORAGE — Ejecutar después de 001_schema_initial.sql
-- Deja Supabase listo para trabajar. Idempotente: se puede
-- ejecutar tantas veces como se quiera sin romper nada.
-- =============================================================

-- =============================================================
-- 0. LIMPIAR triggers y funciones anteriores (residuo de migraciones previas)
-- =============================================================

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_role ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user_profile() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.assign_default_role() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user_signup() CASCADE;

-- =============================================================
-- 1. ROLES — Asegurar que existen 'usuario' y 'admin'
-- =============================================================

-- Normalizar cualquier variante heredada
UPDATE roles SET nombre = 'usuario' WHERE lower(nombre) IN ('usuario', 'usuario normal');
UPDATE roles SET nombre = 'admin' WHERE lower(nombre) IN ('admin', 'administrador');

INSERT INTO roles (nombre) VALUES ('usuario') ON CONFLICT (nombre) DO NOTHING;
INSERT INTO roles (nombre) VALUES ('admin') ON CONFLICT (nombre) DO NOTHING;

-- =============================================================
-- 2. FUNCIÓN es_admin — tolerante a nombres y email de fallback
-- =============================================================

CREATE OR REPLACE FUNCTION es_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM usuario_roles ur
    JOIN roles r ON r.id = ur.rol_id
    WHERE ur.usuario_id = uid
      AND lower(r.nombre) IN ('admin', 'administrador')
  );
$$;

-- =============================================================
-- 3. TRIGGER — Crear perfil + asignar rol por defecto al registrar
-- =============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  default_role_id uuid;
BEGIN
  -- Crear perfil
  INSERT INTO public.perfiles (id, nombre, email, telefono, codigo_postal, baneado)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'nombre', ''), split_part(COALESCE(NEW.email, ''), '@', 1)),
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'telefono', ''),
    COALESCE(NEW.raw_user_meta_data->>'codigo_postal', ''),
    false
  )
  ON CONFLICT (id) DO UPDATE
    SET nombre = EXCLUDED.nombre,
        email = EXCLUDED.email,
        telefono = EXCLUDED.telefono,
        codigo_postal = EXCLUDED.codigo_postal;

  -- Asignar rol 'usuario' por defecto
  SELECT id INTO default_role_id
  FROM public.roles
  WHERE lower(nombre) IN ('usuario', 'usuario normal')
  ORDER BY CASE WHEN lower(nombre) = 'usuario' THEN 0 ELSE 1 END
  LIMIT 1;

  IF default_role_id IS NOT NULL THEN
    INSERT INTO public.usuario_roles (usuario_id, rol_id)
    VALUES (NEW.id, default_role_id)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user_signup();

-- =============================================================
-- 4. RPC: reservar_espacio — coincida con lo que el front envía
-- =============================================================

DROP FUNCTION IF EXISTS reservar_espacio(p_espacio_id UUID, p_usuario_id UUID, p_fecha DATE, p_hora_inicio TIME, p_hora_fin TIME, p_es_gratuito BOOLEAN, p_titulo TEXT) CASCADE;

CREATE OR REPLACE FUNCTION reservar_espacio(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_fecha DATE,
  p_hora_inicio TIME,
  p_hora_fin TIME,
  p_es_gratuito BOOLEAN DEFAULT false,
  p_titulo TEXT DEFAULT '',
  p_estado TEXT DEFAULT NULL,
  p_estado_pago TEXT DEFAULT NULL
)
RETURNS TABLE(reserva_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_target_id UUID;
  v_espacio RECORD;
  v_count INT;
  v_id UUID;
  v_dias_antelacion INT;
  v_final_estado TEXT;
  v_final_estado_pago TEXT;
BEGIN
  IF es_admin(v_caller_id) THEN
    v_target_id := p_usuario_id;
  ELSE
    v_target_id := v_caller_id;
  END IF;

  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_caller_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM espacio_roles WHERE espacio_id = p_espacio_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM espacio_roles er
      JOIN usuario_roles ur ON ur.rol_id = er.rol_id
      WHERE er.espacio_id = p_espacio_id AND ur.usuario_id = v_target_id
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'El usuario no tiene el rol necesario para reservar este espacio'::TEXT;
      RETURN;
    END IF;
  END IF;

  UPDATE reservas
  SET estado = 'cancelada', estado_pago = 'expirada'
  WHERE estado = 'pendiente' AND expires_at IS NOT NULL AND expires_at < now();

  IF EXISTS (
    SELECT 1 FROM espacio_bloqueos
    WHERE espacio_id = p_espacio_id AND p_fecha BETWEEN fecha_inicio AND fecha_fin
  ) THEN
    RETURN QUERY SELECT NULL::UUID, 'Este espacio no está disponible en esta fecha'::TEXT;
    RETURN;
  END IF;

  SELECT COALESCE(NULLIF(valor, '')::INT, 0) INTO v_dias_antelacion
  FROM configuracion WHERE clave = 'dias_antelacion';
  IF v_dias_antelacion > 0 AND NOT es_admin(v_caller_id) AND p_fecha < CURRENT_DATE + v_dias_antelacion AND v_espacio.tipo <> 'fianza' THEN
    RETURN QUERY SELECT NULL::UUID,
      CASE WHEN v_dias_antelacion = 1 THEN 'Debes reservar con al menos 1 día de antelación'
      ELSE format('Debes reservar con al menos %s días de antelación', v_dias_antelacion) END::TEXT;
    RETURN;
  END IF;

  -- Verificar que el usuario no tenga ya una solicitud/reserva activa en esta franja
  IF EXISTS (
    SELECT 1 FROM reservas
    WHERE espacio_id = p_espacio_id
      AND usuario_id = v_target_id
      AND fecha = p_fecha
      AND hora_inicio = p_hora_inicio
      AND hora_fin = p_hora_fin
      AND (
        estado = 'confirmada'
        OR (estado = 'pendiente' AND (expires_at IS NULL OR expires_at > now()))
      )
  ) THEN
    RETURN QUERY SELECT NULL::UUID, 'Ya has enviado una solicitud para esta franja'::TEXT;
    RETURN;
  END IF;

  -- Fianza: acceso continuado — no se puede volver a solicitar si ya se tiene acceso
  -- confirmado. Si la solicitud previa sigue pendiente, se informa para que no se
  -- duplique, pero sin afirmar que ya tiene acceso.
  IF v_espacio.tipo = 'fianza' THEN
    IF EXISTS (
      SELECT 1 FROM reservas
      WHERE espacio_id = p_espacio_id
        AND usuario_id = v_target_id
        AND estado = 'confirmada'
    ) THEN
      RETURN QUERY SELECT NULL::UUID,
        'Ya tienes acceso a este espacio.'::TEXT;
      RETURN;
    END IF;
    IF EXISTS (
      SELECT 1 FROM reservas
      WHERE espacio_id = p_espacio_id
        AND usuario_id = v_target_id
        AND estado = 'pendiente'
    ) THEN
      RETURN QUERY SELECT NULL::UUID,
        'Ya tienes una solicitud pendiente para este espacio. Espera a que un administrador la acepte o la rechace.'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- El límite de reservas por franja no aplica a espacios de fianza: el acceso
  -- se gestiona manualmente por el administrador, no por franja horaria.
  IF v_espacio.tipo <> 'fianza' THEN
    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = p_espacio_id
      AND fecha = p_fecha
      AND hora_inicio = p_hora_inicio
      AND hora_fin = p_hora_fin
      AND (estado = 'confirmada' OR (estado = 'pendiente' AND expires_at > now()));

    IF v_count >= v_espacio.num_reservas_disponibles THEN
      RETURN QUERY SELECT NULL::UUID, 'No hay disponibilidad para esta franja'::TEXT;
      RETURN;
    END IF;
  END IF;

  IF es_admin(v_caller_id) AND p_estado IS NOT NULL THEN
    v_final_estado := p_estado;
  ELSE
    v_final_estado := 'pendiente';
  END IF;

  IF es_admin(v_caller_id) AND p_estado_pago IS NOT NULL THEN
    v_final_estado_pago := p_estado_pago;
  ELSE
    v_final_estado_pago := 'pendiente';
  END IF;

  INSERT INTO reservas (
      espacio_id, usuario_id, fecha, hora_inicio, hora_fin,
      estado_pago, estado, es_gratuito, expires_at, titulo
  )
  VALUES (
      p_espacio_id, v_target_id, p_fecha, p_hora_inicio, p_hora_fin,
      v_final_estado_pago, v_final_estado, p_es_gratuito,
      CASE
        WHEN p_es_gratuito THEN NULL
        WHEN v_espacio.tipo = 'fianza' THEN NULL
        WHEN es_admin(v_caller_id) AND p_estado_pago = 'pagado' THEN NULL
        ELSE now() + interval '10 minutes'
      END,
      COALESCE(p_titulo, '')
  )
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, NULL::TEXT;
END;
$$;

-- =============================================================
-- 5. RPC: cancelar_reserva (con control de límite mensual)
-- =============================================================

DROP FUNCTION IF EXISTS cancelar_reserva(UUID) CASCADE;

CREATE OR REPLACE FUNCTION cancelar_reserva(p_reserva_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_reserva RECORD;
  v_current_month TEXT;
  v_is_admin BOOLEAN;
BEGIN
  -- Obtener reserva
  SELECT * INTO v_reserva FROM reservas WHERE id = p_reserva_id;
  IF NOT FOUND THEN
    RETURN 'Reserva no encontrada';
  END IF;

  -- Verificar permisos
  IF v_reserva.usuario_id != v_user_id AND NOT es_admin(v_user_id) THEN
    RETURN 'No tienes permiso para cancelar esta reserva';
  END IF;

  v_is_admin := es_admin(v_user_id);

  -- Las reservas de espacios con fianza solo las puede cancelar/eliminar un admin
  IF NOT v_is_admin THEN
    IF EXISTS (SELECT 1 FROM espacios WHERE id = v_reserva.espacio_id AND tipo = 'fianza') THEN
      RETURN 'Las fianzas se gestionan en el Ayuntamiento. No puedes cancelar esta reserva por ti mismo; ponte en contacto con el administrador.';
    END IF;
  END IF;

  -- Si no es admin, verificar límite de cancelaciones
  IF NOT v_is_admin THEN
    v_current_month := to_char(now(), 'YYYY-MM');

    -- Resetear contador si cambió el mes
    UPDATE perfiles
    SET canc_usadas_mes = 0, canc_mes = v_current_month
    WHERE id = v_reserva.usuario_id AND canc_mes != v_current_month;

    -- Comprobar límite
    IF (SELECT canc_usadas_mes >= canc_max_por_mes FROM perfiles WHERE id = v_reserva.usuario_id) THEN
      RETURN 'Has alcanzado el límite de cancelaciones este mes. Espera al mes siguiente o contacta con el administrador.';
    END IF;
  END IF;

  -- Cancelar reserva
  UPDATE reservas SET estado = 'cancelada' WHERE id = p_reserva_id;

  -- Incrementar contador solo para no admins
  IF NOT v_is_admin THEN
    UPDATE perfiles
    SET canc_usadas_mes = canc_usadas_mes + 1
    WHERE id = v_reserva.usuario_id;
  END IF;

  RETURN NULL; -- éxito
END;
$$;

-- =============================================================
-- 6. RPC: banear_usuario / desbanear_usuario
-- =============================================================

CREATE OR REPLACE FUNCTION banear_usuario(p_usuario_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden banear usuarios';
  END IF;
  UPDATE perfiles SET baneado = true WHERE id = p_usuario_id;
END;
$$;

CREATE OR REPLACE FUNCTION desbanear_usuario(p_usuario_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden desbanear usuarios';
  END IF;
  UPDATE perfiles SET baneado = false WHERE id = p_usuario_id;
END;
$$;

-- =============================================================
-- 7. RPC: asignar_rol / quitar_rol
-- =============================================================

CREATE OR REPLACE FUNCTION asignar_rol(p_usuario_id UUID, p_rol_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden asignar roles';
  END IF;
  INSERT INTO usuario_roles (usuario_id, rol_id)
  VALUES (p_usuario_id, p_rol_id)
  ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION quitar_rol(p_usuario_id UUID, p_rol_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden quitar roles';
  END IF;
  DELETE FROM usuario_roles WHERE usuario_id = p_usuario_id AND rol_id = p_rol_id;
END;
$$;

-- =============================================================
-- 8. Añadir columnas que puedan faltar (idempotente)
-- =============================================================

ALTER TABLE espacios ADD COLUMN IF NOT EXISTS precio_hora NUMERIC(10,2) NOT NULL DEFAULT 0;

-- 8a. Columna tipo en espacios (normal | fianza) — idempotente
ALTER TABLE espacios ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'normal';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'espacios_tipo_check'
  ) THEN
    ALTER TABLE espacios ADD CONSTRAINT espacios_tipo_check
      CHECK (tipo IN ('normal', 'fianza'));
  END IF;
END $$;

-- =============================================================
-- 8b. Añadir columna titulo a reservas (opcional, para que el
--      usuario ponga un nombre descriptivo a su reserva)
-- =============================================================

ALTER TABLE reservas ADD COLUMN IF NOT EXISTS titulo TEXT DEFAULT '';

-- =============================================================
-- 9. ASIGNAR ADMIN — cómo hacerse administrador
-- =============================================================
-- Aquí NO se asigna nada: en una instalación nueva todavía no existe
-- ningún usuario, así que cualquier bloque con un email fijo sería
-- código muerto (por eso antes había un DO $$ que no hacía nada).
--
-- El que instala se registra en la web con SU email y se da el rol a
-- sí mismo con esto (cambia el email por el tuyo):
--
--   INSERT INTO usuario_roles (usuario_id, rol_id)
--   SELECT u.id, r.id FROM perfiles u CROSS JOIN roles r
--   WHERE u.email = 'tu@email.com' AND r.nombre = 'admin'
--   ON CONFLICT DO NOTHING;
--
-- Después recarga la página y ya entra al panel de administración.
-- Están los mismos pasos en el README (A5 en la Ruta A y B9 en la
-- Ruta B). El trigger de arriba (handle_new_user_signup) es el que
-- crea el perfil y el rol 'usuario' cuando te registras.

-- =============================================================
-- 10. VERIFICACIÓN — ejecuta estas queries para comprobar
-- =============================================================

-- Ver roles
-- SELECT * FROM roles;

-- Ver usuario_roles con nombres
-- SELECT p.nombre, p.email, r.nombre AS rol
-- FROM perfiles p
-- LEFT JOIN usuario_roles ur ON ur.usuario_id = p.id
-- LEFT JOIN roles r ON r.id = ur.rol_id;

-- Verificar que es_admin funciona para tu cuenta
-- SELECT es_admin(id) FROM perfiles WHERE email = 'tu@email.com';

-- =============================================================
-- 12. TRIGGER — Impedir cancelar una reserva que ya ha empezado
-- =============================================================

CREATE OR REPLACE FUNCTION prevent_cancel_active_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.estado = 'cancelada' AND OLD.estado = 'confirmada' THEN
    IF OLD.fecha < CURRENT_DATE
       OR (OLD.fecha = CURRENT_DATE AND OLD.hora_inicio <= CURRENT_TIME) THEN
      RAISE EXCEPTION 'No se puede cancelar una reserva que ya ha empezado';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_cancel_active ON reservas;
CREATE TRIGGER trg_prevent_cancel_active
  BEFORE UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION prevent_cancel_active_booking();

-- =============================================================
-- 13. BLOQUEO DE ESPACIOS — ocultar espacio entero o bloquear días
-- =============================================================

-- 13.1 Columna oculto en espacios (toggle visibilidad con ojo)
ALTER TABLE espacios ADD COLUMN IF NOT EXISTS oculto BOOLEAN NOT NULL DEFAULT false;

-- 13.2 Actualizar policy de espacios para que usuarios no vean ocultos
DROP POLICY IF EXISTS "espacios_select" ON espacios;
CREATE POLICY "espacios_select" ON espacios
  FOR SELECT TO authenticated
  USING (oculto = false OR es_admin(auth.uid()));

-- 13.3 Tabla auxiliar de bloqueos por fecha
CREATE TABLE IF NOT EXISTS espacio_bloqueos (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fechas CHECK (fecha_inicio <= fecha_fin)
);

CREATE INDEX IF NOT EXISTS idx_espacio_bloqueos_espacio ON espacio_bloqueos(espacio_id);
CREATE INDEX IF NOT EXISTS idx_espacio_bloqueos_fechas ON espacio_bloqueos(espacio_id, fecha_inicio, fecha_fin);

-- 13.4 RLS para espacio_bloqueos
ALTER TABLE espacio_bloqueos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "espacio_bloqueos_admin_all" ON espacio_bloqueos;
CREATE POLICY "espacio_bloqueos_admin_all" ON espacio_bloqueos
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

DROP POLICY IF EXISTS "espacio_bloqueos_select" ON espacio_bloqueos;
CREATE POLICY "espacio_bloqueos_select" ON espacio_bloqueos
  FOR SELECT TO authenticated USING (true);

-- =============================================================
-- 14. HACER aforo_por_reserva OPCIONAL
-- =============================================================

ALTER TABLE espacios ALTER COLUMN aforo_por_reserva DROP NOT NULL;
ALTER TABLE espacios ALTER COLUMN aforo_por_reserva SET DEFAULT NULL;

-- =============================================================
-- 15. LIMPIEZA STRIPE — eliminar columnas obsoletas
-- =============================================================

ALTER TABLE espacios DROP COLUMN IF EXISTS stripe_product_id;
ALTER TABLE espacios DROP COLUMN IF EXISTS stripe_price_id;
ALTER TABLE reservas DROP COLUMN IF EXISTS stripe_checkout_session_id;

DROP INDEX IF EXISTS idx_reservas_checkout_session;

-- =============================================================
-- 16. CONFIGURACIÓN GLOBAL — número Bizum, etc.
-- =============================================================

CREATE TABLE IF NOT EXISTS configuracion (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

INSERT INTO configuracion (clave, valor) VALUES ('numero_bizum', '')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO configuracion (clave, valor) VALUES ('dias_antelacion', '0')
ON CONFLICT (clave) DO NOTHING;

ALTER TABLE configuracion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "configuracion_select" ON configuracion;
CREATE POLICY "configuracion_select" ON configuracion
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "configuracion_admin_all" ON configuracion;
CREATE POLICY "configuracion_admin_all" ON configuracion
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- =============================================================
-- 17. CANCELACIONES POR MES — límite por rol y por usuario
-- =============================================================

-- 17.1 Columnas en perfiles para control de cancelaciones mensuales
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS canc_max_por_mes INT NOT NULL DEFAULT 3;
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS canc_usadas_mes INT NOT NULL DEFAULT 0;
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS canc_mes TEXT NOT NULL DEFAULT to_char(now(), 'YYYY-MM');

-- 17.2 Config de cancelaciones por rol (para defaults según rol)
CREATE TABLE IF NOT EXISTS cancelaciones_config (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  rol_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  max_por_mes INT NOT NULL DEFAULT 3,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(rol_id)
);

INSERT INTO cancelaciones_config (rol_id, max_por_mes)
SELECT id, 3 FROM roles WHERE lower(nombre) = 'usuario'
ON CONFLICT (rol_id) DO NOTHING;

INSERT INTO cancelaciones_config (rol_id, max_por_mes)
SELECT id, 10 FROM roles WHERE lower(nombre) = 'admin'
ON CONFLICT (rol_id) DO NOTHING;

ALTER TABLE cancelaciones_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cancelaciones_config_select" ON cancelaciones_config;
CREATE POLICY "cancelaciones_config_select" ON cancelaciones_config
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "cancelaciones_config_admin_all" ON cancelaciones_config;
CREATE POLICY "cancelaciones_config_admin_all" ON cancelaciones_config
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- 17.3 RPC para admin: fijar cancelaciones máximas por usuario
CREATE OR REPLACE FUNCTION set_cancelaciones_max(p_usuario_id UUID, p_max INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden modificar este valor';
  END IF;
  PERFORM FROM perfiles WHERE id = p_usuario_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado';
  END IF;
  UPDATE perfiles SET canc_max_por_mes = p_max WHERE id = p_usuario_id;
END;
$$;

-- =============================================================
-- 18. RESERVAS RECURRENTES — tabla + RPCs (idempotente)
-- =============================================================

CREATE TABLE IF NOT EXISTS reservas_recurrentes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
  dias_semana INT[] NOT NULL,
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmada', 'rechazada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_fechas_rec CHECK (fecha_inicio <= fecha_fin),
  CONSTRAINT chk_hora_rec CHECK (hora_inicio < hora_fin)
);

-- =============================================================
-- 18a. Añadir columna titulo a reservas_recurrentes (idempotente)
--      IMPORTANTE: esta columna se añade DESDE DE que existe la
--      tabla; poner el ALTER antes del CREATE rompía la instalación
--      en una base de datos nueva.
-- =============================================================

ALTER TABLE reservas_recurrentes ADD COLUMN IF NOT EXISTS titulo TEXT DEFAULT '';

-- Migrar columna dia_semana si existe como INT (versión anterior)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'reservas_recurrentes' AND column_name = 'dia_semana'
      AND data_type = 'integer'
  ) THEN
    ALTER TABLE reservas_recurrentes DROP CONSTRAINT IF EXISTS reservas_recurrentes_dia_semana_check;
    ALTER TABLE reservas_recurrentes RENAME COLUMN dia_semana TO dias_semana;
    ALTER TABLE reservas_recurrentes ALTER COLUMN dias_semana TYPE INT[] USING ARRAY[dias_semana];
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_reservas_recurrentes_usuario ON reservas_recurrentes(usuario_id);
CREATE INDEX IF NOT EXISTS idx_reservas_recurrentes_espacio ON reservas_recurrentes(espacio_id);
CREATE INDEX IF NOT EXISTS idx_reservas_recurrentes_estado ON reservas_recurrentes(estado);

ALTER TABLE reservas_recurrentes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reservas_recurrentes_select" ON reservas_recurrentes;
CREATE POLICY "reservas_recurrentes_select" ON reservas_recurrentes
  FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() OR es_admin(auth.uid()));

DROP POLICY IF EXISTS "reservas_recurrentes_insert" ON reservas_recurrentes;
CREATE POLICY "reservas_recurrentes_insert" ON reservas_recurrentes
  FOR INSERT TO authenticated
  WITH CHECK (usuario_id = auth.uid());

DROP POLICY IF EXISTS "reservas_recurrentes_admin_all" ON reservas_recurrentes;
CREATE POLICY "reservas_recurrentes_admin_all" ON reservas_recurrentes
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

CREATE OR REPLACE FUNCTION crear_reserva_recurrente(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_dias_semana INT[],
  p_hora_inicio TIME,
  p_hora_fin TIME,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_titulo TEXT DEFAULT ''
)
RETURNS TABLE(recurrente_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_id UUID;
  v_own_id UUID := auth.uid();
  v_user_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_own_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM espacios WHERE id = p_espacio_id AND activo = true) THEN
    RETURN QUERY SELECT NULL::UUID, 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  -- El admin puede crear la reserva recurrente a nombre de otro usuario;
  -- si no es admin, se crea siempre a su propio nombre.
  IF es_admin(v_own_id) THEN
    v_user_id := p_usuario_id;
  ELSE
    v_user_id := v_own_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = v_user_id) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario no encontrado'::TEXT;
    RETURN;
  END IF;

  INSERT INTO reservas_recurrentes (espacio_id, usuario_id, dias_semana, hora_inicio, hora_fin, fecha_inicio, fecha_fin, titulo)
  VALUES (p_espacio_id, v_user_id, p_dias_semana, p_hora_inicio, p_hora_fin, p_fecha_inicio, p_fecha_fin, COALESCE(p_titulo, ''))
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, NULL::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION confirmar_recurrente(p_recurrente_id UUID)
RETURNS TABLE(reserva_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_rec RECORD;
  v_fecha DATE;
  v_count INT;
  v_capacity INT;
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Permiso denegado: solo administradores';
  END IF;

  SELECT * INTO v_rec FROM reservas_recurrentes WHERE id = p_recurrente_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, 'Solicitud recurrente no encontrada'::TEXT;
    RETURN;
  END IF;

  SELECT num_reservas_disponibles INTO v_capacity FROM espacios WHERE id = v_rec.espacio_id;

  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      SELECT COUNT(*) INTO v_count
      FROM reservas
      WHERE espacio_id = v_rec.espacio_id
        AND fecha = v_fecha
        AND hora_inicio = v_rec.hora_inicio
        AND hora_fin = v_rec.hora_fin
    AND estado = 'confirmada';

      IF v_count >= v_capacity THEN
        RETURN QUERY SELECT NULL::UUID, format('Sin disponibilidad para %s', v_fecha::TEXT);
        RETURN;
      END IF;
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      INSERT INTO reservas (espacio_id, usuario_id, fecha, hora_inicio, hora_fin, estado, estado_pago, es_gratuito, expires_at, titulo)
      VALUES (v_rec.espacio_id, v_rec.usuario_id, v_fecha, v_rec.hora_inicio, v_rec.hora_fin, 'confirmada', 'pagado', true, NULL, COALESCE(v_rec.titulo, ''));
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = p_recurrente_id;

  RETURN QUERY SELECT p_recurrente_id, NULL::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION rechazar_recurrente(p_recurrente_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Permiso denegado: solo administradores';
  END IF;

  UPDATE reservas_recurrentes SET estado = 'rechazada' WHERE id = p_recurrente_id;
END;
$$;

-- =============================================================
-- 19. CORRECCIÓN #15 — Restringir perfiles_select_auth
-- Solo el propio usuario o admin pueden leer perfiles
-- =============================================================

DROP POLICY IF EXISTS "perfiles_select_auth" ON perfiles;
CREATE POLICY "perfiles_select_auth" ON perfiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR es_admin(auth.uid()));

-- =============================================================
-- 20. CORRECCIÓN #16 — Trigger: evitar que usuario se auto-cambie
--     estado_pago o es_gratuito en sus reservas
-- =============================================================

CREATE OR REPLACE FUNCTION prevent_self_payment_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.estado_pago IS DISTINCT FROM OLD.estado_pago AND NOT es_admin(auth.uid()) AND (OLD.expires_at IS NULL OR OLD.expires_at >= now()) THEN
    RAISE EXCEPTION 'No puedes modificar el estado de pago';
  END IF;
  IF NEW.es_gratuito IS DISTINCT FROM OLD.es_gratuito AND NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'No puedes modificar el tipo de reserva';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_self_payment_update ON reservas;
CREATE TRIGGER trg_prevent_self_payment_update
  BEFORE UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION prevent_self_payment_update();

-- =============================================================
-- 21. CORRECCIÓN #19 — Restringir usuario_roles_select
--     Solo el propio usuario o admin pueden ver roles asignados
-- =============================================================

DROP POLICY IF EXISTS "usuario_roles_select" ON usuario_roles;
CREATE POLICY "usuario_roles_select" ON usuario_roles
  FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() OR es_admin(auth.uid()));

-- =============================================================
-- 22. CORRECCIÓN #22 — Baneados no pueden leer ni modificar reservas
-- =============================================================

DROP POLICY IF EXISTS "reservas_select" ON reservas;
CREATE POLICY "reservas_select" ON reservas
  FOR SELECT TO authenticated
  USING (
    (usuario_id = auth.uid() AND NOT EXISTS (SELECT 1 FROM perfiles WHERE id = auth.uid() AND baneado))
    OR es_admin(auth.uid())
    OR estado IN ('confirmada', 'pendiente')
  );

DROP POLICY IF EXISTS "reservas_cancel" ON reservas;
CREATE POLICY "reservas_cancel" ON reservas
  FOR UPDATE TO authenticated
  USING (
    (usuario_id = auth.uid() AND NOT EXISTS (SELECT 1 FROM perfiles WHERE id = auth.uid() AND baneado))
    OR es_admin(auth.uid())
  )
  WITH CHECK (
    (usuario_id = auth.uid() AND NOT EXISTS (SELECT 1 FROM perfiles WHERE id = auth.uid() AND baneado))
    OR es_admin(auth.uid())
  );

-- =============================================================
-- 23. STORAGE — Bucket público para imágenes de espacios
-- =============================================================
-- Si falla porque la extensión storage no está disponible,
-- créalo manualmente desde el dashboard:
--   Storage → New bucket → Name: "espacios" → Public bucket ✅
-- =============================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'espacios',
  'espacios',
  true,
  5242880, -- 5 MB
  ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp']::text[]
)
ON CONFLICT (id) DO NOTHING;

-- No se crea política SELECT. El bucket es público, las imágenes
-- se sirven directamente por su URL pública. Una SELECT policy
-- permitiría listar todos los objetos del bucket innecesariamente.

DROP POLICY IF EXISTS "espacios_insert_auth" ON storage.objects;
CREATE POLICY "espacios_insert_auth" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'espacios');

DROP POLICY IF EXISTS "espacios_delete_admin" ON storage.objects;
CREATE POLICY "espacios_delete_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'espacios' AND es_admin(auth.uid()));

DROP POLICY IF EXISTS "espacios_update_auth" ON storage.objects;
CREATE POLICY "espacios_update_auth" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'espacios')
  WITH CHECK (bucket_id = 'espacios');

-- =============================================================
-- 24. PROTEGER ROLES DEL SISTEMA — no se pueden eliminar ni renombrar
--     'admin'/'administrador' ni 'usuario'/'usuario normal'
--     Evita que un admin borre el rol admin (es_admin depende de él)
--     o el rol por defecto de registro (handle_new_user_signup)
-- =============================================================

CREATE OR REPLACE FUNCTION protect_system_roles()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF lower(OLD.nombre) IN ('admin', 'administrador', 'usuario', 'usuario normal') THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'No se puede eliminar el rol "%" porque es un rol del sistema', OLD.nombre;
    END IF;
    -- UPDATE: bloquear que se renombre fuera de los nombres de sistema
    IF lower(NEW.nombre) NOT IN ('admin', 'administrador', 'usuario', 'usuario normal') THEN
      RAISE EXCEPTION 'No se puede renombrar el rol del sistema "%"', OLD.nombre;
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_system_roles ON roles;
CREATE TRIGGER trg_protect_system_roles
  BEFORE DELETE OR UPDATE ON roles
  FOR EACH ROW
  EXECUTE FUNCTION protect_system_roles();
