import { describe, expect, it } from "vitest";
import { futureDate, serviceClient, signIn, testData } from "./helpers";

describe("API de reservas recurrentes", () => {
  it("un usuario crea una solicitud recurrente pendiente y solo la ve él", async () => {
    const user = await signIn("user");
    const other = await signIn("other");
    const title = `Integración recurrente ${Date.now()}`;
    const start = futureDate(320);
    const end = futureDate(334);

    const { data, error } = await user.client.rpc("crear_reserva_recurrente", {
      p_espacio_id: testData.spaces.rls,
      p_usuario_id: user.user.id,
      p_dias_semana: [1, 3],
      p_hora_inicio: "09:00:00",
      p_hora_fin: "10:00:00",
      p_fecha_inicio: start,
      p_fecha_fin: end,
      p_titulo: title,
      p_estado_pago: "pendiente",
      p_semana_altas: false,
    });
    expect(error).toBeNull();

    const row = Array.isArray(data) ? data[0] : data;
    expect(row?.recurrente_id).toBeTruthy();
    expect(row?.error).toBeNull();

    const id = row.recurrente_id as string;
    try {
      const { data: own } = await user.client
        .from("reservas_recurrentes")
        .select("id,estado,titulo")
        .eq("id", id)
        .single();
      expect(own).toMatchObject({ id, estado: "pendiente", titulo: title });

      const { data: foreign } = await other.client
        .from("reservas_recurrentes")
        .select("id")
        .eq("id", id);
      expect(foreign).toEqual([]);
    } finally {
      await serviceClient().from("reservas_recurrentes").delete().eq("id", id);
    }
  });
});
