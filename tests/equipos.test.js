import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { crearAlmacenLocal } from '../almacen-local.js';
import {
  filtrarEquipos,
  fusionarEquipos,
  leerCatalogoEstatico,
  normalizarBusqueda,
} from '../equipos-catalogo.js';
import { actualizarCatalogoEquipos, crearServidor, validarFicha } from '../server.js';

const catalogo = leerCatalogoEstatico();

function porId(id) {
  return catalogo.find((e) => Number(e.id) === Number(id));
}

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

test('el catálogo estático tiene 127 equipos e incluye las máquinas 174, 175 y 176', () => {
  assert.equal(catalogo.length, 127);
  assert.deepEqual(porId(174), {
    id: 174,
    nombre: '265-Plegadora hidraulica',
    nombre_odoo: '265-Plegadora hidraulica',
    ubicacion: 'Dp1/Chapa LC - Porton 5',
    sector: '',
    puente: null,
    registro: null,
    izaje: false,
  });
  assert.deepEqual(porId(175), {
    id: 175,
    nombre: '180-PUNZONADORA HIDRAULICA',
    nombre_odoo: '180-PUNZONADORA HIDRAULICA',
    ubicacion: 'Dp1/Chapa LC - Porton 5',
    sector: 'ESTRUCTURA CORTE',
    puente: null,
    registro: null,
    izaje: false,
  });
  assert.deepEqual(porId(176), {
    id: 176,
    nombre: '207-GUILLOTINA HIDRAULICA',
    nombre_odoo: '207-GUILLOTINA HIDRAULICA',
    ubicacion: 'Dp1/Chapa LC - Porton 5',
    sector: 'ESTRUCTURA CORTE',
    puente: null,
    registro: null,
    izaje: false,
  });
  const js = fs.readFileSync(new URL('../public/datos/equipos.js', import.meta.url), 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(js, ctx);
  assert.equal(ctx.window.EQUIPOS.length, 127);
  assert.equal(ctx.window.EQUIPOS.some((e) => e.id === 174), true);
  assert.equal(JSON.stringify(ctx.window.EQUIPOS), JSON.stringify(catalogo));
});

test('la fusión con Odoo conserva metadatos de planta, completa ubicación vacía y respeta exclusiones', () => {
  const fusion = fusionarEquipos([
    { id: 25, name: 'PG-01-PUENTE GRUA', location_id: [10, 'Dp1/Conformado - Porton 8'], workcenter_id: [3, 'CONFORMADO'], category_id: [1, 'PLANTA'] },
    { id: 174, name: '265-Plegadora hidraulica', location_id: false, workcenter_id: false, category_id: [1, 'PLANTA'] },
    { id: 175, name: '180-PUNZONADORA HIDRAULICA', location_id: [11, 'Dp1/Chapa LC - Porton 5'], workcenter_id: [8, 'ESTRUCTURA CORTE'], category_id: [1, 'PLANTA'] },
    { id: 200, name: 'NUEVA-MAQUINA', location_id: [12, 'Dp1/LASER'], workcenter_id: false, category_id: [1, 'PLANTA'] },
    { id: 96, name: 'FLOTA', location_id: false, workcenter_id: false, category_id: [1, 'PLANTA'] },
    { id: 50, name: 'UNIDAD FLOTA', location_id: false, workcenter_id: false, category_id: [2, 'UNIDADES DE FLOTA'] },
    { id: 51, name: 'EQUIPO OBRA', location_id: false, workcenter_id: [19, 'OBRA'], category_id: [1, 'PLANTA'] },
  ], catalogo);

  const pg = fusion.find((e) => e.id === 25);
  assert.equal(pg.puente, 'PG-01');
  assert.equal(pg.registro, 'Puente grúa 1');
  assert.equal(pg.izaje, true);

  const plegadora = fusion.find((e) => e.id === 174);
  assert.equal(plegadora.ubicacion, 'Dp1/Chapa LC - Porton 5');
  assert.equal(plegadora.sector, '');

  const nueva = fusion.find((e) => e.id === 200);
  assert.equal(nueva.nombre, 'NUEVA-MAQUINA');
  assert.equal(nueva.ubicacion, 'Dp1/LASER');
  assert.equal(nueva.izaje, false);

  assert.equal(fusion.some((e) => [96, 50, 51].includes(e.id)), false);
  assert.equal(fusion[0].izaje, true);
  const resto = fusion.filter((e) => !e.izaje).map((e) => e.nombre);
  assert.deepEqual(resto, [...resto].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })));
});

test('el buscador ignora mayúsculas y tildes y coincide por nombre, sector, ubicación, puente, registro o código', () => {
  const src = fs.readFileSync(new URL('../public/equipos-busqueda.js', import.meta.url), 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(src, ctx);
  const buscar = ctx.window.EquiposBusqueda.filtrarEquipos;

  assert.equal(normalizarBusqueda('Plegadora hidráulica'), 'plegadora hidraulica');
  assert.equal(buscar(catalogo, 'plegadora hidraulica').some((e) => e.id === 174), true);
  assert.equal(buscar(catalogo, 'PUNZONADORA HIDRAULICA').some((e) => e.id === 175), true);
  assert.equal(buscar(catalogo, 'estructura corte').some((e) => e.id === 176), true);
  assert.equal(buscar(catalogo, 'porton 5').some((e) => e.id === 174), true);
  assert.equal(buscar(catalogo, 'pg-01').some((e) => e.id === 25), true);
  assert.equal(buscar(catalogo, 'puente grua 1').some((e) => e.id === 25), true);
  assert.equal(buscar(catalogo, '174').some((e) => e.id === 174), true);
  assert.equal(filtrarEquipos(catalogo, 'GUILLOTINA HIDRAULICA').some((e) => e.id === 176), true);
  assert.equal(buscar(catalogo, 'xyz-no-existe').length, 0);
});

test('GET /api/equipos en modo local devuelve el catálogo estático y cachea la respuesta', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parada-eq-'));
  const almacen = crearAlmacenLocal(dir);
  await conServidor(almacen, { cacheEquiposMs: 60_000 }, async (base) => {
    const r1 = await fetch(base + '/api/equipos');
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(j1.fuente, 'estatico');
    assert.equal(j1.equipos.length, 127);
    assert.equal(j1.equipos.some((e) => e.id === 176), true);
    const r2 = await fetch(base + '/api/equipos');
    const j2 = await r2.json();
    assert.equal(j2.cache, true);
    const r3 = await fetch(base + '/api/equipos?refresh=1');
    const j3 = await r3.json();
    assert.equal(j3.cache, false);
    assert.equal(j3.equipos.length, 127);
  });
});

test('GET /api/equipos fusiona Odoo, cachea y cae al JSON estático si Odoo falla o tarda', async () => {
  let llamadas = 0;
  const vivo = fusionarEquipos([
    { id: 174, name: '265-Plegadora hidraulica', location_id: [1, 'Dp1/Chapa LC - Porton 5'], workcenter_id: false, category_id: [1, 'PLANTA'] },
    { id: 201, name: 'MAQUINA NUEVA ODOO', location_id: false, workcenter_id: [4, 'CONFORMADO'], category_id: [1, 'PLANTA'] },
  ], catalogo);
  const almacenOk = {
    nombre: 'odoo',
    async listarEquipos() { llamadas++; return vivo; },
  };
  const gestorAcceso = { verificar: async () => null };
  await conServidor(almacenOk, { secreto: 'prueba', cacheEquiposMs: 60_000, gestorAcceso }, async (base) => {
    const r1 = await fetch(base + '/api/equipos');
    const j1 = await r1.json();
    assert.equal(j1.fuente, 'odoo');
    assert.equal(j1.equipos.some((e) => e.id === 201), true);
    assert.equal(j1.equipos.find((e) => e.id === 174).ubicacion, 'Dp1/Chapa LC - Porton 5');
    await fetch(base + '/api/equipos');
    assert.equal(llamadas, 1);
    await fetch(base + '/api/equipos?refresh=1');
    assert.equal(llamadas, 2);
    assert.equal(validarFicha({
      equipo_id: 201, tecnico: 'T', problema: 'P', estado: 'Operativo',
      estado_jornada: 'terminado',
      firma_tecnico: 'data:image/png;base64,aaa',
    }).includes('Elegí un equipo de la lista de la parada de planta'), false);
  });

  const almacenFalla = {
    nombre: 'odoo',
    async listarEquipos() { throw new Error('Odoo caído'); },
  };
  await conServidor(almacenFalla, { secreto: 'prueba', gestorAcceso }, async (base) => {
    const r = await fetch(base + '/api/equipos');
    const j = await r.json();
    assert.equal(j.fuente, 'estatico');
    assert.equal(j.equipos.length, 127);
    assert.equal(j.equipos.some((e) => e.id === 175), true);
  });

  const almacenLento = {
    nombre: 'odoo',
    listarEquipos() { return new Promise(() => {}); },
  };
  await conServidor(almacenLento, { secreto: 'prueba', timeoutEquiposMs: 40, gestorAcceso }, async (base) => {
    const r = await fetch(base + '/api/equipos');
    const j = await r.json();
    assert.equal(j.fuente, 'estatico');
    assert.equal(j.equipos.length, 127);
  });
});

test('la ficha acepta las máquinas nuevas del catálogo estático', () => {
  actualizarCatalogoEquipos(catalogo);
  for (const id of [174, 175, 176]) {
    const errores = validarFicha({
      equipo_id: id, tecnico: 'Técnico', problema: 'Prueba', estado: 'Operativo',
      estado_jornada: 'terminado',
      firma_tecnico: 'data:image/png;base64,aaa',
    });
    assert.equal(errores.includes('Elegí un equipo de la lista de la parada de planta'), false);
  }
});
