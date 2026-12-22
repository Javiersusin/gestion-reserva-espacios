import { describe, expect, it } from "vitest";
import {
  createTestBooking,
  deleteTestBooking,
  futureDate,
  serviceClient,
  signIn,
  testData,
} from "./helpers";

describe("API de reservas", () => {
  it("un usuario lee y cancela una reserva propia", async () => {
    const user = await signIn("user");
    const title = `Integración cancelación ${Date.now()}`;
    const booking = await createTestBooking({
      userId: user.user.id,
      date: futureDate(310),
      start: "09:00:00",
      end: "10:00:00",
      title,
    });

    try {
      const { data: own, error } = await user.client
        .from("reservas")
        .select("id,estado,usuario_id")
        .eq("id", booking.id)
        .single();
      expect(error).toBeNull();
      expect(own?.usuario_id).toBe(user.user.id);
      expect(own?.estado).toBe("confirmada");

      const { error: cancelError } = await user.client.rpc("cancelar_reserva", {
        p_reserva_id: booking.id,
      });
      expect(cancelError).toBeNull();

      const { data: after } = await serviceClient()
        .from("reservas")
        .select("estado")
        .eq("id", booking.id)
        .single();
      expect(after?.estado).toBe("cancelada");
    } finally {
      await deleteTestBooking(booking.id);
    }
  });

  it("un administrador confirma una solicitud pendiente", async () => {
    const user = await signIn("user");
    const admin = await signIn("admin");
    const booking = await createTestBooking({
      userId: user.user.id,
      spaceId: testData.spaces.free,
      date: futureDate(311),
      start: "11:00:00",
      end: "12:00:00",
      status: "pendiente",
      paymentStatus: "pendiente",
      title: `Integración confirmación ${Date.now()}`,
    });

    try {
      const { error } = await admin.client
        .from("reservas")
        .update({ estado: "confirmada", estado_pago: "pagado" })
        .eq("id", booking.id);
      expect(error).toBeNull();

      const { data } = await serviceClient()
        .from("reservas")
        .select("estado,estado_pago")
        .eq("id", booking.id)
        .single();
      expect(data).toEqual({ estado: "confirmada", estado_pago: "pagado" });
    } finally {
      await deleteTestBooking(booking.id);
    }
  });

  it("un usuario no puede confirmar una reserva ajena", async () => {
    const user = await signIn("user");
    const other = await signIn("other");
    const booking = await createTestBooking({
      userId: other.user.id,
      spaceId: testData.spaces.free,
      date: futureDate(312),
      start: "17:00:00",
      end: "18:00:00",
      status: "pendiente",
      paymentStatus: "pendiente",
      title: `Integración reserva ajena ${Date.now()}`,
    });

    try {
      const { error } = await user.client
        .from("reservas")
        .update({ estado: "confirmada", estado_pago: "pagado" })
        .eq("id", booking.id);
      expect(error).toBeNull();

      const { data } = await serviceClient()
        .from("reservas")
        .select("estado")
        .eq("id", booking.id)
        .single();
      expect(data?.estado).toBe("pendiente");
    } finally {
      await deleteTestBooking(booking.id);
    }
  });
});
