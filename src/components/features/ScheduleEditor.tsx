import React from "react";
import { Plus, X } from "lucide-react";
import { DaySchedule } from "@/types";
import { DAYS, DAY_LABELS } from "@/constants";
import { cn, uid } from "@/lib/utils";

interface ScheduleEditorProps {
  schedule: Record<string, DaySchedule>;
  onChange: (s: Record<string, DaySchedule>) => void;
}

export function ScheduleEditor({ schedule, onChange }: ScheduleEditorProps) {
  const toggle = (day:string) => onChange({...schedule,[day]:{...schedule[day],isOpen:!schedule[day].isOpen}});
  const add = (day:string) => {
    const slots=[...(schedule[day]?.slots??[]),{id:uid(),start:"09:00",end:"10:00"}];
    onChange({...schedule,[day]:{...(schedule[day]??{isOpen:true}),slots}});
  };
  const remove = (day:string,id:string) => {
    onChange({...schedule,[day]:{...schedule[day],slots:schedule[day].slots.filter(s=>s.id!==id)}});
  };
  const update = (day:string,id:string,field:"start"|"end",val:string) => {
    onChange({...schedule,[day]:{...schedule[day],slots:schedule[day].slots.map(s=>s.id===id?{...s,[field]:val}:s)}});
  };
  return (
    <div className="space-y-2">
      {DAYS.map(day => {
        const ds = schedule[day]??{isOpen:false,slots:[]};
        return (
          <div key={day} className={cn("border rounded-xl p-4 transition-colors",ds.isOpen?"border-slate-200 bg-white":"border-slate-100 bg-slate-50/50")}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button type="button" role="switch" aria-checked={ds.isOpen} aria-label={DAY_LABELS[day]} onClick={()=>toggle(day)}
                  className={cn("relative inline-flex h-5 w-9 items-center rounded-full transition-colors flex-shrink-0",
                    ds.isOpen?"bg-slate-900":"bg-slate-200")}>
                  <span className={cn("inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform",
                    ds.isOpen?"translate-x-4":"translate-x-0.5")}/>
                </button>
                <span className={cn("text-sm font-medium",ds.isOpen?"text-slate-800":"text-slate-400")}>{DAY_LABELS[day]}</span>
              </div>
              {ds.isOpen && (
                <button type="button" onClick={()=>add(day)} aria-label={`Añadir franja a ${DAY_LABELS[day]}`}
                  className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium">
                  <Plus size={12} aria-hidden="true"/> Añadir franja
                </button>
              )}
            </div>
            {ds.isOpen && (
              <div className="mt-3 space-y-2 pl-12">
                {ds.slots.length===0 ? (
                  <p className="text-xs text-slate-400 italic">Sin franjas horarias. Añade una franja.</p>
                ) : ds.slots.map(slot => (
                  <div key={slot.id} className="flex items-center gap-2">
                    <input type="time" value={slot.start} onChange={e=>update(day,slot.id,"start",e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"/>
                    <span className="text-slate-400">–</span>
                    <input type="time" value={slot.end} onChange={e=>update(day,slot.id,"end",e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"/>
                    <button type="button" onClick={()=>remove(day,slot.id)} aria-label={`Eliminar franja de ${slot.start} a ${slot.end}`}
                      className="p-1.5 rounded-md text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors">
                      <X size={14} aria-hidden="true"/>
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!ds.isOpen && <p className="text-xs text-slate-400 mt-1 pl-12">Cerrado</p>}
          </div>
        );
      })}
    </div>
  );
}
