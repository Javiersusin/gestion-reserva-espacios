import React, { useState, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight, Building2, Calendar, Trash2, Pencil } from "lucide-react";
import { Space, Booking } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { AdminAssignedBadge } from "@/components/ui/AdminAssignedBadge";
import { cn, fmt, getWeekDates, bookingStatusBadge } from "@/lib/utils";
import { DAY_SHORT } from "@/constants";

interface WeeklyAllSpacesPanelProps {
  spaces: Space[];
  bookings: Booking[];
  weekOffset: number;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  onViewSpaceCalendar: (s: Space) => void;
  onSelectDate: (d: string | null) => void;
  onDeleteBooking: (id: string) => Promise<{ error?: string }>;
  onUpdateTitulo?: (id: string, titulo: string) => Promise<{ error?: string }>;
}

export function WeeklyAllSpacesPanel({ spaces, bookings, weekOffset, onPrevWeek, onNextWeek, onViewSpaceCalendar, onSelectDate, onDeleteBooking, onUpdateTitulo }: WeeklyAllSpacesPanelProps) {
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [editTitulo, setEditTitulo] = useState<string|null>(null);
  const [editTituloVal, setEditTituloVal] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editTitulo) editRef.current?.focus(); }, [editTitulo]);
  const saveTitulo = async (id: string) => {
    if (!onUpdateTitulo) return;
    await onUpdateTitulo(id, editTituloVal);
    setEditTitulo(null);
  };

  const weekDates = getWeekDates(weekOffset);
  const todayStr = fmt(new Date());

  const normalSpaces = spaces.filter(s => s.tipo !== "fianza");

  const weekBookings = bookings.filter(b =>
    b.tipo !== "fianza" &&
    (b.status === "confirmed" || b.status === "pending") &&
    weekDates.some(d => fmt(d) === b.date)
  );

  const totalBks = weekBookings.length;

  return (
    <Card className="p-5 max-h-[640px] overflow-y-auto">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-slate-800 text-sm">Ocupación semanal</h3>
        <div className="flex gap-1">
          <button onClick={onPrevWeek} aria-label="Semana anterior" className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors text-slate-500">
            <ChevronLeft size={16}/>
          </button>
          <button onClick={onNextWeek} aria-label="Semana siguiente" className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors text-slate-500">
            <ChevronRight size={16}/>
          </button>
        </div>
      </div>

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
        <div className="space-y-5">
          {weekDates.map((date, i) => {
            const dateStr = fmt(date);
            const dayBks = weekBookings.filter(b => b.date === dateStr);
            if (dayBks.length === 0) return null;
            const isToday = dateStr === todayStr;
            return (
              <div key={dateStr}>
                <button onClick={()=>onSelectDate(dateStr)}
                  className={cn("flex items-center gap-2 mb-3 w-full text-left hover:opacity-80 transition-opacity")}>
                  <span className={cn("text-xs font-bold uppercase tracking-wide", isToday ? "text-blue-600" : "text-slate-500")}>
                    {DAY_SHORT[i]}
                  </span>
                  <span className={cn("text-xs", isToday ? "text-blue-600 font-semibold" : "text-slate-400")}>
                    {date.getDate()}
                  </span>
                  <span className="text-[10px] text-slate-300 ml-auto">{dayBks.length} reserva{dayBks.length !== 1 ? "s" : ""}</span>
                </button>
                {normalSpaces.map(space => {
                  const sBks = dayBks.filter(b => b.spaceId === space.id);
                  if (sBks.length === 0) return null;
                  return (
                    <div key={space.id} className="mb-3 last:mb-0">
                      <button onClick={()=>onViewSpaceCalendar(space)}
                        className="flex items-center gap-1.5 mb-1.5 text-xs font-semibold text-blue-700 uppercase tracking-wide hover:underline">
                        <Building2 size={12}/>
                        {space.name}
                      </button>
                      <div className="space-y-1">
                        {sBks.map(bk => (
                          <div key={bk.id} className="flex items-center justify-between gap-2 px-3 py-2 bg-red-50 border border-red-100 rounded-lg">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p className="text-xs font-semibold text-red-700 truncate">{bk.userName}</p>
                                {bk.createdByAdmin && <AdminAssignedBadge compact className="shrink-0"/>}
                              </div>
                              <p className="text-[10px] text-red-400">{bk.slotStart} – {bk.slotEnd}{bk.userPhone && <span> · {bk.userPhone}</span>}</p>
                              {editTitulo === bk.id ? (
                                <div className="flex items-center gap-1 mt-0.5">
                                  <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                                    onKeyDown={e=>{if(e.key==="Enter")saveTitulo(bk.id);if(e.key==="Escape")setEditTitulo(null);}}
                                    onBlur={() => saveTitulo(bk.id)}
                                    className="flex-1 px-1.5 py-0.5 text-[10px] rounded border border-red-200 bg-white focus:outline-none focus:ring-1 focus:ring-red-400"
                                    placeholder="Título..." aria-label="Editar título"/>
                                  <button onClick={()=>saveTitulo(bk.id)} className="text-[10px] text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer">Ok</button>
                                  <button onClick={()=>setEditTitulo(null)} className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer">X</button>
                                </div>
                              ) : (
                                <button onClick={()=>{setEditTitulo(bk.id);setEditTituloVal(bk.titulo||"");}}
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
                              <button onClick={()=>setDeleteConfirm(bk.id)}
                                className="p-1 text-red-400 hover:text-red-600 hover:bg-red-100 rounded transition-colors cursor-pointer"
                                aria-label="Eliminar reserva">
                                <Trash2 size={13}/>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {totalBks > 0 && (
        <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
          <span className="text-xs text-slate-500">Total</span>
          <span className="text-xs font-bold text-slate-700">{totalBks} reserva{totalBks !== 1 ? "s" : ""}</span>
        </div>
      )}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="del-w-title">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 id="del-w-title" className="font-semibold text-slate-900 mb-2">¿Eliminar reserva?</h3>
            <p className="text-sm text-slate-500 mb-4">La franja quedará disponible y el usuario recibirá un correo avisándole de la cancelación.</p>
            <div className="flex gap-3 justify-end">
              <Btn variant="outline" onClick={()=>setDeleteConfirm(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={async ()=>{
                await onDeleteBooking(deleteConfirm);
                setDeleteConfirm(null);
              }}>Sí, eliminar</Btn>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
