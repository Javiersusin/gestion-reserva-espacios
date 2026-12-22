import React, { useState } from "react";
import { nombreAyuntamiento } from "@/config";
import { Clock, Smartphone, Hourglass, Send, Building2, ChevronDown, ChevronUp } from "lucide-react";
import { Booking, Space, Page } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { fmtDisp } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface UserBookingConfirmPageProps {
  booking: Booking | null;
  space: Space | null;
  navigate: (p: Page) => void;
  numeroBizum?: string;
  nombreCuenta?: string;
  iban?: string;
}

export function UserBookingConfirmPage({ booking, space, navigate, numeroBizum = "", nombreCuenta = "", iban = "" }: UserBookingConfirmPageProps) {
  useDocumentTitle(space?.tipo === "fianza" ? "Solicitud de fianza" : (space?.isFree ? "Reserva pendiente" : "Reserva enviada"));
  const isFree = space?.isFree;
  const isFianza = space?.tipo === "fianza";
  const [showTransfer, setShowTransfer] = useState(false);
  return (
    <div className="p-8 max-w-lg mx-auto text-center pt-16" role="status" aria-live="polite">
      <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-6 ${isFianza ? "bg-violet-100" : isFree ? "bg-amber-100" : "bg-blue-100"}`}>
        {isFianza
          ? <Building2 size={30} className="text-violet-600" aria-hidden="true"/>
          : isFree
            ? <Hourglass size={30} className="text-amber-600" aria-hidden="true"/>
            : <Send size={30} className="text-blue-600" aria-hidden="true"/>
        }
      </div>
      <h1 className="text-2xl font-semibold text-slate-900 mb-2">
        {isFree ? "Pendiente de confirmación" : "Solicitud enviada"}
      </h1>
      <p className="text-slate-500 mb-2">
        {isFree
          ? "Un administrador revisará tu solicitud y confirmará la reserva en breve."
          : isFianza
            ? "Tu reserva está pendiente de pago. Paga la fianza por Bizum; su devolución se gestiona en el Ayuntamiento."
            : "Tu reserva está pendiente de pago. Sigue las instrucciones para pagar por Bizum."}
      </p>
      {isFree && (
        <Card className="p-4 mb-6 text-left bg-amber-50/60 border-amber-200">
          <div className="flex items-start gap-2.5">
            <Clock size={15} className="text-amber-500 mt-0.5 shrink-0" aria-hidden="true"/>
            <div className="text-xs text-amber-800 space-y-1">
              <p className="font-semibold text-amber-900">¿Qué pasa ahora?</p>
              <p>1. Recibirás una notificación cuando el administrador confirme tu reserva.</p>
              <p>2. Si hay algún problema, el administrador puede rechazarla y te informará.</p>
              <p>3. Puedes revisar el estado en cualquier momento desde "Mis reservas".</p>
            </div>
          </div>
        </Card>
      )}
      {!isFree && numeroBizum && (
        <Card className="p-5 mb-4 text-left bg-blue-50 border-blue-200">
          <div className="flex items-center gap-2 mb-3">
            <Smartphone size={16} className="text-blue-600" aria-hidden="true"/>
            <span className="font-semibold text-sm text-blue-900">Pago por Bizum</span>
          </div>
            <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-blue-200">
              <span className="text-xs text-blue-500">Importe</span>
              <span className="font-bold text-blue-700">{space?.price.toFixed(2).replace(".", ",")} €</span>
            </div>
            <div>
              <p className="text-xs text-blue-500 mb-0.5">Número de teléfono</p>
              <p className="text-lg font-bold text-blue-700 select-all">{numeroBizum}</p>
            </div>
            <div>
              <p className="text-xs text-blue-500 mb-0.5">Concepto</p>
              <p className="font-semibold text-blue-900 bg-white rounded-lg px-3 py-2 border border-blue-200 select-all">
                {booking?.userName || "Tu nombre"} - {space?.name}
              </p>
            </div>
            <ol className="text-xs text-blue-700 space-y-1 list-decimal list-inside">
              <li>Abre la app de tu banco y selecciona Bizum.</li>
              <li>Introduce el número de teléfono de arriba.</li>
              <li>Escribe el concepto indicado.</li>
              <li>Envía el pago. El administrador lo verificará.</li>
            </ol>
            {isFianza && (
              <p className="text-xs text-violet-600 bg-violet-50 rounded-lg px-3 py-2 border border-violet-100">
                Este importe es una fianza. Su devolución se gestiona en el {nombreAyuntamiento}.
              </p>
            )}
          </div>
        </Card>
      )}
      {!isFree && (nombreCuenta || iban) && (
        <div className="mb-6">
          <button onClick={()=>setShowTransfer(s=>!s)}
            className="flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-all cursor-pointer"
            aria-expanded={showTransfer} aria-controls="transfer-info">
            {showTransfer ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
            {showTransfer ? "Ocultar datos de transferencia" : "No tengo Bizum — pagar por transferencia"}
          </button>
          {showTransfer && (
            <Card id="transfer-info" className="p-5 mt-3 text-left bg-emerald-50 border-emerald-200">
              <div className="flex items-center gap-2 mb-3">
                <Building2 size={16} className="text-emerald-600" aria-hidden="true"/>
                <span className="font-semibold text-sm text-emerald-900">Transferencia bancaria</span>
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-emerald-200">
                  <span className="text-xs text-emerald-600">Importe</span>
                  <span className="font-bold text-emerald-900">{space?.price.toFixed(2).replace(".", ",")} €</span>
                </div>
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
                    {booking?.userName || "Tu nombre"} - {space?.name}
                  </p>
                </div>
                <ol className="text-xs text-emerald-700 space-y-1 list-decimal list-inside">
                  <li>Accede a tu banca online o app.</li>
                  <li>Añade una nueva transferencia con los datos de arriba.</li>
                  <li>Escribe el <strong>concepto</strong> indicado (tu nombre + espacio).</li>
                  <li>Envía la transferencia. El administrador verificará el pago.</li>
                </ol>
              </div>
            </Card>
          )}
        </div>
      )}
      <p className="text-slate-400 text-sm mb-8">Revisa el estado en "Mis reservas".</p>
      {booking && space && (
        <Card className="p-5 mb-6 text-left">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div><p className="text-xs text-slate-400 mb-0.5">Espacio</p><p className="font-semibold text-slate-900">{space.name}</p></div>
            {isFianza
              ? <div><p className="text-xs text-slate-400 mb-0.5">Gestión</p><p className="font-semibold text-slate-900">En el Ayuntamiento</p></div>
              : <div><p className="text-xs text-slate-400 mb-0.5">Fecha</p><p className="font-semibold text-slate-900 capitalize">{fmtDisp(booking.date,{weekday:"short",day:"numeric",month:"long"})}</p></div>
            }
            {!isFianza && <div><p className="text-xs text-slate-400 mb-0.5">Franja</p><p className="font-semibold text-slate-900">{booking.slotStart} – {booking.slotEnd}</p></div>}
            <div><p className="text-xs text-slate-400 mb-0.5">Estado</p>
              {booking.status === "confirmed"
                ? <Badge color="green">Confirmada</Badge>
                : isFree
                  ? <Badge color="amber">Pendiente</Badge>
                  : <Badge color="amber">Pendiente de pago</Badge>
              }
            </div>
          </div>
        </Card>
      )}
      <div className="flex flex-col gap-3">
        <Btn variant="primary" className="justify-center" size="lg" onClick={()=>navigate("user-my-bookings")}>
          Ver mis reservas
        </Btn>
        <Btn variant="ghost" className="justify-center" onClick={()=>navigate("user-spaces")}>
          Explorar más espacios
        </Btn>
      </div>
    </div>
  );
}
