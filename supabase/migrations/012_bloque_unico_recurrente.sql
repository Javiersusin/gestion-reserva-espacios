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

