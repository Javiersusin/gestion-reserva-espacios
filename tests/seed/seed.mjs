import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const testData = JSON.parse(
  fs.readFileSync(new URL("../support/test-data.json", import.meta.url), "utf8"),
);

const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceRoleKey) {
  console.error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDatabase() {
  for (let attempt = 1; attempt <= 60; attempt++) {
    const { error } = await admin.from("roles").select("id").limit(1);
    if (!error) return;
    if (attempt === 60) throw new Error(`Supabase no responde: ${error.message}`);
    await sleep(1000);
  }
}

async function ensureUser(spec) {
  const { data: list, error: listError } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listError) throw listError;

  let user = list.users.find(
    (candidate) => candidate.email?.toLowerCase() === spec.email.toLowerCase(),
  );

  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email: spec.email,
      password: spec.password,
      email_confirm: true,
      user_metadata: {
        nombre: spec.name,
        telefono: spec.phone,
        codigo_postal: spec.postalCode,
      },
    });
    if (error) throw error;
    user = data.user;
  } else {
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password: spec.password,
      email_confirm: true,
      user_metadata: {
        nombre: spec.name,
        telefono: spec.phone,
        codigo_postal: spec.postalCode,
      },
    });
    if (error) throw error;
  }

  if (!user?.id) throw new Error(`No se pudo crear/actualizar ${spec.email}`);

  const { error: profileError } = await admin.from("perfiles").upsert(
    {
      id: user.id,
      nombre: spec.name,
      email: spec.email,
      telefono: spec.phone,
      codigo_postal: spec.postalCode,
      baneado: false,
      privacidad_aceptada: true,
    },
    { onConflict: "id" },
  );
  if (profileError) throw profileError;

  return user;
}

async function main() {
  await waitForDatabase();

  const users = {
    admin: await ensureUser(testData.users.admin),
    user: await ensureUser(testData.users.user),
    other: await ensureUser(testData.users.other),
  };

  const { data: roles, error: rolesError } = await admin
    .from("roles")
    .select("id,nombre");
  if (rolesError) throw rolesError;

  const adminRole = roles.find((role) => role.nombre === "admin");
  const userRole = roles.find((role) => role.nombre === "usuario");
  if (!adminRole || !userRole) throw new Error("Faltan los roles base en la base de datos.");

  for (const [key, user] of Object.entries(users)) {
    await admin.from("usuario_roles").delete().eq("usuario_id", user.id);
    const role = key === "admin" ? adminRole : userRole;
    const { error } = await admin
      .from("usuario_roles")
      .insert({ usuario_id: user.id, rol_id: role.id });
    if (error) throw error;
  }

  const currentMonth = `${new Date().getFullYear()}-${String(
    new Date().getMonth() + 1,
  ).padStart(2, "0")}`;

  await admin
    .from("perfiles")
    .update({
      baneado: false,
      privacidad_aceptada: true,
      canc_max_por_mes: 3,
      canc_usadas_mes: 0,
      canc_mes: currentMonth,
    })
    .in("id", Object.values(users).map((user) => user.id));

  const spaceIds = Object.values(testData.spaces);

  // Limpieza determinista de los datos de prueba. No toca otros espacios
  // ni otros usuarios del stack local.
  await admin.from("reservas").delete().in("espacio_id", spaceIds);
  await admin.from("reservas").delete().in("usuario_id", Object.values(users).map((u) => u.id));
  await admin.from("reservas_recurrentes").delete().in("espacio_id", spaceIds);
  await admin.from("reservas_recurrentes").delete().in("usuario_id", Object.values(users).map((u) => u.id));
  await admin.from("espacio_bloqueos").delete().in("espacio_id", spaceIds);
  await admin.from("espacio_horario").delete().in("espacio_id", spaceIds);
  await admin.from("espacio_roles").delete().in("espacio_id", spaceIds);
  await admin.from("espacios").delete().in("id", spaceIds);

  const { error: spacesError } = await admin.from("espacios").insert([
    {
      id: testData.spaces.free,
      nombre: "Sala de pruebas gratuita",
      descripcion: "Espacio gratuito sembrado para las pruebas de aceptación.",
      aforo_por_reserva: 8,
      num_reservas_disponibles: 1,
      precio_hora: 0,
      es_gratuito: true,
      imagen_url: "/favicon.ico",
      activo: true,
      oculto: false,
      tipo: "normal",
    },
    {
      id: testData.spaces.paid,
      nombre: "Sala de pruebas de pago",
      descripcion: "Espacio de pago sembrado para las pruebas de aceptación.",
      aforo_por_reserva: 12,
      num_reservas_disponibles: 1,
      precio_hora: 10,
      es_gratuito: false,
      imagen_url: "/favicon.ico",
      activo: true,
      oculto: false,
      tipo: "normal",
    },
    {
      id: testData.spaces.fianza,
      nombre: "Espacio de prueba con fianza",
      descripcion: "Espacio de fianza sembrado para las pruebas de aceptación.",
      aforo_por_reserva: 20,
      num_reservas_disponibles: 1,
      precio_hora: 50,
      es_gratuito: false,
      imagen_url: "/favicon.ico",
      activo: true,
      oculto: false,
      tipo: "fianza",
    },
    {
      id: testData.spaces.rls,
      nombre: "Sala de pruebas RLS",
      descripcion: "Espacio usado para comprobar aislamiento entre usuarios.",
      aforo_por_reserva: 8,
      num_reservas_disponibles: 1,
      precio_hora: 0,
      es_gratuito: true,
      imagen_url: "/favicon.ico",
      activo: true,
      oculto: false,
      tipo: "normal",
    },
  ]);
  if (spacesError) throw spacesError;

  const horarios = [];
  for (const spaceId of spaceIds) {
    for (let dia = 0; dia <= 6; dia++) {
      for (const [start, end] of [
        ["09:00", "10:00"],
        ["11:00", "12:00"],
        ["17:00", "18:00"],
      ]) {
        horarios.push({
          espacio_id: spaceId,
          dia_semana: dia,
          hora_inicio: `${start}:00`,
          hora_fin: `${end}:00`,
        });
      }
    }
  }
  const { error: horariosError } = await admin.from("espacio_horario").insert(horarios);
  if (horariosError) throw horariosError;

  const { error: configError } = await admin.from("configuracion").upsert(
    [
      { clave: "numero_bizum", valor: "600000000" },
      { clave: "nombre_cuenta", valor: "Ayuntamiento de Anso" },
      { clave: "iban", valor: "ES0000000000000000000000" },
      { clave: "dias_antelacion", valor: "0" },
      { clave: "notif_function_url", valor: "" },
    ],
    { onConflict: "clave" },
  );
  if (configError) throw configError;

  // Reserva confirmada de otro usuario. Sirve para comprobar si un usuario
  // normal puede ver reservas ajenas a través de PostgREST.
  const future = new Date();
  future.setDate(future.getDate() + 30);
  const futureDate = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, "0")}-${String(future.getDate()).padStart(2, "0")}`;
  // 013 pretendía dejar expires_at a NULL, pero no eliminó el NOT NULL.
  // Para poder sembrar la reserva RLS sin alterar el esquema de producción,
  // usamos una fecha de caducidad lejana. El fallo se prueba aparte.
  const futureExpires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

  const { error: rlsBookingError } = await admin.from("reservas").insert({
    espacio_id: testData.spaces.rls,
    usuario_id: users.other.id,
    fecha: futureDate,
    hora_inicio: "09:00:00",
    hora_fin: "10:00:00",
    estado: "confirmada",
    estado_pago: "pagado",
    es_gratuito: true,
    expires_at: futureExpires,
    titulo: testData.titles.rlsPrivate,
  });
  if (rlsBookingError) throw rlsBookingError;

  // Solicitud gratuita pendiente para probar la bandeja y la confirmación
  // del administrador sin depender del RPC de creación (que está roto por
  // el NOT NULL de expires_at).
  const pendingDate = new Date();
  pendingDate.setDate(pendingDate.getDate() + 40);
  const pendingDateStr = `${pendingDate.getFullYear()}-${String(pendingDate.getMonth() + 1).padStart(2, "0")}-${String(pendingDate.getDate()).padStart(2, "0")}`;

  const { error: pendingBookingError } = await admin.from("reservas").insert({
    espacio_id: testData.spaces.free,
    usuario_id: users.user.id,
    fecha: pendingDateStr,
    hora_inicio: "11:00:00",
    hora_fin: "12:00:00",
    estado: "pendiente",
    estado_pago: "pendiente",
    es_gratuito: true,
    expires_at: futureExpires,
    titulo: testData.titles.pending,
  });
  if (pendingBookingError) throw pendingBookingError;

  // Reserva confirmada y futura para probar la cancelación por el usuario.
  const cancellableDate = new Date();
  cancellableDate.setDate(cancellableDate.getDate() + 50);
  const cancellableDateStr = `${cancellableDate.getFullYear()}-${String(cancellableDate.getMonth() + 1).padStart(2, "0")}-${String(cancellableDate.getDate()).padStart(2, "0")}`;

  const { error: cancellableError } = await admin.from("reservas").insert({
    espacio_id: testData.spaces.free,
    usuario_id: users.user.id,
    fecha: cancellableDateStr,
    hora_inicio: "17:00:00",
    hora_fin: "18:00:00",
    estado: "confirmada",
    estado_pago: "pagado",
    es_gratuito: true,
    expires_at: futureExpires,
    titulo: testData.titles.cancellable,
  });
  if (cancellableError) throw cancellableError;

  console.log(
    JSON.stringify(
      {
        ok: true,
        url,
        users: Object.fromEntries(
          Object.entries(users).map(([key, user]) => [key, { id: user.id, email: user.email }]),
        ),
        spaces: testData.spaces,
        futureDate,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error("[seed] Error:", error);
  process.exit(1);
});
