import React, { useState } from "react";
import { nombrePueblo } from "@/config";
import { Search, Building2, Users, ArrowRight } from "lucide-react";
import { Space, AppUser } from "@/types";
import { Badge } from "@/components/ui/Badge";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { normalizeRoleName } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface UserSpacesPageProps {
  spaces: Space[];
  currentUser: AppUser;
  onViewCalendar: (s: Space) => void;
}

export function UserSpacesPage({ spaces, currentUser, onViewCalendar }: UserSpacesPageProps) {
  useDocumentTitle("Explorar espacios");
  const [q, setQ] = useState("");
  const accessible = spaces.filter(s =>
    s.allowedRoles.length === 0 || s.allowedRoles.some(r => currentUser.roles.some(userRole => normalizeRoleName(userRole) === normalizeRoleName(r)))
  );
  const filtered = accessible.filter(s=>s.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="p-4 sm:p-8">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Espacios disponibles</h1>
        <p className="text-slate-500 mt-1 text-sm">Explora y reserva los espacios de {nombrePueblo}.</p>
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
          <div key={space.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden hover:shadow-md transition-shadow">
            <div className="h-48 bg-slate-100 overflow-hidden">
              <img src={space.imageUrl} alt={space.name} className="w-full h-full object-cover"/>
            </div>
            <div className="p-5">
              <div className="flex items-start justify-between gap-2 mb-1">
                <h3 className="font-semibold text-slate-900 leading-snug">{space.name}</h3>
                {space.tipo === "fianza" ? <Badge color="purple">Fianza {space.price.toFixed(2).replace(".", ",")} €</Badge> : space.isFree ? <Badge color="blue">Gratis</Badge> : <Badge color="amber">{space.price.toFixed(2).replace(".", ",")} €</Badge>}
              </div>
              <ExpandableText text={space.description} className="mb-4" />
              <div className="flex items-center justify-between gap-2">
                {!!space.capacity && <div className="flex items-center gap-1.5 text-slate-500 text-xs shrink-0">
                  <Users size={12}/>
                  <span>Hasta {space.capacity} personas</span>
                </div>}
                <button onClick={()=>onViewCalendar(space)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-700 transition-colors cursor-pointer shrink-0">
                  {space.tipo === "fianza" ? "Apúntate" : "Ver disponibilidad"} <ArrowRight size={11}/>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {filtered.length===0 && (
        <div className="text-center py-16">
          <Building2 size={32} className="text-slate-200 mx-auto mb-3"/>
          <p className="text-slate-400">No se encontraron espacios.</p>
        </div>
      )}
    </div>
  );
}
