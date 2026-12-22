import React, { useState } from "react";
import { codigoPostal, nombrePueblo } from "@/config";
import { Search, Plus, Shield, Tag, Ban, Unlock, MapPin, Phone, Trash2, AlertCircle, Check, X } from "lucide-react";
import { AppUser, Role } from "@/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Modal } from "@/components/ui/Modal";
import { cn, normalizeRoleName, isSystemRole } from "@/lib/utils";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

interface AdminUsersPageProps {
  users: AppUser[];
  roles: Role[];
  onBan: (id: string) => void;
  onUnban: (id: string) => void;
  onUpdateRoles: (userId: string, roles: string[]) => void;
  onAddRole: (name: string) => void;
  onDeleteRole: (id: string) => void;
  onUpdateCancelaciones: (userId: string, max: number) => Promise<void>;
}

export function AdminUsersPage({ users, roles, onBan, onUnban, onUpdateRoles, onAddRole, onDeleteRole, onUpdateCancelaciones }: AdminUsersPageProps) {
  useDocumentTitle("Usuarios");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all"|"pueblo">("all");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [confirmId, setConfirmId] = useState<string|null>(null);
  const [roleUserId, setRoleUserId] = useState<string|null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [editRoleNames, setEditRoleNames] = useState<string[]>([]);
  const [deleteRoleId, setDeleteRoleId] = useState<string|null>(null);
  const [cancUserId, setCancUserId] = useState<string|null>(null);
  const [cancInput, setCancInput] = useState("3");
  const filtered = users.filter(u=>{
    const matchQ = u.name.toLowerCase().includes(q.toLowerCase())||u.email.toLowerCase().includes(q.toLowerCase());
    const matchFilter = filter==="all" || u.postalCode===codigoPostal;
    const matchRole = roleFilter==="all" || u.roles.some(r => normalizeRoleName(r) === normalizeRoleName(roleFilter));
    return matchQ && matchFilter && matchRole;
  });
  const roleUser = roleUserId ? users.find(u=>u.id===roleUserId) : null;

  const openRoleModal = (userId: string) => {
    const u = users.find(x=>x.id===userId);
    setEditRoleNames(u ? [...u.roles] : []);
    setRoleUserId(userId);
  };

  const toggleEditRole = (roleId: string) => {
    setEditRoleNames(names => names.some(name => normalizeRoleName(name) === normalizeRoleName(roleId))
      ? names.filter(name => normalizeRoleName(name) !== normalizeRoleName(roleId))
      : [...names, roleId]);
  };

  const confirmRoleUpdate = () => {
    if (roleUserId) onUpdateRoles(roleUserId, editRoleNames);
    setRoleUserId(null);
  };

  const MobileCard = ({ u }: { u: AppUser }) => (
    <Card key={u.id} className="p-3">
      <div className="flex items-center gap-2.5 mb-2">
        <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center shrink-0">
          <span className="text-xs font-bold text-slate-600">{u.name.charAt(0)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900 text-sm truncate">{u.name}</p>
          <p className="text-xs text-slate-500 truncate">{u.email}</p>
        </div>
        <Badge color={u.isBanned?"red":"green"}>{u.isBanned?"Baneado":"Activo"}</Badge>
      </div>
      <div className="flex gap-3 text-xs text-slate-600 mb-2">
        <span className="flex items-center gap-1"><MapPin size={11} className="text-slate-400"/>{u.postalCode||"—"}</span>
        <span className="flex items-center gap-1"><Phone size={11} className="text-slate-400"/>{u.phone||"—"}</span>
      </div>
      {u.roles.length>0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {u.roles.map(roleName=>{
            const r=roles.find(x=>normalizeRoleName(x.name)===normalizeRoleName(roleName));
            return <span key={roleName} className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-100 rounded-full text-[10px] font-semibold">{r?.name ?? roleName}</span>;
          })}
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5">
        <button onClick={()=>openRoleModal(u.id)}
          className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors">
          <Tag size={11}/> Roles
        </button>
        <button onClick={()=>{setCancUserId(u.id);setCancInput(String(u.cancMaxPorMes));}}
          className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors">
          <X size={11}/> Cancel.
        </button>
        {u.isBanned ? (
          <button onClick={()=>onUnban(u.id)}
            className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors">
            <Unlock size={11}/> Desbanear
          </button>
        ) : (
          <button onClick={()=>setConfirmId(u.id)}
            className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-colors">
            <Ban size={11}/> Banear
          </button>
        )}
      </div>
    </Card>
  );

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 bg-slate-50 px-4 sm:px-8 pt-4 sm:pt-8 pb-3 border-b border-slate-200/60">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Usuarios</h1>
            <p className="text-xs text-slate-500 mt-0.5">{filtered.length} usuarios</p>
          </div>
          <Btn variant="secondary" size="sm" onClick={()=>setRolesOpen(true)}
            aria-label="Abrir gestión de roles">
            <Shield size={14}/> Roles
          </Btn>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-0 max-w-xs">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true"/>
            <label htmlFor="user-search" className="sr-only">Buscar usuarios</label>
            <input id="user-search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Buscar por nombre o email..."
              className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
          </div>
          <div className="flex gap-1 bg-slate-100 rounded-lg p-0.5" role="radiogroup" aria-label="Filtrar por ubicación">
            {(["all","pueblo"] as const).map(f=>(
              <button key={f} onClick={()=>setFilter(f)} role="radio" aria-checked={filter===f}
                className={cn("px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all whitespace-nowrap",
                  filter===f?"bg-white text-slate-900 shadow-sm":"text-slate-500 hover:text-slate-700")}>
                {f==="all"?"Todos":nombrePueblo}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-2.5" role="tablist" aria-label="Filtrar por rol">
          <button onClick={()=>setRoleFilter("all")} role="tab" aria-selected={roleFilter==="all"}
            className={cn("px-2.5 py-1 rounded-full text-xs font-semibold border transition-all",
              roleFilter==="all"
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-500 border-slate-200 hover:border-slate-300")}>
            Todos
          </button>
          {roles.map(r=>(
            <button key={r.id} onClick={()=>setRoleFilter(normalizeRoleName(roleFilter)===normalizeRoleName(r.name)?"all":r.name)}
              role="tab" aria-selected={normalizeRoleName(roleFilter)===normalizeRoleName(r.name)}
              className={cn("px-2.5 py-1 rounded-full text-xs font-semibold border transition-all",
                normalizeRoleName(roleFilter)===normalizeRoleName(r.name)
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-slate-500 border-slate-200 hover:border-blue-300 hover:text-blue-600")}>
              {r.name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-3">
        <div className="hidden sm:block">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm" role="table" aria-label="Lista de usuarios">
              <thead>
                <tr className="bg-slate-50">
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Usuario</th>
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Email</th>
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">C. Postal</th>
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Teléfono</th>
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Roles</th>
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Cancel.</th>
                  <th scope="col" className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Estado</th>
                  <th scope="col" className="text-right px-3 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(u=>(
                  <tr key={u.id} className="border-t border-slate-100 hover:bg-slate-50/60 transition-colors">
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 bg-slate-100 rounded-full flex items-center justify-center shrink-0">
                          <span className="text-xs font-bold text-slate-600">{u.name.charAt(0)}</span>
                        </div>
                        <span className="font-medium text-slate-900 text-sm whitespace-nowrap">{u.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-500 text-xs max-w-[160px] truncate">{u.email}</td>
                    <td className="px-3 py-3 text-slate-600 text-xs whitespace-nowrap">{u.postalCode||"—"}</td>
                    <td className="px-3 py-3 text-slate-600 text-xs whitespace-nowrap">{u.phone||"—"}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1 max-w-[140px]">
                        {u.roles.map(roleName=>{
                          const r=roles.find(x=>normalizeRoleName(x.name)===normalizeRoleName(roleName));
                          return <span key={roleName} className="px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-100 rounded text-[10px] font-semibold whitespace-nowrap">{r?.name ?? roleName}</span>;
                        })}
                        {u.roles.length===0 && <span className="text-xs text-slate-300">—</span>}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap text-slate-600">{u.cancUsadasMes}/{u.cancMaxPorMes}</td>
                    <td className="px-3 py-3"><Badge color={u.isBanned?"red":"green"}>{u.isBanned?"Baneado":"Activo"}</Badge></td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5 justify-end">
                        <button onClick={()=>openRoleModal(u.id)}
                          className="px-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors whitespace-nowrap"
                          aria-label={`Editar roles de ${u.name}`}>
                          <Tag size={11} className="inline mr-1"/>Roles
                        </button>
                        <button onClick={()=>{setCancUserId(u.id);setCancInput(String(u.cancMaxPorMes));}}
                          className="px-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 transition-colors whitespace-nowrap"
                          aria-label={`Cancelaciones de ${u.name}`}>
                          <X size={11} className="inline mr-1"/>Cancel.
                        </button>
                        {u.isBanned ? (
                          <button onClick={()=>onUnban(u.id)}
                            className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                            aria-label={`Desbanear a ${u.name}`}>
                            <Unlock size={12} className="inline mr-1"/>Desbanear
                          </button>
                        ) : (
                          <button onClick={()=>setConfirmId(u.id)}
                            className="px-2.5 py-1.5 text-xs font-medium border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap"
                            aria-label={`Banear a ${u.name}`}>
                            <Ban size={12} className="inline mr-1"/>Banear
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length===0 && (
                  <tr><td colSpan={8} className="px-3 py-12 text-center text-slate-400 text-sm">No se encontraron usuarios.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="sm:hidden space-y-2.5">
          {filtered.length===0
            ? <Card className="p-8 text-center"><p className="text-slate-400 text-sm">No se encontraron usuarios.</p></Card>
            : filtered.map(u=><MobileCard key={u.id} u={u}/>)
          }
        </div>
      </div>

      {confirmId && (
        <Modal title="Banear usuario" onClose={()=>setConfirmId(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl">
              <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true"/>
              <p className="text-sm text-amber-800">
                El usuario recibirá un error <strong>403 Acceso denegado</strong> la próxima vez que intente iniciar sesión. Esta acción es reversible.
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              <Btn variant="outline" onClick={()=>setConfirmId(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={()=>{onBan(confirmId);setConfirmId(null);}}><Ban size={14}/> Banear</Btn>
            </div>
          </div>
        </Modal>
      )}

      {rolesOpen && (
        <Modal title="Gestión de roles" onClose={()=>setRolesOpen(false)}>
          <div className="space-y-4">
            <p className="text-sm text-slate-500">Crea o elimina roles. Los cambios afectan a todos los usuarios.</p>
            <div className="flex gap-2">
              <input
                value={newRoleName}
                onChange={e=>setNewRoleName(e.target.value)}
                onKeyDown={e=>{if(e.key==="Enter"&&newRoleName.trim()){onAddRole(newRoleName.trim());setNewRoleName("");}}}
                placeholder="Nombre del nuevo rol..."
                aria-label="Nombre del nuevo rol"
                className="flex-1 min-w-0 px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"/>
              <button
                onClick={()=>{if(newRoleName.trim()){onAddRole(newRoleName.trim());setNewRoleName("");}}}
                disabled={!newRoleName.trim()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0">
                <Plus size={14}/> Crear
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto -mx-1">
              {roles.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">No hay roles definidos.</p>
              ) : (
                <ul className="space-y-0.5" role="list" aria-label="Roles existentes">
                  {roles.map(r=>(
                    <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg hover:bg-slate-50 group transition-colors">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Shield size={14} className="text-slate-400 shrink-0"/>
                        <span className="text-sm text-slate-700 font-medium">{r.name}</span>
                      </div>
                      {isSystemRole(r.name) ? (
                        <span className="text-[10px] text-slate-300 font-medium px-1">Sistema</span>
                      ) : (
                        <button onClick={()=>setDeleteRoleId(r.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all"
                          aria-label={`Eliminar rol ${r.name}`}>
                          <Trash2 size={13}/>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      )}

      {deleteRoleId && (
        <Modal title="Eliminar rol" onClose={()=>setDeleteRoleId(null)}>
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl">
              <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true"/>
              <p className="text-sm text-red-800">
                ¿Estás seguro de que quieres eliminar el rol <strong>{roles.find(r=>r.id===deleteRoleId)?.name}</strong>? Los usuarios que lo tengan asignado lo perderán.
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              <Btn variant="outline" onClick={()=>setDeleteRoleId(null)}>Cancelar</Btn>
              <Btn variant="danger" onClick={()=>{onDeleteRole(deleteRoleId);setDeleteRoleId(null);}}><Trash2 size={14}/> Eliminar</Btn>
            </div>
          </div>
        </Modal>
      )}

      {roleUser && (
        <Modal title={`Roles — ${roleUser.name}`} onClose={()=>setRoleUserId(null)}>
          <p className="text-sm text-slate-500 mb-4">Selecciona los roles de este usuario:</p>
          <div className="flex flex-wrap gap-2 mb-6">
            {roles.map(role=>{
              const selected = editRoleNames.some(name => normalizeRoleName(name) === normalizeRoleName(role.name));
              return (
                <button key={role.id} type="button"
                  onClick={()=>toggleEditRole(role.name)}
                  className={cn("flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all",
                    selected
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-white text-slate-600 border-slate-300 hover:border-blue-400")}
                  aria-pressed={selected}>
                  {selected && <Check size={12}/>}
                  {role.name}
                </button>
              );
            })}
          </div>
          <div className="flex gap-3">
            <Btn variant="outline" onClick={()=>setRoleUserId(null)} className="flex-1 justify-center">Cancelar</Btn>
            <Btn variant="primary" onClick={confirmRoleUpdate} className="flex-1 justify-center">Guardar</Btn>
          </div>
        </Modal>
      )}

      {cancUserId && (
        <Modal title="Cancelaciones por mes" onClose={()=>setCancUserId(null)}>
          {(() => {
            const u = users.find(x => x.id === cancUserId);
            if (!u) return null;
            return (
              <div className="space-y-5">
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl">
                  <p className="text-sm text-blue-800 mb-1">
                    Límite actual: <strong>{u.cancMaxPorMes}</strong> cancelaciones/mes
                  </p>
                  <p className="text-sm text-blue-800">
                    Usadas este mes: <strong>{u.cancUsadasMes}</strong>
                  </p>
                </div>
                <div>
                  <label htmlFor="canc-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Nuevo límite de cancelaciones por mes
                  </label>
                  <div className="flex gap-3 items-center">
                    <input
                      id="canc-input"
                      type="number"
                      min="0"
                      max="99"
                      value={cancInput}
                      onChange={e => setCancInput(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") { onUpdateCancelaciones(u.id, parseInt(cancInput) || 0); setCancUserId(null); } }}
                      className="w-24 px-3 py-2.5 border border-slate-200 rounded-lg text-sm bg-white text-center focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      aria-describedby="canc-desc"
                    />
                    <span id="canc-desc" className="text-sm text-slate-500">cancelaciones/mes</span>
                  </div>
                </div>
                <div className="flex gap-3">
                  <Btn variant="outline" onClick={()=>setCancUserId(null)} className="flex-1 justify-center">Cancelar</Btn>
                  <Btn variant="primary" onClick={() => { onUpdateCancelaciones(u.id, parseInt(cancInput) || 0); setCancUserId(null); }} className="flex-1 justify-center">Guardar</Btn>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
}
