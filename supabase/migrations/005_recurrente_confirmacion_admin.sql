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