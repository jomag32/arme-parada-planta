/* Ficha de Diagnóstico y Puesta en Marcha · Parada de Planta · Producción (Odoo ARME) */
(function () {
  'use strict';

  const RESPONSABLE = 'Rodrigo González';
  let EQUIPOS = Array.isArray(window.EQUIPOS) ? window.EQUIPOS.slice() : [];
  const app = document.getElementById('app');
  const API_BASE = String(window.PARADA_API_BASE || '').replace(/\/+$/, '');
  const Busqueda = window.EquiposBusqueda || {
    filtrarEquipos: (lista) => lista || [],
  };
  let comboEquipoActivo = null;

  /* ---------------- Servicio intermedio (API) ---------------- */
  let ESTADO = { almacen: 'odoo', odoo_conectado: true };
  const SESION_SS = 'parada_planta_sesion';
  function leerSesion() {
    try { const raw = sessionStorage.getItem(SESION_SS); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function guardarSesion(s) {
    try { if (s) sessionStorage.setItem(SESION_SS, JSON.stringify(s)); else sessionStorage.removeItem(SESION_SS); } catch (e) {}
  }
  async function api(ruta, opciones) {
    opciones = opciones || {};
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opciones.headers || {});
    if (opciones.auth || opciones.rodrigo) {
      const s = leerSesion();
      if (s && s.token) headers['Authorization'] = 'Bearer ' + s.token;
    }
    let r;
    try { r = await fetch(API_BASE + ruta, { method: opciones.method || 'GET', headers, body: opciones.body ? JSON.stringify(opciones.body) : undefined, cache: 'no-store' }); }
    catch (e) { const err = new Error('No hay conexión con el servicio. Revisá la señal e intentá de nuevo.'); err.red = true; throw err; }
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error((datos.errores && datos.errores.join('. ')) || datos.error || ('Error ' + r.status));
      err.status = r.status; throw err;
    }
    return datos;
  }
  const Store = {
    usuarios: async () => (await api('/api/usuarios')).usuarios,
    ingresar: (usuario_id, clave) => api('/api/ingreso', { method: 'POST', body: { usuario_id: Number(usuario_id), clave } }),
    sesion: () => api('/api/sesion', { auth: true }),
    all: async () => (await api('/api/fichas', { auth: true })).fichas,
    allRodrigo: async () => (await api('/api/fichas?vista=rodrigo', { auth: true })).fichas,
    get: (id) => api('/api/fichas/' + encodeURIComponent(id), { auth: true }),
    crear: (f) => api('/api/fichas', { method: 'POST', body: f, auth: true }),
    autorizar: (id, a) => api('/api/fichas/' + encodeURIComponent(id) + '/autorizacion', { method: 'POST', body: a, auth: true }),
  };
  function textoGuardado() {
    return 'Las fichas quedan guardadas en Odoo, en el proyecto «Parada de Planta 2026-2027».';
  }

  /* ---------------- Ingreso con usuario y contraseña de la app (x_hys_inspector) ---------------- */
  async function asegurarSesion(volverA, { soloAutoriza = false } = {}) {
    const s = leerSesion();
    if (s && s.token) {
      try {
        const res = await Store.sesion();
        guardarSesion({ token: s.token, usuario: res.usuario });
        if (soloAutoriza && !res.usuario.puede_autorizar) {
          await vistaIngreso(volverA, { soloAutoriza: true, mensaje: 'Ingresaste como ' + res.usuario.nombre + '. Solo ' + RESPONSABLE + ' puede autorizar.' });
          return null;
        }
        return res.usuario;
      } catch (e) {
        if (e.status !== 401 && e.status !== 403) throw e;
        guardarSesion(null);
      }
    }
    await vistaIngreso(volverA, { soloAutoriza });
    return null;
  }

  async function vistaIngreso(volverA, opciones) {
    const op = opciones || {};
    const soloAutoriza = !!op.soloAutoriza;
    const mensaje = op.mensaje || '';
    marcarTab(soloAutoriza ? 'rodrigo' : 'ficha');
    let usuarios = [];
    try { usuarios = await Store.usuarios(); } catch (e) { usuarios = []; }
    const lista = soloAutoriza ? usuarios.filter(u => u.puede_autorizar) : usuarios;
    const opcionesHtml = (lista.length > 1 ? '<option value="">Elegí tu nombre…</option>' : '') +
      lista.map(u => '<option value="' + u.id + '">' + esc(u.nombre) + (u.legajo ? ' (Leg. ' + esc(u.legajo) + ')' : '') + '</option>').join('');
    app.innerHTML = '<h1>' + (soloAutoriza ? 'Autorización de puesta en marcha' : 'Ingresar a Parada de Planta') + '</h1>' +
      '<p class="subtitulo">' + (soloAutoriza
        ? 'Responsable de Mantenimiento: <b>' + esc(RESPONSABLE) + '</b>'
        : 'Elegí tu nombre de la lista habilitada para Parada de planta e ingresá tu contraseña de la app.') + '</p>' +
      '<section class="tarjeta" id="sec-ingreso"><div class="cab"><h2>Acceso con usuario de Odoo</h2></div><div class="cuerpo">' +
      (lista.length ? '<form id="form-ingreso" novalidate>' +
      '<div class="campo"><label class="etq" for="login-usuario">Usuario <span class="req">*</span></label>' +
      '<select id="login-usuario">' + opcionesHtml + '</select></div>' +
      '<div class="campo"><label class="etq" for="login-clave">Contraseña de la app <span class="req">*</span></label>' +
      '<input type="password" id="login-clave" autocomplete="current-password" placeholder="Ingresá tu contraseña">' +
      '<div class="ayuda">' + (soloAutoriza
        ? 'Usá el mismo usuario y contraseña de la tabla de usuarios de HyS/Parada de planta.'
        : 'Solo figuran las personas con «Acceso a Parada de planta» en Odoo.') + '</div>' +
      '<div class="error-msg' + (mensaje ? ' visible' : '') + '" id="error-ingreso">' + esc(mensaje || 'Usuario o contraseña incorrectos.') + '</div></div>' +
      '<div class="acciones"><a class="btn" href="#inicio">Volver</a><button type="submit" class="btn primario">Ingresar</button></div>' +
      '</form>' : '<p>No hay usuarios habilitados para esta vista.</p><a class="btn" href="#inicio">Volver</a>') +
      '</div></section>';
    const form = document.getElementById('form-ingreso');
    if (!form) return;
    const sel = document.getElementById('login-usuario');
    const inp = document.getElementById('login-clave');
    (sel.value ? inp : sel).focus();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const uid = sel.value;
      const c = inp.value.trim();
      if (!uid) { vistaIngreso(volverA, { soloAutoriza, mensaje: 'Elegí tu nombre de la lista.' }); return; }
      if (!c) { vistaIngreso(volverA, { soloAutoriza, mensaje: 'Ingresá tu contraseña.' }); return; }
      try {
        const res = await Store.ingresar(uid, c);
        guardarSesion({ token: res.token, usuario: res.usuario });
        if (soloAutoriza && !res.usuario.puede_autorizar) {
          vistaIngreso(volverA, { soloAutoriza: true, mensaje: 'Solo ' + RESPONSABLE + ' puede autorizar.' });
          return;
        }
        const destino = volverA || (soloAutoriza ? '#rodrigo' : '#ficha');
        if (location.hash === destino) ruta(); else location.hash = destino;
      } catch (e) {
        vistaIngreso(volverA, { soloAutoriza, mensaje: e.message || 'No se pudo ingresar.' });
      }
    };
  }

  /* ---------------- Utilidades ---------------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  function hoyISO() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function ahoraHM() { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function ahoraLocalDT() { return hoyISO() + 'T' + ahoraHM(); }
  function fFecha(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; }
  function fFechaHora(dt) { if (!dt) return ''; const [f, h] = dt.split('T'); return fFecha(f) + ' ' + (h || '').slice(0, 5); }
  function equipoPorId(id) { return EQUIPOS.find(e => String(e.id) === String(id)); }
  function nombreEquipo(f) { const e = equipoPorId(f.equipo_id); return e ? e.nombre : (f.equipo_nombre || ''); }
  function aplicarCatalogoEquipos(lista) {
    if (!Array.isArray(lista) || !lista.length) return;
    EQUIPOS = lista;
    window.EQUIPOS = lista;
    if (comboEquipoActivo) comboEquipoActivo.sincronizarCatalogo();
  }
  async function refrescarEquiposCatalogo() {
    try {
      const datos = await api('/api/equipos');
      aplicarCatalogoEquipos(datos && datos.equipos);
    } catch (e) { /* Sin API o sin red: se mantiene el catálogo estático. */ }
  }
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('visible');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('visible'), 2600);
  }
  const ETIQUETAS_JORNADA = {
    terminado: 'Terminado',
    en_proceso: 'En proceso',
    detenido_repuesto: 'Detenido: falta repuesto',
    detenido_otro: 'Detenido: otro motivo',
  };
  function claseEstado(e) {
    if (e === 'Operativo') return 'ok';
    if (e === 'Operativo con observaciones') return 'obs';
    if (e === 'Fuera de servicio') return 'fuera';
    return 'pend';
  }
  function etiquetaEstadoJornada(v) { return ETIQUETAS_JORNADA[v] || ''; }
  function claseEstadoJornada(v) {
    if (v === 'terminado') return 'ok';
    if (v === 'en_proceso') return 'espera';
    if (v === 'detenido_repuesto') return 'obs';
    if (v === 'detenido_otro') return 'fuera';
    return 'pend';
  }
  function mostrarBloquesCierre(estadoJornada) { return estadoJornada === 'terminado'; }
  function pendienteJornadaObligatorio(estadoJornada) {
    return estadoJornada === 'detenido_repuesto' || estadoJornada === 'detenido_otro';
  }
  function numeracionFormulario(estadoJornada) {
    const terminado = mostrarBloquesCierre(estadoJornada);
    let n = 6;
    const nums = { jornada: 5, prueba: null, estadoFinal: null, fotos: null, firmas: null };
    if (terminado) { nums.prueba = n++; nums.estadoFinal = n++; }
    nums.fotos = n++;
    nums.firmas = n;
    return nums;
  }
  function payloadCierre(estadoJornada, datos) {
    const d = datos || {};
    if (mostrarBloquesCierre(estadoJornada)) {
      return {
        vacio: d.vacio || '', carga: d.carga || '', resultado: d.resultado || '',
        seguridad: d.seguridad || '', estado: d.estado || '',
      };
    }
    return { vacio: '', carga: '', resultado: '', seguridad: '', estado: '' };
  }
  function tieneDatosPrueba(f) {
    return Boolean(f && (f.vacio || f.carga || f.resultado || f.seguridad || f.estado));
  }
  function mostrarBloquePruebaDetalle(f) {
    if (!f) return false;
    if (f.estado_jornada === 'terminado') return true;
    if (!f.estado_jornada) return true;
    return tieneDatosPrueba(f);
  }
  function tieneDatosJornada(f) {
    return Boolean(f && (f.estado_jornada || f.pendiente_jornada || f.aviso_gerente));
  }
  function chip(texto, clase) { return '<span class="chip ' + (clase || claseEstado(texto)) + '">' + esc(texto) + '</span>'; }
  function chipEstadoFicha(f) {
    if (f && f.estado) return chip(f.estado);
    const etq = etiquetaEstadoJornada(f && f.estado_jornada);
    if (etq) return chip(etq, claseEstadoJornada(f.estado_jornada));
    return chip('Sin estado', 'pend');
  }
  window.ParadaPlantaFormulario = {
    ETIQUETAS_JORNADA, mostrarBloquesCierre, pendienteJornadaObligatorio,
    numeracionFormulario, payloadCierre, mostrarBloquePruebaDetalle, tieneDatosJornada,
  };
  function estadoAutorizacion(f) {
    if (f.autorizacion && f.autorizacion.firma) return { txt: 'Autorizada', cls: 'ok' };
    if (f.autorizacion && f.autorizacion.decision === 'No autoriza') return { txt: 'No autorizada', cls: 'fuera' };
    return { txt: 'Espera autorización', cls: 'espera' };
  }
  async function numeroSiguiente() {
    try { return (await api('/api/proximo-numero')).numero; } catch (e) { return '(lo asigna el servicio al enviar)'; }
  }
  function leerArchivoComoImagen(file, maxLado) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          const esc0 = Math.min(1, maxLado / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * esc0); c.height = Math.round(img.height * esc0);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          res(c.toDataURL('image/jpeg', 0.82));
        };
        img.onerror = rej;
        img.src = fr.result;
      };
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }

  /* ---------------- Firma con el dedo ---------------- */
  function activarFirma(caja) {
    const canvas = caja.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    let dibujando = false, actual = null;
    const trazos = []; // se guardan los trazos para poder redibujar si cambia el tamaño
    let ancho = 0, alto = 0;
    function estilo() {
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b1220'; ctx.fillStyle = '#0b1220';
    }
    function redibujar() {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
      estilo();
      trazos.forEach(t => {
        if (t.length === 1) { ctx.beginPath(); ctx.arc(t[0].x, t[0].y, 1.2, 0, Math.PI * 2); ctx.fill(); return; }
        ctx.beginPath(); ctx.moveTo(t[0].x, t[0].y);
        for (let i = 1; i < t.length; i++) ctx.lineTo(t[i].x, t[i].y);
        ctx.stroke();
      });
    }
    function ajustar() {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (w === canvas.width && h === canvas.height) return;
      // si cambió el ancho, se escalan los trazos para que la firma siga dentro del recuadro
      if (ancho && r.width !== ancho) {
        const fx = r.width / ancho, fy = alto ? r.height / alto : 1;
        trazos.forEach(t => t.forEach(p => { p.x *= fx; p.y *= fy; }));
      }
      ancho = r.width; alto = r.height;
      canvas.width = w; canvas.height = h;
      redibujar();
    }
    ajustar();
    window.addEventListener('resize', ajustar);
    const pos = (ev) => { const r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); dibujando = true;
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      actual = [pos(ev)]; trazos.push(actual);
      redibujar();
      caja.classList.add('firmada');
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!dibujando || !actual) return;
      ev.preventDefault();
      actual.push(pos(ev));
      redibujar();
    });
    const fin = () => { dibujando = false; actual = null; };
    canvas.addEventListener('pointerup', fin);
    canvas.addEventListener('pointercancel', fin);
    return {
      vacia: () => trazos.length === 0,
      limpiar: () => { trazos.length = 0; redibujar(); caja.classList.remove('firmada'); },
      datos: () => { ajustar(); redibujar(); return canvas.toDataURL('image/png'); },
    };
  }

  /* ---------------- Vistas ---------------- */
  function marcarTab(nombre) {
    document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('activa', a.dataset.tab === nombre));
  }

  async function vistaInicio() {
    marcarTab('inicio');
    try { ESTADO = await api('/api/estado'); } catch (e) {}
    app.innerHTML = '<h1>Ficha de Diagnóstico y Puesta en Marcha</h1>' +
      '<p class="subtitulo">Parada de planta de la fábrica · una ficha por cada equipo intervenido</p>' +
      '<div class="aviso">' + esc(textoGuardado()) + '</div>' +
      '<div class="menu">' +
      '<a href="#ficha"><b>📝 Nueva ficha (operario)</b><span>Completar la ficha desde el celular, adjuntar fotos y firmar con el dedo.</span></a>' +
      '<a href="#rodrigo"><b>✍️ Autorización de ' + esc(RESPONSABLE) + '</b><span>Revisar las fichas enviadas y firmar la autorización de puesta en marcha.' + '</span></a>' +
      '<a href="#registro"><b>📋 Registro por equipo</b><span>Registro de diagnóstico y puesta en marcha por equipo, como la segunda hoja de la planilla.</span></a>' +
      '<a href="#qr"><b>🔳 Códigos QR</b><span>QR para abrir la ficha de un equipo desde el celular.</span></a>' +
      '</div>';
  }

  function metaEquipo(e) {
    return [e.sector, e.ubicacion].filter(Boolean).join(' · ');
  }
  function htmlComboEquipo(selId) {
    const e = selId ? equipoPorId(selId) : null;
    return '<div class="combo-equipo" id="combo-equipo">' +
      '<input type="hidden" id="equipo" name="equipo" value="' + (e ? esc(String(e.id)) : '') + '">' +
      '<div class="combo-control">' +
      '<input type="text" id="equipo-buscar" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="equipo-lista" autocomplete="off" spellcheck="false" placeholder="Buscar equipo, sector o código…" value="' + (e ? esc(e.nombre) : '') + '">' +
      '<button type="button" class="combo-limpiar" id="equipo-limpiar" aria-label="Limpiar búsqueda"' + (e ? '' : ' hidden') + '>✕</button>' +
      '</div>' +
      '<ul id="equipo-lista" class="combo-lista" role="listbox" hidden></ul>' +
      '</div>';
  }
  function activarComboEquipo(onCambio) {
    const raiz = document.getElementById('combo-equipo');
    const hidden = document.getElementById('equipo');
    const input = document.getElementById('equipo-buscar');
    const lista = document.getElementById('equipo-lista');
    const btnLimpiar = document.getElementById('equipo-limpiar');
    if (!raiz || !hidden || !input || !lista || !btnLimpiar) return null;
    let abierto = false;
    let indice = -1;
    let visibles = [];
    let idAlAbrir = hidden.value;
    let nombreAlAbrir = input.value;

    function equipoSel() { return equipoPorId(hidden.value); }
    function actualizarLimpiar() { btnLimpiar.hidden = !input.value; }
    function marcarSeleccion(eq, disparar) {
      hidden.value = eq ? String(eq.id) : '';
      input.value = eq ? eq.nombre : '';
      actualizarLimpiar();
      raiz.classList.remove('invalido');
      if (disparar && typeof onCambio === 'function') onCambio(eq || null);
    }
    function htmlOpcion(e, i) {
      const meta = metaEquipo(e);
      const marcas = [];
      if (e.puente) marcas.push('<span class="chip pend">' + esc(e.puente) + '</span>');
      if (e.izaje) marcas.push('<span class="chip espera">Izaje</span>');
      return '<li role="presentation"><button type="button" class="combo-opcion' + (i === indice ? ' activa' : '') + '" role="option" id="equipo-op-' + e.id + '" data-id="' + e.id + '" aria-selected="' + (String(hidden.value) === String(e.id) ? 'true' : 'false') + '">' +
        '<span class="nom">' + esc(e.nombre) + '</span>' +
        (meta ? '<span class="meta">' + esc(meta) + '</span>' : '') +
        (marcas.length ? '<span class="marcas">' + marcas.join('') + '</span>' : '') +
        '</button></li>';
    }
    function pintarLista() {
      const consulta = input.value;
      const sel = equipoSel();
      const filtro = (!consulta || (sel && consulta === sel.nombre)) ? '' : consulta;
      const filtrados = Busqueda.filtrarEquipos(EQUIPOS, filtro);
      const puentes = filtrados.filter(e => e.puente);
      const otros = filtrados.filter(e => !e.puente);
      visibles = puentes.concat(otros);
      if (indice >= visibles.length) indice = visibles.length - 1;
      let html = '';
      let i = 0;
      if (puentes.length) {
        html += '<li class="combo-grupo" role="presentation">Puentes grúa (PG-01 a PG-09)</li>';
        html += puentes.map(e => htmlOpcion(e, i++)).join('');
      }
      if (otros.length) {
        html += '<li class="combo-grupo" role="presentation">Otros equipos de la fábrica</li>';
        html += otros.map(e => htmlOpcion(e, i++)).join('');
      }
      if (!visibles.length) html = '<li class="combo-vacio">No hay equipos que coincidan con la búsqueda.</li>';
      lista.innerHTML = html;
      const activo = visibles[indice];
      input.setAttribute('aria-activedescendant', activo ? 'equipo-op-' + activo.id : '');
      const nodo = activo ? document.getElementById('equipo-op-' + activo.id) : null;
      if (nodo && nodo.scrollIntoView) nodo.scrollIntoView({ block: 'nearest' });
    }
    function abrir() {
      if (!abierto) {
        idAlAbrir = hidden.value;
        nombreAlAbrir = equipoSel() ? equipoSel().nombre : '';
      }
      abierto = true;
      lista.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      if (indice < 0) {
        const actual = visibles.findIndex(e => String(e.id) === String(hidden.value));
        indice = actual >= 0 ? actual : 0;
      }
      pintarLista();
    }
    function cerrar(opciones) {
      const restaurar = !opciones || opciones.restaurar !== false;
      abierto = false;
      lista.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      indice = -1;
      if (restaurar) {
        const eq = idAlAbrir ? equipoPorId(idAlAbrir) : null;
        if (eq) marcarSeleccion(eq, false);
        else { hidden.value = ''; input.value = ''; actualizarLimpiar(); }
      } else if (equipoSel()) {
        input.value = equipoSel().nombre;
        actualizarLimpiar();
      }
    }
    function elegirIndice(i) {
      const eq = visibles[i];
      if (!eq) return;
      marcarSeleccion(eq, true);
      idAlAbrir = hidden.value;
      nombreAlAbrir = eq.nombre;
      cerrar({ restaurar: false });
    }

    input.addEventListener('focus', () => { abrir(); input.select(); });
    input.addEventListener('input', () => {
      const sel = equipoSel();
      if (!sel || input.value !== sel.nombre) hidden.value = '';
      actualizarLimpiar();
      indice = 0;
      abrir();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); if (!abierto) abrir(); else { indice = Math.min(visibles.length - 1, indice + 1); pintarLista(); } }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (!abierto) abrir(); else { indice = Math.max(0, indice - 1); pintarLista(); } }
      else if (ev.key === 'Enter') { if (abierto) { ev.preventDefault(); if (indice >= 0) elegirIndice(indice); } }
      else if (ev.key === 'Escape') { if (abierto) { ev.preventDefault(); cerrar({ restaurar: true }); input.blur(); } }
    });
    lista.addEventListener('pointerdown', (ev) => {
      const btn = ev.target.closest('.combo-opcion');
      if (!btn) return;
      ev.preventDefault();
      const i = visibles.findIndex(e => String(e.id) === String(btn.dataset.id));
      if (i >= 0) elegirIndice(i);
    });
    btnLimpiar.addEventListener('click', () => {
      hidden.value = '';
      input.value = '';
      actualizarLimpiar();
      indice = 0;
      abrir();
      input.focus();
      if (typeof onCambio === 'function') onCambio(null);
    });

    const apiCombo = {
      raiz,
      cerrar,
      sincronizarCatalogo() {
        const id = hidden.value || idAlAbrir;
        const eq = id ? equipoPorId(id) : null;
        if (eq && (!abierto || input.value === nombreAlAbrir || input.value === eq.nombre)) {
          hidden.value = String(eq.id);
          if (!abierto || input.value === nombreAlAbrir) input.value = eq.nombre;
          nombreAlAbrir = eq.nombre;
          idAlAbrir = String(eq.id);
          actualizarLimpiar();
        }
        if (abierto) pintarLista();
      },
      valor: () => hidden.value,
    };
    comboEquipoActivo = apiCombo;
    actualizarLimpiar();
    return apiCombo;
  }

  function filaRepuesto(r) {
    r = r || {};
    return '<div class="rep-fila">' +
      '<div class="nombre"><label>Repuesto / Material</label><input type="text" class="r-nombre" value="' + esc(r.nombre || '') + '" placeholder="Ej.: rodamiento, contactor…"></div>' +
      '<div class="cant"><label>Cant.</label><input type="number" class="r-cant" min="0" step="any" inputmode="decimal" value="' + esc(r.cant || '') + '"></div>' +
      '<div class="obs"><label>Observación</label><input type="text" class="r-obs" value="' + esc(r.obs || '') + '"></div>' +
      '<button type="button" class="btn quitar" aria-label="Quitar fila" title="Quitar fila">✕</button>' +
      '</div>';
  }

  function radios(nombre, valores, clases, extraClase) {
    const items = valores.map((v) => (v && typeof v === 'object') ? v : { valor: v, etiqueta: v });
    return '<div class="opciones' + (items.length === 3 ? ' tres' : '') + (extraClase ? ' ' + extraClase : '') + '" data-grupo="' + nombre + '">' +
      items.map((v, i) => '<label class="opcion ' + ((clases && clases[i]) || '') + '"><input type="radio" name="' + nombre + '" value="' + esc(v.valor) + '"><span>' + esc(v.etiqueta) + '</span></label>').join('') +
      '</div><div class="error-msg" data-error="' + nombre + '">Elegí una opción.</div>';
  }

  async function vistaFicha(params, usuario) {
    marcarTab('ficha');
    const equipoQR = params.get('equipo');
    const numero = await numeroSiguiente();
    const eqQR = equipoQR ? equipoPorId(equipoQR) : null;
    app.innerHTML =
      '<h1>Ficha de Diagnóstico y Puesta en Marcha</h1>' +
      '<p class="subtitulo">Completá una ficha por cada equipo intervenido.</p>' +
      (eqQR ? '<div class="aviso">Equipo abierto desde el código QR: <b>' + esc(eqQR.nombre) + '</b></div>' : '') +
      '<form id="form-ficha" novalidate>' +

      '<section class="tarjeta con-combo"><div class="cab"><h2><span class="num">1</span>Datos generales</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq" for="equipo-buscar">Equipo / Máquina <span class="req">*</span></label>' +
      htmlComboEquipo(eqQR ? eqQR.id : '') +
      '<div class="ayuda">Escribí para filtrar la lista de Mantenimiento. Se actualiza desde Odoo y, si no hay conexión, usa el catálogo guardado en la app.</div>' +
      '<div class="error-msg" data-error="equipo">Elegí el equipo de la lista.</div></div>' +
      '<div class="fila2">' +
      '<div class="campo"><label class="etq" for="numero">N° de ficha</label><input type="text" id="numero" value="' + esc(numero) + '" readonly></div>' +
      '<div class="campo"><label class="etq" for="fecha">Fecha <span class="req">*</span></label><input type="date" id="fecha" value="' + hoyISO() + '"></div>' +
      '</div>' +
      '<div class="campo"><label class="etq" for="ubicacion">Ubicación en planta</label><input type="text" id="ubicacion" placeholder="Ej.: Nave principal"><div class="ayuda" id="ayuda-ubic"></div></div>' +
      '<div class="fila2">' +
      '<div class="campo"><label class="etq" for="tecnico">Técnico responsable <span class="req">*</span></label><input type="text" id="tecnico" value="' + esc(usuario ? usuario.nombre : '') + '" readonly><div class="ayuda">Sesión activa · <button type="button" class="btn chico" id="btn-cambiar-usuario">Cambiar usuario</button></div><div class="error-msg" data-error="tecnico">Ingresá el nombre del técnico.</div></div>' +
      '<div class="campo"><label class="etq" for="horario">Horario</label><input type="time" id="horario" value="' + ahoraHM() + '"></div>' +
      '</div>' +
      '<div class="campo"><label class="etq" for="motivo">Motivo de la intervención</label><input type="text" id="motivo" placeholder="Ej.: mantenimiento programado de la parada"></div>' +
      '</div></section>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">2</span>Diagnóstico técnico</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq" for="problema">Problema reportado <span class="req">*</span></label><textarea id="problema"></textarea><div class="error-msg" data-error="problema">Describí el problema reportado.</div></div>' +
      '<div class="campo"><label class="etq" for="hallazgos">Hallazgos / diagnóstico del técnico</label><textarea id="hallazgos"></textarea></div>' +
      '</div></section>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">3</span>Repuestos y materiales utilizados</h2></div><div class="cuerpo">' +
      '<div id="repuestos">' + filaRepuesto() + '</div>' +
      '<div style="margin-top:10px"><button type="button" class="btn chico" id="btn-add-rep">+ Agregar repuesto o material</button></div>' +
      '</div></section>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">4</span>Tareas realizadas</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq" for="tareas">Tareas realizadas</label><textarea id="tareas" style="min-height:110px"></textarea></div>' +
      '</div></section>' +

      '<section class="tarjeta" id="sec-jornada"><div class="cab"><h2><span class="num" id="num-jornada">5</span>Estado del equipo al finalizar la jornada</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq">Estado al finalizar la jornada <span class="req">*</span></label>' +
      radios('estado_jornada', [
        { valor: 'terminado', etiqueta: 'Terminado' },
        { valor: 'en_proceso', etiqueta: 'En proceso' },
        { valor: 'detenido_repuesto', etiqueta: 'Detenido: falta repuesto' },
        { valor: 'detenido_otro', etiqueta: 'Detenido: otro motivo' },
      ], ['ok', '', 'obs', 'fuera'], 'jornada') + '</div>' +
      '<div class="campo"><label class="etq" for="pendiente-jornada">Problemas encontrados / qué falta <span class="req" id="req-pendiente" hidden>*</span></label>' +
      '<textarea id="pendiente-jornada" placeholder="Qué queda pendiente o qué lo bloquea"></textarea>' +
      '<div class="error-msg" data-error="pendiente-jornada">Indicá los problemas encontrados o qué falta.</div></div>' +
      '<div class="campo"><label class="casilla"><input type="checkbox" id="aviso-gerente"><span>Ya avisé al gerente del área</span></label></div>' +
      '</div></section>' +

      '<section class="tarjeta" id="sec-prueba" hidden><div class="cab"><h2><span class="num" id="num-prueba">6</span>Prueba y puesta en marcha</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq">Prueba en vacío</label>' + radios('vacio', ['OK', 'No conforme', 'No aplica']) + '</div>' +
      '<div class="campo"><label class="etq">Prueba en carga</label>' + radios('carga', ['OK', 'No conforme', 'No aplica']) + '</div>' +
      '<div class="campo"><label class="etq">Resultado</label>' + radios('resultado', ['Satisfactorio', 'Con observaciones', 'No satisfactorio']) + '</div>' +
      '<div class="campo"><label class="etq" for="seguridad">Observaciones de seguridad</label><textarea id="seguridad"></textarea></div>' +
      '</div></section>' +

      '<section class="tarjeta" id="sec-estado-final" hidden><div class="cab"><h2><span class="num" id="num-estado-final">7</span>Estado final del equipo</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq">Estado <span class="req">*</span></label>' +
      radios('estado', ['Operativo', 'Operativo con observaciones', 'Fuera de servicio'], ['ok', 'obs', 'fuera']) + '</div>' +
      '</div></section>' +

      '<section class="tarjeta" id="sec-fotos"><div class="cab"><h2><span class="num" id="num-fotos">6</span>Fotos</h2></div><div class="cuerpo">' +
      '<p class="ayuda" style="margin-top:0">Sacá fotos con la cámara del teléfono o elegilas de la galería.</p>' +
      '<div class="fotos" id="fotos">' +
      '<label class="cargar-foto"><input type="file" id="input-fotos" accept="image/*" capture="environment" multiple><span class="ico">📷</span><span>Agregar fotos</span></label>' +
      '</div>' +
      '</div></section>' +

      '<section class="tarjeta" id="sec-firmas"><div class="cab"><h2><span class="num" id="num-firmas">7</span>Firmas</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq">Técnico <span class="req">*</span></label>' +
      '<div class="firma-caja" id="firma-tecnico"><canvas></canvas><div class="linea"></div><div class="pista">Firmá con el dedo</div></div>' +
      '<div class="firma-barra"><span class="ayuda">La firma queda guardada como imagen en la ficha.</span><button type="button" class="btn chico" id="btn-limpiar-firma">Borrar firma</button></div>' +
      '<div class="error-msg" data-error="firma">Falta la firma del técnico.</div></div>' +
      '<div class="campo"><label class="etq">Responsable de Mantenimiento (autoriza puesta en marcha)</label>' +
      '<div class="pendiente-firma"><b>' + esc(RESPONSABLE) + '</b> revisa la ficha y firma la autorización después, desde su teléfono.</div></div>' +
      '<div class="campo"><label class="etq">Fecha / hora puesta en marcha</label>' +
      '<div class="pendiente-firma">La completa ' + esc(RESPONSABLE) + ' al autorizar la puesta en marcha.</div></div>' +
      '</div></section>' +

      '<div class="acciones">' +
      '<button type="button" class="btn" id="btn-cancelar">Cancelar</button>' +
      '<button type="submit" class="btn primario">Enviar ficha</button>' +
      '</div>' +
      '<p class="ayuda" style="text-align:center" id="nota-envio">Al enviar, la ficha queda guardada y disponible para la autorización de ' + esc(RESPONSABLE) + '.</p>' +
      '</form>';

    const $ = (id) => document.getElementById(id);
    const firma = activarFirma($('firma-tecnico'));
    $('btn-limpiar-firma').onclick = () => firma.limpiar();

    function ponerUbicacion() {
      const e = equipoPorId($('equipo').value);
      if (!e) { $('ayuda-ubic').textContent = ''; return; }
      const partes = [e.ubicacion, e.sector ? 'Sector ' + e.sector : ''].filter(Boolean);
      if (partes.length && !$('ubicacion').value) $('ubicacion').value = partes.join(' · ');
      $('ayuda-ubic').textContent = partes.length ? 'Sugerida desde Odoo: ' + partes.join(' · ') : 'Este equipo no tiene ubicación cargada en Odoo.';
    }
    activarComboEquipo(() => { $('ubicacion').value = ''; ponerUbicacion(); });
    if (eqQR) ponerUbicacion();

    $('repuestos').addEventListener('click', (ev) => {
      const b = ev.target.closest('.quitar'); if (!b) return;
      const filas = $('repuestos').querySelectorAll('.rep-fila');
      if (filas.length === 1) { b.closest('.rep-fila').querySelectorAll('input').forEach(i => i.value = ''); }
      else b.closest('.rep-fila').remove();
    });
    $('btn-add-rep').onclick = () => {
      $('repuestos').insertAdjacentHTML('beforeend', filaRepuesto());
      const filas = $('repuestos').querySelectorAll('.rep-fila');
      filas[filas.length - 1].querySelector('.r-nombre').focus();
    };

    const fotos = [];
    function pintarFotos() {
      $('fotos').querySelectorAll('.foto').forEach(n => n.remove());
      fotos.forEach((f, i) => {
        const d = document.createElement('div');
        d.className = 'foto';
        d.innerHTML = '<img src="' + f.datos + '" alt="Foto ' + (i + 1) + '"><button type="button" class="x" aria-label="Quitar foto">✕</button><div class="nom">' + esc(f.nombre) + '</div>';
        d.querySelector('.x').onclick = () => { fotos.splice(i, 1); pintarFotos(); };
        $('fotos').insertBefore(d, $('fotos').querySelector('.cargar-foto'));
      });
    }
    $('input-fotos').onchange = async (ev) => {
      const files = Array.from(ev.target.files || []);
      for (const file of files) {
        try { fotos.push({ nombre: file.name || 'foto.jpg', datos: await leerArchivoComoImagen(file, 1280) }); } catch (e) { toast('No se pudo leer una foto'); }
      }
      ev.target.value = '';
      pintarFotos();
    };

    $('btn-cancelar').onclick = () => { location.hash = '#inicio'; };
    if ($('btn-cambiar-usuario')) $('btn-cambiar-usuario').onclick = () => { guardarSesion(null); ruta(); };

    function jornadaElegida() {
      return (app.querySelector('input[name=estado_jornada]:checked') || {}).value || '';
    }
    function actualizarJornada() {
      const jornada = jornadaElegida();
      const terminado = mostrarBloquesCierre(jornada);
      const nums = numeracionFormulario(jornada);
      $('sec-prueba').hidden = !terminado;
      $('sec-estado-final').hidden = !terminado;
      $('num-jornada').textContent = String(nums.jornada);
      if (terminado) {
        $('num-prueba').textContent = String(nums.prueba);
        $('num-estado-final').textContent = String(nums.estadoFinal);
      }
      $('num-fotos').textContent = String(nums.fotos);
      $('num-firmas').textContent = String(nums.firmas);
      const pendOblig = pendienteJornadaObligatorio(jornada);
      $('req-pendiente').hidden = !pendOblig;
      if (!pendOblig) {
        $('pendiente-jornada').classList.remove('invalido');
        const errPend = app.querySelector('[data-error="pendiente-jornada"]');
        if (errPend) errPend.classList.remove('visible');
      }
    }
    app.querySelectorAll('input[name=estado_jornada]').forEach((r) => r.addEventListener('change', actualizarJornada));
    actualizarJornada();

    $('form-ficha').onsubmit = async (ev) => {
      ev.preventDefault();
      const errores = [];
      const marcar = (el, nombre, mal) => {
        if (el) el.classList.toggle('invalido', mal);
        const m = app.querySelector('[data-error="' + nombre + '"]'); if (m) m.classList.toggle('visible', mal);
        if (mal) errores.push(el || m);
      };
      if (comboEquipoActivo) comboEquipoActivo.cerrar({ restaurar: false });
      const equipoInvalido = !$('equipo').value;
      marcar($('equipo-buscar'), 'equipo', equipoInvalido);
      const combo = document.getElementById('combo-equipo');
      if (combo) combo.classList.toggle('invalido', equipoInvalido);
      marcar($('tecnico'), 'tecnico', !$('tecnico').value.trim());
      marcar($('problema'), 'problema', !$('problema').value.trim());
      const jornada = jornadaElegida();
      const gJornada = app.querySelector('[data-grupo=estado_jornada]');
      gJornada.classList.toggle('grupo-invalido', !jornada);
      marcar(null, 'estado_jornada', !jornada);
      const faltaPendiente = pendienteJornadaObligatorio(jornada) && !$('pendiente-jornada').value.trim();
      marcar($('pendiente-jornada'), 'pendiente-jornada', faltaPendiente);
      const terminado = mostrarBloquesCierre(jornada);
      const estado = terminado ? ((app.querySelector('input[name=estado]:checked') || {}).value || '') : '';
      const gEstado = app.querySelector('[data-grupo=estado]');
      gEstado.classList.toggle('grupo-invalido', terminado && !estado);
      marcar(null, 'estado', terminado && !estado);
      const faltaFirma = firma.vacia();
      marcar(null, 'firma', faltaFirma);
      $('firma-tecnico').style.borderColor = faltaFirma ? 'var(--rojo)' : '';
      if (errores.length) {
        const primero = errores[0];
        primero.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast('Faltan datos obligatorios');
        return;
      }
      const repuestos = Array.from($('repuestos').querySelectorAll('.rep-fila')).map(f => ({
        nombre: f.querySelector('.r-nombre').value.trim(),
        cant: f.querySelector('.r-cant').value.trim(),
        obs: f.querySelector('.r-obs').value.trim(),
      })).filter(r => r.nombre || r.cant || r.obs);
      const val = (n) => (app.querySelector('input[name=' + n + ']:checked') || {}).value || '';
      const e = equipoPorId($('equipo').value);
      const cierre = payloadCierre(jornada, {
        vacio: val('vacio'), carga: val('carga'), resultado: val('resultado'),
        seguridad: $('seguridad').value.trim(), estado,
      });
      const ficha = {
        id: 'f' + Date.now() + Math.random().toString(36).slice(2, 6),
        numero: await numeroSiguiente(),
        equipo_id: e.id, equipo_nombre: e.nombre,
        ubicacion: $('ubicacion').value.trim(),
        fecha: $('fecha').value, horario: $('horario').value,
        tecnico: $('tecnico').value.trim(),
        motivo: $('motivo').value.trim(),
        problema: $('problema').value.trim(),
        hallazgos: $('hallazgos').value.trim(),
        repuestos,
        tareas: $('tareas').value.trim(),
        estado_jornada: jornada,
        pendiente_jornada: $('pendiente-jornada').value.trim(),
        aviso_gerente: $('aviso-gerente').checked,
        fotos: fotos.slice(),
        vacio: cierre.vacio, carga: cierre.carga, resultado: cierre.resultado,
        seguridad: cierre.seguridad,
        estado: cierre.estado,
        firma_tecnico: firma.datos(),
        enviado: ahoraLocalDT(),
        autorizacion: null,
      };
      const btn = ev.target.querySelector('button[type=submit]');
      if (btn) { btn.disabled = true; btn.textContent = 'Enviando…'; }
      try {
        delete ficha.id; delete ficha.numero;
        const guardada = await Store.crear(ficha);
        vistaEnviada(guardada);
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'Enviar ficha'; }
        toast('No se pudo enviar la ficha: ' + e.message);
      }
    };
  }

  function vistaEnviada(f) {
    marcarTab('ficha');
    app.innerHTML = '<div class="tarjeta"><div class="cuerpo exito">' +
      '<div class="tick">✓</div>' +
      '<h1>Ficha ' + esc(f.numero) + ' enviada</h1>' +
      '<p><b>' + esc(nombreEquipo(f)) + '</b> · ' + chipEstadoFicha(f) +
      (f.estado && f.estado_jornada ? ' ' + chip(etiquetaEstadoJornada(f.estado_jornada), claseEstadoJornada(f.estado_jornada)) : '') + '</p>' +
      '<p class="subtitulo">Queda pendiente la autorización de ' + esc(RESPONSABLE) + '.</p>' +
      '<div class="aviso" style="text-align:left">' + (ESTADO.odoo_conectado ? 'La ficha quedó guardada en Odoo.' : esc(textoGuardado())) + '</div>' +
      '<div class="acciones-fila" style="justify-content:center">' +
      '<a class="btn primario" href="#ficha">Nueva ficha</a>' +
      '<a class="btn" href="#registro">Ver registro</a>' +
      '</div></div></div>';
    window.scrollTo(0, 0);
  }

  /* ---------------- Registro por equipo ---------------- */
  async function filasRegistro() {
    const all = await Store.all();
    all.sort((a, b) => (a.enviado || '').localeCompare(b.enviado || ''));
    const filas = [];
    const puentes = EQUIPOS.filter(e => e.puente);
    puentes.forEach((e, i) => {
      const fs = all.filter(f => String(f.equipo_id) === String(e.id));
      if (!fs.length) filas.push({ n: i + 1, equipo: e.registro, nombre: e.nombre, pendiente: true });
      else fs.forEach(f => filas.push({ n: i + 1, equipo: e.registro, nombre: e.nombre, f }));
    });
    let n = 10;
    all.filter(f => { const e = equipoPorId(f.equipo_id); return !(e && e.puente); }).forEach(f => {
      filas.push({ n: n++, equipo: nombreEquipo(f), f });
    });
    return { filas, all };
  }
  function obsRegistro(f) {
    const a = estadoAutorizacion(f);
    const partes = [];
    if (f.seguridad) partes.push(f.seguridad);
    if (f.pendiente_jornada) partes.push(f.pendiente_jornada);
    partes.push(a.txt === 'Autorizada' ? 'Autorizada por ' + RESPONSABLE : a.txt);
    return partes.join(' · ');
  }

  async function vistaRegistro() {
    marcarTab('registro');
    const { filas, all } = await filasRegistro();
    const autorizadas = all.filter(f => estadoAutorizacion(f).txt === 'Autorizada').length;
    const espera = all.filter(f => estadoAutorizacion(f).txt === 'Espera autorización').length;
    const fuera = all.filter(f => f.estado === 'Fuera de servicio').length;
    const filaHtml = (r) => {
      if (r.pendiente) return '<tr class="pendiente"><td>' + r.n + '</td><td>' + esc(r.equipo) + '<div class="ayuda">' + esc(r.nombre) + '</div></td><td></td><td></td><td>' + chip('Pendiente', 'pend') + '</td><td></td><td></td></tr>';
      const f = r.f, a = estadoAutorizacion(f);
      return '<tr><td>' + r.n + '</td><td>' + esc(r.equipo) + (r.nombre ? '<div class="ayuda">' + esc(r.nombre) + '</div>' : '') + '<div class="ayuda">' + esc(f.numero) + '</div></td><td>' + esc(f.tecnico) + '</td><td>' + fFecha(f.fecha) + '</td><td>' + chipEstadoFicha(f) + '</td><td>' + (f.autorizacion && f.autorizacion.firma ? esc(fFechaHora(f.autorizacion.fecha_hora)) : chip(a.txt, a.cls)) + '</td><td>' + esc(obsRegistro(f)) + '</td></tr>';
    };
    const cardHtml = (r) => {
      if (r.pendiente) return '<div class="reg-card"><div class="cab-r"><b>' + r.n + '. ' + esc(r.equipo) + '</b>' + chip('Pendiente', 'pend') + '</div><div class="ayuda">' + esc(r.nombre) + '</div></div>';
      const f = r.f, a = estadoAutorizacion(f);
      return '<div class="reg-card"><div class="cab-r"><b>' + r.n + '. ' + esc(r.equipo) + '</b>' + chipEstadoFicha(f) + '</div>' +
        '<dl><dt>Ficha</dt><dd>' + esc(f.numero) + '</dd><dt>Técnico</dt><dd>' + esc(f.tecnico) + '</dd>' +
        '<dt>Fecha diagnóstico</dt><dd>' + fFecha(f.fecha) + '</dd>' +
        '<dt>Fecha puesta en marcha</dt><dd>' + (f.autorizacion && f.autorizacion.firma ? esc(fFechaHora(f.autorizacion.fecha_hora)) : chip(a.txt, a.cls)) + '</dd>' +
        '<dt>Observaciones</dt><dd>' + esc(obsRegistro(f)) + '</dd></dl></div>';
    };
    app.innerHTML = '<h1>Registro de Diagnóstico y Puesta en Marcha por Equipo</h1>' +
      '<p class="subtitulo">Se actualiza con las fichas enviadas desde los teléfonos de los operarios.</p>' +
      '<div class="resumen">' +
      '<div><div class="n">' + all.length + '</div><div class="t">Fichas enviadas</div></div>' +
      '<div><div class="n">' + autorizadas + '</div><div class="t">Autorizadas por ' + esc(RESPONSABLE) + '</div></div>' +
      '<div><div class="n">' + espera + '</div><div class="t">Esperan autorización</div></div>' +
      '<div><div class="n">' + fuera + '</div><div class="t">Fuera de servicio</div></div>' +
      '</div>' +
      '<div class="solo-escritorio tarjeta"><div class="tabla-wrap"><table class="registro"><thead><tr><th>N°</th><th>Equipo</th><th>Técnico</th><th>Fecha diagnóstico</th><th>Estado final</th><th>Fecha puesta en marcha</th><th>Observaciones</th></tr></thead><tbody>' +
      filas.map(filaHtml).join('') + '</tbody></table></div></div>' +
      '<div class="solo-celular reg-tarjetas">' + filas.map(cardHtml).join('') + '</div>';
  }

  /* ---------------- Vista de Rodrigo ---------------- */
  let filtroRodrigo = 'espera';
  async function vistaRodrigo() {
    marcarTab('rodrigo');
    const all = await Store.allRodrigo();
    all.sort((a, b) => (b.enviado || '').localeCompare(a.enviado || ''));
    const cuenta = (k) => all.filter(f => estadoAutorizacion(f).txt === k).length;
    const lista = all.filter(f => filtroRodrigo === 'todas' ||
      (filtroRodrigo === 'espera' && estadoAutorizacion(f).txt === 'Espera autorización') ||
      (filtroRodrigo === 'autorizadas' && estadoAutorizacion(f).txt === 'Autorizada') ||
      (filtroRodrigo === 'no' && estadoAutorizacion(f).txt === 'No autorizada'));
    const fb = (k, t) => '<button data-f="' + k + '" class="' + (filtroRodrigo === k ? 'activo' : '') + '">' + t + '</button>';
    app.innerHTML = '<h1>Autorización de puesta en marcha</h1>' +
      '<p class="subtitulo">Responsable de Mantenimiento: <b>' + esc(RESPONSABLE) + '</b> · <button type="button" class="btn chico" id="btn-salir-rodrigo">Cerrar sesión</button></p>' +
      '<div class="filtros">' + fb('espera', 'En espera (' + cuenta('Espera autorización') + ')') + fb('autorizadas', 'Autorizadas (' + cuenta('Autorizada') + ')') + fb('no', 'No autorizadas (' + cuenta('No autorizada') + ')') + fb('todas', 'Todas (' + all.length + ')') + '</div>' +
      (lista.length ? '<div class="lista-fichas">' + lista.map(f => {
        const a = estadoAutorizacion(f);
        return '<a class="item-ficha" href="#rodrigo/' + esc(f.id) + '"><div class="l1"><b>' + esc(f.numero) + ' · ' + esc(nombreEquipo(f)) + '</b>' + chip(a.txt, a.cls) + '</div>' +
          '<div class="l2">Técnico: ' + esc(f.tecnico) + ' · ' + fFecha(f.fecha) + ' ' + esc(f.horario || '') + ' · ' + (f.cant_fotos != null ? f.cant_fotos : (f.fotos || []).length) + ' foto(s)</div>' +
          '<div style="margin-top:6px">' + chipEstadoFicha(f) +
          (f.estado && etiquetaEstadoJornada(f.estado_jornada) ? ' ' + chip(etiquetaEstadoJornada(f.estado_jornada), claseEstadoJornada(f.estado_jornada)) : '') +
          '</div></a>';
      }).join('') + '</div>' : '<div class="tarjeta"><div class="cuerpo" style="color:var(--gris)">No hay fichas en esta lista.</div></div>');
    app.querySelectorAll('.filtros button').forEach(b => b.onclick = () => { filtroRodrigo = b.dataset.f; vistaRodrigo(); });
    const btnSalir = document.getElementById('btn-salir-rodrigo');
    if (btnSalir) btnSalir.onclick = () => { guardarSesion(null); location.hash = '#inicio'; };
  }

  async function vistaRodrigoDetalle(id) {
    marcarTab('rodrigo');
    const f = await Store.get(id);
    if (!f) { app.innerHTML = '<div class="tarjeta"><div class="cuerpo">No se encontró la ficha. <a href="#rodrigo">Volver</a></div></div>'; return; }
    const a = estadoAutorizacion(f);
    const dato = (t, v) => '<dt>' + t + '</dt><dd>' + (v ? esc(v) : '<span style="color:var(--gris)">—</span>') + '</dd>';
    const reps = (f.repuestos || []).length ? '<table class="rep-tabla"><thead><tr><th>Repuesto / Material</th><th>Cant.</th><th>Observación</th></tr></thead><tbody>' +
      f.repuestos.map(r => '<tr><td>' + esc(r.nombre) + '</td><td>' + esc(r.cant) + '</td><td>' + esc(r.obs) + '</td></tr>').join('') + '</tbody></table>' : '<span style="color:var(--gris)">Sin repuestos cargados</span>';
    const fotos = (f.fotos || []).length ? '<div class="fotos">' + f.fotos.map((x, i) => '<div class="foto"><img src="' + x.datos + '" alt="Foto ' + (i + 1) + '"><div class="nom">' + esc(x.nombre) + '</div></div>').join('') + '</div>' : '<span style="color:var(--gris)">Sin fotos</span>';
    const aut = f.autorizacion;
    const bloqueAut = aut && aut.firma ?
      '<div class="bloque"><div class="t">Responsable de Mantenimiento (autoriza puesta en marcha)</div><img class="firma-img" src="' + aut.firma + '" alt="Firma de ' + esc(RESPONSABLE) + '"><div style="margin-top:6px"><b>' + esc(RESPONSABLE) + '</b> · ' + chip('Autorizada', 'ok') + '</div><div class="ayuda">Fecha / hora puesta en marcha: ' + esc(fFechaHora(aut.fecha_hora)) + '</div>' + (aut.obs ? '<div class="ayuda">Observación: ' + esc(aut.obs) + '</div>' : '') + '</div>' :
      (aut && aut.decision === 'No autoriza' ?
        '<div class="bloque"><div class="t">Responsable de Mantenimiento (autoriza puesta en marcha)</div><div>' + chip('No autorizada', 'fuera') + ' por <b>' + esc(RESPONSABLE) + '</b></div><div class="ayuda">' + esc(fFechaHora(aut.fecha_hora)) + '</div>' + (aut.obs ? '<div class="ayuda">Motivo: ' + esc(aut.obs) + '</div>' : '') + '</div>' :
        '<div class="bloque"><div class="t">Responsable de Mantenimiento (autoriza puesta en marcha)</div><div class="pendiente-firma">Pendiente de firma de <b>' + esc(RESPONSABLE) + '</b></div></div>');

    const puedeFirmar = !(aut && aut.firma);
    app.innerHTML = '<p style="margin:0 0 6px"><a href="#rodrigo">← Volver a la lista</a></p>' +
      '<h1>' + esc(f.numero) + ' · ' + esc(nombreEquipo(f)) + '</h1>' +
      '<p class="subtitulo">' + chipEstadoFicha(f) +
      (f.estado && etiquetaEstadoJornada(f.estado_jornada) ? ' ' + chip(etiquetaEstadoJornada(f.estado_jornada), claseEstadoJornada(f.estado_jornada)) : '') +
      ' ' + chip(a.txt, a.cls) + '</p>' +

      '<section class="tarjeta"><div class="cab"><h2>Datos generales</h2></div><div class="cuerpo detalle"><dl>' +
      dato('Equipo / Máquina', nombreEquipo(f)) + dato('N° de ficha', f.numero) + dato('Ubicación en planta', f.ubicacion) +
      dato('Fecha', fFecha(f.fecha)) + dato('Técnico responsable', f.tecnico) + dato('Horario', f.horario) + dato('Motivo de la intervención', f.motivo) +
      '</dl></div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Diagnóstico técnico</h2></div><div class="cuerpo detalle"><dl>' +
      dato('Problema reportado', f.problema) + dato('Hallazgos / diagnóstico del técnico', f.hallazgos) + '</dl></div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Repuestos y materiales utilizados</h2></div><div class="cuerpo">' + reps + '</div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Tareas realizadas</h2></div><div class="cuerpo" style="white-space:pre-wrap">' + (f.tareas ? esc(f.tareas) : '<span style="color:var(--gris)">—</span>') + '</div></section>' +
      (tieneDatosJornada(f) ? '<section class="tarjeta"><div class="cab"><h2>Estado del equipo al finalizar la jornada</h2></div><div class="cuerpo detalle"><dl>' +
        '<dt>Estado al finalizar la jornada</dt><dd>' + (etiquetaEstadoJornada(f.estado_jornada) ? chip(etiquetaEstadoJornada(f.estado_jornada), claseEstadoJornada(f.estado_jornada)) : '<span style="color:var(--gris)">—</span>') + '</dd>' +
        (f.pendiente_jornada ? dato('Problemas encontrados / qué falta', f.pendiente_jornada) : '') +
        '<dt>Avisó al gerente del área</dt><dd>' + (f.aviso_gerente ? 'Sí' : 'No') + '</dd>' +
        '</dl></div></section>' : '') +
      '<section class="tarjeta"><div class="cab"><h2>Fotos</h2></div><div class="cuerpo">' + fotos + '</div></section>' +
      (mostrarBloquePruebaDetalle(f) ? '<section class="tarjeta"><div class="cab"><h2>Prueba y puesta en marcha</h2></div><div class="cuerpo detalle"><dl>' +
      dato('Prueba en vacío', f.vacio) + dato('Prueba en carga', f.carga) + dato('Resultado', f.resultado) + dato('Observaciones de seguridad', f.seguridad) +
      '<dt>Estado final del equipo</dt><dd>' + (f.estado ? chip(f.estado) : '<span style="color:var(--gris)">—</span>') + '</dd>' + '</dl></div></section>' : '') +
      '<section class="tarjeta"><div class="cab"><h2>Firmas</h2></div><div class="cuerpo"><div class="firmas2">' +
      '<div class="bloque"><div class="t">Técnico</div><img class="firma-img" src="' + f.firma_tecnico + '" alt="Firma del técnico"><div style="margin-top:6px">' + esc(f.tecnico) + '</div><div class="ayuda">Enviada el ' + esc(fFechaHora(f.enviado)) + '</div></div>' +
      bloqueAut + '</div></div></section>' +

      (puedeFirmar ? '<section class="tarjeta" id="sec-autorizar"><div class="cab"><h2>Autorizar puesta en marcha · ' + esc(RESPONSABLE) + '</h2></div><div class="cuerpo">' +
        '<div class="campo"><label class="etq" for="aut-fecha">Fecha / hora puesta en marcha <span class="req">*</span></label><input type="datetime-local" id="aut-fecha" value="' + ahoraLocalDT() + '"></div>' +
        '<div class="campo"><label class="etq" for="aut-obs">Observación de ' + esc(RESPONSABLE) + '</label><textarea id="aut-obs" placeholder="Opcional"></textarea></div>' +
        '<div class="campo"><label class="etq">Firma de ' + esc(RESPONSABLE) + ' <span class="req">*</span></label>' +
        '<div class="firma-caja" id="firma-resp"><canvas></canvas><div class="linea"></div><div class="pista">Firmá con el dedo</div></div>' +
        '<div class="firma-barra"><span></span><button type="button" class="btn chico" id="btn-limpiar-resp">Borrar firma</button></div>' +
        '<div class="error-msg" data-error="firma-resp">Falta la firma para autorizar.</div></div>' +
        '<div class="acciones"><button type="button" class="btn peligro" id="btn-no-autoriza">No autorizar</button><button type="button" class="btn primario" id="btn-autorizar">Firmar y autorizar puesta en marcha</button></div>' +
        '<p class="ayuda">La decisión queda registrada junto con la ficha.</p>' +
        '</div></section>' : '');

    if (puedeFirmar) {
      const firma = activarFirma(document.getElementById('firma-resp'));
      document.getElementById('btn-limpiar-resp').onclick = () => firma.limpiar();
      document.getElementById('btn-autorizar').onclick = async () => {
        const falta = firma.vacia();
        app.querySelector('[data-error="firma-resp"]').classList.toggle('visible', falta);
        document.getElementById('firma-resp').style.borderColor = falta ? 'var(--rojo)' : '';
        if (falta) { toast('Falta la firma de ' + RESPONSABLE); return; }
        const fh = document.getElementById('aut-fecha').value;
        if (!fh) { toast('Indicá la fecha y hora de puesta en marcha'); return; }
        try { await Store.autorizar(id, { decision: 'Autoriza', firma: firma.datos(), fecha_hora: fh, obs: document.getElementById('aut-obs').value.trim() }); }
        catch (e) { if (e.status === 401 || e.status === 403) { guardarSesion(null); return vistaIngreso('#rodrigo/' + id, { soloAutoriza: true, mensaje: 'La sesión venció. Volvé a ingresar.' }); } toast('No se pudo registrar: ' + e.message); return; }
        toast('Puesta en marcha autorizada');
        vistaRodrigoDetalle(id);
      };
      document.getElementById('btn-no-autoriza').onclick = async () => {
        const obs = document.getElementById('aut-obs').value.trim();
        if (!obs) { toast('Escribí el motivo en Observación'); document.getElementById('aut-obs').focus(); return; }
        try { await Store.autorizar(id, { decision: 'No autoriza', fecha_hora: document.getElementById('aut-fecha').value || ahoraLocalDT(), obs }); }
        catch (e) { if (e.status === 401 || e.status === 403) { guardarSesion(null); return vistaIngreso('#rodrigo/' + id, { soloAutoriza: true, mensaje: 'La sesión venció. Volvé a ingresar.' }); } toast('No se pudo registrar: ' + e.message); return; }
        toast('Ficha marcada como no autorizada');
        vistaRodrigoDetalle(id);
      };
    }
  }

  /* ---------------- QR ---------------- */
  async function vistaQR() {
    marcarTab('');
    const base = 'https://arme-parada-planta.onrender.com/';
    const pg = EQUIPOS.filter(e => e.puente);
    app.innerHTML = '<h1>Códigos QR</h1>' +
      '<p class="subtitulo">Cada QR abre la ficha con el equipo ya elegido. Estos QR apuntan a la dirección publicada.</p>' +
      '<div class="tarjeta"><div class="cuerpo qr"><img src="qr/qr_inicio.png" alt="QR de inicio"><div><b>Inicio</b><div class="ayuda" style="word-break:break-all">' + esc(base) + '</div></div></div></div>' +
      '<div class="menu">' + pg.map(e => '<a href="#ficha?equipo=' + e.id + '"><b>' + esc(e.registro) + ' · ' + esc(e.puente) + '</b><span>' + esc(e.nombre) + (e.ubicacion ? ' · ' + esc(e.ubicacion) : '') + '</span></a>').join('') + '</div>' +
      '<div class="tarjeta" style="margin-top:14px"><div class="cuerpo qr"><img src="qr/qr_pg01.png" alt="QR del PG-01"><div><b>PG-01</b><div class="ayuda" style="word-break:break-all">' + esc(base + '#ficha?equipo=25') + '</div><div class="ayuda">Este QR abre la ficha del PG-01 en la dirección publicada.</div></div></div></div>';
  }

  /* ---------------- Ruteo ---------------- */
  async function ruta() {
    comboEquipoActivo = null;
    const h = location.hash.replace(/^#/, '') || 'inicio';
    const [camino, qs] = h.split('?');
    const params = new URLSearchParams(qs || '');
    const partes = camino.split('/');
    try {
      if (partes[0] === 'ficha') { const u = await asegurarSesion('#' + h, { soloAutoriza: false }); if (u) await vistaFicha(params, u); }
      else if (partes[0] === 'registro') { if (await asegurarSesion('#' + h)) await vistaRegistro(); }
      else if (partes[0] === 'rodrigo' && partes[1]) { if (await asegurarSesion('#rodrigo/' + partes[1], { soloAutoriza: true })) await vistaRodrigoDetalle(decodeURIComponent(partes[1])); }
      else if (partes[0] === 'rodrigo') { if (await asegurarSesion('#rodrigo', { soloAutoriza: true })) await vistaRodrigo(); }
      else if (partes[0] === 'qr') await vistaQR();
      else await vistaInicio();
    } catch (e) {
      if (e && (e.status === 401 || e.status === 403) && ['rodrigo', 'ficha', 'registro'].includes(partes[0])) { guardarSesion(null); await vistaIngreso('#' + h, { soloAutoriza: partes[0] === 'rodrigo', mensaje: 'La sesión venció. Volvé a ingresar.' }); }
      else app.innerHTML = '<div class="tarjeta"><div class="cuerpo">Ocurrió un error: ' + esc(e && e.message) + '</div></div>';
      console.error(e);
    }
    window.scrollTo(0, 0);
  }
  document.addEventListener('pointerdown', (ev) => {
    if (!comboEquipoActivo) return;
    if (!comboEquipoActivo.raiz.contains(ev.target)) comboEquipoActivo.cerrar({ restaurar: true });
  });
  window.addEventListener('hashchange', ruta);
  refrescarEquiposCatalogo();
  ruta();

})();
