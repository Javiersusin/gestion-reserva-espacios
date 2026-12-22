import { useState, useEffect, useCallback } from "react";
import { supabase } from "./client";
import { AppUser } from "@/types";
import { mapPerfil, DbPerfil } from "./mappers";

export function useUsers(enabled = true) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchUsers = useCallback(async () => {
    if (!supabase) return;

    const { data: perfiles } = await supabase.from("perfiles").select("*");
    if (!perfiles) { setLoading(false); return; }

    const userIds = perfiles.map((p: DbPerfil) => p.id);

    const { data: urRows } = await supabase
      .from("usuario_roles").select("usuario_id, roles!inner(nombre)")
      .in("usuario_id", userIds);

    const rolesByUser = new Map<string, string[]>();
    for (const row of (urRows ?? []) as any[]) {
      if (!rolesByUser.has(row.usuario_id)) rolesByUser.set(row.usuario_id, []);
      rolesByUser.get(row.usuario_id)!.push(row.roles?.nombre);
    }

    const mapped = perfiles.map((p: DbPerfil) =>
      mapPerfil(p, rolesByUser.get(p.id) ?? [])
    );

    setUsers(mapped);
    setLoading(false);
  }, []);

  useEffect(() => { if (enabled) fetchUsers(); else setLoading(false); }, [fetchUsers, enabled]);

  return { users, loading, refresh: fetchUsers };
}
