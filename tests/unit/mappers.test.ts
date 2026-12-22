import { describe, expect, it, vi } from "vitest";
import {
  mapBooking,
  mapPerfil,
  mapRol,
  mapSpace,
  spaceToDb,
  type DbPerfil,
  type DbReserva,
  type DbSpace,
  type DbSpaceHorario,
} from "@/lib/supabase/mappers";
import type { Booking, Space } from "@/types";

const dbSpace: DbSpace = {
  id: "space-1",
  nombre: "Sala",
  descripcion: "Descripción",
  aforo_por_reserva: null,
  num_reservas_disponibles: 2,
  precio_hora: 12,
  es_gratuito: false,
  imagen_url: "/img.png",
  activo: true,
  oculto: false,
  tipo: "fianza",
};

const horarios: DbSpaceHorario[] = [
  {
    id: "h1",
    espacio_id: "space-1",
    dia_semana: 1,
    hora_inicio: "09:00:00",
    hora_fin: "10:00:00",
  },
  {
    id: "h2",
    espacio_id: "space-1",
    dia_semana: 1,
    hora_inicio: "11:00:00",
    hora_fin: "12:00:00",
  },
];

const dbReserva: DbReserva = {
  id: "booking-1",
  espacio_id: "space-1",
  usuario_id: "user-1",
  fecha: "2026-02-10",
  hora_inicio: "09:00:00",
  hora_fin: "10:00:00",
  estado_pago: "pagado",
  estado: "confirmada",
  es_gratuito: false,
  creada_por_admin: true,
  titulo: "Reunión",
  created_at: "2026-02-01T10:00:00Z",
  expires_at: null,
  espacio_nombre: "Sala",
  espacio_precio: 12,
  espacio_tipo: "fianza",
  usuario_nombre: "Ana",
  usuario_email: "ana@example.com",
  usuario_telefono: "600000000",
};

const dbPerfil: DbPerfil = {
  id: "user-1",
  nombre: "Ana",
  email: "ana@example.com",
  telefono: "600000000",
  codigo_postal: "22728",
  baneado: false,
  canc_max_por_mes: 5,
  canc_usadas_mes: 2,
  canc_mes: "2026-02",
  privacidad_aceptada: true,
};

describe("mapSpace", () => {
  it("transforma el espacio y agrupa los horarios por día", () => {
    const space = mapSpace(dbSpace, horarios, ["usuario"]);

    expect(space).toMatchObject({
      id: "space-1",
      name: "Sala",
      description: "Descripción",
      capacity: null,
      slotsPerTime: 2,
      price: 12,
      isFree: false,
      tipo: "fianza",
      allowedRoles: ["usuario"],
      oculto: false,
      activo: true,
    });
    expect(space.schedule.lunes).toEqual({
      isOpen: true,
      slots: [
        { id: "h1", start: "09:00", end: "10:00" },
        { id: "h2", start: "11:00", end: "12:00" },
      ],
    });
    expect(space.schedule.martes).toEqual({ isOpen: false, slots: [] });
  });

  it("normaliza tipos desconocidos y valores nulos", () => {
    const space = mapSpace(
      {
        ...dbSpace,
        tipo: "otro",
        aforo_por_reserva: 15,
        activo: false,
        oculto: true,
      },
      [],
      [],
    );
    expect(space.tipo).toBe("normal");
    expect(space.capacity).toBe(15);
    expect(space.activo).toBe(false);
    expect(space.oculto).toBe(true);
    expect(space.price).toBe(12);
  });
});

describe("mapBooking", () => {
  it("traduce estados y datos relacionados de la base de datos", () => {
    const booking = mapBooking(dbReserva);
    expect(booking).toMatchObject({
      id: "booking-1",
      spaceId: "space-1",
      spaceName: "Sala",
      userId: "user-1",
      userName: "Ana",
      userEmail: "ana@example.com",
      userPhone: "600000000",
      date: "2026-02-10",
      slotStart: "09:00",
      slotEnd: "10:00",
      status: "confirmed",
      paymentStatus: "paid",
      isFree: false,
      spacePrice: 12,
      tipo: "fianza",
      titulo: "Reunión",
      createdByAdmin: true,
      expiresAt: null,
    });
  });

  it("traduce todos los estados conocidos", () => {
    const cases: Array<[DbReserva["estado"], Booking["status"]]> = [
      ["confirmada", "confirmed"],
      ["pendiente", "pending"],
      ["caducada", "expired"],
      ["cancelada", "cancelled"],
    ];
    for (const [estado, status] of cases) {
      expect(mapBooking({ ...dbReserva, estado }).status).toBe(status);
    }
  });

  it("usa valores por defecto y avisa de estados desconocidos", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const booking = mapBooking({
      ...dbReserva,
      estado: "desconocido" as DbReserva["estado"],
      estado_pago: "desconocido" as DbReserva["estado_pago"],
      expires_at: undefined,
    });
    expect(booking.status).toBe("cancelled");
    expect(booking.paymentStatus).toBe("expired");
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("mapPerfil", () => {
  it("deriva el rol admin a partir de los roles", () => {
    const user = mapPerfil(dbPerfil, ["usuario", "Administrador"]);
    expect(user.role).toBe("admin");
    expect(user.roles).toEqual(["usuario", "Administrador"]);
    expect(user.acceptedPrivacy).toBe(true);
    expect(user.cancMaxPorMes).toBe(5);
  });

  it("usa valores por defecto para un usuario normal", () => {
    const user = mapPerfil(
      {
        ...dbPerfil,
        canc_max_por_mes: undefined,
        canc_usadas_mes: undefined,
        canc_mes: undefined,
        privacidad_aceptada: undefined,
      },
      ["usuario"],
    );
    expect(user.role).toBe("user");
    expect(user.cancMaxPorMes).toBe(3);
    expect(user.cancUsadasMes).toBe(0);
    expect(user.cancMes).toBe("");
    expect(user.acceptedPrivacy).toBe(false);
    expect(user.createdAt).toBe("");
  });
});

describe("mapRol y spaceToDb", () => {
  it("mapea un rol", () => {
    expect(mapRol({ id: "r1", nombre: "admin" })).toEqual({
      id: "r1",
      name: "admin",
    });
  });

  it("convierte un espacio de frontend al formato de base de datos", () => {
    const space: Space = {
      id: "space-1",
      name: "Sala",
      description: "Descripción",
      capacity: 10,
      slotsPerTime: 1,
      price: 15,
      imageUrl: "/img.png",
      isFree: false,
      tipo: "fianza",
      allowedRoles: ["usuario"],
      oculto: false,
      activo: true,
      schedule: {
        lunes: {
          isOpen: true,
          slots: [
            { id: "s1", start: "09:00", end: "10:00" },
            { id: "s2", start: "11:00", end: "12:00" },
          ],
        },
        martes: { isOpen: false, slots: [] },
      },
    };

    const { espacio, horarios: result } = spaceToDb(space);
    expect(espacio).toMatchObject({
      nombre: "Sala",
      aforo_por_reserva: 10,
      num_reservas_disponibles: 1,
      precio_hora: 15,
      es_gratuito: false,
      tipo: "fianza",
      activo: true,
      oculto: false,
    });
    expect(result).toEqual([
      { dia_semana: 1, hora_inicio: "09:00:00", hora_fin: "10:00:00" },
      { dia_semana: 1, hora_inicio: "11:00:00", hora_fin: "12:00:00" },
    ]);
  });
});
