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