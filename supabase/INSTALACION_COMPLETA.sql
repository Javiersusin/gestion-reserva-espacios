-- ============================================================================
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
-- Contiene 17 migraciones aplicadas en orden. Las migraciones
-- posteriores sobreescriben (CREATE OR REPLACE / DROP IF EXISTS) lo que crearon
-- las anteriores: ese es el estado final correcto.
-- ============================================================================


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 001_schema_initial.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 


-- 0. Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- =============================================================
-- 1. TABLAS
-- =============================================================

-- 1.1 roles
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.2 perfiles (extiende auth.users)
CREATE TABLE IF NOT EXISTS perfiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL,
  telefono TEXT DEFAULT '',
  codigo_postal TEXT DEFAULT '',
  baneado BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.3 usuario_roles (N:M)
CREATE TABLE IF NOT EXISTS usuario_roles (
  usuario_id UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
  rol_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (usuario_id, rol_id)
);

-- 1.4 espacios
CREATE TABLE IF NOT EXISTS espacios (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre TEXT NOT NULL,
  descripcion TEXT DEFAULT '',
  aforo_por_reserva INT NOT NULL DEFAULT 1,
  num_reservas_disponibles INT NOT NULL DEFAULT 1,
  es_gratuito BOOLEAN NOT NULL DEFAULT false,
  imagen_url TEXT DEFAULT '',
  activo BOOLEAN NOT NULL DEFAULT true,
  tipo TEXT NOT NULL DEFAULT 'normal' CHECK (tipo IN ('normal','fianza')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.5 espacio_horario (franjas irregulares por espacio y día)
CREATE TABLE IF NOT EXISTS espacio_horario (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  dia_semana INT NOT NULL CHECK (dia_semana BETWEEN 0 AND 6), -- 0=domingo, 6=sábado
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  CONSTRAINT chk_hora CHECK (hora_inicio < hora_fin)
);

-- 1.6 espacio_roles (N:M para restricción "abierto para")
-- Sin filas = abierto a cualquiera
CREATE TABLE IF NOT EXISTS espacio_roles (
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  rol_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (espacio_id, rol_id)
);

-- 1.7 reservas
CREATE TABLE IF NOT EXISTS reservas (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  estado_pago TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado_pago IN ('pendiente','pagado','expirada')),
  estado TEXT NOT NULL DEFAULT 'confirmada' CHECK (estado IN ('confirmada','cancelada','caducada','pendiente')),
  es_gratuito BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '10 minutes'),
  CONSTRAINT chk_reserva_hora CHECK (hora_inicio < hora_fin)
);

-- =============================================================
-- 2. ÍNDICES
-- =============================================================

CREATE INDEX IF NOT EXISTS idx_espacio_horario_espacio ON espacio_horario(espacio_id);
CREATE INDEX IF NOT EXISTS idx_reservas_espacio_fecha ON reservas(espacio_id, fecha);
CREATE INDEX IF NOT EXISTS idx_reservas_usuario ON reservas(usuario_id);
-- =============================================================
-- 3. CONSTRAINT EXCLUDE — Reservas atómicas sin solapes
-- =============================================================

-- Crea una vista con tstzrange para usar EXCLUDE
-- Nota: Para rangos de fecha+hora, usamos la combinación fecha + hora como tstzrange
-- mediante una función auxiliar o directamente con EXCLUDE sobre el rango combinado.

-- Solución simplificada: creamos una columna generada tsrange y excluimos solapes
-- por espacio + rango de tiempo.

ALTER TABLE reservas ADD COLUMN IF NOT EXISTS rango_ts tsrange
  GENERATED ALWAYS AS (
    tsrange(
      make_timestamp(
        EXTRACT(YEAR FROM fecha)::int,
        EXTRACT(MONTH FROM fecha)::int,
        EXTRACT(DAY FROM fecha)::int,
        EXTRACT(HOUR FROM hora_inicio)::int,
        EXTRACT(MINUTE FROM hora_inicio)::int,
        COALESCE(EXTRACT(SECOND FROM hora_inicio), 0)
      ),
      make_timestamp(
        EXTRACT(YEAR FROM fecha)::int,
        EXTRACT(MONTH FROM fecha)::int,
        EXTRACT(DAY FROM fecha)::int,
        EXTRACT(HOUR FROM hora_fin)::int,
        EXTRACT(MINUTE FROM hora_fin)::int,
        COALESCE(EXTRACT(SECOND FROM hora_fin), 0)
      ),
      '[)'
    )
  ) STORED;


-- =============================================================
-- 4. HELPER: es_admin(uid)
-- =============================================================

CREATE OR REPLACE FUNCTION es_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM usuario_roles ur
    JOIN roles r ON r.id = ur.rol_id
    WHERE ur.usuario_id = uid AND r.nombre = 'admin'
  );
$$;

-- =============================================================
-- 5. RLS — Políticas de mínimo privilegio
-- =============================================================

ALTER TABLE perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE espacios ENABLE ROW LEVEL SECURITY;
ALTER TABLE espacio_horario ENABLE ROW LEVEL SECURITY;
ALTER TABLE espacio_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservas ENABLE ROW LEVEL SECURITY;

-- --- perfiles ---
-- Lectura: cualquiera autenticado (para mostrar nombres en reservas)
DROP POLICY IF EXISTS "perfiles_select_auth" ON perfiles;
CREATE POLICY "perfiles_select_auth" ON perfiles
  FOR SELECT TO authenticated USING (true);

-- Escritura: solo el propio usuario (actualizar nombre, teléfono, etc.)
DROP POLICY IF EXISTS "perfiles_update_own" ON perfiles;
CREATE POLICY "perfiles_update_own" ON perfiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Insert: el propio usuario al registrarse
DROP POLICY IF EXISTS "perfiles_insert_own" ON perfiles;
CREATE POLICY "perfiles_insert_own" ON perfiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

-- Admin puede actualizar baneado
DROP POLICY IF EXISTS "perfiles_admin_ban" ON perfiles;
CREATE POLICY "perfiles_admin_ban" ON perfiles
  FOR UPDATE TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- roles ---
-- Lectura: autenticados
DROP POLICY IF EXISTS "roles_select" ON roles;
CREATE POLICY "roles_select" ON roles
  FOR SELECT TO authenticated USING (true);

-- Escritura: solo admin
DROP POLICY IF EXISTS "roles_insert_admin" ON roles;
CREATE POLICY "roles_insert_admin" ON roles
  FOR INSERT TO authenticated WITH CHECK (es_admin(auth.uid()));

DROP POLICY IF EXISTS "roles_delete_admin" ON roles;
CREATE POLICY "roles_delete_admin" ON roles
  FOR DELETE TO authenticated USING (es_admin(auth.uid()));

-- --- usuario_roles ---
-- Lectura: autenticados
DROP POLICY IF EXISTS "usuario_roles_select" ON usuario_roles;
CREATE POLICY "usuario_roles_select" ON usuario_roles
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
DROP POLICY IF EXISTS "usuario_roles_admin_all" ON usuario_roles;
CREATE POLICY "usuario_roles_admin_all" ON usuario_roles
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- espacios ---
-- Lectura: autenticados
DROP POLICY IF EXISTS "espacios_select" ON espacios;
CREATE POLICY "espacios_select" ON espacios
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
DROP POLICY IF EXISTS "espacios_admin_all" ON espacios;
CREATE POLICY "espacios_admin_all" ON espacios
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- espacio_horario ---
-- Lectura: autenticados
DROP POLICY IF EXISTS "espacio_horario_select" ON espacio_horario;
CREATE POLICY "espacio_horario_select" ON espacio_horario
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
DROP POLICY IF EXISTS "espacio_horario_admin_all" ON espacio_horario;
CREATE POLICY "espacio_horario_admin_all" ON espacio_horario
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- espacio_roles ---
-- Lectura: autenticados
DROP POLICY IF EXISTS "espacio_roles_select" ON espacio_roles;
CREATE POLICY "espacio_roles_select" ON espacio_roles
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
DROP POLICY IF EXISTS "espacio_roles_admin_all" ON espacio_roles;
CREATE POLICY "espacio_roles_admin_all" ON espacio_roles
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- reservas ---
-- Lectura: el propio usuario ve sus reservas; admin ve todas
DROP POLICY IF EXISTS "reservas_select" ON reservas;
CREATE POLICY "reservas_select" ON reservas
  FOR SELECT TO authenticated
  USING (
    usuario_id = auth.uid()
    OR es_admin(auth.uid())
  );

-- Insert: solo el propio usuario (y no baneado)
DROP POLICY IF EXISTS "reservas_insert_own" ON reservas;
CREATE POLICY "reservas_insert_own" ON reservas
  FOR INSERT TO authenticated
  WITH CHECK (
    usuario_id = auth.uid()
    AND NOT EXISTS (SELECT 1 FROM perfiles p WHERE p.id = auth.uid() AND p.baneado)
  );

-- Cancelar: solo el propio usuario o admin
DROP POLICY IF EXISTS "reservas_cancel" ON reservas;
CREATE POLICY "reservas_cancel" ON reservas
  FOR UPDATE TO authenticated
  USING (
    usuario_id = auth.uid()
    OR es_admin(auth.uid())
  )
  WITH CHECK (
    usuario_id = auth.uid()
    OR es_admin(auth.uid())
  );

-- Admin puede borrar
DROP POLICY IF EXISTS "reservas_delete_admin" ON reservas;
CREATE POLICY "reservas_delete_admin" ON reservas
  FOR DELETE TO authenticated
  USING (es_admin(auth.uid()));


-- =============================================================
-- 7. RPC: cancelar_reserva
-- =============================================================

DROP FUNCTION IF EXISTS cancelar_reserva(UUID) CASCADE;

CREATE OR REPLACE FUNCTION cancelar_reserva(p_reserva_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  UPDATE reservas
  SET estado = 'cancelada'
  WHERE id = p_reserva_id
    AND (usuario_id = v_user_id OR es_admin(v_user_id));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reserva no encontrada o sin permisos';
  END IF;
END;
$$;

-- =============================================================
-- 8. RPC: banear_usuario / desbanear_usuario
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
-- 9. RPC: asignar_rol / quitar_rol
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
-- 10. Datos iniciales (roles por defecto)
-- =============================================================

INSERT INTO roles (id, nombre) VALUES
  ('00000000-0000-0000-0000-000000000001', 'usuario'),
  ('00000000-0000-0000-0000-000000000004', 'admin')
ON CONFLICT (nombre) DO NOTHING;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 002_triggers.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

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

DROP FUNCTION IF EXISTS public.handle_new_user_signup() CASCADE;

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


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 003_notificaciones_email.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- NOTIFICACIONES POR EMAIL (Resend) — Triggers de base de datos
-- Ejecutar después de 002_triggers.sql
--
-- Los correos se envían desde la base de datos vía pg_net, de modo
-- que llegan SIEMPRE, aunque el usuario cierre la pestaña.
--
-- ANTES DE NADA:
--   1) Habilita la extensión pg_net desde el dashboard de Supabase
--      (Database → Extensions → pg_net → Enable). Si esto se ejecuta
--      por CLI o el SQL editor la crea automáticamente, no hace falta.
--   2) Despliega la edge function (sin verificación JWT, porque la llama
--      la base de datos y no lleva cabecera Authorization):
--        supabase functions deploy enviar-notificaciones --no-verify-jwt
--        supabase secrets set RESEND_API_KEY=re_tu_clave
--   3) Configura la URL de la función (cambia <PROJECT_REF> por tu ref):
--        INSERT INTO configuracion (clave, valor)
--        VALUES ('notif_function_url',
--                'https://<PROJECT_REF>.supabase.co/functions/v1/enviar-notificaciones')
--        ON CONFLICT (clave) DO NOTHING;
-- =============================================================

CREATE EXTENSION IF NOT EXISTS pg_net;

-- Clave de configuración con la URL de la edge function
INSERT INTO configuracion (clave, valor) VALUES ('notif_function_url', '')
ON CONFLICT (clave) DO NOTHING;

-- =============================================================
-- RESERVAS — Solicitud nueva (INSERT estado = 'pendiente')
-- Envía correo al Ayuntamiento.
-- =============================================================

CREATE OR REPLACE FUNCTION public.notify_reserva_solicitud()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF NEW.estado <> 'pendiente' THEN
    RETURN NEW;
  END IF;

  -- Solo interesan solicitudes enviadas por usuarios, no las que crea el
  -- propio Ayuntamiento desde su panel.
  IF auth.uid() IS NOT NULL AND public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', 'solicitud',
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'user_phone', (SELECT telefono FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'fecha', NEW.fecha::text,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'tipo_solicitud',
      CASE
        WHEN (SELECT tipo FROM espacios WHERE id = NEW.espacio_id) = 'fianza' THEN 'fianza'
        WHEN NEW.es_gratuito THEN 'gratis'
        ELSE 'pago'
      END,
    'titulo', NULLIF(NEW.titulo, '')
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_reserva_solicitud ON reservas;
CREATE TRIGGER trg_notify_reserva_solicitud
  AFTER INSERT ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_reserva_solicitud();

-- =============================================================
-- RESERVAS — Aceptada / Rechazada (UPDATE de estado)
-- Envía correo al usuario. Solo cuando el cambio lo hace un admin.
-- =============================================================

CREATE OR REPLACE FUNCTION public.notify_reserva_estado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF NEW.estado NOT IN ('confirmada', 'cancelada') THEN
    RETURN NEW;
  END IF;

  -- Solo avisamos cuando es el Ayuntamiento quien acepta/rechaza.
  -- Así no se avisa si el propio usuario cancela su reserva.
  IF auth.uid() IS NULL OR NOT public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', CASE WHEN NEW.estado = 'confirmada' THEN 'confirmada' ELSE 'rechazada' END,
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'fecha', NEW.fecha::text,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'tipo_solicitud',
      CASE
        WHEN (SELECT tipo FROM espacios WHERE id = NEW.espacio_id) = 'fianza' THEN 'fianza'
        WHEN NEW.es_gratuito THEN 'gratis'
        ELSE 'pago'
      END,
    'titulo', NULLIF(NEW.titulo, '')
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_reserva_estado ON reservas;
CREATE TRIGGER trg_notify_reserva_estado
  AFTER UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_reserva_estado();

-- =============================================================
-- RESERVAS RECURRENTES — Solicitud nueva (INSERT)
-- Envía correo al Ayuntamiento.
-- =============================================================

CREATE OR REPLACE FUNCTION public.notify_recurrente_solicitud()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF NEW.estado <> 'pendiente' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', 'solicitud',
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'tipo_solicitud', 'recurrente',
    'titulo', NULLIF(NEW.titulo, ''),
    'dias_semana', NEW.dias_semana,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'fecha_inicio', NEW.fecha_inicio::text,
    'fecha_fin', NEW.fecha_fin::text,
    'semana_altas', NEW.semana_altas
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_recurrente_solicitud ON reservas_recurrentes;
CREATE TRIGGER trg_notify_recurrente_solicitud
  AFTER INSERT ON reservas_recurrentes
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_recurrente_solicitud();

-- =============================================================
-- RESERVAS RECURRENTES — Aceptada / Rechazada (UPDATE de estado)
-- Envía correo al usuario. Solo cuando el cambio lo hace un admin.
-- =============================================================

CREATE OR REPLACE FUNCTION public.notify_recurrente_estado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF NEW.estado NOT IN ('confirmada', 'rechazada') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NOT public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', CASE WHEN NEW.estado = 'confirmada' THEN 'confirmada' ELSE 'rechazada' END,
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'tipo_solicitud', 'recurrente',
    'titulo', NULLIF(NEW.titulo, ''),
    'dias_semana', NEW.dias_semana,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'fecha_inicio', NEW.fecha_inicio::text,
    'fecha_fin', NEW.fecha_fin::text,
    'semana_altas', NEW.semana_altas
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_recurrente_estado ON reservas_recurrentes;
CREATE TRIGGER trg_notify_recurrente_estado
  AFTER UPDATE ON reservas_recurrentes
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_recurrente_estado();

-- =============================================================
-- VERIFICACIÓN
-- SELECT * FROM pg_trigger WHERE tgname LIKE 'trg_notify%';
-- SELECT * FROM configuracion WHERE clave = 'notif_function_url';
-- =============================================================


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 004_notif_admin_confirmada.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- NOTIFICACIÓN — Admin crea una reserva ya confirmada
-- =============================================================
-- Hoy, cuando el Ayuntamiento crea desde su panel una reserva para
-- un usuario directamente como "confirmada" (espacio gratis, de pago
-- marcado como pagado, o fianza marcada como pagada), el INSERT entra
-- con estado='confirmada'.
--
-- El trigger existente notify_reserva_solicitud (AFTER INSERT) sale
-- temprano porque el autor es admin, y notify_reserva_estado (AFTER
-- UPDATE) nunca se dispara porque no hay un UPDATE posterior. Por
-- eso el usuario NO recibe el correo de confirmación en ese caso.
--
-- Este trigger cubre ese hueco: si un admin inserta una reserva ya
-- "confirmada", se envía al usuario el mismo correo de confirmación.
--
-- Se excluye la confirmación de bloques recurrentes: esa operación
-- inserta una fila por fecha, y el usuario ya recibe el correo único
-- de "bloque recurrente confirmado" vía notify_recurrente_estado.
-- Para distinguirlo, confirmar_recurrente marca un GUC de sesión
-- (app.recurring_confirm) que este trigger comprueba.
-- =============================================================

-- 1) Marcar la sesión cuando confirmar_recurrente inserta reservas,
--    para que el trigger de confirmación individual no se dispare.
CREATE OR REPLACE FUNCTION public.confirmar_recurrente(p_recurrente_id UUID)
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

  PERFORM set_config('app.recurring_confirm', '1', true);

  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      INSERT INTO reservas (espacio_id, usuario_id, fecha, hora_inicio, hora_fin, estado, estado_pago, es_gratuito, expires_at, titulo)
      VALUES (v_rec.espacio_id, v_rec.usuario_id, v_fecha, v_rec.hora_inicio, v_rec.hora_fin, 'confirmada', 'pagado', true, NULL, COALESCE(v_rec.titulo, ''));
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = p_recurrente_id;

  PERFORM set_config('app.recurring_confirm', '0', true);

  RETURN QUERY SELECT p_recurrente_id, NULL::TEXT;
END;
$$;

-- 2) Trigger: reserva insertada como confirmada por un admin
CREATE OR REPLACE FUNCTION public.notify_reserva_admin_confirmada()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  -- Solo interesan las reservas creadas directamente como confirmadas.
  IF NEW.estado <> 'confirmada' THEN
    RETURN NEW;
  END IF;

  -- Solo cuando el autor de la inserción es el Ayuntamiento.
  IF auth.uid() IS NULL OR NOT public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- No avisar individualmente cuando viene de confirmar un bloque recurrente.
  IF current_setting('app.recurring_confirm', true) = '1' THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', 'confirmada',
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'fecha', NEW.fecha::text,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'tipo_solicitud',
      CASE
        WHEN (SELECT tipo FROM espacios WHERE id = NEW.espacio_id) = 'fianza' THEN 'fianza'
        WHEN NEW.es_gratuito THEN 'gratis'
        ELSE 'pago'
      END,
    'titulo', NULLIF(NEW.titulo, '')
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_reserva_admin_confirmada ON reservas;
CREATE TRIGGER trg_notify_reserva_admin_confirmada
  AFTER INSERT ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_reserva_admin_confirmada();

-- =============================================================
-- VERIFICACIÓN
-- SELECT * FROM pg_trigger WHERE tgname = 'trg_notify_reserva_admin_confirmada';
-- =============================================================


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 005_recurrente_confirmacion_admin.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 005 — RECURRENTES: confirmación inmediata cuando las crea el admin
-- =============================================================
-- Objetivos:
--   1) Reservas creadas por el Ayuntamiento quedan marcadas con
--      creada_por_admin, tanto unidades (reservas) como bloques
--      (reservas_recurrentes). En pantalla se muestra siempre el
--      USUARIO que ocupa el espacio (usuario_id), con una etiqueta
--      opcional de "asignada por el Ayuntamiento".
--   2) crear_reserva_recurrente confirmada AL MOMENTO cuando el
--      administrador la crea para un espacio GRATUITO (o con fianza),
--      o en un espacio de pago si la marca como "pagado".
--      En el resto de casos queda como solicitud pendiente.
--   3) Se extrae la lógica de materialización a materializar_recurrente
--      para que la usen tanto el alta directa del admin como la
--      aceptación posterior de una solicitud.
-- =============================================================

ALTER TABLE reservas
  ADD COLUMN IF NOT EXISTS creada_por_admin BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE reservas_recurrentes
  ADD COLUMN IF NOT EXISTS creada_por_admin BOOLEAN NOT NULL DEFAULT false;

-- =============================================================
-- Helper: materializar el bloque recurrente (crea las reservas
-- individuales confirmadas). Devuelve NULL si todo es correcto, o
-- un mensaje de error si hay falta de disponibilidad en alguna fecha.
-- Rodeamos las inserciones con el GUC app.recurring_confirm para que
-- no se mande un correo por cada fecha (la notificación única del
-- bloque la envía el trigger notify_recurrente_estado).
-- =============================================================
CREATE OR REPLACE FUNCTION public.materializar_recurrente(p_recurrente_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_espacio RECORD;
  v_fecha DATE;
  v_count INT;
BEGIN
  SELECT * INTO v_rec FROM reservas_recurrentes WHERE id = p_recurrente_id;
  IF NOT FOUND THEN
    RETURN 'Solicitud recurrente no encontrada';
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = v_rec.espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN 'El espacio no está disponible';
  END IF;

  PERFORM set_config('app.recurring_confirm', '1', true);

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

      IF v_count >= v_espacio.num_reservas_disponibles THEN
        PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);
        RETURN format('Sin disponibilidad para la fecha %s', v_fecha::TEXT);
      END IF;
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      INSERT INTO reservas (espacio_id, usuario_id, fecha, hora_inicio, hora_fin, estado, estado_pago, es_gratuito, creada_por_admin, expires_at, titulo)
      VALUES (v_rec.espacio_id, v_rec.usuario_id, v_fecha, v_rec.hora_inicio, v_rec.hora_fin,
              'confirmada', 'pagado', COALESCE(v_espacio.es_gratuito, false), COALESCE(v_rec.creada_por_admin, false), NULL, COALESCE(v_rec.titulo, ''));
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);

  RETURN NULL;
END;
$$;

-- =============================================================
-- RPC: reservar_espacio — marca creada_por_admin cuando el
-- Ayuntamiento crea la reserva a nombre de un usuario.
-- =============================================================
CREATE OR REPLACE FUNCTION public.reservar_espacio(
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
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_target_id UUID;
  v_espa RECORD;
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

  SELECT * INTO v_espa FROM espacios WHERE id = p_espacio_id AND activo = true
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
  IF v_dias_antelacion > 0 AND NOT es_admin(v_caller_id) AND p_fecha < CURRENT_DATE + v_dias_antelacion AND v_espa.tipo <> 'fianza' THEN
    RETURN QUERY SELECT NULL::UUID,
      CASE WHEN v_dias_antelacion = 1 THEN 'Debes reservar con al menos 1 día de antelación'
      ELSE format('Debes reservar con al menos %s días de antelación', v_dias_antelacion) END::TEXT;
    RETURN;
  END IF;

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

  IF v_espa.tipo = 'fianza' THEN
    IF EXISTS (
      SELECT 1 FROM reservas
      WHERE espacio_id = p_espacio_id
        AND usuario_id = v_target_id
        AND estado = 'confirmada'
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'Ya tienes acceso a este espacio.'::TEXT;
      RETURN;
    END IF;
    IF EXISTS (
      SELECT 1 FROM reservas
      WHERE espacio_id = p_espacio_id
        AND usuario_id = v_target_id
        AND estado = 'pendiente'
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'Ya tienes una solicitud pendiente para este espacio. Espera a que un administrador la acepte o la rechace.'::TEXT;
      RETURN;
    END IF;
  END IF;

  IF v_espa.tipo <> 'fianza' THEN
    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = p_espacio_id
      AND fecha = p_fecha
      AND hora_inicio = p_hora_inicio
      AND hora_fin = p_hora_fin
      AND (estado = 'confirmada' OR (estado = 'pendiente' AND expires_at > now()));

    IF v_count >= v_espa.num_reservas_disponibles THEN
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
      estado_pago, estado, es_gratuito, creada_por_admin, expires_at, titulo
  )
  VALUES (
      p_espacio_id, v_target_id, p_fecha, p_hora_inicio, p_hora_fin,
      v_final_estado_pago, v_final_estado, p_es_gratuito, es_admin(v_caller_id),
      CASE
        WHEN p_es_gratuito THEN NULL
        WHEN v_espa.tipo = 'fianza' THEN NULL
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
-- RPC: crear_reserva_recurrente
-- - El admin puede crearla a nombre de otro usuario.
-- - Añade p_estado_pago ('pagado' | 'pendiente').
-- - Confirmación automática para espacios gratuitos/fianza o si el
--   bloque se crea como 'pagado'. El resto queda 'pendiente'.
-- =============================================================
CREATE OR REPLACE FUNCTION public.crear_reserva_recurrente(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_dias_semana INT[],
  p_hora_inicio TIME,
  p_hora_fin TIME,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_titulo TEXT DEFAULT '',
  p_estado_pago TEXT DEFAULT 'pendiente'
)
RETURNS TABLE(recurrente_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_own_id UUID := auth.uid();
  v_user_id UUID;
  v_es_admin BOOLEAN;
  v_espacio RECORD;
  v_msg TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_own_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  IF es_admin(v_own_id) THEN
    v_es_admin := true;
    v_user_id := p_usuario_id;
  ELSE
    v_es_admin := false;
    v_user_id := v_own_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = v_user_id) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario no encontrado'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM espacio_roles WHERE espacio_id = p_espacio_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM espacio_roles er
      JOIN usuario_roles ur ON ur.rol_id = er.rol_id
      WHERE er.espacio_id = p_espacio_id AND ur.usuario_id = v_user_id
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'El usuario no tiene el rol necesario para reservar este espacio'::TEXT;
      RETURN;
    END IF;
  END IF;

  INSERT INTO reservas_recurrentes (espacio_id, usuario_id, dias_semana, hora_inicio, hora_fin, fecha_inicio, fecha_fin, estado, titulo, creada_por_admin)
  VALUES (p_espacio_id, v_user_id, p_dias_semana, p_hora_inicio, p_hora_fin, p_fecha_inicio, p_fecha_fin, 'pendiente', COALESCE(p_titulo, ''), v_es_admin)
  RETURNING id INTO v_id;

  IF NOT v_es_admin THEN
    RETURN QUERY SELECT v_id, NULL::TEXT;
    RETURN;
  END IF;

  -- Confirmación inmediata cuando el Ayuntamiento lo crea en un espacio
  -- gratuito / con fianza, o cuando marca el bloque de pago como "pagado".
  IF v_espacio.es_gratuito OR v_espacio.tipo = 'fianza' OR p_estado_pago = 'pagado' THEN
    v_msg := public.materializar_recurrente(v_id);
    IF v_msg IS NOT NULL THEN
      -- No podemos confirmar el bloque; descartamos la solicitud recién creada.
      DELETE FROM reservas_recurrentes WHERE id = v_id;
      RETURN QUERY SELECT v_id, v_msg::TEXT;
      RETURN;
    END IF;
    -- El UPDATE dispara la notificación "bloque recurrente confirmado".
    UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = v_id;
  END IF;

  RETURN QUERY SELECT v_id, NULL::TEXT;
END;
$$;

-- =============================================================
-- RPC: confirmar_recurrente — aceptada manual de una solicitud.
-- Reutiliza materializar_recurrente (corrige es_gratuito y añade
-- creada_por_admin según el bloque).
-- =============================================================
CREATE OR REPLACE FUNCTION public.confirmar_recurrente(p_recurrente_id UUID)
RETURNS TABLE(reserva_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_msg TEXT;
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Permiso denegado: solo administradores';
  END IF;

  v_msg := public.materializar_recurrente(p_recurrente_id);
  IF v_msg IS NOT NULL THEN
    RETURN QUERY SELECT NULL::UUID, v_msg::TEXT;
    RETURN;
  END IF;

  UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = p_recurrente_id;
  RETURN QUERY SELECT p_recurrente_id, NULL::TEXT;
END;
$$;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 006_fix_confirmar_franja.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 006 — FIX: al confirmar una franja el admin no comprobaba aforo
-- =============================================================
-- Síntoma reportado: si el admin acepta primero una recurrente
-- (que materializa reservas confirmadas) y a continuación acepta
-- una franja que coincide, esta última se aceptaba igual y quedaban
-- dos reservas confirmadas en la misma franja.
--
-- Causa: confirmFreeBooking / confirmPaidBooking hacían un UPDATE
-- directo a estado='confirmada' sin validar la capacidad. La
-- recurrente sí la validaba (materializar_recurrente), por eso solo
-- funcionaba en un sentido.
--
-- Solución: trigger BEFORE UPDATE sobre reservas que, cuando una
-- reserva pasa a 'confirmada', comprueba el aforo de la franja
-- (misma regla que usa materializar_recurrente) y bloquea con un
-- mensaje claro si ya no hay disponibilidad.
-- =============================================================

CREATE OR REPLACE FUNCTION public.bloquear_confirmacion_sin_aforo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_capacity INT;
  v_count INT;
  v_es_fianza TEXT;
BEGIN
  -- Solo interesa cuando una reserva pasa a 'confirmada'
  IF NEW.estado = 'confirmada' AND OLD.estado IS DISTINCT FROM 'confirmada' THEN
    SELECT num_reservas_disponibles, tipo INTO v_capacity, v_es_fianza
    FROM espacios
    WHERE id = NEW.espacio_id;

    -- Las fianzas no comparten franja: mismo criterio que reservar_espacio
    IF v_es_fianza = 'fianza' THEN
      RETURN NEW;
    END IF;

    IF v_capacity IS NULL THEN
      v_capacity := 1;
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = NEW.espacio_id
      AND fecha = NEW.fecha
      AND hora_inicio = NEW.hora_inicio
      AND hora_fin = NEW.hora_fin
      AND estado = 'confirmada'
      AND id <> NEW.id;

    IF v_count >= v_capacity THEN
      RAISE EXCEPTION 'Sin disponibilidad para esta franja';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bloquear_confirmacion_sin_aforo ON reservas;
CREATE TRIGGER trg_bloquear_confirmacion_sin_aforo
  BEFORE UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.bloquear_confirmacion_sin_aforo();


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 007_notif_reserva_cancelada.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- NOTIFICACIÓN — Admin elimina una reserva desde el panel
-- =============================================================
-- Antes, notify_reserva_estado enviaba un único correo de tipo
-- "rechazada" para cualquier cambio a estado 'cancelada'.
--
-- Ahora distinguimos el motivo según el estado previo:
--   * OLD.estado = 'pendiente'  → 'rechazada' (rechazo de una
--     solicitud pendiente desde el listado de solicitudes).
--   * OLD.estado <> 'pendiente' → 'cancelada' (reserva existente
--     eliminada por el Ayuntamiento desde el calendario o panel).
--
-- El frontend ahora hace soft-delete (UPDATE a estado='cancelada')
-- en lugar de DELETE, de modo que este trigger se dispara y el
-- usuario recibe el correo "Reserva cancelada".
-- =============================================================

CREATE OR REPLACE FUNCTION public.notify_reserva_estado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF NEW.estado NOT IN ('confirmada', 'cancelada') THEN
    RETURN NEW;
  END IF;

  -- Solo avisamos cuando es el Ayuntamiento quien acepta/rechaza/cancela.
  -- Así no se avisa si el propio usuario cancela su reserva.
  IF auth.uid() IS NULL OR NOT public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo',
      CASE
        WHEN NEW.estado = 'confirmada' THEN 'confirmada'
        WHEN OLD.estado = 'pendiente' THEN 'rechazada'
        ELSE 'cancelada'
      END,
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'fecha', NEW.fecha::text,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'tipo_solicitud',
      CASE
        WHEN (SELECT tipo FROM espacios WHERE id = NEW.espacio_id) = 'fianza' THEN 'fianza'
        WHEN NEW.es_gratuito THEN 'gratis'
        ELSE 'pago'
      END,
    'titulo', NULLIF(NEW.titulo, '')
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_reserva_estado ON reservas;
CREATE TRIGGER trg_notify_reserva_estado
  AFTER UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_reserva_estado();

-- =============================================================
-- VERIFICACIÓN
-- SELECT * FROM pg_trigger WHERE tgname = 'trg_notify_reserva_estado';
-- =============================================================


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 008_semana_altas.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 008 — Reservas recurrentes quincenales (semana sí / semana no)
-- =============================================================
-- Añade la columna semana_altas a reservas_recurrentes y adapta
-- materializar_recurrente / crear_reserva_recurrente para omitir
-- semanas impares cuando se activa el modo quincenal.
-- =============================================================

-- 1) Columna
ALTER TABLE reservas_recurrentes
  ADD COLUMN IF NOT EXISTS semana_altas BOOLEAN NOT NULL DEFAULT false;

-- =============================================================
-- 2) materializar_recurrente — lógica quincenal
-- =============================================================
CREATE OR REPLACE FUNCTION public.materializar_recurrente(p_recurrente_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_espacio RECORD;
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
BEGIN
  SELECT * INTO v_rec FROM reservas_recurrentes WHERE id = p_recurrente_id;
  IF NOT FOUND THEN
    RETURN 'Solicitud recurrente no encontrada';
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = v_rec.espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN 'El espacio no está disponible';
  END IF;

  PERFORM set_config('app.recurring_confirm', '1', true);

  -- ── Check de disponibilidad ──
  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      -- Si semana_altas, solo contar semanas pares (0, 2, 4… desde fecha_inicio)
      IF v_rec.semana_altas THEN
        v_semana_diff := (v_fecha - v_rec.fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      SELECT COUNT(*) INTO v_count
      FROM reservas
      WHERE espacio_id = v_rec.espacio_id
        AND fecha = v_fecha
        AND hora_inicio = v_rec.hora_inicio
        AND hora_fin = v_rec.hora_fin
        AND estado = 'confirmada';

      IF v_count >= v_espacio.num_reservas_disponibles THEN
        PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);
        RETURN format('Sin disponibilidad para la fecha %s', v_fecha::TEXT);
      END IF;
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  -- ── Inserción de reservas ──
  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      IF v_rec.semana_altas THEN
        v_semana_diff := (v_fecha - v_rec.fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      INSERT INTO reservas (espacio_id, usuario_id, fecha, hora_inicio, hora_fin, estado, estado_pago, es_gratuito, creada_por_admin, expires_at, titulo)
      VALUES (v_rec.espacio_id, v_rec.usuario_id, v_fecha, v_rec.hora_inicio, v_rec.hora_fin,
              'confirmada', 'pagado', COALESCE(v_espacio.es_gratuito, false), COALESCE(v_rec.creada_por_admin, false), NULL, COALESCE(v_rec.titulo, ''));
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);

  RETURN NULL;
END;
$$;

-- =============================================================
-- 3) crear_reserva_recurrente — acepta p_semana_altas
-- =============================================================
CREATE OR REPLACE FUNCTION public.crear_reserva_recurrente(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_dias_semana INT[],
  p_hora_inicio TIME,
  p_hora_fin TIME,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_titulo TEXT DEFAULT '',
  p_estado_pago TEXT DEFAULT 'pendiente',
  p_semana_altas BOOLEAN DEFAULT false
)
RETURNS TABLE(recurrente_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_own_id UUID := auth.uid();
  v_user_id UUID;
  v_es_admin BOOLEAN;
  v_espacio RECORD;
  v_msg TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_own_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  IF es_admin(v_own_id) THEN
    v_es_admin := true;
    v_user_id := p_usuario_id;
  ELSE
    v_es_admin := false;
    v_user_id := v_own_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = v_user_id) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario no encontrado'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM espacio_roles WHERE espacio_id = p_espacio_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM espacio_roles er
      JOIN usuario_roles ur ON ur.rol_id = er.rol_id
      WHERE er.espacio_id = p_espacio_id AND ur.usuario_id = v_user_id
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'El usuario no tiene el rol necesario para reservar este espacio'::TEXT;
      RETURN;
    END IF;
  END IF;

  INSERT INTO reservas_recurrentes (espacio_id, usuario_id, dias_semana, hora_inicio, hora_fin, fecha_inicio, fecha_fin, estado, titulo, creada_por_admin, semana_altas)
  VALUES (p_espacio_id, v_user_id, p_dias_semana, p_hora_inicio, p_hora_fin, p_fecha_inicio, p_fecha_fin, 'pendiente', COALESCE(p_titulo, ''), v_es_admin, p_semana_altas)
  RETURNING id INTO v_id;

  IF NOT v_es_admin THEN
    RETURN QUERY SELECT v_id, NULL::TEXT;
    RETURN;
  END IF;

  -- Confirmación inmediata cuando el Ayuntamiento lo crea en un espacio
  -- gratuito / con fianza, o cuando marca el bloque de pago como "pagado".
  IF v_espacio.es_gratuito OR v_espacio.tipo = 'fianza' OR p_estado_pago = 'pagado' THEN
    v_msg := public.materializar_recurrente(v_id);
    IF v_msg IS NOT NULL THEN
      DELETE FROM reservas_recurrentes WHERE id = v_id;
      RETURN QUERY SELECT v_id, v_msg::TEXT;
      RETURN;
    END IF;
    UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = v_id;
  END IF;

  RETURN QUERY SELECT v_id, NULL::TEXT;
END;
$$;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 009_privacidad_aceptada.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- 009: Añadir columna privacidad_aceptada a perfiles
-- Usuarios existentes se marcan como aceptados (feature nueva)
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS privacidad_aceptada BOOLEAN NOT NULL DEFAULT true;
UPDATE perfiles SET privacidad_aceptada = true WHERE privacidad_aceptada = false;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 010_recurrente_disponibilidad_check.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 010 — Pre-check de disponibilidad en reservas recurrentes
-- =============================================================
-- Objetivos:
--   1) materializar_recurrente: recoge TODOS los conflictos de
--      disponibilidad (no solo el primero) y muestra día + franja.
--   2) crear_reserva_recurrente: valida disponibilidad ANTES de
--      crear el registro, para TODOS los usuarios (no solo admin).
--      Si hay fechas ocupadas, devuelve la lista completa.
--   3) comprobar_disponibilidad_recurrente: función de solo
--      comprobación (sin INSERT) para validar todas las franjas
--      antes de crear ninguna. Evita correos parciales.
-- =============================================================

-- =============================================================
-- 1) materializar_recurrente — versión con todos los conflictos
-- =============================================================
CREATE OR REPLACE FUNCTION public.materializar_recurrente(p_recurrente_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_espacio RECORD;
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
  v_conflicts TEXT[] := ARRAY[]::TEXT[];
  v_dia_nombre TEXT;
  v_dow INT;
BEGIN
  SELECT * INTO v_rec FROM reservas_recurrentes WHERE id = p_recurrente_id;
  IF NOT FOUND THEN
    RETURN 'Solicitud recurrente no encontrada';
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = v_rec.espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN 'El espacio no está disponible';
  END IF;

  PERFORM set_config('app.recurring_confirm', '1', true);

  -- Check de disponibilidad — recoge TODOS los conflictos
  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      IF v_rec.semana_altas THEN
        v_semana_diff := (v_fecha - v_rec.fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      SELECT COUNT(*) INTO v_count
      FROM reservas
      WHERE espacio_id = v_rec.espacio_id
        AND fecha = v_fecha
        AND hora_inicio = v_rec.hora_inicio
        AND hora_fin = v_rec.hora_fin
        AND estado = 'confirmada';

      IF v_count >= v_espacio.num_reservas_disponibles THEN
        v_dow := EXTRACT(DOW FROM v_fecha)::INT;
        v_dia_nombre := CASE v_dow
          WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
          WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
          WHEN 6 THEN 'sábado' END;
        v_conflicts := array_append(v_conflicts,
          format('%s (%s) %s–%s',
            to_char(v_fecha, 'DD/MM/YYYY'),
            v_dia_nombre,
            to_char(v_rec.hora_inicio, 'HH24:MI'),
            to_char(v_rec.hora_fin, 'HH24:MI')));
      END IF;
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  IF array_length(v_conflicts, 1) > 0 THEN
    PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);
    IF array_length(v_conflicts, 1) = 1 THEN
      RETURN format('Franja ocupada: %s', v_conflicts[1]);
    ELSE
      RETURN format('Franjas ocupadas (%s): %s',
        array_length(v_conflicts, 1),
        array_to_string(v_conflicts, ' · '));
    END IF;
  END IF;

  -- Inserción de reservas
  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      IF v_rec.semana_altas THEN
        v_semana_diff := (v_fecha - v_rec.fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      INSERT INTO reservas (espacio_id, usuario_id, fecha, hora_inicio, hora_fin, estado, estado_pago, es_gratuito, creada_por_admin, expires_at, titulo)
      VALUES (v_rec.espacio_id, v_rec.usuario_id, v_fecha, v_rec.hora_inicio, v_rec.hora_fin,
              'confirmada', 'pagado', COALESCE(v_espacio.es_gratuito, false), COALESCE(v_rec.creada_por_admin, false), NULL, COALESCE(v_rec.titulo, ''));
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);

  RETURN NULL;
END;
$$;

-- =============================================================
-- 2) crear_reserva_recurrente — pre-check de disponibilidad
-- =============================================================
CREATE OR REPLACE FUNCTION public.crear_reserva_recurrente(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_dias_semana INT[],
  p_hora_inicio TIME,
  p_hora_fin TIME,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_titulo TEXT DEFAULT '',
  p_estado_pago TEXT DEFAULT 'pendiente',
  p_semana_altas BOOLEAN DEFAULT false
)
RETURNS TABLE(recurrente_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_own_id UUID := auth.uid();
  v_user_id UUID;
  v_es_admin BOOLEAN;
  v_espacio RECORD;
  v_msg TEXT;
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
  v_conflicts TEXT[] := ARRAY[]::TEXT[];
  v_dia_nombre TEXT;
  v_dow INT;
BEGIN
  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_own_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  IF es_admin(v_own_id) THEN
    v_es_admin := true;
    v_user_id := p_usuario_id;
  ELSE
    v_es_admin := false;
    v_user_id := v_own_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = v_user_id) THEN
    RETURN QUERY SELECT NULL::UUID, 'Usuario no encontrado'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM espacio_roles WHERE espacio_id = p_espacio_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM espacio_roles er
      JOIN usuario_roles ur ON ur.rol_id = er.rol_id
      WHERE er.espacio_id = p_espacio_id AND ur.usuario_id = v_user_id
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'El usuario no tiene el rol necesario para reservar este espacio'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- Pre-check de disponibilidad para TODOS los usuarios
  IF v_espacio.tipo <> 'fianza' THEN
    v_fecha := p_fecha_inicio;
    WHILE v_fecha <= p_fecha_fin LOOP
      IF EXTRACT(DOW FROM v_fecha) = ANY(p_dias_semana) THEN
        IF p_semana_altas THEN
          v_semana_diff := (v_fecha - p_fecha_inicio) / 7;
          IF v_semana_diff % 2 != 0 THEN
            v_fecha := v_fecha + interval '1 day';
            CONTINUE;
          END IF;
        END IF;

        SELECT COUNT(*) INTO v_count
        FROM reservas
        WHERE espacio_id = p_espacio_id
          AND fecha = v_fecha
          AND hora_inicio = p_hora_inicio
          AND hora_fin = p_hora_fin
          AND (estado = 'confirmada'
               OR (estado = 'pendiente' AND (expires_at IS NULL OR expires_at > now())));

        IF v_count >= v_espacio.num_reservas_disponibles THEN
          v_dow := EXTRACT(DOW FROM v_fecha)::INT;
          v_dia_nombre := CASE v_dow
            WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
            WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
            WHEN 6 THEN 'sábado' END;
          v_conflicts := array_append(v_conflicts,
            format('%s (%s) %s–%s',
              to_char(v_fecha, 'DD/MM/YYYY'),
              v_dia_nombre,
              to_char(p_hora_inicio, 'HH24:MI'),
              to_char(p_hora_fin, 'HH24:MI')));
        END IF;
      END IF;
      v_fecha := v_fecha + interval '1 day';
    END LOOP;

    IF array_length(v_conflicts, 1) > 0 THEN
      IF array_length(v_conflicts, 1) = 1 THEN
        RETURN QUERY SELECT NULL::UUID, format('Franja ocupada: %s', v_conflicts[1])::TEXT;
      ELSE
        RETURN QUERY SELECT NULL::UUID, format('Franjas ocupadas (%s): %s',
          array_length(v_conflicts, 1),
          array_to_string(v_conflicts, ' · '))::TEXT;
      END IF;
      RETURN;
    END IF;
  END IF;

  INSERT INTO reservas_recurrentes (espacio_id, usuario_id, dias_semana, hora_inicio, hora_fin, fecha_inicio, fecha_fin, estado, titulo, creada_por_admin, semana_altas)
  VALUES (p_espacio_id, v_user_id, p_dias_semana, p_hora_inicio, p_hora_fin, p_fecha_inicio, p_fecha_fin, 'pendiente', COALESCE(p_titulo, ''), v_es_admin, p_semana_altas)
  RETURNING id INTO v_id;

  IF NOT v_es_admin THEN
    RETURN QUERY SELECT v_id, NULL::TEXT;
    RETURN;
  END IF;

  -- Confirmación inmediata cuando el Ayuntamiento lo crea en un espacio
  -- gratuito / con fianza, o cuando marca el bloque de pago como "pagado".
  IF v_espacio.es_gratuito OR v_espacio.tipo = 'fianza' OR p_estado_pago = 'pagado' THEN
    v_msg := public.materializar_recurrente(v_id);
    IF v_msg IS NOT NULL THEN
      DELETE FROM reservas_recurrentes WHERE id = v_id;
      RETURN QUERY SELECT v_id, v_msg::TEXT;
      RETURN;
    END IF;
    UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = v_id;
  END IF;

  RETURN QUERY SELECT v_id, NULL::TEXT;
END;
$$;

-- =============================================================
-- 3) comprobar_disponibilidad_recurrente — solo comprobación
-- =============================================================
-- Valida la disponibilidad de UNA franja para un rango de fechas
-- sin insertar nada. Devuelve NULL si todo está libre, o un mensaje
-- con TODOS los conflictos si hay alguna fecha ocupada.
-- Se usa antes de crear reservas recurrentes multi-franja para
-- comprobar TODAS las franjas antes de crear NINGUNA.
-- =============================================================
CREATE OR REPLACE FUNCTION public.comprobar_disponibilidad_recurrente(
  p_espacio_id UUID,
  p_dias_semana INT[],
  p_hora_inicio TIME,
  p_hora_fin TIME,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_semana_altas BOOLEAN DEFAULT false
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_espacio RECORD;
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
  v_conflicts TEXT[] := ARRAY[]::TEXT[];
  v_dia_nombre TEXT;
  v_dow INT;
BEGIN
  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN 'El espacio no está disponible';
  END IF;

  IF v_espacio.tipo = 'fianza' THEN
    RETURN NULL;
  END IF;

  v_fecha := p_fecha_inicio;
  WHILE v_fecha <= p_fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(p_dias_semana) THEN
      IF p_semana_altas THEN
        v_semana_diff := (v_fecha - p_fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      SELECT COUNT(*) INTO v_count
      FROM reservas
      WHERE espacio_id = p_espacio_id
        AND fecha = v_fecha
        AND hora_inicio = p_hora_inicio
        AND hora_fin = p_hora_fin
        AND (estado = 'confirmada'
             OR (estado = 'pendiente' AND (expires_at IS NULL OR expires_at > now())));

      IF v_count >= v_espacio.num_reservas_disponibles THEN
        v_dow := EXTRACT(DOW FROM v_fecha)::INT;
        v_dia_nombre := CASE v_dow
          WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
          WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
          WHEN 6 THEN 'sábado' END;
        v_conflicts := array_append(v_conflicts,
          format('%s (%s) %s–%s',
            to_char(v_fecha, 'DD/MM/YYYY'),
            v_dia_nombre,
            to_char(p_hora_inicio, 'HH24:MI'),
            to_char(p_hora_fin, 'HH24:MI')));
      END IF;
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  IF array_length(v_conflicts, 1) > 0 THEN
    IF array_length(v_conflicts, 1) = 1 THEN
      RETURN format('Franja ocupada: %s', v_conflicts[1]);
    ELSE
      RETURN format('Franjas ocupadas (%s): %s',
        array_length(v_conflicts, 1),
        array_to_string(v_conflicts, ' · '));
    END IF;
  END IF;

  RETURN NULL;
END;
$$;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 011_multi_slot_un_email.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 011 — Reservas recurrentes multi-franja: 1 solo correo
-- =============================================================
-- Problema: al crear una recurrente con N franjas, se hacen N
-- INSERTs en reservas_recurrentes y cada uno dispara
-- trg_notify_recurrente_solicitud → N correos al admin.
--
-- Solución:
--   1) notify_recurrente_solicitud comprueba el GUC
--      app.suppress_recurrente_solicitud para saltarse el envío.
--   2) Nueva RPC crear_reservas_recurrentes_multi que:
--      - Comprueba disponibilidad de TODAS las franjas primero.
--      - Si alguna tiene conflictos, devuelve error sin crear nada.
--      - Si todas están libres, crea todas con el GUC activo
--        (suprime los N correos individuales).
--      - Envía UN SOLO correo agregado con todas las franjas.
-- =============================================================

-- 1) Modificar notify_recurrente_solicitud para comprobar el GUC
CREATE OR REPLACE FUNCTION public.notify_recurrente_solicitud()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF NEW.estado <> 'pendiente' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Suprimir cuando la RPC multi-franja lo pide (ya enviará 1 correo agregado)
  IF current_setting('app.suppress_recurrente_solicitud', true) = '1' THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', 'solicitud',
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'tipo_solicitud', 'recurrente',
    'titulo', NULLIF(NEW.titulo, ''),
    'dias_semana', NEW.dias_semana,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'fecha_inicio', NEW.fecha_inicio::text,
    'fecha_fin', NEW.fecha_fin::text,
    'semana_altas', NEW.semana_altas
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

-- 2) RPC multi-franja
CREATE OR REPLACE FUNCTION public.crear_reservas_recurrentes_multi(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_dias_semana INT[],
  p_slots JSONB,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_titulo TEXT DEFAULT '',
  p_estado_pago TEXT DEFAULT 'pendiente',
  p_semana_altas BOOLEAN DEFAULT false
)
RETURNS TABLE(recurrente_ids UUID[], error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_own_id UUID := auth.uid();
  v_user_id UUID;
  v_es_admin BOOLEAN;
  v_espacio RECORD;
  v_slot JSONB;
  v_hora_inicio TIME;
  v_hora_fin TIME;
  v_id UUID;
  v_ids UUID[] := ARRAY[]::UUID[];
  v_check TEXT;
  v_conflicts TEXT[] := ARRAY[]::TEXT[];
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
  v_dia_nombre TEXT;
  v_dow INT;
  v_url TEXT;
  v_payload JSONB;
  v_req_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_own_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID[], 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID[], 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  IF es_admin(v_own_id) THEN
    v_es_admin := true;
    v_user_id := p_usuario_id;
  ELSE
    v_es_admin := false;
    v_user_id := v_own_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = v_user_id) THEN
    RETURN QUERY SELECT NULL::UUID[], 'Usuario no encontrado'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM espacio_roles WHERE espacio_id = p_espacio_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM espacio_roles er
      JOIN usuario_roles ur ON ur.rol_id = er.rol_id
      WHERE er.espacio_id = p_espacio_id AND ur.usuario_id = v_user_id
    ) THEN
      RETURN QUERY SELECT NULL::UUID[], 'El usuario no tiene el rol necesario para reservar este espacio'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- ── FASE 1: Comprobar disponibilidad de TODAS las franjas ──
  IF v_espacio.tipo <> 'fianza' THEN
    FOR v_slot IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
      v_hora_inicio := (v_slot->>'start')::TIME;
      v_hora_fin := (v_slot->>'end')::TIME;

      v_fecha := p_fecha_inicio;
      WHILE v_fecha <= p_fecha_fin LOOP
        IF EXTRACT(DOW FROM v_fecha) = ANY(p_dias_semana) THEN
          IF p_semana_altas THEN
            v_semana_diff := (v_fecha - p_fecha_inicio) / 7;
            IF v_semana_diff % 2 != 0 THEN
              v_fecha := v_fecha + interval '1 day';
              CONTINUE;
            END IF;
          END IF;

          SELECT COUNT(*) INTO v_count
          FROM reservas
          WHERE espacio_id = p_espacio_id
            AND fecha = v_fecha
            AND hora_inicio = v_hora_inicio
            AND hora_fin = v_hora_fin
            AND (estado = 'confirmada'
                 OR (estado = 'pendiente' AND (expires_at IS NULL OR expires_at > now())));

          IF v_count >= v_espacio.num_reservas_disponibles THEN
            v_dow := EXTRACT(DOW FROM v_fecha)::INT;
            v_dia_nombre := CASE v_dow
              WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
              WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
              WHEN 6 THEN 'sábado' END;
            v_conflicts := array_append(v_conflicts,
              format('%s (%s) %s–%s',
                to_char(v_fecha, 'DD/MM/YYYY'),
                v_dia_nombre,
                to_char(v_hora_inicio, 'HH24:MI'),
                to_char(v_hora_fin, 'HH24:MI')));
          END IF;
        END IF;
        v_fecha := v_fecha + interval '1 day';
      END LOOP;
    END LOOP;

    IF array_length(v_conflicts, 1) > 0 THEN
      IF array_length(v_conflicts, 1) = 1 THEN
        RETURN QUERY SELECT NULL::UUID[], format('Franja ocupada: %s', v_conflicts[1])::TEXT;
      ELSE
        RETURN QUERY SELECT NULL::UUID[], format('Franjas ocupadas (%s): %s',
          array_length(v_conflicts, 1),
          array_to_string(v_conflicts, ' · '))::TEXT;
      END IF;
      RETURN;
    END IF;
  END IF;

  -- ── FASE 2: Crear todas las franjas con emails suprimidos ──
  PERFORM set_config('app.suppress_recurrente_solicitud', '1', true);

  FOR v_slot IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
    v_hora_inicio := (v_slot->>'start')::TIME;
    v_hora_fin := (v_slot->>'end')::TIME;

    INSERT INTO reservas_recurrentes (espacio_id, usuario_id, dias_semana, hora_inicio, hora_fin, fecha_inicio, fecha_fin, estado, titulo, creada_por_admin, semana_altas)
    VALUES (p_espacio_id, v_user_id, p_dias_semana, v_hora_inicio, v_hora_fin, p_fecha_inicio, p_fecha_fin, 'pendiente', COALESCE(p_titulo, ''), v_es_admin, p_semana_altas)
    RETURNING id INTO v_id;

    v_ids := array_append(v_ids, v_id);
  END LOOP;

  PERFORM set_config('app.suppress_recurrente_solicitud', '0', true);

  -- ── FASE 3: Confirmación inmediata si corresponde (admin) ──
  IF v_es_admin AND (v_espacio.es_gratuito OR v_espacio.tipo = 'fianza' OR p_estado_pago = 'pagado') THEN
    FOR i IN 1..array_length(v_ids, 1) LOOP
      v_check := public.materializar_recurrente(v_ids[i]);
      IF v_check IS NOT NULL THEN
        -- Rollback: eliminar todas las creadas
        FOR j IN 1..array_length(v_ids, 1) LOOP
          DELETE FROM reservas_recurrentes WHERE id = v_ids[j];
        END LOOP;
        RETURN QUERY SELECT NULL::UUID[], v_check::TEXT;
        RETURN;
      END IF;
      UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = v_ids[i];
    END LOOP;
  END IF;

  -- ── FASE 4: Enviar UN SOLO correo agregado ──
  IF NOT v_es_admin THEN
    SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
    IF v_url IS NOT NULL AND v_url != '' THEN
      v_payload := jsonb_build_object(
        'tipo', 'solicitud',
        'user_email', (SELECT email FROM perfiles WHERE id = v_user_id),
        'user_name', (SELECT nombre FROM perfiles WHERE id = v_user_id),
        'espacio', (SELECT nombre FROM espacios WHERE id = p_espacio_id),
        'tipo_solicitud', 'recurrente',
        'titulo', NULLIF(p_titulo, ''),
        'dias_semana', p_dias_semana,
        'hora_inicio', to_char(((p_slots->0->>'start')::TIME), 'HH24:MI'),
        'hora_fin', to_char(((p_slots->0->>'end')::TIME), 'HH24:MI'),
        'franjas', p_slots,
        'fecha_inicio', p_fecha_inicio::text,
        'fecha_fin', p_fecha_fin::text,
        'semana_altas', p_semana_altas
      );

      SELECT net.http_post(
        url := v_url,
        body := v_payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      ) INTO v_req_id;
    END IF;
  END IF;

  RETURN QUERY SELECT v_ids, NULL::TEXT;
END;
$$;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 012_bloque_unico_recurrente.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 012 — Bloque único para las reservas recurrentes
-- =============================================================
-- Problema: una recurrente multi-franja se guarda como N filas en
-- reservas_recurrentes. El admin veía N cards en Solicitudes y
-- recibía N correos al confirmar o rechazar. Además no había forma
-- de eliminar un bloque ya aceptado de un solo golpe.
--
-- Solución:
--   1) Columna `grupo_id`: todas las franjas de una misma solicitud
--      comparten grupo. Se rellena solo (BEFORE INSERT) para no
--      tener que reescribir las RPC de creación.
--   2) Estado `cancelada` en reservas_recurrentes.
--   3) GUCs de supresión para que los triggers no disparen N correos
--      cuando actuamos sobre el bloque completo.
--   4) RPCs de bloque: confirmar / rechazar / cancelar → UN correo.
--   5) crear_reservas_recurrentes_multi: la confirmación inmediata
--      (admin + espacio gratuito / pagado) hacía un UPDATE por franja
--      y disparaba N correos. Ahora se suprime y se manda UN correo.
-- =============================================================

-- =============================================================
-- 1) Columna grupo_id + índice + backfill
-- =============================================================
ALTER TABLE reservas_recurrentes ADD COLUMN IF NOT EXISTS grupo_id UUID;

CREATE INDEX IF NOT EXISTS idx_reservas_recurrentes_grupo
  ON reservas_recurrentes(grupo_id);

-- Backfill: agrupa las filas creadas por la misma llamada (comparten
-- created_at, que por defecto es now() = inicio de transacción).
-- Si algo no encaja, cada fila queda como su propio bloque.
WITH ranked AS (
  SELECT id,
         first_value(id) OVER (
           PARTITION BY usuario_id, espacio_id, dias_semana,
                        fecha_inicio, fecha_fin,
                        COALESCE(semana_altas, false),
                        COALESCE(titulo, ''),
                        created_at
           ORDER BY hora_inicio, id
         ) AS rep_id
  FROM reservas_recurrentes
  WHERE grupo_id IS NULL
)
UPDATE reservas_recurrentes r
SET grupo_id = ranked.rep_id
FROM ranked
WHERE r.id = ranked.id AND r.grupo_id IS NULL;

UPDATE reservas_recurrentes SET grupo_id = id WHERE grupo_id IS NULL;

-- =============================================================
-- 2) Estado 'cancelada'
-- =============================================================
DO $$
DECLARE
  v_con RECORD;
  v_names TEXT[] := ARRAY[]::TEXT[];
  v_name TEXT;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.reservas_recurrentes'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%pendiente%'
  LOOP
    v_names := array_append(v_names, v_con.conname);
  END LOOP;

  FOREACH v_name IN ARRAY v_names LOOP
    EXECUTE format('ALTER TABLE public.reservas_recurrentes DROP CONSTRAINT %I', v_name);
  END LOOP;
END $$;

ALTER TABLE reservas_recurrentes
  ADD CONSTRAINT reservas_recurrentes_estado_check
  CHECK (estado IN ('pendiente', 'confirmada', 'rechazada', 'cancelada'));

-- =============================================================
-- 3) BEFORE INSERT — rellena grupo_id automáticamente
-- =============================================================
-- Crear_reservas_recurrentes_multi inserta N filas en la misma
-- transacción con el GUC app.suppress_recurrente_solicitud = '1'.
-- Aprovechamos ese GUC para que todas las filas de esa transacción
-- reciban el mismo grupo_id (el de la primera). El resto de vías
-- (crear_reserva_recurrente, acciones del admin) quedan como bloque
-- de una sola franja: grupo_id = id.
-- =============================================================
CREATE OR REPLACE FUNCTION public.reservas_recurrentes_set_grupo()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_grupo text;
BEGIN
  IF NEW.grupo_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.suppress_recurrente_solicitud', true) = '1' THEN
    v_grupo := current_setting('app.grupo_id', true);
    IF v_grupo IS NULL OR v_grupo = '' THEN
      v_grupo := NEW.id::text;
      PERFORM set_config('app.grupo_id', v_grupo, true);
    END IF;
    NEW.grupo_id := v_grupo::uuid;
  ELSE
    NEW.grupo_id := NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservas_recurrentes_grupo ON reservas_recurrentes;
CREATE TRIGGER trg_reservas_recurrentes_grupo
  BEFORE INSERT ON reservas_recurrentes
  FOR EACH ROW
  EXECUTE FUNCTION public.reservas_recurrentes_set_grupo();

-- =============================================================
-- 4) notify_recurrente_estado — supresión por bloque
-- =============================================================
CREATE OR REPLACE FUNCTION public.notify_recurrente_estado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF NEW.estado NOT IN ('confirmada', 'rechazada') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NOT public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Las RPC de bloque envían UN correo agregado; aquí no tocamos nada.
  IF current_setting('app.suppress_recurrente_estado', true) = '1' THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo', CASE WHEN NEW.estado = 'confirmada' THEN 'confirmada' ELSE 'rechazada' END,
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'tipo_solicitud', 'recurrente',
    'titulo', NULLIF(NEW.titulo, ''),
    'dias_semana', NEW.dias_semana,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'fecha_inicio', NEW.fecha_inicio::text,
    'fecha_fin', NEW.fecha_fin::text,
    'semana_altas', NEW.semana_altas
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_recurrente_estado ON reservas_recurrentes;
CREATE TRIGGER trg_notify_recurrente_estado
  AFTER UPDATE ON reservas_recurrentes
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_recurrente_estado();

-- =============================================================
-- 5) notify_reserva_estado — supresión al cancelar un bloque
-- =============================================================
CREATE OR REPLACE FUNCTION public.notify_reserva_estado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_payload jsonb;
  v_req_id bigint;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF NEW.estado NOT IN ('confirmada', 'cancelada') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NOT public.es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Cancelación de un bloque recurrente: un solo correo agregado.
  IF current_setting('app.suppress_reserva_estado', true) = '1' THEN
    RETURN NEW;
  END IF;

  SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'tipo',
      CASE
        WHEN NEW.estado = 'confirmada' THEN 'confirmada'
        WHEN OLD.estado = 'pendiente' THEN 'rechazada'
        ELSE 'cancelada'
      END,
    'user_email', (SELECT email FROM perfiles WHERE id = NEW.usuario_id),
    'user_name', (SELECT nombre FROM perfiles WHERE id = NEW.usuario_id),
    'espacio', (SELECT nombre FROM espacios WHERE id = NEW.espacio_id),
    'fecha', NEW.fecha::text,
    'hora_inicio', to_char(NEW.hora_inicio, 'HH24:MI'),
    'hora_fin', to_char(NEW.hora_fin, 'HH24:MI'),
    'tipo_solicitud',
      CASE
        WHEN (SELECT tipo FROM espacios WHERE id = NEW.espacio_id) = 'fianza' THEN 'fianza'
        WHEN NEW.es_gratuito THEN 'gratis'
        ELSE 'pago'
      END,
    'titulo', NULLIF(NEW.titulo, '')
  );

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object('Content-Type', 'application/json')
  ) INTO v_req_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_reserva_estado ON reservas;
CREATE TRIGGER trg_notify_reserva_estado
  AFTER UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_reserva_estado();

-- =============================================================
-- 6) Helper — resolver el bloque al que pertenece una solicitud
--    Acepta tanto el grupo_id como el id de una fila suelta.
-- =============================================================
CREATE OR REPLACE FUNCTION public.resolver_grupo_recurrente(p_id UUID)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grupo UUID;
BEGIN
  IF p_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM reservas_recurrentes WHERE grupo_id = p_id) THEN
    RETURN p_id;
  END IF;

  SELECT COALESCE(grupo_id, id) INTO v_grupo
  FROM reservas_recurrentes
  WHERE id = p_id;

  RETURN v_grupo;
END;
$$;

-- =============================================================
-- 7) Helper — payload con TODAS las franjas del bloque
-- =============================================================
CREATE OR REPLACE FUNCTION public.payload_bloque_recurrente(
  p_grupo_id UUID,
  p_tipo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_franjas JSONB;
BEGIN
  SELECT * INTO v_row
  FROM reservas_recurrentes
  WHERE grupo_id = p_grupo_id
  ORDER BY hora_inicio
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'start', to_char(hora_inicio, 'HH24:MI'),
        'end',   to_char(hora_fin, 'HH24:MI')
      ) ORDER BY hora_inicio
    ),
    '[]'::jsonb
  )
  INTO v_franjas
  FROM reservas_recurrentes
  WHERE grupo_id = p_grupo_id;

  RETURN jsonb_build_object(
    'tipo', p_tipo,
    'user_email', (SELECT email FROM perfiles WHERE id = v_row.usuario_id),
    'user_name',  (SELECT nombre FROM perfiles WHERE id = v_row.usuario_id),
    'espacio',    (SELECT nombre FROM espacios WHERE id = v_row.espacio_id),
    'tipo_solicitud', 'recurrente',
    'titulo',     NULLIF(v_row.titulo, ''),
    'dias_semana', v_row.dias_semana,
    'franjas',    v_franjas,
    'hora_inicio', to_char(v_row.hora_inicio, 'HH24:MI'),
    'hora_fin',    to_char(v_row.hora_fin, 'HH24:MI'),
    'fecha_inicio', v_row.fecha_inicio::text,
    'fecha_fin',    v_row.fecha_fin::text,
    'semana_altas', COALESCE(v_row.semana_altas, false)
  );
END;
$$;

-- =============================================================
-- 8) confirmar_recurrente_grupo — UNA aceptación, UN correo
-- =============================================================
CREATE OR REPLACE FUNCTION public.confirmar_recurrente_grupo(p_bloque_id UUID)
RETURNS TABLE(reserva_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grupo UUID;
  v_row RECORD;
  v_msg TEXT;
  v_errors TEXT[] := ARRAY[]::TEXT[];
  v_payload JSONB;
  v_url TEXT;
  v_req_id BIGINT;
  v_n INT;
BEGIN
  IF NOT public.es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Permiso denegado: solo administradores';
  END IF;

  v_grupo := public.resolver_grupo_recurrente(p_bloque_id);
  IF v_grupo IS NULL THEN
    RETURN QUERY SELECT NULL::UUID, 'Solicitud recurrente no encontrada'::TEXT;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
  FROM reservas_recurrentes
  WHERE grupo_id = v_grupo AND estado = 'pendiente';

  IF v_n = 0 THEN
    RETURN QUERY SELECT NULL::UUID, 'Este bloque no tiene solicitudes pendientes.'::TEXT;
    RETURN;
  END IF;

  -- FASE 1: comprobar TODAS las franjas antes de crear reserva alguna
  FOR v_row IN
    SELECT * FROM reservas_recurrentes
    WHERE grupo_id = v_grupo AND estado = 'pendiente'
    ORDER BY hora_inicio
  LOOP
    v_msg := public.comprobar_disponibilidad_recurrente(
      v_row.espacio_id,
      v_row.dias_semana,
      v_row.hora_inicio,
      v_row.hora_fin,
      v_row.fecha_inicio,
      v_row.fecha_fin,
      COALESCE(v_row.semana_altas, false)
    );
    IF v_msg IS NOT NULL THEN
      v_errors := array_append(v_errors, v_msg);
    END IF;
  END LOOP;

  IF array_length(v_errors, 1) > 0 THEN
    RETURN QUERY SELECT NULL::UUID, array_to_string(v_errors, ' · ')::TEXT;
    RETURN;
  END IF;

  -- FASE 2: materializar el bloque entero sin correos individuales
  PERFORM set_config('app.suppress_recurrente_estado', '1', true);

  FOR v_row IN
    SELECT id FROM reservas_recurrentes
    WHERE grupo_id = v_grupo AND estado = 'pendiente'
    ORDER BY hora_inicio
  LOOP
    v_msg := public.materializar_recurrente(v_row.id);
    IF v_msg IS NOT NULL THEN
      -- Reventamos la transacción: el bloque nunca queda a medias.
      RAISE EXCEPTION '%', v_msg;
    END IF;

    UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = v_row.id;
  END LOOP;

  PERFORM set_config('app.suppress_recurrente_estado', '0', true);

  -- FASE 3: UN solo correo con todas las franjas
  v_payload := public.payload_bloque_recurrente(v_grupo, 'confirmada');

  IF v_payload IS NOT NULL THEN
    SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
    IF v_url IS NOT NULL AND v_url <> '' THEN
      SELECT net.http_post(
        url := v_url,
        body := v_payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      ) INTO v_req_id;
    END IF;
  END IF;

  RETURN QUERY SELECT v_grupo, NULL::TEXT;
END;
$$;

-- =============================================================
-- 9) rechazar_recurrente_grupo — UN rechazo, UN correo
-- =============================================================
CREATE OR REPLACE FUNCTION public.rechazar_recurrente_grupo(p_bloque_id UUID)
RETURNS TABLE(reserva_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grupo UUID;
  v_payload JSONB;
  v_url TEXT;
  v_req_id BIGINT;
  v_n INT;
BEGIN
  IF NOT public.es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Permiso denegado: solo administradores';
  END IF;

  v_grupo := public.resolver_grupo_recurrente(p_bloque_id);
  IF v_grupo IS NULL THEN
    RETURN QUERY SELECT NULL::UUID, 'Solicitud recurrente no encontrada'::TEXT;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
  FROM reservas_recurrentes
  WHERE grupo_id = v_grupo AND estado = 'pendiente';

  IF v_n = 0 THEN
    RETURN QUERY SELECT NULL::UUID, 'Este bloque no tiene solicitudes pendientes.'::TEXT;
    RETURN;
  END IF;

  PERFORM set_config('app.suppress_recurrente_estado', '1', true);

  UPDATE reservas_recurrentes
  SET estado = 'rechazada'
  WHERE grupo_id = v_grupo AND estado = 'pendiente';

  PERFORM set_config('app.suppress_recurrente_estado', '0', true);

  v_payload := public.payload_bloque_recurrente(v_grupo, 'rechazada');

  IF v_payload IS NOT NULL THEN
    SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
    IF v_url IS NOT NULL AND v_url <> '' THEN
      SELECT net.http_post(
        url := v_url,
        body := v_payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      ) INTO v_req_id;
    END IF;
  END IF;

  RETURN QUERY SELECT v_grupo, NULL::TEXT;
END;
$$;

-- =============================================================
-- 10) cancelar_bloque_recurrente — elimina un bloque YA aceptado
--     (libera las franjas futuras) y manda UN solo correo con
--     días, horarios y período completos.
-- =============================================================
CREATE OR REPLACE FUNCTION public.cancelar_bloque_recurrente(p_bloque_id UUID)
RETURNS TABLE(reserva_id UUID, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grupo UUID;
  v_row RECORD;
  v_payload JSONB;
  v_url TEXT;
  v_req_id BIGINT;
  v_n INT;
BEGIN
  IF NOT public.es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Permiso denegado: solo administradores';
  END IF;

  v_grupo := public.resolver_grupo_recurrente(p_bloque_id);
  IF v_grupo IS NULL THEN
    RETURN QUERY SELECT NULL::UUID, 'Solicitud recurrente no encontrada'::TEXT;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
  FROM reservas_recurrentes
  WHERE grupo_id = v_grupo AND estado IN ('confirmada', 'pendiente');

  IF v_n = 0 THEN
    RETURN QUERY SELECT NULL::UUID, 'Este bloque ya no está activo.'::TEXT;
    RETURN;
  END IF;

  PERFORM set_config('app.suppress_reserva_estado', '1', true);
  PERFORM set_config('app.suppress_recurrente_estado', '1', true);

  FOR v_row IN
    SELECT * FROM reservas_recurrentes
    WHERE grupo_id = v_grupo AND estado IN ('confirmada', 'pendiente')
    ORDER BY hora_inicio
  LOOP
    -- Solo las franjas futuras: las pasadas son histórico y además
    -- prevent_cancel_active_booking impide tocarlas.
    UPDATE reservas
    SET estado = 'cancelada'
    WHERE espacio_id = v_row.espacio_id
      AND usuario_id = v_row.usuario_id
      AND estado = 'confirmada'
      AND (fecha > CURRENT_DATE OR (fecha = CURRENT_DATE AND hora_inicio > CURRENT_TIME))
      AND fecha BETWEEN v_row.fecha_inicio AND v_row.fecha_fin
      AND hora_inicio = v_row.hora_inicio
      AND hora_fin = v_row.hora_fin
      AND EXTRACT(DOW FROM fecha) = ANY(v_row.dias_semana)
      AND (COALESCE(v_row.semana_altas, false) = false
           OR ((fecha - v_row.fecha_inicio) / 7) % 2 = 0);

    UPDATE reservas_recurrentes SET estado = 'cancelada' WHERE id = v_row.id;
  END LOOP;

  PERFORM set_config('app.suppress_reserva_estado', '0', true);
  PERFORM set_config('app.suppress_recurrente_estado', '0', true);

  v_payload := public.payload_bloque_recurrente(v_grupo, 'cancelada');

  IF v_payload IS NOT NULL THEN
    SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
    IF v_url IS NOT NULL AND v_url <> '' THEN
      SELECT net.http_post(
        url := v_url,
        body := v_payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      ) INTO v_req_id;
    END IF;
  END IF;

  RETURN QUERY SELECT v_grupo, NULL::TEXT;
END;
$$;

-- =============================================================
-- 11) crear_reservas_recurrentes_multi — confirmación inmediata
--     con UN solo correo
-- =============================================================
-- Redefine la versión de la 011 (así el fix aparezca tanto si la 011
-- está pendiente como si ya se hubiera ejecutado).
--
-- La FASE 3 hacía un UPDATE por franja: cada uno disparaba
-- trg_notify_recurrente_estado y el usuario recibía N correos de
-- "Bloque recurrente confirmado". Ahora se suprimen los N y se envía
-- UN único correo agregado con todas las franjas.
-- =============================================================
CREATE OR REPLACE FUNCTION public.crear_reservas_recurrentes_multi(
  p_espacio_id UUID,
  p_usuario_id UUID,
  p_dias_semana INT[],
  p_slots JSONB,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_titulo TEXT DEFAULT '',
  p_estado_pago TEXT DEFAULT 'pendiente',
  p_semana_altas BOOLEAN DEFAULT false
)
RETURNS TABLE(recurrente_ids UUID[], error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_own_id UUID := auth.uid();
  v_user_id UUID;
  v_es_admin BOOLEAN;
  v_espacio RECORD;
  v_slot JSONB;
  v_hora_inicio TIME;
  v_hora_fin TIME;
  v_id UUID;
  v_ids UUID[] := ARRAY[]::UUID[];
  v_grupo UUID;
  v_check TEXT;
  v_conflicts TEXT[] := ARRAY[]::TEXT[];
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
  v_dia_nombre TEXT;
  v_dow INT;
  v_url TEXT;
  v_payload JSONB;
  v_req_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM perfiles WHERE id = v_own_id AND baneado) THEN
    RETURN QUERY SELECT NULL::UUID[], 'Usuario baneado'::TEXT;
    RETURN;
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = p_espacio_id AND activo = true;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID[], 'Espacio no encontrado o inactivo'::TEXT;
    RETURN;
  END IF;

  IF es_admin(v_own_id) THEN
    v_es_admin := true;
    v_user_id := p_usuario_id;
  ELSE
    v_es_admin := false;
    v_user_id := v_own_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = v_user_id) THEN
    RETURN QUERY SELECT NULL::UUID[], 'Usuario no encontrado'::TEXT;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM espacio_roles WHERE espacio_id = p_espacio_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM espacio_roles er
      JOIN usuario_roles ur ON ur.rol_id = er.rol_id
      WHERE er.espacio_id = p_espacio_id AND ur.usuario_id = v_user_id
    ) THEN
      RETURN QUERY SELECT NULL::UUID[], 'El usuario no tiene el rol necesario para reservar este espacio'::TEXT;
      RETURN;
    END IF;
  END IF;

  -- ── FASE 1: Comprobar disponibilidad de TODAS las franjas ──
  IF v_espacio.tipo <> 'fianza' THEN
    FOR v_slot IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
      v_hora_inicio := (v_slot->>'start')::TIME;
      v_hora_fin := (v_slot->>'end')::TIME;

      v_fecha := p_fecha_inicio;
      WHILE v_fecha <= p_fecha_fin LOOP
        IF EXTRACT(DOW FROM v_fecha) = ANY(p_dias_semana) THEN
          IF p_semana_altas THEN
            v_semana_diff := (v_fecha - p_fecha_inicio) / 7;
            IF v_semana_diff % 2 != 0 THEN
              v_fecha := v_fecha + interval '1 day';
              CONTINUE;
            END IF;
          END IF;

          SELECT COUNT(*) INTO v_count
          FROM reservas
          WHERE espacio_id = p_espacio_id
            AND fecha = v_fecha
            AND hora_inicio = v_hora_inicio
            AND hora_fin = v_hora_fin
            AND (estado = 'confirmada'
                 OR (estado = 'pendiente' AND (expires_at IS NULL OR expires_at > now())));

          IF v_count >= v_espacio.num_reservas_disponibles THEN
            v_dow := EXTRACT(DOW FROM v_fecha)::INT;
            v_dia_nombre := CASE v_dow
              WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
              WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
              WHEN 6 THEN 'sábado' END;
            v_conflicts := array_append(v_conflicts,
              format('%s (%s) %s–%s',
                to_char(v_fecha, 'DD/MM/YYYY'),
                v_dia_nombre,
                to_char(v_hora_inicio, 'HH24:MI'),
                to_char(v_hora_fin, 'HH24:MI')));
          END IF;
        END IF;
        v_fecha := v_fecha + interval '1 day';
      END LOOP;
    END LOOP;

    IF array_length(v_conflicts, 1) > 0 THEN
      IF array_length(v_conflicts, 1) = 1 THEN
        RETURN QUERY SELECT NULL::UUID[], format('Franja ocupada: %s', v_conflicts[1])::TEXT;
      ELSE
        RETURN QUERY SELECT NULL::UUID[], format('Franjas ocupadas (%s): %s',
          array_length(v_conflicts, 1),
          array_to_string(v_conflicts, ' · '))::TEXT;
      END IF;
      RETURN;
    END IF;
  END IF;

  -- ── FASE 2: Crear todas las franjas con emails suprimidos ──
  PERFORM set_config('app.suppress_recurrente_solicitud', '1', true);

  FOR v_slot IN SELECT * FROM jsonb_array_elements(p_slots) LOOP
    v_hora_inicio := (v_slot->>'start')::TIME;
    v_hora_fin := (v_slot->>'end')::TIME;

    INSERT INTO reservas_recurrentes (espacio_id, usuario_id, dias_semana, hora_inicio, hora_fin, fecha_inicio, fecha_fin, estado, titulo, creada_por_admin, semana_altas)
    VALUES (p_espacio_id, v_user_id, p_dias_semana, v_hora_inicio, v_hora_fin, p_fecha_inicio, p_fecha_fin, 'pendiente', COALESCE(p_titulo, ''), v_es_admin, p_semana_altas)
    RETURNING id INTO v_id;

    v_ids := array_append(v_ids, v_id);
  END LOOP;

  PERFORM set_config('app.suppress_recurrente_solicitud', '0', true);

  -- ── FASE 3: Confirmación inmediata si corresponde (admin) ──
  --     UNA sola notificación para todo el bloque.
  IF v_es_admin AND (v_espacio.es_gratuito OR v_espacio.tipo = 'fianza' OR p_estado_pago = 'pagado') THEN
    PERFORM set_config('app.suppress_recurrente_estado', '1', true);

    FOR i IN 1..array_length(v_ids, 1) LOOP
      v_check := public.materializar_recurrente(v_ids[i]);
      IF v_check IS NOT NULL THEN
        PERFORM set_config('app.suppress_recurrente_estado', '0', true);
        -- Rollback: eliminar todas las creadas
        FOR j IN 1..array_length(v_ids, 1) LOOP
          DELETE FROM reservas_recurrentes WHERE id = v_ids[j];
        END LOOP;
        RETURN QUERY SELECT NULL::UUID[], v_check::TEXT;
        RETURN;
      END IF;
      UPDATE reservas_recurrentes SET estado = 'confirmada' WHERE id = v_ids[i];
    END LOOP;

    PERFORM set_config('app.suppress_recurrente_estado', '0', true);

    -- UN correo agregado con todas las franjas
    SELECT grupo_id INTO v_grupo FROM reservas_recurrentes WHERE id = v_ids[1];
    v_payload := public.payload_bloque_recurrente(COALESCE(v_grupo, v_ids[1]), 'confirmada');

    IF v_payload IS NOT NULL THEN
      SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
      IF v_url IS NOT NULL AND v_url <> '' THEN
        SELECT net.http_post(
          url := v_url,
          body := v_payload,
          headers := jsonb_build_object('Content-Type', 'application/json')
        ) INTO v_req_id;
      END IF;
    END IF;
  END IF;

  -- ── FASE 4: Enviar UN SOLO correo agregado ──
  IF NOT v_es_admin THEN
    SELECT valor INTO v_url FROM configuracion WHERE clave = 'notif_function_url';
    IF v_url IS NOT NULL AND v_url <> '' THEN
      v_payload := jsonb_build_object(
        'tipo', 'solicitud',
        'user_email', (SELECT email FROM perfiles WHERE id = v_user_id),
        'user_name', (SELECT nombre FROM perfiles WHERE id = v_user_id),
        'espacio', (SELECT nombre FROM espacios WHERE id = p_espacio_id),
        'tipo_solicitud', 'recurrente',
        'titulo', NULLIF(p_titulo, ''),
        'dias_semana', p_dias_semana,
        'hora_inicio', to_char(((p_slots->0->>'start')::TIME), 'HH24:MI'),
        'hora_fin', to_char(((p_slots->0->>'end')::TIME), 'HH24:MI'),
        'franjas', p_slots,
        'fecha_inicio', p_fecha_inicio::text,
        'fecha_fin', p_fecha_fin::text,
        'semana_altas', p_semana_altas
      );

      SELECT net.http_post(
        url := v_url,
        body := v_payload,
        headers := jsonb_build_object('Content-Type', 'application/json')
      ) INTO v_req_id;
    END IF;
  END IF;

  RETURN QUERY SELECT v_ids, NULL::TEXT;
END;
$$;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 013_pago_sin_caducidad.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 013 — Reservas de pago sin caducidad
-- =================================================------------
-- Problema: reservar_espacio ponía expires_at = now() + interval
-- '10 minutes' en toda reserva de pago hecha por un usuario, y el
-- barrido interno (estado = 'pendiente' AND expires_at < now()) las
-- pasaba a cancelada/expirada en la siguiente llamada de CUALQUIER
-- usuario. El pago real tarda días, no 10 minutos.
--
-- Solución: expires_at = NULL. La solicitud vive hasta que un
-- administrador la acepte o la rechace.
--
-- Consecuencias (aceptadas):
--   * El chequeo de disponibilidad sólo cuenta pendientes con
--     expires_at > now() (005:216), así que una solicitud de pago ya
--     NO bloquea la franja para otros usuarios mientras espera.
--   * El chequeo de duplicado del MISMO usuario usa
--     (expires_at IS NULL OR expires_at > now()) (005:181), así que
--     sigue evitando que el mismo usuario envíe dos veces la misma
--     franja.
--   * El barrido interno queda sin efecto (no hay pendientes con
--     expires_at). No se elimina por si alguna otra vuelve a ponerlo.
--   * prevent_self_payment_update (002:844) deja a los usuarios sin
--     poder marcar el pago ellos mismos: no existe ese flujo en la
--     interfaz (sólo el administrador cambia estado_pago).
-- =============================================================

-- 1) La columna deja de poner caducidad por defecto Y admite NULL.
--    001 la creó "NOT NULL DEFAULT now() + interval '10 minutos'".
--    Sin el DROP NOT NULL, el INSERT de reservar_espacio (que pone NULL)
--    falla siempre con:
--      null value in column "expires_at" of relation "reservas"
--      violates not-null constraint
--    (detectado probando la Ruta B contra Supabase self-hosted).
ALTER TABLE reservas ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE reservas ALTER COLUMN expires_at SET DEFAULT NULL;

-- 2) Las solicitudes de pago pendientes existentes pierden su caducidad
UPDATE reservas
SET expires_at = NULL
WHERE estado = 'pendiente'
  AND expires_at IS NOT NULL;

-- 3) reservar_espacio deja de calcular expires_at (única función que lo hacía)
--    Copia literal de 005:96-255 con el CASE de expires_at sustituido por NULL.
CREATE OR REPLACE FUNCTION public.reservar_espacio(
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
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_target_id UUID;
  v_espa RECORD;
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

  SELECT * INTO v_espa FROM espacios WHERE id = p_espacio_id AND activo = true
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
  IF v_dias_antelacion > 0 AND NOT es_admin(v_caller_id) AND p_fecha < CURRENT_DATE + v_dias_antelacion AND v_espa.tipo <> 'fianza' THEN
    RETURN QUERY SELECT NULL::UUID,
      CASE WHEN v_dias_antelacion = 1 THEN 'Debes reservar con al menos 1 día de antelación'
      ELSE format('Debes reservar con al menos %s días de antelación', v_dias_antelacion) END::TEXT;
    RETURN;
  END IF;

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

  IF v_espa.tipo = 'fianza' THEN
    IF EXISTS (
      SELECT 1 FROM reservas
      WHERE espacio_id = p_espacio_id
        AND usuario_id = v_target_id
        AND estado = 'confirmada'
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'Ya tienes acceso a este espacio.'::TEXT;
      RETURN;
    END IF;
    IF EXISTS (
      SELECT 1 FROM reservas
      WHERE espacio_id = p_espacio_id
        AND usuario_id = v_target_id
        AND estado = 'pendiente'
    ) THEN
      RETURN QUERY SELECT NULL::UUID, 'Ya tienes una solicitud pendiente para este espacio. Espera a que un administrador la acepte o la rechace.'::TEXT;
      RETURN;
    END IF;
  END IF;

  IF v_espa.tipo <> 'fianza' THEN
    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = p_espacio_id
      AND fecha = p_fecha
      AND hora_inicio = p_hora_inicio
      AND hora_fin = p_hora_fin
      AND (estado = 'confirmada' OR (estado = 'pendiente' AND expires_at > now()));

    IF v_count >= v_espa.num_reservas_disponibles THEN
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
      estado_pago, estado, es_gratuito, creada_por_admin, expires_at, titulo
  )
  VALUES (
      p_espacio_id, v_target_id, p_fecha, p_hora_inicio, p_hora_fin,
      v_final_estado_pago, v_final_estado, p_es_gratuito, es_admin(v_caller_id),
      NULL,
      COALESCE(p_titulo, '')
  )
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, NULL::TEXT;
END;
$$;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 014_indices_reservas.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 014 — Índices para las consultas paginadas de reservas
-- =============================================================
-- El front ya no pide la tabla entera: pide la semana visible, las
-- pendientes, el historial de un usuario y el historial de un espacio.
-- Estos índices cubren esas cuatro consultas:
--
--   * estado + fecha  -> Solicitudes (estado='pendiente' ORDER BY fecha DESC)
--   * usuario + fecha  -> "Mis reservas" (historial del usuario)
--   * espacio + fecha  -> historial de un espacio (ya existe en 001)
-- =============================================================

CREATE INDEX IF NOT EXISTS idx_reservas_estado_fecha
  ON reservas(estado, fecha);

CREATE INDEX IF NOT EXISTS idx_reservas_usuario_fecha
  ON reservas(usuario_id, fecha);


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 015_expira_null.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 015 — expires_at admite NULL (arreglo de 013 para BDs existentes)
-- =============================================================
-- 013 hizo que reservar_espacio insertara expires_at = NULL y puso
-- DEFAULT NULL en la columna, pero NO quitó el NOT NULL que le puso
-- el 001:
--
--     expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '10 minutos')
--
-- Consecuencia en toda BD montada con 001→014: crear una reserva
-- falla SIEMPRE con
--
--     null value in column "expires_at" of relation "reservas"
--     violates not-null constraint
--
-- (Error detectado en vivo probando la Ruta B contra Supabase
--  self-hosted: la reserva no llegaba a insertarse.)
--
-- Esta migración es idempotente: si la columna ya admite NULL no
-- cambia nada, así que sirve tanto para arreglar una BD existente
-- como para acompañar a las nuevas.
-- =============================================================

ALTER TABLE reservas ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE reservas ALTER COLUMN expires_at SET DEFAULT NULL;


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 016_bloqueo_escalada_privilegios.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 016 — Cierre de dos huecos de escalada de privilegios
-- =============================================================
-- Detectado en el análisis del repositorio (sólo lectura de código):
--
--  1) RESERVAS — un usuario no administrador podía pasar su propia
--     reserva a 'confirmada' con un UPDATE directo por PostgREST.
--     * La política `reservas_cancel` (001:250 / 002:873) permite al
--       dueño UPDATE de CUALQUIER columna de su fila.
--     * `trg_prevent_cancel_active` (002:467) sólo bloquea cancelar
--       una reserva ya empezada.
--     * `trg_prevent_self_payment_update` (002:828) sólo protege
--       `estado_pago` y `es_gratuito`, no `estado`.
--     * `trg_bloquear_confirmacion_sin_aforo` (006:20) sólo cuenta
--       aforo, no quién confirma.
--     Y con la RLS de INSERT (001:242, sólo mira `usuario_id`) podía
--     además INSERTAR la reserva ya confirmada.
--
--  2) PERFILES — el propio usuario podía editar su fila sin
--     restricción de columnas (`perfiles_update_own`, 001:160) y, sin
--     ningún trigger sobre `perfiles`, cambiar `baneado`,
--     `canc_max_por_mes`, `canc_usadas_mes` o `canc_mes` para
--     desbaneirse y esquivar el límite de cancelaciones mensuales
--     (002:310-323).
--
-- CÓMO SE DISTINGUE UNA ESCRITURA INTERNA DE UNA ESCRITURA DIRECTA
-- sin tocar NINGUNA función RPC:
--
--   current_user = 'authenticated'  → petición directa de la API
--                                      (PostgREST con JWT de usuario).
--   cualquier otro rol              → SECURITY DEFINER
--                                      (reservar_espacio, cancelar_reserva,
--                                      materializar_recurrente,
--                                      confirmar_recurrente_grupo,
--                                      banear_usuario, set_cancelaciones_max...),
--                                      service_role (seed) o consola SQL.
--
-- IMPORTANTE: las funciones de este disparador son SECURITY INVOKER (el
-- comportamiento por defecto) A PROPÓSITO. Si fueran SECURITY DEFINER,
-- `current_user` cambiaría al entrar en la función y la comprobación no
-- serviría de nada. `es_admin()` sí es SECURITY DEFINER, así que lee los
-- roles sin problemas de RLS.
--
-- Idempotente: se puede ejecutar tantas veces como se quiera.
-- =============================================================

-- =============================================================
-- 1) RESERVAS — nadie que no sea administrador las confirma
-- =============================================================

CREATE OR REPLACE FUNCTION public.bloquear_autoconfirmacion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Escritura interna (RPC SECURITY DEFINER, service_role, consola SQL):
  -- la dejan pasar tal cual. Es lo que mantiene en marcha
  -- reservar_espacio / materializar_recurrente / el seed de pruebas.
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  -- El administrador confirma desde su panel
  -- (useBookings.confirmFreeBooking / confirmPaidBooking / confirmBooking).
  IF es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Usuario normal: ni insertarla ya confirmada...
  IF TG_OP = 'INSERT' AND NEW.estado = 'confirmada' THEN
    RAISE EXCEPTION 'Solo un administrador puede crear una reserva confirmada';
  END IF;

  -- ...ni pasarla a confirmada después.
  IF TG_OP = 'UPDATE'
     AND NEW.estado = 'confirmada'
     AND OLD.estado IS DISTINCT FROM 'confirmada' THEN
    RAISE EXCEPTION 'Solo un administrador puede confirmar una reserva';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bloquear_autoconfirmacion ON reservas;
CREATE TRIGGER trg_bloquear_autoconfirmacion
  BEFORE INSERT OR UPDATE ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.bloquear_autoconfirmacion();

-- =============================================================
-- 2) PERFILES — baneado y cancelaciones sólo las toca un admin
-- =============================================================

CREATE OR REPLACE FUNCTION public.bloquear_perfil_sensible()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Escritura interna: cancelar_reserva (SECURITY DEFINER) actualiza
  -- canc_usadas_mes / canc_mes, el seed usa service_role y
  -- banear_usuario / set_cancelaciones_max son SECURITY DEFINER.
  -- Ninguna de ellas pasa por aquí con rol 'authenticated'.
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  -- El administrador sí puede banear y fijar el límite
  -- (useAuth.banUser/unbanUser, App.handleUpdateCancelaciones).
  IF es_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.baneado IS DISTINCT FROM OLD.baneado
     OR NEW.canc_max_por_mes IS DISTINCT FROM OLD.canc_max_por_mes
     OR NEW.canc_usadas_mes IS DISTINCT FROM OLD.canc_usadas_mes
     OR NEW.canc_mes IS DISTINCT FROM OLD.canc_mes THEN
    RAISE EXCEPTION 'Solo los administradores pueden cambiar el baneo ni el límite de cancelaciones';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bloquear_perfil_sensible ON perfiles;
CREATE TRIGGER trg_bloquear_perfil_sensible
  BEFORE UPDATE ON perfiles
  FOR EACH ROW
  EXECUTE FUNCTION public.bloquear_perfil_sensible();

-- =============================================================
-- VERIFICACIÓN
-- SELECT tgname FROM pg_trigger WHERE tgname IN
--   ('trg_bloquear_autoconfirmacion', 'trg_bloquear_perfil_sensible');
-- =============================================================


-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 
-- MIGRACIÓN: 017_atomicidad_aforo_horario.sql
-- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- -- 

-- =============================================================
-- 017 — Atomicidad, bloqueo del espacio, updated_at y horario
-- =============================================================
-- Cuatro objetivos (análisis previo del repositorio, sólo lectura):
--
--  1) Toda CREACIÓN o CONFIRMACIÓN de reserva (también las
--     recurrentes) bloquea la fila del espacio con
--     `SELECT ... FOR UPDATE` y comprueba el aforo en la MISMA
--     transacción.
--     * `reservar_espacio` ya lo hacía (013:83-84 bloquea y
--       013:159-172 comprueba el aforo dentro de la misma función).
--     * `materializar_recurrente` NO: leía el espacio sin bloquear
--       (010:39) y comprobaba el aforo antes de insertar, así que dos
--       confirmaciones simultáneas podían colar la misma franja.
--     * El UPDATE directo del administrador (confirmFreeBooking /
--       confirmPaidBooking) sólo pasaba por el trigger de la 006,
--       que leía `espacios` SIN bloquear.
--     Solución: bloqueo en `materializar_recurrente` + bloqueo y
--     re-conteo del aforo en un nuevo trigger BEFORE INSERT de
--     `reservas`, que es por donde pasa cualquier inserción.
--
--  2) Bloques recurrentes duplicados:
--     * `materializar_recurrente` bloquea la fila del bloque y sólo
--       materializa filas en estado 'pendiente': dos confirmaciones
--       simultáneas del mismo bloque no crean reservas dos veces.
--     * Un trigger BEFORE INSERT sobre `reservas_recurrentes` rechaza
--       crear dos veces el mismo bloque (mismo espacio, usuario,
--       días, franja y período) mientras siga pendiente o confirmado.
--
--  3) Guardado atómico de espacio+horarios+roles y de roles de
--     usuario mediante dos RPC nuevas (`guardar_espacio`,
--     `actualizar_roles_usuario`), que sustituyen en el frontend los
--     DELETE+INSERT manuales que se podían quedar a medias.
--     `espacios` gana la columna `updated_at` (+ trigger que la
--     refresca) y `guardar_espacio` la compara con la que trae el
--     formulario para detectar ediciones simultáneas.
--
--  4) Validación en servidor de que la franja está en horario
--     (antes sólo la hacía la interfaz, que monta las franjas a
--     partir de `espacio_horario`). Excepción: los espacios de
--     FIANZA, que se piden a 00:00–23:59 desde la propia interfaz
--     (UserSpaceCalendarPage:156) y no tienen franja horaria.
--
-- No se modifica NINGUNA RPC existente salvo `materializar_recurrente`
-- (se redefine con los mismos cálculos + bloqueos). `reservar_espacio`,
-- `cancelar_reserva` y las de bloque recurrente quedan intactas.
--
-- Idempotente: se puede ejecutar tantas veces como se quiera.
-- =============================================================

-- =============================================================
-- 1) espacios.updated_at — detección de ediciones simultáneas
-- =============================================================

ALTER TABLE espacios ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.espacios_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_espacios_updated_at ON espacios;
CREATE TRIGGER trg_espacios_updated_at
  BEFORE UPDATE ON espacios
  FOR EACH ROW
  EXECUTE FUNCTION public.espacios_touch_updated_at();

-- =============================================================
-- 2) Helpers de horario
-- =============================================================

-- Devuelve NULL si la franja está dentro del horario de apertura del
-- espacio en esa fecha, o un mensaje explicando por qué no lo está.
CREATE OR REPLACE FUNCTION public.franja_en_horario(
  p_espacio_id UUID,
  p_fecha DATE,
  p_inicio TIME,
  p_fin TIME
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipo TEXT;
  v_n INT;
  v_ok INT;
BEGIN
  SELECT tipo INTO v_tipo FROM espacios WHERE id = p_espacio_id;
  IF NOT FOUND THEN
    RETURN 'Espacio no encontrado';
  END IF;

  -- La fianza no se reserva por franja (00:00–23:59), no aplica.
  IF v_tipo = 'fianza' THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*) INTO v_n FROM espacio_horario WHERE espacio_id = p_espacio_id;
  IF v_n = 0 THEN
    RETURN 'Este espacio no tiene horario de apertura configurado';
  END IF;

  SELECT COUNT(*) INTO v_ok
  FROM espacio_horario
  WHERE espacio_id = p_espacio_id
    AND dia_semana = EXTRACT(DOW FROM p_fecha)::INT
    AND hora_inicio <= p_inicio
    AND hora_fin >= p_fin;

  IF v_ok = 0 THEN
    RETURN format('La franja %s–%s no está dentro del horario de apertura del %s',
      to_char(p_inicio, 'HH24:MI'),
      to_char(p_fin, 'HH24:MI'),
      to_char(p_fecha, 'DD/MM/YYYY'));
  END IF;

  RETURN NULL;
END;
$$;

-- Igual, pero para TODAS las fechas de un rango que caen en los días
-- seleccionados (teniendo en cuenta el alternado de semanas pares).
CREATE OR REPLACE FUNCTION public.rango_en_horario(
  p_espacio_id UUID,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_dias INT[],
  p_inicio TIME,
  p_fin TIME,
  p_semana_altas BOOLEAN
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipo TEXT;
  v_n INT;
  v_bad INT;
  v_fecha DATE;
BEGIN
  SELECT tipo INTO v_tipo FROM espacios WHERE id = p_espacio_id;
  IF NOT FOUND THEN
    RETURN 'Espacio no encontrado';
  END IF;

  IF v_tipo = 'fianza' THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*) INTO v_n FROM espacio_horario WHERE espacio_id = p_espacio_id;
  IF v_n = 0 THEN
    RETURN 'Este espacio no tiene horario de apertura configurado';
  END IF;

  SELECT MIN(g.d)::date, COUNT(*) INTO v_fecha, v_bad
  FROM generate_series(p_fecha_inicio, p_fecha_fin, interval '1 day') AS g(d)
  WHERE EXTRACT(DOW FROM g.d)::INT = ANY (p_dias)
    AND (NOT COALESCE(p_semana_altas, false) OR ((g.d::date - p_fecha_inicio) / 7) % 2 = 0)
    AND NOT EXISTS (
      SELECT 1
      FROM espacio_horario h
      WHERE h.espacio_id = p_espacio_id
        AND h.dia_semana = EXTRACT(DOW FROM g.d)::INT
        AND h.hora_inicio <= p_inicio
        AND h.hora_fin >= p_fin
    );

  IF v_bad > 0 THEN
    RETURN format('La franja %s–%s no está dentro del horario de apertura del %s',
      to_char(p_inicio, 'HH24:MI'),
      to_char(p_fin, 'HH24:MI'),
      to_char(v_fecha, 'DD/MM/YYYY'));
  END IF;

  RETURN NULL;
END;
$$;

-- =============================================================
-- 3) reservas — BEFORE INSERT: bloquea el espacio, comprueba el
--    aforo y valida la franja en la misma transacción
-- =============================================================
-- Por aquí pasa TODA inserción de reserva: `reservar_espacio`,
-- `materializar_recurrente` y también un INSERT directo por
-- PostgREST (la RLS de INSERT sólo mira `usuario_id`, 001:242).
--
-- El orden de bloqueo es siempre: espacios → reservas (el mismo que
-- usan `reservar_espacio` y el trigger BEFORE UPDATE de la 006), así
-- que no se introducen ciclos de interbloqueo nuevos.
--
-- La materialización de bloques recurrentes antiguos queda exenta de
-- la validación de horario mediante el GUC `app.recurring_confirm`,
-- que sólo pone `materializar_recurrente` (010:44): esos bloques ya
-- se validaron al crearse y un cambio posterior del horario del
-- espacio no debería dejarlos sin confirmar.
-- =============================================================

CREATE OR REPLACE FUNCTION public.reserva_bloqueo_aforo_horario()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tipo TEXT;
  v_cap INT;
  v_count INT;
  v_msg TEXT;
BEGIN
  -- 1) Bloquear el espacio: toda creación serializa sobre su fila.
  SELECT tipo, num_reservas_disponibles INTO v_tipo, v_cap
  FROM espacios
  WHERE id = NEW.espacio_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Espacio no encontrado';
  END IF;

  -- 2) Aforo de la franja en la MISMA transacción que el bloqueo.
  --    Sólo cuenta lo confirmado: una solicitud pendiente no ocupa
  --    franja (mismo criterio que 006:45-56 y 013:159-172).
  IF NEW.estado = 'confirmada' AND v_tipo <> 'fianza' THEN
    v_cap := COALESCE(v_cap, 1);

    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = NEW.espacio_id
      AND fecha = NEW.fecha
      AND hora_inicio = NEW.hora_inicio
      AND hora_fin = NEW.hora_fin
      AND estado = 'confirmada';

    IF v_count >= v_cap THEN
      RAISE EXCEPTION 'Sin disponibilidad para esta franja';
    END IF;
  END IF;

  -- 3) La franja tiene que estar dentro del horario de apertura.
  IF COALESCE(current_setting('app.recurring_confirm', true), '') <> '1' THEN
    v_msg := public.franja_en_horario(NEW.espacio_id, NEW.fecha, NEW.hora_inicio, NEW.hora_fin);
    IF v_msg IS NOT NULL THEN
      RAISE EXCEPTION '%', v_msg;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reserva_bloqueo_aforo_horario ON reservas;
CREATE TRIGGER trg_reserva_bloqueo_aforo_horario
  BEFORE INSERT ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.reserva_bloqueo_aforo_horario();

-- =============================================================
-- 3b) reservas — BEFORE UPDATE: la confirmación directa del
--     administrador también bloquea el espacio
-- =============================================================
-- Redefinición de la 006:20-61 con UN solo cambio: el bloqueo
-- `SELECT ... FOR UPDATE`. Sin él, dos UPDATE simultáneos a
-- 'confirmada' en la misma franja leen el aforo a la vez y las dos
-- se colaban (la carrera que el propio 006:4-7 describe). El orden
-- de bloqueo sigue siendo espacios → reservas, igual que en el resto
-- de caminos, así que no se crean ciclos de interbloqueo.
-- =============================================================

CREATE OR REPLACE FUNCTION public.bloquear_confirmacion_sin_aforo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_capacity INT;
  v_count INT;
  v_es_fianza TEXT;
BEGIN
  -- Solo interesa cuando una reserva pasa a 'confirmada'
  IF NEW.estado = 'confirmada' AND OLD.estado IS DISTINCT FROM 'confirmada' THEN
    -- 017: bloquear la fila del espacio mientras se comprueba el aforo
    SELECT num_reservas_disponibles, tipo INTO v_capacity, v_es_fianza
    FROM espacios
    WHERE id = NEW.espacio_id
    FOR UPDATE;

    -- Las fianzas no comparten franja: mismo criterio que reservar_espacio
    IF v_es_fianza = 'fianza' THEN
      RETURN NEW;
    END IF;

    IF v_capacity IS NULL THEN
      v_capacity := 1;
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = NEW.espacio_id
      AND fecha = NEW.fecha
      AND hora_inicio = NEW.hora_inicio
      AND hora_fin = NEW.hora_fin
      AND estado = 'confirmada'
      AND id <> NEW.id;

    IF v_count >= v_capacity THEN
      RAISE EXCEPTION 'Sin disponibilidad para esta franja';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- =============================================================
-- 4) reservas_recurrentes — BEFORE INSERT: horario de cada fecha y
--    bloque duplicado
-- =============================================================

CREATE OR REPLACE FUNCTION public.recurrente_bloqueo_insercion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_msg TEXT;
  v_n INT;
BEGIN
  -- 017: bloquear el espacio ANTES de comprobar si el bloque ya
  -- existe. Dos peticiones idénticas simultáneas se serializan aquí:
  -- la segunda ve la fila que acaba de crear la primera y falla.
  PERFORM 1 FROM espacios WHERE id = NEW.espacio_id FOR UPDATE;

  -- 1) Todas las fechas seleccionadas tienen que caer en horario.
  v_msg := public.rango_en_horario(
    NEW.espacio_id, NEW.fecha_inicio, NEW.fecha_fin,
    NEW.dias_semana, NEW.hora_inicio, NEW.hora_fin,
    COALESCE(NEW.semana_altas, false)
  );
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION '%', v_msg;
  END IF;

  -- 2) Mismo espacio + usuario + días + franja + período, todavía
  --    pendiente o confirmado → no se crea dos veces.
  --    `@> ... @>` compara conjuntos (el orden de los días da igual).
  --    Un bloque rechazado o cancelado sí se puede volver a pedir.
  SELECT COUNT(*) INTO v_n
  FROM reservas_recurrentes
  WHERE espacio_id = NEW.espacio_id
    AND usuario_id = NEW.usuario_id
    AND hora_inicio = NEW.hora_inicio
    AND hora_fin = NEW.hora_fin
    AND fecha_inicio = NEW.fecha_inicio
    AND fecha_fin = NEW.fecha_fin
    AND COALESCE(semana_altas, false) = COALESCE(NEW.semana_altas, false)
    AND estado IN ('pendiente', 'confirmada')
    AND dias_semana @> NEW.dias_semana
    AND NEW.dias_semana @> dias_semana;

  IF v_n > 0 THEN
    RAISE EXCEPTION 'Ya existe una solicitud recurrente con estas franjas y fechas';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recurrente_bloqueo_insercion ON reservas_recurrentes;
CREATE TRIGGER trg_recurrente_bloqueo_insercion
  BEFORE INSERT ON reservas_recurrentes
  FOR EACH ROW
  EXECUTE FUNCTION public.recurrente_bloqueo_insercion();

-- =============================================================
-- 5) materializar_recurrente — bloquea la fila del bloque y el
--    espacio (copia de 010:18-117 con los dos bloqueos añadidos)
-- =============================================================
-- Cambios respecto de 010:
--   a) `SELECT ... FOR UPDATE` sobre la fila del bloque: dos
--      confirmaciones simultáneas del mismo bloque no pueden
--      materializarlo dos veces (la segunda espera y luego ve que ya
--      no está pendiente).
--   b) Sólo se materializa lo que sigue pendiente.
--   c) `SELECT ... FOR UPDATE` sobre el espacio: el cómputo de
--      aforo (010:58-66) y la inserción (010:106) ocurren con la
--      fila del espacio bloqueada, igual que reservar_espacio.
-- El resto (cálculo de conflictos, semana_altas, GUC de notificaciones)
-- es idéntico a 010.
-- =============================================================

CREATE OR REPLACE FUNCTION public.materializar_recurrente(p_recurrente_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_espacio RECORD;
  v_fecha DATE;
  v_count INT;
  v_semana_diff INT;
  v_conflicts TEXT[] := ARRAY[]::TEXT[];
  v_dia_nombre TEXT;
  v_dow INT;
BEGIN
  SELECT * INTO v_rec FROM reservas_recurrentes WHERE id = p_recurrente_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'Solicitud recurrente no encontrada';
  END IF;

  IF v_rec.estado <> 'pendiente' THEN
    RETURN 'Este bloque de reservas recurrentes ya fue procesado';
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = v_rec.espacio_id AND activo = true FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'El espacio no está disponible';
  END IF;

  PERFORM set_config('app.recurring_confirm', '1', true);

  -- Check de disponibilidad — recoge TODOS los conflictos
  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      IF v_rec.semana_altas THEN
        v_semana_diff := (v_fecha - v_rec.fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      SELECT COUNT(*) INTO v_count
      FROM reservas
      WHERE espacio_id = v_rec.espacio_id
        AND fecha = v_fecha
        AND hora_inicio = v_rec.hora_inicio
        AND hora_fin = v_rec.hora_fin
        AND estado = 'confirmada';

      IF v_count >= v_espacio.num_reservas_disponibles THEN
        v_dow := EXTRACT(DOW FROM v_fecha)::INT;
        v_dia_nombre := CASE v_dow
          WHEN 0 THEN 'domingo' WHEN 1 THEN 'lunes' WHEN 2 THEN 'martes'
          WHEN 3 THEN 'miércoles' WHEN 4 THEN 'jueves' WHEN 5 THEN 'viernes'
          WHEN 6 THEN 'sábado' END;
        v_conflicts := array_append(v_conflicts,
          format('%s (%s) %s–%s',
            to_char(v_fecha, 'DD/MM/YYYY'),
            v_dia_nombre,
            to_char(v_rec.hora_inicio, 'HH24:MI'),
            to_char(v_rec.hora_fin, 'HH24:MI')));
      END IF;
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  IF array_length(v_conflicts, 1) > 0 THEN
    PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);
    IF array_length(v_conflicts, 1) = 1 THEN
      RETURN format('Franja ocupada: %s', v_conflicts[1]);
    ELSE
      RETURN format('Franjas ocupadas (%s): %s',
        array_length(v_conflicts, 1),
        array_to_string(v_conflicts, ' · '));
    END IF;
  END IF;

  -- Inserción de reservas
  v_fecha := v_rec.fecha_inicio;
  WHILE v_fecha <= v_rec.fecha_fin LOOP
    IF EXTRACT(DOW FROM v_fecha) = ANY(v_rec.dias_semana) THEN
      IF v_rec.semana_altas THEN
        v_semana_diff := (v_fecha - v_rec.fecha_inicio) / 7;
        IF v_semana_diff % 2 != 0 THEN
          v_fecha := v_fecha + interval '1 day';
          CONTINUE;
        END IF;
      END IF;

      INSERT INTO reservas (espacio_id, usuario_id, fecha, hora_inicio, hora_fin, estado, estado_pago, es_gratuito, creada_por_admin, expires_at, titulo)
      VALUES (v_rec.espacio_id, v_rec.usuario_id, v_fecha, v_rec.hora_inicio, v_rec.hora_fin,
              'confirmada', 'pagado', COALESCE(v_espacio.es_gratuito, false), COALESCE(v_rec.creada_por_admin, false), NULL, COALESCE(v_rec.titulo, ''));
    END IF;
    v_fecha := v_fecha + interval '1 day';
  END LOOP;

  PERFORM pg_catalog.set_config('app.recurring_confirm', '0', true);

  RETURN NULL;
END;
$$;

-- =============================================================
-- 6) RPC atómica — guardar espacio + horarios + roles de una vez
-- =============================================================
-- Sustituye a `useSpaces.saveSpace`, que hacía INSERT/UPDATE del
-- espacio, DELETE+INSERT de horarios y DELETE+INSERT de roles en
-- PETICIONES SEPARADAS (useSpaces.ts:90-147) con reversiones
-- manuales: si fallaba a mitad, la base quedaba a medias.
--
-- `p_updated_at` es el valor que leyó el formulario. Si otro
-- administrador guardó entre medias, `espacios.updated_at` ya habrá
-- cambiado (trigger de la sección 1) y se devuelve un error en lugar
-- de pisar el cambio ajeno.
--
-- Devuelve (espacio, marca, error): el id guardado, su nuevo
-- updated_at y NULL si todo fue bien. Los nombres de salida van
-- renombrados a propósito (`espacio`/`marca`) para que no choquen con
-- columnas homónimas dentro del cuerpo de la función.
-- =============================================================

CREATE OR REPLACE FUNCTION public.guardar_espacio(
  p_espacio JSONB,
  p_espacio_id UUID,
  p_horarios JSONB,
  p_roles UUID[],
  p_updated_at TIMESTAMPTZ
)
RETURNS TABLE(espacio UUID, marca TIMESTAMPTZ, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_actual TIMESTAMPTZ;
  v_num INT;
  v_tipo TEXT;
  v_h JSONB;
  v_dia INT;
  v_hi TIME;
  v_hf TIME;
  v_r UUID;
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Solo los administradores pueden guardar espacios'::TEXT;
    RETURN;
  END IF;

  IF p_espacio IS NULL OR COALESCE(p_espacio->>'nombre', '') !~ '\S' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'El nombre del espacio es obligatorio'::TEXT;
    RETURN;
  END IF;

  v_num := COALESCE(NULLIF(p_espacio->>'num_reservas_disponibles', '')::INT, 1);
  IF v_num < 1 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Las reservas simultáneas deben ser mayor a 0'::TEXT;
    RETURN;
  END IF;

  v_tipo := COALESCE(NULLIF(p_espacio->>'tipo', ''), 'normal');
  IF v_tipo NOT IN ('normal', 'fianza') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Tipo de espacio no válido'::TEXT;
    RETURN;
  END IF;

  -- Validar horarios antes de tocar nada.
  FOR v_h IN SELECT * FROM jsonb_array_elements(COALESCE(p_horarios, '[]'::jsonb)) LOOP
    v_dia := (v_h->>'dia_semana')::INT;
    v_hi := (v_h->>'hora_inicio')::TIME;
    v_hf := (v_h->>'hora_fin')::TIME;

    IF v_dia IS NULL OR v_dia NOT BETWEEN 0 AND 6 OR v_hi IS NULL OR v_hf IS NULL THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Horario no válido: día entre 0 y 6 y horas requeridas'::TEXT;
      RETURN;
    END IF;

    IF v_hi >= v_hf THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, format('Horario no válido: %s–%s', to_char(v_hi, 'HH24:MI'), to_char(v_hf, 'HH24:MI'))::TEXT;
      RETURN;
    END IF;
  END LOOP;

  IF p_espacio_id IS NULL THEN
    -- ── Crear ──
    INSERT INTO espacios (
      nombre, descripcion, aforo_por_reserva, num_reservas_disponibles,
      precio_hora, es_gratuito, tipo, imagen_url, activo, oculto
    ) VALUES (
      p_espacio->>'nombre',
      COALESCE(p_espacio->>'descripcion', ''),
      NULLIF(p_espacio->>'aforo_por_reserva', '')::INT,
      v_num,
      COALESCE(NULLIF(p_espacio->>'precio_hora', '')::NUMERIC, 0),
      COALESCE((p_espacio->>'es_gratuito')::BOOLEAN, false),
      v_tipo,
      COALESCE(p_espacio->>'imagen_url', ''),
      COALESCE((p_espacio->>'activo')::BOOLEAN, true),
      COALESCE((p_espacio->>'oculto')::BOOLEAN, false)
    )
    RETURNING id, updated_at INTO v_id, v_actual;
  ELSE
    -- ── Editar: bloquear y comprobar que nadie lo ha editado antes ──
    SELECT updated_at INTO v_actual
    FROM espacios
    WHERE id = p_espacio_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Espacio no encontrado'::TEXT;
      RETURN;
    END IF;

    IF p_updated_at IS NOT NULL AND v_actual IS DISTINCT FROM p_updated_at THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ,
        'Este espacio ha sido modificado por otra persona mientras lo editabas. Recarga la página y vuelve a intentarlo.'::TEXT;
      RETURN;
    END IF;

    UPDATE espacios SET
      nombre = p_espacio->>'nombre',
      descripcion = COALESCE(p_espacio->>'descripcion', ''),
      aforo_por_reserva = NULLIF(p_espacio->>'aforo_por_reserva', '')::INT,
      num_reservas_disponibles = v_num,
      precio_hora = COALESCE(NULLIF(p_espacio->>'precio_hora', '')::NUMERIC, 0),
      es_gratuito = COALESCE((p_espacio->>'es_gratuito')::BOOLEAN, false),
      tipo = v_tipo,
      imagen_url = COALESCE(p_espacio->>'imagen_url', ''),
      activo = COALESCE((p_espacio->>'activo')::BOOLEAN, true),
      oculto = COALESCE((p_espacio->>'oculto')::BOOLEAN, false)
    WHERE id = p_espacio_id
    RETURNING id, updated_at INTO v_id, v_actual;
  END IF;

  -- ── Horarios: se reemplazan completos en la misma transacción ──
  DELETE FROM espacio_horario WHERE espacio_id = v_id;

  INSERT INTO espacio_horario (espacio_id, dia_semana, hora_inicio, hora_fin)
  SELECT
    v_id,
    (h->>'dia_semana')::INT,
    (h->>'hora_inicio')::TIME,
    (h->>'hora_fin')::TIME
  FROM jsonb_array_elements(COALESCE(p_horarios, '[]'::jsonb)) AS h;

  -- ── Roles "abiertos para": ídem ──
  DELETE FROM espacio_roles WHERE espacio_id = v_id;

  IF p_roles IS NOT NULL THEN
    FOR v_r IN SELECT unnest(p_roles) LOOP
      IF EXISTS (SELECT 1 FROM roles WHERE id = v_r) THEN
        INSERT INTO espacio_roles (espacio_id, rol_id)
        VALUES (v_id, v_r)
        ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  RETURN QUERY SELECT v_id, v_actual, NULL::TEXT;
END;
$$;

-- =============================================================
-- 7) RPC atómica — roles de un usuario
-- =============================================================
-- Sustituye a `useRoles.updateUserRoles`, que hacía SELECT + DELETE
-- + SELECT + INSERT en cuatro peticiones con "rollback" manual
-- (useRoles.ts:40-63): entre el DELETE y el INSERT, el usuario
-- quedaba temporalmente sin roles.
-- =============================================================

CREATE OR REPLACE FUNCTION public.actualizar_roles_usuario(
  p_usuario_id UUID,
  p_role_ids UUID[]
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol UUID;
  v_existentes INT;
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RETURN 'Solo los administradores pueden modificar roles de usuario';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = p_usuario_id) THEN
    RETURN 'Usuario no encontrado';
  END IF;

  IF p_role_ids IS NOT NULL THEN
    SELECT COUNT(*) INTO v_existentes
    FROM roles
    WHERE id = ANY (p_role_ids);

    IF v_existentes <> COALESCE(array_length(p_role_ids, 1), 0) THEN
      RETURN 'Alguno de los roles indicados no existe';
    END IF;
  END IF;

  -- Sustitución completa en una única transacción.
  DELETE FROM usuario_roles WHERE usuario_id = p_usuario_id;

  IF p_role_ids IS NOT NULL THEN
    FOREACH v_rol IN ARRAY p_role_ids LOOP
      INSERT INTO usuario_roles (usuario_id, rol_id)
      VALUES (p_usuario_id, v_rol)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$;

-- =============================================================
-- VERIFICACIÓN
-- SELECT tgname FROM pg_trigger
--  WHERE tgrelid = 'reservas'::regclass OR tgrelid = 'reservas_recurrentes'::regclass
--    OR tgrelid = 'espacios'::regclass;
-- SELECT proname FROM pg_proc WHERE proname IN
--  ('guardar_espacio','actualizar_roles_usuario','franja_en_horario',
--   'rango_en_horario','materializar_recurrente');
-- =============================================================
