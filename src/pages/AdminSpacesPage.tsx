import React, { useState } from "react";
import { Search, Plus, Building2, Users, Calendar, Edit2, Trash2, Eye, EyeOff } from "lucide-react";
import { Space } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface AdminSpacesPageProps {
  spaces: Space[];
  onEdit: (s: Space) => void;
  onDelete: (id: string) => void;
  onViewCalendar: (s: Space) => void;
  onNew: () => void;
  onToggleOculto: (id: string, current: boolean) => Promise<{ error?: string }>;
}

export function AdminSpacesPage({ spaces, onEdit, onDelete, onViewCalendar, onNew, onToggleOculto }: AdminSpacesPageProps) {
  useDocumentTitle("Espacios");
  const [q, setQ] = useState("");
  const [confirmId, setConfirmId] = useState<string|null>(null);
  const [toggling, setToggling] = useState<string|null>(null);
  const filtered = spaces.filter(s=>s.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Espacios</h1>
          <p className="text-slate-500 mt-1 text-sm">{spaces.length} espacios configurados</p>
        </div>
        <Btn onClick={onNew}><Plus size={15}/> Añadir espacio</Btn>
      </div>
      <div className="mb-6">
        <div className="relative max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Buscar espacio..."
            className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filtered.map(space=>(
          <Card key={space.id} className="overflow-hidden hover:shadow-md transition-shadow">
            <div className="h-40 bg-slate-100 overflow-hidden">
              <img src={space.imageUrl} alt={space.name} className="w-full h-full object-cover"/>
            </div>
            <div className="p-5">
              <div className="flex items-start justify-between gap-2 mb-1">
                <h3 className="font-semibold text-slate-900 leading-snug">{space.name}</h3>
                {space.tipo === "fianza" ? <Badge color="purple">Fianza {space.price.toFixed(2).replace(".",",")} €</Badge> : space.isFree ? <Badge color="blue">Gratis</Badge> : <Badge color="amber">{space.price.toFixed(2).replace(".",",")} €</Badge>}
              </div>
              <ExpandableText text={space.description} className="mb-4" />
              <div className="grid grid-cols-2 gap-3 text-xs mb-4 pb-4 border-b border-slate-100">
                {space.tipo === "fianza" ? (
                  <div>
                    <p className="text-slate-400 mb-0.5">Importe de fianza</p>
                    <p className="font-medium text-slate-800">{space.price.toFixed(2).replace(".",",")} €</p>
                  </div>
                ) : (
                  <>
                    {!!space.capacity && <div>
                      <p className="text-slate-400 mb-0.5">Aforo</p>
                      <p className="font-medium text-slate-800 flex items-center gap-1"><Users size={11}/> {space.capacity} personas</p>
                    </div>}
                    <div>
                      <p className="text-slate-400 mb-0.5">Reservas/franja</p>
                      <p className="font-medium text-slate-800">{space.slotsPerTime} grupo{space.slotsPerTime>1?"s":""}</p>
                    </div>
                  </>
                )}
              </div>
              <div className="flex gap-2">
                <button onClick={()=>onViewCalendar(space)}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-700 transition-colors">
                  <Calendar size={12}/> Ver calendario
                </button>
                <button onClick={async () => { setToggling(space.id); await onToggleOculto(space.id, space.oculto); setToggling(null); }}
                  disabled={toggling===space.id}
                  className="p-2 border border-slate-200 rounded-lg text-slate-500 hover:bg-slate-50 transition-colors disabled:opacity-50"
                  title={space.oculto?"Mostrar a usuarios":"Ocultar a usuarios"}>
                  {space.oculto ? <EyeOff size={14}/> : <Eye size={14}/>}
                </button>
                <button onClick={()=>onEdit(space)}
                  className="p-2 border border-slate-200 rounded-lg text-slate-500 hover:bg-slate-50 transition-colors">
                  <Edit2 size={14}/>
                </button>
                <button onClick={()=>setConfirmId(space.id)}
                  className="p-2 border border-red-200 rounded-lg text-red-500 hover:bg-red-50 transition-colors">
                  <Trash2 size={14}/>
                </button>
              </div>
            </div>
          </Card>
        ))}
      </div>
      {filtered.length===0 && (
        <div className="text-center py-16">
          <Building2 size={32} className="text-slate-200 mx-auto mb-3"/>
          <p className="text-slate-400">No se encontraron espacios{q&&` para "${q}"`}.</p>
        </div>
      )}
      {confirmId && (
        <Modal title="Eliminar espacio" onClose={()=>setConfirmId(null)}>
          <p className="text-slate-600 mb-5">¿Eliminar este espacio? Esta acción no se puede deshacer y se perderán todos sus datos.</p>
          <div className="flex gap-3 justify-end">
            <Btn variant="outline" onClick={()=>setConfirmId(null)}>Cancelar</Btn>
            <Btn variant="danger" onClick={()=>{onDelete(confirmId);setConfirmId(null);}}>Eliminar espacio</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
