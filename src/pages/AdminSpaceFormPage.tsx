import React, { useState, useCallback } from "react";
import { ChevronLeft, Copy, AlertCircle } from "lucide-react";
import { Space, Role, DaySchedule } from "@/types";
import { DAYS } from "@/constants";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { Inp } from "@/components/ui/Inp";
import { ImageUploader } from "@/components/ui/ImageUploader";
import { ScheduleEditor } from "@/components/features/ScheduleEditor";
import { cn, uid } from "@/lib/utils";
import { uploadSpaceImage } from "@/lib/supabase/storage";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface AdminSpaceFormPageProps {
  space: Space | null;
  roles: Role[];
  onSave: (s: Space) => Promise<{ error?: string }>;
  onCancel: () => void;
}

export function AdminSpaceFormPage({ space, roles, onSave, onCancel }: AdminSpaceFormPageProps) {
  useDocumentTitle(space ? "Editar espacio" : "Nuevo espacio");
  const emptySchedule = () => Object.fromEntries(DAYS.map(d=>[d,{isOpen:false,slots:[]}])) as Record<string, DaySchedule>;
  const [name, setName] = useState(space?.name??"");
  const [desc, setDesc] = useState(space?.description??"");
  const [cap, setCap] = useState(space?.capacity != null ? String(space.capacity) : "");
  const [spt, setSpt] = useState(String(space?.slotsPerTime??"1"));
  const [price, setPrice] = useState(String(space?.price ?? "0"));
  const [imgUrl, setImgUrl] = useState(space?.imageUrl??"");
  const [isFree, setIsFree] = useState(space?.isFree??false);
  const [tipo, setTipo] = useState<"normal"|"fianza">(space?.tipo ?? "normal");
  const [allowedRoles, setAllowedRoles] = useState<string[]>(space?.allowedRoles??[]);
  const [sched, setSched] = useState<Record<string,DaySchedule>>(
    space ? JSON.parse(JSON.stringify(space.schedule)) : emptySchedule()
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [imgUploading, setImgUploading] = useState(false);

  const handleUploadImage = useCallback(async (file: File): Promise<string | null> => {
    setUploadError("");
    setImgUploading(true);
    const tempId = uid();
    const url = await uploadSpaceImage(tempId, file);
    setImgUploading(false);
    if (!url) setUploadError("No se pudo subir la imagen. Verifica la conexión.");
    return url;
  }, []);

  const toggleRole = (name: string) => {
    setAllowedRoles(rs => rs.includes(name) ? rs.filter(r=>r!==name) : [...rs,name]);
  };

  const copyScheduleToAll = () => {
    const sourceDay = DAYS.find(d => sched[d]?.isOpen && sched[d].slots.length > 0);
    if (!sourceDay) return;
    const source = sched[sourceDay];
    const updated = { ...sched };
    for (const d of DAYS) {
      updated[d] = {
        isOpen: true,
        slots: source.slots.map(s => ({ ...s, id: uid() })),
      };
    }
    setSched(updated);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");

    if (!name.trim()) { setErr("El nombre del espacio es obligatorio."); return; }
    if (!desc.trim()) { setErr("La descripción es obligatoria."); return; }
    if (tipo === "normal" && cap && (Number(cap) < 0)) { setErr("El aforo debe ser al menos 0."); return; }
    if (tipo === "normal" && (!spt || Number(spt) <= 0)) { setErr("Las reservas simultáneas deben ser mayor a 0."); return; }
    const parsedPrice = Math.round(Number(price) * 100) / 100;
    if (tipo === "fianza" || !isFree) {
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        setErr(tipo === "fianza" ? "Introduce un importe de fianza válido mayor a 0." : "Introduce un precio válido mayor a 0.");
        return;
      }
    }

    setSaving(true);
    const finalImgUrl = imgUrl || "";
    const result = await onSave({
      id:space?.id??"", name, description:desc,
      capacity: tipo === "fianza" ? null : Number(cap), slotsPerTime: tipo === "fianza" ? 1 : Number(spt),
      price: isFree ? 0 : parsedPrice,
      imageUrl: finalImgUrl,
      schedule:sched, isFree, tipo, allowedRoles, oculto: space?.oculto ?? false, activo: space?.activo ?? true,
      // 017: marca leída al abrir el formulario; guardar_espacio la
      // compara con espacios.updated_at para avisar de ediciones simultáneas.
      updatedAt: space?.updatedAt ?? null,
    });
    setSaving(false);

    if (result.error) {
      setErr(result.error);
    }
  };

  return (
    <div className="p-4 sm:p-8 max-w-3xl">
      <div className="flex items-center gap-4 mb-8">
        <button onClick={onCancel} className="p-2 rounded-lg hover:bg-slate-100 transition-colors shrink-0">
          <ChevronLeft size={18} className="text-slate-600"/>
        </button>
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{space?"Editar espacio":"Nuevo espacio"}</h1>
          <p className="text-slate-500 mt-0.5 text-sm">Configura los datos y horarios del espacio.</p>
        </div>
      </div>
      <form onSubmit={submit} className="space-y-6">
        <Card className="p-6">
          <h2 className="font-semibold text-slate-800 mb-4">Información básica</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Inp label="Nombre del espacio" value={name} onChange={setName} placeholder="Sala de Reuniones A" required className="md:col-span-2"/>
            <div className="md:col-span-2 space-y-1.5">
              <label className="block text-sm font-medium text-slate-700">Descripción<span className="text-red-500 ml-0.5">*</span></label>
              <textarea value={desc} onChange={e=>setDesc(e.target.value)} rows={3}
                placeholder="Describe el espacio y su equipamiento..."
                className="w-full px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none"/>
            </div>
            {tipo === "normal" && (
              <Inp label="Aforo máximo (personas) (opcional)" type="number" value={cap} onChange={setCap}/>
            )}
            {tipo === "normal" && (
              <Inp label="Reservas simultáneas por franja" type="number" value={spt} onChange={setSpt} required/>
            )}
            {!isFree && (
              <Inp
                label={tipo === "fianza" ? "Importe de la fianza (€)" : "Precio por reserva (€)"}
                type="number"
                value={price}
                onChange={setPrice}
                required
                min="0.01"
                step="0.01"
              />
            )}
            <div className="md:col-span-2">
              <ImageUploader value={imgUrl} onChange={setImgUrl} onUpload={handleUploadImage} uploading={imgUploading} error={uploadError}/>
            </div>
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="font-semibold text-slate-800 mb-1">Tipo de espacio</h2>
          <p className="text-xs text-slate-400 mb-4">Indica cómo se reserva este espacio: gratis, de pago o con fianza gestionada en el Ayuntamiento.</p>
          {(() => {
            const mode = tipo === "fianza" ? "fianza" : isFree ? "gratuito" : "pago";
            const select = (m: "gratuito" | "pago" | "fianza") => {
              if (m === "fianza") { setTipo("fianza"); setIsFree(false); }
              else { setTipo("normal"); setIsFree(m === "gratuito"); }
            };
            const opts = [
              { key: "gratuito" as const, label: "Gratuito", desc: "Reserva directa, sin pasarela" },
              { key: "pago" as const, label: "De pago", desc: "Pasa por el proceso de pago" },
              { key: "fianza" as const, label: "Fianza", desc: "Devolución de fianza en el Ayuntamiento" },
            ];
            return (
              <div className="flex flex-col sm:flex-row gap-3">
                {opts.map(o => {
                  const active = mode === o.key;
                  const accent = o.key === "fianza" ? "border-violet-500 bg-violet-50" : o.key === "pago" ? "border-slate-900 bg-slate-50" : "border-blue-500 bg-blue-50";
                  const dot = o.key === "fianza" ? "border-violet-500 bg-violet-500" : o.key === "pago" ? "border-slate-900 bg-slate-900" : "border-blue-500 bg-blue-500";
                  return (
                    <button key={o.key} type="button" onClick={() => select(o.key)}
                      className={cn("flex-1 flex items-center gap-3 px-4 py-3.5 rounded-xl border-2 text-left transition-all",
                        active ? accent : "border-slate-200 hover:border-slate-300")}>
                      <div className={cn("w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0", active ? dot : "border-slate-300")}>
                        {active && <div className={cn("w-2 h-2 rounded-full", dot.split(" ")[1])}/>}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{o.label}</p>
                        <p className="text-xs text-slate-500">{o.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </Card>

        {tipo !== "fianza" && (
        <Card className="p-6">
          <h2 className="font-semibold text-slate-800 mb-1">Abierto para</h2>
          <p className="text-xs text-slate-400 mb-4">Elige qué roles pueden reservar este espacio. Deja vacío para abrirlo a todos.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={()=>setAllowedRoles([])}
              className={cn("px-3 py-1.5 rounded-full text-xs font-semibold border transition-all",
                allowedRoles.length===0
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-300 hover:border-slate-400")}>
              Cualquier usuario
            </button>
            {roles.map(role=>(
              <button key={role.id} type="button" onClick={()=>toggleRole(role.name)}
                className={cn("px-3 py-1.5 rounded-full text-xs font-semibold border transition-all",
                  allowedRoles.includes(role.name)
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-slate-600 border-slate-300 hover:border-slate-400")}>
                {role.name}
              </button>
            ))}
          </div>
        </Card>
        )}

        <Card className="p-6">
          <div className="flex items-center justify-between mb-1">
            <h2 className="font-semibold text-slate-800">Horario de apertura</h2>
            <button type="button" onClick={copyScheduleToAll}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors">
              <Copy size={12}/> Copiar a todos los días
            </button>
          </div>
          <p className="text-xs text-slate-400 mb-5">Define las franjas horarias disponibles para cada día. Pulsa "Copiar a todos los días" para aplicar el primer horario configurado a toda la semana.</p>
          <ScheduleEditor schedule={sched} onChange={setSched}/>
        </Card>
        {err && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">
            <AlertCircle size={16} className="shrink-0"/>
            {err}
          </div>
        )}
        <div className="flex flex-wrap gap-3 pb-8">
          <Btn type="submit" variant="primary" size="lg" disabled={saving}>
            {saving ? "Guardando..." : (space ? "Guardar cambios" : "Crear espacio")}
          </Btn>
          <Btn type="button" variant="outline" size="lg" onClick={onCancel} disabled={saving}>Cancelar</Btn>
        </div>
      </form>
    </div>
  );
}
