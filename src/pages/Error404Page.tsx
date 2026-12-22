import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Home } from "lucide-react";
import { Btn } from "@/components/ui/Btn";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface Error404PageProps {
  onGoHome: () => void;
}

export function Error404Page({ onGoHome }: Error404PageProps) {
  useDocumentTitle("Página no encontrada");
  const location = useLocation();
  const navigate = useNavigate();
  const path = `${location.pathname}${location.search}`;

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else onGoHome();
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 p-6">
      <div aria-hidden className="pointer-events-none absolute inset-0 [background-image:radial-gradient(circle,rgba(15,23,42,0.16)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,#000_20%,transparent_78%)]" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-500/10 blur-[110px]" />

      <div className="relative w-full max-w-xl text-center">
        <div className="relative mx-auto flex h-[clamp(11rem,44vw,18rem)] w-[clamp(11rem,44vw,18rem)] items-center justify-center">
          <span aria-hidden className="orbit absolute inset-0 rounded-full border border-dashed border-blue-300/80" />
          <span aria-hidden className="absolute inset-[15%] rounded-full border border-slate-200" />
          <span aria-hidden className="font-display rise-in relative z-10 text-[clamp(4rem,17vw,7.5rem)] italic leading-none text-slate-900" style={{ animationDelay: "60ms" }}>
            4<span style={{ WebkitTextStroke: "2px #2563eb", color: "transparent" }}>0</span>4
          </span>
        </div>

        <div className="rise-in mt-8 flex items-center justify-center gap-3" style={{ animationDelay: "160ms" }}>
          <span className="h-px w-10 bg-slate-300" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.35em] text-blue-600">Error 404</span>
          <span className="h-px w-10 bg-slate-300" />
        </div>

        <h1 className="font-display rise-in mt-5 text-4xl font-normal italic leading-tight text-slate-900 sm:text-5xl" style={{ animationDelay: "240ms" }}>
          Este espacio no existe
        </h1>

        <p className="rise-in mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-slate-600" style={{ animationDelay: "320ms" }}>
          Puede que el enlace esté roto o que la página se haya movido de sitio.
          Comprueba la dirección o vuelve al punto de partida.
        </p>

        <div className="rise-in mt-6 flex justify-center" style={{ animationDelay: "400ms" }}>
          <code className="inline-flex max-w-full items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 font-mono text-xs text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.06)]">
            <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
            <span className="min-w-0 truncate">{path}</span>
            <span aria-hidden className="caret-blink inline-block h-3 w-[2px] bg-slate-400" />
          </code>
        </div>

        <div className="rise-in mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center" style={{ animationDelay: "480ms" }}>
          <Btn variant="primary" size="lg" onClick={onGoHome} className="justify-center sm:min-w-[190px]">
            <Home size={15} /> Ir al inicio
          </Btn>
          <Btn variant="outline" size="lg" onClick={goBack} className="justify-center sm:min-w-[190px]">
            <ArrowLeft size={15} /> Volver atrás
          </Btn>
        </div>

        <p className="rise-in mt-8 text-xs text-slate-400" style={{ animationDelay: "560ms" }}>
          ¿Sigue sin funcionar? Escríbenos a{" "}
          <a href="mailto:javisusinvillacampa@gmail.com" className="text-blue-600 hover:underline">javisusinvillacampa@gmail.com</a>
        </p>
      </div>
    </main>
  );
}
