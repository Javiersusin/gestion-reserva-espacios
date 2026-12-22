import { expect, test } from "@playwright/test";
import {
  apiHeaders,
  serviceRoleGet,
  signInViaApi,
  supabaseUrl,
  testData,
} from "./helpers";

test.describe("Cancelaciones", () => {
  test("un usuario cancela una reserva futura propia", async ({ request }) => {
    const user = await signInViaApi(request, "user");
    const rows = (await serviceRoleGet(
      request,
      `reservas?select=id,estado&titulo=eq.${encodeURIComponent(
        testData.titles.cancellable,
      )}`,
    )) as Array<{ id: string; estado: string }>;
    expect(rows[0]?.id).toBeTruthy();
    expect(rows[0]?.estado).toBe("confirmada");

    const response = await request.post(
      `${supabaseUrl()}/rest/v1/rpc/cancelar_reserva`,
      {
        headers: apiHeaders(user.token),
        data: { p_reserva_id: rows[0].id },
      },
    );
    expect(response.ok()).toBeTruthy();

    await expect
      .poll(
        async () => {
          const current = (await serviceRoleGet(
            request,
            `reservas?select=estado&id=eq.${rows[0].id}`,
          )) as Array<{ estado: string }>;
          return current[0]?.estado;
        },
        { timeout: 10_000 },
      )
      .toBe("cancelada");
  });
});
