import React, { useState, useEffect, useMemo } from "react";
import { nombreAyuntamiento } from "@/config";
import { ChevronLeft, Tag, Check, ArrowRight, RotateCcw, Clock, Building2, Banknote } from "lucide-react";
import { Space, Booking, DateBlock } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { WeekCalendar } from "@/components/features/WeekCalendar";
import { RecurringBookingModal } from "@/components/features/RecurringBookingModal";
import { fmtDisp, fmt, cn, getWeekDates } from "@/lib/utils";
import { useBookings } from "@/lib/supabase/useBookings";
import { TODAY, DAYS, DAY_LABELS } from "@/constants";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { supabase } from "@/lib/supabase/client";

interface UserSpaceCalendarPageProps {
  space: Space;
  bookings: Booking[];
  bloqueos?: DateBlock[];
  userId?: string;
  onSelectSlot: (date: string, slotStart: string, slotEnd: string, titulo?: string) => Promise<{ error?: string }>;
  onRecurringBooking: (params: {
    diasSemana: number[];
    slots: { start: string; end: string }[];
    fechaInicio: string; fechaFin: string; titulo?: string;
    semanaAltas?: boolean;
  }) => Promise<{ error?: string }>;
  onBack: () => void;
  diasAntelacion?: number;
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
}

export function UserSpaceCalendarPage({ space, bookings, bloqueos = [], userId, weekOffset, onWeekOffsetChange, onSelectSlot, onRecurringBooking, onBack, diasAntelacion = 0 }: UserSpaceCalendarPageProps) {
  const [pending, setPending] = useState<{date:string;slotStart:string;slotEnd:string}|null>(null);
  const [tituloInput, setTituloInput] = useState("");
  const [tituloTouched, setTituloTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [otherPendingKeys, setOtherPendingKeys] = useState<Set<string>>(new Set());
  const [otherConfirmedCounts, setOtherConfirmedCounts] = useState<Map<string, number>>(new Map());
  const isFianza = space.tipo === "fianza";
  const hoyStr = fmt(TODAY);
  // La fianza no tiene franja horaria y puede ser antigua: se pide aparte, sin
  // acotar a la semana visible.
  const { bookings: fianzaBookings } = useBookings(isFianza, {
    spaceId: space.id,
    usuarioId: userId ?? null,
    estados: ["confirmada", "pendiente"],
    pageSize: 50,
  });
  const myFianza = isFianza
    ? fianzaBookings.find(b => b.spaceId === space.id && b.tipo === "fianza" && (b.status === "confirmed" || b.status === "pending"))
    : undefined;
  const weekDates = getWeekDates(weekOffset);
  const weekStart = fmt(weekDates[0]);
  const weekEnd = fmt(weekDates[6]);

  useEffect(() => {
    if (!userId || !supabase) return;
    supabase
      .from("reservas")
      .select("fecha, hora_inicio, estado")
      .eq("espacio_id", space.id)
      .neq("usuario_id", userId)
      .gte("fecha", weekStart)
      .lte("fecha", weekEnd)
      .then(({ data }) => {
        if (!data) return;
        const hrs = (t: string) => t.length > 5 ? t.slice(0, 5) : t;
        const pending = new Set<string>();
        const confirmedCounts = new Map<string, number>();
        for (const r of data) {
          const key = `${space.id}|${r.fecha}|${hrs(r.hora_inicio)}`;
          if (r.estado === "pendiente") {
            pending.add(key);
          } else if (r.estado === "confirmada") {
            confirmedCounts.set(key, (confirmedCounts.get(key) || 0) + 1);
          }
        }
        setOtherPendingKeys(pending);
        setOtherConfirmedCounts(confirmedCounts);
      });
  }, [userId, space.id, weekStart, weekEnd]);

  return (
    <div className="p-4 sm:p-8">
      <div className="flex items-center gap-4 mb-6">
        <button onClick={onBack} className="p-2 rounded-lg hover:bg-slate-100 transition-colors">
          <ChevronLeft size={18} className="text-slate-600"/>
        </button>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold text-slate-900">{space.name}</h1>
          <p className="text-slate-500 mt-0.5 text-sm">{isFianza ? "Solicita el uso de este espacio abonando la fianza. " : "Selecciona una franja disponible para reservar."}</p>
        </div>
      </div>
      {recurringOpen && (
        <RecurringBookingModal space={space}
          onConfirm={onRecurringBooking}
          onClose={() => setRecurringOpen(false)} />
      )}
      {diasAntelacion > 0 && !isFianza && (
        <div className="mb-4 px-4 py-3 bg-indigo-50 border border-indigo-200 rounded-xl text-sm flex items-start gap-3" role="status" aria-live="polite">
          <svg className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M12 2a10 10 0 100 20 10 10 0 000-20z"/></svg>
          <p className="text-indigo-700 leading-relaxed">
            Las reservas deben realizarse con al menos <strong className="font-semibold text-indigo-900">{diasAntelacion} día{diasAntelacion !== 1 ? 's' : ''} de antelación</strong>.
          </p>
        </div>
      )}
      {isFianza ? (
        <Card className="p-6 max-w-2xl">
          <div className="flex items-center gap-5 mb-6 pb-4 border-b border-slate-100 flex-wrap">
            <div className="flex items-center gap-2"><div className="w-3 h-3 bg-violet-400 rounded-full shrink-0"/><span className="text-xs text-slate-500">Importe de fianza</span></div>
          </div>
          <div className="flex items-center justify-between mb-6 gap-3 flex-wrap">
            <div>
              <p className="text-xs text-slate-400 mb-1">Horario de apertura</p>
              <div className="space-y-1.5">
                {DAYS.map(day => {
                  const ds = space.schedule[day];
                  if (!ds?.isOpen || ds.slots.length === 0) return null;
                  return (
                    <div key={day} className="flex items-center gap-3 text-sm">
                      <span className="w-20 font-medium text-slate-700 capitalize shrink-0">{DAY_LABELS[day]}</span>
                      <span className="text-slate-600">{ds.slots.map(s => `${s.start}–${s.end}`).join(", ")}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-400 mb-1">Fianza a abonar</p>
              <p className="text-2xl font-bold text-violet-700">{space.price.toFixed(2).replace(".", ",")} €</p>
            </div>
          </div>
          <div className="flex items-start gap-3 p-4 bg-violet-50 border border-violet-200 rounded-xl mb-6">
            <Banknote size={18} className="text-violet-600 shrink-0 mt-0.5"/>
            <p className="text-sm text-violet-800 leading-relaxed">
              Envía tu solicitud y paga la fianza de <strong>{space.price.toFixed(2).replace(".", ",")} €</strong> por Bizum, como cualquier otra reserva. La <strong>devolución</strong> de la fianza se gestiona en el {nombreAyuntamiento}.
            </p>
          </div>
          {myFianza ? (
            <div className={cn("flex items-start gap-3 p-4 rounded-xl border",
              myFianza.status === "confirmed" ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200")}
              role="status" aria-live="polite">
              <Check size={18} className={cn("shrink-0 mt-0.5", myFianza.status === "confirmed" ? "text-emerald-600" : "text-amber-600")}/>
              <p className={cn("text-sm", myFianza.status === "confirmed" ? "text-emerald-800" : "text-amber-800")}>
                {myFianza.status === "confirmed"
                  ? <>Tienes acceso a este espacio. La devolución de tu fianza se gestiona en el {nombreAyuntamiento}.</>
                  : <>Tienes una solicitud pendiente para este espacio. Espera a que un administrador la acepte o la rechace.</>}
              </p>
            </div>
          ) : (
            <Btn variant="primary" size="lg" className="w-full justify-center"
              onClick={() => setPending({ date: hoyStr, slotStart: "00:00", slotEnd: "23:59" })}>
              Apúntate <ArrowRight size={15}/>
            </Btn>
          )}
        </Card>
      ) : (
        <Card className="p-6">
          <div className="flex items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-100 flex-wrap">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-emerald-400 rounded-full shrink-0"/><span className="text-xs text-slate-500">Disponible</span></div>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-amber-400 rounded-full shrink-0"/><span className="text-xs text-slate-500">Pendiente</span></div>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-red-400 rounded-full shrink-0"/><span className="text-xs text-slate-500">Reservado</span></div>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-slate-300 rounded-full shrink-0"/><span className="text-xs text-slate-500">Cerrado</span></div>
            </div>
            <button onClick={() => setRecurringOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer shrink-0">
              <RotateCcw size={12} />
              <span>Reserva recurrente</span>
            </button>
          </div>
          <WeekCalendar space={space} bookings={bookings} bloqueos={bloqueos} isAdmin={false} otherPendingKeys={otherPendingKeys} otherConfirmedCounts={otherConfirmedCounts}
            weekOffset={weekOffset} onWeekOffsetChange={onWeekOffsetChange}
            onSelectSlot={(date,s,e)=>setPending({date,slotStart:s,slotEnd:e})} diasAntelacion={diasAntelacion}/>
        </Card>
      )}
      {pending && (
        <Modal title="Confirmar selección" onClose={()=>{setPending(null); setError(null); setTituloInput(""); setTituloTouched(false);}}>
          <div className="space-y-4">
            {space.isFree && (
              <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-100 rounded-lg">
                <Tag size={13} className="text-blue-600 shrink-0"/>
                <p className="text-xs text-blue-700 font-medium">Espacio gratuito, un administrador le confirmará su reserva.</p>
              </div>
            )}
            {isFianza && (
              <div className="flex items-start gap-2.5 px-3 py-2.5 bg-violet-50 border border-violet-100 rounded-lg">
                <Building2 size={14} className="text-violet-600 shrink-0 mt-0.5"/>
                <p className="text-xs text-violet-700 font-medium leading-relaxed">El pago se realiza por Bizum/Transferencia y la devolución se gestiona en el {nombreAyuntamiento}.</p>
              </div>
            )}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div className="grid grid-cols-2 gap-3">
                <div><p className="text-xs text-slate-400 mb-0.5">Espacio</p><p className="text-sm font-semibold text-slate-900">{space.name}</p></div>
                {isFianza
                  ? <div><p className="text-xs text-slate-400 mb-0.5">Gestión</p><p className="text-sm font-semibold text-slate-900">En el Ayuntamiento</p></div>
                  : <div><p className="text-xs text-slate-400 mb-0.5">Fecha</p><p className="text-sm font-semibold text-slate-900 capitalize">{fmtDisp(pending.date,{weekday:"long",day:"numeric",month:"long"})}</p></div>
                }
                {!isFianza && (
                  <div><p className="text-xs text-slate-400 mb-0.5">Franja horaria</p><p className="text-sm font-semibold text-slate-900">{pending.slotStart} – {pending.slotEnd}</p></div>
                )}
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">{isFianza ? "Fianza" : "Precio"}</p>
                  {isFianza
                    ? <Badge color="purple">{space.price.toFixed(2).replace(".", ",")} €</Badge>
                    : space.isFree
                      ? <Badge color="blue">Gratis</Badge>
                      : <p className="text-sm font-semibold text-slate-900">{space.price.toFixed(2).replace(".",",")} €</p>
                  }
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="titulo-reserva" className="block text-sm font-medium text-slate-700 mb-1.5">
                Título <span className="text-red-500">*</span>
              </label>
              <input id="titulo-reserva" value={tituloInput} onChange={e=>setTituloInput(e.target.value)}
                placeholder="Ej: Rondalla, Reunión, Taller..."
                required
                aria-required="true"
                aria-invalid={tituloInput.trim().length === 0 && tituloTouched}
                aria-describedby={tituloInput.trim().length === 0 && tituloTouched ? "titulo-reserva-error" : undefined}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
              {tituloInput.trim().length === 0 && tituloTouched && (
                <p id="titulo-reserva-error" className="text-xs text-red-600 mt-1.5" role="alert">El título es obligatorio.</p>
              )}
            </div>
            {isFianza
              ? <p className="text-sm text-slate-500">La devolución se gestiona en el Ayuntamiento.</p>
              : !space.isFree && <p className="text-sm text-slate-500">Continuarás al proceso de pago para confirmar la reserva.</p>
            }
            {error && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                {error}
              </div>
            )}
            <div className="flex gap-3">
              <Btn variant="outline" onClick={()=>{setPending(null); setError(null); setTituloInput(""); setTituloTouched(false);}} className="flex-1 justify-center">Cancelar</Btn>
              <Btn variant="primary" className="flex-1 justify-center"
                onClick={async () => {
                  setError(null);
                  setTituloTouched(true);

                  if (!tituloInput.trim()) {
                    setError("El título es obligatorio.");
                    return;
                  }

                  const { error } = await onSelectSlot(
                    pending.date,
                    pending.slotStart,
                    pending.slotEnd,
                    tituloInput.trim()
                  );

                  if (error) {
                    setError(error);
                    return;
                  }

                  setPending(null);
                }}>
                {space.isFree ? <>Confirmar reserva <Check size={14}/></> : isFianza ? <>Enviar solicitud <Check size={14}/></> : <>Continuar al pago <ArrowRight size={14}/></>}
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
