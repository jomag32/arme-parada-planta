import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { crearAlmacenLocal } from '../almacen-local.js';
import {
  CAMPOS_FICHA_ODOO,
  mapearJornadaOdoo,
  valoresJornadaOdoo,
} from '../almacen-odoo.js';
import { actualizarCatalogoEquipos, crearServidor, validarFicha } from '../server.js';
import { leerCatalogoEstatico } from '../equipos-catalogo.js';

const catalogo = leerCatalogoEstatico();
const FIRMA = 'data:image/png;base64,aaa';
const baseFicha = {
  equipo_id: 174,
  tecnico: 'Técnico',
  problema: 'Prueba de jornada',
  firma_tecnico: FIRMA,
};

async function conServidor(almacen, opciones, fn) {
  const server = crearServidor(almacen, opciones);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await fn('http://127.0.0.1:' + server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    actualizarCatalogoEquipos(catalogo);
  }
}

test('validarFicha exige estado_jornada y aplica las reglas de pendiente y estado final', () => {
  actualizarCatalogoEquipos(catalogo);
  assert.equal(validarFicha({ ...baseFicha, estado: 'Operativo' }).includes('Elegí el estado del equipo al finalizar la jornada'), true);
  assert.equal(validarFicha({ ...baseFicha, estado_jornada: 'otro' }).includes('Elegí el estado del equipo al finalizar la jornada'), true);

  const enProceso = validarFicha({ ...baseFicha, estado_jornada: 'en_proceso' });
  assert.equal(enProceso.includes('Elegí el estado final del equipo'), false);
  assert.deepEqual(enProceso, []);

  const detenidoSinTexto = validarFicha({ ...baseFicha, estado_jornada: 'detenido_repuesto' });
  assert.equal(detenidoSinTexto.includes('Indicá los problemas encontrados o qué falta'), true);
  assert.equal(validarFicha({
    ...baseFicha, estado_jornada: 'detenido_otro', pendiente_jornada: 'Falta definir el alcance',
  }).includes('Indicá los problemas encontrados o qué falta'), false);

  const terminadoSinEstado = validarFicha({ ...baseFicha, estado_jornada: 'terminado' });
  assert.equal(terminadoSinEstado.includes('Elegí el estado final del equipo'), true);
  assert.deepEqual(validarFicha({ ...baseFicha, estado_jornada: 'terminado', estado: 'Operativo' }), []);
});

test('al crear ficha se acepta en_proceso sin estado final y se limpian los datos de prueba', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parada-jornada-'));
  const almacen = crearAlmacenLocal(dir);
  const gestorAcceso = {
    verificar: async (token) => token === 'tecnico' ? { id: 901, nombre: 'OPERARIO DE PRUEBA (DEMO)', puede_autorizar: false } : null,
  };
  await conServidor(almacen, { gestorAcceso }, async (base) => {
    const enviar = (body) => fetch(base + '/api/fichas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tecnico' },
      body: JSON.stringify(body),
    });

    const rechazada = await enviar({ ...baseFicha, estado_jornada: 'detenido_repuesto' });
    assert.equal(rechazada.status, 422);
    assert.equal((await rechazada.json()).errores.includes('Indicá los problemas encontrados o qué falta'), true);

    const creada = await enviar({
      ...baseFicha,
      estado_jornada: 'en_proceso',
      pendiente_jornada: 'Queda calibrar',
      aviso_gerente: true,
      vacio: 'OK', carga: 'OK', resultado: 'Satisfactorio', seguridad: 'No debería guardarse',
      estado: 'Operativo',
    });
    assert.equal(creada.status, 201);
    const ficha = await creada.json();
    assert.equal(ficha.estado_jornada, 'en_proceso');
    assert.equal(ficha.pendiente_jornada, 'Queda calibrar');
    assert.equal(ficha.aviso_gerente, true);
    assert.equal(ficha.estado, '');
    assert.equal(ficha.vacio, '');
    assert.equal(ficha.carga, '');
    assert.equal(ficha.resultado, '');
    assert.equal(ficha.seguridad, '');

    const lista = await fetch(base + '/api/fichas', { headers: { Authorization: 'Bearer tecnico' } });
    const item = (await lista.json()).fichas[0];
    assert.equal(item.estado_jornada, 'en_proceso');
    assert.equal(item.estado, '');
    assert.equal(item.aviso_gerente, true);
  });
});

test('el almacén local guarda y lee los campos de jornada, incluso en fichas viejas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parada-local-jornada-'));
  const almacen = crearAlmacenLocal(dir);
  const creada = await almacen.crear({
    equipo_id: 174, equipo_nombre: '265-Plegadora hidraulica', tecnico: 'T', problema: 'P',
    estado_jornada: 'detenido_otro', pendiente_jornada: 'Esperar al supervisor', aviso_gerente: true,
    estado: '', vacio: '', carga: '', resultado: '', seguridad: '', fotos: [], firma_tecnico: FIRMA,
  });
  assert.equal(creada.estado_jornada, 'detenido_otro');
  assert.equal(creada.pendiente_jornada, 'Esperar al supervisor');
  assert.equal(creada.aviso_gerente, true);
  assert.equal(creada.estado, '');

  const leida = await almacen.obtener(creada.id);
  assert.equal(leida.estado_jornada, 'detenido_otro');
  assert.equal(leida.aviso_gerente, true);

  const archivo = path.join(dir, 'fichas.json');
  const db = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  db.fichas.push({
    id: 'vieja', numero: 'FPP-0099', equipo_id: 25, equipo_nombre: 'PG-01', tecnico: 'T',
    estado: 'Operativo', fotos: [], autorizacion: null,
  });
  fs.writeFileSync(archivo, JSON.stringify(db));
  const vieja = (await almacen.listar()).find((f) => f.id === 'vieja');
  assert.equal(vieja.estado_jornada, '');
  assert.equal(vieja.pendiente_jornada, '');
  assert.equal(vieja.aviso_gerente, false);
  assert.equal(vieja.estado, 'Operativo');
});

test('Odoo mapea x_estado_jornada, x_pendiente_jornada y x_aviso_gerente con compatibilidad hacia atrás', () => {
  assert.equal(CAMPOS_FICHA_ODOO.includes('x_estado_jornada'), true);
  assert.equal(CAMPOS_FICHA_ODOO.includes('x_pendiente_jornada'), true);
  assert.equal(CAMPOS_FICHA_ODOO.includes('x_aviso_gerente'), true);

  assert.deepEqual(mapearJornadaOdoo({
    x_estado_jornada: 'detenido_repuesto',
    x_pendiente_jornada: 'Falta rodamiento',
    x_aviso_gerente: true,
  }), {
    estado_jornada: 'detenido_repuesto',
    pendiente_jornada: 'Falta rodamiento',
    aviso_gerente: true,
  });

  assert.deepEqual(mapearJornadaOdoo({
    x_estado_jornada: false,
    x_pendiente_jornada: false,
    x_aviso_gerente: false,
  }), {
    estado_jornada: '',
    pendiente_jornada: '',
    aviso_gerente: false,
  });

  assert.deepEqual(valoresJornadaOdoo({
    estado_jornada: 'terminado',
    pendiente_jornada: '',
    aviso_gerente: false,
  }), {
    x_estado_jornada: 'terminado',
    x_pendiente_jornada: '',
    x_aviso_gerente: false,
  });
  assert.equal(valoresJornadaOdoo({ estado_jornada: '' }).x_estado_jornada, false);
});

test('la visibilidad condicional de prueba y estado final depende de estado_jornada', async () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /id="sec-prueba" hidden/);
  assert.match(src, /id="sec-estado-final" hidden/);
  assert.match(src, /id="pendiente-jornada"/);
  assert.match(src, /id="aviso-gerente"/);
  assert.match(src, /Estado del equipo al finalizar la jornada/);

  const app = { innerHTML: '' };
  const context = {
    window: { addEventListener() {}, scrollTo() {} },
    location: { hash: '#inicio' },
    URLSearchParams,
    console: { error() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      getElementById: (id) => id === 'app' ? app : (id === 'toast' ? { textContent: '', classList: { add() {}, remove() {} } } : null),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
  };
  vm.runInNewContext(src, context);
  await new Promise((resolve) => setImmediate(resolve));
  const form = context.window.ParadaPlantaFormulario;
  assert.equal(form.mostrarBloquesCierre(''), false);
  assert.equal(form.mostrarBloquesCierre('en_proceso'), false);
  assert.equal(form.mostrarBloquesCierre('detenido_repuesto'), false);
  assert.equal(form.mostrarBloquesCierre('detenido_otro'), false);
  assert.equal(form.mostrarBloquesCierre('terminado'), true);
  assert.equal(form.pendienteJornadaObligatorio('detenido_repuesto'), true);
  assert.equal(form.pendienteJornadaObligatorio('terminado'), false);
  assert.equal(JSON.stringify(form.numeracionFormulario('')), JSON.stringify({ jornada: 5, prueba: null, estadoFinal: null, fotos: 6, firmas: 7 }));
  assert.equal(JSON.stringify(form.numeracionFormulario('terminado')), JSON.stringify({ jornada: 5, prueba: 6, estadoFinal: 7, fotos: 8, firmas: 9 }));
  assert.equal(JSON.stringify(form.payloadCierre('en_proceso', { vacio: 'OK', estado: 'Operativo' })), JSON.stringify({
    vacio: '', carga: '', resultado: '', seguridad: '', estado: '',
  }));
  assert.equal(form.mostrarBloquePruebaDetalle({ estado_jornada: 'en_proceso' }), false);
  assert.equal(form.mostrarBloquePruebaDetalle({ estado_jornada: 'terminado' }), true);
  assert.equal(form.mostrarBloquePruebaDetalle({ estado: 'Operativo' }), true);
});
