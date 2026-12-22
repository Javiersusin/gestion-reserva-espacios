import { useState, useEffect, useCallback } from "react";
import { supabase } from "./client";
import { AppUser } from "@/types";
import { mapPerfil, DbPerfil } from "./mappers";

export function useAuth() {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  function buildProfilePayload(userId: string, email: string, metadata?: Record<string, any>) {
    return {
      id: userId,
      nombre: metadata?.nombre ?? metadata?.full_name ?? email.split("@")[0] ?? "Usuario",
      email,
      telefono: metadata?.telefono ?? "",
      codigo_postal: metadata?.codigo_postal ?? "",
      baneado: false,
    };
  }

  async function loadRoles(userId: string) {
    if (!supabase) return [];

    const { data: urRows } = await supabase
      .from("usuario_roles").select("rol_id, roles!inner(id, nombre)")
      .eq("usuario_id", userId);

    return (urRows ?? []).map((r: any) => r.roles?.nombre).filter(Boolean);
  }

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) fetchProfile(session.user.id, session.user.email ?? "", session.user.user_metadata ?? {});
      else setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      }
      if (session?.user) fetchProfile(session.user.id, session.user.email ?? "", session.user.user_metadata ?? {});
      else { setCurrentUser(null); setLoading(false); }
    });

    return () => subscription.unsubscribe();
  }, []);

  async function fetchProfile(userId: string, email: string, metadata?: Record<string, any>) {
    if (!supabase) return;

    // El perfil lo crea el trigger al registrarse. Solo leemos;
    // un upsert aquí sobrescribiría los cambios guardados desde Mi cuenta.
    const { data: perfil } = await supabase
      .from("perfiles")
      .select()
      .eq("id", userId)
      .single();

    if (!perfil) { setLoading(false); return; }

    const roleNames = await loadRoles(userId);
    const user = mapPerfil(perfil as DbPerfil, roleNames as string[]);
    setCurrentUser(user);
    setLoading(false);
  }

  const login = useCallback(async (email: string, password: string): Promise<{ user: AppUser | null; error?: string }> => {
    if (!supabase) return { user: null, error: "Supabase no está configurado" };

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const msg =
        error.message.includes("Invalid login credentials") ? "Email o contraseña incorrectos." :
        error.message.includes("Email not confirmed") ? "Debes confirmar tu email antes de iniciar sesión. Revisa tu bandeja de entrada." :
        error.message.includes("rate_limit") || error.message.includes("Rate limit") ? "Demasiados intentos. Inténtalo de nuevo más tarde." :
        "Error al iniciar sesión. Comprueba tus datos e inténtalo de nuevo.";
      return { user: null, error: msg };
    }

    const userId = data.user.id;
    const { data: perfil } = await supabase
      .from("perfiles")
      .select()
      .eq("id", userId)
      .single();
    if (!perfil) return { user: null, error: "Perfil no encontrado" };

    const roleNames = await loadRoles(userId);
    const user = mapPerfil(perfil as DbPerfil, roleNames as string[]);

    if (user.isBanned) {
      await supabase.auth.signOut();
      return { user, error: "banned" };
    }

    if (!user.acceptedPrivacy && user.role !== "admin") {
      await supabase.auth.signOut();
      return { user, error: "privacy_not_accepted" };
    }

    setCurrentUser(user);
    return { user };
  }, []);

  const register = useCallback(async (name: string, email: string, password: string, postalCode: string, phone: string): Promise<{ user: AppUser | null; error?: string; needsConfirmation?: boolean }> => {
    if (!supabase) return { user: null, error: "Supabase no está configurado" };

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { nombre: name, telefono: phone, codigo_postal: postalCode },
      },
    });
    if (error) return { user: null, error: error.message };
    if (!data.user) return { user: null, error: "No se pudo crear el usuario" };

    // Profile and default role are created by DB trigger (handle_new_user + assign_default_role)
    // Update privacidad_aceptada after the trigger creates the profile
    await supabase.from("perfiles").update({ privacidad_aceptada: true }).eq("id", data.user.id);

    // If no session → email confirmation is required
    if (!data.session) {
      return { user: null, needsConfirmation: true };
    }

    // Session exists → user is confirmed, log them in
    const user: AppUser = {
      id: data.user.id, name, email,
      role: "user", createdAt: "", isBanned: false,
      postalCode, phone, roles: ["usuario"],
      cancMaxPorMes: 3, cancUsadasMes: 0, cancMes: "",
      acceptedPrivacy: true,
    };
    setCurrentUser(user);
    return { user };
  }, []);

  const logout = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    setCurrentUser(null);
  }, []);

  const updateUser = useCallback(async (u: AppUser): Promise<{ error?: string }> => {
    if (!supabase) return { error: "Supabase no está configurado" };
    const { error } = await supabase.from("perfiles").update({
      nombre: u.name, telefono: u.phone, codigo_postal: u.postalCode,
    }).eq("id", u.id);
    if (error) return { error: error.message };
    setCurrentUser(u);
    return {};
  }, []);

  const banUser = useCallback(async (id: string) => {
    if (!supabase) return;
    await supabase.from("perfiles").update({ baneado: true }).eq("id", id);
  }, []);

  const unbanUser = useCallback(async (id: string) => {
    if (!supabase) return;
    await supabase.from("perfiles").update({ baneado: false }).eq("id", id);
  }, []);

  const clearPasswordRecovery = useCallback(() => setIsPasswordRecovery(false), []);

  const refreshUser = useCallback(async () => {
    if (!supabase || !currentUser) return;
    const { data: perfil } = await supabase
      .from("perfiles")
      .select()
      .eq("id", currentUser.id)
      .single();
    if (!perfil) return;
    const roleNames = await loadRoles(currentUser.id);
    const user = mapPerfil(perfil as DbPerfil, roleNames as string[]);
    setCurrentUser(user);
  }, [currentUser]);

  return { currentUser, loading, login, register, logout, updateUser, banUser, unbanUser, isPasswordRecovery, clearPasswordRecovery, refreshUser };
}
