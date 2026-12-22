-- Permisos solo para el stack local de pruebas.
--
-- Las migraciones crean políticas RLS pero no GRANTs. En la configuración
-- nueva de Supabase local las tablas no se exponen automáticamente a los
-- roles de la Data API, así que el runner concede los privilegios mínimos
-- necesarios. RLS sigue activo: estos GRANT no lo desactivan.
--
-- No aplicar este archivo en producción.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
