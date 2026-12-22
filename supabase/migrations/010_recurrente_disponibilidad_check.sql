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
