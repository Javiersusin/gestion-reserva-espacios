-- =============================================================
-- 014 — Índices para las consultas paginadas de reservas
-- =============================================================
-- El front ya no pide la tabla entera: pide la semana visible, las
-- pendientes, el historial de un usuario y el historial de un espacio.
-- Estos índices cubren esas cuatro consultas:
--
--   * estado + fecha  -> Solicitudes (estado='pendiente' ORDER BY fecha DESC)
--   * usuario + fecha  -> "Mis reservas" (historial del usuario)
--   * espacio + fecha  -> historial de un espacio (ya existe en 001)
-- =============================================================

CREATE INDEX IF NOT EXISTS idx_reservas_estado_fecha
  ON reservas(estado, fecha);

CREATE INDEX IF NOT EXISTS idx_reservas_usuario_fecha
  ON reservas(usuario_id, fecha);
