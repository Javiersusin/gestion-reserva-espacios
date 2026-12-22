import { useState, useEffect, useCallback } from "react";
import { supabase } from "./client";
import { Role } from "@/types";
import { mapRol, DbRol } from "./mappers";
import { normalizeRoleName } from "@/lib/utils";

export function useRoles(enabled = true) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRoles = useCallback(async () => {
    if (!supabase) { setLoading(false); return; }
    const { data } = await supabase.from("roles").select("*");
    setRoles((data ?? []).map((r: DbRol) => mapRol(r)));
    setLoading(false);
  }, []);

  useEffect(() => { if (enabled) fetchRoles(); else setLoading(false); }, [fetchRoles, enabled]);

  const addRole = useCallback(async (name: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { data, error } = await supabase.from("roles").insert({ nombre: name }).select().single();
    if (error) return { error: "Error al crear el rol. Inténtalo de nuevo." };
    if (data) setRoles(rs => [...rs, mapRol(data as DbRol)]);
    return {};
  }, []);

  const deleteRole = useCallback(async (id: string): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("roles").delete().eq("id", id);
    if (error) return { error: "Error al eliminar el rol. Inténtalo de nuevo." };
    setRoles(rs => rs.filter(r => r.id !== id));
    return {};
  }, []);

  const updateUserRoles = useCallback(async (userId: string, roleNames: string[]): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };

    // 017: SELECT de roles + DELETE + INSERT en UNA sola RPC atómica
    // (actualizar_roles_usuario). Antes eran cuatro peticiones con un
    // "rollback" manual y, entre el DELETE y el INSERT, el usuario
    // quedaba temporalmente sin roles.
    const { data: allRoles, error: rolesError } = await supabase.from("roles").select("id, nombre");
    if (rolesError) return { error: "Error al actualizar los roles." };

    const normalizedRoleNames = roleNames.map(normalizeRoleName);
    const roleIds = (allRoles ?? [])
      .filter((r: DbRol) => normalizedRoleNames.includes(normalizeRoleName(r.nombre)))
      .map((r: DbRol) => r.id);

    const { data, error } = await supabase.rpc("actualizar_roles_usuario", {
      p_usuario_id: userId,
      p_role_ids: roleIds,
    });

    if (error) return { error: "Error al actualizar los roles." };
    // Devuelve NULL si todo fue bien y un mensaje si falló.
    if (data) return { error: data as string };
    return {};
  }, []);

  return { roles, loading, addRole, deleteRole, updateUserRoles, refresh: fetchRoles };
}
