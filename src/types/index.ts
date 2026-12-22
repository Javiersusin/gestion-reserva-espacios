export type Page =
  | "login" | "register" | "forgot-password" | "reset-password" | "error-403"
  | "admin-dashboard" | "admin-spaces" | "admin-space-form"
  | "admin-space-calendar" | "admin-solicitudes" | "admin-users" | "admin-roles"
  | "user-spaces" | "user-space-calendar"
  | "user-booking-confirm"
  | "user-my-bookings" | "user-profile";

export interface Role { id: string; name: string; }

export interface TimeSlot { id: string; start: string; end: string; }
export interface DaySchedule { isOpen: boolean; slots: TimeSlot[]; }

export interface Space {
  id: string;
  name: string;
  description: string;
  capacity: number | null;
  slotsPerTime: number;
  price: number;
  schedule: Record<string, DaySchedule>;
  imageUrl: string;
  isFree: boolean;
  tipo: "normal" | "fianza";
  allowedRoles: string[];
  oculto: boolean;
  activo: boolean;
  /** 017: valor leído al abrir el formulario; sirve para detectar
   *  ediciones simultáneas en `guardar_espacio`. */
  updatedAt?: string | null;
}

export interface DateBlock {
  id: string;
  spaceId: string;
  fechaInicio: string;
  fechaFin: string;
}

export interface RecurringBooking {
  id: string;
  grupoId: string;
  spaceId: string;
  spaceName: string;
  userId: string;
  userName: string;
  userEmail: string;
  diasSemana: number[];
  slotStart: string;
  slotEnd: string;
  fechaInicio: string;
  fechaFin: string;
  estado: "pendiente" | "confirmada" | "rechazada" | "cancelada";
  createdAt: string;
  totalDates: number;
  titulo?: string;
  createdByAdmin?: boolean;
  semanaAltas?: boolean;
}

export interface Booking {
  id: string;

  spaceId: string;
  spaceName: string;

  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string;

  date: string;
  slotStart: string;
  slotEnd: string;

  status:
    | "pending"
    | "confirmed"
    | "cancelled"
    | "expired";

  paymentStatus:
    | "pending"
    | "paid"
    | "expired";

  isFree?: boolean;
  spacePrice?: number;
  tipo?: "normal" | "fianza";

  titulo?: string;

  createdAt: string;
  expiresAt?: string | null;
  createdByAdmin?: boolean;
}

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
  createdAt: string;
  isBanned: boolean;
  postalCode: string;
  phone: string;
  roles: string[];
  cancMaxPorMes: number;
  cancUsadasMes: number;
  cancMes: string;
  acceptedPrivacy: boolean;
}
