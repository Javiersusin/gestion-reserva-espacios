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
