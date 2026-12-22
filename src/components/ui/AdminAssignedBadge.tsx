import React from "react";
import { Landmark } from "lucide-react";
import { cn } from "@/lib/utils";

interface AdminAssignedBadgeProps {
  compact?: boolean;
  variant?: "light" | "dark";
  className?: string;
}

export function AdminAssignedBadge({ compact, variant = "light", className }: AdminAssignedBadgeProps) {
  const tone =
    variant === "dark"
      ? "bg-indigo-950 text-indigo-200 border-indigo-800"
      : "bg-indigo-50 text-indigo-700 border-indigo-200";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap",
        tone,
        className
      )}
      title="Reserva asignada por el Ayuntamiento"
    >
      <Landmark size={10} aria-hidden="true" />
      {compact ? "Ayto." : "Asignada por el Ayuntamiento"}
    </span>
  );
}