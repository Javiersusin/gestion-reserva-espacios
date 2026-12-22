import React from "react";
import { cn } from "@/lib/utils";

interface CardProps {
  children: React.ReactNode;
  className?: string;
  id?: string;
}

export function Card({ children, className="", id }: CardProps) {
  return <div id={id} className={cn("bg-white border border-slate-200 rounded-xl",className)}>{children}</div>;
}
