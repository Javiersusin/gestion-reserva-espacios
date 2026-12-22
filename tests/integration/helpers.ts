import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type TestRole = "admin" | "user" | "other";

export const testData = JSON.parse(
  fs.readFileSync(
    fileURLToPath(new URL("../support/test-data.json", import.meta.url)),
    "utf8",
  ),
) as {
  users: Record<
    TestRole,
    {
      email: string;
      password: string;
      name: string;
      phone: string;
      postalCode: string;
    }
  >;
  spaces: Record<"free" | "paid" | "fianza" | "rls", string>;
  titles: Record<"booking" | "pending" | "cancellable" | "rlsPrivate", string>;
};

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta ${name} para las pruebas de integración.`);
  return value;
}

/** Evita que la suite pueda apuntar por error al Supabase de producción. */
export function localSupabaseUrl(): string {
  const url = requiredEnv("SUPABASE_URL");
  const host = new URL(url).hostname;
  const allowed = ["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal"];
  if (!allowed.includes(host)) {
    throw new Error(
      `SUPABASE_URL debe apuntar a un Supabase local (${host} no está permitido).`,
    );
  }
  return url.replace(/\/$/, "");
}

export function anonClient(): SupabaseClient {
  return createClient(localSupabaseUrl(), requiredEnv("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function serviceClient(): SupabaseClient {
  return createClient(
    localSupabaseUrl(),
    requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

export async function signIn(role: TestRole): Promise<{
  client: SupabaseClient;
  user: { id: string; email: string };
}> {
  const client = anonClient();
  const credentials = testData.users[role];
  const { data, error } = await client.auth.signInWithPassword({
    email: credentials.email,
    password: credentials.password,
  });
  if (error) throw error;
  if (!data.user?.id || !data.user.email) {
    throw new Error(`No se pudo iniciar sesión como ${credentials.email}.`);
  }
  return { client, user: { id: data.user.id, email: data.user.email } };
}

export function futureDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

export function farExpiry(): string {
  return new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
}

export type TestBooking = {
  id: string;
  title: string;
};

/**
 * Inserta una reserva con service_role. Se usa para preparar el escenario
 * sin depender del RPC de creación, que está afectado por DB-01.
 */
export async function createTestBooking(params: {
  userId: string;
  date?: string;
  start?: string;
  end?: string;
  status?: "confirmada" | "pendiente";
  paymentStatus?: "pagado" | "pendiente";
  isFree?: boolean;
  spaceId?: string;
  title: string;
}): Promise<TestBooking> {
  const service = serviceClient();
  const { data, error } = await service
    .from("reservas")
    .insert({
      espacio_id: params.spaceId ?? testData.spaces.rls,
      usuario_id: params.userId,
      fecha: params.date ?? futureDate(300),
      hora_inicio: params.start ?? "09:00:00",
      hora_fin: params.end ?? "10:00:00",
      estado: params.status ?? "confirmada",
      estado_pago: params.paymentStatus ?? "pagado",
      es_gratuito: params.isFree ?? true,
      expires_at: farExpiry(),
      titulo: params.title,
    })
    .select("id")
    .single();

  if (error) throw error;
  return { id: data.id as string, title: params.title };
}

export async function deleteTestBooking(id: string): Promise<void> {
  const { error } = await serviceClient().from("reservas").delete().eq("id", id);
  if (error) throw error;
}
