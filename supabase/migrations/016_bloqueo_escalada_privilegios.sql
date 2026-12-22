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
