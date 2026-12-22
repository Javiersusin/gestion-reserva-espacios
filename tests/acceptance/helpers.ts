import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const testData = JSON.parse(
  fs.readFileSync(
    fileURLToPath(new URL("../support/test-data.json", import.meta.url)),
    "utf8",
  ),
) as {
  users: Record<
    "admin" | "user" | "other",
    { email: string; password: string; name: string }
  >;
  spaces: Record<"free" | "paid" | "fianza" | "rls", string>;
  titles: Record<"booking" | "pending" | "cancellable" | "rlsPrivate", string>;
};

export function supabaseUrl(): string {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error("Falta SUPABASE_URL para las pruebas de API.");
  return url.replace(/\/$/, "");
}

export function anonKey(): string {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) throw new Error("Falta SUPABASE_ANON_KEY para las pruebas de API.");
  return key;
}

export function serviceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY para las pruebas de API.");
  }
  return key;
}

export async function loginAs(
  page: Page,
  role: "admin" | "user" | "other",
): Promise<void> {
  const user = testData.users[role];
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(user.email);
  await page.locator('input[type="password"]').fill(user.password);
  await page.getByRole("button", { name: /iniciar sesión/i }).click();
}

export async function signInViaApi(
  request: APIRequestContext,
  role: "admin" | "user" | "other",
): Promise<{ token: string; userId: string; email: string }> {
  const user = testData.users[role];
  const response = await request.post(
    `${supabaseUrl()}/auth/v1/token?grant_type=password`,
    {
      headers: {
        apikey: anonKey(),
        "Content-Type": "application/json",
      },
      data: { email: user.email, password: user.password },
    },
  );
  expect(response.ok(), `Login API de ${user.email}`).toBeTruthy();
  const body = (await response.json()) as {
    access_token: string;
    user: { id: string; email: string };
  };
  return { token: body.access_token, userId: body.user.id, email: body.user.email };
}

export function apiHeaders(token: string): Record<string, string> {
  return {
    apikey: anonKey(),
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

export async function serviceRoleGet(
  request: APIRequestContext,
  path: string,
): Promise<unknown> {
  const response = await request.get(`${supabaseUrl()}/rest/v1/${path}`, {
    headers: {
      apikey: serviceRoleKey(),
      Authorization: `Bearer ${serviceRoleKey()}`,
    },
  });
  expect(response.ok(), `GET service_role ${path}`).toBeTruthy();
  return response.json();
}
