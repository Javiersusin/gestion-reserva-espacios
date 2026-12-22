-- =============================================================
-- 017 — Atomicidad, bloqueo del espacio, updated_at y horario
-- =============================================================
-- Cuatro objetivos (análisis previo del repositorio, sólo lectura):
--
--  1) Toda CREACIÓN o CONFIRMACIÓN de reserva (también las
--     recurrentes) bloquea la fila del espacio con
--     `SELECT ... FOR UPDATE` y comprueba el aforo en la MISMA
--     transacción.
--     * `reservar_espacio` ya lo hacía (013:83-84 bloquea y
--       013:159-172 comprueba el aforo dentro de la misma función).
--     * `materializar_recurrente` NO: leía el espacio sin bloquear
--       (010:39) y comprobaba el aforo antes de insertar, así que dos
--       confirmaciones simultáneas podían colar la misma franja.
--     * El UPDATE directo del administrador (confirmFreeBooking /
--       confirmPaidBooking) sólo pasaba por el trigger de la 006,
--       que leía `espacios` SIN bloquear.
--     Solución: bloqueo en `materializar_recurrente` + bloqueo y
--     re-conteo del aforo en un nuevo trigger BEFORE INSERT de
--     `reservas`, que es por donde pasa cualquier inserción.
--
--  2) Bloques recurrentes duplicados:
--     * `materializar_recurrente` bloquea la fila del bloque y sólo
--       materializa filas en estado 'pendiente': dos confirmaciones
--       simultáneas del mismo bloque no crean reservas dos veces.
--     * Un trigger BEFORE INSERT sobre `reservas_recurrentes` rechaza
--       crear dos veces el mismo bloque (mismo espacio, usuario,
--       días, franja y período) mientras siga pendiente o confirmado.
--
--  3) Guardado atómico de espacio+horarios+roles y de roles de
--     usuario mediante dos RPC nuevas (`guardar_espacio`,
--     `actualizar_roles_usuario`), que sustituyen en el frontend los
--     DELETE+INSERT manuales que se podían quedar a medias.
--     `espacios` gana la columna `updated_at` (+ trigger que la
--     refresca) y `guardar_espacio` la compara con la que trae el
--     formulario para detectar ediciones simultáneas.
--
--  4) Validación en servidor de que la franja está en horario
--     (antes sólo la hacía la interfaz, que monta las franjas a
--     partir de `espacio_horario`). Excepción: los espacios de
--     FIANZA, que se piden a 00:00–23:59 desde la propia interfaz
--     (UserSpaceCalendarPage:156) y no tienen franja horaria.
--
-- No se modifica NINGUNA RPC existente salvo `materializar_recurrente`
-- (se redefine con los mismos cálculos + bloqueos). `reservar_espacio`,
-- `cancelar_reserva` y las de bloque recurrente quedan intactas.
--
-- Idempotente: se puede ejecutar tantas veces como se quiera.
-- =============================================================

-- =============================================================
-- 1) espacios.updated_at — detección de ediciones simultáneas
-- =============================================================

ALTER TABLE espacios ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.espacios_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_espacios_updated_at ON espacios;
CREATE TRIGGER trg_espacios_updated_at
  BEFORE UPDATE ON espacios
  FOR EACH ROW
  EXECUTE FUNCTION public.espacios_touch_updated_at();

-- =============================================================
-- 2) Helpers de horario
-- =============================================================

-- Devuelve NULL si la franja está dentro del horario de apertura del
-- espacio en esa fecha, o un mensaje explicando por qué no lo está.
CREATE OR REPLACE FUNCTION public.franja_en_horario(
  p_espacio_id UUID,
  p_fecha DATE,
  p_inicio TIME,
  p_fin TIME
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipo TEXT;
  v_n INT;
  v_ok INT;
BEGIN
  SELECT tipo INTO v_tipo FROM espacios WHERE id = p_espacio_id;
  IF NOT FOUND THEN
    RETURN 'Espacio no encontrado';
  END IF;

  -- La fianza no se reserva por franja (00:00–23:59), no aplica.
  IF v_tipo = 'fianza' THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*) INTO v_n FROM espacio_horario WHERE espacio_id = p_espacio_id;
  IF v_n = 0 THEN
    RETURN 'Este espacio no tiene horario de apertura configurado';
  END IF;

  SELECT COUNT(*) INTO v_ok
  FROM espacio_horario
  WHERE espacio_id = p_espacio_id
    AND dia_semana = EXTRACT(DOW FROM p_fecha)::INT
    AND hora_inicio <= p_inicio
    AND hora_fin >= p_fin;

  IF v_ok = 0 THEN
    RETURN format('La franja %s–%s no está dentro del horario de apertura del %s',
      to_char(p_inicio, 'HH24:MI'),
      to_char(p_fin, 'HH24:MI'),
      to_char(p_fecha, 'DD/MM/YYYY'));
  END IF;

  RETURN NULL;
END;
$$;

-- Igual, pero para TODAS las fechas de un rango que caen en los días
-- seleccionados (teniendo en cuenta el alternado de semanas pares).
CREATE OR REPLACE FUNCTION public.rango_en_horario(
  p_espacio_id UUID,
  p_fecha_inicio DATE,
  p_fecha_fin DATE,
  p_dias INT[],
  p_inicio TIME,
  p_fin TIME,
  p_semana_altas BOOLEAN
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipo TEXT;
  v_n INT;
  v_bad INT;
  v_fecha DATE;
BEGIN
  SELECT tipo INTO v_tipo FROM espacios WHERE id = p_espacio_id;
  IF NOT FOUND THEN
    RETURN 'Espacio no encontrado';
  END IF;

  IF v_tipo = 'fianza' THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*) INTO v_n FROM espacio_horario WHERE espacio_id = p_espacio_id;
  IF v_n = 0 THEN
    RETURN 'Este espacio no tiene horario de apertura configurado';
  END IF;

  SELECT MIN(g.d)::date, COUNT(*) INTO v_fecha, v_bad
  FROM generate_series(p_fecha_inicio, p_fecha_fin, interval '1 day') AS g(d)
  WHERE EXTRACT(DOW FROM g.d)::INT = ANY (p_dias)
    AND (NOT COALESCE(p_semana_altas, false) OR ((g.d::date - p_fecha_inicio) / 7) % 2 = 0)
    AND NOT EXISTS (
      SELECT 1
      FROM espacio_horario h
      WHERE h.espacio_id = p_espacio_id
        AND h.dia_semana = EXTRACT(DOW FROM g.d)::INT
        AND h.hora_inicio <= p_inicio
        AND h.hora_fin >= p_fin
    );

  IF v_bad > 0 THEN
    RETURN format('La franja %s–%s no está dentro del horario de apertura del %s',
      to_char(p_inicio, 'HH24:MI'),
      to_char(p_fin, 'HH24:MI'),
      to_char(v_fecha, 'DD/MM/YYYY'));
  END IF;

  RETURN NULL;
END;
$$;

-- =============================================================
-- 3) reservas — BEFORE INSERT: bloquea el espacio, comprueba el
--    aforo y valida la franja en la misma transacción
-- =============================================================
-- Por aquí pasa TODA inserción de reserva: `reservar_espacio`,
-- `materializar_recurrente` y también un INSERT directo por
-- PostgREST (la RLS de INSERT sólo mira `usuario_id`, 001:242).
--
-- El orden de bloqueo es siempre: espacios → reservas (el mismo que
-- usan `reservar_espacio` y el trigger BEFORE UPDATE de la 006), así
-- que no se introducen ciclos de interbloqueo nuevos.
--
-- La materialización de bloques recurrentes antiguos queda exenta de
-- la validación de horario mediante el GUC `app.recurring_confirm`,
-- que sólo pone `materializar_recurrente` (010:44): esos bloques ya
-- se validaron al crearse y un cambio posterior del horario del
-- espacio no debería dejarlos sin confirmar.
-- =============================================================

CREATE OR REPLACE FUNCTION public.reserva_bloqueo_aforo_horario()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tipo TEXT;
  v_cap INT;
  v_count INT;
  v_msg TEXT;
BEGIN
  -- 1) Bloquear el espacio: toda creación serializa sobre su fila.
  SELECT tipo, num_reservas_disponibles INTO v_tipo, v_cap
  FROM espacios
  WHERE id = NEW.espacio_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Espacio no encontrado';
  END IF;

  -- 2) Aforo de la franja en la MISMA transacción que el bloqueo.
  --    Sólo cuenta lo confirmado: una solicitud pendiente no ocupa
  --    franja (mismo criterio que 006:45-56 y 013:159-172).
  IF NEW.estado = 'confirmada' AND v_tipo <> 'fianza' THEN
    v_cap := COALESCE(v_cap, 1);

    SELECT COUNT(*) INTO v_count
    FROM reservas
    WHERE espacio_id = NEW.espacio_id
      AND fecha = NEW.fecha
      AND hora_inicio = NEW.hora_inicio
      AND hora_fin = NEW.hora_fin
      AND estado = 'confirmada';

    IF v_count >= v_cap THEN
      RAISE EXCEPTION 'Sin disponibilidad para esta franja';
    END IF;
  END IF;

  -- 3) La franja tiene que estar dentro del horario de apertura.
  IF COALESCE(current_setting('app.recurring_confirm', true), '') <> '1' THEN
    v_msg := public.franja_en_horario(NEW.espacio_id, NEW.fecha, NEW.hora_inicio, NEW.hora_fin);
    IF v_msg IS NOT NULL THEN
      RAISE EXCEPTION '%', v_msg;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reserva_bloqueo_aforo_horario ON reservas;
CREATE TRIGGER trg_reserva_bloqueo_aforo_horario
  BEFORE INSERT ON reservas
  FOR EACH ROW
  EXECUTE FUNCTION public.reserva_bloqueo_aforo_horario();

-- =============================================================
-- 3b) reservas — BEFORE UPDATE: la confirmación directa del
--     administrador también bloquea el espacio
-- =============================================================
-- Redefinición de la 006:20-61 con UN solo cambio: el bloqueo
-- `SELECT ... FOR UPDATE`. Sin él, dos UPDATE simultáneos a
-- 'confirmada' en la misma franja leen el aforo a la vez y las dos
-- se colaban (la carrera que el propio 006:4-7 describe). El orden
-- de bloqueo sigue siendo espacios → reservas, igual que en el resto
-- de caminos, así que no se crean ciclos de interbloqueo.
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
    -- 017: bloquear la fila del espacio mientras se comprueba el aforo
    SELECT num_reservas_disponibles, tipo INTO v_capacity, v_es_fianza
    FROM espacios
    WHERE id = NEW.espacio_id
    FOR UPDATE;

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

-- =============================================================
-- 4) reservas_recurrentes — BEFORE INSERT: horario de cada fecha y
--    bloque duplicado
-- =============================================================

CREATE OR REPLACE FUNCTION public.recurrente_bloqueo_insercion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_msg TEXT;
  v_n INT;
BEGIN
  -- 017: bloquear el espacio ANTES de comprobar si el bloque ya
  -- existe. Dos peticiones idénticas simultáneas se serializan aquí:
  -- la segunda ve la fila que acaba de crear la primera y falla.
  PERFORM 1 FROM espacios WHERE id = NEW.espacio_id FOR UPDATE;

  -- 1) Todas las fechas seleccionadas tienen que caer en horario.
  v_msg := public.rango_en_horario(
    NEW.espacio_id, NEW.fecha_inicio, NEW.fecha_fin,
    NEW.dias_semana, NEW.hora_inicio, NEW.hora_fin,
    COALESCE(NEW.semana_altas, false)
  );
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION '%', v_msg;
  END IF;

  -- 2) Mismo espacio + usuario + días + franja + período, todavía
  --    pendiente o confirmado → no se crea dos veces.
  --    `@> ... @>` compara conjuntos (el orden de los días da igual).
  --    Un bloque rechazado o cancelado sí se puede volver a pedir.
  SELECT COUNT(*) INTO v_n
  FROM reservas_recurrentes
  WHERE espacio_id = NEW.espacio_id
    AND usuario_id = NEW.usuario_id
    AND hora_inicio = NEW.hora_inicio
    AND hora_fin = NEW.hora_fin
    AND fecha_inicio = NEW.fecha_inicio
    AND fecha_fin = NEW.fecha_fin
    AND COALESCE(semana_altas, false) = COALESCE(NEW.semana_altas, false)
    AND estado IN ('pendiente', 'confirmada')
    AND dias_semana @> NEW.dias_semana
    AND NEW.dias_semana @> dias_semana;

  IF v_n > 0 THEN
    RAISE EXCEPTION 'Ya existe una solicitud recurrente con estas franjas y fechas';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recurrente_bloqueo_insercion ON reservas_recurrentes;
CREATE TRIGGER trg_recurrente_bloqueo_insercion
  BEFORE INSERT ON reservas_recurrentes
  FOR EACH ROW
  EXECUTE FUNCTION public.recurrente_bloqueo_insercion();

-- =============================================================
-- 5) materializar_recurrente — bloquea la fila del bloque y el
--    espacio (copia de 010:18-117 con los dos bloqueos añadidos)
-- =============================================================
-- Cambios respecto de 010:
--   a) `SELECT ... FOR UPDATE` sobre la fila del bloque: dos
--      confirmaciones simultáneas del mismo bloque no pueden
--      materializarlo dos veces (la segunda espera y luego ve que ya
--      no está pendiente).
--   b) Sólo se materializa lo que sigue pendiente.
--   c) `SELECT ... FOR UPDATE` sobre el espacio: el cómputo de
--      aforo (010:58-66) y la inserción (010:106) ocurren con la
--      fila del espacio bloqueada, igual que reservar_espacio.
-- El resto (cálculo de conflictos, semana_altas, GUC de notificaciones)
-- es idéntico a 010.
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
  SELECT * INTO v_rec FROM reservas_recurrentes WHERE id = p_recurrente_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'Solicitud recurrente no encontrada';
  END IF;

  IF v_rec.estado <> 'pendiente' THEN
    RETURN 'Este bloque de reservas recurrentes ya fue procesado';
  END IF;

  SELECT * INTO v_espacio FROM espacios WHERE id = v_rec.espacio_id AND activo = true FOR UPDATE;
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
-- 6) RPC atómica — guardar espacio + horarios + roles de una vez
-- =============================================================
-- Sustituye a `useSpaces.saveSpace`, que hacía INSERT/UPDATE del
-- espacio, DELETE+INSERT de horarios y DELETE+INSERT de roles en
-- PETICIONES SEPARADAS (useSpaces.ts:90-147) con reversiones
-- manuales: si fallaba a mitad, la base quedaba a medias.
--
-- `p_updated_at` es el valor que leyó el formulario. Si otro
-- administrador guardó entre medias, `espacios.updated_at` ya habrá
-- cambiado (trigger de la sección 1) y se devuelve un error en lugar
-- de pisar el cambio ajeno.
--
-- Devuelve (espacio, marca, error): el id guardado, su nuevo
-- updated_at y NULL si todo fue bien. Los nombres de salida van
-- renombrados a propósito (`espacio`/`marca`) para que no choquen con
-- columnas homónimas dentro del cuerpo de la función.
-- =============================================================

CREATE OR REPLACE FUNCTION public.guardar_espacio(
  p_espacio JSONB,
  p_espacio_id UUID,
  p_horarios JSONB,
  p_roles UUID[],
  p_updated_at TIMESTAMPTZ
)
RETURNS TABLE(espacio UUID, marca TIMESTAMPTZ, error TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_actual TIMESTAMPTZ;
  v_num INT;
  v_tipo TEXT;
  v_h JSONB;
  v_dia INT;
  v_hi TIME;
  v_hf TIME;
  v_r UUID;
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Solo los administradores pueden guardar espacios'::TEXT;
    RETURN;
  END IF;

  IF p_espacio IS NULL OR COALESCE(p_espacio->>'nombre', '') !~ '\S' THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'El nombre del espacio es obligatorio'::TEXT;
    RETURN;
  END IF;

  v_num := COALESCE(NULLIF(p_espacio->>'num_reservas_disponibles', '')::INT, 1);
  IF v_num < 1 THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Las reservas simultáneas deben ser mayor a 0'::TEXT;
    RETURN;
  END IF;

  v_tipo := COALESCE(NULLIF(p_espacio->>'tipo', ''), 'normal');
  IF v_tipo NOT IN ('normal', 'fianza') THEN
    RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Tipo de espacio no válido'::TEXT;
    RETURN;
  END IF;

  -- Validar horarios antes de tocar nada.
  FOR v_h IN SELECT * FROM jsonb_array_elements(COALESCE(p_horarios, '[]'::jsonb)) LOOP
    v_dia := (v_h->>'dia_semana')::INT;
    v_hi := (v_h->>'hora_inicio')::TIME;
    v_hf := (v_h->>'hora_fin')::TIME;

    IF v_dia IS NULL OR v_dia NOT BETWEEN 0 AND 6 OR v_hi IS NULL OR v_hf IS NULL THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Horario no válido: día entre 0 y 6 y horas requeridas'::TEXT;
      RETURN;
    END IF;

    IF v_hi >= v_hf THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, format('Horario no válido: %s–%s', to_char(v_hi, 'HH24:MI'), to_char(v_hf, 'HH24:MI'))::TEXT;
      RETURN;
    END IF;
  END LOOP;

  IF p_espacio_id IS NULL THEN
    -- ── Crear ──
    INSERT INTO espacios (
      nombre, descripcion, aforo_por_reserva, num_reservas_disponibles,
      precio_hora, es_gratuito, tipo, imagen_url, activo, oculto
    ) VALUES (
      p_espacio->>'nombre',
      COALESCE(p_espacio->>'descripcion', ''),
      NULLIF(p_espacio->>'aforo_por_reserva', '')::INT,
      v_num,
      COALESCE(NULLIF(p_espacio->>'precio_hora', '')::NUMERIC, 0),
      COALESCE((p_espacio->>'es_gratuito')::BOOLEAN, false),
      v_tipo,
      COALESCE(p_espacio->>'imagen_url', ''),
      COALESCE((p_espacio->>'activo')::BOOLEAN, true),
      COALESCE((p_espacio->>'oculto')::BOOLEAN, false)
    )
    RETURNING id, updated_at INTO v_id, v_actual;
  ELSE
    -- ── Editar: bloquear y comprobar que nadie lo ha editado antes ──
    SELECT updated_at INTO v_actual
    FROM espacios
    WHERE id = p_espacio_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ, 'Espacio no encontrado'::TEXT;
      RETURN;
    END IF;

    IF p_updated_at IS NOT NULL AND v_actual IS DISTINCT FROM p_updated_at THEN
      RETURN QUERY SELECT NULL::UUID, NULL::TIMESTAMPTZ,
        'Este espacio ha sido modificado por otra persona mientras lo editabas. Recarga la página y vuelve a intentarlo.'::TEXT;
      RETURN;
    END IF;

    UPDATE espacios SET
      nombre = p_espacio->>'nombre',
      descripcion = COALESCE(p_espacio->>'descripcion', ''),
      aforo_por_reserva = NULLIF(p_espacio->>'aforo_por_reserva', '')::INT,
      num_reservas_disponibles = v_num,
      precio_hora = COALESCE(NULLIF(p_espacio->>'precio_hora', '')::NUMERIC, 0),
      es_gratuito = COALESCE((p_espacio->>'es_gratuito')::BOOLEAN, false),
      tipo = v_tipo,
      imagen_url = COALESCE(p_espacio->>'imagen_url', ''),
      activo = COALESCE((p_espacio->>'activo')::BOOLEAN, true),
      oculto = COALESCE((p_espacio->>'oculto')::BOOLEAN, false)
    WHERE id = p_espacio_id
    RETURNING id, updated_at INTO v_id, v_actual;
  END IF;

  -- ── Horarios: se reemplazan completos en la misma transacción ──
  DELETE FROM espacio_horario WHERE espacio_id = v_id;

  INSERT INTO espacio_horario (espacio_id, dia_semana, hora_inicio, hora_fin)
  SELECT
    v_id,
    (h->>'dia_semana')::INT,
    (h->>'hora_inicio')::TIME,
    (h->>'hora_fin')::TIME
  FROM jsonb_array_elements(COALESCE(p_horarios, '[]'::jsonb)) AS h;

  -- ── Roles "abiertos para": ídem ──
  DELETE FROM espacio_roles WHERE espacio_id = v_id;

  IF p_roles IS NOT NULL THEN
    FOR v_r IN SELECT unnest(p_roles) LOOP
      IF EXISTS (SELECT 1 FROM roles WHERE id = v_r) THEN
        INSERT INTO espacio_roles (espacio_id, rol_id)
        VALUES (v_id, v_r)
        ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  RETURN QUERY SELECT v_id, v_actual, NULL::TEXT;
END;
$$;

-- =============================================================
-- 7) RPC atómica — roles de un usuario
-- =============================================================
-- Sustituye a `useRoles.updateUserRoles`, que hacía SELECT + DELETE
-- + SELECT + INSERT en cuatro peticiones con "rollback" manual
-- (useRoles.ts:40-63): entre el DELETE y el INSERT, el usuario
-- quedaba temporalmente sin roles.
-- =============================================================

CREATE OR REPLACE FUNCTION public.actualizar_roles_usuario(
  p_usuario_id UUID,
  p_role_ids UUID[]
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol UUID;
  v_existentes INT;
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RETURN 'Solo los administradores pueden modificar roles de usuario';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM perfiles WHERE id = p_usuario_id) THEN
    RETURN 'Usuario no encontrado';
  END IF;

  IF p_role_ids IS NOT NULL THEN
    SELECT COUNT(*) INTO v_existentes
    FROM roles
    WHERE id = ANY (p_role_ids);

    IF v_existentes <> COALESCE(array_length(p_role_ids, 1), 0) THEN
      RETURN 'Alguno de los roles indicados no existe';
    END IF;
  END IF;

  -- Sustitución completa en una única transacción.
  DELETE FROM usuario_roles WHERE usuario_id = p_usuario_id;

  IF p_role_ids IS NOT NULL THEN
    FOREACH v_rol IN ARRAY p_role_ids LOOP
      INSERT INTO usuario_roles (usuario_id, rol_id)
      VALUES (p_usuario_id, v_rol)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$;

-- =============================================================
-- VERIFICACIÓN
-- SELECT tgname FROM pg_trigger
--  WHERE tgrelid = 'reservas'::regclass OR tgrelid = 'reservas_recurrentes'::regclass
--    OR tgrelid = 'espacios'::regclass;
-- SELECT proname FROM pg_proc WHERE proname IN
--  ('guardar_espacio','actualizar_roles_usuario','franja_en_horario',
--   'rango_en_horario','materializar_recurrente');
-- =============================================================
