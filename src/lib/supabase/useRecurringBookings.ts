import { useState, useEffect, useCallback } from "react";
import { supabase } from "./client";
import { RecurringBooking } from "@/types";

function countRecurringDates(diasSemana: number[], fechaInicio: string, fechaFin: string, semanaAltas = false): number {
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

function mapRecurring(r: any): RecurringBooking {
  const semanaAltas = r.semana_altas ?? false;
  return {
    id: r.id,
    grupoId: r.grupo_id ?? r.id,
    spaceId: r.espacio_id,
    spaceName: r.espacios?.nombre ?? "",
    userId: r.usuario_id,
    userName: r.perfiles?.nombre ?? "",
    userEmail: r.perfiles?.email ?? "",
    diasSemana: r.dias_semana,
    slotStart: r.hora_inicio.substring(0, 5),
    slotEnd: r.hora_fin.substring(0, 5),
    fechaInicio: r.fecha_inicio,
    fechaFin: r.fecha_fin,
    estado: r.estado,
    createdAt: r.created_at,
    totalDates: countRecurringDates(r.dias_semana, r.fecha_inicio, r.fecha_fin, semanaAltas),
    titulo: r.titulo || "",
    createdByAdmin: r.creada_por_admin ?? false,
    semanaAltas,
  };
}

export function useRecurringBookings(enabled = true, refreshKey?: string) {
  const [recurringBookings, setRecurringBookings] = useState<RecurringBooking[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRecurring = useCallback(async () => {
    if (!supabase) return;

    // Paginación: Supabase/PostgREST cortan cada consulta en `Max rows`
    // (1000 por defecto). Sin pasar por páginas se perdían filas.
    const PAGE = 1000;
    const rows: any[] = [];
    let from = 0;

    for (;;) {
      const { data, error } = await supabase
        .from("reservas_recurrentes")
        .select("*, espacios!inner(nombre), perfiles!inner(nombre, email)")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);

      if (error) {
        console.error("[useRecurringBookings] fetch error:", error.message);
        setLoading(false);
        return;
      }
      if (data && data.length > 0) rows.push(...data);
      if (!data || data.length < PAGE) break;
      from += PAGE;
    }

    setRecurringBookings(rows.map(mapRecurring));
    setLoading(false);
  }, []);

  useEffect(() => { if (enabled) fetchRecurring(); else setLoading(false); }, [fetchRecurring, enabled, refreshKey]);

  const createRecurringBooking = useCallback(async (params: {
    spaceId: string; userId: string;
    diasSemana: number[]; slotStart: string; slotEnd: string;
    fechaInicio: string; fechaFin: string;
    titulo?: string;
    estadoPago?: "paid" | "pending";
    semanaAltas?: boolean;
  }): Promise<{ recurring: RecurringBooking | null; error?: string; confirmada?: boolean }> => {
    if (!supabase) return { recurring: null, error: "Supabase no está configurado" };

    const { data, error } = await supabase.rpc("crear_reserva_recurrente", {
      p_espacio_id: params.spaceId,
      p_usuario_id: params.userId,
      p_dias_semana: params.diasSemana,
      p_hora_inicio: params.slotStart + ":00",
      p_hora_fin: params.slotEnd + ":00",
      p_fecha_inicio: params.fechaInicio,
      p_fecha_fin: params.fechaFin,
      p_titulo: params.titulo ?? "",
      p_estado_pago: params.estadoPago === "paid" ? "pagado" : "pendiente",
      p_semana_altas: params.semanaAltas ?? false,
    });

    if (error) {
      const msg =
        error.message.includes("horario") || error.message.includes("apertura") ? "Esta franja no está dentro del horario de apertura del espacio." :
        error.message.includes("Ya existe una solicitud recurrente") ? "Ya existe una solicitud recurrente con estas franjas y fechas." :
        "No se ha podido crear la solicitud recurrente.";
      return { recurring: null, error: msg };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { recurring: null, error: row.error };
    if (!row?.recurrente_id) return { recurring: null, error: "No se ha podido crear la solicitud recurrente." };

    await fetchRecurring();

    const { data: latest } = await supabase
      .from("reservas_recurrentes")
      .select("*, espacios!inner(nombre), perfiles!inner(nombre, email)")
      .eq("id", row.recurrente_id)
      .single();

    if (!latest) return { recurring: null, error: "No se ha podido verificar la solicitud creada." };

    const mapped = mapRecurring(latest);
    setRecurringBookings(bs => [mapped, ...bs.filter(b => b.id !== mapped.id)]);

    return { recurring: mapped, confirmada: mapped.estado === "confirmada" };
  }, [fetchRecurring]);

  const createRecurringBookingsMulti = useCallback(async (params: {
    spaceId: string; userId: string;
    diasSemana: number[];
    slots: { start: string; end: string }[];
    fechaInicio: string; fechaFin: string;
    titulo?: string;
    estadoPago?: "paid" | "pending";
    semanaAltas?: boolean;
  }): Promise<{ error?: string; created: number }> => {
    if (!supabase) return { error: "Supabase no está configurado", created: 0 };

    const { data, error } = await supabase.rpc("crear_reservas_recurrentes_multi", {
      p_espacio_id: params.spaceId,
      p_usuario_id: params.userId,
      p_dias_semana: params.diasSemana,
      p_slots: params.slots.map(s => ({ start: s.start + ":00", end: s.end + ":00" })),
      p_fecha_inicio: params.fechaInicio,
      p_fecha_fin: params.fechaFin,
      p_titulo: params.titulo ?? "",
      p_estado_pago: params.estadoPago === "paid" ? "pagado" : "pendiente",
      p_semana_altas: params.semanaAltas ?? false,
    });

    if (error) {
      const msg =
        error.message.includes("horario") || error.message.includes("apertura") ? "Esta franja no está dentro del horario de apertura del espacio." :
        error.message.includes("Ya existe una solicitud recurrente") ? "Ya existe una solicitud recurrente con estas franjas y fechas." :
        "No se ha podido crear la solicitud recurrente.";
      return { error: msg, created: 0 };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { error: row.error, created: 0 };
    if (!row?.recurrente_ids) return { error: "No se ha podido crear la solicitud recurrente.", created: 0 };

    await fetchRecurring();
    return { created: row.recurrente_ids.length };
  }, [fetchRecurring]);

  const confirmRecurring = useCallback(async (grupoId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { data, error } = await supabase.rpc("confirmar_recurrente_grupo", {
      p_bloque_id: grupoId,
    });
    if (error) return { error: error.message || "No se ha podido confirmar el bloque recurrente." };

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { error: row.error };

    setRecurringBookings(bs => bs.map(b => b.grupoId === grupoId ? { ...b, estado: "confirmada" } : b));
    return {};
  }, []);

  const rejectRecurring = useCallback(async (grupoId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { data, error } = await supabase.rpc("rechazar_recurrente_grupo", {
      p_bloque_id: grupoId,
    });
    if (error) return { error: error.message || "No se ha podido rechazar el bloque recurrente." };

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { error: row.error };

    setRecurringBookings(bs => bs.map(b => b.grupoId === grupoId ? { ...b, estado: "rechazada" } : b));
    return {};
  }, []);

  const cancelRecurringGroup = useCallback(async (grupoId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { data, error } = await supabase.rpc("cancelar_bloque_recurrente", {
      p_bloque_id: grupoId,
    });
    if (error) return { error: error.message || "No se ha podido eliminar el bloque recurrente." };

    const row = Array.isArray(data) ? data[0] : data;
    if (row?.error) return { error: row.error };

    setRecurringBookings(bs => bs.map(b => b.grupoId === grupoId ? { ...b, estado: "cancelada" } : b));
    return {};
  }, []);

  return { recurringBookings, loading, createRecurringBooking, createRecurringBookingsMulti, confirmRecurring, rejectRecurring, cancelRecurringGroup, refresh: fetchRecurring };
}
