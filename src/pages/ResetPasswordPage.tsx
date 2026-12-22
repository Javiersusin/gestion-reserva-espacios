import React, { useState } from "react";
import { Eye, EyeOff, CheckCircle, AlertCircle } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Btn } from "@/components/ui/Btn";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

export function ResetPasswordPage() {
  useDocumentTitle("Restablecer contraseña");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (password !== confirm) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    if (!supabase) { setError("Supabase no está configurado"); return; }

    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (updateError) {
      const msg =
        updateError.message.includes("expired") || updateError.message.includes("token") ? "El enlace de recuperación ha caducado. Solicita uno nuevo." :
        "No se ha podido actualizar la contraseña. Inténtalo de nuevo.";
      setError(msg);
    } else {
      setDone(true);
    }
  };

  if (done) {
    return (
      <AuthLayout title="Contraseña actualizada">
        <div className="text-center py-8 space-y-5">
          <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle size={26} className="text-emerald-600"/>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Contraseña actualizada</h3>
            <p className="text-sm text-slate-500 mt-1.5">Tu contraseña se ha cambiado correctamente.</p>
          </div>
          <Btn variant="primary" onClick={() => window.location.href = "/login"}>← Ir al inicio de sesión</Btn>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Establecer nueva contraseña">
      <p className="text-sm text-slate-500 mb-6">Escribe tu nueva contraseña para restablecer el acceso a tu cuenta.</p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">Nueva contraseña<span className="text-red-500 ml-0.5">*</span></label>
          <div className="relative">
            <input type={show?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" required minLength={6}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all pr-10"/>
            <button type="button" onClick={()=>setShow(s=>!s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              {show?<EyeOff size={16}/>:<Eye size={16}/>}
            </button>
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">Confirmar contraseña<span className="text-red-500 ml-0.5">*</span></label>
          <input type={show?"text":"password"} value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="••••••••" required minLength={6}
            className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
        </div>
        {error && <p className="text-sm text-red-600 flex items-center gap-1.5"><AlertCircle size={14}/>{error}</p>}
        <Btn type="submit" variant="primary" className="w-full justify-center" size="lg" disabled={loading}>
          {loading ? "Actualizando..." : "Cambiar contraseña"}
        </Btn>
      </form>
    </AuthLayout>
  );
}
