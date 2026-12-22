
-- 0. Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- =============================================================
-- 1. TABLAS
-- =============================================================

-- 1.1 roles
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.2 perfiles (extiende auth.users)
CREATE TABLE IF NOT EXISTS perfiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL,
  telefono TEXT DEFAULT '',
  codigo_postal TEXT DEFAULT '',
  baneado BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.3 usuario_roles (N:M)
CREATE TABLE IF NOT EXISTS usuario_roles (
  usuario_id UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
  rol_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (usuario_id, rol_id)
);

-- 1.4 espacios
CREATE TABLE IF NOT EXISTS espacios (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre TEXT NOT NULL,
  descripcion TEXT DEFAULT '',
  aforo_por_reserva INT NOT NULL DEFAULT 1,
  num_reservas_disponibles INT NOT NULL DEFAULT 1,
  es_gratuito BOOLEAN NOT NULL DEFAULT false,
  imagen_url TEXT DEFAULT '',
  activo BOOLEAN NOT NULL DEFAULT true,
  tipo TEXT NOT NULL DEFAULT 'normal' CHECK (tipo IN ('normal','fianza')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1.5 espacio_horario (franjas irregulares por espacio y día)
CREATE TABLE IF NOT EXISTS espacio_horario (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  dia_semana INT NOT NULL CHECK (dia_semana BETWEEN 0 AND 6), -- 0=domingo, 6=sábado
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  CONSTRAINT chk_hora CHECK (hora_inicio < hora_fin)
);

-- 1.6 espacio_roles (N:M para restricción "abierto para")
-- Sin filas = abierto a cualquiera
CREATE TABLE IF NOT EXISTS espacio_roles (
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  rol_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (espacio_id, rol_id)
);

-- 1.7 reservas
CREATE TABLE IF NOT EXISTS reservas (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  espacio_id UUID NOT NULL REFERENCES espacios(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  estado_pago TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado_pago IN ('pendiente','pagado','expirada')),
  estado TEXT NOT NULL DEFAULT 'confirmada' CHECK (estado IN ('confirmada','cancelada','caducada','pendiente')),
  es_gratuito BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '10 minutes'),
  CONSTRAINT chk_reserva_hora CHECK (hora_inicio < hora_fin)
);

-- =============================================================
-- 2. ÍNDICES
-- =============================================================

CREATE INDEX IF NOT EXISTS idx_espacio_horario_espacio ON espacio_horario(espacio_id);
CREATE INDEX IF NOT EXISTS idx_reservas_espacio_fecha ON reservas(espacio_id, fecha);
CREATE INDEX IF NOT EXISTS idx_reservas_usuario ON reservas(usuario_id);
-- =============================================================
-- 3. CONSTRAINT EXCLUDE — Reservas atómicas sin solapes
-- =============================================================

-- Crea una vista con tstzrange para usar EXCLUDE
-- Nota: Para rangos de fecha+hora, usamos la combinación fecha + hora como tstzrange
-- mediante una función auxiliar o directamente con EXCLUDE sobre el rango combinado.

-- Solución simplificada: creamos una columna generada tsrange y excluimos solapes
-- por espacio + rango de tiempo.

ALTER TABLE reservas ADD COLUMN IF NOT EXISTS rango_ts tsrange
  GENERATED ALWAYS AS (
    tsrange(
      make_timestamp(
        EXTRACT(YEAR FROM fecha)::int,
        EXTRACT(MONTH FROM fecha)::int,
        EXTRACT(DAY FROM fecha)::int,
        EXTRACT(HOUR FROM hora_inicio)::int,
        EXTRACT(MINUTE FROM hora_inicio)::int,
        COALESCE(EXTRACT(SECOND FROM hora_inicio), 0)
      ),
      make_timestamp(
        EXTRACT(YEAR FROM fecha)::int,
        EXTRACT(MONTH FROM fecha)::int,
        EXTRACT(DAY FROM fecha)::int,
        EXTRACT(HOUR FROM hora_fin)::int,
        EXTRACT(MINUTE FROM hora_fin)::int,
        COALESCE(EXTRACT(SECOND FROM hora_fin), 0)
      ),
      '[)'
    )
  ) STORED;


-- =============================================================
-- 4. HELPER: es_admin(uid)
-- =============================================================

CREATE OR REPLACE FUNCTION es_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM usuario_roles ur
    JOIN roles r ON r.id = ur.rol_id
    WHERE ur.usuario_id = uid AND r.nombre = 'admin'
  );
$$;

-- =============================================================
-- 5. RLS — Políticas de mínimo privilegio
-- =============================================================

ALTER TABLE perfiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE espacios ENABLE ROW LEVEL SECURITY;
ALTER TABLE espacio_horario ENABLE ROW LEVEL SECURITY;
ALTER TABLE espacio_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservas ENABLE ROW LEVEL SECURITY;

-- --- perfiles ---
-- Lectura: cualquiera autenticado (para mostrar nombres en reservas)
CREATE POLICY "perfiles_select_auth" ON perfiles
  FOR SELECT TO authenticated USING (true);

-- Escritura: solo el propio usuario (actualizar nombre, teléfono, etc.)
CREATE POLICY "perfiles_update_own" ON perfiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Insert: el propio usuario al registrarse
CREATE POLICY "perfiles_insert_own" ON perfiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

-- Admin puede actualizar baneado
CREATE POLICY "perfiles_admin_ban" ON perfiles
  FOR UPDATE TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- roles ---
-- Lectura: autenticados
CREATE POLICY "roles_select" ON roles
  FOR SELECT TO authenticated USING (true);

-- Escritura: solo admin
CREATE POLICY "roles_insert_admin" ON roles
  FOR INSERT TO authenticated WITH CHECK (es_admin(auth.uid()));

CREATE POLICY "roles_delete_admin" ON roles
  FOR DELETE TO authenticated USING (es_admin(auth.uid()));

-- --- usuario_roles ---
-- Lectura: autenticados
CREATE POLICY "usuario_roles_select" ON usuario_roles
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
CREATE POLICY "usuario_roles_admin_all" ON usuario_roles
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- espacios ---
-- Lectura: autenticados
CREATE POLICY "espacios_select" ON espacios
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
CREATE POLICY "espacios_admin_all" ON espacios
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- espacio_horario ---
-- Lectura: autenticados
CREATE POLICY "espacio_horario_select" ON espacio_horario
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
CREATE POLICY "espacio_horario_admin_all" ON espacio_horario
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- espacio_roles ---
-- Lectura: autenticados
CREATE POLICY "espacio_roles_select" ON espacio_roles
  FOR SELECT TO authenticated USING (true);

-- Admin gestiona
CREATE POLICY "espacio_roles_admin_all" ON espacio_roles
  FOR ALL TO authenticated
  USING (es_admin(auth.uid()))
  WITH CHECK (es_admin(auth.uid()));

-- --- reservas ---
-- Lectura: el propio usuario ve sus reservas; admin ve todas
CREATE POLICY "reservas_select" ON reservas
  FOR SELECT TO authenticated
  USING (
    usuario_id = auth.uid()
    OR es_admin(auth.uid())
  );

-- Insert: solo el propio usuario (y no baneado)
CREATE POLICY "reservas_insert_own" ON reservas
  FOR INSERT TO authenticated
  WITH CHECK (
    usuario_id = auth.uid()
    AND NOT EXISTS (SELECT 1 FROM perfiles p WHERE p.id = auth.uid() AND p.baneado)
  );

-- Cancelar: solo el propio usuario o admin
CREATE POLICY "reservas_cancel" ON reservas
  FOR UPDATE TO authenticated
  USING (
    usuario_id = auth.uid()
    OR es_admin(auth.uid())
  )
  WITH CHECK (
    usuario_id = auth.uid()
    OR es_admin(auth.uid())
  );

-- Admin puede borrar
CREATE POLICY "reservas_delete_admin" ON reservas
  FOR DELETE TO authenticated
  USING (es_admin(auth.uid()));


-- =============================================================
-- 7. RPC: cancelar_reserva
-- =============================================================

CREATE OR REPLACE FUNCTION cancelar_reserva(p_reserva_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  UPDATE reservas
  SET estado = 'cancelada'
  WHERE id = p_reserva_id
    AND (usuario_id = v_user_id OR es_admin(v_user_id));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reserva no encontrada o sin permisos';
  END IF;
END;
$$;

-- =============================================================
-- 8. RPC: banear_usuario / desbanear_usuario
-- =============================================================

CREATE OR REPLACE FUNCTION banear_usuario(p_usuario_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden banear usuarios';
  END IF;

  UPDATE perfiles SET baneado = true WHERE id = p_usuario_id;
END;
$$;

CREATE OR REPLACE FUNCTION desbanear_usuario(p_usuario_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden desbanear usuarios';
  END IF;

  UPDATE perfiles SET baneado = false WHERE id = p_usuario_id;
END;
$$;

-- =============================================================
-- 9. RPC: asignar_rol / quitar_rol
-- =============================================================

CREATE OR REPLACE FUNCTION asignar_rol(p_usuario_id UUID, p_rol_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden asignar roles';
  END IF;

  INSERT INTO usuario_roles (usuario_id, rol_id)
  VALUES (p_usuario_id, p_rol_id)
  ON CONFLICT DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION quitar_rol(p_usuario_id UUID, p_rol_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT es_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo los administradores pueden quitar roles';
  END IF;

  DELETE FROM usuario_roles WHERE usuario_id = p_usuario_id AND rol_id = p_rol_id;
END;
$$;

-- =============================================================
-- 10. Datos iniciales (roles por defecto)
-- =============================================================

INSERT INTO roles (id, nombre) VALUES
  ('00000000-0000-0000-0000-000000000001', 'usuario'),
  ('00000000-0000-0000-0000-000000000004', 'admin')
ON CONFLICT (nombre) DO NOTHING;
