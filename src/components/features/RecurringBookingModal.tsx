import React, { useState, useCallback } from "react";
import { emailAyuntamiento, nombreAyuntamiento } from "@/config";
import { RotateCcw, Calendar, Check, AlertTriangle } from "lucide-react";
import { Space } from "@/types";
import { JS_TO_KEY, DAY_LABELS } from "@/constants";
import { Modal } from "@/components/ui/Modal";
import { Btn } from "@/components/ui/Btn";
import { cn, fmt, countRecurringDates } from "@/lib/utils";

const DAY_OPTIONS = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 0, label: "Domingo" },
];

interface RecurringBookingModalProps {
  space: Space;
  onConfirm: (params: {
    diasSemana: number[];
    slots: { start: string; end: string }[];
    fechaInicio: string;
    fechaFin: string;
    titulo?: string;
    semanaAltas?: boolean;
  }) => Promise<{ error?: string }>;
  onClose: () => void;
}

export function RecurringBookingModal({ space, onConfirm, onClose }: RecurringBookingModalProps) {
  const today = new Date();
  const todayStr = fmt(today);
  const [diasSemana, setDiasSemana] = useState<number[]>([]);
  const [selectedSlots, setSelectedSlots] = useState<number[]>([]);
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [fechaInicio, setFechaInicio] = useState(todayStr);
  const [tituloInput, setTituloInput] = useState("");
  const [tituloTouched, setTituloTouched] = useState(false);
  const [semanaAltas, setSemanaAltas] = useState(false);
  const [fechaFin, setFechaFin] = useState(() => {
    const d = new Date(today);
    d.setMonth(d.getMonth() + 3);
    return fmt(d);
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const toggleDay = (day: number) => {
    setDiasSemana(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  const handleSlotClick = useCallback((idx: number, e: React.MouseEvent) => {
    setSelectedSlots(prev => {
      if (e.shiftKey && lastClickedIdx !== null) {
        const lo = Math.min(lastClickedIdx, idx);
        const hi = Math.max(lastClickedIdx, idx);
        const range = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
        const merged = new Set([...prev, ...range]);
        return Array.from(merged).sort((a, b) => a - b);
      }
      return prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx].sort((a, b) => a - b);
    });
    setLastClickedIdx(idx);
  }, [lastClickedIdx]);

  const dayLabels = diasSemana
    .sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b))
    .map(d => DAY_OPTIONS.find(o => o.value === d)?.label)
    .filter(Boolean);

  const dayKey = JS_TO_KEY[diasSemana[0]] ?? "lun";
  const daySchedule = space.schedule[dayKey];
  const allSlots = daySchedule?.isOpen ? daySchedule.slots : [];
  const selectedSlotObjects = selectedSlots
    .filter(i => allSlots[i])
    .map(i => ({ start: allSlots[i].start, end: allSlots[i].end, idx: i }));

  const isPaid = !space.isFree && space.tipo !== "fianza";
  const numDatesPerSlot = countRecurringDates(diasSemana, fechaInicio, fechaFin, semanaAltas);
  const totalReservas = numDatesPerSlot * selectedSlotObjects.length;
  const totalPrecio = isPaid ? totalReservas * space.price : null;
  const slotsLabel = selectedSlotObjects.map(s => `${s.start} – ${s.end}`).join(", ") || "—";

  const handleSubmit = async () => {
    setError(null);
    setTituloTouched(true);

    if (diasSemana.length === 0) { setError("Selecciona al menos un día de la semana."); return; }
    if (!fechaInicio || !fechaFin) { setError("Selecciona las fechas de inicio y fin."); return; }
    if (fechaInicio > fechaFin) { setError("La fecha de inicio debe ser anterior a la fecha de fin."); return; }
    if (selectedSlotObjects.length === 0) { setError("Selecciona al menos una franja horaria."); return; }
    if (!tituloInput.trim()) { setError("El título es obligatorio."); return; }

    setPending(true);
    const result = await onConfirm({
      diasSemana,
      slots: selectedSlotObjects.map(s => ({ start: s.start, end: s.end })),
      fechaInicio,
      fechaFin,
      titulo: tituloInput.trim(),
      semanaAltas,
    });
    setPending(false);
    if (result.error) { setError(result.error); return; }
    setSubmitted(true);
  };

  return (
    <Modal title="Reserva recurrente" onClose={onClose}>
      {submitted ? (
        <div className="space-y-4" role="status" aria-live="polite">
          <div className="flex items-start gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
            <Check size={20} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true"/>
            <div>
              <p className="text-sm font-semibold text-emerald-800">Solicitud enviada</p>
              <p className="text-sm text-emerald-700 mt-0.5 leading-relaxed">
                Hemos recibido tu solicitud de reserva recurrente. Un administrador la revisará y confirmará próximamente.
              </p>
            </div>
          </div>
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
            <div className="text-sm text-slate-700 space-y-0.5">
              <p>
                <span className="font-medium">{dayLabels.join(", ")}</span>
                <span className="text-slate-400 mx-1">·</span>
                {slotsLabel}
              </p>
              <p className="text-xs text-slate-400">
                {fechaInicio} → {fechaFin}
              </p>
              <p className="text-xs text-slate-400">
                {numDatesPerSlot} sesión{numDatesPerSlot !== 1 ? "es" : ""} · {selectedSlotObjects.length} franja{selectedSlotObjects.length !== 1 ? "s" : ""}
                <span className="text-slate-300 mx-1">·</span>
                {semanaAltas ? "Cada dos semanas" : "Cada semana"}
                <span className="text-slate-300 mx-1">·</span>
                {totalReservas} reserva{totalReservas !== 1 ? "s" : ""}
                {totalPrecio !== null && (
                  <> · Total estimado: <span className="font-semibold text-slate-700">{totalPrecio.toFixed(2).replace(".", ",")} €</span></>
                )}
              </p>
            </div>
          </div>
          {totalPrecio !== null && (
            <div className="flex items-start gap-3 p-4 rounded-xl border-2 border-red-200 bg-red-50" role="alert">
              <AlertTriangle size={20} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true"/>
              <p className="text-sm text-red-800 font-semibold leading-relaxed">
                Para proceder al <span className="underline">pago de tu reserva recurrente</span>, ponte en contacto con el
                {nombreAyuntamiento} en <a href={`mailto:${emailAyuntamiento}`} className="font-bold underline text-red-700 hover:text-red-900">{emailAyuntamiento}</a>.
              </p>
            </div>
          )}
          <div className="flex justify-end">
            <Btn variant="primary" onClick={onClose}>Entendido</Btn>
          </div>
        </div>
      ) : (
      <div className="space-y-5">
        <div className="flex items-center gap-2 px-3 py-2.5 bg-indigo-50 border border-indigo-100 rounded-lg">
          <RotateCcw size={14} className="text-indigo-600 shrink-0" />
          <p className="text-xs text-indigo-700 font-medium">
            Elige los días, las franjas horarias y la periodicidad.
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">Días de la semana</label>
          <div className="flex flex-wrap gap-1.5">
            {DAY_OPTIONS.map(day => (
              <button key={day.value} type="button" onClick={() => toggleDay(day.value)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                  diasSemana.includes(day.value)
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                )}>
                {day.label}
              </button>
            ))}
          </div>
        </div>

        {diasSemana.length > 0 && (
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">
              Franjas horarias
              <span className="text-slate-400 font-normal ml-1">(Puedes seleccionar varias)</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {allSlots.length > 0
                ? allSlots.map((slot, i) => (
                    <button key={slot.id} type="button" onClick={(e) => handleSlotClick(i, e)}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                        selectedSlots.includes(i)
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      )}>
                      {slot.start} – {slot.end}
                    </button>
                  ))
                : <p className="text-xs text-slate-400">No hay franjas disponibles los días seleccionados.</p>
              }
            </div>
            {selectedSlotObjects.length > 1 && (
              <p className="text-xs text-slate-500">{selectedSlotObjects.length} franjas seleccionadas</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">Desde</label>
            <input type="date" value={fechaInicio}
              onChange={e => setFechaInicio(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-700">Hasta</label>
            <input type="date" value={fechaFin}
              onChange={e => setFechaFin(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all" />
          </div>
        </div>

        <button type="button" role="switch" aria-checked={semanaAltas}
          onClick={() => setSemanaAltas(v => !v)}
          className="flex items-center justify-between w-full p-3 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer">
          <span className="text-sm font-medium text-slate-700">Cada dos semanas</span>
          <span className={cn("w-9 h-5 rounded-full relative transition-colors shrink-0", semanaAltas ? "bg-indigo-600" : "bg-slate-300")}>
            <span className={cn("absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all", semanaAltas ? "left-[18px]" : "left-0.5")}/>
          </span>
        </button>

        <div>
          <label htmlFor="titulo-recurrente" className="block text-sm font-medium text-slate-700 mb-1.5">
            Título <span className="text-red-500">*</span>
          </label>
          <input id="titulo-recurrente" value={tituloInput} onChange={e=>setTituloInput(e.target.value)}
            placeholder="Ej: Rondalla, Reunión, Taller..."
            required
            aria-required="true"
            aria-invalid={tituloInput.trim().length === 0 && tituloTouched}
            aria-describedby={tituloInput.trim().length === 0 && tituloTouched ? "titulo-recurrente-error" : undefined}
            className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
          {tituloInput.trim().length === 0 && tituloTouched && (
            <p id="titulo-recurrente-error" className="text-xs text-red-600 mt-1.5" role="alert">El título es obligatorio.</p>
          )}
        </div>

        {diasSemana.length > 0 && selectedSlotObjects.length > 0 && (
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 mb-1">
              <Calendar size={13} className="text-slate-400" />
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Resumen</span>
            </div>
            <div className="text-sm text-slate-700 space-y-0.5">
              <p>
                <span className="font-medium">{dayLabels.join(", ")}</span>
                <span className="text-slate-400 mx-1">·</span>
                {slotsLabel}
              </p>
              <p className="text-xs text-slate-400">
                {fechaInicio} → {fechaFin}
              </p>
              <p className="text-xs text-slate-400">
                {numDatesPerSlot} sesión{numDatesPerSlot !== 1 ? "es" : ""} · {selectedSlotObjects.length} franja{selectedSlotObjects.length !== 1 ? "s" : ""}
                <span className="text-slate-300 mx-1">·</span>
                {semanaAltas ? "Cada dos semanas" : "Cada semana"}
                <span className="text-slate-300 mx-1">·</span>
                {totalReservas} reserva{totalReservas !== 1 ? "s" : ""}
                {totalPrecio !== null && (
                  <> · Total: <span className="font-semibold text-slate-700">{totalPrecio.toFixed(2).replace(".", ",")} €</span></>
                )}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          <Btn variant="outline" onClick={onClose} className="flex-1 justify-center">Cancelar</Btn>
          <Btn variant="primary" disabled={pending} className="flex-1 justify-center" onClick={handleSubmit}>
            {pending ? "Enviando..." : "Solicitar reserva recurrente"}
          </Btn>
        </div>
      </div>
      )}
    </Modal>
  );
}
