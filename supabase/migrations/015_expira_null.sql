-- =============================================================
-- 015 — expires_at admite NULL (arreglo de 013 para BDs existentes)
-- =============================================================
-- 013 hizo que reservar_espacio insertara expires_at = NULL y puso
-- DEFAULT NULL en la columna, pero NO quitó el NOT NULL que le puso
-- el 001:
--
--     expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '10 minutos')
--
-- Consecuencia en toda BD montada con 001→014: crear una reserva
-- falla SIEMPRE con
--
--     null value in column "expires_at" of relation "reservas"
--     violates not-null constraint
--
-- (Error detectado en vivo probando la Ruta B contra Supabase
--  self-hosted: la reserva no llegaba a insertarse.)
--
-- Esta migración es idempotente: si la columna ya admite NULL no
-- cambia nada, así que sirve tanto para arreglar una BD existente
-- como para acompañar a las nuevas.
-- =============================================================

ALTER TABLE reservas ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE reservas ALTER COLUMN expires_at SET DEFAULT NULL;
