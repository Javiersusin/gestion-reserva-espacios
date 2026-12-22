import React, { useState } from "react";
import { Page, AppUser } from "@/types";
import { Sidebar } from "./Sidebar";

interface AppShellProps {
  page: Page;
  navigate: (p: Page) => void;
  user: AppUser;
  onLogout: () => void;
  children: React.ReactNode;
  pendingSolicitudes?: number;
  loading?: boolean;
}

export function AppShell({ page, navigate, user, onLogout, children, pendingSolicitudes = 0, loading }: AppShellProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex h-screen h-dvh bg-slate-50 overflow-hidden">
      <Sidebar page={page} navigate={navigate} user={user} onLogout={onLogout} open={open} onToggle={()=>setOpen(o=>!o)} pendingSolicitudes={pendingSolicitudes}/>
      <main className="flex-1 overflow-y-auto ml-14 lg:ml-0 relative">
        {loading && (
          <div className="absolute inset-0 bg-white/60 z-10 flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900"/>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
