import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { crearServidor } from '../server.js';

test('el registro exige sesión y la autorización sigue separada', async t => {
  const ficha = { numero: 'FPP-PRUEBA', equipo_id: 1, tecnico: 'Técnico de prueba',
    estado: 'Operativo', hallazgos: 'detalle de prueba', fotos: [],
    autorizacion: { firma: true, decision: 'Autoriza', fecha_hora: '2026-12-21T09:00' } };
  let lecturas = 0;
  const almacen = { nombre: 'prueba', listar: async () => { lecturas++; return [ficha]; } };
  const gestorAcceso = { verificar: async token => ({
    tecnico: { nombre: 'Técnico', puede_autorizar: false },
    gerente: { nombre: 'Gerente', puede_autorizar: true }
  })[token] || null };
  const server = crearServidor(almacen, { gestorAcceso });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const pedir = (path = '', token) => fetch('http://127.0.0.1:' + server.address().port + '/api/fichas' + path,
    { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  assert.equal((await pedir()).status, 401);
  assert.equal((await pedir('', 'vencida')).status, 401);
  assert.equal((await pedir('?vista=rodrigo', 'tecnico')).status, 403);
  assert.equal(lecturas, 0);
  const regular = await pedir('', 'tecnico');
  assert.equal(regular.status, 200);
  assert.equal(regular.headers.get('cache-control'), 'no-store');
  const result = (await regular.json()).fichas[0];
  assert.equal(result.numero, 'FPP-PRUEBA');
  assert.equal(result.autorizacion.firma, true);
  assert.equal('hallazgos' in result, false);
  assert.equal('fotos' in result, false);
  const especial = await pedir('?vista=rodrigo', 'gerente');
  assert.equal(especial.status, 200);
  assert.equal((await especial.json()).fichas[0].hallazgos, 'detalle de prueba');
});

test('el ingreso al registro desde la vista web solicita sesión y envía credencial', async () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const modalidad of ['sin sesión', 'sesión', 'vencida al listar']) {
    const app = { innerHTML: '' };
    const calls = [];
    let session = modalidad === 'sin sesión' ? null : JSON.stringify({ token:'tecnico' });
    const context = { window: { addEventListener(){}, scrollTo(){} },
      location: { hash:'#registro' }, URLSearchParams, console:{error(){}}, 
      sessionStorage:{getItem:()=>session,setItem:(_,v)=>{session=v;},removeItem:()=>{session=null;}},
      document:{getElementById:(id)=>id==='app'?app:null,querySelectorAll:()=>[],addEventListener(){}},
      fetch:async (url, opt)=>{
        calls.push([url,opt.headers.Authorization]);
        if(url==='/api/sesion') return {ok:true,json:async()=>({usuario:{nombre:'Técnico'}})};
        if(url==='/api/usuarios') return {ok:true,json:async()=>({usuarios:[]})};
        if(modalidad==='vencida al listar') return {ok:false,status:401,json:async()=>({error:'Vencida'})};
        return {ok:true,json:async()=>({fichas:[]})};
      }
    };
    vm.runInNewContext(src,context);
    await new Promise(resolve => setImmediate(resolve));
    if(modalidad==='sin sesión') assert.equal(calls.some(([u])=>u==='/api/fichas'),false);
    else assert.deepEqual(calls.find(([u])=>u==='/api/fichas'),['/api/fichas','Bearer tecnico']);
    assert.match(app.innerHTML,modalidad==='sesión'?/Registro de Diagnóstico/:/Ingresar a Parada/);
  }
});
