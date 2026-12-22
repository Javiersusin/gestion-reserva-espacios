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
