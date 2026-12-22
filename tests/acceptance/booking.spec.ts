import { expect, test } from "@playwright/test";
import {
  loginAs,
  serviceRoleGet,
  testData,
} from "./helpers";

function appBaseURL(): string {
  return process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5173";
}

test.describe("Reservas", () => {
  test("un administrador confirma una solicitud gratuita y el usuario la ve confirmada", async ({
    page,
    browser,
    request,
  }) => {
    await loginAs(page, "admin");
    await expect(page).toHaveURL(/\/admin-dashboard$/);
    await page.goto("/admin-solicitudes");
    await expect(page.getByText(testData.titles.pending).first()).toBeVisible();

    const card = page
      .getByRole("group", { name: /Usuario Pruebas/ })
      .filter({ hasText: testData.titles.pending });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: /Aceptar/ }).click();

    await expect
      .poll(
        async () => {
          const rows = (await serviceRoleGet(
            request,
            `reservas?select=estado&titulo=eq.${encodeURIComponent(
              testData.titles.pending,
            )}`,
          )) as Array<{ estado: string }>;
          return rows[0]?.estado;
        },
        { timeout: 15_000 },
      )
      .toBe("confirmada");

    const userContext = await browser.newContext({ baseURL: appBaseURL() });
    const userPage = await userContext.newPage();
    await loginAs(userPage, "user");
    await expect(userPage).toHaveURL(/\/user-spaces$/);
    await userPage.goto("/user-my-bookings");
    await expect(userPage.getByText(testData.titles.pending).first()).toBeVisible();
    const row = userPage
      .locator("div.py-4.border-b")
      .filter({ hasText: testData.titles.pending })
      .first();
    await expect(row.getByText("Confirmado")).toBeVisible();
    await userContext.close();
  });

  test("una reserva gratuita se crea y lleva a la confirmación", async ({
    page,
  }) => {
    await loginAs(page, "user");
    await expect(page).toHaveURL(/\/user-spaces$/);

    const card = page
      .locator("div.rounded-xl")
      .filter({ hasText: "Sala de pruebas gratuita" })
      .first();
    await card.getByRole("button", { name: /Ver disponibilidad/ }).click();
    await expect(page).toHaveURL(/\/user-space-calendar/);

    await page.getByRole("button", { name: "Semana siguiente" }).click();
    const desktopCalendar = page.locator("div.hidden.md\\:block");
    await expect(desktopCalendar.getByText("Libre", { exact: true }).first()).toBeVisible();
    await desktopCalendar.getByText("Libre", { exact: true }).first().click();

    await page.locator("#titulo-reserva").fill(testData.titles.booking);
    await page.getByRole("button", { name: /Confirmar reserva/ }).click();

    // Antes de la migración 015 el RPC insertaba expires_at = NULL en una
    // columna NOT NULL: la reserva no se creaba y la UI mostraba un error
    // genérico. Ahora se crea y se navega a la confirmación.
    await expect(page).toHaveURL(/\/user-booking-confirm/);
    await expect(page.getByText("No se ha podido crear la reserva.")).toHaveCount(0);
  });
});
