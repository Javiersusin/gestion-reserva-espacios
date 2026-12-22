import React, { useState, useEffect } from "react";
import { nombreAyuntamiento } from "@/config";
import { Calendar, Building2, Smartphone, AlertCircle, RotateCcw, ChevronDown, ChevronUp } from "lucide-react";
import { Booking, AppUser, RecurringBooking, Space } from "@/types";
import { TODAY, JS_DAY_TO_SHORT } from "@/constants";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Btn } from "@/components/ui/Btn";
import { fmt, fmtDisp, cn } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface UserMyBookingsPageProps {
  bookings: Booking[];
  recurringBookings: RecurringBooking[];
  currentUser: AppUser;
  onCancel: (id: string) => Promise<{ error?: string }>;
  numeroBizum?: string;
  nombreCuenta?: string;
  iban?: string;
  spaces?: Space[];
  historialLoading?: boolean;
  historialHasMore?: boolean;
  onLoadMoreHistorial?: () => void;
}

function getRecurringDates(dias: number[], inicio: string, fin: string): string[] {
  const dates: string[] = [];
  const d = new Date(inicio + "T00:00:00");
  const end = new Date(fin + "T23:59:59.999");
  while (d <= end) {
    if (dias.includes(d.getDay())) dates.push(fmt(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

export function UserMyBookingsPage({ bookings, recurringBookings, currentUser, onCancel, numeroBizum, nombreCuenta = "", iban = "", spaces = [], historialLoading = false, historialHasMore = false, onLoadMoreHistorial }: UserMyBookingsPageProps) {
  useDocumentTitle("Mis reservas");
  const [confirmId, setConfirmId] = useState<string|null>(null);
  const [bizumBooking, setBizumBooking] = useState<Booking|null>(null);
  const [cancelError, setCancelError] = useState<string|null>(null);
  const [expandedRecurring, setExpandedRecurring] = useState<string | null>(null);
  const [showTransfer, setShowTransfer] = useState(false);
  const [tick, setTick] = useState(0);
  const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  const cancMes = currentUser.cancMes || currentMonth;
  const effectiveUsadas = cancMes === currentMonth ? currentUser.cancUsadasMes : 0;
  const remainingCanc = Math.max(0, currentUser.cancMaxPorMes - effectiveUsadas);
  const isAdmin = currentUser.role === "admin";
  useEffect(() => { const id = setInterval(()=>setTick(t=>t+1), 60_000); return ()=>clearInterval(id); }, []);
  const todayStr = fmt(TODAY);
  const now = new Date();
  const nowHHMM = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  const isEnded = (b: Booking) => b.status === "expired" || b.status === "cancelled" || b.date < todayStr || (b.date === todayStr && b.slotEnd <= nowHHMM);
  const isActive = (b: Booking) => b.status === "confirmed" && (b.date < todayStr || (b.date === todayStr && b.slotStart <= nowHHMM));
  const mine = bookings.filter(b=>b.userId===currentUser.id).sort((a,b)=>a.date.localeCompare(b.date));
  const myRecurring = recurringBookings.filter(r => r.userId === currentUser.id);
  const upcoming = mine.filter(
  b =>
    !isEnded(b) &&
    (b.status === "confirmed" || b.status === "pending")
  );
  const past = mine.filter(b=>isEnded(b)||b.status==="cancelled");
  const [tab, setTab] = useState<"activas" | "historial" | "recurrentes">("activas");

  const Row = ({ b }: { b: Booking }) => {
    const ended = b.status === "expired" || b.status === "cancelled";
    const isFianza = b.tipo === "fianza";
    const displayStatus = b.status==="pending" ? "Pendiente" : b.status==="confirmed" ? "Confirmado" : b.status==="cancelled" ? "Cancelado" : "Caducada";
    const badgeColor = b.status==="pending" ? "amber" : b.status==="confirmed" ? "green" : "gray";
    return (
    <div className="py-4 border-b border-slate-50 last:border-0">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 bg-slate-100 rounded-xl flex items-center justify-center shrink-0 mt-0.5">
          <Building2 size={14} className="text-slate-500"/>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-0.5">
            <p className="font-medium text-slate-900 text-sm leading-snug">{b.spaceName}</p>
            <Badge color={badgeColor}>{displayStatus}</Badge>
          </div>
          <p className="text-xs text-slate-500 capitalize leading-snug">
            {fmtDisp(b.date,{weekday:"long",day:"numeric",month:"long"})}
          </p>
          {!isFianza && <p className="text-xs text-slate-500 leading-snug">{b.slotStart}–{b.slotEnd}</p>}
          {b.titulo ? (
            <p className="text-xs font-medium text-slate-600 mt-0.5">{b.titulo}</p>
          ) : null}
          {isFianza && (
            <p className="text-xs font-medium text-violet-700 mt-0.5">Fianza {b.spacePrice ? `${b.spacePrice.toFixed(2).replace(".", ",")} € — ` : ""}pago por Bizum; la devolución se gestiona en el {nombreAyuntamiento}.</p>
          )}
          {!b.isFree && b.status === "pending" && b.paymentStatus !== "paid" && (
            <button onClick={()=>setBizumBooking(b)}
              className="mt-2 text-xs text-blue-600 border border-blue-200 hover:bg-blue-50 rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer">
              Ver instrucciones de pago
            </button>
          )}
          {!isFianza && (b.status==="confirmed" || b.status==="pending") && !ended && !isActive(b) && (
            <button onClick={()=>setConfirmId(b.id)}
              className="mt-2 text-xs text-red-600 border border-red-200 hover:bg-red-50 rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer">
              Cancelar reserva
            </button>
          )}
        </div>
      </div>
    </div>
  );};

  return (
    <div className="p-4 sm:p-8">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Mis reservas</h1>
        <p className="text-slate-500 mt-1 text-sm">{mine.length} reservas en total</p>
      </div>

      {!isAdmin && (
        <div className={cn("mb-5 p-4 border rounded-xl", remainingCanc === 0 ? "bg-amber-50 border-amber-200" : "bg-blue-50 border-blue-200")} role="status" aria-live="polite">
          <p className={cn("text-sm", remainingCanc === 0 ? "text-amber-800" : "text-blue-800")}>
            Cancelaciones restantes este mes:{" "}
            <strong>{remainingCanc}</strong> de <strong>{currentUser.cancMaxPorMes}</strong>
          </p>
        </div>
      )}

      <div className="flex gap-1 mb-6 p-1 bg-slate-100 rounded-xl max-w-3xl">
        <button onClick={() => setTab("activas")} className={cn("flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-all cursor-pointer", tab === "activas" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
          Activas ({upcoming.length})
        </button>
        <button onClick={() => setTab("historial")} className={cn("flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-all cursor-pointer", tab === "historial" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
          Historial ({past.length})
        </button>
        <button onClick={() => setTab("recurrentes")} className={cn("flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-all cursor-pointer", tab === "recurrentes" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700")}>
          Recurrentes ({myRecurring.length})
        </button>
      </div>

      <div className="max-w-3xl">
        {tab === "activas" && (
          <>
            {upcoming.length===0 ? (
              <Card className="p-10 text-center border-dashed">
                <Calendar size={28} className="text-slate-200 mx-auto mb-2"/>
                <p className="text-slate-400 text-sm">No tienes reservas próximas.</p>
              </Card>
            ) : (
              <Card className="px-4 sm:px-6">{upcoming.map(b=><Row key={b.id} b={b}/>)}</Card>
            )}
          </>
        )}
        {tab === "historial" && (
          <>
            {past.length===0 ? (
              <Card className="p-8 text-center border-dashed"><p className="text-slate-400 text-sm">{historialLoading ? "Cargando historial..." : "Sin historial de reservas."}</p></Card>
            ) : (
              <>
                <Card className="px-4 sm:px-6 opacity-60">{past.map(b=><Row key={b.id} b={b}/>)}</Card>
                {historialHasMore && (
                  <div className="flex justify-center">
                    <Btn variant="outline" onClick={onLoadMoreHistorial} disabled={historialLoading}>
                      {historialLoading ? "Cargando..." : "Cargar más"}
                    </Btn>
                  </div>
                )}
              </>
            )}
          </>
        )}
        {tab === "recurrentes" && (
          <>
            {myRecurring.length===0 ? (
              <Card className="p-10 text-center border-dashed">
                <RotateCcw size={28} className="text-slate-200 mx-auto mb-2"/>
                <p className="text-slate-400 text-sm">Sin solicitudes recurrentes.</p>
              </Card>
            ) : (
              <Card className="px-4 sm:px-6">
                {myRecurring.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(r => {
                  const isExpanded = expandedRecurring === r.id;
                  const estadoLabel = r.estado === "pendiente" ? "Pendiente" : r.estado === "confirmada" ? "Aceptada" : r.estado === "cancelada" ? "Cancelada" : "Rechazada";
                  const estadoColor: "amber" | "green" | "gray" | "red" = r.estado === "pendiente" ? "amber" : r.estado === "confirmada" ? "green" : r.estado === "cancelada" ? "red" : "gray";
                  const rDates = getRecurringDates(r.diasSemana, r.fechaInicio, r.fechaFin);
                  const rBookings = r.estado === "confirmada" ? bookings.filter(b =>
                    b.spaceName === r.spaceName && b.slotStart === r.slotStart && b.slotEnd === r.slotEnd && rDates.includes(b.date) && b.status !== "cancelled"
                  ) : [];
                  return (
                    <div key={r.id} className="py-4 border-b border-slate-50 last:border-0">
                      <button onClick={() => setExpandedRecurring(isExpanded ? null : r.id)} className="w-full text-left cursor-pointer">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 bg-indigo-100 rounded-xl flex items-center justify-center shrink-0 mt-0.5">
                            <RotateCcw size={14} className="text-indigo-600"/>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-0.5">
                              <p className="font-medium text-slate-900 text-sm leading-snug">{r.spaceName}</p>
                              <Badge color={estadoColor}>{estadoLabel}</Badge>
                            </div>
                            <p className="text-xs text-slate-500 leading-snug">
                              {[...r.diasSemana].sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)).map(d => JS_DAY_TO_SHORT[d]).join(", ")} • {r.slotStart}–{r.slotEnd}
                              <span className="text-slate-300 mx-1">·</span>
                              {r.semanaAltas ? "Quincenal" : "Semanal"}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <Calendar size={11} className="text-slate-400"/>
                              <span className="text-xs text-slate-400">{r.fechaInicio} → {r.fechaFin}</span>
                              <Badge color="blue">{r.totalDates} sesiones</Badge>
                            </div>
                          </div>
                        </div>
                      </button>
                      {isExpanded && (
                        <div className="mt-3 ml-12 pl-3 border-l-2 border-indigo-200 space-y-1.5">
                          {r.estado === "pendiente" && (
                            <p className="text-xs text-slate-400 py-2">Pendiente de aprobación por el administrador.</p>
                          )}
                          {r.estado === "rechazada" && (
                            <p className="text-xs text-red-400 py-2">Solicitud rechazada por el administrador.</p>
                          )}
                          {r.estado === "cancelada" && (
                            <p className="text-xs text-red-400 py-2">Bloque cancelado por el administrador. Las fechas futuras han quedado disponibles.</p>
                          )}
                          {rBookings.length === 0 && r.estado === "confirmada" && (
                            <p className="text-xs text-slate-400 py-2">No hay sesiones activas.</p>
                          )}
                          {rBookings.map(b => (
                            <div key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 rounded-lg border border-slate-100">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-slate-700 capitalize">
                                  {fmtDisp(b.date, { weekday: "short", day: "numeric", month: "short" })}
                                </p>
                                <p className="text-[10px] text-slate-400">{b.slotStart}–{b.slotEnd}</p>
                              </div>
                              <button onClick={async () => { const r2 = await onCancel(b.id); if (r2?.error) setCancelError(r2.error); }}
                                className="text-xs text-red-500 hover:text-red-700 font-medium cursor-pointer shrink-0">
                                Cancelar
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </Card>
            )}
          </>
        )}
      </div>
      {cancelError && (
        <Modal title="Cancelación no disponible" onClose={()=>setCancelError(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl">
              <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5"/>
              <p className="text-sm text-red-800">{cancelError}</p>
            </div>
            <div className="flex justify-end">
              <Btn variant="outline" onClick={()=>setCancelError(null)}>Entendido</Btn>
            </div>
          </div>
        </Modal>
      )}

      {confirmId && (
        <Modal title="Cancelar reserva" onClose={()=>setConfirmId(null)}>
          <p className="text-slate-600 mb-5">¿Confirmas la cancelación de esta reserva? Esta acción no se puede deshacer.</p>
          <div className="flex gap-3 justify-end">
            <Btn variant="outline" onClick={()=>setConfirmId(null)}>Mantener reserva</Btn>
            <Btn variant="danger" onClick={async () => {
              const result = await onCancel(confirmId);
              if (result?.error) { setCancelError(result.error); }
              setConfirmId(null);
            }}>Sí, cancelar</Btn>
          </div>
        </Modal>
      )}
      {bizumBooking && (
        <Modal title="Pago por Bizum" onClose={()=>{setBizumBooking(null);setShowTransfer(false);}}>
          <div className="space-y-5">
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl">
              {(() => {
                const sp = spaces.find(s => s.id === bizumBooking.spaceId);
                return sp ? (
                  <div className="flex items-center justify-between mb-3 pb-3 border-b border-blue-200">
                    <span className="text-xs text-blue-500">Importe</span>
                    <span className="font-bold text-blue-700">{sp.price.toFixed(2).replace(".", ",")} €</span>
                  </div>
                ) : null;
              })()}
              <div className="text-center">
                <Smartphone size={28} className="text-blue-600 mx-auto mb-2"/>
                <p className="text-sm font-semibold text-blue-900 mb-1">Número de teléfono</p>
                <p className="text-lg font-bold text-blue-700">{numeroBizum || "—"}</p>
              </div>
            </div>
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Concepto para el bizum</p>
              <p className="text-sm font-semibold text-slate-900 bg-white rounded-lg px-3 py-2 border border-slate-200 select-all">
                {currentUser.name} - {bizumBooking.spaceName}
              </p>
            </div>
            <div className="space-y-2 text-sm text-slate-600">
              <p>1. Abre la app de tu banco y selecciona <strong>Bizum</strong>.</p>
              <p>2. Introduce el <strong>número de teléfono</strong> de arriba como destino.</p>
              <p>3. Escribe el <strong>concepto</strong> indicado (tu nombre + espacio).</p>
              <p>4. Envía el pago. El administrador lo verificará manualmente.</p>
            </div>

            {(nombreCuenta || iban) && (
              <>
                <div className="border-t border-slate-200 pt-4">
                  <button onClick={()=>setShowTransfer(s=>!s)}
                    className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-all cursor-pointer"
                    aria-expanded={showTransfer} aria-controls="transfer-info">
                    {showTransfer ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
                    {showTransfer ? "Ocultar datos de transferencia" : "No tengo Bizum — pagar por transferencia"}
                  </button>
                </div>

                {showTransfer && (
                  <div id="transfer-info" className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                    <div className="flex items-center gap-2 mb-3">
                      <Building2 size={16} className="text-emerald-600" aria-hidden="true"/>
                      <span className="font-semibold text-sm text-emerald-900">Transferencia bancaria</span>
                    </div>
                    <div className="space-y-3 text-sm">
                      {nombreCuenta && (
                        <div>
                          <p className="text-xs text-emerald-600 mb-0.5">Titular</p>
                          <p className="font-semibold text-emerald-900 bg-white rounded-lg px-3 py-2 border border-emerald-200 select-all">
                            {nombreCuenta}
                          </p>
                        </div>
                      )}
                      {iban && (
                        <div>
                          <p className="text-xs text-emerald-600 mb-0.5">IBAN</p>
                          <p className="font-semibold text-emerald-900 bg-white rounded-lg px-3 py-2 border border-emerald-200 select-all font-mono tracking-wider">
                            {iban}
                          </p>
                        </div>
                      )}
                      <div>
                        <p className="text-xs text-emerald-600 mb-0.5">Concepto</p>
                        <p className="font-semibold text-emerald-900 bg-white rounded-lg px-3 py-2 border border-emerald-200 select-all">
                          {currentUser.name} - {bizumBooking.spaceName}
                        </p>
                      </div>
                      <ol className="text-xs text-emerald-700 space-y-1 list-decimal list-inside">
                        <li>Accede a tu banca online o app.</li>
                        <li>Añade una nueva transferencia con los datos de arriba.</li>
                        <li>Escribe el <strong>concepto</strong> indicado (tu nombre + espacio).</li>
                        <li>Envía la transferencia. El administrador verificará el pago.</li>
                      </ol>
                    </div>
                  </div>
                )}
              </>
            )}

            <p className="text-xs text-slate-400">Una vez realizado el pago, el administrador lo confirmará y recibirás la notificación.</p>
            {bizumBooking.tipo === "fianza" && (
              <p className="text-xs text-violet-600 bg-violet-50 rounded-lg px-3 py-2 border border-violet-100">
                Este importe es una fianza. Su devolución se gestiona en el {nombreAyuntamiento}.
              </p>
            )}
            <Btn variant="primary" className="w-full justify-center" onClick={()=>{setBizumBooking(null);setShowTransfer(false);}}>
              Entendido
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
