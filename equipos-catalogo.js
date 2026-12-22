// Catálogo de equipos de planta: fusión Odoo + metadatos locales, orden y búsqueda.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
export const RUTA_CATALOGO = path.join(RAIZ, "public", "datos", "equipos.json");

export const IDS_EXCLUIDOS = [96, 97, 98, 99, 126, 143];
export const CATEGORIA_FLOTA = 2;
export const WORKCENTER_OBRA = 19;
export const CAMPOS_ODOO_EQUIPO = ["id", "name", "location_id", "workcenter_id", "category_id"];
export const DOMINIO_ODOO_EQUIPO = [
  ["category_id", "!=", CATEGORIA_FLOTA],
  ["workcenter_id", "!=", WORKCENTER_OBRA],
  ["id", "not in", IDS_EXCLUIDOS],
];

const IDS_EXCLUIDOS_SET = new Set(IDS_EXCLUIDOS);

export function leerCatalogoEstatico(ruta = RUTA_CATALOGO) {
  return JSON.parse(fs.readFileSync(ruta, "utf8"));
}

export function idMany2one(valor) {
  if (Array.isArray(valor)) {
    const n = Number(valor[0]);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  if (valor === false || valor == null || valor === "") return null;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function nombreMany2one(valor) {
  if (Array.isArray(valor)) return String(valor[1] || "").trim();
  if (valor === false || valor == null) return "";
  return String(valor).trim();
}

export function ordenarEquipos(lista) {
  return [...(lista || [])].sort((a, b) => {
    const ia = a && a.izaje ? 0 : 1;
    const ib = b && b.izaje ? 0 : 1;
    if (ia !== ib) return ia - ib;
    return String(a?.nombre || "").localeCompare(String(b?.nombre || ""), "es", { sensitivity: "base" });
  });
}

export function equipoExcluido(registro) {
  const id = Number(registro?.id);
  if (!Number.isInteger(id) || id <= 0) return true;
  if (IDS_EXCLUIDOS_SET.has(id)) return true;
  if (idMany2one(registro.category_id) === CATEGORIA_FLOTA) return true;
  if (idMany2one(registro.workcenter_id) === WORKCENTER_OBRA) return true;
  return false;
}

export function fusionarEquipos(registrosOdoo, catalogoEstatico) {
  const meta = new Map((catalogoEstatico || []).map((e) => [Number(e.id), e]));
  const fusionados = [];
  for (const r of registrosOdoo || []) {
    if (equipoExcluido(r)) continue;
    const id = Number(r.id);
    const base = meta.get(id) || {};
    const nombreOdoo = String(r.name || "").trim();
    const ubicOdoo = nombreMany2one(r.location_id);
    const sectorOdoo = nombreMany2one(r.workcenter_id);
    fusionados.push({
      id,
      nombre: base.nombre || nombreOdoo,
      nombre_odoo: nombreOdoo || base.nombre_odoo || base.nombre || "",
      ubicacion: ubicOdoo || base.ubicacion || "",
      sector: sectorOdoo || base.sector || "",
      puente: base.puente ?? null,
      registro: base.registro ?? null,
      izaje: Boolean(base.izaje),
    });
  }
  return ordenarEquipos(fusionados);
}

export function normalizarBusqueda(texto) {
  return String(texto == null ? "" : texto).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function textoBusquedaEquipo(equipo) {
  const e = equipo || {};
  return [e.nombre, e.nombre_odoo, e.ubicacion, e.sector, e.puente, e.registro, e.id]
    .map((v) => (v == null ? "" : String(v)))
    .join(" ");
}

export function equipoCoincide(equipo, consulta) {
  const q = normalizarBusqueda(consulta).trim();
  if (!q) return true;
  return normalizarBusqueda(textoBusquedaEquipo(equipo)).includes(q);
}

export function filtrarEquipos(lista, consulta) {
  return (lista || []).filter((e) => equipoCoincide(e, consulta));
}

export function catalogoEstaticoOrdenado(catalogo = leerCatalogoEstatico()) {
  return ordenarEquipos(catalogo);
}
