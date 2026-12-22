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
 * Pruebas de la migración 017_atomicidad_aforo_horario.sql:
 *
 *  1) La franja tiene que estar en el horario de apertura (en servidor,
 *     no sólo en la interfaz). Excepción: la fianza, que se pide
 *     00:00–23:59.
 *  2) No se pueden crear ni confirmar dos veces el mismo bloque
 *     recurrente (dos peticiones simultáneas incluidas).
 *  3) Dos confirmaciones simultáneas de la misma franja: sólo una gana
 *     (bloqueo SELECT ... FOR UPDATE de la fila del espacio).
 *  4) guardar_espacio guarda espacio + horarios + roles en una sola
 *     transacción y avisa si el espacio cambió mientras lo editabas.
 *  5) actualizar_roles_usuario cambia los roles de un usuario en una
 *     sola transacción.
 *
 * Las franjas usadas están siempre dentro del horario del seed
 * (09:00–10:00, 11:00–12:00 y 17:00–18:00, todos los días).
 */

const FREE = testData.spaces.free;
const FIANZA = testData.spaces.fianza;

/** Cuenta los días de [start, end] caen en alguno de `dias` (0 = domingo). */
function fechasSeleccionadas(start: string, end: string, dias: number[]): number {
  const d = new Date(`${start}T00:00:00Z`);
  const fin = new Date(`${end}T00:00:00Z`);
  let n = 0;
  while (d <= fin) {
    if (dias.includes(d.getUTCDay())) n += 1;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}

/** Una llamada "salió bien" si no hubo excepción ni fila con error. */
function salioBien(r: { error: { message: string } | null; data: unknown }): boolean {
  if (r.error) return false;
  const row = Array.isArray(r.data) ? r.data[0] : r.data;
  return !(row as { error?: string | null } | null | undefined)?.error;
}

describe("017 — atomicidad, aforo, horario y roles", () => {
  // ============================================================
  // 1. La franja tiene que estar en horario
  // ============================================================
  describe("1. Validación de horario en el servidor", () => {
    it("reservar_espacio rechaza una franja fuera del horario", async () => {
      const user = await signIn("user");
      const titulo = `Integración 017 fuera de horario ${Date.now()}`;

      const { error } = await user.client.rpc("reservar_espacio", {
        p_espacio_id: FREE,
        p_usuario_id: user.user.id,
        p_fecha: futureDate(410),
        p_hora_inicio: "03:00:00",
        p_hora_fin: "04:00:00",
        p_es_gratuito: true,
        p_titulo: titulo,
      });

      expect(error).not.toBeNull();
      expect(error!.message).toContain("horario");

      const { count } = await serviceClient()
        .from("reservas")
        .select("id", { count: "exact", head: true })
        .eq("titulo", titulo);
      expect(count).toBe(0);
    });

    it("reservar_espacio acepta una franja dentro del horario", async () => {
      const user = await signIn("user");
      const titulo = `Integración 017 en horario ${Date.now()}`;

      const { data, error } = await user.client.rpc("reservar_espacio", {
        p_espacio_id: FREE,
        p_usuario_id: user.user.id,
        p_fecha: futureDate(411),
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
          .select("estado, fecha")
          .eq("id", row!.reserva_id as string)
          .single();
        expect(creada?.estado).toBe("pendiente");
        expect(creada?.fecha).toBe(futureDate(411));
      } finally {
        await deleteTestBooking(row!.reserva_id as string);
      }
    });

    it("una fianza se puede pedir a 00:00–23:59 aunque no encaje en el horario", async () => {
      const user = await signIn("user");
      const titulo = `Integración 017 fianza ${Date.now()}`;

      // El flujo de fianza pide el día completo (UserSpaceCalendarPage).
      await serviceClient()
        .from("reservas")
        .delete()
        .eq("espacio_id", FIANZA)
        .eq("usuario_id", user.user.id);

      const { data, error } = await user.client.rpc("reservar_espacio", {
        p_espacio_id: FIANZA,
        p_usuario_id: user.user.id,
        p_fecha: futureDate(0),
        p_hora_inicio: "00:00:00",
        p_hora_fin: "23:59:00",
        p_es_gratuito: false,
        p_titulo: titulo,
      });

      expect(error).toBeNull();
      const row = Array.isArray(data) ? data[0] : data;
      expect(row?.error).toBeNull();
      expect(row?.reserva_id).toBeTruthy();

      await deleteTestBooking(row!.reserva_id as string);
    });

    it("una solicitud recurrente fuera del horario no se crea", async () => {
      const user = await signIn("user");
      const titulo = `Integración 017 recurrente fuera de horario ${Date.now()}`;

      const { error } = await user.client.rpc("crear_reserva_recurrente", {
        p_espacio_id: FREE,
        p_usuario_id: user.user.id,
        p_dias_semana: [2, 4],
        p_hora_inicio: "03:00:00",
        p_hora_fin: "04:00:00",
        p_fecha_inicio: futureDate(440),
        p_fecha_fin: futureDate(454),
        p_titulo: titulo,
        p_estado_pago: "pendiente",
        p_semana_altas: false,
      });

      expect(error).not.toBeNull();
      expect(error!.message).toContain("horario");

      const { count } = await serviceClient()
        .from("reservas_recurrentes")
        .select("id", { count: "exact", head: true })
        .eq("titulo", titulo);
      expect(count).toBe(0);
    });
  });

  // ============================================================
  // 2. Bloques recurrentes duplicados
  // ============================================================
  describe("2. Bloques recurrentes duplicados", () => {
    it("no se pueden crear dos veces las mismas franjas", async () => {
      const user = await signIn("user");
      const espacio = testData.spaces.rls;
      const start = futureDate(460);
      const end = futureDate(474);
      const params = {
        p_espacio_id: espacio,
        p_usuario_id: user.user.id,
        p_dias_semana: [1, 3],
        p_hora_inicio: "09:00:00",
        p_hora_fin: "10:00:00",
        p_fecha_inicio: start,
        p_fecha_fin: end,
        p_estado_pago: "pendiente",
        p_semana_altas: false,
      };

      await serviceClient()
        .from("reservas_recurrentes")
        .delete()
        .eq("espacio_id", espacio)
        .eq("usuario_id", user.user.id)
        .eq("hora_inicio", "09:00:00")
        .eq("fecha_inicio", start);

      try {
        const primera = await user.client.rpc("crear_reserva_recurrente", {
          ...params,
          p_titulo: `Integración 017 duplicado A ${Date.now()}`,
        });
        expect(salioBien(primera)).toBe(true);

        const segunda = await user.client.rpc("crear_reserva_recurrente", {
          ...params,
          p_titulo: `Integración 017 duplicado B ${Date.now()}`,
        });
        expect(segunda.error).not.toBeNull();
        expect(segunda.error!.message).toContain(
          "Ya existe una solicitud recurrente",
        );

        const { count } = await serviceClient()
          .from("reservas_recurrentes")
          .select("id", { count: "exact", head: true })
          .eq("espacio_id", espacio)
          .eq("usuario_id", user.user.id)
          .eq("hora_inicio", "09:00:00")
          .eq("fecha_inicio", start);
        expect(count).toBe(1);
      } finally {
        await serviceClient()
          .from("reservas_recurrentes")
          .delete()
          .eq("espacio_id", espacio)
          .eq("usuario_id", user.user.id)
          .eq("hora_inicio", "09:00:00")
          .eq("fecha_inicio", start);
      }
    });

    it("confirmar dos veces el mismo bloque no duplica reservas", async () => {
      const user = await signIn("user");
      const admin = await signIn("admin");
      const start = futureDate(480);
      const end = futureDate(486);
      const dias = [1, 3];
      const titulo = `Integración 017 bloque doble ${Date.now()}`;

      await serviceClient()
        .from("reservas_recurrentes")
        .delete()
        .eq("espacio_id", FREE)
        .eq("usuario_id", user.user.id)
        .eq("fecha_inicio", start);

      const creada = await user.client.rpc("crear_reserva_recurrente", {
        p_espacio_id: FREE,
        p_usuario_id: user.user.id,
        p_dias_semana: dias,
        p_hora_inicio: "11:00:00",
        p_hora_fin: "12:00:00",
        p_fecha_inicio: start,
        p_fecha_fin: end,
        p_titulo: titulo,
        p_estado_pago: "pendiente",
        p_semana_altas: false,
      });
      expect(salioBien(creada)).toBe(true);
      const filaCreada = Array.isArray(creada.data) ? creada.data[0] : creada.data;
      const bloqueId = filaCreada!.recurrente_id as string;
      expect(bloqueId).toBeTruthy();

      try {
        // Dos confirmaciones simultáneas del mismo bloque.
        const [a, b] = await Promise.all([
          admin.client.rpc("confirmar_recurrente_grupo", { p_bloque_id: bloqueId }),
          admin.client.rpc("confirmar_recurrente_grupo", { p_bloque_id: bloqueId }),
        ]);

        expect([a, b].filter(salioBien)).toHaveLength(1);

        // Ni una fila de más: sólo las fechas que tocan del bloque.
        const { count } = await serviceClient()
          .from("reservas")
          .select("id", { count: "exact", head: true })
          .eq("espacio_id", FREE)
          .eq("usuario_id", user.user.id)
          .eq("titulo", titulo);
        expect(count).toBe(fechasSeleccionadas(start, end, dias));
      } finally {
        await serviceClient()
          .from("reservas")
          .delete()
          .eq("espacio_id", FREE)
          .eq("usuario_id", user.user.id)
          .eq("titulo", titulo);
        await serviceClient()
          .from("reservas_recurrentes")
          .delete()
          .eq("id", bloqueId);
      }
    });
  });

  // ============================================================
  // 3. Aforo bloqueando la fila del espacio
  // ============================================================
  describe("3. Aforo en la misma transacción que el bloqueo", () => {
    it("cuatro confirmaciones simultáneas de la misma franja: sólo una gana", async () => {
      const user = await signIn("user");
      const admin = await signIn("admin");
      const fecha = futureDate(490);
      const sfx = Date.now();

      // Cuatro solicitudes en la misma franja (aforo = 1). Se crean
      // directamente con service_role: sólo interesan como objetivo
      // del UPDATE simultáneo.
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) {
        const b = await createTestBooking({
          userId: user.user.id,
          spaceId: FREE,
          date: fecha,
          start: "17:00:00",
          end: "18:00:00",
          status: "pendiente",
          paymentStatus: "pendiente",
          title: `Integración 017 aforo ${i} ${sfx}`,
        });
        ids.push(b.id);
      }

      try {
        const resultados = await Promise.all(
          ids.map((id) =>
            admin.client
              .from("reservas")
              .update({ estado: "confirmada", estado_pago: "pagado" })
              .eq("id", id),
          ),
        );

        const errores = resultados.map((r) => r.error).filter(Boolean);
        expect(errores).toHaveLength(3);
        for (const e of errores) expect(e!.message).toContain("Sin disponibilidad");

        const { data } = await serviceClient()
          .from("reservas")
          .select("estado")
          .in("id", ids);
        expect((data ?? []).filter((r) => r.estado === "confirmada")).toHaveLength(1);
      } finally {
        for (const id of ids) await deleteTestBooking(id);
      }
    });
  });

  // ============================================================
  // 4. guardar_espacio
  // ============================================================
  describe("4. guardar_espacio (atómica + updated_at)", () => {
    const campos = (nombre: string, descripcion = "") => ({
      nombre,
      descripcion,
      aforo_por_reserva: null,
      num_reservas_disponibles: 1,
      precio_hora: 0,
      es_gratuito: true,
      tipo: "normal",
      imagen_url: "/favicon.ico",
      activo: true,
      oculto: false,
    });

    it("un no administrador no puede guardar espacios", async () => {
      const user = await signIn("user");
      const nombre = `Espacio 017 no admin ${Date.now()}`;

      const { data, error } = await user.client.rpc("guardar_espacio", {
        p_espacio: campos(nombre),
        p_espacio_id: null,
        p_horarios: [{ dia_semana: 1, hora_inicio: "10:00:00", hora_fin: "11:00:00" }],
        p_roles: [],
        p_updated_at: null,
      });

      expect(error).toBeNull();
      const row = Array.isArray(data) ? data[0] : data;
      expect(row?.error).toContain("administrador");

      const { count } = await serviceClient()
        .from("espacios")
        .select("id", { count: "exact", head: true })
        .eq("nombre", nombre);
      expect(count).toBe(0);
    });

    it("guarda espacio, horarios y roles en una sola llamada", async () => {
      const admin = await signIn("admin");
      const nombre = `Espacio 017 atómico ${Date.now()}`;
      let id = "";

      try {
        const { data, error } = await admin.client.rpc("guardar_espacio", {
          p_espacio: campos(nombre, "Creado por la RPC atómica"),
          p_espacio_id: null,
          p_horarios: [
            { dia_semana: 1, hora_inicio: "10:00:00", hora_fin: "12:00:00" },
            { dia_semana: 3, hora_inicio: "10:00:00", hora_fin: "12:00:00" },
          ],
          p_roles: [],
          p_updated_at: null,
        });

        expect(error).toBeNull();
        const row = Array.isArray(data) ? data[0] : data;
        expect(row?.error).toBeNull();
        expect(row?.espacio).toBeTruthy();
        expect(row?.marca).toBeTruthy();
        id = row!.espacio as string;

        const { data: horarios } = await serviceClient()
          .from("espacio_horario")
          .select("dia_semana, hora_inicio, hora_fin")
          .eq("espacio_id", id)
          .order("dia_semana");
        expect(horarios).toHaveLength(2);
        expect(horarios?.[0]).toMatchObject({
          dia_semana: 1,
          hora_inicio: "10:00:00",
          hora_fin: "12:00:00",
        });

        // Editar: se reemplazan horarios y roles completos, en la misma
        // transacción, con la marca que trae el formulario.
        const { data: roles } = await serviceClient()
          .from("roles")
          .select("id")
          .order("nombre")
          .limit(1);
        const rolId = roles![0].id as string;
        const marca = row!.marca as string;

        const edit = await admin.client.rpc("guardar_espacio", {
          p_espacio: campos(nombre, "Editado"),
          p_espacio_id: id,
          p_horarios: [{ dia_semana: 5, hora_inicio: "17:00:00", hora_fin: "18:00:00" }],
          p_roles: [rolId],
          p_updated_at: marca,
        });
        expect(salioBien(edit)).toBe(true);

        const { data: horarios2 } = await serviceClient()
          .from("espacio_horario")
          .select("dia_semana, hora_inicio, hora_fin")
          .eq("espacio_id", id);
        expect(horarios2).toHaveLength(1);
        expect(horarios2?.[0]).toMatchObject({ dia_semana: 5 });

        const { data: roles2 } = await serviceClient()
          .from("espacio_roles")
          .select("rol_id")
          .eq("espacio_id", id);
        expect(roles2).toHaveLength(1);
        expect(roles2?.[0].rol_id).toBe(rolId);

        // El guardado refresca updated_at (trigger de la sección 1).
        const { data: despues } = await serviceClient()
          .from("espacios")
          .select("updated_at, descripcion")
          .eq("id", id)
          .single();
        expect(despues?.updated_at).not.toBe(marca);
        expect(despues?.descripcion).toBe("Editado");
      } finally {
        if (id) {
          await serviceClient().from("espacio_roles").delete().eq("espacio_id", id);
          await serviceClient().from("espacio_horario").delete().eq("espacio_id", id);
          await serviceClient().from("espacios").delete().eq("id", id);
        }
      }
    });

    it("avisa si el espacio cambió mientras lo editabas (updated_at)", async () => {
      const admin = await signIn("admin");
      const nombre = `Espacio 017 conflicto ${Date.now()}`;
      const horarios = [
        { dia_semana: 1, hora_inicio: "10:00:00", hora_fin: "12:00:00" },
      ];
      let id = "";

      try {
        const creada = await admin.client.rpc("guardar_espacio", {
          p_espacio: campos(nombre),
          p_espacio_id: null,
          p_horarios: horarios,
          p_roles: [],
          p_updated_at: null,
        });
        expect(salioBien(creada)).toBe(true);
        const filaCreada = Array.isArray(creada.data) ? creada.data[0] : creada.data;
        id = filaCreada!.espacio as string;
        const marcaVieja = filaCreada!.marca as string;

        // Otro editor guarda mientras el formulario está abierto.
        await serviceClient()
          .from("espacios")
          .update({ descripcion: "Guardado por otra persona" })
          .eq("id", id);

        const conflicto = await admin.client.rpc("guardar_espacio", {
          p_espacio: campos(nombre, "Intento con la marca vieja"),
          p_espacio_id: id,
          p_horarios: horarios,
          p_roles: [],
          p_updated_at: marcaVieja,
        });
        expect(salioBien(conflicto)).toBe(false);
        const filaConflicto = Array.isArray(conflicto.data)
          ? conflicto.data[0]
          : conflicto.data;
        expect(filaConflicto?.error).toContain("modificado por otra persona");

        // No se pisó el cambio ajeno.
        const { data: sinCambiar } = await serviceClient()
          .from("espacios")
          .select("descripcion")
          .eq("id", id)
          .single();
        expect(sinCambiar?.descripcion).toBe("Guardado por otra persona");

        // Con la marca actualizada, sí guarda.
        const { data: actual } = await serviceClient()
          .from("espacios")
          .select("updated_at")
          .eq("id", id)
          .single();
        const ok = await admin.client.rpc("guardar_espacio", {
          p_espacio: campos(nombre, "Guardado con la marca actual"),
          p_espacio_id: id,
          p_horarios: horarios,
          p_roles: [],
          p_updated_at: actual!.updated_at as string,
        });
        expect(salioBien(ok)).toBe(true);
      } finally {
        if (id) {
          await serviceClient().from("espacio_roles").delete().eq("espacio_id", id);
          await serviceClient().from("espacio_horario").delete().eq("espacio_id", id);
          await serviceClient().from("espacios").delete().eq("id", id);
        }
      }
    });
  });

  // ============================================================
  // 5. actualizar_roles_usuario
  // ============================================================
  describe("5. actualizar_roles_usuario (atómica)", () => {
    it("un no administrador no puede cambiar roles", async () => {
      const user = await signIn("user");
      const { data: antes } = await serviceClient()
        .from("usuario_roles")
        .select("rol_id")
        .eq("usuario_id", user.user.id);

      const { data, error } = await user.client.rpc("actualizar_roles_usuario", {
        p_usuario_id: user.user.id,
        p_role_ids: [],
      });

      expect(error).toBeNull();
      expect(data as string).toContain("administrador");

      const { data: despues } = await serviceClient()
        .from("usuario_roles")
        .select("rol_id")
        .eq("usuario_id", user.user.id);
      expect(despues).toHaveLength((antes ?? []).length);
    });

    it("cambia los roles de un usuario en una sola llamada", async () => {
      const admin = await signIn("admin");
      const other = await signIn("other");

      const { data: roles } = await serviceClient()
        .from("roles")
        .select("id, nombre")
        .order("nombre");
      const { data: antes } = await serviceClient()
        .from("usuario_roles")
        .select("rol_id")
        .eq("usuario_id", other.user.id);

      try {
        const objetivo = roles![0];
        const { data, error } = await admin.client.rpc("actualizar_roles_usuario", {
          p_usuario_id: other.user.id,
          p_role_ids: [objetivo.id],
        });

        expect(error).toBeNull();
        expect(data).toBeNull(); // NULL = sin errores

        const { data: despues } = await serviceClient()
          .from("usuario_roles")
          .select("rol_id")
          .eq("usuario_id", other.user.id);
        expect(despues).toHaveLength(1);
        expect(despues?.[0].rol_id).toBe(objetivo.id);

        // Un id de rol inexistente no deja el cambio a medias.
        const malo = await admin.client.rpc("actualizar_roles_usuario", {
          p_usuario_id: other.user.id,
          p_role_ids: ["00000000-0000-4000-8000-000000000000"],
        });
        expect(malo.error).toBeNull();
        expect(malo.data as string).toContain("no existe");

        const { data: trasFallo } = await serviceClient()
          .from("usuario_roles")
          .select("rol_id")
          .eq("usuario_id", other.user.id);
        expect(trasFallo).toHaveLength(1);
        expect(trasFallo?.[0].rol_id).toBe(objetivo.id);
      } finally {
        await serviceClient()
          .from("usuario_roles")
          .delete()
          .eq("usuario_id", other.user.id);
        for (const r of antes ?? []) {
          await serviceClient()
            .from("usuario_roles")
            .insert({ usuario_id: other.user.id, rol_id: r.rol_id });
        }
      }
    });
  });
});
