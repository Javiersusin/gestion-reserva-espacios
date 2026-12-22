import React, { useState, useRef, useEffect, useMemo } from "react";
import { Check, X, CheckCircle, Smartphone, Euro, Settings, RotateCcw, Calendar, Building2, Pencil, Users, UserCheck, Ban } from "lucide-react";
import { Booking, RecurringBooking } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { AdminAssignedBadge } from "@/components/ui/AdminAssignedBadge";
import { Modal } from "@/components/ui/Modal";
import { cn, fmtDisp } from "@/lib/utils";
import { JS_DAY_TO_SHORT } from "@/constants";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface AdminSolicitudesPageProps {
  bookings: Booking[];
  recurringBookings: RecurringBooking[];
  onConfirm: (id: string) => Promise<{ error?: string }>;
  onReject: (id: string) => Promise<{ error?: string }>;
  onConfirmPaid: (id: string) => Promise<{ error?: string }>;
  onRejectPaid?: (id: string) => Promise<{ error?: string }>;
  onConfirmRecurring: (id: string) => Promise<{ error?: string }>;
  onRejectRecurring: (id: string) => Promise<{ error?: string }>;
  onUpdateTitulo?: (id: string, titulo: string) => Promise<{ error?: string }>;
  numeroBizum?: string;
  nombreCuenta?: string;
  iban?: string;
  diasAntelacion?: number;
  onUpdatePagos?: (params: { numeroBizum?: string; nombreCuenta?: string; iban?: string; diasAntelacion?: string }) => Promise<void>;
}

export function AdminSolicitudesPage({ bookings, recurringBookings, onConfirm, onReject, onConfirmPaid, onRejectPaid, onConfirmRecurring, onRejectRecurring, onUpdateTitulo, numeroBizum = "", nombreCuenta = "", iban = "", diasAntelacion = 0, onUpdatePagos }: AdminSolicitudesPageProps) {
  useDocumentTitle("Solicitudes");
  const [processing, setProcessing] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; text: string; ok: boolean } | null>(null);
  const [tab, setTab] = useState<"gratis" | "pago" | "fianza" | "recurrentes">("gratis");
  const [pagosOpen, setPagosOpen] = useState(false);
  const [pagosInput, setPagosInput] = useState({ numeroBizum, nombreCuenta, iban, diasAntelacion: String(diasAntelacion) });
  const [editTituloId, setEditTituloId] = useState<string | null>(null);
  const [editTituloVal, setEditTituloVal] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editTituloId) editRef.current?.focus(); }, [editTituloId]);
  const liveRef = useRef<HTMLDivElement>(null);

  const pendingFree = useMemo(() => bookings.filter(
    b => b.isFree && b.status === "pending"
  ).sort((a, b) => a.date.localeCompare(b.date)), [bookings]);

  const pendingPaid = useMemo(() => bookings.filter(
    b => !b.isFree && b.status === "pending" && b.paymentStatus !== "paid" && b.tipo !== "fianza"
  ).sort((a, b) => a.date.localeCompare(b.date)), [bookings]);

  const pendingFianza = useMemo(() => bookings.filter(
    b => b.tipo === "fianza" && b.status === "pending"
  ).sort((a, b) => a.date.localeCompare(b.date)), [bookings]);

  const pendingRecurring = useMemo(() => recurringBookings.filter(
    r => r.estado === "pendiente"
  ), [recurringBookings]);

  interface RecurringGroup {
    key: string;
    rows: RecurringBooking[];
    main: RecurringBooking;
    franjas: number;
  }

  const recurringGroups = useMemo<RecurringGroup[]>(() => {
    const map = new Map<string, RecurringBooking[]>();
    for (const r of pendingRecurring) {
      const key = r.grupoId || r.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    const groups = Array.from(map.entries()).map<RecurringGroup>(([key, rows]) => {
      const sorted = [...rows].sort((a, b) => a.slotStart.localeCompare(b.slotStart));
      return { key, rows: sorted, main: sorted[0], franjas: sorted.length };
    });
    return groups.sort((a, b) => a.main.createdAt.localeCompare(b.main.createdAt));
  }, [pendingRecurring]);

  const buildGroups = (list: Booking[]) => {
    const groups = new Map<string, Booking[]>();
    for (const b of list) {
      const key = `${b.spaceId}|${b.date}|${b.slotStart}|${b.slotEnd}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(b);
    }
    return groups;
  };

  const groupFree = useMemo(() => buildGroups(pendingFree), [pendingFree]);
  const groupPaid = useMemo(() => buildGroups(pendingPaid), [pendingPaid]);

  const fianzaGroups = useMemo(() => {
    const g = new Map<string, Booking[]>();
    for (const b of pendingFianza) g.set(b.id, [b]);
    return g;
  }, [pendingFianza]);

  const saveTitulo = async (id: string) => {
    if (!onUpdateTitulo) return;
    await onUpdateTitulo(id, editTituloVal);
    setEditTituloId(null);
  };

  // Envolver en try/finally: si la promesa rechaza, `processing` debe
  // liberarse o el botón se queda deshabilitado en "procesándose".
  const runAction = async (
    id: string,
    fn: () => Promise<{ error?: string }>,
    okText: string,
    announceText?: string
  ) => {
    setProcessing(id);
    setMsg(null);
    try {
      const { error } = await fn();
      if (error) {
        setMsg({ id, text: error, ok: false });
      } else {
        setMsg({ id, text: okText, ok: true });
        if (announceText) announce(announceText);
        setTimeout(() => setMsg(null), 2000);
      }
    } catch (e) {
      setMsg({ id, text: e instanceof Error ? e.message : "Error inesperado. Inténtalo de nuevo.", ok: false });
    } finally {
      setProcessing(null);
    }
  };

  const handleConfirm = (id: string) =>
    runAction(id, () => onConfirm(id), "Reserva confirmada", "Reserva confirmada");

  const handleReject = (id: string) => runAction(id, () => onReject(id), "Reserva rechazada");

  const handleRejectAllInGroup = async (group: Booking[]) => {
    try {
      for (const b of group) {
        setProcessing(b.id);
        await onReject(b.id);
      }
    } finally {
      setProcessing(null);
    }
  };

  const handleRejectPaid = (id: string) => {
    if (!onRejectPaid) return Promise.resolve();
    return runAction(id, () => onRejectPaid(id), "Reserva rechazada");
  };

  const handleRejectAllPaidInGroup = async (group: Booking[]) => {
    if (!onRejectPaid) return;
    try {
      for (const b of group) {
        setProcessing(b.id);
        await onRejectPaid(b.id);
      }
    } finally {
      setProcessing(null);
    }
  };

  const handleAcceptAllInGroup = async (group: Booking[]) => {
    try {
      for (const b of group) {
        setProcessing(b.id);
        await onConfirm(b.id);
      }
    } finally {
      setProcessing(null);
    }
  };

  const handleAcceptAllPaidInGroup = async (group: Booking[]) => {
    try {
      for (const b of group) {
        setProcessing(b.id);
        await onConfirmPaid(b.id);
      }
    } finally {
      setProcessing(null);
    }
  };

  const handleConfirmRecurring = (id: string) =>
    runAction(id, () => onConfirmRecurring(id), "Bloque recurrente confirmado");

  const handleRejectRecurring = (id: string) =>
    runAction(id, () => onRejectRecurring(id), "Bloque recurrente rechazado");

  const handleMarkPaid = (id: string) => runAction(id, () => onConfirmPaid(id), "Pago confirmado");

  const announce = (text: string) => {
    if (liveRef.current) {
      liveRef.current.textContent = text;
      setTimeout(() => { if (liveRef.current) liveRef.current.textContent = ""; }, 3000);
    }
  };

  const renderBookingCard = (b: Booking, isInConflict: boolean, conflictCount: number, conflictIndex: number, acceptsPayment: boolean) => {
    const isProcessing = processing === b.id;
    const feedback = msg?.id === b.id ? msg : null;
    return (
      <div
        key={b.id}
        className={cn(
          "relative flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3.5 transition-all",
          isInConflict && "bg-orange-50/60",
          conflictIndex > 0 && "border-t border-orange-200/60"
        )}
        role="group"
        aria-label={`Solicitante ${conflictIndex + 1}: ${b.userName}`}
      >
        {isInConflict && (
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-orange-400 rounded-full" aria-hidden="true"/>
        )}
        <div className="flex items-center gap-3 shrink-0">
          <div className={cn(
            "w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0",
            isInConflict ? "bg-orange-200 text-orange-700" : "bg-slate-100 text-slate-500"
          )}>
            {conflictIndex + 1}
          </div>
        </div>
<div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            {acceptsPayment && b.spacePrice != null && (
              <Badge color={b.tipo === "fianza" ? "purple" : "amber"}><Euro size={10}/> {b.spacePrice.toFixed(2).replace(".", ",")} €{b.tipo === "fianza" ? " fianza" : "/franja"}</Badge>
            )}
            <span className="font-semibold text-slate-900 text-sm truncate">{b.userName}</span>
            {b.createdByAdmin && <AdminAssignedBadge compact/>}
            <span className="text-xs text-slate-400 hidden sm:inline">{b.userEmail}</span>
            {b.userPhone && acceptsPayment && (
              <span className="text-xs text-slate-400 hidden sm:inline">· {b.userPhone}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="font-medium text-slate-600 truncate">{b.spaceName}</span>
            <span aria-hidden="true">·</span>
            {b.tipo === "fianza" ? (
              <span>Acceso desde <span className="font-medium text-slate-700 capitalize">{fmtDisp(b.date, { weekday: "short", day: "numeric", month: "short" })}</span></span>
            ) : (
              <>
                <span>{fmtDisp(b.date, { weekday: "short", day: "numeric", month: "short" })}</span>
                <span aria-hidden="true">·</span>
                <span>{b.slotStart} – {b.slotEnd}</span>
              </>
            )}
            {editTituloId === b.id ? (
              <span className="inline-flex items-center gap-1 ml-1">
                <input ref={editRef} value={editTituloVal} onChange={e=>setEditTituloVal(e.target.value)}
                  onKeyDown={e=>{if(e.key==="Enter")saveTitulo(b.id);if(e.key==="Escape")setEditTituloId(null);}}
                  onBlur={() => saveTitulo(b.id)}
                  className="w-28 px-1.5 py-0.5 text-[11px] rounded border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  placeholder="Título..." aria-label="Editar título"/>
                <button onClick={()=>saveTitulo(b.id)} className="text-[10px] text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer">Guardar</button>
                <button onClick={()=>setEditTituloId(null)} className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer">X</button>
              </span>
            ) : (
              <button onClick={()=>{setEditTituloId(b.id);setEditTituloVal(b.titulo||"");}}
                className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded px-1.5 py-0.5 -ml-1.5 transition-colors cursor-pointer"
                aria-label="Editar título">
                {b.titulo ? <span className="font-medium text-slate-500">{b.titulo}</span> : <span className="text-slate-300 italic">—</span>}
                <Pencil size={11} className="text-blue-400 shrink-0"/>
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {feedback && (
            <span className={cn("text-xs font-medium", feedback.ok ? "text-emerald-600" : "text-red-600")} role="status">{feedback.text}</span>
          )}
          {acceptsPayment ? (
            <>
              <Btn variant="primary" size="sm" disabled={isProcessing} onClick={() => handleMarkPaid(b.id)}>
                <Check size={13}/> Pagado
              </Btn>
              {onRejectPaid && (
                <Btn variant="outline" size="sm" disabled={isProcessing} onClick={() => handleRejectPaid(b.id)} className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300">
                  <Ban size={13}/> Rechazar
                </Btn>
              )}
            </>
          ) : (
            <Btn variant={isInConflict ? "primary" : "primary"} size="sm" disabled={isProcessing} onClick={() => handleConfirm(b.id)}>
              <UserCheck size={13}/> Aceptar
            </Btn>
          )}
          {!acceptsPayment && (
            <Btn variant="outline" size="sm" disabled={isProcessing} onClick={() => handleReject(b.id)} className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300">
              <Ban size={13}/> Rechazar
            </Btn>
          )}
        </div>
      </div>
    );
  };

  const renderConflictGroup = (group: Booking[], acceptsPayment: boolean) => {
    const spaceName = group[0].spaceName;
    const dateStr = fmtDisp(group[0].date, { weekday: "long", day: "numeric", month: "long" });
    const timeStr = `${group[0].slotStart} – ${group[0].slotEnd}`;
    return (
      <Card key={group[0].id} className="overflow-hidden border-orange-300">
        <div className="bg-orange-50 px-4 py-3 border-b border-orange-200" role="alert">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="mt-0.5 shrink-0 w-7 h-7 rounded-full bg-orange-200 flex items-center justify-center" aria-hidden="true">
                <Users size={14} className="text-orange-700"/>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-orange-900">
                  <span className="text-orange-600">{group.length}</span> personas solicitan esta franja
                </p>
                <p className="text-[13px] text-orange-700 mt-0.5 truncate">
                  {spaceName} · {dateStr} · {timeStr}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {acceptsPayment && onRejectPaid ? (
                <>
                  <Btn variant="primary" size="sm" className="text-[11px]" onClick={() => handleAcceptAllPaidInGroup(group)}>
                    <Check size={12}/> Aceptar todas
                  </Btn>
                  <Btn variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300 text-[11px]" onClick={() => handleRejectAllPaidInGroup(group)}>
                    <X size={12}/> Rechazar todas
                  </Btn>
                </>
              ) : (
                <>
                  <Btn variant="primary" size="sm" className="text-[11px]" onClick={() => handleAcceptAllInGroup(group)}>
                    <Check size={12}/> Aceptar todas
                  </Btn>
                  <Btn variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300 text-[11px]" onClick={() => handleRejectAllInGroup(group)}>
                    <X size={12}/> Rechazar todas
                  </Btn>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="divide-y divide-orange-100">
          {group.map((b, idx) => renderBookingCard(b, true, group.length, idx, acceptsPayment))}
        </div>
      </Card>
    );
  };

  const renderGroupedList = (groups: Map<string, Booking[]>, acceptsPayment: boolean) => {
    const solo: Booking[] = [];
    const conflicts: Booking[][] = [];
    for (const [, g] of groups) {
      if (g.length > 1) {
        conflicts.push(g);
      } else {
        solo.push(g[0]);
      }
    }
    return (
      <div className="space-y-4" role="list" aria-label={acceptsPayment ? "Solicitudes de pago" : "Solicitudes gratuitas"}>
        {conflicts.map(g => renderConflictGroup(g, acceptsPayment))}
        {conflicts.length > 0 && solo.length > 0 && (
          <hr className="border-slate-200" role="separator" aria-orientation="horizontal"/>
        )}
        {solo.map(b => (
          <Card key={b.id} className="overflow-hidden">
            {renderBookingCard(b, false, 1, 0, acceptsPayment)}
          </Card>
        ))}
        {solo.length === 0 && conflicts.length === 0 && (
          <Card className="p-12 text-center">
            <CheckCircle size={32} className="text-slate-300 mx-auto mb-3"/>
            <p className="text-slate-500 text-sm">No hay solicitudes pendientes.</p>
          </Card>
        )}
      </div>
    );
  };

  return (
    <div className="p-8">
      <div aria-live="polite" aria-atomic="true" ref={liveRef} className="sr-only"/>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Solicitudes</h1>
          <p className="text-slate-500 mt-1 text-sm">Revisa y confirma las reservas pendientes.</p>
        </div>
        <button onClick={() => { setPagosInput({ numeroBizum, nombreCuenta, iban, diasAntelacion: String(diasAntelacion) }); setPagosOpen(true); }}
          className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
          title="Configurar métodos de pago">
          <Euro size={14}/>
          <span className="hidden sm:inline">Pagos</span>
          <Settings size={12} className="text-slate-400"/>
        </button>
      </div>

      <div className="flex gap-2 mb-6" role="tablist" aria-label="Tipo de solicitudes">
        <button role="tab" aria-selected={tab==="gratis"} onClick={()=>setTab("gratis")}
          className={cn("px-4 py-2 rounded-lg text-sm font-medium transition-colors", tab==="gratis" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
          Gratis <span className="ml-1 text-xs opacity-70">({pendingFree.length})</span>
        </button>
        <button role="tab" aria-selected={tab==="pago"} onClick={()=>setTab("pago")}
          className={cn("px-4 py-2 rounded-lg text-sm font-medium transition-colors", tab==="pago" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
          De pago <span className="ml-1 text-xs opacity-70">({pendingPaid.length})</span>
        </button>
        <button role="tab" aria-selected={tab==="fianza"} onClick={()=>setTab("fianza")}
          className={cn("px-4 py-2 rounded-lg text-sm font-medium transition-colors", tab==="fianza" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
          Fianza <span className="ml-1 text-xs opacity-70">({pendingFianza.length})</span>
        </button>
        <button role="tab" aria-selected={tab==="recurrentes"} onClick={()=>setTab("recurrentes")}
          className={cn("px-4 py-2 rounded-lg text-sm font-medium transition-colors", tab==="recurrentes" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
          Recurrentes <span className="ml-1 text-xs opacity-70">({recurringGroups.length})</span>
        </button>
      </div>

      {tab === "gratis" && renderGroupedList(groupFree, false)}
      {tab === "pago" && renderGroupedList(groupPaid, true)}
      {tab === "fianza" && renderGroupedList(fianzaGroups, true)}
      {tab === "recurrentes" && (
        recurringGroups.length === 0 ? (
          <Card className="p-12 text-center">
            <RotateCcw size={32} className="text-slate-300 mx-auto mb-3"/>
            <p className="text-slate-500 text-sm">No hay solicitudes recurrentes pendientes.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {recurringGroups.map(g => (
              <Card key={g.key} className="p-4 sm:p-5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span className="font-semibold text-slate-900 truncate">{g.main.spaceName}</span>
                      <Badge color="blue">Recurrente</Badge>
                      <Badge color="gray">{g.franjas} franja{g.franjas !== 1 ? "s" : ""}</Badge>
                      {g.main.createdByAdmin && <AdminAssignedBadge compact/>}
                    </div>
                    {g.main.titulo && (
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 mb-1 min-w-0">
                        <Pencil size={12} className="text-slate-400 shrink-0" aria-hidden="true"/>
                        <span className="truncate">{g.main.titulo}</span>
                      </p>
                    )}
                    <p className="text-sm text-slate-600">
                      <span className="font-medium">{g.main.userName}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      {[...g.main.diasSemana].sort((a: number, b: number) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)).map((d: number) => JS_DAY_TO_SHORT[d]).join(", ")}
                      <span className="text-slate-300 mx-1.5">·</span>
                      {g.main.semanaAltas ? "Quincenal" : "Semanal"}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Franjas</span>
                      {g.rows.map(r => (
                        <span key={r.id} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-xs font-medium">
                          {r.slotStart} – {r.slotEnd}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">{g.main.userEmail}</p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <Calendar size={11} className="text-slate-400"/>
                      <span className="text-xs text-slate-500">{g.main.fechaInicio} → {g.main.fechaFin}</span>
                      <Badge color="blue">{g.main.totalDates} fechas</Badge>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    {msg?.id === g.key && !msg.ok && (
                      <p className="text-sm text-red-600 max-w-xs sm:max-w-sm md:max-w-md break-words text-right">{msg.text}</p>
                    )}
                    <div className="flex items-center gap-2">
                      {msg?.id === g.key && msg.ok && (
                        <span className="text-sm text-emerald-600">{msg.text}</span>
                      )}
                      <Btn variant="primary" size="sm" disabled={processing === g.key}
                        onClick={() => handleConfirmRecurring(g.key)}>
                        <Check size={14}/> Aceptar bloque
                      </Btn>
                      <Btn variant="outline" size="sm" disabled={processing === g.key}
                        onClick={() => handleRejectRecurring(g.key)}>
                        <X size={14}/> Rechazar bloque
                      </Btn>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )
      )}
      {pagosOpen && (
        <Modal title="Configurar pagos" onClose={()=>setPagosOpen(false)}>
          <div className="space-y-5 overflow-y-auto max-h-[70vh] pr-1">
            <p className="text-sm text-slate-500">Configura los métodos de pago disponibles para los usuarios.</p>

            <div className="space-y-4">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-1.5">
                  <Smartphone size={14} className="text-blue-600"/> Bizum — Número de teléfono
                </label>
                <input value={pagosInput.numeroBizum} onChange={e=>setPagosInput(p=>({...p, numeroBizum: e.target.value.replace(/\D/g,"").slice(0,9)}))}
                  placeholder="612345678"
                  aria-label="Número de teléfono para Bizum"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
              </div>
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-1.5">
                  <Building2 size={14} className="text-emerald-600"/> Transferencia — Nombre del titular
                </label>
                <input value={pagosInput.nombreCuenta} onChange={e=>setPagosInput(p=>({...p, nombreCuenta: e.target.value}))}
                  placeholder="Ej: Asociación Cultural XYZ"
                  aria-label="Nombre del titular de la cuenta"
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
              </div>
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-1.5">
                  <Building2 size={14} className="text-emerald-600"/> Transferencia — IBAN
                </label>
                <input value={pagosInput.iban} onChange={e=>setPagosInput(p=>({...p, iban: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,24)}))}
                  placeholder="ES00 0000 0000 0000 0000 0000"
                  aria-label="IBAN de la cuenta"
                  aria-invalid={pagosInput.iban.length !== 24}
                  aria-describedby="iban-error"
                  className={cn("w-full px-3 py-2.5 border rounded-lg text-sm bg-white focus:outline-none focus:ring-2 transition-all",
                    pagosInput.iban.length !== 24
                      ? "border-red-300 focus:ring-red-500/20 focus:border-red-500"
                      : "border-slate-200 focus:ring-blue-500/20 focus:border-blue-500")}/>
                {pagosInput.iban.length !== 24 && (
                  <p id="iban-error" className="text-xs text-red-600 mt-1.5">
                    El IBAN debe tener exactamente 24 caracteres (p. ej. ES00 0000 0000 0000 0000 0000). Faltan {24 - pagosInput.iban.length} caracteres.
                  </p>
                )}
              </div>
            </div>

            <hr className="border-slate-100"/>

            <div>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-1.5">
                <Calendar size={14} className="text-indigo-600"/> Antelación mínima para reservas
              </label>
              <div className="flex items-center gap-3">
                <input value={pagosInput.diasAntelacion} onChange={e=>setPagosInput(p=>({...p, diasAntelacion: e.target.value.replace(/\D/g,"")}))}
                  min="0" max="30"
                  aria-label="Días de antelación mínima"
                  className="w-20 px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white text-center focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
                <span className="text-sm text-slate-500">días</span>
              </div>
              <p className="text-xs text-slate-400 mt-1.5">Los usuarios no podrán reservar para fechas dentro de este período. Ej: 2 días = no podrán reservar para hoy ni mañana.</p>
            </div>

            <div className="flex gap-3 justify-end pt-2">
              <Btn variant="outline" onClick={()=>setPagosOpen(false)}>Cancelar</Btn>
              <Btn variant="primary"
                onClick={async ()=>{
                  await onUpdatePagos?.({ ...pagosInput, diasAntelacion: String(parseInt(pagosInput.diasAntelacion) || 0) });
                  setPagosOpen(false);
                }}>Guardar</Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
