import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "./client";
import { Booking } from "@/types";
import { mapBooking } from "./mappers";
import { fmt } from "@/lib/utils";
import { TODAY } from "@/constants";

function extractConfirmError(message?: string): string {
  if (!message) return "No se ha podido confirmar la reserva.";
  if (message.includes("Sin disponibilidad")) return "No hay disponibilidad para esta franja.";
  return "No se ha podido confirmar la reserva.";
}

function isBookingEnded(b: { date: string; slotEnd: string; tipo?: string }): boolean {
  if (b.tipo === "fianza") return false;
  const now = new Date();
  const todayStr = fmt(now);
  const nowHHMM = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  return b.date < todayStr || (b.date === todayStr && b.slotEnd <= nowHHMM);
}

// Filtros de la consulta. El servidor devuelve sólo lo que se va a pintar:
// sin esto, al superar el tope de filas de PostgREST se perdían
// silenciosamente las más recientes, y con muchas filas la consulta tardaba
// cada vez más. Ver 013/README de rendimiento.
export type BookingsQuery = {
  /** 'YYYY-MM-DD' inclusive. */
  fechaDesde?: string | null;
  /** 'YYYY-MM-DD' inclusive. */
  fechaHasta?: string | null;
  spaceId?: string | null;
  /** null/undefined = todos los usuarios (según RLS). */
  usuarioId?: string | null;
  /** Estados en la BD: pendiente | confirmada | cancelada | rechazada | caducada. */
  estados?: string[] | null;
  /** Máximo de filas por petición; el resto se pide con `loadMore`. */
  pageSize?: number;
  order?: "asc" | "desc";
};

const DEFAULT_PAGE = 500;

export function useBookings(enabled = true, query: BookingsQuery = {}) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const fromRef = useRef(0);

  const {
    fechaDesde = null,
    fechaHasta = null,
    spaceId = null,
    usuarioId = null,
    estados = null,
    pageSize = DEFAULT_PAGE,
    order = "desc",
  } = query;

  const queryKey = [
    enabled ? "1" : "0",
    fechaDesde ?? "",
    fechaHasta ?? "",
    spaceId ?? "",
    usuarioId ?? "",
    (estados ?? []).join(","),
    String(pageSize),
    order,
  ].join("|");

  // Se lee en un ref para que `runQuery` no cambie de identidad en cada
  // render (los arrays de `estados` se crean literales en cada llamada).
  const paramsRef = useRef({ spaceId, usuarioId, estados, fechaDesde, fechaHasta, pageSize, order });
  paramsRef.current = { spaceId, usuarioId, estados, fechaDesde, fechaHasta, pageSize, order };

  const runQuery = useCallback(async (append: boolean): Promise<boolean> => {
    if (!supabase) return false;
    const p = paramsRef.current;

    const from = append ? fromRef.current : 0;
    let q = supabase
      .from("reservas")
      .select("*, espacios!inner(nombre, precio_hora, tipo), perfiles!inner(nombre, email, telefono)");

    if (p.spaceId) q = q.eq("espacio_id", p.spaceId);
    if (p.usuarioId) q = q.eq("usuario_id", p.usuarioId);
    if (p.estados && p.estados.length > 0) q = q.in("estado", p.estados);
    if (p.fechaDesde) q = q.gte("fecha", p.fechaDesde);
    if (p.fechaHasta) q = q.lte("fecha", p.fechaHasta);

    const { data, error } = await q
      .order("fecha", { ascending: p.order === "asc" })
      .order("id", { ascending: true })
      .range(from, from + p.pageSize - 1);

    if (error) {
      console.error("[useBookings] fetch error:", error.message);
      return false;
    }

    const rows: Booking[] = (data ?? []).map((r: any) => mapBooking({
      id: r.id,
      espacio_id: r.espacio_id,
      usuario_id: r.usuario_id,
      fecha: r.fecha,
      hora_inicio: r.hora_inicio,
      hora_fin: r.hora_fin,
      estado_pago: r.estado_pago,
      estado: r.estado,
      es_gratuito: r.es_gratuito,
      creada_por_admin: r.creada_por_admin,
      titulo: r.titulo,
      created_at: r.created_at,
      espacio_nombre: r.espacios?.nombre,
      espacio_precio: r.espacios?.precio_hora,
      espacio_tipo: r.espacios?.tipo,
      usuario_nombre: r.perfiles?.nombre,
      usuario_email: r.perfiles?.email,
      usuario_telefono: r.perfiles?.telefono,
      expires_at: r.expires_at,
    }));

    // Las confirmadas cuyo horario ya pasó se marcan como caducadas en
    // memoria. Antes se escribía en la BD en cada carga, lo que suponía un
    // UPDATE sobre todas las confirmadas pasadas de la tabla.
    for (const b of rows) {
      if (b.status === "confirmed" && isBookingEnded({ date: b.date, slotEnd: b.slotEnd, tipo: b.tipo })) {
        b.status = "expired";
      }
    }

    fromRef.current = from + (data?.length ?? 0);
    setHasMore((data?.length ?? 0) >= p.pageSize);
    setBookings(prev => append ? [...prev, ...rows] : rows);
    return true;
  }, [queryKey]);

  const fetchBookings = useCallback(async () => {
    if (!enabled) { setBookings([]); setHasMore(false); setLoading(false); return; }
    fromRef.current = 0;
    const ok = await runQuery(false);
    if (!ok) setHasMore(false);
    setLoading(false);
  }, [enabled, runQuery]);

  const loadMore = useCallback(async () => {
    if (!enabled || loading) return;
    setLoading(true);
    await runQuery(true);
    setLoading(false);
  }, [enabled, loading, runQuery]);

  useEffect(() => { fetchBookings(); }, [fetchBookings, queryKey]);

  const createBooking = useCallback(async (params: {
    spaceId: string; userId: string; date: string;
    slotStart: string; slotEnd: string; isFree: boolean;
    titulo?: string;
  }): Promise<{ booking: Booking | null; error?: string }> => {
    if (!supabase) return { booking: null, error: "Supabase no está configurado" };

    const { data, error } = await supabase.rpc("reservar_espacio", {
      p_espacio_id: params.spaceId,
      p_usuario_id: params.userId,
      p_fecha: params.date,
      p_hora_inicio: params.slotStart + ":00",
      p_hora_fin: params.slotEnd + ":00",
      p_es_gratuito: params.isFree,
      p_titulo: params.titulo ?? "",
    });

    if (error) {
      const msg =
        error.message.includes("solapamiento") || error.message.includes("overlap") ? "Esta franja horaria ya está reservada. Elige otra." :
        error.message.includes("horario") || error.message.includes("apertura") ? "Esta franja no está dentro del horario de apertura del espacio." :
        error.message.includes("aforo") || error.message.includes("capacity") || error.message.includes("Sin disponibilidad") ? "No hay suficiente aforo disponible en esta franja." :
        "No se ha podido crear la reserva. Inténtalo de nuevo.";
      return { booking: null, error: msg };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { booking: null, error: row.error };

    // De pago → se pone en pendiente para que el usuario pague
    if (!params.isFree) {
      await supabase.from("reservas").update({ estado: "pendiente" }).eq("id", row.reserva_id);
    }

    await fetchBookings();

    const { data: latest } = await supabase
      .from("reservas")
      .select("*, espacios!inner(nombre, precio_hora, tipo), perfiles!inner(nombre, email, telefono)")
      .eq("id", row.reserva_id)
      .single();

    if (!latest) return { booking: null };

    const booking = mapBooking({
      id: latest.id,
      espacio_id: latest.espacio_id,
      usuario_id: latest.usuario_id,
      fecha: latest.fecha,
      hora_inicio: latest.hora_inicio,
      hora_fin: latest.hora_fin,
      estado_pago: latest.estado_pago,
      estado: latest.estado,
      es_gratuito: latest.es_gratuito,
      creada_por_admin: latest.creada_por_admin,
      titulo: (latest as any).titulo,
      created_at: latest.created_at,
      espacio_nombre: (latest as any).espacios?.nombre,
      espacio_precio: (latest as any).espacios?.precio_hora,
      espacio_tipo: (latest as any).espacios?.tipo,
      usuario_nombre: (latest as any).perfiles?.nombre,
      usuario_email: (latest as any).perfiles?.email,
      usuario_telefono: (latest as any).perfiles?.telefono,
      expires_at: latest.expires_at,
    });

    return { booking };
  }, [fetchBookings]);

  const createAdminBooking = useCallback(async (params: {
    spaceId: string; userId: string; date: string;
    slotStart: string; slotEnd: string;
    status: "confirmed" | "pending";
    paymentStatus: "paid" | "pending";
    titulo?: string;
    isFree: boolean;
  }): Promise<{ booking: Booking | null; error?: string }> => {
    if (!supabase) return { booking: null, error: "Supabase no está configurado" };

    const dbStatus = params.status === "confirmed" ? "confirmada" : "pendiente";
    const dbPayment = params.paymentStatus === "paid" ? "pagado" : "pendiente";

    const { data, error } = await supabase.rpc("reservar_espacio", {
      p_espacio_id: params.spaceId,
      p_usuario_id: params.userId,
      p_fecha: params.date,
      p_hora_inicio: params.slotStart + ":00",
      p_hora_fin: params.slotEnd + ":00",
      p_es_gratuito: params.isFree,
      p_titulo: params.titulo ?? "",
      p_estado: dbStatus,
      p_estado_pago: dbPayment,
    });

    if (error) {
      const msg =
        error.message.includes("solapamiento") || error.message.includes("overlap") ? "Esta franja horaria ya está reservada. Elige otra." :
        error.message.includes("horario") || error.message.includes("apertura") ? "Esta franja no está dentro del horario de apertura del espacio." :
        error.message.includes("aforo") || error.message.includes("capacity") || error.message.includes("Sin disponibilidad") ? "No hay suficiente aforo disponible en esta franja." :
        error.message.includes("Permiso denegado") ? "No tienes permisos de administrador." :
        "No se ha podido crear la reserva. Inténtalo de nuevo.";
      return { booking: null, error: msg };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { booking: null, error: row.error };

    await fetchBookings();

    const { data: latest } = await supabase
      .from("reservas")
      .select("*, espacios!inner(nombre, precio_hora, tipo), perfiles!inner(nombre, email, telefono)")
      .eq("id", row.reserva_id)
      .single();

    if (!latest) return { booking: null };

    const booking = mapBooking({
      id: latest.id,
      espacio_id: latest.espacio_id,
      usuario_id: latest.usuario_id,
      fecha: latest.fecha,
      hora_inicio: latest.hora_inicio,
      hora_fin: latest.hora_fin,
      estado_pago: latest.estado_pago,
      estado: latest.estado,
      es_gratuito: latest.es_gratuito,
      creada_por_admin: latest.creada_por_admin,
      titulo: (latest as any).titulo,
      created_at: latest.created_at,
      espacio_nombre: (latest as any).espacios?.nombre,
      espacio_precio: (latest as any).espacios?.precio_hora,
      espacio_tipo: (latest as any).espacios?.tipo,
      usuario_nombre: (latest as any).perfiles?.nombre,
      usuario_email: (latest as any).perfiles?.email,
      usuario_telefono: (latest as any).perfiles?.telefono,
      expires_at: null,
    });

    return { booking };
  }, [fetchBookings]);

  const confirmFreeBooking = useCallback(async (bookingId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase
      .from("reservas")
      .update({ estado: "confirmada", estado_pago: "pagado" })
      .eq("id", bookingId)
      .eq("es_gratuito", true);
    if (error) return { error: extractConfirmError(error.message) };
    setBookings(bs => bs.map(b => b.id === bookingId ? { ...b, status: "confirmed", paymentStatus: "paid" } : b));
    return {};
  }, []);

  const rejectFreeBooking = useCallback(async (bookingId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase
      .from("reservas")
      .update({ estado: "cancelada", estado_pago: "expirada" })
      .eq("id", bookingId)
      .eq("es_gratuito", true);
    if (error) return { error: "No se ha podido rechazar la reserva." };
    setBookings(bs => bs.map(b => b.id === bookingId ? { ...b, status: "cancelled", paymentStatus: "expired" } : b));
    return {};
  }, []);

  const confirmPaidBooking = useCallback(async (bookingId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase
      .from("reservas")
      .update({ estado: "confirmada", estado_pago: "pagado" })
      .eq("id", bookingId)
      .eq("es_gratuito", false);
    if (error) return { error: extractConfirmError(error.message) };
    setBookings(bs => bs.map(b => b.id === bookingId ? { ...b, status: "confirmed", paymentStatus: "paid" } : b));
    return {};
  }, []);

  const rejectPaidBooking = useCallback(async (bookingId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase
      .from("reservas")
      .update({ estado: "cancelada", estado_pago: "expirada" })
      .eq("id", bookingId)
      .eq("es_gratuito", false);
    if (error) return { error: "No se ha podido rechazar la reserva." };
    setBookings(bs => bs.map(b => b.id === bookingId ? { ...b, status: "cancelled", paymentStatus: "expired" } : b));
    return {};
  }, []);

  const cancelBooking = useCallback(async (id: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { data, error } = await supabase.rpc("cancelar_reserva", { p_reserva_id: id });
    if (error) return { error: error.message };
    if (data) return { error: data as string };
    setBookings(bs => bs.map(b => b.id === id ? { ...b, status: "cancelled" } : b));
    fetchBookings();
    return {};
  }, [fetchBookings]);

  const confirmBooking = useCallback(async (bookingId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase
      .from("reservas")
      .update({ estado: "confirmada", estado_pago: "pagado" })
      .eq("id", bookingId)
      .eq("estado", "pendiente");
    if (error) return { error: extractConfirmError(error.message) };
    await fetchBookings();
    return {};
  }, [fetchBookings]);

  const deleteBooking = useCallback(async (id: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("reservas").update({ estado: "cancelada" }).eq("id", id);
    if (error) return { error: "No se ha podido eliminar la reserva." };
    setBookings(bs => bs.map(b => b.id === id ? { ...b, status: "cancelled" } : b));
    fetchBookings();
    return {};
  }, [fetchBookings]);

  const updateTitulo = useCallback(async (id: string, titulo: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("reservas").update({ titulo }).eq("id", id);
    if (error) return { error: "No se ha podido actualizar el título." };
    setBookings(bs => bs.map(b => b.id === id ? { ...b, titulo } : b));
    return {};
  }, []);

  return {
    bookings, loading, hasMore, loadMore,
    createBooking, createAdminBooking, confirmBooking, confirmFreeBooking,
    rejectFreeBooking, confirmPaidBooking, rejectPaidBooking, cancelBooking,
    deleteBooking, updateTitulo, refresh: fetchBookings,
  };
}
