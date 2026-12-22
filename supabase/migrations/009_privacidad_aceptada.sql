-- 009: Añadir columna privacidad_aceptada a perfiles
-- Usuarios existentes se marcan como aceptados (feature nueva)
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS privacidad_aceptada BOOLEAN NOT NULL DEFAULT true;
UPDATE perfiles SET privacidad_aceptada = true WHERE privacidad_aceptada = false;
