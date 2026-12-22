/* Búsqueda de equipos: insensible a mayúsculas y tildes. */
(function (root) {
  'use strict';

  function normalizarBusqueda(texto) {
    return String(texto == null ? '' : texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function textoBusquedaEquipo(equipo) {
    var e = equipo || {};
    return [e.nombre, e.nombre_odoo, e.ubicacion, e.sector, e.puente, e.registro, e.id]
      .map(function (v) { return v == null ? '' : String(v); })
      .join(' ');
  }

  function equipoCoincide(equipo, consulta) {
    var q = normalizarBusqueda(consulta).trim();
    if (!q) return true;
    return normalizarBusqueda(textoBusquedaEquipo(equipo)).indexOf(q) !== -1;
  }

  function filtrarEquipos(lista, consulta) {
    return (lista || []).filter(function (e) { return equipoCoincide(e, consulta); });
  }

  root.EquiposBusqueda = {
    normalizarBusqueda: normalizarBusqueda,
    textoBusquedaEquipo: textoBusquedaEquipo,
    equipoCoincide: equipoCoincide,
    filtrarEquipos: filtrarEquipos,
  };
})(typeof window !== 'undefined' ? window : globalThis);
