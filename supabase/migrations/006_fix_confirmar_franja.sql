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
