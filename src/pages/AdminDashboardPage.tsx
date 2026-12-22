import React, { useState, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight, Building2, Calendar, X, Trash2, Mail } from "lucide-react";
import { Space, Booking } from "@/types";
import { JS_TO_KEY, MONTH_NAMES, TODAY, DAY_SHORT } from "@/constants";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { cn, fmt, parseD, fmtDisp, getMonthGrid, getWeekDates } from "@/lib/utils";
import { useBookings } from "@/lib/supabase/useBookings";
import { WeeklyAllSpacesPanel } from "@/components/features/WeeklyAllSpacesPanel";
import { AdminAssignedBadge } from "@/components/ui/AdminAssignedBadge";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface AdminDashboardPageProps {
  bookings: Booking[];
  spaces: Space[];
  selectedDate: string | null;
  onSelectDate: (d: string | null) => void;
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
  onViewSpaceCalendar: (s: Space) => void;
  onDeleteBooking: (id: string) => Promise<{ error?: string }>;
  onUpdateTitulo?: (id: string, titulo: string) => Promise<{ error?: string }>;
}

export function AdminDashboardPage({ bookings, spaces, selectedDate, onSelectDate, weekOffset, onWeekOffsetChange, onViewSpaceCalendar, onDeleteBooking, onUpdateTitulo }: AdminDashboardPageProps) {
  useDocumentTitle("Panel de control");
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const cancelDelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (deleteConfirm) cancelDelRef.current?.focus(); }, [deleteConfirm]);
  const [monthOffset, setMonthOffset] = useState(0);
  const [popover, setPopover] = useState<string|null>(null);
  const [editTitulo, setEditTitulo] = useState<string|null>(null);
  const [editTituloVal, setEditTituloVal] = useState("");
  const base = new Date(TODAY.getFullYear(), TODAY.getMonth()+monthOffset, 1);
  const year = base.getFullYear(), month = base.getMonth();
  const grid = getMonthGrid(year, month);
  const todayStr = fmt(TODAY);

  // El calendario mensual pide sólo su propio mes: `bookings` llega acotado a
  // la semana visible y no sirve para contar los otros días del mes.
  const firstOfMonth = fmt(new Date(year, month, 1));
  const lastOfMonth = fmt(new Date(year, month + 1, 0));
  const { bookings: monthBookings, refresh: refreshMonth, updateTitulo: updateTituloMonth } = useBookings(true, {
    fechaDesde: firstOfMonth,
    fechaHasta: lastOfMonth,
    estados: ["confirmada", "pendiente"],
    pageSize: 500,
  });

  const delBk = deleteConfirm ? monthBookings.find(b => b.id === deleteConfirm) ?? bookings.find(b => b.id === deleteConfirm) ?? null : null;
  const dayCount = (d:Date) => monthBookings.filter(b=>b.date===fmt(d)&&b.status==="confirmed").length;
  const detailBks = selectedDate ? monthBookings.filter(b=>b.date===selectedDate&&b.status==="confirmed") : [];
  // El borrado se hace con la instancia de la semana (refresca el panel
  // semanal) y luego se refresca también la del mes (la rejilla).
  const handleDelete = async (id: string) => {
    const r = await onDeleteBooking(id);
    if (!r.error) refreshMonth();
    setDeleteConfirm(null);
    return r;
  };
  const handleUpdateTitulo = async (id: string, titulo: string) => {
    const r = await updateTituloMonth(id, titulo);
    if (!r.error) onUpdateTitulo?.(id, titulo);
    return r;
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Calendario general</h1>
        <p className="text-slate-500 mt-1 text-sm">Haz clic en un día para ver el detalle de reservas de todos los espacios.</p>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_390px] gap-8 items-start">
        <Card className="p-6">
          <div className="flex items-center justify-between mb-6">
            <button onClick={()=>setMonthOffset(o=>o-1)} className="p-2 rounded-lg hover:bg-slate-100 transition-colors">
              <ChevronLeft size={18} className="text-slate-600"/>
            </button>
            <h2 className="font-semibold text-slate-900">{MONTH_NAMES[month]} {year}</h2>
            <button onClick={()=>setMonthOffset(o=>o+1)} className="p-2 rounded-lg hover:bg-slate-100 transition-colors">
              <ChevronRight size={18} className="text-slate-600"/>
            </button>
          </div>
          <div className="grid grid-cols-7 mb-1">
            {["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].map(d=>(
              <div key={d} className="text-center py-1">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{d}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {grid.map((d,i)=>{
              if (!d) return <div key={i}/>;
              const ds=fmt(d), count=dayCount(d), isToday=ds===todayStr, isSel=ds===selectedDate;
              return (
                <button key={i} onClick={()=>onSelectDate(isSel?null:ds)}
                  className={cn("relative aspect-square rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all text-sm font-medium",
                    isSel?"bg-slate-900 text-white":"hover:bg-slate-100 text-slate-700",
                    !isSel&&isToday&&"bg-blue-600 text-white"
                  )}>
                  <span>{d.getDate()}</span>
                  {count>0 && <span className={cn("text-[10px] font-bold",(isSel||isToday)?"text-white/60":"text-blue-600")}>{count}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-4 mt-5 pt-4 border-t border-slate-100">
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 bg-blue-600 rounded-full"/><span className="text-xs text-slate-500">Hoy</span></div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 bg-slate-900 rounded-full"/><span className="text-xs text-slate-500">Seleccionado</span></div>
            <div className="flex items-center gap-1.5"><span className="text-xs font-bold text-blue-600">N</span><span className="text-xs text-slate-500">Reservas</span></div>
          </div>
        </Card>
        {selectedDate ? (
          <Card className="p-6 max-h-[640px] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-semibold text-slate-900 capitalize text-sm">{fmtDisp(selectedDate)}</h3>
                <p className="text-xs text-slate-400 mt-0.5">{detailBks.length} reservas activas</p>
              </div>
              <button onClick={()=>onSelectDate(null)} className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors">
                <X size={16} className="text-slate-400"/>
              </button>
            </div>
            {spaces.map(space=>{
              const dayKey = JS_TO_KEY[parseD(selectedDate).getDay()];
              const ds = space.schedule[dayKey];
              const sBks = detailBks.filter(b=>b.spaceId===space.id);
              if (!ds?.isOpen && sBks.length===0) return null;
              return (
                <div key={space.id} className="mb-5">
                  <div className="flex items-center gap-2 mb-2">
                    <Building2 size={13} className="text-slate-400"/>
                    <button onClick={()=>onViewSpaceCalendar(space)}
                      className="text-xs font-semibold text-blue-700 uppercase tracking-wide hover:underline">
                      {space.name}
                    </button>
                  </div>
                  {!ds?.isOpen ? (
                    <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-xs text-slate-400">Cerrado este día</p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {ds.slots.map(slot=>{
                        const bk = sBks.find(b=>b.slotStart===slot.start);
                        return (
                          <div key={slot.id} className={cn("px-3 py-2.5 rounded-lg border",bk?"bg-red-50 border-red-200":"bg-emerald-50 border-emerald-200")}>
                            <div className="flex items-center justify-between gap-2">
                              <span className={cn("text-xs font-semibold",bk?"text-red-700":"text-emerald-700")}>
                                {slot.start} – {slot.end}
                              </span>
                              {bk ? (
                                <Badge color={bk.paymentStatus==="paid"?"green":"amber"}>
                                  {bk.paymentStatus==="paid"?"Pagado":"Pendiente de pago"}
                                </Badge>
                              ) : <Badge color="green">Disponible</Badge>}
                            </div>
                            {bk && (
                              <div className="relative inline-block mt-1">
                                <button onClick={()=>setPopover(popover===bk.id?null:bk.id)}
                                  className="text-xs text-red-600 font-semibold hover:text-red-800 underline decoration-dotted cursor-pointer">
                                  {bk.userName}
                                </button>
                                {popover===bk.id && (
                                  <div className="absolute left-0 top-full mt-1.5 z-20 bg-slate-900 text-white rounded-xl shadow-xl p-3.5 w-64"
                                    onClick={e=>e.stopPropagation()}>
                                    <div className="flex items-center justify-between mb-2.5">
                                      <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">Detalle</span>
                                      <button onClick={()=>setPopover(null)} className="text-slate-500 hover:text-slate-300">
                                        <X size={13}/>
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-1.5 mb-1 flex-wrap"><p className="text-sm font-semibold text-white">{bk.userName}</p>{bk.createdByAdmin && <AdminAssignedBadge compact variant="dark"/>}</div>
                                    <p className="text-xs text-slate-400 break-all mb-2.5">{bk.userEmail}{bk.userPhone && <span> · {bk.userPhone}</span>}</p>
                                    {editTitulo === bk.id ? (
                                      <div className="mb-2.5 flex items-center gap-1.5">
                                        <input value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                                          className="flex-1 px-2 py-1 text-xs rounded bg-slate-700 text-white border border-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-400"
                                          placeholder="Título..." aria-label="Editar título de la reserva"/>
                                        <button onClick={async ()=>{
                                          await handleUpdateTitulo(bk.id, editTituloVal);
                                          setEditTitulo(null);
                                        }} className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer">Guardar</button>
                                        <button onClick={()=>setEditTitulo(null)} className="text-xs text-slate-400 hover:text-slate-300 cursor-pointer">X</button>
                                      </div>
                                    ) : (
                                      <div className="mb-2.5">
                                        <button onClick={()=>{setEditTitulo(bk.id); setEditTituloVal(bk.titulo || "");}}
                                          className="group flex items-center gap-1.5 text-xs cursor-pointer">
                                          <span className="text-slate-400 font-medium">Título:</span>
                                          <span className="text-slate-200 group-hover:text-white transition-colors">
                                            {bk.titulo ? bk.titulo : <span className="text-slate-500 italic">—</span>}
                                          </span>
                                          <svg className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
                                        </button>
                                      </div>
                                    )}
                                    <button onClick={()=>{ setDeleteConfirm(bk.id); setPopover(null); }}
                                      className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 transition-colors cursor-pointer">
                                      <Trash2 size={12}/> Eliminar reserva
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {detailBks.length===0 && (
              <div className="text-center py-10">
                <Calendar size={28} className="text-slate-200 mx-auto mb-2"/>
                <p className="text-slate-400 text-sm">Sin reservas para este día.</p>
              </div>
            )}
          </Card>
        ) : (
          <WeeklyAllSpacesPanel spaces={spaces} bookings={bookings} weekOffset={weekOffset} onPrevWeek={()=>onWeekOffsetChange(weekOffset-1)} onNextWeek={()=>onWeekOffsetChange(weekOffset+1)} onViewSpaceCalendar={onViewSpaceCalendar} onSelectDate={onSelectDate} onDeleteBooking={handleDelete} onUpdateTitulo={handleUpdateTitulo}/>
        )}
      </div>
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="del-title" aria-describedby="del-desc">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 id="del-title" className="font-semibold text-slate-900 mb-2">¿Eliminar reserva?</h3>
            <p id="del-desc" className="text-sm text-slate-500 mb-4">La franja quedará disponible para otros usuarios y el usuario recibirá un correo avisándole de la cancelación.</p>
            {delBk && (
              <div className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-100 rounded-xl mb-5">
                <Mail size={16} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true"/>
                <p className="text-xs text-amber-800">
                  Se enviará un email a <strong>{delBk.userEmail}</strong> notificando la cancelación de su reserva.
                </p>
              </div>
            )}
            <div className="flex gap-3 justify-end">
              <Btn ref={cancelDelRef} variant="outline" onClick={()=>setDeleteConfirm(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={async ()=>{
                await handleDelete(deleteConfirm);
              }}>Sí, eliminar</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
