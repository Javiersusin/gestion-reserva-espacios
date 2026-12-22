import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

test.describe("Autenticación y control de acceso", () => {
  test("sin sesión, una ruta de administración redirige a /login", async ({
    page,
  }) => {
    await page.goto("/admin-dashboard");
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: /bienvenido de nuevo/i }),
    ).toBeVisible();
  });

  test("un usuario normal entra en el área de usuario", async ({ page }) => {
    await loginAs(page, "user");
    await expect(page).toHaveURL(/\/user-spaces$/);
    await expect(
      page.getByRole("heading", { name: "Espacios disponibles" }),
    ).toBeVisible();
    await expect(page.getByText("Sala de pruebas gratuita")).toBeVisible();
    await expect(page.getByText("Sala de pruebas de pago")).toBeVisible();
  });

  test("un administrador entra en el panel de administración", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    await expect(page).toHaveURL(/\/admin-dashboard$/);
    await expect(
      page.getByRole("heading", { name: "Calendario general" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /solicitudes/i }),
    ).toBeVisible();
  });

  test("un usuario normal no puede abrir una ruta de administración", async ({
    page,
  }) => {
    await loginAs(page, "user");
    await expect(page).toHaveURL(/\/user-spaces$/);
    await page.goto("/admin-users");
    await expect(page).toHaveURL(/\/user-spaces$/);
  });
});
