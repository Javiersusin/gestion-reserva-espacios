import React from "react";
import { Shield } from "lucide-react";
import { Btn } from "@/components/ui/Btn";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface Error403PageProps {
  onGoHome: () => void;
}

export function Error403Page({ onGoHome }: Error403PageProps) {
  useDocumentTitle("Acceso denegado");
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-8">
      <div className="max-w-md text-center">
        <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
          <Shield size={36} className="text-red-600"/>
        </div>
        <p className="text-sm font-bold text-red-500 uppercase tracking-widest mb-3">Error 403</p>
        <h1 className="text-3xl font-bold text-slate-900 mb-3">Acceso denegado</h1>
        <p className="text-slate-600 mb-2">Tu cuenta ha sido suspendida por un administrador de la plataforma.</p>
        <p className="text-slate-400 text-sm mb-8 leading-relaxed">
          Si crees que es un error, contacta con el equipo de soporte e indica tu dirección de email para que podamos revisar tu caso.
        </p>
        <div className="space-y-3">
          <Btn variant="primary" className="justify-center w-full" size="lg" onClick={onGoHome}>
            Volver al inicio
          </Btn>
          <a href="mailto:javisusinvillacampa@gmail.com" className="block text-sm text-blue-600 hover:underline">
            javisusinvillacampa@gmail.com
          </a>
        </div>
      </div>
    </div>
  );
}
