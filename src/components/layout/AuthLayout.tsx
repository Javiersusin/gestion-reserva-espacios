import React from "react";
import { Calendar } from "lucide-react";
import { marca } from "@/config";

interface AuthLayoutProps {
  children: React.ReactNode;
  title: string;
}

export function AuthLayout({ children, title }: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-white flex flex-col">
      <div className="px-6 py-5 border-b border-slate-100">
        <div className="flex items-center gap-2.5 max-w-sm mx-auto">
          <div className="w-7 h-7 bg-slate-900 rounded-lg flex items-center justify-center">
            <Calendar size={13} className="text-white"/>
          </div>
          <span className="font-semibold text-slate-900 text-sm tracking-tight">{marca}</span>
        </div>
      </div>
      <div className="flex-1 flex flex-col justify-center px-6 py-10 w-full max-w-sm mx-auto">
        <h1 className="text-2xl font-semibold text-slate-900 mb-6">{title}</h1>
        {children}
      </div>
      <div className="px-6 py-4 text-center">
        <p className="text-xs text-slate-400">© 2026 {marca}. Todos los derechos reservados.</p>
      </div>
    </div>
  );
}
