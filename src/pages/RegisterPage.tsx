import React, { useState } from "react";
import { codigoPostal } from "@/config";
import { Check, AlertCircle, Eye, EyeOff } from "lucide-react";
import { Page } from "@/types";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Btn } from "@/components/ui/Btn";
import { Inp } from "@/components/ui/Inp";
import { cn } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface RegisterPageProps {
  onRegister: (name: string, email: string, password: string, postalCode: string, phone: string) => Promise<{ user: any | null; error?: string; needsConfirmation?: boolean }>;
  navigate: (p: Page) => void;
}

export function RegisterPage({ onRegister, navigate }: RegisterPageProps) {
  useDocumentTitle("Crear cuenta");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [phone, setPhone] = useState("");
  const [terms, setTerms] = useState(false);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [success, setSuccess] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pass.length < 6) { setErr("La contraseña debe tener al menos 6 caracteres."); return; }
    if (pass !== confirm) { setErr("Las contraseñas no coinciden."); return; }
    if (!terms) { setErr("Debes aceptar la Política de Privacidad."); return; }
    setLoading(true);
    setErr("");
    try {
      const result = await onRegister(name, email, pass, postalCode, phone);
      if (result.needsConfirmation) {
        setConfirmEmail(true);
        return;
      }
      if (result.user) {
        setSuccess(true);
        setTimeout(() => navigate("user-spaces"), 1500);
        return;
      }
      if (result.error) {
        setErr(result.error);
      }
    } catch {
      setErr("Error inesperado al crear la cuenta. Inténtalo de nuevo.");
    }
    setLoading(false);
  };

  if (confirmEmail) {
    return (
      <AuthLayout title="Cuenta creada">
        <div className="text-center space-y-4 py-4">
          <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mx-auto">
            <Check size={24} className="text-emerald-600"/>
          </div>
          <div>
            <h3 className="text-lg font-semibold text-slate-900 mb-1">Cuenta creada correctamente</h3>
            <p className="text-sm text-slate-500 leading-relaxed">
              Te hemos enviado un correo de confirmación a <strong>{email}</strong>. Revisa tu bandeja de entrada antes de iniciar sesión.
            </p>
          </div>
          <button onClick={()=>navigate("login")} className="text-sm text-blue-600 hover:underline font-medium">
            Ir a iniciar sesión
          </button>
        </div>
      </AuthLayout>
    );
  }

  if (success) {
    return (
      <AuthLayout title="Cuenta creada">
        <div className="text-center space-y-4 py-4">
          <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center mx-auto">
            <Check size={24} className="text-emerald-600"/>
          </div>
          <div>
            <h3 className="text-lg font-semibold text-slate-900 mb-1">Cuenta creada correctamente</h3>
            <p className="text-sm text-slate-500">Redirigiendo a la aplicación...</p>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Crear cuenta">
      <form onSubmit={submit} className="space-y-4">
        <Inp label="Nombre completo" value={name} onChange={setName} placeholder="Ana García" required/>
        <Inp label="Email" type="email" value={email} onChange={setEmail} placeholder="tu@email.com" required/>
        <div className="grid grid-cols-2 gap-3">
          <Inp label="Código postal" value={postalCode} onChange={setPostalCode} placeholder={codigoPostal} required/>
          <Inp label="Teléfono" type="tel" value={phone} onChange={setPhone} placeholder="600 000 000" required/>
        </div>
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">Contraseña<span className="text-red-500 ml-0.5">*</span></label>
          <div className="relative">
            <input type={show?"text":"password"} value={pass} onChange={e=>setPass(e.target.value)} placeholder="Mínimo 6 caracteres" required
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all pr-10"/>
            <button type="button" onClick={()=>setShow(s=>!s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              {show?<EyeOff size={16}/>:<Eye size={16}/>}
            </button>
          </div>
        </div>
        <Inp label="Confirmar contraseña" type={show?"text":"password"} value={confirm} onChange={setConfirm} placeholder="Repite tu contraseña" required/>
        <label className="flex items-start gap-3 cursor-pointer group">
          <div onClick={()=>setTerms(t=>!t)}
            className={cn("mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors",
              terms?"bg-blue-600 border-blue-600":"border-slate-300 bg-white group-hover:border-blue-400")}
            role="checkbox" aria-checked={terms} tabIndex={0}
            onKeyDown={e=>{if(e.key===" "||e.key==="Enter"){e.preventDefault();setTerms(t=>!t);}}}>
            {terms && <Check size={12} className="text-white"/>}
          </div>
          <span className="text-sm text-slate-600 leading-relaxed">
            He leído y acepto la{" "}
            <a href="/PRIVACIDAD.pdf" target="_blank" rel="noopener noreferrer"
              className="text-blue-600 hover:underline font-medium"
              onClick={e=>e.stopPropagation()}>Política de Privacidad</a>
            <span className="text-red-500 ml-0.5">*</span>
          </span>
        </label>
        {err && <p className="text-sm text-red-600 flex items-center gap-1.5"><AlertCircle size={14}/>{err}</p>}
        <Btn type="submit" variant="primary" className="w-full justify-center" size="lg" disabled={loading}>
          {loading ? "Creando cuenta..." : "Crear cuenta"}
        </Btn>
        <p className="text-center text-sm text-slate-500">
          ¿Ya tienes cuenta?{" "}
          <button type="button" onClick={()=>navigate("login")} className="text-blue-600 hover:underline font-medium">Inicia sesión</button>
        </p>
      </form>
    </AuthLayout>
  );
}
