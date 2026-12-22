-- ============================================================================
-- ENTORNO DE VALIDACIÓN — NO forma parte de la instalación de la app
-- ============================================================================
-- Replica en una base de datos VACÍA lo mínimo que Supabase ya trae
-- (roles, auth.users, storage.buckets y pg_net), para poder comprobar que
-- supabase/INSTALACION_COMPLETA.sql se ejecuta entero sin errores.
--
-- Uso (con el contenedor de Postgres de Supabase en marcha):
--   psql -U postgres -d validacion_tfg -v ON_ERROR_STOP=1 -f 00_entorno.sql
--   psql -U postgres -d validacion_tfg -v ON_ERROR_STOP=1 -f ../INSTALACION_COMPLETA.sql
-- ============================================================================

-- 1. Roles que Supabase crea por defecto (los usan las políticas RLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 2. Esquema auth: la tabla auth.users y las funciones que usan las
--    políticas RLS (auth.uid) y el trigger de alta de perfiles.
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
  id                      uuid PRIMARY KEY,
  instance_id             uuid,
  aud                     varchar(255),
  role                    varchar(255),
  email                   varchar(255) UNIQUE,
  encrypted_password      varchar(255),
  email_confirmed_at      timestamptz,
  invited_at              timestamptz,
  raw_app_meta_data       jsonb,
  raw_user_meta_data      jsonb,
  created_at              timestamptz DEFAULT now(),
  updated_at              timestamptz DEFAULT now(),
  phone                   text UNIQUE DEFAULT NULL,
  confirmation_token      varchar(255) DEFAULT NULL,
  confirmation_sent_at    timestamptz DEFAULT NULL,
  recovery_token          varchar(255) DEFAULT NULL,
  recovery_sent_at        timestamptz DEFAULT NULL,
  email_change_token      varchar(255) DEFAULT NULL,
  email_change            varchar(255) DEFAULT NULL,
  email_change_sent_at    timestamptz DEFAULT NULL,
  last_sign_in_at         timestamptz DEFAULT NULL,
  raw_phone_meta_data     jsonb DEFAULT NULL,
  phone_change            varchar(255) DEFAULT NULL,
  phone_change_token      varchar(255) DEFAULT NULL,
  phone_change_sent_at    timestamptz DEFAULT NULL,
  email_change_confirm_status smallint DEFAULT 0,
  banned_until            timestamptz DEFAULT NULL,
  reauthentication_token  varchar(255) DEFAULT NULL,
  reauthentication_sent_at timestamptz DEFAULT NULL,
  is_sso_user             boolean DEFAULT false,
  deleted_at              timestamptz DEFAULT NULL
);

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(
    coalesce(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
    ''
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    'anon'
  );
$$;

-- 3. Esquema storage: solo la tabla de buckets (para crear el bucket
--    "espacios" que usa la subida de fotos de los espacios).
CREATE SCHEMA IF NOT EXISTS storage;

CREATE TABLE IF NOT EXISTS storage.buckets (
  id                 text PRIMARY KEY,
  name               text NOT NULL,
  owner              uuid,
  created_at         timestamptz DEFAULT now(),
  updated_at         timestamptz DEFAULT now(),
  public             boolean DEFAULT false,
  avif_autodetection boolean DEFAULT false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  owner_id           text
);

CREATE UNIQUE INDEX IF NOT EXISTS bname ON storage.buckets (name);

CREATE TABLE IF NOT EXISTS storage.objects (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id        text REFERENCES storage.buckets(id) ON DELETE CASCADE,
  name             text,
  owner            uuid,
  created_at       timestamptz DEFAULT now(),
  updated_at       timestamptz DEFAULT now(),
  last_accessed_at timestamptz,
  metadata         jsonb,
  path_tokens      text[]
);

ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- 4. pg_net: lo que usa la app para llamar a la edge function de emails.
CREATE EXTENSION IF NOT EXISTS pg_net;
