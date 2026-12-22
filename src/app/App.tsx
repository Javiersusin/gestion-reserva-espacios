import { useState, useEffect, useCallback, useRef } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { Page, Space, Booking } from "@/types";
import { supabase } from "@/lib/supabase/client";
import { fmt, getWeekDates } from "@/lib/utils";

import { useAuth } from "@/lib/supabase/useAuth";
import { useSpaces } from "@/lib/supabase/useSpaces";
import { useBookings } from "@/lib/supabase/useBookings";
import { useRecurringBookings } from "@/lib/supabase/useRecurringBookings";
import { useRoles } from "@/lib/supabase/useRoles";
import { useUsers } from "@/lib/supabase/useUsers";

import { AppShell } from "@/components/layout/AppShell";
import { LoginPage } from "@/pages/LoginPage";
import { RegisterPage } from "@/pages/RegisterPage";
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/ResetPasswordPage";
import { Error403Page } from "@/pages/Error403Page";
import { Error404Page } from "@/pages/Error404Page";
import { AdminDashboardPage } from "@/pages/AdminDashboardPage";
import { AdminSpacesPage } from "@/pages/AdminSpacesPage";
import { AdminSpaceFormPage } from "@/pages/AdminSpaceFormPage";
import { AdminSpaceCalendarPage } from "@/pages/AdminSpaceCalendarPage";
import { AdminSolicitudesPage } from "@/pages/AdminSolicitudesPage";
import { AdminUsersPage } from "@/pages/AdminUsersPage";
import { UserSpacesPage } from "@/pages/UserSpacesPage";
import { UserSpaceCalendarPage } from "@/pages/UserSpaceCalendarPage";
import { UserBookingConfirmPage } from "@/pages/UserBookingConfirmPage";
import { UserMyBookingsPage } from "@/pages/UserMyBookingsPage";
import { UserProfilePage } from "@/pages/UserProfilePage";

const PAGE_TO_PATH: Record<Page, string> = {
  "login": "/login",
  "register": "/register",
  "forgot-password": "/forgot-password",
  "reset-password": "/reset-password",
  "error-403": "/error-403",
  "admin-dashboard": "/admin-dashboard",
  "admin-spaces": "/admin-spaces",
  "admin-space-form": "/admin-space-form",
  "admin-space-calendar": "/admin-space-calendar",
  "admin-solicitudes": "/admin-solicitudes",
  "admin-users": "/admin-users",
  "admin-roles": "/admin-users",
  "user-spaces": "/user-spaces",
  "user-space-calendar": "/user-space-calendar",
  "user-booking-confirm": "/user-booking-confirm",
  "user-my-bookings": "/user-my-bookings",
  "user-profile": "/user-profile",
};

const PATH_TO_PAGE: Record<string, Page> = Object.fromEntries(
  Object.entries(PAGE_TO_PATH).map(([page, path]) => [path, page as Page])
);

function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

function AppRoutes() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentPage: Page = location.pathname === "/admin-users"
    ? "admin-users" as Page
    : PATH_TO_PAGE[location.pathname]
      || (location.pathname.startsWith("/admin-") ? "admin-dashboard" as Page
        : location.pathname.startsWith("/user-") ? "user-spaces" as Page
        : "login");

  const { currentUser, loading: authLoading, login: authLogin, register: authRegister, logout: authLogout, updateUser: authUpdateUser, banUser: authBanUser, unbanUser: authUnbanUser, isPasswordRecovery, clearPasswordRecovery, refreshUser } = useAuth();
  const { spaces, bloqueos, loading: spacesLoading, saveSpace, deleteSpace, toggleOculto, addBloqueo, removeBloqueo, refresh: refreshSpaces } = useSpaces(!authLoading);
  // El calendario pide sólo la semana visible; Solicitudes sólo las
  // pendientes; "Mis reservas" pide el historial paginado. Cada consulta es
  // pequeña aunque la tabla crezca (antes se traía entera la tabla).
  const [weekOffset, setWeekOffset] = useState(0);
  const weekDates = getWeekDates(weekOffset);
  const weekStart = fmt(weekDates[0]);
  const weekEnd = fmt(weekDates[6]);
  const todayStr = fmt(new Date());
  const yesterdayStr = fmt(new Date(Date.now() - 86_400_000));

  const { bookings, loading: bookingsLoading, createBooking, createAdminBooking, confirmBooking, deleteBooking, updateTitulo, refresh: refreshBookings } = useBookings(!authLoading, {
    fechaDesde: weekStart,
    fechaHasta: weekEnd,
    estados: ["confirmada", "pendiente"],
    usuarioId: currentUser?.role === "admin" ? null : currentUser?.id,
    pageSize: 500,
    order: "asc",
  });
  const {
    bookings: pendingBookings, loading: pendingLoading,
    confirmFreeBooking: confirmFreeBookingRaw, rejectFreeBooking: rejectFreeBookingRaw,
    confirmPaidBooking: confirmPaidBookingRaw, rejectPaidBooking: rejectPaidBookingRaw,
    updateTitulo: updateTituloPending, refresh: refreshPending,
  } = useBookings(!authLoading && currentUser?.role === "admin", {
    estados: ["pendiente"],
    pageSize: 500,
  });
  const {
    bookings: myBookings, loading: myBookingsLoading,
    cancelBooking: cancelMyBooking, refresh: refreshMyBookings,
  } = useBookings(!authLoading && !!currentUser && currentUser.role !== "admin", {
    usuarioId: currentUser?.id ?? null,
    fechaDesde: todayStr,
    estados: ["confirmada", "pendiente", "cancelada"],
    pageSize: 300,
    order: "asc",
  });
  const {
    bookings: myHistory, loading: myHistoryLoading, hasMore: historyHasMore,
    loadMore: loadMoreHistory, refresh: refreshMyHistory,
  } = useBookings(!authLoading && !!currentUser && currentUser.role !== "admin", {
    usuarioId: currentUser?.id ?? null,
    fechaHasta: yesterdayStr,
    pageSize: 20,
    order: "desc",
  });
  const { recurringBookings, loading: recurringLoading, createRecurringBooking, createRecurringBookingsMulti, confirmRecurring, rejectRecurring, cancelRecurringGroup, refresh: refreshRecurring } = useRecurringBookings(!authLoading, currentUser?.id);
  const { roles, loading: rolesLoading, addRole, deleteRole, updateUserRoles, refresh: refreshRoles } = useRoles(!authLoading);
  const { users, loading: usersLoading, refresh: refreshUsers } = useUsers(!authLoading && currentUser?.role === "admin");

  const [focusSpace, setFocusSpaceState] = useState<Space | null>(null);
  const [lastBooking, setLastBooking] = useState<Booking | null>(null);
  const [adminDate, setAdminDate] = useState<string | null>(null);

  const setFocusSpace = useCallback((s: Space | null) => {
    setFocusSpaceState(s);
    if (s) {
      const params = new URLSearchParams(location.search);
      params.set("space", s.id);
      navigate(`${location.pathname}?${params.toString()}`, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  // Restore focusSpace from URL when spaces load
  useEffect(() => {
    if (spaces.length === 0) return;
    const spaceId = new URLSearchParams(location.search).get("space");
    if (!spaceId || focusSpace) return;
    const found = spaces.find(s => s.id === spaceId);
    if (found) setFocusSpaceState(found);
  }, [spaces, location.search]);

  const pendingSolicitudes = pendingBookings.filter(
    b => b.status === "pending" && (b.isFree || (!b.isFree && b.paymentStatus !== "paid"))
  ).length + new Set(
    recurringBookings.filter(r => r.estado === "pendiente").map(r => r.grupoId || r.id)
  ).size;

  // Tras aceptar/rechazar hay que refrescar tanto la lista de solicitudes
  // como la semana del calendario (son consultas distintas). Se agrupan en
  // un solo refresco para que las acciones en lote no disparen una consulta
  // por reserva.
  const refreshTimer = useRef<number | null>(null);
  useEffect(() => () => { if (refreshTimer.current) window.clearTimeout(refreshTimer.current); }, []);
  const scheduleBookingsRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => { refreshBookings(); refreshPending(); }, 300);
  }, [refreshBookings, refreshPending]);
  const withBookingsRefresh = (fn: (id: string) => Promise<{ error?: string }>) => async (id: string) => {
    const r = await fn(id);
    if (!r.error) scheduleBookingsRefresh();
    return r;
  };
  const confirmFreeBooking = withBookingsRefresh(confirmFreeBookingRaw);
  const rejectFreeBooking = withBookingsRefresh(rejectFreeBookingRaw);
  const confirmPaidBooking = withBookingsRefresh(confirmPaidBookingRaw);
  const rejectPaidBooking = withBookingsRefresh(rejectPaidBookingRaw);

  const [numeroBizum, setNumeroBizum] = useState("");
  const [nombreCuenta, setNombreCuenta] = useState("");
  const [iban, setIban] = useState("");

  const [diasAntelacion, setDiasAntelacion] = useState(0);

  const fetchConfig = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.from("configuracion").select("clave,valor").in("clave", ["numero_bizum","nombre_cuenta","iban","dias_antelacion"]);
    if (!data) return;
    for (const row of data) {
      if (row.clave === "numero_bizum") setNumeroBizum(row.valor);
      else if (row.clave === "nombre_cuenta") setNombreCuenta(row.valor);
      else if (row.clave === "iban") setIban(row.valor);
      else if (row.clave === "dias_antelacion") setDiasAntelacion(parseInt(row.valor) || 0);
    }
  }, []);

  // Cargar la configuración cuando el usuario ya está autenticado (la tabla
  // configuracion exige sesión). Sin esto, la consulta se lanza al montar la App,
  // antes del login, y los días de antelación/aviso nunca aparecen sin recargar.
  useEffect(() => {
    if (!authLoading && currentUser) fetchConfig();
  }, [authLoading, currentUser, fetchConfig]);

  const handleUpdatePagos = async (params: { numeroBizum?: string; nombreCuenta?: string; iban?: string; diasAntelacion?: string }) => {
    if (!supabase) return;
    const updates = [];
    if (params.numeroBizum !== undefined) updates.push({ clave: "numero_bizum", valor: params.numeroBizum });
    if (params.nombreCuenta !== undefined) updates.push({ clave: "nombre_cuenta", valor: params.nombreCuenta });
    if (params.iban !== undefined) updates.push({ clave: "iban", valor: params.iban });
    if (params.diasAntelacion !== undefined) updates.push({ clave: "dias_antelacion", valor: params.diasAntelacion });
    if (updates.length === 0) return;
    const { error } = await supabase.from("configuracion").upsert(updates, { onConflict: "clave" });
    if (!error) {
      if (params.numeroBizum !== undefined) setNumeroBizum(params.numeroBizum);
      if (params.nombreCuenta !== undefined) setNombreCuenta(params.nombreCuenta);
      if (params.iban !== undefined) setIban(params.iban);
      if (params.diasAntelacion !== undefined) setDiasAntelacion(parseInt(params.diasAntelacion) || 0);
    }
  };

  const nav = (p: Page) => navigate(PAGE_TO_PATH[p]);

  useEffect(() => {
    if (isPasswordRecovery) {
      nav("reset-password");
      clearPasswordRecovery();
    }
  }, [isPasswordRecovery]);

  const login = async (email: string, password: string): Promise<{ error?: string }> => {
    const result = await authLogin(email, password);
    if (result.error === "banned") return { error: "Tu cuenta ha sido suspendida por un administrador." };
    if (result.error === "privacy_not_accepted") return { error: "Debes aceptar la Política de Privacidad para iniciar sesión. Contacta con un administrador." };
    if (result.error) { alert(result.error); return {}; }
    if (result.user) {
      await refreshSpaces();
      await refreshRecurring();
      refreshBookings();
      refreshPending();
      refreshMyBookings();
      refreshMyHistory();
      refreshUsers();
      refreshRoles();
      nav(result.user.role === "admin" ? "admin-dashboard" : "user-spaces");
    }
    return {};
  };

  const logout = async () => { await authLogout(); nav("login"); };

  const register = async (name: string, email: string, password: string, postalCode: string, phone: string) => {
    const result = await authRegister(name, email, password, postalCode, phone);
    if (result.needsConfirmation || result.user) return result;
    if (result.error) alert(result.error);
    return result;
  };

  const handleSaveSpace = async (s: Space) => { const result = await saveSpace(s); if (!result.error) nav("admin-spaces"); return result; };
  const handleDeleteSpace = async (id: string) => { await deleteSpace(id); await refreshSpaces(); };
  const handleBanUser = async (id: string) => { await authBanUser(id); await refreshUsers(); };
  const handleUnbanUser = async (id: string) => { await authUnbanUser(id); await refreshUsers(); };
  const handleConfirmRecurring = async (id: string) => {
    const r = await confirmRecurring(id);
    if (!r.error) { await refreshRecurring(); await refreshBookings(); refreshPending(); refreshSpaces(); }
    return r;
  };

  const handleRejectRecurring = async (id: string) => {
    const r = await rejectRecurring(id);
    if (!r.error) await refreshRecurring();
    return r;
  };

  const handleCancelRecurringGroup = async (grupoId: string) => {
    const r = await cancelRecurringGroup(grupoId);
    if (!r.error) {
      await refreshRecurring();
      await refreshBookings();
      refreshPending();
    }
    return r;
  };

  const handleEnterCalendar = useCallback(async () => {
    await refreshBookings();
    await refreshSpaces();
  }, [refreshBookings, refreshSpaces]);

  useEffect(() => {
    if (currentPage === "admin-solicitudes" && !authLoading && currentUser) {
      refreshRecurring();
      refreshPending();
    }
  }, [currentPage, authLoading, currentUser, refreshRecurring, refreshPending]);

  const handleAdminRecurring = async (params: {
    userId: string; diasSemana: number[];
    slots: { start: string; end: string }[];
    fechaInicio: string; fechaFin: string; titulo?: string; paymentStatus: "paid" | "pending";
    semanaAltas?: boolean;
  }): Promise<{ error?: string; confirmada?: boolean }> => {
    if (!focusSpace || !currentUser) return { error: "Sesión no válida" };

    if (params.slots.length === 1) {
      const result = await createRecurringBooking({
        spaceId: focusSpace.id,
        userId: params.userId,
        diasSemana: params.diasSemana,
        slotStart: params.slots[0].start,
        slotEnd: params.slots[0].end,
        fechaInicio: params.fechaInicio,
        fechaFin: params.fechaFin,
        titulo: params.titulo,
        estadoPago: params.paymentStatus,
        semanaAltas: params.semanaAltas,
      });
      if (!result.error) {
        await refreshRecurring();
        await refreshSpaces();
        if (result.confirmada) await refreshBookings();
        refreshPending();
      }
      return result.error ? { error: result.error } : { confirmada: result.confirmada };
    }

    const { error, created } = await createRecurringBookingsMulti({
      spaceId: focusSpace.id,
      userId: params.userId,
      diasSemana: params.diasSemana,
      slots: params.slots,
      fechaInicio: params.fechaInicio,
      fechaFin: params.fechaFin,
      titulo: params.titulo,
      estadoPago: params.paymentStatus,
      semanaAltas: params.semanaAltas,
    });
    if (!error) {
      await refreshRecurring();
      await refreshSpaces();
    }
    return error ? { error } : {};
  };

  const handleAddRole = async (name: string) => { await addRole(name); await refreshRoles(); };
  const handleDeleteRole = async (id: string) => { await deleteRole(id); await refreshRoles(); await refreshUsers(); await refreshSpaces(); };
  const handleUpdateRoles = async (userId: string, roleNames: string[]) => { await updateUserRoles(userId, roleNames); await refreshUsers(); };
  const handleUpdateCancelaciones = async (userId: string, max: number) => {
    if (!supabase) return;
    await supabase.from("perfiles").update({ canc_max_por_mes: max }).eq("id", userId);
    await refreshUsers();
  };

  const selectSlot = async (date: string, slotStart: string, slotEnd: string, titulo?: string) => {
    if (!focusSpace || !currentUser) return { error: undefined };

    const isFree = focusSpace.isFree;
    const { booking, error } = await createBooking({
      spaceId: focusSpace.id, userId: currentUser.id,
      date, slotStart, slotEnd, isFree, titulo,
    });
    if (error) return { error };
    setLastBooking(booking);
    nav("user-booking-confirm");
    return {};
  };

  const handleRecurringBooking = async (params: {
    diasSemana: number[];
    slots: { start: string; end: string }[];
    fechaInicio: string; fechaFin: string; titulo?: string;
    semanaAltas?: boolean;
  }) => {
    if (!focusSpace || !currentUser) return { error: "Sesión no válida" };

    const duplicate = recurringBookings.find(r =>
      r.spaceId === focusSpace.id &&
      r.userId === currentUser.id &&
      r.estado === "pendiente" &&
      params.slots.some(s => s.start === r.slotStart && s.end === r.slotEnd) &&
      r.fechaInicio <= params.fechaFin &&
      r.fechaFin >= params.fechaInicio &&
      r.diasSemana.some(d => params.diasSemana.includes(d)) &&
      (r.semanaAltas ?? false) === (params.semanaAltas ?? false)
    );
    if (duplicate) return { error: "Ya tienes una solicitud recurrente pendiente para esta franja horaria y fechas." };

    if (params.slots.length === 1) {
      return await createRecurringBooking({
        spaceId: focusSpace.id,
        userId: currentUser.id,
        diasSemana: params.diasSemana,
        slotStart: params.slots[0].start,
        slotEnd: params.slots[0].end,
        fechaInicio: params.fechaInicio,
        fechaFin: params.fechaFin,
        titulo: params.titulo,
        semanaAltas: params.semanaAltas,
      });
    }

    const { error } = await createRecurringBookingsMulti({
      spaceId: focusSpace.id,
      userId: currentUser.id,
      diasSemana: params.diasSemana,
      slots: params.slots,
      fechaInicio: params.fechaInicio,
      fechaFin: params.fechaFin,
      titulo: params.titulo,
      semanaAltas: params.semanaAltas,
    });
    return error ? { error } : {};
  };

  const handleUpdateUser = async (u: any) => { return await authUpdateUser(u); };

  function Spinner() {
    return <div className="flex items-center justify-center min-h-screen"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900"/></div>;
  }

  // Sólo bloquea la primera carga: al cambiar de semana se mantienen los
  // datos anteriores en pantalla hasta que llegan los nuevos.
  const pageLoading = spacesLoading || recurringLoading || (bookingsLoading && bookings.length === 0);

  const requireAuth = (children: React.ReactNode) => {
    if (authLoading) return <Spinner />;
    if (!currentUser) return <Navigate to="/login" replace />;
    return children;
  };

  const requireAdmin = (children: React.ReactNode) => {
    if (authLoading) return <Spinner />;
    if (!currentUser) return <Navigate to="/login" replace />;
    if (currentUser.role !== "admin") return <Navigate to="/user-spaces" replace />;
    return children;
  };

  return (
    <Routes>
      {/* Raíz: sin esta ruta caía en el "*" y salía el 404. */}
      <Route path="/" element={
        authLoading ? <Spinner />
          : !currentUser ? <Navigate to="/login" replace />
          : currentUser.isBanned ? <Navigate to="/error-403" replace />
          : <Navigate to={currentUser.role === "admin" ? "/admin-dashboard" : "/user-spaces"} replace />
      } />
      <Route path="/login" element={<LoginPage onLogin={login} navigate={nav} />} />
      <Route path="/register" element={<RegisterPage onRegister={register} navigate={nav} />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage navigate={nav} />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/error-403" element={
        currentUser?.isBanned
          ? <Error403Page onGoHome={logout} />
          : <Navigate to="/login" replace />
      } />

      <Route path="/admin-dashboard" element={
        requireAdmin(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <AdminDashboardPage bookings={bookings} spaces={spaces} selectedDate={adminDate} onSelectDate={setAdminDate}
              weekOffset={weekOffset} onWeekOffsetChange={setWeekOffset}
              onViewSpaceCalendar={s => { setFocusSpace(s); nav("admin-space-calendar"); }} onDeleteBooking={deleteBooking} onUpdateTitulo={updateTitulo} />
          </AppShell>
        )
      } />
      <Route path="/admin-spaces" element={
        requireAdmin(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <AdminSpacesPage spaces={spaces}
              onEdit={s => { setFocusSpace(s); nav("admin-space-form"); }}
              onDelete={handleDeleteSpace}
              onViewCalendar={s => { setFocusSpace(s); nav("admin-space-calendar"); }}
              onNew={() => { setFocusSpace(null); nav("admin-space-form"); }}
              onToggleOculto={toggleOculto} />
          </AppShell>
        )
      } />
      <Route path="/admin-space-form" element={
        requireAdmin(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <AdminSpaceFormPage space={focusSpace} roles={roles} onSave={handleSaveSpace} onCancel={() => nav("admin-spaces")} />
          </AppShell>
        )
      } />
      <Route path="/admin-space-calendar" element={
        requireAdmin(focusSpace
          ? <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <AdminSpaceCalendarPage space={focusSpace} bookings={bookings} users={users} bloqueos={bloqueos} weekOffset={weekOffset} onWeekOffsetChange={setWeekOffset} onCreateAdminBooking={createAdminBooking} onAddBloqueo={addBloqueo} onRemoveBloqueo={removeBloqueo} onDeleteBooking={deleteBooking} onUpdateTitulo={updateTitulo} onBack={() => nav("admin-spaces")} onCreateAdminRecurring={handleAdminRecurring} onRefresh={handleEnterCalendar} recurringBookings={recurringBookings} onCancelRecurringGroup={handleCancelRecurringGroup} />
          </AppShell>
          : <Navigate to="/admin-spaces" replace />
        )
      } />
      <Route path="/admin-solicitudes" element={
        requireAdmin(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <AdminSolicitudesPage bookings={pendingBookings} recurringBookings={recurringBookings} onConfirm={confirmFreeBooking} onReject={rejectFreeBooking} onConfirmPaid={confirmPaidBooking} onRejectPaid={rejectPaidBooking} onConfirmRecurring={handleConfirmRecurring} onRejectRecurring={handleRejectRecurring} onUpdateTitulo={updateTituloPending} numeroBizum={numeroBizum} nombreCuenta={nombreCuenta} iban={iban} onUpdatePagos={handleUpdatePagos} diasAntelacion={diasAntelacion} />
          </AppShell>
        )
      } />
      <Route path="/admin-users" element={
        requireAdmin(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <AdminUsersPage users={users} roles={roles} onBan={handleBanUser} onUnban={handleUnbanUser} onUpdateRoles={handleUpdateRoles} onAddRole={handleAddRole} onDeleteRole={handleDeleteRole} onUpdateCancelaciones={handleUpdateCancelaciones} />
          </AppShell>
        )
      } />

      <Route path="/user-spaces" element={
        requireAuth(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <UserSpacesPage spaces={spaces} currentUser={currentUser!} onViewCalendar={s => { setFocusSpace(s); nav("user-space-calendar"); }} />
          </AppShell>
        )
      } />
      <Route path="/user-space-calendar" element={
        requireAuth(focusSpace
          ? <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <UserSpaceCalendarPage space={focusSpace} bookings={bookings} bloqueos={bloqueos} userId={currentUser?.id} weekOffset={weekOffset} onWeekOffsetChange={setWeekOffset} onSelectSlot={selectSlot} onRecurringBooking={handleRecurringBooking} onBack={() => nav("user-spaces")} diasAntelacion={diasAntelacion} />
          </AppShell>
          : <Navigate to="/user-spaces" replace />
        )
      } />
      <Route path="/user-booking-confirm" element={
        requireAuth(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <UserBookingConfirmPage
              booking={lastBooking}
              space={focusSpace} navigate={nav} numeroBizum={numeroBizum} nombreCuenta={nombreCuenta} iban={iban} />
          </AppShell>
        )
      } />
      <Route path="/user-my-bookings" element={
        requireAuth(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <UserMyBookingsPage bookings={[...myBookings, ...myHistory]} recurringBookings={recurringBookings} currentUser={currentUser!} onCancel={async (id) => { const r = await cancelMyBooking(id); if (!r.error) { refreshUser(); refreshMyBookings(); refreshMyHistory(); } return r; }} historialLoading={myHistoryLoading} historialHasMore={historyHasMore} onLoadMoreHistorial={loadMoreHistory} numeroBizum={numeroBizum} nombreCuenta={nombreCuenta} iban={iban} spaces={spaces} />
          </AppShell>
        )
      } />
      <Route path="/user-profile" element={
        requireAuth(
          <AppShell page={currentPage} navigate={nav} user={currentUser!} onLogout={logout} pendingSolicitudes={pendingSolicitudes} loading={pageLoading}>
            <UserProfilePage currentUser={currentUser!} onUpdateUser={handleUpdateUser} />
          </AppShell>
        )
      } />

      <Route path="*" element={
        <Error404Page
          onGoHome={() => nav(currentUser ? (currentUser.role === "admin" ? "admin-dashboard" : "user-spaces") : "login")}
        />
      } />
    </Routes>
  );
}

export default App;
