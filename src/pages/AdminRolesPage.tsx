import React, { useState } from "react";
import { Plus, Shield, Trash2 } from "lucide-react";
import { Role } from "@/types";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { cn, isSystemRole } from "@/lib/utils";

interface AdminRolesPageProps {
  roles: Role[];
  onAdd: (name: string) => void;
  onDelete: (id: string) => void;
}

export function AdminRolesPage({ roles, onAdd, onDelete }: AdminRolesPageProps) {
  const [newName, setNewName] = useState("");
  const [confirmId, setConfirmId] = useState<string|null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onAdd(newName.trim()); setNewName("");
  };

  return (
    <div className="p-4 sm:p-8 max-w-2xl">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Gestión de roles</h1>
        <p className="text-slate-500 mt-1 text-sm">Crea roles personalizados y asígnalos a los usuarios desde el listado de usuarios.</p>
      </div>

      <Card className="p-5 mb-6">
        <h2 className="font-semibold text-slate-800 mb-3 text-sm">Nuevo rol</h2>
        <form onSubmit={submit} className="flex gap-2">
          <input value={newName} onChange={e=>setNewName(e.target.value)} placeholder="Nombre del rol (ej. Fisio)"
            className="flex-1 px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all min-w-0"/>
          <Btn type="submit" variant="primary" size="md" disabled={!newName.trim()}>
            <Plus size={15}/> <span className="hidden sm:inline">Crear</span>
          </Btn>
        </form>
      </Card>

      <Card className="overflow-hidden">
        {roles.length===0 ? (
          <div className="p-10 text-center">
            <Shield size={28} className="text-slate-200 mx-auto mb-2"/>
            <p className="text-slate-400 text-sm">No hay roles creados.</p>
          </div>
        ) : roles.map((role, i)=>(
          <div key={role.id} className={cn("flex items-center justify-between px-5 py-4",
            i<roles.length-1 && "border-b border-slate-50")}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center shrink-0">
                <Shield size={14} className="text-slate-500"/>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 truncate">{role.name}</p>
                {isSystemRole(role.name) && (
                  <p className="text-xs text-slate-400">Rol del sistema, no eliminable</p>
                )}
              </div>
            </div>
            {!isSystemRole(role.name) && (
              <button onClick={()=>setConfirmId(role.id)}
                className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors shrink-0">
                <Trash2 size={14}/>
              </button>
            )}
          </div>
        ))}
      </Card>

      {confirmId && (
        <Modal title="Eliminar rol" onClose={()=>setConfirmId(null)}>
          <p className="text-slate-600 mb-5">¿Eliminar este rol? Los usuarios que lo tengan asignado lo perderán.</p>
          <div className="flex gap-3 justify-end">
            <Btn variant="outline" onClick={()=>setConfirmId(null)}>Cancelar</Btn>
            <Btn variant="danger" onClick={()=>{onDelete(confirmId);setConfirmId(null);}}>Eliminar rol</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
