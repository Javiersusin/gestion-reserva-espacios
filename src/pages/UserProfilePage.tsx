import React, { useState } from "react";
import { CheckCircle, Key, AlertCircle } from "lucide-react";
import { AppUser } from "@/types";
import { supabase } from "@/lib/supabase/client";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface UserProfilePageProps {
  currentUser: AppUser;
  onUpdateUser: (u: AppUser) => Promise<{ error?: string }>;
}

export function UserProfilePage({ currentUser, onUpdateUser }: UserProfilePageProps) {
  useDocumentTitle("Mi perfil");
  const [name, setName] = useState(currentUser.name);
  const [phone, setPhone] = useState(currentUser.phone);
  const [profileOk, setProfileOk] = useState(false);
  const [profileErr, setProfileErr] = useState("");
  const [resetMsg, setResetMsg] = useState("");
  const [resetSent, setResetSent] = useState(false);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr("");
    setProfileOk(false);
    const result = await onUpdateUser({...currentUser, name, phone});
    if (result.error) {
      setProfileErr(result.error);
    } else {
      setProfileOk(true);
      setTimeout(() => setProfileOk(false), 3000);
    }
  };

  const sendResetPassword = async () => {
    setResetMsg("");
    if (!supabase) return;
    const { error } = await supabase.auth.resetPasswordForEmail(currentUser.email, {
      redirectTo: window.location.origin + "/reset-password",
    });
    if (error) {
      const msg =
        error.message.includes("rate_limit") || error.message.includes("Rate limit") ? "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." :
        "No se ha podido enviar el correo. Inténtalo de nuevo.";
      setResetMsg(msg);
    } else {
      setResetSent(true);
    }
  };

  return (
    <div className="p-8 max-w-2xl">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Mi cuenta</h1>
        <p className="text-slate-500 mt-1 text-sm">Gestiona tu perfil.</p>
      </div>
      <Card className="p-6">
        <form onSubmit={saveProfile} className="space-y-5">
          <div className="flex items-center gap-4 pb-5 border-b border-slate-100">
            <div className="w-14 h-14 bg-slate-200 rounded-full flex items-center justify-center shrink-0">
              <span className="text-2xl font-bold text-slate-600">{currentUser.name.charAt(0)}</span>
            </div>
            <div>
              <p className="font-semibold text-slate-900">{currentUser.name}</p>
              <p className="text-sm text-slate-500">{currentUser.email}</p>
              {currentUser.roles.filter(r => r.toLowerCase() !== "usuario").length > 0 && (
                <div className="mt-1 flex gap-1.5 flex-wrap">
                  {currentUser.roles.filter(r => r.toLowerCase() !== "usuario").map(r => (
                    <Badge key={r} color="blue">{r}</Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">Nombre completo</label>
            <input value={name} onChange={e=>setName(e.target.value)} required
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">Email</label>
            <input value={currentUser.email} readOnly
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-400 cursor-not-allowed select-none"/>
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">Teléfono</label>
            <input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Número de teléfono"
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
          </div>
          {profileErr && (
            <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
              <AlertCircle size={16}/> {profileErr}
            </div>
          )}
          {profileOk && (
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
              <CheckCircle size={16}/> Perfil guardado correctamente.
            </div>
          )}
          <Btn type="submit" variant="primary">Guardar cambios</Btn>
        </form>
      </Card>

      <Card className="p-6 mt-4">
        <h2 className="font-semibold text-slate-800 mb-2">Contraseña</h2>
        <p className="text-sm text-slate-500 mb-4">Para cambiar tu contraseña, te enviaremos un enlace de restablecimiento a tu email.</p>
        {resetSent ? (
          <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
            <CheckCircle size={16}/> Se ha enviado un enlace de restablecimiento a <strong className="ml-1">{currentUser.email}</strong>. Revisa tu bandeja de entrada.
          </div>
        ) : (
          <>
            {resetMsg && <p className="text-sm text-red-600 mb-3">{resetMsg}</p>}
            <button onClick={sendResetPassword}
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors">
              <Key size={14}/> Cambiar contraseña
            </button>
          </>
        )}
      </Card>
    </div>
  );
}
