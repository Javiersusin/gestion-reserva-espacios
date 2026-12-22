import React, { useState, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight, Calendar, Pencil, Trash2, RotateCcw } from "lucide-react";
import { Booking, Space, RecurringBooking } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { AdminAssignedBadge } from "@/components/ui/AdminAssignedBadge";
import { cn, fmt, getWeekDates, bookingStatusBadge } from "@/lib/utils";
import { DAY_SHORT, JS_DAY_TO_SHORT } from "@/constants";

interface WeeklyOccupiedPanelProps {
  space: Space;
  bookings: Booking[];
  weekOffset: number;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  onUpdateTitulo?: (id: string, titulo: string) => Promise<{ error?: string }>;
  onDeleteBooking?: (id: string) => Promise<{ error?: string }>;
  recurringBookings?: RecurringBooking[];
  onCancelRecurringGroup?: (grupoId: string) => Promise<{ error?: string }>;
}

export function WeeklyOccupiedPanel({ space, bookings, weekOffset, onPrevWeek, onNextWeek, onUpdateTitulo, onDeleteBooking, recurringBookings = [], onCancelRecurringGroup }: WeeklyOccupiedPanelProps) {
  const [editTituloId, setEditTituloId] = useState<string|null>(null);
  const [editTituloVal, setEditTituloVal] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<string|null>(null);
  const [view, setView] = useState<"semana"|"bloques">("semana");
  const [deleteGrupo, setDeleteGrupo] = useState<string|null>(null);
  const [grupoMsg, setGrupoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [grupoProcessing, setGrupoProcessing] = useState<string|null>(null);
  const editRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editTituloId) editRef.current?.focus(); }, [editTituloId]);

  const saveTitulo = async (id: string) => {
    if (!onUpdateTitulo) return;
    await onUpdateTitulo(id, editTituloVal);
    setEditTituloId(null);
  };

  const weekDates = getWeekDates(weekOffset);
  const todayStr = fmt(new Date());

  const weekBookings = bookings.filter(b =>
    b.spaceId === space.id &&
    (b.status === "confirmed" || b.status === "pending") &&
    weekDates.some(d => fmt(d) === b.date)
  );

  const grouped = weekDates.reduce((acc, date) => {
    const dateStr = fmt(date);
    const bks = weekBookings.filter(b => b.date === dateStr);
    if (bks.length > 0) acc.set(dateStr, bks);
    return acc;
  }, new Map<string, Booking[]>());

  const totalBks = weekBookings.length;

  const activeGroups = React.useMemo(() => {
    const map = new Map<string, RecurringBooking[]>();
    for (const r of recurringBookings) {
      if (r.spaceId !== space.id || r.estado !== "confirmada") continue;
      const key = r.grupoId || r.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries())
      .map(([key, rows]) => {
        const sorted = [...rows].sort((a, b) => a.slotStart.localeCompare(b.slotStart));
        return { key, rows: sorted, main: sorted[0] };
      })
      .sort((a, b) => a.main.createdAt.localeCompare(b.main.createdAt));
  }, [recurringBookings, space.id]);

  const cancelGrupo = async (grupoId: string) => {
    if (!onCancelRecurringGroup) return;
    setGrupoProcessing(grupoId);
    const { error } = await onCancelRecurringGroup(grupoId);
    setGrupoProcessing(null);
    setDeleteGrupo(null);
    setGrupoMsg(error
      ? { ok: false, text: error }
      : { ok: true, text: "Bloque recurrente eliminado. Se ha avisado al usuario por correo." });
    if (!error) setTimeout(() => setGrupoMsg(null), 4000);
  };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
        <div className="flex gap-1 bg-slate-100 rounded-lg p-0.5" role="tablist" aria-label="Vista del panel">
          {([["semana", "Ocupación semanal"], ["bloques", "Bloques recurrentes"]] as const).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className={cn("px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
              {label}
              {v === "bloques" && activeGroups.length > 0 && (
                <span className="ml-1 text-[10px] text-slate-400">({activeGroups.length})</span>
              )}
            </button>
          ))}
        </div>
        {view === "semana" && (
          <div className="flex gap-1">
            <button onClick={onPrevWeek} aria-label="Semana anterior" className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors text-slate-500">
              <ChevronLeft size={16}/>
            </button>
            <button onClick={onNextWeek} aria-label="Semana siguiente" className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors text-slate-500">
              <ChevronRight size={16}/>
            </button>
          </div>
        )}
      </div>

      {grupoMsg && (
        <p className={cn("text-xs mb-3 px-3 py-2 rounded-lg border break-words",
          grupoMsg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-red-50 border-red-200 text-red-600")}
          role="status">
          {grupoMsg.text}
        </p>
      )}

      {view === "bloques" ? (
        <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
          {activeGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10">
              <RotateCcw size={24} className="text-slate-200 mb-2"/>
              <p className="text-sm text-slate-400">No hay bloques recurrentes aceptados.</p>
            </div>
          ) : activeGroups.map(g => (
            <div key={g.key} className="px-3 py-3 bg-indigo-50/60 border border-indigo-100 rounded-lg">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <p className="text-xs font-semibold text-indigo-900 truncate">{g.main.userName}</p>
                    {g.main.createdByAdmin && <AdminAssignedBadge compact className="shrink-0"/>}
                    <Badge color="blue">{g.rows.length} franja{g.rows.length !== 1 ? "s" : ""}</Badge>
                  </div>
                  {g.main.titulo && <p className="text-[11px] text-indigo-500 mt-0.5 truncate">{g.main.titulo}</p>}
                  <p className="text-[11px] text-slate-500 mt-1">
                    {[...g.main.diasSemana].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)).map(d => JS_DAY_TO_SHORT[d]).join(", ")}
                    <span className="text-slate-300 mx-1">·</span>
                    {g.main.semanaAltas ? "Quincenal" : "Semanal"}
                  </p>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {g.rows.map(r => (
                      <span key={r.id} className="px-1.5 py-0.5 rounded bg-white border border-indigo-100 text-[11px] text-slate-600 font-medium">
                        {r.slotStart} – {r.slotEnd}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    {g.main.fechaInicio} → {g.main.fechaFin}
                    <span className="text-slate-300 mx-1">·</span>
                    {g.main.totalDates} fechas
                  </p>
                </div>
                {onCancelRecurringGroup && (
                  <button onClick={() => setDeleteGrupo(g.key)} disabled={grupoProcessing === g.key}
                    className="p-1.5 text-indigo-300 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    aria-label={`Eliminar bloque recurrente de ${g.main.userName}`}>
                    <Trash2 size={14}/>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
      <>
      <p className="text-xs text-slate-400 mb-4 capitalize">
        {weekDates[0].toLocaleDateString("es-ES",{day:"numeric",month:"short"})}
        {" — "}
        {weekDates[6].toLocaleDateString("es-ES",{day:"numeric",month:"short",year:"numeric"})}
      </p>

      {totalBks === 0 ? (
        <div className="flex flex-col items-center justify-center py-10">
          <Calendar size={24} className="text-slate-200 mb-2"/>
          <p className="text-sm text-slate-400">Sin reservas esta semana.</p>
        </div>
      ) : (
        <div className="space-y-4 max-h-[480px] overflow-y-auto">
          {weekDates.map((date, i) => {
            const dateStr = fmt(date);
            const bks = grouped.get(dateStr) || [];
            if (bks.length === 0) return null;
            const isToday = dateStr === todayStr;
            return (
              <div key={dateStr}>
                <div className="flex items-center gap-2 mb-2 sticky top-0 bg-white py-1">
                  <span className={cn("text-xs font-bold uppercase tracking-wide", isToday ? "text-blue-600" : "text-slate-500")}>
                    {DAY_SHORT[i]}
                  </span>
                  <span className={cn("text-xs", isToday ? "text-blue-600 font-semibold" : "text-slate-400")}>
                    {date.getDate()}
                  </span>
                  <span className="text-[10px] text-slate-300 ml-auto">{bks.length} reserva{bks.length !== 1 ? "s" : ""}</span>
                </div>
                <div className="space-y-1.5">
                  {bks.map(bk => (
                    <div key={bk.id} className="flex items-center justify-between gap-2 px-3 py-2 bg-red-50 border border-red-100 rounded-lg">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-xs font-semibold text-red-700 truncate">{bk.userName}</p>
                          {bk.createdByAdmin && <AdminAssignedBadge compact className="shrink-0"/>}
                        </div>
                        <p className="text-[10px] text-red-400">{bk.slotStart} – {bk.slotEnd}{bk.userPhone && <span> · {bk.userPhone}</span>}</p>
                        {editTituloId === bk.id ? (
                          <div className="flex items-center gap-1 mt-0.5">
                            <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                              onKeyDown={e=>{if(e.key==="Enter")saveTitulo(bk.id);if(e.key==="Escape")setEditTituloId(null);}}
                              onBlur={() => saveTitulo(bk.id)}
                              className="flex-1 px-1.5 py-0.5 text-[10px] rounded border border-red-200 bg-white focus:outline-none focus:ring-1 focus:ring-red-400"
                              placeholder="Título..." aria-label="Editar título"/>
                            <button onClick={()=>saveTitulo(bk.id)} className="text-[10px] text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer">Ok</button>
                            <button onClick={()=>setEditTituloId(null)} className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer">X</button>
                          </div>
                        ) : (
                          <button onClick={()=>{setEditTituloId(bk.id);setEditTituloVal(bk.titulo||"");}}
                            className="inline-flex items-center gap-1 text-[10px] mt-0.5 cursor-pointer hover:bg-red-100 rounded px-1.5 py-0.5 -ml-1.5 transition-colors max-w-full"
                            aria-label="Editar título">
                            {bk.titulo ? (
                              <span className="text-red-500 font-medium truncate">{bk.titulo}</span>
                            ) : (
                              <span className="text-red-300 italic">—</span>
                            )}
                            <Pencil size={11} className="text-red-400 shrink-0"/>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                      {(() => { const badge = bookingStatusBadge(bk.isFree, bk.status, bk.paymentStatus); return (
                        <Badge color={badge.color}>{badge.label}</Badge>
                      ); })()}
                        {onDeleteBooking && (
                          <button onClick={()=>setDeleteConfirm(bk.id)}
                            className="p-1 text-red-400 hover:text-red-600 hover:bg-red-100 rounded transition-colors cursor-pointer"
                            aria-label="Eliminar reserva">
                            <Trash2 size={13}/>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalBks > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
          <span className="text-xs text-slate-500">Total</span>
          <span className="text-xs font-bold text-slate-700">{totalBks} reserva{totalBks !== 1 ? "s" : ""}</span>
        </div>
      )}
      </>
      )}

      {deleteGrupo && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="del-grupo-title">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <h3 id="del-grupo-title" className="font-semibold text-slate-900 mb-2">¿Eliminar bloque recurrente?</h3>
            <p className="text-sm text-slate-500 mb-4">
              Se liberarán todas las franjas futuras del bloque y el usuario recibirá un único correo
              con los días y horarios que se cancelan. Las fechas pasadas se conservan como histórico.
            </p>
            <div className="flex gap-3 justify-end">
              <Btn variant="outline" onClick={()=>setDeleteGrupo(null)}>Cancelar</Btn>
              <Btn variant="danger" disabled={grupoProcessing === deleteGrupo}
                onClick={()=>cancelGrupo(deleteGrupo)}>Sí, eliminar bloque</Btn>
            </div>
          </div>
        </div>
      )}

      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-semibold text-slate-900 mb-2">¿Eliminar reserva?</h3>
            <p className="text-sm text-slate-500 mb-4">La franja quedará disponible y el usuario recibirá un correo avisándole de la cancelación.</p>
            <div className="flex gap-3 justify-end">
              <Btn variant="outline" onClick={()=>setDeleteConfirm(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={async ()=>{
                if (onDeleteBooking) await onDeleteBooking(deleteConfirm);
                setDeleteConfirm(null);
              }}>Sí, eliminar</Btn>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
