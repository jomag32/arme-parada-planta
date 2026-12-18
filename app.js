/* Vista previa local · Ficha de Diagnóstico y Puesta en Marcha · Parada de Planta
   Los datos se guardan solo en el navegador (IndexedDB). No hay conexión con Odoo. */
(function () {
  'use strict';

  const RESPONSABLE = 'Rodrigo González';
  const EQUIPOS = window.EQUIPOS || [];
  const app = document.getElementById('app');

  /* ---------------- Almacenamiento local (IndexedDB) ---------------- */
  const DB_NAME = 'parada_planta_vista_previa';
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('fichas', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('fichas', mode);
      const s = t.objectStore('fichas');
      const out = fn(s);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  }
  const Store = {
    all: () => tx('readonly', s => s.getAll()),
    get: (id) => tx('readonly', s => s.get(id)),
    put: (f) => tx('readwrite', s => s.put(f)),
    clear: () => tx('readwrite', s => s.clear()),
  };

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
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('visible');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('visible'), 2600);
  }
  function claseEstado(e) {
    if (e === 'Operativo') return 'ok';
    if (e === 'Operativo con observaciones') return 'obs';
    if (e === 'Fuera de servicio') return 'fuera';
    return 'pend';
  }
  function chip(texto, clase) { return '<span class="chip ' + (clase || claseEstado(texto)) + '">' + esc(texto) + '</span>'; }
  function estadoAutorizacion(f) {
    if (f.autorizacion && f.autorizacion.firma) return { txt: 'Autorizada', cls: 'ok' };
    if (f.autorizacion && f.autorizacion.decision === 'No autoriza') return { txt: 'No autorizada', cls: 'fuera' };
    return { txt: 'Espera autorización', cls: 'espera' };
  }
  async function numeroSiguiente() {
    const all = await Store.all();
    let max = 0;
    all.forEach(f => { const n = parseInt(String(f.numero).replace(/\D/g, ''), 10); if (n > max) max = n; });
    return 'FPP-' + pad(max + 1).padStart(4, '0');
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
    const all = await Store.all();
    const espera = all.filter(f => estadoAutorizacion(f).txt === 'Espera autorización').length;
    app.innerHTML = '<h1>Ficha de Diagnóstico y Puesta en Marcha</h1>' +
      '<p class="subtitulo">Parada de planta de la fábrica · una ficha por cada equipo intervenido</p>' +
      '<div class="aviso">Esta es una <b>vista previa local</b> para revisar el diseño y el uso desde el teléfono. Las fichas de prueba quedan guardadas solo en este navegador; <b>no se envían a Odoo</b>.</div>' +
      '<div class="menu">' +
      '<a href="#ficha"><b>📝 Nueva ficha (operario)</b><span>Completar la ficha desde el celular, adjuntar fotos y firmar con el dedo.</span></a>' +
      '<a href="#rodrigo"><b>✍️ Autorización de ' + esc(RESPONSABLE) + '</b><span>Revisar las fichas enviadas y firmar la autorización de puesta en marcha.' + (espera ? ' Hay ' + espera + ' en espera.' : '') + '</span></a>' +
      '<a href="#registro"><b>📋 Registro por equipo</b><span>Registro de diagnóstico y puesta en marcha por equipo, como la segunda hoja de la planilla.</span></a>' +
      '<a href="#qr"><b>🔳 Códigos QR de ejemplo</b><span>QR para abrir la ficha de un equipo desde el celular.</span></a>' +
      '</div>' +
      '<div class="tarjeta" style="margin-top:14px"><div class="cab"><h2>Datos de prueba</h2></div><div class="cuerpo">' +
      '<p style="margin-top:0">Fichas guardadas en este navegador: <b>' + all.length + '</b></p>' +
      '<div class="acciones-fila"><button class="btn chico" id="btn-demo">Cargar 2 fichas de ejemplo</button>' +
      '<button class="btn chico peligro" id="btn-borrar">Borrar datos de prueba</button></div>' +
      '<p class="ayuda">Las fichas de ejemplo usan datos ficticios y una foto generada para la vista previa.</p>' +
      '</div></div>';
    document.getElementById('btn-demo').onclick = async () => { await cargarDemo(); toast('Se cargaron 2 fichas de ejemplo'); vistaInicio(); };
    document.getElementById('btn-borrar').onclick = async () => { await Store.clear(); toast('Datos de prueba borrados'); vistaInicio(); };
  }

  function opcionesEquipo(sel) {
    const puentes = EQUIPOS.filter(e => e.puente);
    const otros = EQUIPOS.filter(e => !e.puente);
    const opt = (e) => '<option value="' + e.id + '"' + (String(sel) === String(e.id) ? ' selected' : '') + '>' + esc(e.nombre) + (e.ubicacion ? ' · ' + esc(e.ubicacion) : '') + '</option>';
    return '<option value="">Elegir equipo…</option>' +
      '<optgroup label="Puentes grúa (PG-01 a PG-09)">' + puentes.map(opt).join('') + '</optgroup>' +
      '<optgroup label="Otros equipos de la fábrica">' + otros.map(opt).join('') + '</optgroup>';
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

  function radios(nombre, valores, clases) {
    return '<div class="opciones' + (valores.length === 3 ? ' tres' : '') + '" data-grupo="' + nombre + '">' +
      valores.map((v, i) => '<label class="opcion ' + ((clases && clases[i]) || '') + '"><input type="radio" name="' + nombre + '" value="' + esc(v) + '"><span>' + esc(v) + '</span></label>').join('') +
      '</div><div class="error-msg" data-error="' + nombre + '">Elegí una opción.</div>';
  }

  async function vistaFicha(params) {
    marcarTab('ficha');
    const equipoQR = params.get('equipo');
    const numero = await numeroSiguiente();
    const eqQR = equipoQR ? equipoPorId(equipoQR) : null;
    app.innerHTML =
      '<h1>Ficha de Diagnóstico y Puesta en Marcha</h1>' +
      '<p class="subtitulo">Completá una ficha por cada equipo intervenido.</p>' +
      (eqQR ? '<div class="aviso">Equipo abierto desde el código QR: <b>' + esc(eqQR.nombre) + '</b></div>' : '') +
      '<form id="form-ficha" novalidate>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">1</span>Datos generales</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq" for="equipo">Equipo / Máquina <span class="req">*</span></label>' +
      '<select id="equipo" name="equipo">' + opcionesEquipo(eqQR ? eqQR.id : '') + '</select>' +
      '<div class="ayuda">Lista tomada de los equipos de Mantenimiento de Odoo (lectura del 18/12/2026), sin unidades de flota.</div>' +
      '<div class="error-msg" data-error="equipo">Elegí el equipo.</div></div>' +
      '<div class="fila2">' +
      '<div class="campo"><label class="etq" for="numero">N° de ficha</label><input type="text" id="numero" value="' + esc(numero) + '" readonly></div>' +
      '<div class="campo"><label class="etq" for="fecha">Fecha <span class="req">*</span></label><input type="date" id="fecha" value="' + hoyISO() + '"></div>' +
      '</div>' +
      '<div class="campo"><label class="etq" for="ubicacion">Ubicación en planta</label><input type="text" id="ubicacion" placeholder="Ej.: Nave principal"><div class="ayuda" id="ayuda-ubic"></div></div>' +
      '<div class="fila2">' +
      '<div class="campo"><label class="etq" for="tecnico">Técnico responsable <span class="req">*</span></label><input type="text" id="tecnico" autocomplete="name" placeholder="Nombre y apellido"><div class="error-msg" data-error="tecnico">Ingresá el nombre del técnico.</div></div>' +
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

      '<section class="tarjeta"><div class="cab"><h2><span class="num">5</span>Fotos</h2></div><div class="cuerpo">' +
      '<p class="ayuda" style="margin-top:0">Sacá fotos con la cámara del teléfono o elegilas de la galería.</p>' +
      '<div class="fotos" id="fotos">' +
      '<label class="cargar-foto"><input type="file" id="input-fotos" accept="image/*" capture="environment" multiple><span class="ico">📷</span><span>Agregar fotos</span></label>' +
      '</div>' +
      '</div></section>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">6</span>Prueba y puesta en marcha</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq">Prueba en vacío</label>' + radios('vacio', ['OK', 'No conforme', 'No aplica']) + '</div>' +
      '<div class="campo"><label class="etq">Prueba en carga</label>' + radios('carga', ['OK', 'No conforme', 'No aplica']) + '</div>' +
      '<div class="campo"><label class="etq">Resultado</label>' + radios('resultado', ['Satisfactorio', 'Con observaciones', 'No satisfactorio']) + '</div>' +
      '<div class="campo"><label class="etq" for="seguridad">Observaciones de seguridad</label><textarea id="seguridad"></textarea></div>' +
      '</div></section>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">7</span>Estado final del equipo</h2></div><div class="cuerpo">' +
      '<div class="campo"><label class="etq">Estado <span class="req">*</span></label>' +
      radios('estado', ['Operativo', 'Operativo con observaciones', 'Fuera de servicio'], ['ok', 'obs', 'fuera']) + '</div>' +
      '</div></section>' +

      '<section class="tarjeta"><div class="cab"><h2><span class="num">8</span>Firmas</h2></div><div class="cuerpo">' +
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
      '<p class="ayuda" style="text-align:center">Vista previa: al enviar, la ficha se guarda solo en este navegador.</p>' +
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
    $('equipo').onchange = () => { $('ubicacion').value = ''; ponerUbicacion(); };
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

    $('form-ficha').onsubmit = async (ev) => {
      ev.preventDefault();
      const errores = [];
      const marcar = (el, nombre, mal) => {
        if (el) el.classList.toggle('invalido', mal);
        const m = app.querySelector('[data-error="' + nombre + '"]'); if (m) m.classList.toggle('visible', mal);
        if (mal) errores.push(el || m);
      };
      marcar($('equipo'), 'equipo', !$('equipo').value);
      marcar($('tecnico'), 'tecnico', !$('tecnico').value.trim());
      marcar($('problema'), 'problema', !$('problema').value.trim());
      const estado = (app.querySelector('input[name=estado]:checked') || {}).value || '';
      const gEstado = app.querySelector('[data-grupo=estado]');
      gEstado.classList.toggle('grupo-invalido', !estado);
      marcar(null, 'estado', !estado);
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
        fotos: fotos.slice(),
        vacio: val('vacio'), carga: val('carga'), resultado: val('resultado'),
        seguridad: $('seguridad').value.trim(),
        estado,
        firma_tecnico: firma.datos(),
        enviado: ahoraLocalDT(),
        autorizacion: null,
      };
      await Store.put(ficha);
      vistaEnviada(ficha);
    };
  }

  function vistaEnviada(f) {
    marcarTab('ficha');
    app.innerHTML = '<div class="tarjeta"><div class="cuerpo exito">' +
      '<div class="tick">✓</div>' +
      '<h1>Ficha ' + esc(f.numero) + ' enviada</h1>' +
      '<p><b>' + esc(nombreEquipo(f)) + '</b> · ' + chip(f.estado) + '</p>' +
      '<p class="subtitulo">Queda pendiente la autorización de ' + esc(RESPONSABLE) + '.</p>' +
      '<div class="aviso" style="text-align:left">Vista previa: la ficha se guardó solo en este navegador. El guardado en Odoo no está conectado.</div>' +
      '<div class="acciones-fila" style="justify-content:center">' +
      '<a class="btn primario" href="#ficha">Nueva ficha</a>' +
      '<a class="btn" href="#registro">Ver registro</a>' +
      '<a class="btn" href="#rodrigo/' + esc(f.id) + '">Ver como ' + esc(RESPONSABLE) + '</a>' +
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
      return '<tr><td>' + r.n + '</td><td>' + esc(r.equipo) + (r.nombre ? '<div class="ayuda">' + esc(r.nombre) + '</div>' : '') + '<div class="ayuda">' + esc(f.numero) + '</div></td><td>' + esc(f.tecnico) + '</td><td>' + fFecha(f.fecha) + '</td><td>' + chip(f.estado) + '</td><td>' + (f.autorizacion && f.autorizacion.firma ? esc(fFechaHora(f.autorizacion.fecha_hora)) : chip(a.txt, a.cls)) + '</td><td>' + esc(obsRegistro(f)) + '</td></tr>';
    };
    const cardHtml = (r) => {
      if (r.pendiente) return '<div class="reg-card"><div class="cab-r"><b>' + r.n + '. ' + esc(r.equipo) + '</b>' + chip('Pendiente', 'pend') + '</div><div class="ayuda">' + esc(r.nombre) + '</div></div>';
      const f = r.f, a = estadoAutorizacion(f);
      return '<div class="reg-card"><div class="cab-r"><b>' + r.n + '. ' + esc(r.equipo) + '</b>' + chip(f.estado) + '</div>' +
        '<dl><dt>Ficha</dt><dd>' + esc(f.numero) + '</dd><dt>Técnico</dt><dd>' + esc(f.tecnico) + '</dd>' +
        '<dt>Fecha diagnóstico</dt><dd>' + fFecha(f.fecha) + '</dd>' +
        '<dt>Fecha puesta en marcha</dt><dd>' + (f.autorizacion && f.autorizacion.firma ? esc(fFechaHora(f.autorizacion.fecha_hora)) : chip(a.txt, a.cls)) + '</dd>' +
        '<dt>Observaciones</dt><dd>' + esc(obsRegistro(f)) + '</dd></dl></div>';
    };
    app.innerHTML = '<h1>Registro de Diagnóstico y Puesta en Marcha por Equipo</h1>' +
      '<p class="subtitulo">Se actualiza solo con las fichas enviadas desde el teléfono (vista previa local).</p>' +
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
    const all = await Store.all();
    all.sort((a, b) => (b.enviado || '').localeCompare(a.enviado || ''));
    const cuenta = (k) => all.filter(f => estadoAutorizacion(f).txt === k).length;
    const lista = all.filter(f => filtroRodrigo === 'todas' ||
      (filtroRodrigo === 'espera' && estadoAutorizacion(f).txt === 'Espera autorización') ||
      (filtroRodrigo === 'autorizadas' && estadoAutorizacion(f).txt === 'Autorizada') ||
      (filtroRodrigo === 'no' && estadoAutorizacion(f).txt === 'No autorizada'));
    const fb = (k, t) => '<button data-f="' + k + '" class="' + (filtroRodrigo === k ? 'activo' : '') + '">' + t + '</button>';
    app.innerHTML = '<h1>Autorización de puesta en marcha</h1>' +
      '<p class="subtitulo">Responsable de Mantenimiento: <b>' + esc(RESPONSABLE) + '</b></p>' +
      '<div class="filtros">' + fb('espera', 'En espera (' + cuenta('Espera autorización') + ')') + fb('autorizadas', 'Autorizadas (' + cuenta('Autorizada') + ')') + fb('no', 'No autorizadas (' + cuenta('No autorizada') + ')') + fb('todas', 'Todas (' + all.length + ')') + '</div>' +
      (lista.length ? '<div class="lista-fichas">' + lista.map(f => {
        const a = estadoAutorizacion(f);
        return '<a class="item-ficha" href="#rodrigo/' + esc(f.id) + '"><div class="l1"><b>' + esc(f.numero) + ' · ' + esc(nombreEquipo(f)) + '</b>' + chip(a.txt, a.cls) + '</div>' +
          '<div class="l2">Técnico: ' + esc(f.tecnico) + ' · ' + fFecha(f.fecha) + ' ' + esc(f.horario || '') + ' · ' + (f.fotos || []).length + ' foto(s)</div>' +
          '<div style="margin-top:6px">' + chip(f.estado) + '</div></a>';
      }).join('') + '</div>' : '<div class="tarjeta"><div class="cuerpo" style="color:var(--gris)">No hay fichas en esta lista.' + (all.length ? '' : ' Para probar, cargá fichas de ejemplo desde Inicio o completá una nueva ficha.') + '</div></div>');
    app.querySelectorAll('.filtros button').forEach(b => b.onclick = () => { filtroRodrigo = b.dataset.f; vistaRodrigo(); });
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
      '<p class="subtitulo">' + chip(f.estado) + ' ' + chip(a.txt, a.cls) + '</p>' +

      '<section class="tarjeta"><div class="cab"><h2>Datos generales</h2></div><div class="cuerpo detalle"><dl>' +
      dato('Equipo / Máquina', nombreEquipo(f)) + dato('N° de ficha', f.numero) + dato('Ubicación en planta', f.ubicacion) +
      dato('Fecha', fFecha(f.fecha)) + dato('Técnico responsable', f.tecnico) + dato('Horario', f.horario) + dato('Motivo de la intervención', f.motivo) +
      '</dl></div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Diagnóstico técnico</h2></div><div class="cuerpo detalle"><dl>' +
      dato('Problema reportado', f.problema) + dato('Hallazgos / diagnóstico del técnico', f.hallazgos) + '</dl></div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Repuestos y materiales utilizados</h2></div><div class="cuerpo">' + reps + '</div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Tareas realizadas</h2></div><div class="cuerpo" style="white-space:pre-wrap">' + (f.tareas ? esc(f.tareas) : '<span style="color:var(--gris)">—</span>') + '</div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Fotos</h2></div><div class="cuerpo">' + fotos + '</div></section>' +
      '<section class="tarjeta"><div class="cab"><h2>Prueba y puesta en marcha</h2></div><div class="cuerpo detalle"><dl>' +
      dato('Prueba en vacío', f.vacio) + dato('Prueba en carga', f.carga) + dato('Resultado', f.resultado) + dato('Observaciones de seguridad', f.seguridad) +
      '<dt>Estado final del equipo</dt><dd>' + chip(f.estado) + '</dd>' + '</dl></div></section>' +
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
        '<p class="ayuda">Vista previa: la autorización se guarda solo en este navegador.</p>' +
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
        f.autorizacion = { decision: 'Autoriza', responsable: RESPONSABLE, firma: firma.datos(), fecha_hora: fh, obs: document.getElementById('aut-obs').value.trim(), firmado: ahoraLocalDT() };
        await Store.put(f);
        toast('Puesta en marcha autorizada (vista previa)');
        vistaRodrigoDetalle(id);
      };
      document.getElementById('btn-no-autoriza').onclick = async () => {
        const obs = document.getElementById('aut-obs').value.trim();
        if (!obs) { toast('Escribí el motivo en Observación'); document.getElementById('aut-obs').focus(); return; }
        f.autorizacion = { decision: 'No autoriza', responsable: RESPONSABLE, firma: null, fecha_hora: document.getElementById('aut-fecha').value || ahoraLocalDT(), obs };
        await Store.put(f);
        toast('Ficha marcada como no autorizada (vista previa)');
        vistaRodrigoDetalle(id);
      };
    }
  }

  /* ---------------- QR ---------------- */
  async function vistaQR() {
    marcarTab('');
    const base = location.href.split('#')[0].split('?')[0];
    const pg = EQUIPOS.filter(e => e.puente);
    app.innerHTML = '<h1>Códigos QR de ejemplo</h1>' +
      '<p class="subtitulo">Cada QR abre la ficha con el equipo ya elegido. Estos QR apuntan a la dirección publicada.</p>' +
      '<div class="tarjeta"><div class="cuerpo qr"><img src="qr/qr_inicio_vista_previa.png" alt="QR de la vista previa"><div><b>Vista previa completa</b><div class="ayuda" style="word-break:break-all">' + esc(base) + '</div></div></div></div>' +
      '<div class="menu">' + pg.map(e => '<a href="#ficha?equipo=' + e.id + '"><b>' + esc(e.registro) + ' · ' + esc(e.puente) + '</b><span>' + esc(e.nombre) + (e.ubicacion ? ' · ' + esc(e.ubicacion) : '') + '</span></a>').join('') + '</div>' +
      '<div class="tarjeta" style="margin-top:14px"><div class="cuerpo qr"><img src="qr/qr_pg01_vista_previa.png" alt="QR de ejemplo PG-01"><div><b>Ejemplo: PG-01</b><div class="ayuda" style="word-break:break-all">' + esc(base + '#ficha?equipo=25') + '</div><div class="ayuda">Este QR abre la ficha del PG-01 en la dirección publicada.</div></div></div></div>';
  }

  /* ---------------- Datos de ejemplo ---------------- */
  function firmaEjemplo(texto, color) {
    const c = document.createElement('canvas'); c.width = 520; c.height = 170;
    const x = c.getContext('2d');
    x.strokeStyle = color || '#1e3a8a'; x.lineWidth = 3; x.lineCap = 'round';
    x.beginPath(); x.moveTo(40, 120);
    x.bezierCurveTo(70, 30, 110, 40, 100, 110);
    x.bezierCurveTo(95, 150, 140, 60, 170, 90);
    x.bezierCurveTo(190, 110, 210, 70, 240, 95);
    x.bezierCurveTo(270, 120, 300, 50, 330, 85);
    x.bezierCurveTo(360, 115, 400, 80, 470, 70);
    x.stroke();
    x.beginPath(); x.moveTo(60, 135); x.quadraticCurveTo(250, 150, 460, 120); x.stroke();
    return c.toDataURL('image/png');
  }
  function fotoEjemplo(titulo, tono) {
    const c = document.createElement('canvas'); c.width = 900; c.height = 675;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 675); g.addColorStop(0, '#cbd5e1'); g.addColorStop(1, '#64748b');
    x.fillStyle = g; x.fillRect(0, 0, 900, 675);
    x.fillStyle = '#334155'; x.fillRect(0, 520, 900, 155);
    x.fillStyle = tono || '#eab308'; x.fillRect(80, 150, 740, 70); x.fillRect(120, 220, 40, 300); x.fillRect(740, 220, 40, 300);
    x.fillStyle = '#1f2937'; x.fillRect(400, 220, 100, 90); x.fillStyle = '#9ca3af'; x.fillRect(440, 310, 8, 150);
    x.strokeStyle = '#111827'; x.lineWidth = 6; x.beginPath(); x.arc(444, 480, 22, 0, Math.PI * 2); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.92)'; x.fillRect(20, 20, 520, 54);
    x.fillStyle = '#0b1220'; x.font = 'bold 28px sans-serif'; x.fillText(titulo, 34, 56);
    x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '20px sans-serif'; x.fillText('Imagen de ejemplo para la vista previa', 24, 650);
    return c.toDataURL('image/jpeg', 0.85);
  }

  async function cargarDemo() {
    const existentes = await Store.all();
    if (existentes.some(f => f.demo)) return;
    let n = parseInt((await numeroSiguiente()).replace(/\D/g, ''), 10);
    const pg1 = equipoPorId(25), pg3 = equipoPorId(52);
    const f1 = {
      id: 'demo1', demo: true, numero: 'FPP-' + String(n++).padStart(4, '0'), equipo_id: pg1.id, equipo_nombre: pg1.nombre,
      ubicacion: 'Dp1/Conformado - Porton 8 · Sector CONFORMADO', fecha: '2026-12-18', horario: '08:30', tecnico: 'Técnico de ejemplo 1',
      motivo: 'Mantenimiento programado de la parada de planta', problema: 'Ruido en el carro de traslación y juego en el gancho.',
      hallazgos: 'Rodamiento del carro con desgaste. Final de carrera de izaje descalibrado.',
      repuestos: [{ nombre: 'Rodamiento carro', cant: '2', obs: 'Reemplazado' }, { nombre: 'Final de carrera', cant: '1', obs: 'Recalibrado' }],
      tareas: 'Cambio de rodamientos, lubricación de ruedas, calibración de final de carrera y revisión de freno.',
      fotos: [{ nombre: 'pg01_carro.jpg', datos: fotoEjemplo('PG-01 · carro de traslación') }, { nombre: 'pg01_gancho.jpg', datos: fotoEjemplo('PG-01 · gancho', '#f59e0b') }],
      vacio: 'OK', carga: 'OK', resultado: 'Satisfactorio', seguridad: 'Sin observaciones. Se retiró el bloqueo LOTO.',
      estado: 'Operativo', firma_tecnico: firmaEjemplo(), enviado: '2026-12-18T11:10',
      autorizacion: { decision: 'Autoriza', responsable: RESPONSABLE, firma: firmaEjemplo('', '#7f1d1d'), fecha_hora: '2026-12-18T12:05', obs: '', firmado: '2026-12-18T12:05' },
    };
    const f2 = {
      id: 'demo2', demo: true, numero: 'FPP-' + String(n++).padStart(4, '0'), equipo_id: pg3.id, equipo_nombre: pg3.nombre,
      ubicacion: 'Dp1/Chapa LC - Porton 5 · Sector ESTRUCTURA PLEGADO', fecha: '2026-12-18', horario: '10:15', tecnico: 'Técnico de ejemplo 2',
      motivo: 'Revisión de buttonera y cable de acero', problema: 'Buttonera con pulsador de bajada trabado.',
      hallazgos: 'Pulsador de bajada dañado. Cable de acero con desgaste leve, se recomienda seguimiento.',
      repuestos: [{ nombre: 'Pulsador buttonera', cant: '1', obs: 'Pendiente de repuesto' }],
      tareas: 'Desarme y revisión de buttonera. Inspección visual del cable de acero.',
      fotos: [{ nombre: 'pg03_buttonera.jpg', datos: fotoEjemplo('PG-03 · buttonera', '#facc15') }],
      vacio: 'No conforme', carga: 'No aplica', resultado: 'Con observaciones', seguridad: 'Equipo bloqueado hasta cambiar el pulsador.',
      estado: 'Fuera de servicio', firma_tecnico: firmaEjemplo(), enviado: '2026-12-18T12:40', autorizacion: null,
    };
    await Store.put(f1); await Store.put(f2);
  }

  /* ---------------- Ruteo ---------------- */
  async function ruta() {
    const h = location.hash.replace(/^#/, '') || 'inicio';
    const [camino, qs] = h.split('?');
    const params = new URLSearchParams(qs || '');
    const partes = camino.split('/');
    try {
      if (partes[0] === 'ficha') await vistaFicha(params);
      else if (partes[0] === 'registro') await vistaRegistro();
      else if (partes[0] === 'rodrigo' && partes[1]) await vistaRodrigoDetalle(decodeURIComponent(partes[1]));
      else if (partes[0] === 'rodrigo') await vistaRodrigo();
      else if (partes[0] === 'qr') await vistaQR();
      else await vistaInicio();
    } catch (e) {
      app.innerHTML = '<div class="tarjeta"><div class="cuerpo">Ocurrió un error en la vista previa: ' + esc(e && e.message) + '</div></div>';
      console.error(e);
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', ruta);
  ruta();

  window.__vistaPrevia = { cargarDemo, Store };
})();
