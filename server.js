// Servicio intermedio · Ficha de Diagnóstico y Puesta en Marcha · Parada de Planta (versión operativa, preparación local)
// Node 20+, sin dependencias. Sirve la app (public/) y la API.
// El navegador nunca ve credenciales de Odoo: solo habla con este servicio.
//
// Usuarios y contraseñas:
//   Comparte la tabla x_hys_inspector de Odoo (solo usuarios activos con x_acceso_parada_planta = True).
//   - Operarios: eligen su nombre de esa lista e ingresan su contraseña de la app (x_hys_password).
//   - Rodrigo González (id 6 / RODRIGO_ID): ingresa con su mismo usuario y contraseña de esa tabla para autorizar.
//
// Variables de entorno:
//   PORT                 puerto (por defecto 8790)
//   ALMACEN              "local" (por defecto): guarda en datos-demo/ (simulado, NO toca Odoo)
//                        "odoo": guarda en Odoo (preparado, NO aplicado)
//   USUARIOS_ODOO        "1" para leer usuarios de x_hys_inspector desde Odoo (por defecto usa fuente local de demo)
//   RODRIGO_ID           id en x_hys_inspector con permiso para autorizar (por defecto 6)
//   SESION_SECRETO       secreto HMAC para firmar tokens de sesión
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearAlmacenLocal } from "./almacen-local.js";
import { crearAlmacenOdoo } from "./almacen-odoo.js";
import { crearFuenteUsuariosLocal, crearFuenteUsuariosOdoo, crearGestorAcceso, ErrorAcceso } from "./usuarios-parada.js";
import { catalogoEstaticoOrdenado, leerCatalogoEstatico } from "./equipos-catalogo.js";

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PUBLICO = path.join(RAIZ, "public");
const EQUIPOS_ESTATICOS = catalogoEstaticoOrdenado(leerCatalogoEstatico());
const CACHE_EQUIPOS_MS = 5 * 60 * 1000;
const TIMEOUT_EQUIPOS_MS = 8000;
const TIPO = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json; charset=utf-8" };
const MAX_CUERPO = 25e6;
const MAX_FOTOS = 10;

const CORS_ORIGINS = new Set(String(process.env.CORS_ORIGINS || "https://arme-parada-planta.onrender.com,https://arme-parada-planta-api.onrender.com").split(",").map((s) => s.trim()).filter(Boolean));
function aplicarCors(q, r) {
  const orig = String(q.headers.origin || "");
  if (orig && CORS_ORIGINS.has(orig)) {
    r.setHeader("access-control-allow-origin", orig);
    r.setHeader("vary", "Origin");
    r.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    r.setHeader("access-control-allow-headers", "Content-Type,Authorization,X-Sesion-Parada");
  }
}
const json = (r, c, o) => { r.writeHead(c, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); r.end(JSON.stringify(o)); };
function cuerpo(q, max = MAX_CUERPO) {
  return new Promise((ok, mal) => {
    const partes = []; let n = 0;
    q.on("data", (d) => { n += d.length; if (n > max) { mal(Object.assign(new Error("La ficha es demasiado grande"), { codigo: 413 })); q.destroy(); } else partes.push(d); });
    q.on("end", () => { try { ok(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { mal(Object.assign(new Error("Datos ilegibles"), { codigo: 400 })); } });
    q.on("error", mal);
  });
}

const DATA_IMG = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/;
const txt = (v, max = 4000) => String(v == null ? "" : v).trim().slice(0, max);
export const ESTADOS_JORNADA = ["terminado", "en_proceso", "detenido_repuesto", "detenido_otro"];
const ESTADOS_FINALES = ["Operativo", "Operativo con observaciones", "Fuera de servicio"];
const jornadaDetenida = (j) => j === "detenido_repuesto" || j === "detenido_otro";

let CATALOGO_EQUIPOS = EQUIPOS_ESTATICOS;
let IDS_EQUIPOS = new Set(CATALOGO_EQUIPOS.map((e) => Number(e.id)));

export function catalogoEquiposActual() {
  return CATALOGO_EQUIPOS;
}

export function actualizarCatalogoEquipos(lista) {
  if (!Array.isArray(lista) || !lista.length) return CATALOGO_EQUIPOS;
  CATALOGO_EQUIPOS = lista;
  IDS_EQUIPOS = new Set(CATALOGO_EQUIPOS.map((e) => Number(e.id)));
  return CATALOGO_EQUIPOS;
}

export function validarFicha(b) {
  const e = [];
  if (!IDS_EQUIPOS.has(Number(b.equipo_id))) e.push("Elegí un equipo de la lista de la parada de planta");
  if (!txt(b.tecnico)) e.push("Ingresá el nombre del técnico");
  if (!txt(b.problema)) e.push("Describí el problema reportado");
  const jornada = txt(b.estado_jornada, 40);
  if (!ESTADOS_JORNADA.includes(jornada)) e.push("Elegí el estado del equipo al finalizar la jornada");
  if (jornadaDetenida(jornada) && !txt(b.pendiente_jornada)) e.push("Indicá los problemas encontrados o qué falta");
  if (jornada === "terminado") {
    if (!ESTADOS_FINALES.includes(b.estado)) e.push("Elegí el estado final del equipo");
  } else if (b.estado && !ESTADOS_FINALES.includes(b.estado)) {
    e.push("Elegí el estado final del equipo");
  }
  if (!DATA_IMG.test(String(b.firma_tecnico || ""))) e.push("Falta la firma del técnico");
  if (b.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(b.fecha)) e.push("Fecha inválida");
  const fotos = Array.isArray(b.fotos) ? b.fotos : [];
  if (fotos.length > MAX_FOTOS) e.push("Se permiten hasta " + MAX_FOTOS + " fotos por ficha");
  if (fotos.some((f) => !f || !DATA_IMG.test(String(f.datos || "")))) e.push("Alguna foto no es una imagen válida");
  return e;
}

function normalizarFicha(b, usuario) {
  const eq = CATALOGO_EQUIPOS.find((x) => Number(x.id) === Number(b.equipo_id));
  return {
    equipo_id: Number(b.equipo_id), equipo_nombre: eq.nombre,
    ubicacion: txt(b.ubicacion, 300), fecha: b.fecha || "", horario: txt(b.horario, 5),
    tecnico_id: usuario.id, tecnico: usuario.nombre, motivo: txt(b.motivo, 500),
    problema: txt(b.problema), hallazgos: txt(b.hallazgos),
    repuestos: (Array.isArray(b.repuestos) ? b.repuestos : []).slice(0, 50).map((r) => ({ nombre: txt(r.nombre, 300), cant: txt(r.cant, 30), obs: txt(r.obs, 500) })).filter((r) => r.nombre || r.cant || r.obs),
    tareas: txt(b.tareas),
    estado_jornada: ESTADOS_JORNADA.includes(txt(b.estado_jornada, 40)) ? txt(b.estado_jornada, 40) : "",
    pendiente_jornada: txt(b.pendiente_jornada),
    aviso_gerente: Boolean(b.aviso_gerente),
    fotos: (Array.isArray(b.fotos) ? b.fotos : []).map((f) => ({ nombre: txt(f.nombre, 200) || "foto.jpg", datos: f.datos })),
    vacio: txt(b.estado_jornada, 40) === "terminado" ? txt(b.vacio, 40) : "",
    carga: txt(b.estado_jornada, 40) === "terminado" ? txt(b.carga, 40) : "",
    resultado: txt(b.estado_jornada, 40) === "terminado" ? txt(b.resultado, 40) : "",
    seguridad: txt(b.estado_jornada, 40) === "terminado" ? txt(b.seguridad) : "",
    estado: txt(b.estado_jornada, 40) === "terminado" ? (b.estado || "") : "",
    firma_tecnico: b.firma_tecnico,
    enviado_cliente: txt(b.enviado, 20),
  };
}

function extraerToken(q) {
  const auth = String(q.headers["authorization"] || "");
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return String(q.headers["x-sesion-parada"] || "").trim();
}

export function crearServidor(almacen, opciones = {}) {
  const gestor = opciones.gestorAcceso || crearGestorAcceso(
    opciones.fuenteUsuarios || (process.env.USUARIOS_ODOO === "1" || almacen.nombre === "odoo"
      ? crearFuenteUsuariosOdoo()
      : crearFuenteUsuariosLocal()),
    opciones
  );

  async function exigirSesion(q, r, { soloAutoriza = false } = {}) {
    const token = extraerToken(q);
    if (!token) { json(r, 401, { error: "Tenés que ingresar con tu usuario y contraseña de la app." }); return null; }
    const usuario = await gestor.verificar(token);
    if (!usuario) { json(r, 401, { error: "Tu sesión venció o no es válida. Volvé a ingresar." }); return null; }
    if (soloAutoriza && !usuario.puede_autorizar) {
      json(r, 403, { error: "Solo Rodrigo González puede acceder a la autorización de puesta en marcha." });
      return null;
    }
    return usuario;
  }

  if (almacen.nombre === "odoo" && !opciones.secreto && !process.env.SESION_SECRETO) {
    throw new Error("Falta SESION_SECRETO para modo producción con Odoo");
  }

  const cacheMs = Number(opciones.cacheEquiposMs ?? CACHE_EQUIPOS_MS);
  const timeoutMs = Number(opciones.timeoutEquiposMs ?? TIMEOUT_EQUIPOS_MS);
  let cacheEquipos = { lista: null, fuente: "estatico", ts: 0 };

  function conTimeout(promesa, ms) {
    let t;
    const timeout = new Promise((_, mal) => {
      t = setTimeout(() => mal(Object.assign(new Error("Tiempo de espera agotado al leer equipos"), { codigo: 504 })), ms);
    });
    return Promise.race([promesa, timeout]).finally(() => clearTimeout(t));
  }

  async function obtenerCatalogoEquipos({ refresh = false } = {}) {
    const ahora = Date.now();
    if (!refresh && cacheEquipos.lista && (ahora - cacheEquipos.ts) < cacheMs) {
      return { equipos: cacheEquipos.lista, fuente: cacheEquipos.fuente, cache: true };
    }
    const fallback = () => {
      const lista = EQUIPOS_ESTATICOS;
      actualizarCatalogoEquipos(lista);
      cacheEquipos = { lista, fuente: "estatico", ts: Date.now() };
      return { equipos: lista, fuente: "estatico", cache: false };
    };
    if (typeof almacen.listarEquipos !== "function") return fallback();
    try {
      const lista = await conTimeout(Promise.resolve().then(() => almacen.listarEquipos()), timeoutMs);
      if (!Array.isArray(lista) || !lista.length) return fallback();
      actualizarCatalogoEquipos(lista);
      const fuente = almacen.nombre === "odoo" ? "odoo" : "estatico";
      cacheEquipos = { lista, fuente, ts: Date.now() };
      return { equipos: lista, fuente, cache: false };
    } catch (e) {
      console.error("Catálogo de equipos: se usa el JSON estático.", e && e.message);
      return fallback();
    }
  }

  return http.createServer(async (q, r) => {
    aplicarCors(q, r);
    if (q.method === "OPTIONS") { r.writeHead(204); return r.end(); }
    const u = new URL(q.url, "http://x");
    const p = u.pathname;
    try {
      if (p === "/healthz") return json(r, 200, { ok: true, almacen: almacen.nombre, odoo_conectado: almacen.nombre === "odoo", fuente_usuarios: gestor.fuente });

      if (p === "/api/estado" && q.method === "GET")
        return json(r, 200, { almacen: almacen.nombre, odoo_conectado: almacen.nombre === "odoo", fuente_usuarios: gestor.fuente, responsable: "Rodrigo González" });

      if (p === "/api/equipos" && q.method === "GET") {
        const refresh = u.searchParams.get("refresh") === "1";
        return json(r, 200, await obtenerCatalogoEquipos({ refresh }));
      }

      if (p === "/api/usuarios" && q.method === "GET") {
        return json(r, 200, { usuarios: await gestor.listarUsuarios() });
      }

      if (p === "/api/ingreso" && q.method === "POST") {
        const b = await cuerpo(q, 16e3);
        const res = await gestor.ingresar(b);
        return json(r, 200, res);
      }

      if (p === "/api/sesion" && q.method === "GET") {
        const usuario = await exigirSesion(q, r);
        if (!usuario) return;
        return json(r, 200, { ok: true, usuario });
      }

      if (p === "/api/fichas" && q.method === "POST") {
        const usuario = await exigirSesion(q, r);
        if (!usuario) return;
        const b = await cuerpo(q);
        b.tecnico = usuario.nombre;
        await obtenerCatalogoEquipos();
        const err = validarFicha(b);
        if (err.length) return json(r, 422, { errores: err });
        const f = await almacen.crear(normalizarFicha(b, usuario));
        return json(r, 201, f);
      }

      // Listas: sin fotos ni firmas (livianas). Registro por equipo es de consulta.
      if (p === "/api/fichas" && q.method === "GET") {
        const paraRodrigo = u.searchParams.get("vista") === "rodrigo";
        const usuario = await exigirSesion(q, r, { soloAutoriza: paraRodrigo });
        if (!usuario) return;
        const fichas = await almacen.listar();
        if (paraRodrigo) return json(r, 200, { fichas });
        // El registro general recibe solo los datos que muestra.
        return json(r, 200, { fichas: fichas.map(f => ({
          numero: f.numero, equipo_id: f.equipo_id, equipo_nombre: f.equipo_nombre,
          tecnico: f.tecnico, fecha: f.fecha, estado: f.estado || "",
          estado_jornada: f.estado_jornada || "", pendiente_jornada: f.pendiente_jornada || "",
          aviso_gerente: Boolean(f.aviso_gerente),
          seguridad: f.seguridad, enviado: f.enviado,
          autorizacion: f.autorizacion ? {
            firma: Boolean(f.autorizacion.firma), decision: f.autorizacion.decision,
            fecha_hora: f.autorizacion.fecha_hora,
          } : null,
        })) });
      }
      if (p === "/api/proximo-numero" && q.method === "GET") return json(r, 200, { numero: await almacen.proximoNumero() });

      let m = p.match(/^\/api\/fichas\/([\w-]+)$/);
      if (m && q.method === "GET") {
        const usuario = await exigirSesion(q, r, { soloAutoriza: true });
        if (!usuario) return;
        const f = await almacen.obtener(m[1]);
        return f ? json(r, 200, f) : json(r, 404, { error: "No se encontró la ficha" });
      }
      m = p.match(/^\/api\/fichas\/([\w-]+)\/autorizacion$/);
      if (m && q.method === "POST") {
        const usuario = await exigirSesion(q, r, { soloAutoriza: true });
        if (!usuario) return;
        const b = await cuerpo(q, 3e6);
        const decision = b.decision === "No autoriza" ? "No autoriza" : "Autoriza";
        if (decision === "Autoriza") {
          if (!DATA_IMG.test(String(b.firma || ""))) return json(r, 422, { errores: ["Falta la firma para autorizar"] });
          if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(b.fecha_hora || ""))) return json(r, 422, { errores: ["Indicá la fecha y hora de puesta en marcha"] });
        } else if (!txt(b.obs)) return json(r, 422, { errores: ["Escribí el motivo en Observación"] });
        const actual = await almacen.obtener(m[1], { sinAdjuntos: true });
        if (!actual) return json(r, 404, { error: "No se encontró la ficha" });
        if (actual.autorizacion && actual.autorizacion.firma) return json(r, 409, { error: "La ficha ya fue autorizada" });
        const aut = { decision, responsable: "Rodrigo González", responsable_id: usuario.id, firma: decision === "Autoriza" ? b.firma : null, fecha_hora: txt(b.fecha_hora, 20), obs: txt(b.obs, 2000), registrado: new Date().toISOString() };
        return json(r, 200, await almacen.autorizar(m[1], aut));
      }

      if (p.startsWith("/api/")) return json(r, 404, { error: "No encontrado" });

      // Archivos estáticos
      let rel = decodeURIComponent(p === "/" ? "/index.html" : p);
      const archivo = path.normalize(path.join(PUBLICO, rel));
      if (!archivo.startsWith(PUBLICO)) { r.writeHead(403); return r.end(); }
      if (!fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) { r.writeHead(404); return r.end("No encontrado"); }
      r.writeHead(200, { "content-type": TIPO[path.extname(archivo)] || "application/octet-stream" });
      fs.createReadStream(archivo).pipe(r);
    } catch (e) {
      const c = e instanceof ErrorAcceso ? e.codigo : (e.codigo || 500);
      if (c >= 500) console.error("Error:", e.message);
      json(r, c, { error: c >= 500 ? "No se pudo completar la operación" : e.message });
    }
  });
}

export function crearAlmacen() {
  const modo = (process.env.ALMACEN || "local").toLowerCase();
  if (modo === "odoo") return crearAlmacenOdoo();
  return crearAlmacenLocal(process.env.DATOS_DIR || path.join(RAIZ, "datos-demo"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const puerto = Number(process.env.PORT || 8790);
  const almacen = crearAlmacen();
  const host = process.env.HOST || "0.0.0.0";
  crearServidor(almacen).listen(puerto, host, () => console.log("Ficha parada de planta · servicio en http://" + host + ":" + puerto + " · almacenamiento: " + almacen.nombre));
}
