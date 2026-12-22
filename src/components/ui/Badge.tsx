import React from "react";
import { cn } from "@/lib/utils";

interface BadgeProps {
  children: React.ReactNode;
  color?: "green" | "red" | "gray" | "blue" | "amber" | "purple";
}

export function Badge({ children, color="gray" }: BadgeProps) {
  const c = {
    green:"bg-emerald-50 text-emerald-700 border-emerald-200",
    red:"bg-red-50 text-red-700 border-red-200",
    gray:"bg-slate-100 text-slate-500 border-slate-200",
    blue:"bg-blue-50 text-blue-700 border-blue-200",
    amber:"bg-amber-50 text-amber-700 border-amber-200",
    purple:"bg-violet-50 text-violet-700 border-violet-200",
  }[color];
  return <span className={cn("inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium",c)}>{children}</span>;
}
