import React, { useState } from "react";
import { marca } from "@/config";
import { LayoutDashboard, Building2, Users, BookOpen, User, LogOut, X } from "lucide-react";
import { Page, AppUser } from "@/types";
import { cn } from "@/lib/utils";

const keyframes = `
@keyframes pulse-badge {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.3); opacity: 0.7; }
}
@keyframes pulse-ring {
  0% { transform: scale(1); opacity: 0.6; }
  100% { transform: scale(2.5); opacity: 0; }
}
`;

interface SidebarProps {
  page: Page;
  navigate: (p: Page) => void;
  user: AppUser;
  onLogout: () => void;
  open: boolean;
  onToggle: () => void;
  pendingSolicitudes?: number;
}

export function Sidebar({ page, navigate, user, onLogout, open, onToggle, pendingSolicitudes = 0 }: SidebarProps) {
  const adminNav = [
    {label:"Calendario",page:"admin-dashboard" as Page,icon:<LayoutDashboard size={16}/>},
    {label:"Espacios",page:"admin-spaces" as Page,icon:<Building2 size={16}/>},
    {label:"Solicitudes",page:"admin-solicitudes" as Page,icon:<BookOpen size={16}/>},
    {label:"Usuarios",page:"admin-users" as Page,icon:<Users size={16}/>},
  ];
  const userNav = [
    {label:"Explorar espacios",page:"user-spaces" as Page,icon:<Building2 size={16}/>},
    {label:"Mis reservas",page:"user-my-bookings" as Page,icon:<BookOpen size={16}/>},
    {label:"Mi cuenta",page:"user-profile" as Page,icon:<User size={16}/>},
  ];
  const nav = user.role==="admin" ? adminNav : userNav;
  const subpages = ["admin-space-form","admin-space-calendar"];
  const isActive = (np:Page) => page===np
    || (np==="admin-spaces" && subpages.includes(page))
    || (np==="user-spaces" && page==="user-space-calendar");
  const goTo = (p:Page) => { navigate(p); if (open) onToggle(); };

  return (
    <>
      {open && <div className="fixed inset-0 bg-black/30 z-20 lg:hidden" onClick={onToggle} aria-label="Cerrar menú" role="presentation"/>}

      <aside aria-label="Barra lateral de navegación" className="fixed lg:static inset-y-0 left-0 z-30 bg-white border-r border-slate-200 flex flex-col h-screen h-dvh w-14 lg:w-56 transition-[width] duration-200 ease-in-out overflow-hidden"
        style={{width: open ? "224px" : undefined}}>

        <div className="flex items-center gap-0 border-b border-slate-100 h-[60px] shrink-0 overflow-hidden">
          <button onClick={onToggle}
            aria-label={open ? "Cerrar menú" : "Abrir menú"}
            className="w-14 h-full flex items-center justify-center shrink-0 hover:bg-slate-50 transition-colors lg:hidden">
            <div className="w-8 h-8 bg-slate-900 rounded-lg flex items-center justify-center">
              {open
                ? <X size={14} className="text-white" aria-hidden="true"/>
                : <div className="flex flex-col gap-[3.5px] items-center justify-center" aria-hidden="true">
                    <span className="block w-3.5 h-[1.5px] bg-white rounded-full"/>
                    <span className="block w-3.5 h-[1.5px] bg-white rounded-full"/>
                    <span className="block w-3.5 h-[1.5px] bg-white rounded-full"/>
                  </div>
              }
            </div>
          </button>
          <span className={cn("font-semibold text-slate-900 text-sm tracking-tight whitespace-nowrap pr-4 pl-3",
            "hidden lg:inline", open && "!inline")}>
            {marca}
          </span>
        </div>

        {user.role==="admin" && (
          <div className={cn("mx-2 mt-3 px-2 py-1.5 bg-blue-50 border border-blue-100 rounded-lg overflow-hidden",
            "hidden lg:block", open && "!block")}>
            <span className="text-xs font-semibold text-blue-700 tracking-wide whitespace-nowrap">ADMINISTRADOR</span>
          </div>
        )}

        <nav aria-label="Navegación principal" className="flex-1 px-2 py-4 space-y-0.5 overflow-y-auto overflow-x-hidden">
          {nav.map(item=>(
            <button key={item.page} onClick={()=>goTo(item.page)}
              title={item.label}
              aria-current={isActive(item.page) ? "page" : undefined}
              className={cn("w-full flex items-center gap-3 py-2.5 rounded-lg text-sm transition-colors relative",
                "justify-center lg:justify-start lg:px-3",
                open && "!justify-start !px-3",
                isActive(item.page)?"bg-slate-900 text-white font-medium":"text-slate-600 hover:bg-slate-100")}>
              <span className="shrink-0" aria-hidden="true">{item.icon}</span>
              <span className={cn("whitespace-nowrap hidden lg:inline", open && "!inline")}>
                {item.label}
              </span>
              {item.page === "admin-solicitudes" && pendingSolicitudes > 0 && (
                <>
                  <span className={cn("absolute -top-0.5 -right-0.5 lg:static lg:ml-auto lg:mr-1",
                    "flex items-center justify-center")}>
                    <span className="relative flex items-center justify-center w-5 h-5">
                      <span className="absolute inset-0 rounded-full bg-red-500 animate-ping opacity-75" 
                        style={{animation:"pulse-ring 1.5s ease-out infinite"}}/>
                      <span className="relative flex items-center justify-center w-5 h-5 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none"
                        style={{animation:"pulse-badge 1.5s ease-in-out infinite"}}>
                        {pendingSolicitudes > 9 ? "9+" : pendingSolicitudes}
                      </span>
                    </span>
                  </span>
                  <style>{keyframes}</style>
                </>
              )}
            </button>
          ))}
        </nav>

        <div className="border-t border-slate-100 p-2 shrink-0">
          <button onClick={()=>goTo("user-profile")} title={user.name}
            aria-label="Ir a Mi cuenta"
            className={cn("w-full flex items-center gap-3 mb-1.5 px-1 min-w-0 text-left rounded-lg hover:bg-slate-50 transition-colors py-1",
              "hidden lg:flex", open && "!flex")}>
            <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center shrink-0">
              <span className="text-xs font-bold text-slate-600">{user.name.charAt(0)}</span>
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 truncate">{user.name}</p>
              <p className="text-xs text-slate-400 truncate">{user.email}</p>
            </div>
          </button>
          <button onClick={onLogout} title="Cerrar sesión" aria-label="Cerrar sesión"
            className={cn("w-full flex items-center py-2 rounded-lg text-sm text-slate-600 hover:bg-slate-100 transition-colors",
              "justify-center lg:justify-start lg:gap-2 lg:px-3",
              open && "!justify-start !gap-2 !px-3")}>
            <LogOut size={15} aria-hidden="true"/>
            <span className={cn("whitespace-nowrap hidden lg:inline", open && "!inline")}>Cerrar sesión</span>
          </button>
        </div>
      </aside>
    </>
  );
}
