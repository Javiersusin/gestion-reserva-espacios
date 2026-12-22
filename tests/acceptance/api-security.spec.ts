import { expect, test } from "@playwright/test";
import {
  apiHeaders,
  serviceRoleGet,
  signInViaApi,
  supabaseUrl,
  testData,
} from "./helpers";

test.describe("Seguridad de la API (PostgREST y RLS)", () => {
  test("un usuario normal no puede crear espacios directamente", async ({
    request,
  }) => {
    const { token } = await signInViaApi(request, "user");
    const response = await request.post(`${supabaseUrl()}/rest/v1/espacios`, {
      headers: {
        ...apiHeaders(token),
        Prefer: "return=representation",
      },
      data: {
        nombre: "Espacio creado por un usuario",
        descripcion: "No debería existir",
        aforo_por_reserva: 1,
        num_reservas_disponibles: 1,
        precio_hora: 0,
        es_gratuito: true,
        imagen_url: "/favicon.ico",
        activo: true,
        oculto: false,
        tipo: "normal",
      },
    });
    expect([401, 403]).toContain(response.status());
  });

  test("un usuario no puede modificar el perfil de otro", async ({
    request,
  }) => {
    const user = await signInViaApi(request, "user");
    const other = await signInViaApi(request, "other");

    const response = await request.patch(
      `${supabaseUrl()}/rest/v1/perfiles?id=eq.${other.userId}`,
      {
        headers: {
          ...apiHeaders(user.token),
          Prefer: "return=representation",
        },
        data: { nombre: "Perfil alterado" },
      },
    );

    expect([200, 204, 401, 403, 404]).toContain(response.status());
    const body = response.status() === 200 ? await response.json() : [];
    expect(Array.isArray(body) ? body.length : 0).toBe(0);

    const profile = (await serviceRoleGet(
      request,
      `perfiles?select=nombre&id=eq.${other.userId}`,
    )) as Array<{ nombre: string }>;
    expect(profile[0]?.nombre).toBe(testData.users.other.name);
  });

  test.fail(
    "SEC-01: un usuario no debería poder insertar una reserva de pago como gratuita",
    async ({ request }) => {
      const user = await signInViaApi(request, "user");
      const response = await request.post(`${supabaseUrl()}/rest/v1/reservas`, {
        headers: {
          ...apiHeaders(user.token),
          Prefer: "return=representation",
        },
        data: {
          espacio_id: testData.spaces.paid,
          usuario_id: user.userId,
          fecha: "2027-07-01",
          hora_inicio: "09:00:00",
          hora_fin: "10:00:00",
          estado: "confirmada",
          estado_pago: "pagado",
          es_gratuito: true,
          expires_at: "2027-06-30T00:00:00Z",
          titulo: "SEC-01 inserción directa",
        },
      });

      // La RLS de INSERT sólo comprueba usuario_id; no valida precio,
      // disponibilidad, aforo ni el uso del RPC reservar_espacio.
      expect([401, 403]).toContain(response.status());
    },
  );

  test.fail(
    "SEC-02: un usuario no debería leer reservas confirmadas de otro usuario",
    async ({ request }) => {
      const user = await signInViaApi(request, "user");
      const other = await signInViaApi(request, "other");

      const response = await request.get(
        `${supabaseUrl()}/rest/v1/reservas?select=id,titulo,usuario_id&usuario_id=eq.${other.userId}`,
        { headers: apiHeaders(user.token) },
      );
      expect(response.ok()).toBeTruthy();
      const rows = (await response.json()) as Array<{ titulo?: string }>;
      expect(rows).toHaveLength(0);
    },
  );
});
