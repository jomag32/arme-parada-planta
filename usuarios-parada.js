// Usuarios de Parada de Planta · comparte la tabla x_hys_inspector de Odoo.
// Filtra solo usuarios activos con x_acceso_parada_planta = True.
// Nunca expone x_hys_password al navegador ni a los logs.
import crypto from "node:crypto";

const VIGENCIA_MS = 12 * 3600 * 1000; // 12 horas
const FALLOS_MAX = 8;
const FALLOS_VENTANA_MS = 15 * 60 * 1000;

export const normalizarClave = (c) => String(c ?? "").normalize("NFC").trim();

const normalizarLegajo = (l) => { const s = String(l ?? "").trim(); return /^\d+$/.test(s) ? String(Number(s)) : s.toUpperCase(); };

/**
 * Contraseñas de respaldo del entorno (Render), igual que HyS: HYS_PWD_<legajo> y HYS_LOGIN_PASSWORDS.
 * Nunca se exponen al navegador ni a los logs.
 */
export function leerClavesEntorno(env = process.env) {
  const m = new Map();
  if (env.HYS_LOGIN_PASSWORDS) {
    try {
      for (const [l, c] of Object.entries(JSON.parse(env.HYS_LOGIN_PASSWORDS))) if (normalizarClave(c)) m.set(normalizarLegajo(l), normalizarClave(c));
    } catch (e) { console.warn("HYS_LOGIN_PASSWORDS no es un JSON válido; se ignora"); }
  }
  for (const [k, v] of Object.entries(env)) {
    const x = /^HYS_PWD_(.+)$/.exec(k);
    if (x && normalizarClave(v)) m.set(normalizarLegajo(x[1]), normalizarClave(v));
  }
  return m;
}

/** Contraseña efectiva: x_hys_password de Odoo si no está vacío; si no, la de respaldo del entorno para su legajo. */
export function claveEfectiva(u, envMap = leerClavesEntorno()) {
  const crudo = u?.x_hys_password;
  const deOdoo = (crudo === false || crudo == null) ? "" : normalizarClave(crudo);
  if (deOdoo) return deOdoo;
  const legajo = normalizarLegajo(u?.x_legajo || "");
  return legajo ? (envMap.get(legajo) || "") : "";
}

const b64 = (b) => Buffer.from(b).toString("base64url");
const igualSeguro = (a, b) => {
  const ha = crypto.createHash("sha256").update(String(a), "utf8").digest();
  const hb = crypto.createHash("sha256").update(String(b), "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
};

export class ErrorAcceso extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

/** Fuente local de demostración (no toca Odoo). Espeja el esquema de x_hys_inspector. */
export function crearFuenteUsuariosLocal(listaCustom = null, env = process.env) {
  const claveRodrigoDemo = normalizarClave(env.DEMO_CLAVE_RODRIGO || "demo-rodrigo");
  const claveOperarioDemo = normalizarClave(env.DEMO_CLAVE_OPERARIO || "demo-operario");
  const base = listaCustom || [
    { id: 6, x_name: "GONZALEZ RODRIGO ELIEZER", x_legajo: "0005", x_rol: "encargado", x_active: true, x_acceso_hys: true, x_acceso_parada_planta: true, x_hys_password: claveRodrigoDemo },
    { id: 901, x_name: "OPERARIO DE PRUEBA (DEMO)", x_legajo: "9001", x_rol: "operario", x_active: true, x_acceso_hys: false, x_acceso_parada_planta: true, x_hys_password: claveOperarioDemo },
    { id: 2, x_name: "MIÑOS FIAMA (SOLO HYS)", x_legajo: "0001", x_rol: "inspector", x_active: true, x_acceso_hys: true, x_acceso_parada_planta: false, x_hys_password: "solo-hys-no-entra" },
    { id: 4, x_name: "FONTANA DIEGO (INACTIVO)", x_legajo: "0003", x_rol: "inspector", x_active: false, x_acceso_hys: true, x_acceso_parada_planta: true, x_hys_password: "inactivo-no-entra" },
  ];
  return {
    nombre: "local-demo",
    async listar() {
      return base
        .filter((u) => u.x_active === true && u.x_acceso_parada_planta === true)
        .map(({ id, x_name, x_legajo, x_rol }) => ({ id, x_name, x_legajo, x_rol }))
        .sort((a, b) => a.x_name.localeCompare(b.x_name, "es"));
    },
    async buscarPorId(id) {
      const u = base.find((r) => r.id === Number(id) && r.x_active === true && r.x_acceso_parada_planta === true);
      return u ? { ...u } : null;
    },
  };
}

/** Fuente Odoo (x_hys_inspector). Solo lectura. Requiere ODOO_URL, ODOO_DB, ODOO_USER, ODOO_API_KEY. */
export function crearFuenteUsuariosOdoo(env = process.env) {
  const url = (env.ODOO_URL || "").replace(/\/$/, "");
  const db = env.ODOO_DB || "";
  const user = env.ODOO_USER || "";
  const key = env.ODOO_API_KEY || "";
  if (!url || !db || !user || !key) throw new Error("Faltan ODOO_URL, ODOO_DB, ODOO_USER u ODOO_API_KEY para usuarios Odoo");

  let uid = null;
  async function rpc(service, method, args) {
    const r = await fetch(url + "/jsonrpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: Date.now() }),
    });
    const d = await r.json();
    if (d.error) throw new Error(d.error.data?.message || d.error.message || "Error de Odoo");
    return d.result;
  }
  async function ejecutar(modelo, metodo, args, kwargs = {}) {
    if (!uid) uid = await rpc("common", "authenticate", [db, user, key, {}]);
    if (!uid) throw new Error("No se pudo autenticar en Odoo");
    return rpc("object", "execute_kw", [db, uid, key, modelo, metodo, args, kwargs]);
  }

  return {
    nombre: "odoo-x_hys_inspector",
    async listar() {
      const regs = await ejecutar(
        "x_hys_inspector",
        "search_read",
        [[["x_active", "=", true], ["x_acceso_parada_planta", "=", true]]],
        { fields: ["id", "x_name", "x_legajo", "x_rol"], order: "x_name, id" }
      );
      return regs;
    },
    async buscarPorId(id) {
      const regs = await ejecutar(
        "x_hys_inspector",
        "search_read",
        [[["id", "=", Number(id)], ["x_active", "=", true], ["x_acceso_parada_planta", "=", true]]],
        { fields: ["id", "x_name", "x_legajo", "x_rol", "x_hys_password"], limit: 1 }
      );
      return regs[0] || null;
    },
  };
}

export function crearGestorAcceso(fuente, opciones = {}) {
  const secreto = opciones.secreto || process.env.SESION_SECRETO || "parada-planta-demo-local-secreto";
  const rodrigoId = Number(opciones.rodrigoId ?? process.env.RODRIGO_ID ?? 6);
  const ahora = opciones.ahora || (() => Date.now());
  const fallos = new Map();

  const aPublico = (u) => ({
    id: u.id,
    nombre: String(u.x_name || "").trim(),
    legajo: u.x_legajo ? String(u.x_legajo).trim() : null,
    rol: u.x_rol || "operario",
    puede_autorizar: Number(u.id) === rodrigoId,
  });

  const llave = (id, clave) =>
    crypto.createHmac("sha256", secreto).update(`parada-sesion|${id}|${clave}`, "utf8").digest();
  const firmar = (datos, k) => crypto.createHmac("sha256", k).update(datos).digest("base64url");

  function bloqueado(id) {
    const f = fallos.get(id);
    if (!f || ahora() - f.desde > FALLOS_VENTANA_MS) { fallos.delete(id); return false; }
    return f.n >= FALLOS_MAX;
  }
  function registrarFallo(id) {
    const f = fallos.get(id);
    if (!f || ahora() - f.desde > FALLOS_VENTANA_MS) fallos.set(id, { n: 1, desde: ahora() });
    else f.n++;
  }

  return {
    fuente: fuente.nombre,
    async listarUsuarios() {
      const regs = await fuente.listar();
      return regs.map(aPublico);
    },
    async ingresar({ usuario_id, clave } = {}) {
      const id = Number(usuario_id);
      if (!Number.isInteger(id) || id <= 0) throw new ErrorAcceso(400, "Elegí tu nombre de la lista.");
      if (bloqueado(id)) throw new ErrorAcceso(429, "Demasiados intentos fallidos. Esperá unos minutos.");
      const u = await fuente.buscarPorId(id);
      if (!u) throw new ErrorAcceso(403, "Este usuario no está activo o no tiene acceso a Parada de planta.");
      const esperada = claveEfectiva(u);
      if (!esperada) throw new ErrorAcceso(403, "Este usuario no tiene contraseña de app configurada.");
      const dada = normalizarClave(clave);
      if (!dada || !igualSeguro(dada, esperada)) {
        registrarFallo(id);
        throw new ErrorAcceso(401, dada ? "Contraseña incorrecta." : "Ingresá tu contraseña.");
      }
      fallos.delete(id);
      const vence = ahora() + VIGENCIA_MS;
      const datos = b64(JSON.stringify({ i: u.id, e: vence }));
      const token = `${datos}.${firmar(datos, llave(u.id, esperada))}`;
      return { token, vence: new Date(vence).toISOString(), usuario: aPublico(u) };
    },
    async verificar(token) {
      const [datos, firma] = String(token || "").split(".");
      if (!datos || !firma) return null;
      let p;
      try { p = JSON.parse(Buffer.from(datos, "base64url").toString("utf8")); } catch (e) { return null; }
      if (!Number.isInteger(p?.i) || !(p.e > ahora())) return null;
      const u = await fuente.buscarPorId(p.i);
      if (!u) return null;
      const esperada = claveEfectiva(u);
      if (!esperada) return null;
      const esperadaFirma = firmar(datos, llave(u.id, esperada));
      if (!igualSeguro(firma, esperadaFirma)) return null;
      return aPublico(u);
    },
  };
}
