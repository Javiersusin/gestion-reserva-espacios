import { DaySchedule } from "@/types";

export const TODAY = new Date();
export const DAYS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"] as const;
export const DAY_LABELS: Record<string, string> = {
  lunes: "Lunes", martes: "Martes", miercoles: "Miércoles",
  jueves: "Jueves", viernes: "Viernes", sabado: "Sábado", domingo: "Domingo",
};
export const DAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
export const JS_DAY_TO_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
export const JS_TO_KEY: Record<number, string> = {
  0: "domingo", 1: "lunes", 2: "martes", 3: "miercoles",
  4: "jueves", 5: "viernes", 6: "sabado",
};
export const MONTH_NAMES = ["Enero","Febrero","Marzo","Abril","Mayo","Junio",
  "Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

let slotIdCounter = 0;
function slotId(): string { return `tmp_${++slotIdCounter}`; }

export function mkSched(ov: Partial<Record<string, DaySchedule>> = {}): Record<string, DaySchedule> {
  return {
    lunes:     { isOpen: true,  slots: [{id:slotId(),start:"09:00",end:"11:00"},{id:slotId(),start:"11:00",end:"13:00"},{id:slotId(),start:"15:00",end:"17:00"}] },
    martes:    { isOpen: true,  slots: [{id:slotId(),start:"09:00",end:"11:00"},{id:slotId(),start:"11:00",end:"13:00"},{id:slotId(),start:"15:00",end:"17:00"}] },
    miercoles: { isOpen: true,  slots: [{id:slotId(),start:"09:00",end:"11:00"},{id:slotId(),start:"11:00",end:"13:00"}] },
    jueves:    { isOpen: true,  slots: [{id:slotId(),start:"09:00",end:"11:00"},{id:slotId(),start:"11:00",end:"13:00"},{id:slotId(),start:"15:00",end:"17:00"}] },
    viernes:   { isOpen: true,  slots: [{id:slotId(),start:"09:00",end:"11:00"},{id:slotId(),start:"11:00",end:"13:00"}] },
    sabado:    { isOpen: false, slots: [] },
    domingo:   { isOpen: false, slots: [] },
    ...ov,
  };
}
