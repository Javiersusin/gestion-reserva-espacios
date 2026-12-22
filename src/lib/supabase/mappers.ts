import { Space, Booking, AppUser, Role, DaySchedule, TimeSlot } from "@/types";

// =============================================================
// Supabase row types (raw DB shape)
// =============================================================

export interface DbSpace {
  id: string;
  nombre: string;
  descripcion: string;
  aforo_por_reserva: number | null;
  num_reservas_disponibles: number;
  precio_hora: number;
  es_gratuito: boolean;
  imagen_url: string;
  activo: boolean;
  oculto: boolean;
  tipo?: string;
  /** 017: sólo se lee (lo refresca el trigger de espacios). */
  updated_at?: string;
}

export interface DbSpaceHorario {
  id: string;
  espacio_id: string;
  dia_semana: number; // 0=domingo ... 6=sábado
  hora_inicio: string; // "HH:MM:SS"
  hora_fin: string;
}

export interface DbEspacioRol {
  espacio_id: string;
  rol_id: string;
}

export interface DbReserva {
  id: string;
  espacio_id: string;
  usuario_id: string;

  fecha: string;
  hora_inicio: string;
  hora_fin: string;

  estado_pago:
    | "pendiente"
    | "pagado"
    | "expirada";

  estado:
    | "pendiente"
    | "confirmada"
    | "cancelada"
    | "caducada";

  es_gratuito: boolean;

  creada_por_admin?: boolean;

  titulo?: string;

  created_at: string;
  expires_at?: string | null;

  // joined
  espacio_nombre?: string;
  espacio_precio?: number;
  espacio_tipo?: string;
  usuario_nombre?: string;
  usuario_email?: string;
  usuario_telefono?: string;
}

export interface DbPerfil {
  id: string;
  nombre: string;
  email: string;
  telefono: string;
  codigo_postal: string;
  baneado: boolean;
  canc_max_por_mes?: number;
  canc_usadas_mes?: number;
  canc_mes?: string;
  privacidad_aceptada?: boolean;
}

export interface DbRol {
  id: string;
  nombre: string;
}

// =============================================================
// JS day index → DB dia_semana mapping
// JS: 0=Sun 1=Mon ... 6=Sat
// DB: 0=Sun 1=Mon ... 6=Sat
// =============================================================

const JS_DAY_TO_DB: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
const DB_DAY_TO_KEY: Record<number, string> = { 0: "domingo", 1: "lunes", 2: "martes", 3: "miercoles", 4: "jueves", 5: "viernes", 6: "sabado" };

function timeToHM(t: string): string {
  return t.substring(0, 5); // "09:00:00" → "09:00"
}

// =============================================================
// Mappers: DB → Frontend
// =============================================================

export function mapSpace(db: DbSpace, horarios: DbSpaceHorario[], allowedRoleNames: string[]): Space {
  const schedule: Record<string, DaySchedule> = {};

  for (const h of horarios) {
    const key = DB_DAY_TO_KEY[h.dia_semana] ?? "lunes";
    if (!schedule[key]) schedule[key] = { isOpen: true, slots: [] };
    schedule[key].slots.push({ id: h.id, start: timeToHM(h.hora_inicio), end: timeToHM(h.hora_fin) });
  }

  // Fill missing days as closed
  for (const key of ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]) {
    if (!schedule[key]) schedule[key] = { isOpen: false, slots: [] };
  }

  return {
    id: db.id,
    name: db.nombre,
    description: db.descripcion,
    capacity: db.aforo_por_reserva ?? null,
    slotsPerTime: db.num_reservas_disponibles,
    price: db.precio_hora ?? 0,
    schedule,
    imageUrl: db.imagen_url,
    isFree: db.es_gratuito,
    tipo: db.tipo === "fianza" ? "fianza" : "normal",
    allowedRoles: allowedRoleNames,
    oculto: db.oculto ?? false,
    activo: db.activo ?? true,
    updatedAt: db.updated_at ?? null,
  };
}

export function mapBooking(db: DbReserva): Booking {
  const statusMap: Record<string, Booking["status"]> = {
    confirmada: "confirmed",
    pendiente: "pending",
    caducada: "expired",
    cancelada: "cancelled",
  };
  const status = statusMap[db.estado];
  if (!status) {
    console.warn(`[mapBooking] Unknown estado value: "${db.estado}" for booking ${db.id}`);
  }

  const paymentMap: Record<string, Booking["paymentStatus"]> = {
    pagado: "paid",
    pendiente: "pending",
    expirada: "expired",
  };
  const paymentStatus = paymentMap[db.estado_pago];
  if (!paymentStatus) {
    console.warn(`[mapBooking] Unknown estado_pago value: "${db.estado_pago}" for booking ${db.id}`);
  }

  return {
    id: db.id,
    spaceId: db.espacio_id,
    spaceName: db.espacio_nombre ?? "",
    userId: db.usuario_id,
    userName: db.usuario_nombre ?? "",
    userEmail: db.usuario_email ?? "",
    userPhone: db.usuario_telefono ?? "",
    date: db.fecha,
    slotStart: timeToHM(db.hora_inicio),
    slotEnd: timeToHM(db.hora_fin),
    status: status ?? "cancelled",
    paymentStatus: paymentStatus ?? "expired",
    isFree: db.es_gratuito,
    spacePrice: db.espacio_precio ?? 0,
    tipo: db.espacio_tipo === "fianza" ? "fianza" : "normal",
    titulo: db.titulo ?? "",
    createdByAdmin: db.creada_por_admin ?? false,
    createdAt: db.created_at,
    expiresAt: db.expires_at,
  };
}

export function mapPerfil(db: DbPerfil, roleNames: string[]): AppUser {
  const isAdmin = roleNames.some((roleName) => /admin|administrador/i.test(roleName));

  return {
    id: db.id,
    name: db.nombre,
    email: db.email,
    role: isAdmin ? "admin" : "user",
    createdAt: "",
    isBanned: db.baneado,
    postalCode: db.codigo_postal,
    phone: db.telefono,
    roles: roleNames,
    cancMaxPorMes: db.canc_max_por_mes ?? 3,
    cancUsadasMes: db.canc_usadas_mes ?? 0,
    cancMes: db.canc_mes ?? "",
    acceptedPrivacy: db.privacidad_aceptada ?? false,
  };
}

export function mapRol(db: DbRol): Role {
  return { id: db.id, name: db.nombre };
}

// =============================================================
// Mappers: Frontend → DB
// =============================================================

export function spaceToDb(s: Space): { espacio: Omit<DbSpace, "id">; horarios: Omit<DbSpaceHorario, "id" | "espacio_id">[] } {
  const horarios: Omit<DbSpaceHorario, "id" | "espacio_id">[] = [];
  for (const [dayKey, ds] of Object.entries(s.schedule)) {
    if (!ds.isOpen) continue;
    const dbDay = Object.entries(DB_DAY_TO_KEY).find(([, k]) => k === dayKey)?.[0];
    if (dbDay === undefined) continue;
    for (const slot of ds.slots) {
      horarios.push({ dia_semana: Number(dbDay), hora_inicio: slot.start + ":00", hora_fin: slot.end + ":00" });
    }
  }
  return {
    espacio: {
      nombre: s.name,
      descripcion: s.description,
      aforo_por_reserva: s.capacity,
      num_reservas_disponibles: s.slotsPerTime,
      precio_hora: s.price,
      es_gratuito: s.isFree,
      tipo: s.tipo ?? "normal",
      imagen_url: s.imageUrl,
      activo: s.activo,
      oculto: s.oculto,
    },
    horarios,
  };
}
