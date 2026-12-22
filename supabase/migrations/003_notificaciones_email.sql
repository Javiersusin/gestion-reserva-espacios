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
