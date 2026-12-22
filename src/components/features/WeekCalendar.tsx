import React, { useState, useMemo, useRef, useEffect } from "react";
import { X, Trash2, Pencil } from "lucide-react";
import { Space, Booking, DateBlock } from "@/types";
import { JS_TO_KEY, DAY_SHORT } from "@/constants";
import { cn, fmt, getWeekDates } from "@/lib/utils";
import { AdminAssignedBadge } from "@/components/ui/AdminAssignedBadge";

interface WeekCalendarProps {
  space: Space;
  bookings: Booking[];
  bloqueos?: DateBlock[];
  isAdmin?: boolean;
  onSelectSlot?: (date: string, slotStart: string, slotEnd: string) => void;
  weekOffset?: number;
  onWeekOffsetChange?: (offset: number) => void;
  onDeleteBooking?: (id: string) => Promise<{ error?: string }>;
  onUpdateTitulo?: (id: string, titulo: string) => Promise<{ error?: string }>;
  diasAntelacion?: number;
  otherPendingKeys?: Set<string>;
  otherConfirmedCounts?: Map<string, number>;
}

export function WeekCalendar({ space, bookings, bloqueos = [], isAdmin, onSelectSlot, weekOffset: controlledOffset, onWeekOffsetChange, onDeleteBooking, onUpdateTitulo, diasAntelacion = 0, otherPendingKeys, otherConfirmedCounts }: WeekCalendarProps) {
  const [internalOffset, setInternalOffset] = useState(0);
  const [popover, setPopover] = useState<string|null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string|null>(null);
  const [editTituloId, setEditTituloId] = useState<string|null>(null);
  const [editTituloVal, setEditTituloVal] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editTituloId) editRef.current?.focus(); }, [editTituloId]);
  const isControlled = controlledOffset !== undefined;
  const weekOffset = isControlled ? controlledOffset : internalOffset;
  const setWeekOffset = (fn: (prev: number) => number) => {
    const next = fn(weekOffset);
    if (onWeekOffsetChange) onWeekOffsetChange(next);
    else setInternalOffset(next);
  };
  const saveTitulo = async (id: string) => {
    if (!onUpdateTitulo) return;
    await onUpdateTitulo(id, editTituloVal);
    setEditTituloId(null);
  };

  const weekDates = getWeekDates(weekOffset);
  const todayStr = fmt(new Date());
  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  const advanceDate = new Date();
  advanceDate.setDate(advanceDate.getDate() + diasAntelacion);
  const advanceDateStr = fmt(advanceDate);
  const isPastDate = (d: Date) => fmt(d) < todayStr;
  const isBeforeAdvance = (d: Date) => !isAdmin && diasAntelacion > 0 && fmt(d) < advanceDateStr;
  const isPastSlot = (d: Date, slotStart: string) => fmt(d) < todayStr || (fmt(d) === todayStr && slotStart <= nowHHMM) || isBeforeAdvance(d);

  const isDateBlocked = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const b of bloqueos) {
      if (b.spaceId !== space.id) continue;
      const start = new Date(b.fechaInicio + "T00:00:00");
      const end = new Date(b.fechaFin + "T23:59:59.999");
      for (const d of weekDates) {
        const dStart = new Date(fmt(d) + "T00:00:00");
        if (dStart >= start && dStart <= end) {
          map.set(fmt(d), true);
        }
      }
    }
    return map;
  }, [bloqueos, space.id, weekDates]);

  const allSlotStarts = Array.from(new Set(
    weekDates.flatMap(date => {
      if (isDateBlocked.get(fmt(date))) return [];
      const ds = space.schedule[JS_TO_KEY[date.getDay()]];
      return ds?.isOpen ? ds.slots.map(s=>s.start) : [];
    })
  )).sort();

  const getSlotInfo = (date: Date, slotStart: string) => {
    const dateStr = fmt(date);
    if (isDateBlocked.get(dateStr)) return { type: "blocked" as const };
    const ds = space.schedule[JS_TO_KEY[date.getDay()]];
    if (!ds?.isOpen) return { type: "closed" as const };
    const slot = ds.slots.find(s=>s.start===slotStart);
    if (!slot) return { type: "none" as const };
    const key = `${space.id}|${dateStr}|${slot.start}`;
    const confirmedBks = bookings.filter(b=>b.spaceId===space.id&&b.date===dateStr&&b.slotStart===slot.start&&b.status==="confirmed");
    const pendingBks = bookings.filter(b=>b.spaceId===space.id&&b.date===dateStr&&b.slotStart===slot.start&&b.status==="pending");
    const otherConfirmed = otherConfirmedCounts?.get(key) ?? 0;
    const isFull = (confirmedBks.length + otherConfirmed) >= space.slotsPerTime;
    const hasOtherPending = !isAdmin && otherPendingKeys?.has(key);
    const isPending = !isFull && (pendingBks.length > 0 || !!hasOtherPending);
    if (isFull) return { type: "full" as const, slot, bk: confirmedBks[0], dateStr };
    if (isPending) return { type: "pending" as const, slot, bk: pendingBks[0], dateStr };
    return { type: "free" as const, slot, bk: undefined, dateStr };
  };

  const navHeader = (
    <div className="flex items-center justify-between mb-4">
      <button onClick={()=>setWeekOffset(w=>w-1)} aria-label="Semana anterior" className="p-2 rounded-lg hover:bg-slate-100 transition-colors text-slate-600"><ChevronLeftSmall/></button>
      <p className="font-semibold text-slate-900 capitalize text-xs sm:text-sm text-center">
        {weekDates[0].toLocaleDateString("es-ES",{day:"numeric",month:"long"})}
        {" — "}
        {weekDates[6].toLocaleDateString("es-ES",{day:"numeric",month:"long",year:"numeric"})}
      </p>
      <button onClick={()=>setWeekOffset(w=>w+1)} aria-label="Semana siguiente" className="p-2 rounded-lg hover:bg-slate-100 transition-colors text-slate-600"><ChevronRightSmall/></button>
    </div>
  );

  return (
    <div>
      {navHeader}

      {/* MOBILE */}
      <div className="block md:hidden px-1">
        <div className="grid gap-1.5 mb-2" style={{gridTemplateColumns:"2.75rem repeat(7,1fr)"}}>
          <div/>
          {weekDates.map((date,i)=>{
            const isToday = fmt(date)===todayStr;
            const past = isPastDate(date);
            const restricted = isBeforeAdvance(date) && !past;
            return (
              <div key={i} className={cn("text-center py-2 rounded-lg",past?"bg-slate-50":restricted?"bg-slate-100":isToday?"bg-blue-600":"bg-slate-100")}>
                <p className={cn("text-[9px] font-bold uppercase tracking-wide",past?"text-slate-300":restricted?"text-slate-300":isToday?"text-blue-100":"text-slate-400")}>{DAY_SHORT[i]}</p>
                <p className={cn("text-sm font-bold leading-none mt-0.5",past?"text-slate-300":restricted?"text-slate-300":isToday?"text-white":"text-slate-700")}>{date.getDate()}</p>
              </div>
            );
          })}
        </div>

        {allSlotStarts.length===0 ? (
          <p className="text-center text-slate-400 text-sm py-8">Sin franjas horarias definidas</p>
        ) : allSlotStarts.map(slotStart=>(
          <div key={slotStart} className="grid gap-1.5 mt-1.5" style={{gridTemplateColumns:"2.75rem repeat(7,1fr)"}}>
            <div className="flex items-center justify-end pr-1.5">
              <span className="text-[10px] text-slate-500 font-semibold leading-none">{slotStart}</span>
            </div>
            {weekDates.map((date,i)=>{
              const past = isPastSlot(date, slotStart);
              const info = getSlotInfo(date, slotStart);
              if (past) return <div key={i} className="h-11 rounded-lg bg-slate-50 border border-slate-100 opacity-50"/>;
              if (info.type==="blocked") return <div key={i} className="h-11 rounded-lg bg-slate-100 border border-slate-200 opacity-60"><span className="text-[8px] text-slate-400">Bloqueado</span></div>;
              if (info.type==="closed") return <div key={i} className="h-11 rounded-lg bg-slate-100 border border-slate-200"/>;
              if (info.type==="none")   return <div key={i} className="h-11 rounded-lg bg-slate-50"/>;
              const isFull = info.type==="full";
              const isPending = info.type==="pending";
              const { slot, bk, dateStr } = info as any;
              return (
                <div key={i} className="relative">
                  <div
                    onClick={()=>{
                      if (isAdmin && (isFull || isPending) && bk) { setPopover(popover===bk.id?null:bk.id); return; }
                      if (!isFull && onSelectSlot) onSelectSlot(dateStr, slot.start, slot.end);
                    }}
                    title={!isAdmin && isPending ? "Otro usuario ya ha solicitado este horario. El administrador decidirá." : undefined}
                    className={cn(
                      "h-11 rounded-lg border flex items-center justify-center transition-all select-none",
                      isFull ? cn("bg-red-100 border-red-300", isAdmin&&"cursor-pointer") :
                      isPending ? cn("bg-amber-100 border-amber-300", (isAdmin||onSelectSlot)&&"cursor-pointer hover:bg-amber-200 active:scale-95") :
                      onSelectSlot
                        ? "bg-emerald-100 border-emerald-300 cursor-pointer hover:bg-emerald-200 active:scale-95"
                        : "bg-emerald-100 border-emerald-300"
                    )}>
                    {isAdmin && (isFull || isPending) && bk && (
                      <span className={cn("text-[9px] font-bold truncate px-0.5 leading-none pointer-events-none", isFull?"text-red-700":"text-amber-700")}>
                        {bk.userName.split(" ")[0].slice(0,4)}
                      </span>
                    )}
                    {!isAdmin && !isFull && !isPending && <span className="text-[9px] text-emerald-700 font-semibold">Libre</span>}
                    {!isAdmin && !isFull && isPending && <span className="text-[9px] text-amber-700 font-semibold">Solicitar</span>}
                  </div>
                  {isAdmin && (isFull || isPending) && bk && popover===bk.id && (
                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-20 bg-slate-900 text-white rounded-xl shadow-xl p-3.5 w-56"
                      onClick={e=>e.stopPropagation()}>
                      <div className="flex items-center justify-between mb-2.5">
                        <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">Detalle</span>
                                  <button onClick={()=>setPopover(null)} aria-label="Cerrar" className="text-slate-500 hover:text-slate-300"><X size={13} aria-hidden="true"/></button>
                      </div>
                      <div className="flex items-center gap-1.5 mb-1 flex-wrap"><p className="text-sm font-semibold text-white">{bk.userName}</p>{bk.createdByAdmin && <AdminAssignedBadge compact variant="dark"/>}</div>
                      <p className="text-xs text-slate-400 break-all mb-2.5">{bk.userEmail}{bk.userPhone && <span> · {bk.userPhone}</span>}</p>
                      {editTituloId === bk.id ? (
                        <div className="flex items-center gap-1.5 mb-2">
                          <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                            onKeyDown={e=>{if(e.key==="Enter")saveTitulo(bk.id);if(e.key==="Escape")setEditTituloId(null);}}
                            onBlur={() => saveTitulo(bk.id)}
                            className="flex-1 px-2 py-1 text-xs rounded bg-slate-700 text-white border border-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-400"
                            placeholder="Título..." aria-label="Editar título"/>
                          <button onClick={()=>saveTitulo(bk.id)} className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer">Guardar</button>
                          <button onClick={()=>setEditTituloId(null)} className="text-xs text-slate-400 hover:text-slate-300 cursor-pointer">X</button>
                        </div>
                      ) : (
                        <button onClick={()=>{setEditTituloId(bk.id);setEditTituloVal(bk.titulo||"");}}
                          className="inline-flex items-center gap-1.5 text-xs mb-2 cursor-pointer hover:bg-slate-700 rounded-lg px-2 py-1 -ml-2 transition-colors"
                          aria-label="Editar título">
                          {bk.titulo ? (
                            <span className="text-slate-300">{bk.titulo}</span>
                          ) : (
                            <span className="text-slate-500 italic">—</span>
                          )}
                          <Pencil size={13} className="text-blue-400 shrink-0"/>
                        </button>
                      )}
                      {deleteConfirm === bk.id ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400">¿Eliminar?</span>
                          <button onClick={async (e)=>{e.stopPropagation(); if (onDeleteBooking) await onDeleteBooking(bk.id); setDeleteConfirm(null); setPopover(null); }}
                            className="text-xs text-red-400 hover:text-red-300 font-semibold cursor-pointer">Sí</button>
                          <button onClick={(e)=>{e.stopPropagation(); setDeleteConfirm(null); }}
                            className="text-xs text-slate-400 hover:text-slate-300 cursor-pointer">No</button>
                        </div>
                      ) : onDeleteBooking && (
                        <button onClick={(e)=>{e.stopPropagation(); setDeleteConfirm(bk.id); }}
                          className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 transition-colors cursor-pointer">
                          <Trash2 size={12}/> Eliminar
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}

        <div className="flex items-center justify-center gap-3 mt-3 pt-3 border-t border-slate-100 flex-wrap">
          <div className="flex items-center gap-1">
            <div className="w-2.5 h-2.5 rounded-sm bg-emerald-100 border border-emerald-300 shrink-0"/>
            <span className="text-[10px] text-slate-400 whitespace-nowrap">Disponible</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-2.5 h-2.5 rounded-sm bg-amber-100 border border-amber-300 shrink-0"/>
            <span className="text-[10px] text-slate-400 whitespace-nowrap">Pendiente</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-2.5 h-2.5 rounded-sm bg-red-100 border border-red-300 shrink-0"/>
            <span className="text-[10px] text-slate-400 whitespace-nowrap">Reservado</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-2.5 h-2.5 rounded-sm bg-slate-100 border border-slate-200 shrink-0"/>
            <span className="text-[10px] text-slate-400 whitespace-nowrap">Cerrado</span>
          </div>
        </div>
      </div>

      {/* DESKTOP */}
      <div className="hidden md:block">
        <div className="grid grid-cols-7 gap-1.5">
          {weekDates.map((date,i)=>{
            const dayKey = JS_TO_KEY[date.getDay()];
            const ds = space.schedule[dayKey];
            const dateStr = fmt(date);
            const isToday = dateStr===todayStr;
            const past = isPastDate(date);
            const restricted = isBeforeAdvance(date) && !past;
            return (
              <div key={i} className="min-w-0">
                <div className={cn("text-center py-2.5 rounded-xl mb-2",past?"bg-slate-50":restricted?"bg-slate-100":isToday?"bg-blue-600":"bg-slate-100")}>
                  <p className={cn("text-[10px] font-semibold uppercase tracking-widest",past?"text-slate-300":restricted?"text-slate-300":isToday?"text-blue-100":"text-slate-400")}>{DAY_SHORT[i]}</p>
                  <p className={cn("text-lg font-bold mt-0.5 leading-none",past?"text-slate-300":restricted?"text-slate-300":isToday?"text-white":"text-slate-800")}>{date.getDate()}</p>
                </div>
                <div className="space-y-1.5">
                  {isDateBlocked.get(dateStr) ? (
                    <div className="p-2 rounded-lg bg-slate-100 text-center border border-slate-200 opacity-60">
                      <p className="text-[10px] text-slate-400 font-medium">Bloqueado</p>
                    </div>
                  ) : !ds?.isOpen ? (
                    <div className="p-2 rounded-lg bg-slate-100 text-center border border-slate-200">
                      <p className="text-[10px] text-slate-400 font-medium">Cerrado</p>
                    </div>
                  ) : ds.slots.length===0 ? (
                    <div className="p-2 rounded-lg bg-slate-50 text-center">
                      <p className="text-[10px] text-slate-400">Sin franjas</p>
                    </div>
                  ) : ds.slots.map(slot=>{
                    const mobileKey = `${space.id}|${dateStr}|${slot.start}`;
                    const slotBks = bookings.filter(b=>b.spaceId===space.id&&b.date===dateStr&&b.slotStart===slot.start&&b.status==="confirmed");
                    const otherConfirmed = otherConfirmedCounts?.get(mobileKey) ?? 0;
                    const isFull = (slotBks.length + otherConfirmed) >= space.slotsPerTime;
                    const bk = slotBks[0] || (otherConfirmed > 0 ? { id: "__other_confirmed__" } as Booking : undefined);
                    const slotPast = isPastSlot(date, slot.start);
                    const hasOtherPending = !isAdmin && !isFull && otherPendingKeys?.has(mobileKey);
                    const hasOwnPending = !isFull && bookings.find(b=>b.spaceId===space.id&&b.date===dateStr&&b.slotStart===slot.start&&b.status==="pending");
                    const isPending = !isFull && (hasOwnPending || hasOtherPending);
                    const pendingBk = hasOwnPending || (hasOtherPending ? { id: "__other_pending__" } as Booking : undefined);
                    if (isDateBlocked.get(dateStr)) return (
                      <div key={slot.id} className="p-2 rounded-lg text-[10px] border bg-slate-100 border-slate-200 text-slate-400 opacity-60">
                        <p className="font-bold">{slot.start}</p>
                        <p className="opacity-60">– {slot.end}</p>
                      </div>
                    );
                    if (slotPast) return (
                      <div key={slot.id} className="p-2 rounded-lg text-[10px] border bg-slate-50 border-slate-100 text-slate-300 opacity-50">
                        <p className="font-bold">{slot.start}</p>
                        <p className="opacity-60">– {slot.end}</p>
                      </div>
                    );
                    return (
                      <div key={slot.id}
                        onClick={()=>!isFull&&!isDateBlocked.get(dateStr)&&onSelectSlot?.(dateStr,slot.start,slot.end)}
                    title={!isAdmin && isPending ? (pendingBk ? "Tienes una solicitud pendiente para este horario." : "Otro usuario ya ha solicitado este horario. El administrador decidirá.") : undefined}
                        className={cn(
                          "p-2 rounded-lg text-[10px] transition-all border",
                          isFull
                            ? "bg-red-50 border-red-200 text-red-700"
                            : isPending
                              ? cn("bg-amber-50 border-amber-200 text-amber-700", onSelectSlot&&"cursor-pointer hover:bg-amber-100 active:scale-95")
                              : onSelectSlot
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700 cursor-pointer hover:bg-emerald-100 active:scale-95"
                                : "bg-emerald-50 border-emerald-200 text-emerald-700"
                        )}>
                        <p className="font-bold">{slot.start}</p>
                        <p className="opacity-60">– {slot.end}</p>
                        {isAdmin && isFull && bk && (
                          <div className="relative mt-0.5">
                            <button onClick={e=>{e.stopPropagation();setPopover(popover===bk.id?null:bk.id);}}
                              className="text-[10px] font-semibold truncate max-w-full underline decoration-dotted cursor-pointer text-red-700 hover:text-red-900 leading-tight">
                              {bk.userName.split(" ")[0]}
                            </button>
                            {popover===bk.id && (
                              <div className="absolute left-0 top-full mt-1.5 z-20 bg-slate-900 text-white rounded-xl shadow-xl p-3.5 w-56"
                                onClick={e=>e.stopPropagation()}>
                                <div className="flex items-center justify-between mb-2.5">
                                  <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">Detalle</span>
                        <button onClick={()=>setPopover(null)} aria-label="Cerrar" className="text-slate-500 hover:text-slate-300"><X size={13} aria-hidden="true"/></button>
                                </div>
                                <div className="flex items-center gap-1.5 mb-1 flex-wrap"><p className="text-sm font-semibold text-white">{bk.userName}</p>{bk.createdByAdmin && <AdminAssignedBadge compact variant="dark"/>}</div>
                                <p className="text-xs text-slate-400 break-all mb-2.5">{bk.userEmail}{bk.userPhone && <span> · {bk.userPhone}</span>}</p>
                                {editTituloId === bk.id ? (
                                  <div className="flex items-center gap-1.5 mb-2">
                                    <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                                      onKeyDown={e=>{if(e.key==="Enter")saveTitulo(bk.id);if(e.key==="Escape")setEditTituloId(null);}}
                                      onBlur={() => saveTitulo(bk.id)}
                                      className="flex-1 px-2 py-1 text-xs rounded bg-slate-700 text-white border border-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-400"
                                      placeholder="Título..." aria-label="Editar título"/>
                                    <button onClick={()=>saveTitulo(bk.id)} className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer">Guardar</button>
                                    <button onClick={()=>setEditTituloId(null)} className="text-xs text-slate-400 hover:text-slate-300 cursor-pointer">X</button>
                                  </div>
                                ) : (
                                  <button onClick={()=>{setEditTituloId(bk.id);setEditTituloVal(bk.titulo||"");}}
                                    className="inline-flex items-center gap-1.5 text-xs mb-2 cursor-pointer hover:bg-slate-700 rounded-lg px-2 py-1 -ml-2 transition-colors"
                                    aria-label="Editar título">
                                    {bk.titulo ? (
                                      <span className="text-slate-300">{bk.titulo}</span>
                                    ) : (
                                      <span className="text-slate-500 italic">—</span>
                                    )}
                                    <Pencil size={13} className="text-blue-400 shrink-0"/>
                                  </button>
                                )}
                                {deleteConfirm === bk.id ? (
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-slate-400">¿Eliminar?</span>
                                    <button onClick={async (e)=>{e.stopPropagation(); if (onDeleteBooking) await onDeleteBooking(bk.id); setDeleteConfirm(null); setPopover(null); }}
                                      className="text-xs text-red-400 hover:text-red-300 font-semibold cursor-pointer">Sí</button>
                                    <button onClick={(e)=>{e.stopPropagation(); setDeleteConfirm(null); }}
                                      className="text-xs text-slate-400 hover:text-slate-300 cursor-pointer">No</button>
                                  </div>
                                ) : onDeleteBooking && (
                                  <button onClick={(e)=>{e.stopPropagation(); setDeleteConfirm(bk.id); }}
                                    className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 transition-colors cursor-pointer">
                                    <Trash2 size={12}/> Eliminar
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                        {!isAdmin && isFull && <p className="opacity-60 mt-0.5">Reservado</p>}
                        {!isAdmin && !isFull && isPending && <p className="opacity-60 mt-0.5">Solicitar</p>}
                        {!isFull && !isPending && <p className="opacity-60 mt-0.5">Libre</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ChevronLeftSmall() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 18-6-6 6-6"/>
    </svg>
  );
}

function ChevronRightSmall() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6"/>
    </svg>
  );
}
