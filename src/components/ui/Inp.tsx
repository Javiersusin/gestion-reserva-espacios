import React, { useId } from "react";
import { cn } from "@/lib/utils";

interface InpProps {
  label?: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
  className?: string;
  min?: string;
  max?: string;
  step?: string;
}

export function Inp({ label, type="text", value, onChange, placeholder, required, autoComplete, className="", min, max, step }: InpProps) {
  const id = useId();
  return (
    <div className={cn("space-y-1.5",className)}>
      {label && <label htmlFor={id} className="block text-sm font-medium text-slate-700">{label}{required && <span className="text-red-500 ml-0.5">*</span>}</label>}
      <input id={id} type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}
        required={required} autoComplete={autoComplete} min={min} max={max} step={step}
        className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
    </div>
  );
}
