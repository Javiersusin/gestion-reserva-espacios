import { TODAY } from "@/constants";

export function uid(): string {
  return Math.random().toString(36).slice(2, 9);
}

export function fmt(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

export function parseD(s: string): Date {
  const [y,m,d] = s.split("-").map(Number);
  return new Date(y, m-1, d);
}

export function fmtDisp(s: string, opts?: Intl.DateTimeFormatOptions): string {
  return parseD(s).toLocaleDateString("es-ES", opts ?? { weekday:"long", day:"numeric", month:"long", year:"numeric" });
}

export function fmtShort(s: string): string {
  return parseD(s).toLocaleDateString("es-ES", { day:"numeric", month:"short" });
}

export function getWeekDates(weekOffset: number): Date[] {
  const d = new Date(TODAY);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day) + weekOffset * 7);
  return Array.from({length:7}, (_,i) => { const r = new Date(d); r.setDate(d.getDate()+i); return r; });
}

export function getMonthGrid(year: number, month: number): (Date|null)[] {
  const first = new Date(year, month, 1);
  const last = new Date(year, month+1, 0);
  const pad = (first.getDay() + 6) % 7;
  const grid: (Date|null)[] = Array(pad).fill(null);
  for (let i = 1; i <= last.getDate(); i++) grid.push(new Date(year, month, i));
  while (grid.length % 7) grid.push(null);
  return grid;
}

export function slotPrice(start: string, end: string, rate = 0): number {
  const [sh,sm] = start.split(":").map(Number);
  const [eh,em] = end.split(":").map(Number);
  const hours = ((eh*60+em) - (sh*60+sm)) / 60;
  if (rate > 0) return Math.round(hours * rate);
  return 0;
}

export function reservationPrice(start: string, end: string, hourlyRate: number): number {
  const [sh,sm] = start.split(":").map(Number);
  const [eh,em] = end.split(":").map(Number);
  const durationHours = Math.max(((eh * 60 + em) - (sh * 60 + sm)) / 60, 0);
  if (hourlyRate > 0) return Math.round(durationHours * hourlyRate);
  return 0;
}

export function cn(...cls: (string|boolean|undefined|null)[]): string {
  return cls.filter(Boolean).join(" ");
}

export function normalizeRoleName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function isSystemRole(name: string): boolean {
  return ["admin", "administrador", "usuario", "usuario normal"].includes(normalizeRoleName(name));
}

export function countRecurringDates(diasSemana: number[], fechaInicio: string, fechaFin: string, semanaAltas = false): number {
  if (!fechaInicio || !fechaFin) return 0;
  const start = new Date(fechaInicio + "T00:00:00");
  const end = new Date(fechaFin + "T23:59:59.999");
  let count = 0;
  const d = new Date(start);
  while (d <= end) {
    if (diasSemana.includes(d.getDay())) {
      if (!semanaAltas) {
        count++;
      } else {
        const weeksSinceStart = Math.floor((d.getTime() - start.getTime()) / (7 * 86400000));
        if (weeksSinceStart % 2 === 0) count++;
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return count;
}

export function bookingStatusBadge(
  isFree: boolean | undefined,
  status: string,
  paymentStatus: string,
  pendingPaidLabel = "Pendiente"
): { label: string; color: "green" | "amber" | "gray" } {
  if (isFree) {
    if (status === "confirmed") return { label: "Confirmado", color: "green" };
    if (status === "pending") return { label: "Pendiente", color: "amber" };
    return { label: "Cancelada", color: "gray" };
  }
  return paymentStatus === "paid"
    ? { label: "Pagado", color: "green" }
    : { label: pendingPaidLabel, color: "amber" };
}
