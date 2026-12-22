import { describe, expect, it } from "vitest";
import {
  createTestBooking,
  deleteTestBooking,
  futureDate,
  serviceClient,
  signIn,
  testData,
} from "./helpers";

/**
 * Pruebas de la migración 016_bloqueo_escalada_privilegios.sql:
 *
 *  1) Un usuario no administrador no puede pasar su reserva a 'confirmada'
 *     (ni insertarla ya confirmada).
 *  2) Un usuario no administrador no puede tocar `baneado`,
 *     `canc_max_por_mes`, `canc_usadas_mes` ni `canc_mes` de su perfil.
 *
 * Cada caso negativo va acompañado de su caso positivo (lo que un
 * administrador o una RPC legítima siguen pudiendo hacer), para que la
 * migración no haya roto reservar_espacio, cancelar_reserva ni los
 * flujos de administración.
 */

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

async function readProfile(userId: string) {
  const { data, error } = await serviceClient()
    .from("perfiles")
    .select("baneado, canc_max_por_mes, canc_usadas_mes, canc_mes, telefono")
    .eq("id", userId)
    .single();
  if (error) throw error;
  return data as {
    baneado: boolean;
    canc_max_por_mes: number;
    canc_usadas_mes: number;
    canc_mes: string;
    telefono: string;
  };
}

async function readEstado(bookingId: string): Promise<string | undefined> {
  const { data, error } = await serviceClient()
    .from("reservas")
    .select("estado")
    .eq("id", bookingId)
    .single();
  if (error) throw error;
  return data?.estado;
}

describe("Escalada de privilegios (migración 016)", () => {
  describe("1. Un usuario no administrador no puede confirmar su reserva", () => {
    it("no puede pasar su propia reserva de pendiente a confirmada", async () => {
      const user = await signIn("user");
      const booking = await createTestBooking({
        userId: user.user.id,
        spaceId: testData.spaces.free,
        date: futureDate(330),
        start: "09:00:00",
        end: "10:00:00",
        status: "pendiente",
        paymentStatus: "pendiente",
        title: `Integración 016 autoconfirmación ${Date.now()}`,
      });

      try {
        const { error } = await user.client
          .from("reservas")
          .update({ estado: "confirmada" })
          .eq("id", booking.id);

        expect(error).not.toBeNull();
        expect(await readEstado(booking.id)).toBe("pendiente");
      } finally {
        await deleteTestBooking(booking.id);
      }
    });

    it("no puede insertar directamente una reserva ya confirmada", async () => {
      const user = await signIn("user");
      const titulo = `Integración 016 inserción directa ${Date.now()}`;

      const { error } = await user.client.from("reservas").insert({
        espacio_id: testData.spaces.free,
        usuario_id: user.user.id,
        fecha: futureDate(331),
        hora_inicio: "09:00:00",
        hora_fin: "10:00:00",
        estado: "confirmada",
        estado_pago: "pagado",
        es_gratuito: true,
        titulo,
      });

      expect(error).not.toBeNull();

      const { count } = await serviceClient()
        .from("reservas")
        .select("id", { count: "exact", head: true })
        .eq("titulo", titulo);
      expect(count).toBe(0);
    });

    it("un administrador sí puede confirmar una solicitud pendiente", async () => {
      const user = await signIn("user");
      const admin = await signIn("admin");
      const booking = await createTestBooking({
        userId: user.user.id,
        spaceId: testData.spaces.free,
        date: futureDate(332),
        start: "09:00:00",
        end: "10:00:00",
        status: "pendiente",
        paymentStatus: "pendiente",
        title: `Integración 016 confirmación admin ${Date.now()}`,
      });

      try {
        const { error } = await admin.client
          .from("reservas")
          .update({ estado: "confirmada", estado_pago: "pagado" })
          .eq("id", booking.id);

        expect(error).toBeNull();
        expect(await readEstado(booking.id)).toBe("confirmada");
      } finally {
        await deleteTestBooking(booking.id);
      }
    });

    it("reservar_espacio sigue creando solicitudes pendientes para un usuario", async () => {
      const user = await signIn("user");
      const titulo = `Integración 016 reservar_espacio ${Date.now()}`;

      const { data, error } = await user.client.rpc("reservar_espacio", {
        p_espacio_id: testData.spaces.free,
        p_usuario_id: user.user.id,
        p_fecha: futureDate(333),
        p_hora_inicio: "09:00:00",
        p_hora_fin: "10:00:00",
        p_es_gratuito: true,
        p_titulo: titulo,
      });

      expect(error).toBeNull();
      const row = Array.isArray(data) ? data[0] : data;
      expect(row?.error).toBeNull();
      expect(row?.reserva_id).toBeTruthy();

      try {
        const { data: creada } = await serviceClient()
          .from("reservas")
          .select("estado, usuario_id")
          .eq("id", row!.reserva_id as string)
          .single();
        expect(creada?.estado).toBe("pendiente");
        expect(creada?.usuario_id).toBe(user.user.id);
      } finally {
        await deleteTestBooking(row!.reserva_id as string);
      }
    });

    it("cancelar_reserva sigue cancelando y sumando el contador mensual", async () => {
      const user = await signIn("user");

      // Empezamos de un contador conocido para que el fallo no dependa
      // de cuántas cancelaciones lleve el usuario de pruebas.
      await serviceClient()
        .from("perfiles")
        .update({ canc_usadas_mes: 0, canc_mes: currentMonth() })
        .eq("id", user.user.id);

      const booking = await createTestBooking({
        userId: user.user.id,
        spaceId: testData.spaces.free,
        date: futureDate(334),
        start: "09:00:00",
        end: "10:00:00",
        status: "confirmada",
        paymentStatus: "pagado",
        title: `Integración 016 cancelar_reserva ${Date.now()}`,
      });

      try {
        const { data, error } = await user.client.rpc("cancelar_reserva", {
          p_reserva_id: booking.id,
        });

        expect(error).toBeNull();
        // La RPC devuelve NULL cuando todo va bien y un texto si falla.
        expect(data).toBeNull();
        expect(await readEstado(booking.id)).toBe("cancelada");

        const perfil = await readProfile(user.user.id);
        expect(perfil.canc_usadas_mes).toBe(1);
      } finally {
        await deleteTestBooking(booking.id);
        await serviceClient()
          .from("perfiles")
          .update({ canc_usadas_mes: 0, canc_mes: currentMonth() })
          .eq("id", user.user.id);
      }
    });
  });

  describe("2. Un usuario no administrador no puede editar su perfil sensible", () => {
    it("no puede marcar su propio perfil como baneado", async () => {
      const user = await signIn("user");
      const antes = await readProfile(user.user.id);
      expect(antes.baneado).toBe(false);

      const { error } = await user.client
        .from("perfiles")
        .update({ baneado: true })
        .eq("id", user.user.id);

      expect(error).not.toBeNull();
      expect((await readProfile(user.user.id)).baneado).toBe(false);
    });

    it("no puede tocar sus cancelaciones mensuales", async () => {
      const user = await signIn("user");
      const antes = await readProfile(user.user.id);

      const { error } = await user.client
        .from("perfiles")
        .update({
          canc_max_por_mes: 999,
          canc_usadas_mes: 0,
          canc_mes: "1999-01",
        })
        .eq("id", user.user.id);

      expect(error).not.toBeNull();

      const despues = await readProfile(user.user.id);
      expect(despues.canc_max_por_mes).toBe(antes.canc_max_por_mes);
      expect(despues.canc_usadas_mes).toBe(antes.canc_usadas_mes);
      expect(despues.canc_mes).toBe(antes.canc_mes);
    });

    it("no puede cambiar el baneo ni el límite de otro usuario", async () => {
      const user = await signIn("user");
      const other = await signIn("other");
      const antes = await readProfile(other.user.id);

      // La RLS ya impedía tocar el perfil ajeno: PostgREST no devuelve
      // error, simplemente no actualiza ninguna fila.
      const { data, error } = await user.client
        .from("perfiles")
        .update({ baneado: true, canc_max_por_mes: 999 })
        .eq("id", other.user.id)
        .select("id");

      expect(error).toBeNull();
      expect(data ?? []).toHaveLength(0);

      const despues = await readProfile(other.user.id);
      expect(despues.baneado).toBe(antes.baneado);
      expect(despues.canc_max_por_mes).toBe(antes.canc_max_por_mes);
    });

    it("un usuario sí puede actualizar sus datos permitidos", async () => {
      const user = await signIn("user");
      const antes = await readProfile(user.user.id);
      const telefono = `611${String(Date.now()).slice(-6)}`;

      try {
        const { error } = await user.client
          .from("perfiles")
          .update({ telefono })
          .eq("id", user.user.id);

        expect(error).toBeNull();
        expect((await readProfile(user.user.id)).telefono).toBe(telefono);
      } finally {
        await serviceClient()
          .from("perfiles")
          .update({ telefono: antes.telefono })
          .eq("id", user.user.id);
      }
    });

    it("un administrador sí puede banear y fijar el límite de cancelaciones", async () => {
      const admin = await signIn("admin");
      const other = await signIn("other");
      const antes = await readProfile(other.user.id);

      try {
        const { error } = await admin.client
          .from("perfiles")
          .update({ baneado: true, canc_max_por_mes: 7 })
          .eq("id", other.user.id);

        expect(error).toBeNull();

        const despues = await readProfile(other.user.id);
        expect(despues.baneado).toBe(true);
        expect(despues.canc_max_por_mes).toBe(7);
      } finally {
        await serviceClient()
          .from("perfiles")
          .update({ baneado: antes.baneado, canc_max_por_mes: antes.canc_max_por_mes })
          .eq("id", other.user.id);
      }
    });
  });
});
