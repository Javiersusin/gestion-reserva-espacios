import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LoginPage } from "@/pages/LoginPage";

function renderLogin(onLogin = vi.fn().mockResolvedValue({})) {
  const navigate = vi.fn();
  render(<LoginPage onLogin={onLogin} navigate={navigate} />);
  return { onLogin, navigate };
}

describe("LoginPage", () => {
  it("envía el email y la contraseña al iniciar sesión", async () => {
    const user = userEvent.setup();
    const { onLogin } = renderLogin();

    await user.type(screen.getByLabelText(/email/i), "usuario@anso.test");
    await user.type(screen.getByPlaceholderText("••••••••"), "Usuario123!");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith("usuario@anso.test", "Usuario123!");
    });
  });

  it("muestra el error devuelto por el backend", async () => {
    const user = userEvent.setup();
    renderLogin(vi.fn().mockResolvedValue({ error: "Credenciales inválidas" }));

    await user.type(screen.getByLabelText(/email/i), "usuario@anso.test");
    await user.type(screen.getByPlaceholderText("••••••••"), "incorrecta");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    expect(await screen.findByText("Credenciales inválidas")).toBeInTheDocument();
  });

  it("muestra un mensaje si la promesa de login falla", async () => {
    const user = userEvent.setup();
    renderLogin(vi.fn().mockRejectedValue(new Error("network")));

    await user.type(screen.getByLabelText(/email/i), "usuario@anso.test");
    await user.type(screen.getByPlaceholderText("••••••••"), "Usuario123!");
    await user.click(screen.getByRole("button", { name: /iniciar sesión/i }));

    expect(
      await screen.findByText("Error inesperado. Inténtalo de nuevo."),
    ).toBeInTheDocument();
  });
});
