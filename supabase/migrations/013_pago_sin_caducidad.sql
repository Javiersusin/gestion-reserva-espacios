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
