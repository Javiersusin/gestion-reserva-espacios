import React, { useState, useMemo, useRef, useEffect } from "react";
import { ChevronLeft, Users, Search, CheckCircle, AlertCircle, X, Ban, Trash2, Pencil, RotateCcw, Mail } from "lucide-react";
import { Space, Booking, AppUser, DateBlock, RecurringBooking } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { AdminAssignedBadge } from "@/components/ui/AdminAssignedBadge";
import { Modal } from "@/components/ui/Modal";
import { WeekCalendar } from "@/components/features/WeekCalendar";
import { WeeklyOccupiedPanel } from "@/components/features/WeeklyOccupiedPanel";
import { cn, fmtDisp, bookingStatusBadge } from "@/lib/utils";
import { useBookings } from "@/lib/supabase/useBookings";
import { JS_TO_KEY } from "@/constants";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

const DAY_OPTIONS = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 0, label: "Domingo" },
];

interface AdminSpaceCalendarPageProps {
  space: Space;
  bookings: Booking[];
  users: AppUser[];
  bloqueos: DateBlock[];
  onBack: () => void;
  onCreateAdminBooking: (params: {
    spaceId: string; userId: string; date: string;
    slotStart: string; slotEnd: string;
    status: "confirmed" | "pending";
    paymentStatus: "paid" | "pending";
    titulo?: string;
    isFree: boolean;
  }) => Promise<{ booking: Booking | null; error?: string }>;
  onAddBloqueo: (spaceId: string, desde: string, hasta: string) => Promise<{ error?: string }>;
  onRemoveBloqueo: (id: string) => Promise<{ error?: string }>;
  onDeleteBooking: (id: string) => Promise<{ error?: string }>;
  onUpdateTitulo?: (id: string, titulo: string) => Promise<{ error?: string }>;
  onCreateAdminRecurring?: (params: {
    userId: string; diasSemana: number[];
    slots: { start: string; end: string }[];
    fechaInicio: string; fechaFin: string; titulo?: string; paymentStatus: "paid" | "pending";
    semanaAltas?: boolean;
  }) => Promise<{ error?: string; confirmada?: boolean }>;
  onRefresh?: () => void | Promise<void>;
  recurringBookings?: RecurringBooking[];
  onCancelRecurringGroup?: (grupoId: string) => Promise<{ error?: string }>;
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
}

export function AdminSpaceCalendarPage({ space, bookings, users, bloqueos, weekOffset, onWeekOffsetChange, onBack, onCreateAdminBooking, onAddBloqueo, onRemoveBloqueo, onDeleteBooking, onUpdateTitulo, onCreateAdminRecurring, onRefresh, recurringBookings = [], onCancelRecurringGroup }: AdminSpaceCalendarPageProps) {
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const cancelDelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (deleteConfirm) cancelDelRef.current?.focus(); }, [deleteConfirm]);
  useDocumentTitle(`Calendario: ${space.name}`);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  useEffect(() => { onRefreshRef.current?.(); }, []);
  const setWeekOffset = (fn: (w: number) => number) => onWeekOffsetChange(fn(weekOffset));
  const [tab, setTab] = useState<"calendar"|"usuarios"|"history"|"bloqueos">("calendar");
  const [slotPicker, setSlotPicker] = useState<{date:string;slotStart:string;slotEnd:string}|null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [paymentOption, setPaymentOption] = useState<"paid"|"pending">("paid");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [createOk, setCreateOk] = useState(false);
  const [createOkMsg, setCreateOkMsg] = useState("");
  const [adminTitulo, setAdminTitulo] = useState("");
  const [adminTituloTouched, setAdminTituloTouched] = useState(false);
  const [recurringEnabled, setRecurringEnabled] = useState(false);
  const [recDias, setRecDias] = useState<number[]>([]);
  const [recFechaFin, setRecFechaFin] = useState("");
  const [recSemanaAltas, setRecSemanaAltas] = useState(false);
  const [recSelectedSlots, setRecSelectedSlots] = useState<number[]>([]);
  const [recLastSlotClick, setRecLastSlotClick] = useState<number | null>(null);
  const [editTituloId, setEditTituloId] = useState<string | null>(null);
  const [editTituloVal, setEditTituloVal] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editTituloId) editRef.current?.focus(); }, [editTituloId]);

  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;
    const q = searchQuery.toLowerCase();
    return users.filter(u =>
      u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  const handleSelectSlot = (date: string, slotStart: string, slotEnd: string) => {
    setSlotPicker({ date, slotStart, slotEnd });
    setSelectedUser(null);
    setSearchQuery("");
    setPaymentOption("paid");
    setCreateErr("");
    setCreateOk(false);
    setCreateOkMsg("");
    setAdminTitulo("");
    setAdminTituloTouched(false);
    setRecurringEnabled(false);
    setRecDias([]);
    setRecFechaFin("");
    setRecSemanaAltas(false);
    setRecSelectedSlots([]);
    setRecDias([]);
    setRecLastSlotClick(null);
  };

  const [bloqueoDesde, setBloqueoDesde] = useState("");
  const [bloqueoHasta, setBloqueoHasta] = useState("");
  const [bloqueoErr, setBloqueoErr] = useState("");
  const [bloqueoOk, setBloqueoOk] = useState(false);

  const spaceBloqueos = useMemo(() =>
    bloqueos.filter(b => b.spaceId === space.id).sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio)),
    [bloqueos, space.id]
  );

  const [removeAccessId, setRemoveAccessId] = useState<string | null>(null);

  const fianzaAccess = useMemo(() =>
    bookings
      .filter(b => b.spaceId === space.id && b.tipo === "fianza" && (b.status === "confirmed" || b.status === "pending"))
      .sort((a, b) => b.date.localeCompare(a.date)),
    [bookings, space.id]
  );

  const handleAddBloqueo = async () => {
    if (!bloqueoDesde || !bloqueoHasta) { setBloqueoErr("Selecciona fecha de inicio y fin."); return; }
    if (bloqueoHasta < bloqueoDesde) { setBloqueoErr("La fecha fin debe ser posterior a la fecha inicio."); return; }
    setBloqueoErr("");
    const { error } = await onAddBloqueo(space.id, bloqueoDesde, bloqueoHasta);
    if (error) { setBloqueoErr(error); } else {
      setBloqueoOk(true);
      setBloqueoDesde("");
      setBloqueoHasta("");
      setTimeout(() => setBloqueoOk(false), 2000);
    }
  };

  const handleCreateBooking = async () => {
    if (!selectedUser || !slotPicker) return;

    setAdminTituloTouched(true);
    if (!adminTitulo.trim()) {
      setCreateErr("El título es obligatorio.");
      return;
    }

    // Modo recurrente: crea una solicitud recurrente para el usuario
    if (recurringEnabled) {
      if (!onCreateAdminRecurring) { setCreateErr("La reserva recurrente no está disponible."); return; }
      if (recDias.length === 0) { setCreateErr("Selecciona al menos un día de la semana."); return; }
      if (recSelectedSlots.length === 0) { setCreateErr("Selecciona al menos una franja horaria."); return; }
      if (!recFechaFin) { setCreateErr("Selecciona la fecha de fin de la recurrencia."); return; }
      if (recFechaFin < slotPicker.date) { setCreateErr("La fecha de fin debe ser posterior o igual a la de la franja."); return; }

      setCreating(true);
      setCreateErr("");

      const result = await onCreateAdminRecurring({
        userId: selectedUser.id,
        diasSemana: recDias,
        slots: recSelectedSlots
          .filter(i => {
            const dk = recDias.length > 0 ? JS_TO_KEY[recDias[0]] : JS_TO_KEY[new Date(slotPicker.date + "T00:00:00").getDay()];
            return space.schedule[dk]?.isOpen && space.schedule[dk].slots[i];
          })
          .map(i => {
            const dk = recDias.length > 0 ? JS_TO_KEY[recDias[0]] : JS_TO_KEY[new Date(slotPicker.date + "T00:00:00").getDay()];
            const slot = space.schedule[dk].slots[i];
            return { start: slot.start, end: slot.end };
          }),
        fechaInicio: slotPicker.date,
        fechaFin: recFechaFin,
        titulo: adminTitulo.trim(),
        paymentStatus: paymentOption,
        semanaAltas: recSemanaAltas,
      });

      setCreating(false);
      if (result.error) {
        setCreateErr(result.error);
      } else {
        setCreateOk(true);
        setCreateOkMsg(result.confirmada
          ? "Bloque recurrente confirmado automáticamente."
          : "Solicitud recurrente enviada. Deberás aceptarla en Solicitudes.");
        setTimeout(() => {
          setSlotPicker(null);
          setCreateOk(false);
        }, 1800);
      }
      return;
    }

    setCreating(true);
    setCreateErr("");

    const isFreeOrPaid = space.isFree || paymentOption === "paid";
    const result = await onCreateAdminBooking({
      spaceId: space.id,
      userId: selectedUser.id,
      date: slotPicker.date,
      slotStart: slotPicker.slotStart,
      slotEnd: slotPicker.slotEnd,
      status: isFreeOrPaid ? "confirmed" : "pending",
      paymentStatus: paymentOption,
      titulo: adminTitulo.trim(),
      isFree: space.isFree,
    });

    setCreating(false);
    if (result.error) {
      setCreateErr(result.error);
    } else {
      setCreateOk(true);
      setCreateOkMsg("Reserva creada correctamente.");
      setTimeout(() => {
        setSlotPicker(null);
        setCreateOk(false);
      }, 1500);
    }
  };
  const saveTitulo = async (id: string) => {
    if (!onUpdateTitulo) return;
    await onUpdateTitulo(id, editTituloVal);
    setEditTituloId(null);
  };

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  // La pestaña "history" pide su propia página: el resto de la vista sólo
  // necesita la semana visible.
  const {
    bookings: historyBookings, loading: historyLoading, hasMore: historyHasMore,
    loadMore: loadMoreHistory,
  } = useBookings(tab === "history", {
    spaceId: space.id,
    fechaDesde: fromDate || null,
    fechaHasta: toDate || null,
    pageSize: 20,
    order: "desc",
  });
  // Los accesos de fianza no tienen franja horaria: se listan todas las filas
  // del espacio, no sólo las de la semana visible.
  const { bookings: fianzaBookings } = useBookings(space.tipo === "fianza", {
    spaceId: space.id,
    estados: ["confirmada", "pendiente"],
    pageSize: 200,
  });
  const spaceBookings = space.tipo === "fianza" ? fianzaBookings : bookings.filter(b=>b.spaceId===space.id);
  const delBk = deleteConfirm ? spaceBookings.find(b => b.id === deleteConfirm) ?? historyBookings.find(b => b.id === deleteConfirm) ?? null : null;
  const historyBks = historyBookings;

  return (
    <div className="p-4 sm:p-8">
      <div className="flex items-center gap-4 mb-6">
        <button onClick={onBack} className="p-2 rounded-lg hover:bg-slate-100 transition-colors shrink-0">
          <ChevronLeft size={18} className="text-slate-600"/>
        </button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 truncate">{space.name}</h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1">
            {!!space.capacity && <span className="text-sm text-slate-500 flex items-center gap-1"><Users size={12}/> {space.capacity} personas</span>}
            <span className="text-slate-300 hidden sm:inline">·</span>
            {space.isFree && <Badge color="blue">Gratis</Badge>}
          </div>
        </div>
      </div>

      <div className="flex gap-1 mb-5 bg-slate-100 rounded-xl p-1 w-fit flex-wrap">
        {(["calendar","usuarios","bloqueos","history"] as const).filter(t => t !== "usuarios" || space.tipo === "fianza").map(t=>(
          <button key={t} onClick={()=>setTab(t)}
            className={cn("px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap cursor-pointer",
              tab===t?"bg-white text-slate-900 shadow-sm":"text-slate-500 hover:text-slate-700")}>
            {t==="calendar"?"Calendario":t==="usuarios"?"Usuarios":t==="history"?"Historial":"Bloqueos"}
          </button>
        ))}
      </div>

      {tab==="calendar" ? (
        <div className={cn("grid grid-cols-1 gap-6 items-start", space.tipo !== "fianza" && "xl:grid-cols-[1fr_360px]")}>
          <Card className="p-4 sm:p-6">
            <div className="flex flex-wrap items-center gap-4 mb-6 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-emerald-400 rounded-full"/><span className="text-xs text-slate-500">Disponible</span></div>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-amber-400 rounded-full"/><span className="text-xs text-slate-500">Pendiente</span></div>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-red-400 rounded-full"/><span className="text-xs text-slate-500">Reservado</span></div>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-slate-300 rounded-full"/><span className="text-xs text-slate-500">Cerrado</span></div>
            </div>
            <WeekCalendar space={space} bookings={spaceBookings} bloqueos={bloqueos} isAdmin={true} onSelectSlot={handleSelectSlot} weekOffset={weekOffset} onWeekOffsetChange={onWeekOffsetChange} onDeleteBooking={onDeleteBooking} onUpdateTitulo={onUpdateTitulo}/>
          </Card>
          {space.tipo !== "fianza" && (
            <WeeklyOccupiedPanel space={space} bookings={bookings} weekOffset={weekOffset} onPrevWeek={()=>setWeekOffset(w=>w-1)} onNextWeek={()=>setWeekOffset(w=>w+1)} onUpdateTitulo={onUpdateTitulo} onDeleteBooking={onDeleteBooking} recurringBookings={recurringBookings} onCancelRecurringGroup={onCancelRecurringGroup}/>
          )}
        </div>
      ) : tab==="usuarios" ? (
        <div>
          <Card className="p-5">
            <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
              <div>
                <h2 className="font-semibold text-slate-800">Usuarios con acceso</h2>
                <p className="text-xs text-slate-400 mt-0.5">Personas que han abonado la fianza y conservan el acceso a este espacio. Al eliminar el acceso se gestiona la devolución de la fianza en el Ayuntamiento.</p>
              </div>
              <Badge color="purple">{fianzaAccess.length} con acceso</Badge>
            </div>
            {fianzaAccess.length===0 ? (
              <div className="text-center py-12">
                <Users size={30} className="text-slate-200 mx-auto mb-2"/>
                <p className="text-sm text-slate-400">Nadie tiene acceso todavía a este espacio.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {fianzaAccess.map(b => (
                  <div key={b.id} className="flex items-center gap-3 px-4 py-3 bg-slate-50 rounded-xl border border-slate-200">
                    <div className="w-10 h-10 bg-violet-100 rounded-full flex items-center justify-center shrink-0">
                      <span className="text-sm font-bold text-violet-700">{b.userName.charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">{b.userName}</p>
                      <p className="text-xs text-slate-400 truncate">{b.userEmail}{b.userPhone && <span> · {b.userPhone}</span>}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Acceso desde <span className="font-medium text-slate-700 capitalize">{fmtDisp(b.date, {day:"numeric",month:"long",year:"numeric"})}</span>
                      </p>
                    </div>
                    <Badge color={b.status === "confirmed" ? "green" : "amber"}>{b.status === "confirmed" ? "Confirmado" : "Pendiente"}</Badge>
                    <button onClick={()=>setRemoveAccessId(b.id)}
                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      aria-label={`Eliminar acceso de ${b.userName}`} title="Eliminar acceso (devolución de fianza)">
                      <Trash2 size={15}/>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : tab==="bloqueos" ? (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="font-semibold text-slate-800 mb-3">Bloquear fechas</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">Desde</label>
                <input type="date" value={bloqueoDesde} onChange={e=>setBloqueoDesde(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"/>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">Hasta</label>
                <input type="date" value={bloqueoHasta} onChange={e=>setBloqueoHasta(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"/>
              </div>
              <Btn onClick={handleAddBloqueo}><Ban size={14}/> Bloquear</Btn>
            </div>
            {bloqueoErr && <p className="text-sm text-red-600 flex items-center gap-1.5 mt-3"><AlertCircle size={14}/>{bloqueoErr}</p>}
            {bloqueoOk && <p className="text-sm text-emerald-600 flex items-center gap-1.5 mt-3"><CheckCircle size={14}/> Fechas bloqueadas.</p>}
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold text-slate-800 mb-3">Bloqueos activos</h2>
            {spaceBloqueos.length===0 ? (
              <p className="text-sm text-slate-400 text-center py-6">No hay bloqueos para este espacio.</p>
            ) : (
              <div className="space-y-2">
                {spaceBloqueos.map(b=>(
                  <div key={b.id} className="flex items-center justify-between px-4 py-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="text-sm">
                      <span className="font-medium text-slate-700">{fmtDisp(b.fechaInicio,{day:"numeric",month:"short"})}</span>
                      <span className="text-slate-400 mx-2">→</span>
                      <span className="font-medium text-slate-700">{fmtDisp(b.fechaFin,{day:"numeric",month:"short",year:"numeric"})}</span>
                    </div>
                    <button onClick={()=>onRemoveBloqueo(b.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                      <X size={14}/>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <div>
          <Card className="p-4 mb-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1 min-w-0">
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">Desde</label>
                <input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"/>
              </div>
              <div className="space-y-1 min-w-0">
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">Hasta</label>
                <input type="date" value={toDate} onChange={e=>setToDate(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"/>
              </div>
              {(fromDate||toDate) && (
                <button onClick={()=>{setFromDate("");setToDate("");}}
                  className="px-3 py-2 text-xs text-slate-500 hover:text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors">
                  Limpiar filtro
                </button>
              )}
              <span className="text-xs text-slate-400 ml-auto">{historyBks.length}{historyHasMore ? "+" : ""} reserva{historyBks.length!==1?"s":""}</span>
            </div>
          </Card>

          <Card className="hidden sm:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    {["Fecha","Franja","Usuario","Pago","Estado",""].map(h=>(
                      <th key={h} className="text-left px-5 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {historyBks.length===0 ? (
                    <tr><td colSpan={6} className="px-5 py-10 text-center text-slate-400 text-sm">Sin reservas en el período seleccionado.</td></tr>
                  ) : historyBks.map(b=>(
                    <tr key={b.id} className="border-b border-slate-50 hover:bg-slate-50/50 last:border-0">
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <p className="text-sm font-medium text-slate-900">{fmtDisp(b.date,{weekday:"short",day:"numeric",month:"short"})}</p>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap text-slate-600 text-xs font-medium">{b.slotStart} – {b.slotEnd}</td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm text-slate-900 font-medium">{b.userName}</p>
                          {b.createdByAdmin && <AdminAssignedBadge compact/>}
                        </div>
                        <p className="text-xs text-slate-400">{b.userEmail}{b.userPhone && <span> · {b.userPhone}</span>}</p>
                        {editTituloId === b.id ? (
                          <div className="flex items-center gap-1 mt-0.5">
                            <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                              onKeyDown={e=>{if(e.key==="Enter")saveTitulo(b.id);if(e.key==="Escape")setEditTituloId(null);}}
                              onBlur={() => saveTitulo(b.id)}
                              className="flex-1 px-2 py-0.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                              placeholder="Título..." aria-label="Editar título"/>
                            <button onClick={()=>saveTitulo(b.id)} className="text-xs text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer">Guardar</button>
                            <button onClick={()=>setEditTituloId(null)} className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer">X</button>
                          </div>
                        ) : (
                          <button onClick={()=>{setEditTituloId(b.id);setEditTituloVal(b.titulo||"");}}
                            className="inline-flex items-center gap-1.5 mt-0.5 cursor-pointer hover:bg-blue-50 rounded-lg px-2 py-1 -ml-2 transition-colors"
                            aria-label="Editar título">
                            {b.titulo ? (
                              <span className="font-medium text-slate-500">{b.titulo}</span>
                            ) : (
                              <span className="text-slate-300 italic">—</span>
                            )}
                            <Pencil size={13} className="text-blue-500 shrink-0"/>
                          </button>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge color={bookingStatusBadge(b.isFree, b.status, b.paymentStatus).color}>
                          {bookingStatusBadge(b.isFree, b.status, b.paymentStatus).label}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge color={b.status==="confirmed"?"green":"gray"}>{b.status==="confirmed"?"Activa":"Cancelada"}</Badge>
                      </td>
                      <td className="px-3 py-3.5">
                        <button onClick={()=>setDeleteConfirm(b.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          aria-label="Eliminar reserva">
                          <Trash2 size={14}/>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="sm:hidden space-y-2">
            {historyBks.length===0 ? (
              <Card className="p-8 text-center"><p className="text-slate-400 text-sm">Sin reservas en el período seleccionado.</p></Card>
            ) : historyBks.map(b=>(
              <Card key={b.id} className="p-4">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-sm font-semibold text-slate-900 capitalize">{fmtDisp(b.date,{weekday:"long",day:"numeric",month:"long"})}</p>
                  <Badge color={b.status==="confirmed"?"green":"gray"}>{b.status==="confirmed"?"Activa":"Cancelada"}</Badge>
                </div>
                <p className="text-xs text-slate-500 mb-1">{b.slotStart} – {b.slotEnd}</p>
                <p className="text-xs font-medium text-slate-700 flex items-center gap-1.5 flex-wrap">{b.userName}{b.createdByAdmin && <AdminAssignedBadge compact/>}</p>
                <p className="text-xs text-slate-400 mb-1">{b.userEmail}{b.userPhone && <span> · {b.userPhone}</span>}</p>
                {editTituloId === b.id ? (
                  <div className="flex items-center gap-1.5 mb-2">
                    <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                      onKeyDown={e=>{if(e.key==="Enter")saveTitulo(b.id);if(e.key==="Escape")setEditTituloId(null);}}
                      onBlur={() => saveTitulo(b.id)}
                      className="flex-1 px-2 py-1 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      placeholder="Título..." aria-label="Editar título"/>
                    <button onClick={()=>saveTitulo(b.id)} className="text-xs text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer">Guardar</button>
                    <button onClick={()=>setEditTituloId(null)} className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer">X</button>
                  </div>
                ) : (
                  <button onClick={()=>{setEditTituloId(b.id);setEditTituloVal(b.titulo||"");}}
                    className="inline-flex items-center gap-1.5 text-xs mb-2 cursor-pointer hover:bg-blue-50 rounded-lg px-2 py-1 -ml-2 transition-colors"
                    aria-label="Editar título">
                    {b.titulo ? (
                      <span className="font-medium text-slate-500">{b.titulo}</span>
                    ) : (
                      <span className="text-slate-300 italic">—</span>
                    )}
                    <Pencil size={13} className="text-blue-500 shrink-0"/>
                  </button>
                )}
                <div className="flex items-center justify-between">
                  <Badge color={bookingStatusBadge(b.isFree, b.status, b.paymentStatus, "Pendiente de pago").color}>
                    {bookingStatusBadge(b.isFree, b.status, b.paymentStatus, "Pendiente de pago").label}
                  </Badge>
                  <button onClick={()=>setDeleteConfirm(b.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    aria-label="Eliminar reserva">
                    <Trash2 size={14}/>
                  </button>
                </div>
              </Card>
            ))}
          </div>
          {historyHasMore && (
            <div className="flex justify-center">
              <Btn variant="outline" onClick={loadMoreHistory} disabled={historyLoading}>
                {historyLoading ? "Cargando..." : "Cargar más"}
              </Btn>
            </div>
          )}
        </div>
      )}

      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="del-sc-title" aria-describedby="del-sc-desc">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 id="del-sc-title" className="font-semibold text-slate-900 mb-2">¿Eliminar reserva?</h3>
            <p id="del-sc-desc" className="text-sm text-slate-500 mb-4">La franja quedará disponible para otros usuarios y el usuario recibirá un correo avisándole de la cancelación.</p>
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
                await onDeleteBooking(deleteConfirm);
                setDeleteConfirm(null);
              }}>Sí, eliminar</Btn>
            </div>
          </div>
        </div>
      )}
      {removeAccessId && (
        <Modal title="Eliminar acceso de usuario" onClose={()=>setRemoveAccessId(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-4 bg-violet-50 border border-violet-200 rounded-xl">
              <AlertCircle size={18} className="text-violet-600 shrink-0 mt-0.5"/>
              <p className="text-sm text-violet-800">
                ¿Seguro que quieres eliminar el acceso de <strong>{fianzaAccess.find(b => b.id === removeAccessId)?.userName ?? "este usuario"}</strong> a este espacio?
              </p>
            </div>
            <p className="text-sm text-slate-500">
              Esto le quita el acceso al espacio y equivale a la <strong>devolución de su fianza</strong>, que se gestiona en el Ayuntamiento. Esta acción no se puede deshacer.
            </p>
            <div className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-100 rounded-xl mt-3">
              <Mail size={16} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true"/>
              <p className="text-xs text-amber-800">
                El usuario recibirá un email notificándole que su acceso ha sido cancelado.
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              <Btn variant="outline" onClick={()=>setRemoveAccessId(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={async ()=>{
                await onDeleteBooking(removeAccessId);
                setRemoveAccessId(null);
              }}>Sí, eliminar acceso</Btn>
            </div>
          </div>
        </Modal>
      )}
      {slotPicker && (
        <Modal title="Nueva reserva — administrador" onClose={()=>{setSlotPicker(null);setCreateOk(false);setCreateOkMsg("");}}>
          <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1 -mr-1">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-sm">
              <p className="text-slate-500"><span className="font-medium text-slate-700">Franja:</span> {slotPicker.date} · {slotPicker.slotStart} – {slotPicker.slotEnd}</p>
            </div>

            {createOk ? (
              <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                <CheckCircle size={16}/> {createOkMsg}
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="admin-search-user" className="block text-sm font-medium text-slate-700">Buscar usuario</label>
                  <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"/>
                    <input id="admin-search-user" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} placeholder="Nombre o email..."
                      aria-label="Buscar usuario por nombre o email"
                      className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1 border border-slate-200 rounded-lg p-1">
                  {filteredUsers.length===0 ? (
                    <p className="text-sm text-slate-400 text-center py-4">Sin resultados.</p>
                  ) : filteredUsers.map(u=>(
                    <button key={u.id} type="button" onClick={()=>setSelectedUser(u)}
                      className={cn("w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm transition-all",
                        selectedUser?.id===u.id
                          ? "bg-blue-50 border border-blue-200"
                          : "hover:bg-slate-50 border border-transparent")}>
                      <div className="w-8 h-8 bg-slate-200 rounded-full flex items-center justify-center shrink-0">
                        <span className="text-xs font-bold text-slate-600">{u.name.charAt(0)}</span>
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{u.name}</p>
                        <p className="text-xs text-slate-400 truncate">{u.email}</p>
                      </div>
                      {selectedUser?.id===u.id && <CheckCircle size={16} className="text-blue-600 ml-auto shrink-0"/>}
                    </button>
                  ))}
                </div>

                {!space.isFree && selectedUser && (
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-700">Estado de pago</label>
                    <div className="flex gap-2">
                      {(["paid","pending"] as const).map(opt=>(
                        <button key={opt} type="button" onClick={()=>setPaymentOption(opt)}
                          className={cn("flex-1 px-3 py-2.5 rounded-lg text-sm font-medium border transition-all",
                            paymentOption===opt
                              ? opt==="paid" ? "bg-emerald-50 border-emerald-300 text-emerald-700" : "bg-amber-50 border-amber-300 text-amber-700"
                              : "bg-white border-slate-200 text-slate-600 hover:border-slate-300")}>
                          {opt==="paid" ? "Pagado" : "Pendiente de pago"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="titulo-admin" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Título <span className="text-red-500">*</span>
                  </label>
                  <input id="titulo-admin" value={adminTitulo} onChange={e=>setAdminTitulo(e.target.value)}
                    placeholder="Ej: Rondalla, Reunión, Taller..."
                    required
                    aria-required="true"
                    aria-invalid={adminTitulo.trim().length === 0 && adminTituloTouched}
                    aria-describedby={adminTitulo.trim().length === 0 && adminTituloTouched ? "titulo-admin-error" : undefined}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
                  {adminTitulo.trim().length === 0 && adminTituloTouched && (
                    <p id="titulo-admin-error" className="text-xs text-red-600 mt-1.5" role="alert">El título es obligatorio.</p>
                  )}
                </div>

                {onCreateAdminRecurring && space.tipo !== "fianza" && (
                  <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <button type="button"
                      onClick={()=>setRecurringEnabled(v=>!v)}
                      className="w-full flex items-center justify-between cursor-pointer"
                      aria-pressed={recurringEnabled}>
                      <span className="flex items-center gap-2 text-sm font-medium text-slate-700">
                        <RotateCcw size={15} className="text-indigo-600"/>
                        Reserva recurrente
                      </span>
                      <span className={cn("w-9 h-5 rounded-full relative transition-colors",
                        recurringEnabled ? "bg-indigo-600" : "bg-slate-300")}>
                        <span className={cn("absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all",
                          recurringEnabled ? "left-[18px]" : "left-0.5")}/>
                      </span>
                    </button>

                    {recurringEnabled && (
                      <div className="space-y-3 pt-1 border-t border-slate-100">
                        <div className="space-y-1.5">
                          <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">Días de la semana</span>
                          <div className="flex flex-wrap gap-1.5">
                            {DAY_OPTIONS.map(day => (
                              <button key={day.value} type="button" onClick={()=>setRecDias(prev =>
                                prev.includes(day.value) ? prev.filter(d=>d!==day.value) : [...prev, day.value])}
                                className={cn("px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                                  recDias.includes(day.value) ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
                                {day.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <span className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">
                            Franjas horarias
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {(() => {
                              const jsDay = new Date(slotPicker.date + "T00:00:00").getDay();
                              const dk = JS_TO_KEY[jsDay];
                              const daySched = space.schedule[dk];
                              if (!daySched?.isOpen) return <p className="text-xs text-slate-400">No hay franjas.</p>;
                              return daySched.slots.map((slot, i) => (
                                <button key={slot.id} type="button"
                                  onClick={(e) => {
                                    setRecSelectedSlots(prev => {
                                      if (e.shiftKey && recLastSlotClick !== null) {
                                        const lo = Math.min(recLastSlotClick, i);
                                        const hi = Math.max(recLastSlotClick, i);
                                        const range = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
                                        return Array.from(new Set([...prev, ...range])).sort((a, b) => a - b);
                                      }
                                      return prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i].sort((a, b) => a - b);
                                    });
                                    setRecLastSlotClick(i);
                                  }}
                                  className={cn("px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                                    recSelectedSlots.includes(i) ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
                                  {slot.start} – {slot.end}
                                </button>
                              ));
                            })()}
                          </div>
                          {recSelectedSlots.length > 1 && (
                            <p className="text-xs text-slate-500">{recSelectedSlots.length} franjas seleccionadas</p>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wide">Repetir hasta</label>
                          <input type="date" value={recFechaFin} min={slotPicker?.date}
                            onChange={e=>setRecFechaFin(e.target.value)}
                            className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
                        </div>
                        <button type="button" role="switch" aria-checked={recSemanaAltas}
                          onClick={()=>setRecSemanaAltas(v=>!v)}
                          className="flex items-center justify-between w-full p-3 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer">
                          <span className="text-sm font-medium text-slate-700">Cada dos semanas</span>
                          <span className={cn("w-9 h-5 rounded-full relative transition-colors shrink-0", recSemanaAltas ? "bg-indigo-600" : "bg-slate-300")}>
                            <span className={cn("absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all", recSemanaAltas ? "left-[18px]" : "left-0.5")}/>
                          </span>
                        </button>
                        <p className="text-xs text-slate-400">
                          {recSelectedSlots.length} franja{recSelectedSlots.length !== 1 ? "s" : ""} se {recSelectedSlots.length !== 1 ? "repetirán" : "repetirá"} {recSemanaAltas ? "cada dos semanas" : "cada semana"} en los días seleccionados.
                        </p>
                        {space.isFree ? (
                          <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                            Espacio gratuito: el bloque se confirmará automáticamente en nombre del usuario.
                          </p>
                        ) : paymentOption === "paid" ? (
                          <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                            Al marcar el bloque como <strong>pagado</strong>, se confirmará automáticamente en nombre del usuario.
                          </p>
                        ) : (
                          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                            Como queda <strong>pendiente de pago</strong>, se generará una solicitud que deberás aceptar en Solicitudes.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {createErr && (
                  <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
                    <AlertCircle size={16} className="shrink-0 mt-0.5"/> <span className="break-words">{createErr}</span>
                  </div>
                )}

                <Btn type="button" variant="primary" className="w-full justify-center" disabled={!selectedUser||creating} onClick={handleCreateBooking}>
                  {creating ? "Creando..." : "Crear reserva"}
                </Btn>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
