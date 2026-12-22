import { describe, expect, it } from "vitest";
import {
  bookingStatusBadge,
  cn,
  countRecurringDates,
  fmt,
  fmtDisp,
  fmtShort,
  getMonthGrid,
  getWeekDates,
  isSystemRole,
  normalizeRoleName,
  parseD,
  reservationPrice,
  slotPrice,
  uid,
} from "@/lib/utils";

describe("fechas", () => {
  it("formatea una fecha local como YYYY-MM-DD", () => {
    expect(fmt(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(fmt(new Date(2026, 11, 31))).toBe("2026-12-31");
  });

  it("parsea YYYY-MM-DD sin desplazar el día por zona horaria", () => {
    const parsed = parseD("2026-03-08");
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(2);
    expect(parsed.getDate()).toBe(8);
  });

  it("genera la rejilla de un mes con huecos al principio y al final", () => {
    const grid = getMonthGrid(2026, 9); // octubre de 2026
    const firstWeekdayMondayBased = (new Date(2026, 9, 1).getDay() + 6) % 7;
    expect(grid.length % 7).toBe(0);
    expect(grid.filter(Boolean)).toHaveLength(31);
    expect(grid.findIndex(Boolean)).toBe(firstWeekdayMondayBased);
    expect(fmt(grid.find(Boolean) as Date)).toBe("2026-10-01");
  });

  it("devuelve semanas de lunes a domingo", () => {
    const week = getWeekDates(0);
    expect(week).toHaveLength(7);
    expect(week[0].getDay()).toBe(1);
    expect(week[6].getDay()).toBe(0);
    const next = getWeekDates(1);
    const diffDays = Math.round((next[0].getTime() - week[0].getTime()) / 86_400_000);
    expect(diffDays).toBe(7);
  });

  it("formatea fechas para mostrar en español", () => {
    expect(fmtDisp("2026-01-05")).toContain("2026");
    expect(fmtDisp("2026-01-05", { day: "numeric", month: "long" })).toContain("enero");
    expect(fmtShort("2026-01-05")).toContain("5");
  });
});

describe("precios", () => {
  it("calcula el precio de una franja por horas", () => {
    expect(slotPrice("09:00", "11:30", 10)).toBe(25);
    expect(slotPrice("09:00", "10:00", 0)).toBe(0);
    expect(reservationPrice("09:00", "11:30", 10)).toBe(25);
  });

  it("no devuelve precios negativos si la franja está invertida", () => {
    expect(reservationPrice("11:00", "09:00", 10)).toBe(0);
  });
});

describe("utilidades de presentación", () => {
  it("une clases truthy y descarta vacíos", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
    expect(cn()).toBe("");
    // `true` no se descarta: el helper sólo filtra falsy.
    expect(cn("a", true)).toBe("a true");
  });

  it("normaliza nombres de rol con espacios y tildes", () => {
    expect(normalizeRoleName("  Administrador ")).toBe("administrador");
    expect(normalizeRoleName("Usuario Normal")).toBe("usuario normal");
    expect(normalizeRoleName("Técnico")).toBe("tecnico");
  });

  it("reconoce sólo los roles de sistema", () => {
    expect(isSystemRole("admin")).toBe(true);
    expect(isSystemRole("Administrador")).toBe(true);
    expect(isSystemRole("usuario normal")).toBe(true);
    expect(isSystemRole("socorrista")).toBe(false);
  });

  it("genera identificadores cortos", () => {
    const first = uid();
    expect(first).toHaveLength(7);
    expect(first).toMatch(/^[a-z0-9]+$/);
  });
});

describe("reservas", () => {
  it("cuenta las fechas recurrentes de un rango", () => {
    expect(countRecurringDates([1], "2026-01-05", "2026-01-18")).toBe(2);
    expect(countRecurringDates([], "2026-01-05", "2026-01-18")).toBe(0);
    expect(countRecurringDates([1], "", "2026-01-18")).toBe(0);
  });

  it("en modo quincenal sólo cuenta la primera semana de cada dos", () => {
    expect(countRecurringDates([1], "2026-01-05", "2026-01-18", true)).toBe(1);
    expect(countRecurringDates([1], "2026-01-05", "2026-02-01", true)).toBe(2);
  });

  it("elige la etiqueta del estado de una reserva gratuita", () => {
    expect(bookingStatusBadge(true, "confirmed", "pending")).toEqual({
      label: "Confirmado",
      color: "green",
    });
    expect(bookingStatusBadge(true, "pending", "pending")).toEqual({
      label: "Pendiente",
      color: "amber",
    });
    expect(bookingStatusBadge(true, "cancelled", "pending")).toEqual({
      label: "Cancelada",
      color: "gray",
    });
  });

  it("usa el estado de pago en reservas no gratuitas", () => {
    expect(bookingStatusBadge(false, "pending", "paid")).toEqual({
      label: "Pagado",
      color: "green",
    });
    expect(
      bookingStatusBadge(false, "pending", "pending", "Pago pendiente"),
    ).toEqual({ label: "Pago pendiente", color: "amber" });
  });
});
