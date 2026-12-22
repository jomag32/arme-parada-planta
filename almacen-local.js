// Almacenamiento SIMULADO local para la demostración. No se conecta a Odoo.
// datos-demo/fichas.json guarda los datos; datos-demo/adjuntos/ guarda fotos y firmas como archivos.
import fs from "node:fs";
import path from "node:path";
import { catalogoEstaticoOrdenado } from "./equipos-catalogo.js";

const pad = (n) => "FPP-" + String(n).padStart(4, "0");
function partirDataUrl(d) {
  const m = /^data:(image\/[a-z]+);base64,(.*)$/s.exec(String(d || ""));
  if (!m) return null;
  const ext = m[1] === "image/png" ? "png" : m[1] === "image/webp" ? "webp" : "jpg";
  return { mime: m[1], ext, buf: Buffer.from(m[2], "base64") };
}

export function crearAlmacenLocal(dir) {
  const archivo = path.join(dir, "fichas.json");
  const adj = path.join(dir, "adjuntos");
  fs.mkdirSync(adj, { recursive: true });
  const leer = () => (fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, "utf8")) : { fichas: [] });
  const guardar = (db) => { const tmp = archivo + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(db, null, 1)); fs.renameSync(tmp, archivo); };
  const escribirAdj = (id, nombre, dataUrl) => {
    const p = partirDataUrl(dataUrl); if (!p) return null;
    const d = path.join(adj, id); fs.mkdirSync(d, { recursive: true });
    const nom = nombre + "." + p.ext; fs.writeFileSync(path.join(d, nom), p.buf);
    return nom;
  };
  const leerAdj = (id, nom) => {
    if (!nom) return null;
    const f = path.join(adj, id, nom); if (!fs.existsSync(f)) return null;
    const ext = path.extname(nom).slice(1);
    return "data:image/" + (ext === "jpg" ? "jpeg" : ext) + ";base64," + fs.readFileSync(f).toString("base64");
  };
  const conJornada = (f) => ({
    ...f,
    estado_jornada: f.estado_jornada || "",
    pendiente_jornada: f.pendiente_jornada || "",
    aviso_gerente: Boolean(f.aviso_gerente),
    estado: f.estado || "",
  });
  const resumen = (f) => ({ ...conJornada(f), fotos: (f.fotos || []).map((x) => ({ nombre: x.nombre })), firma_tecnico: undefined, autorizacion: f.autorizacion ? { ...f.autorizacion, firma: f.autorizacion.firma_archivo ? true : null } : null, cant_fotos: (f.fotos || []).length });
  const completo = (f, sinAdjuntos) => sinAdjuntos ? resumen(f) : ({
    ...conJornada(f),
    fotos: (f.fotos || []).map((x) => ({ nombre: x.nombre, datos: leerAdj(f.id, x.archivo) })),
    firma_tecnico: leerAdj(f.id, f.firma_tecnico_archivo),
    autorizacion: f.autorizacion ? { ...f.autorizacion, firma: f.autorizacion.firma_archivo ? leerAdj(f.id, f.autorizacion.firma_archivo) : null } : null,
  });

  return {
    nombre: "simulado_local",
    async listarEquipos() { return catalogoEstaticoOrdenado(); },
    async proximoNumero() { return pad(leer().fichas.length + 1); },
    async crear(datos) {
      const db = leer();
      const n = db.fichas.reduce((mx, f) => Math.max(mx, parseInt(String(f.numero).replace(/\D/g, ""), 10) || 0), 0) + 1;
      const id = "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const { fotos, firma_tecnico, ...resto } = datos;
      const f = {
        id, numero: pad(n), ...resto,
        estado_jornada: resto.estado_jornada || "",
        pendiente_jornada: resto.pendiente_jornada || "",
        aviso_gerente: Boolean(resto.aviso_gerente),
        estado: resto.estado || "",
        fotos: fotos.map((x, i) => ({ nombre: x.nombre, archivo: escribirAdj(id, "foto_" + (i + 1), x.datos) })),
        firma_tecnico_archivo: escribirAdj(id, "firma_tecnico", firma_tecnico),
        enviado: datos.enviado_cliente || new Date().toISOString().slice(0, 16),
        recibido: new Date().toISOString(),
        autorizacion: null,
      };
      db.fichas.push(f); guardar(db);
      return completo(f, false);
    },
    async listar() { return leer().fichas.map(resumen); },
    async obtener(id, op = {}) { const f = leer().fichas.find((x) => x.id === id); return f ? completo(f, op.sinAdjuntos) : null; },
    async autorizar(id, aut) {
      const db = leer();
      const f = db.fichas.find((x) => x.id === id);
      const { firma, ...resto } = aut;
      f.autorizacion = { ...resto, firma_archivo: firma ? escribirAdj(id, "firma_responsable", firma) : null };
      guardar(db);
      return completo(f, false);
    },
  };
}
