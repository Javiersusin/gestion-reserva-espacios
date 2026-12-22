import React, { useState } from "react";
import { CheckCircle, AlertCircle } from "lucide-react";
import { Page } from "@/types";
import { supabase } from "@/lib/supabase/client";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Btn } from "@/components/ui/Btn";
import { Inp } from "@/components/ui/Inp";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface ForgotPasswordPageProps {
  navigate: (p: Page) => void;
}

export function ForgotPasswordPage({ navigate }: ForgotPasswordPageProps) {
  useDocumentTitle("Recuperar contraseña");
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) { setError("Supabase no está configurado"); return; }
    setLoading(true);
    setError("");
    const { error: sendError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + "/reset-password",
    });
    setLoading(false);
    if (sendError) {
      const msg =
        sendError.message.includes("rate_limit") || sendError.message.includes("Rate limit") ? "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." :
        sendError.message.includes("not found") ? "No hay ninguna cuenta registrada con este email." :
        "No se ha podido enviar el correo. Inténtalo de nuevo más tarde.";
      setError(msg);
    } else {
      setSent(true);
    }
  };

  return (
    <AuthLayout title="Recuperar contraseña">
      {sent ? (
        <div className="text-center py-8 space-y-5">
          <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle size={26} className="text-emerald-600"/>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900">Correo enviado</h3>
            <p className="text-sm text-slate-500 mt-1.5">Revisa tu bandeja de entrada en <strong className="text-slate-700">{email}</strong> y sigue las instrucciones.</p>
          </div>
          <Btn variant="outline" onClick={()=>navigate("login")}>← Volver al inicio de sesión</Btn>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <Inp label="Email" type="email" value={email} onChange={setEmail} placeholder="tu@email.com" required/>
          {error && <p className="text-sm text-red-600 flex items-center gap-1.5"><AlertCircle size={14}/>{error}</p>}
          <Btn type="submit" variant="primary" className="w-full justify-center" size="lg" disabled={loading}>
            {loading ? "Enviando..." : "Enviar enlace de recuperación"}
          </Btn>
          <button type="button" onClick={()=>navigate("login")} className="w-full text-sm text-slate-500 hover:text-slate-700 text-center">← Volver al inicio de sesión</button>
        </form>
      )}
    </AuthLayout>
  );
}
