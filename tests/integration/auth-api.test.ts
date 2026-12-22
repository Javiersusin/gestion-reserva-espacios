import { describe, expect, it } from "vitest";
import {
  anonClient,
  serviceClient,
  signIn,
  testData,
} from "./helpers";

describe("API de autenticación y perfiles", () => {
  it("inicia sesión con un usuario sembrado", async () => {
    const { client, user } = await signIn("user");
    expect(user.email).toBe(testData.users.user.email);

    const { data, error } = await client.auth.getSession();
    expect(error).toBeNull();
    expect(data.session?.user.id).toBe(user.id);
  });

  it("rechaza una contraseña incorrecta", async () => {
    const { error } = await anonClient().auth.signInWithPassword({
      email: testData.users.user.email,
      password: "contraseña-incorrecta",
    });
    expect(error).not.toBeNull();
  });

  it("no expone espacios a una petición anónima", async () => {
    const { data, error } = await anonClient().from("espacios").select("id,nombre");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("un usuario no puede modificar el perfil de otro", async () => {
    const user = await signIn("user");
    const other = await signIn("other");

    const { error } = await user.client
      .from("perfiles")
      .update({ nombre: "Perfil alterado por otro usuario" })
      .eq("id", other.user.id);
    expect(error).toBeNull();

    const { data, error: readError } = await serviceClient()
      .from("perfiles")
      .select("nombre")
      .eq("id", other.user.id)
      .single();
    expect(readError).toBeNull();
    expect(data?.nombre).toBe(testData.users.other.name);
  });
});
