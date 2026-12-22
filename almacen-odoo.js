// Almacenamiento en Odoo producción · modelos x_parada_ficha y x_parada_ficha_repuesto.
// Credenciales solo por variables de entorno: ODOO_URL, ODOO_DB, ODOO_USER, ODOO_API_KEY.
import { CAMPOS_ODOO_EQUIPO, DOMINIO_ODOO_EQUIPO, fusionarEquipos, leerCatalogoEstatico } from "./equipos-catalogo.js";

const M_FICHA = "x_parada_ficha";
const M_REP = "x_parada_ficha_repuesto";
const PROYECTO_ID = 477;

const SEL_ESTADO = { "Operativo": "operativo", "Operativo con observaciones": "operativo_obs", "Fuera de servicio": "fuera_servicio" };
const SEL_PRUEBA = { "OK": "ok", "No conforme": "no_conforme", "No aplica": "no_aplica" };
const SEL_RESULTADO = { "Satisfactorio": "satisfactorio", "Con observaciones": "con_observaciones", "No satisfactorio": "no_satisfactorio" };
export const ESTADOS_JORNADA_ODOO = ["terminado", "en_proceso", "detenido_repuesto", "detenido_otro"];
const inv = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const INV_ESTADO = inv(SEL_ESTADO), INV_PRUEBA = inv(SEL_PRUEBA), INV_RESULTADO = inv(SEL_RESULTADO);
const textoOdoo = (v) => (v == null || v === false ? "" : String(v));
export function estadoJornadaDesdeOdoo(v) {
  const s = textoOdoo(v);
  return ESTADOS_JORNADA_ODOO.includes(s) ? s : "";
}
export function mapearJornadaOdoo(r = {}) {
  return {
    estado_jornada: estadoJornadaDesdeOdoo(r.x_estado_jornada),
    pendiente_jornada: textoOdoo(r.x_pendiente_jornada),
    aviso_gerente: Boolean(r.x_aviso_gerente),
  };
}
export function valoresJornadaOdoo(d = {}) {
  const jornada = estadoJornadaDesdeOdoo(d.estado_jornada);
  return {
    x_estado_jornada: jornada || false,
    x_pendiente_jornada: textoOdoo(d.pendiente_jornada),
    x_aviso_gerente: Boolean(d.aviso_gerente),
  };
}

const b64 = (dataUrl) => { const m = /^data:image\/[a-z0-9+.-]+;base64,(.*)$/is.exec(String(dataUrl || "")); return m ? m[1] : false; };
const mimeDe = (dataUrl) => { const m = /^data:(image\/[a-z0-9+.-]+);base64,/i.exec(String(dataUrl || "")); return m ? m[1].toLowerCase() : "image/jpeg"; };

// Odoo guarda datetime en UTC; la app usa hora local de Argentina (UTC-3, sin horario de verano).
const aUtc = (local) => {
  if (!local) return false;
  const s = String(local).trim();
  const d = new Date(s.length === 16 ? s + ":00-03:00" : (/[Z+-]\d\d:?\d\d$/.test(s) ? s : s + "-03:00"));
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 19).replace("T", " ");
};
const aLocal = (utc) => {
  if (!utc) return "";
  const d = new Date(String(utc).replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCHours(d.getUTCHours() - 3);
  return d.toISOString().slice(0, 16);
};

function crearRpc() {
  const url = (process.env.ODOO_URL || "").replace(/\/+$/, ""), db = process.env.ODOO_DB, usuario = process.env.ODOO_USER, clave = process.env.ODOO_API_KEY;
  if (!url || !db || !usuario || !clave) throw new Error("Faltan variables de Odoo");
  let uid = null, id = 0;
  async function rpc(service, method, args) {
    const r = await fetch(url + "/jsonrpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", id: ++id, params: { service, method, args } }),
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw new Error("Odoo respondió HTTP " + r.status);
    const j = await r.json();
    if (j.error) throw new Error("Odoo: " + (j.error.data?.message || j.error.data?.name || j.error.message || "error"));
    return j.result;
  }
  return async function ejecutar(modelo, metodo, args = [], kwargs = {}) {
    if (!uid) { uid = await rpc("common", "authenticate", [db, usuario, clave, {}]); if (!uid) throw new Error("Odoo rechazó el usuario de servicio"); }
    return rpc("object", "execute_kw", [db, uid, clave, modelo, metodo, args, kwargs]);
  };
}

export const CAMPOS_FICHA_ODOO = [
  "id", "x_name", "x_equipo_id", "x_ubicacion", "x_fecha", "x_horario", "x_tecnico", "x_motivo",
  "x_problema", "x_hallazgos", "x_tareas", "x_estado_jornada", "x_pendiente_jornada", "x_aviso_gerente",
  "x_prueba_vacio", "x_prueba_carga", "x_resultado",
  "x_obs_seguridad", "x_estado_final", "x_enviado", "x_estado_autorizacion", "x_aut_decision",
  "x_aut_responsable", "x_aut_fecha_hora", "x_aut_obs", "x_repuesto_ids", "x_foto_ids",
];
const CAMPOS = CAMPOS_FICHA_ODOO;

export function crearAlmacenOdoo() {
  const ejecutar = crearRpc();
  const idDe = (r) => "o" + r.id;
  const numDe = (id) => Number(String(id).replace(/^o/, ""));

  async function adjuntosDe(ids) {
    if (!ids.length) return [];
    return ejecutar("ir.attachment", "search_read", [[["id", "in", ids]]], { fields: ["id", "name", "mimetype", "datas", "description"] });
  }
  async function aFicha(r, conAdjuntos) {
    const reps = r.x_repuesto_ids?.length ? await ejecutar(M_REP, "read", [r.x_repuesto_ids], { fields: ["x_nombre", "x_cantidad", "x_observacion"] }) : [];
    let fotos = [], firmaTec = null, firmaResp = null;
    const idsAdj = [...(r.x_foto_ids || [])];
    if (conAdjuntos) {
      const [full] = await ejecutar(M_FICHA, "read", [[r.id]], { fields: ["x_firma_tecnico", "x_aut_firma"] });
      const adjs = await adjuntosDe(idsAdj);
      fotos = adjs.map((a) => ({ nombre: a.name, datos: "data:" + (a.mimetype || "image/jpeg") + ";base64," + a.datas }));
      firmaTec = full.x_firma_tecnico ? "data:image/png;base64," + full.x_firma_tecnico : null;
      firmaResp = full.x_aut_firma ? "data:image/png;base64," + full.x_aut_firma : null;
    } else fotos = idsAdj.map(() => ({ nombre: "foto" }));
    const est = r.x_estado_autorizacion;
    const respNombre = r.x_aut_responsable || "Rodrigo González";
    const autorizacion = est === "autorizada"
      ? { decision: "Autoriza", responsable: respNombre, firma: conAdjuntos ? firmaResp : true, fecha_hora: aLocal(r.x_aut_fecha_hora), obs: r.x_aut_obs || "" }
      : est === "no_autorizada"
        ? { decision: "No autoriza", responsable: respNombre, firma: null, fecha_hora: aLocal(r.x_aut_fecha_hora), obs: r.x_aut_obs || "" }
        : null;
    return {
      id: idDe(r), numero: r.x_name || ("FPP-" + String(r.id).padStart(4, "0")),
      equipo_id: r.x_equipo_id ? r.x_equipo_id[0] : null, equipo_nombre: r.x_equipo_id ? r.x_equipo_id[1] : "",
      ubicacion: r.x_ubicacion || "", fecha: r.x_fecha || "", horario: r.x_horario || "", tecnico: r.x_tecnico || "", motivo: r.x_motivo || "",
      problema: r.x_problema || "", hallazgos: r.x_hallazgos || "", tareas: r.x_tareas || "",
      ...mapearJornadaOdoo(r),
      repuestos: reps.map((x) => ({ nombre: x.x_nombre || "", cant: x.x_cantidad ? String(x.x_cantidad) : "", obs: x.x_observacion || "" })),
      fotos, cant_fotos: idsAdj.length,
      vacio: INV_PRUEBA[r.x_prueba_vacio] || "", carga: INV_PRUEBA[r.x_prueba_carga] || "", resultado: INV_RESULTADO[r.x_resultado] || "",
      seguridad: r.x_obs_seguridad || "", estado: INV_ESTADO[r.x_estado_final] || "",
      firma_tecnico: firmaTec, enviado: aLocal(r.x_enviado), autorizacion,
    };
  }

  return {
    nombre: "odoo",
    async listarEquipos() {
      const registros = await ejecutar("maintenance.equipment", "search_read", [DOMINIO_ODOO_EQUIPO], {
        fields: CAMPOS_ODOO_EQUIPO,
        order: "name, id",
      });
      return fusionarEquipos(registros, leerCatalogoEstatico());
    },
    async proximoNumero() {
      try {
        const seqs = await ejecutar("ir.sequence", "search_read", [[["code", "=", M_FICHA]]], { fields: ["prefix", "padding", "number_next"], limit: 1 });
        if (seqs.length) return (seqs[0].prefix || "FPP-") + String(seqs[0].number_next || 1).padStart(seqs[0].padding || 4, "0");
      } catch (e) {}
      const n = await ejecutar(M_FICHA, "search_count", [[]]);
      return "FPP-" + String(n + 1).padStart(4, "0");
    },
    async crear(d) {
      let numero = null;
      try { numero = await ejecutar("ir.sequence", "next_by_code", [M_FICHA]); } catch (e) {}
      if (!numero) numero = await this.proximoNumero();
      const vals = {
        x_name: numero,
        x_equipo_id: d.equipo_id, x_proyecto_id: PROYECTO_ID, x_ubicacion: d.ubicacion, x_fecha: d.fecha || false, x_horario: d.horario,
        x_tecnico: d.tecnico, x_motivo: d.motivo, x_problema: d.problema, x_hallazgos: d.hallazgos, x_tareas: d.tareas,
        ...valoresJornadaOdoo(d),
        x_prueba_vacio: SEL_PRUEBA[d.vacio] || false, x_prueba_carga: SEL_PRUEBA[d.carga] || false, x_resultado: SEL_RESULTADO[d.resultado] || false,
        x_obs_seguridad: d.seguridad, x_estado_final: SEL_ESTADO[d.estado] || false, x_firma_tecnico: b64(d.firma_tecnico),
        x_enviado: aUtc(d.enviado_cliente) || new Date().toISOString().slice(0, 19).replace("T", " "),
        x_estado_autorizacion: "espera",
        x_repuesto_ids: d.repuestos.map((x) => [0, 0, { x_nombre: x.nombre, x_cantidad: parseFloat(String(x.cant).replace(",", ".")) || 0, x_observacion: x.obs }]),
      };
      const fid = await ejecutar(M_FICHA, "create", [vals]);
      const fotoIds = [];
      for (const [i, f] of d.fotos.entries()) {
        fotoIds.push(await ejecutar("ir.attachment", "create", [{
          name: (d.equipo_nombre + " foto " + (i + 1)).slice(0, 120),
          datas: b64(f.datos), res_model: M_FICHA, res_id: fid, mimetype: mimeDe(f.datos),
        }]));
      }
      if (fotoIds.length) await ejecutar(M_FICHA, "write", [[fid], { x_foto_ids: [[6, 0, fotoIds]] }]);
      const [r] = await ejecutar(M_FICHA, "read", [[fid]], { fields: CAMPOS });
      return aFicha(r, true);
    },
    async listar() {
      const rs = await ejecutar(M_FICHA, "search_read", [[["x_proyecto_id", "=", PROYECTO_ID]]], { fields: CAMPOS, order: "id asc" });
      const out = []; for (const r of rs) out.push(await aFicha(r, false)); return out;
    },
    async obtener(id, op = {}) {
      const n = numDe(id);
      if (!Number.isInteger(n) || n <= 0) return null;
      const rs = await ejecutar(M_FICHA, "read", [[n]], { fields: CAMPOS }).catch(() => []);
      return rs.length ? aFicha(rs[0], !op.sinAdjuntos) : null;
    },
    async autorizar(id, aut) {
      await ejecutar(M_FICHA, "write", [[numDe(id)], {
        x_estado_autorizacion: aut.decision === "Autoriza" ? "autorizada" : "no_autorizada",
        x_aut_decision: aut.decision === "Autoriza" ? "autoriza" : "no_autoriza",
        x_aut_responsable: aut.responsable, x_aut_firma: aut.firma ? b64(aut.firma) : false,
        x_aut_fecha_hora: aUtc(aut.fecha_hora), x_aut_obs: aut.obs, x_aut_registrado: aut.registrado.slice(0, 19).replace("T", " "),
      }]);
      return this.obtener(id);
    },
  };
}
