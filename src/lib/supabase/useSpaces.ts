import { useState, useEffect, useCallback } from "react";
import { supabase } from "./client";
import { Space, DateBlock } from "@/types";
import { mapSpace, spaceToDb, DbRol } from "./mappers";
import { normalizeRoleName } from "@/lib/utils";

function logError(context: string, err: unknown) {
  if (import.meta.env.PROD) {
    console.error(`[useSpaces] ${context}:`, err instanceof Error ? err.message : err);
  } else {
    console.error(`[useSpaces] ${context}:`, err);
  }
}

export function useSpaces(enabled = true) {
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [bloqueos, setBloqueos] = useState<DateBlock[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchSpaces = useCallback(async () => {
    if (!supabase) return;

    const { data: espacios, error: espaciosError } = await supabase.from("espacios").select("*").eq("activo", true);
    if (espaciosError) {
      logError("fetch espacios", espaciosError);
      setLoading(false);
      return;
    }
    if (!espacios || espacios.length === 0) { setSpaces([]); setLoading(false); return; }

    const espacioIds = espacios.map((e: DbSpace) => e.id);

    const { data: horarios, error: horariosError } = await supabase.from("espacio_horario").select("*").in("espacio_id", espacioIds);
    if (horariosError) logError("fetch horarios", horariosError);

    const horariosMap = new Map<string, DbSpaceHorario[]>();
    for (const h of (horarios ?? []) as DbSpaceHorario[]) {
      if (!horariosMap.has(h.espacio_id)) horariosMap.set(h.espacio_id, []);
      horariosMap.get(h.espacio_id)!.push(h);
    }

    const { data: espacioRoles, error: erError } = await supabase.from("espacio_roles").select("espacio_id, rol_id").in("espacio_id", espacioIds);
    if (erError) logError("fetch espacio_roles", erError);

    const rolIds = [...new Set((espacioRoles ?? []).map((er: any) => er.rol_id))];
    let rolesMap = new Map<string, string[]>();
    if (rolIds.length > 0) {
      const { data: rolesData } = await supabase.from("roles").select("id, nombre").in("id", rolIds);
      const roleNameById = new Map<string, string>((rolesData ?? []).map((r: any) => [r.id, r.nombre]));
      for (const er of (espacioRoles ?? []) as any[]) {
        if (!rolesMap.has(er.espacio_id)) rolesMap.set(er.espacio_id, []);
        const roleName = roleNameById.get(er.rol_id);
        if (roleName) rolesMap.get(er.espacio_id)!.push(roleName);
      }
    }

    const mapped = espacios.map((e: DbSpace) =>
      mapSpace(e, horariosMap.get(e.id) ?? [], rolesMap.get(e.id) ?? [])
    );
    setSpaces(mapped);

    // Cargar bloqueos
    const { data: bloqueosData } = await supabase
      .from("espacio_bloqueos")
      .select("*")
      .in("espacio_id", espacioIds);
    setBloqueos((bloqueosData ?? []).map((b: any) => ({
      id: b.id,
      spaceId: b.espacio_id,
      fechaInicio: b.fecha_inicio,
      fechaFin: b.fecha_fin,
    })));

    setLoading(false);
  }, []);

  useEffect(() => {
    if (enabled) fetchSpaces();
    else setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const saveSpace = useCallback(async (space: Space): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };

    const { espacio, horarios } = spaceToDb(space);
    const isNew = !space.id;

    // 017: espacio + horarios + roles se guardan en UNA sola RPC
    // atómica (guardar_espacio). Antes eran varias peticiones con
    // "rollback" manual y un fallo a mitad dejaba el espacio a medias.
    const { data: allRoles, error: rolesError } = await supabase.from("roles").select("*");
    if (rolesError) {
      logError("roles para guardar_espacio", rolesError);
      return { error: "Error al guardar el espacio. Inténtalo de nuevo." };
    }

    const normalizedAllowedRoles = space.allowedRoles.map(normalizeRoleName);
    const roleIds = (allRoles ?? [])
      .filter((r: DbRol) => normalizedAllowedRoles.includes(normalizeRoleName(r.nombre)))
      .map((r: DbRol) => r.id);

    const { data, error } = await supabase.rpc("guardar_espacio", {
      p_espacio: espacio,
      p_espacio_id: isNew ? null : space.id,
      p_horarios: horarios,
      p_roles: roleIds,
      p_updated_at: space.updatedAt ?? null,
    });

    if (error) {
      logError("guardar_espacio", error);
      return { error: "Error al guardar el espacio. Inténtalo de nuevo." };
    }

    const row = Array.isArray(data) ? data[0] : data;
    // Errores de validación o de edición simultánea (updated_at).
    if (row?.error) return { error: row.error as string };

    await fetchSpaces();
    return {};
  }, [fetchSpaces, spaces]);

  const deleteSpace = useCallback(async (id: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("espacios").delete().eq("id", id);
    if (error) {
      logError("delete espacio", error);
      return { error: "Error al eliminar el espacio. Inténtalo de nuevo." };
    }
    await fetchSpaces();
    return {};
  }, [fetchSpaces]);

  const toggleOculto = useCallback(async (spaceId: string, current: boolean): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("espacios").update({ oculto: !current }).eq("id", spaceId);
    if (error) return { error: "Error al cambiar visibilidad." };
    await fetchSpaces();
    return {};
  }, [fetchSpaces]);

  const addBloqueo = useCallback(async (spaceId: string, fechaInicio: string, fechaFin: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("espacio_bloqueos").insert({
      espacio_id: spaceId,
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
    });
    if (error) return { error: "Error al bloquear fechas." };
    await fetchSpaces();
    return {};
  }, [fetchSpaces]);

  const removeBloqueo = useCallback(async (bloqueoId: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("espacio_bloqueos").delete().eq("id", bloqueoId);
    if (error) return { error: "Error al eliminar bloqueo." };
    setBloqueos(bs => bs.filter(b => b.id !== bloqueoId));
    return {};
  }, []);

  return { spaces, bloqueos, loading, saveSpace, deleteSpace, toggleOculto, addBloqueo, removeBloqueo, refresh: fetchSpaces };
}
