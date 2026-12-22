import React from "react";
import { XCircle } from "lucide-react";
import { Booking, Space, Page } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { fmtDisp } from "@/lib/utils";

interface UserBookingCancelledPageProps {
  booking: Booking | null;
  space: Space | null;
  navigate: (p: Page) => void;
}

export function UserBookingCancelledPage({
  booking,
  space,
  navigate,
}: UserBookingCancelledPageProps) {
  return (
    <div className="p-8 max-w-lg mx-auto text-center pt-16">
      <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
        <XCircle size={30} className="text-red-600" />
      </div>

      <h1 className="text-2xl font-semibold text-slate-900 mb-2">
        Pago cancelado
      </h1>

      <p className="text-slate-500 mb-2">
        Has cancelado el proceso de pago.
      </p>

      <p className="text-slate-400 text-sm mb-8">
        Tu reserva permanecerá bloqueada durante unos minutos. Si no completas
        el pago antes de que expire, la plaza se liberará automáticamente.
      </p>

      {booking && space && (
        <Card className="p-5 mb-6 text-left">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-400 mb-0.5">Espacio</p>
              <p className="font-semibold text-slate-900">{space.name}</p>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-0.5">Fecha</p>
              <p className="font-semibold text-slate-900 capitalize">
                {fmtDisp(booking.date, {
                  weekday: "short",
                  day: "numeric",
                  month: "long",
                })}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-0.5">Franja</p>
              <p className="font-semibold text-slate-900">
                {booking.slotStart} – {booking.slotEnd}
              </p>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-0.5">Estado</p>
              <Badge color="red">Pago pendiente</Badge>
            </div>
          </div>
        </Card>
      )}

      <div className="flex flex-col gap-3">
        <Btn
          variant="danger"
          className="justify-center"
          size="lg"
          onClick={() => navigate("user-my-bookings")}
        >
          Continuar pago
        </Btn>

        <Btn
          variant="ghost"
          className="justify-center"
          onClick={() => navigate("user-spaces")}
        >
          Volver a espacios
        </Btn>
      </div>
    </div>
  );
}
