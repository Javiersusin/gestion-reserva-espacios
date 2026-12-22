import React, { useState } from "react";
import { Eye, EyeOff, ArrowRight, AlertCircle } from "lucide-react";
import { Page } from "@/types";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Btn } from "@/components/ui/Btn";
import { Inp } from "@/components/ui/Inp";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface LoginPageProps {
  onLogin: (email: string, password: string) => Promise<{ error?: string } | void>;
  navigate: (p: Page) => void;
}

export function LoginPage({ onLogin, navigate }: LoginPageProps) {
  useDocumentTitle("Iniciar sesión");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErr("");
    try {
      const result = await onLogin(email, pass);
      if (result && "error" in result && result.error) setErr(result.error);
    } catch {
      setErr("Error inesperado. Inténtalo de nuevo.");
    }
    setLoading(false);
  };

  return (
    <AuthLayout title="Bienvenido de nuevo">
      <form onSubmit={submit} className="space-y-4">
        <Inp label="Email" type="email" value={email} onChange={setEmail} placeholder="tu@email.com" required autoComplete="email"/>
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">Contraseña<span className="text-red-500 ml-0.5">*</span></label>
          <div className="relative">
            <input type={show?"text":"password"} value={pass} onChange={e=>setPass(e.target.value)} placeholder="••••••••" required
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all pr-10"/>
            <button type="button" onClick={()=>setShow(s=>!s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              {show?<EyeOff size={16}/>:<Eye size={16}/>}
            </button>
          </div>
        </div>
        {err && <p className="text-sm text-red-600 flex items-center gap-1.5"><AlertCircle size={14}/>{err}</p>}
        <Btn type="submit" variant="primary" className="w-full justify-center" size="lg" disabled={loading}>
          {loading ? "Iniciando sesión..." : <>Iniciar sesión <ArrowRight size={15}/></>}
        </Btn>
        <div className="text-center space-y-2 pt-1">
          <button type="button" onClick={()=>navigate("forgot-password")} className="text-sm text-blue-600 hover:underline">¿Olvidaste tu contraseña?</button>
          <p className="text-sm text-slate-500">
            ¿No tienes cuenta?{" "}
            <button type="button" onClick={()=>navigate("register")} className="text-blue-600 hover:underline font-medium">Regístrate</button>
          </p>
        </div>
      </form>
    </AuthLayout>
  );
}
