import React from "react";
import { cn } from "@/lib/utils";

interface BtnProps {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}

export const Btn = React.forwardRef<HTMLButtonElement, BtnProps>(function Btn({ children, variant="primary", size="md", onClick, disabled, className="", type="button" }, ref) {
  const s = {sm:"px-3 py-1.5 text-xs",md:"px-4 py-2 text-sm",lg:"px-6 py-3 text-sm"}[size];
  const v = {
    primary:"bg-slate-900 text-white hover:bg-slate-700",
    secondary:"bg-slate-100 text-slate-700 hover:bg-slate-200",
    ghost:"text-slate-600 hover:bg-slate-100",
    danger:"bg-red-600 text-white hover:bg-red-700",
    outline:"border border-slate-300 text-slate-700 hover:bg-slate-50",
  }[variant];
  return (
    <button ref={ref} type={type} onClick={onClick} disabled={disabled}
      className={cn("inline-flex items-center gap-2 font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none",s,v,className)}>
      {children}
    </button>
  );
});
