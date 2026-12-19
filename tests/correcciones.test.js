'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { crearMundo, local, plano, respuesta } = require('./mundo');

const AHORA = local(2026, 12, 2, 5, 30);
const ve = (uid, resumen, dt, extra = []) => ['BEGIN:VEVENT', 'UID:' + uid, 'SUMMARY:' + resumen, dt, ...extra, 'END:VEVENT'].join('\r\n');
const ics = (...v) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...v, 'END:VCALENDAR'].join('\r\n');
// 23:59 local del día d de diciembre = 04:59Z del día siguiente
const dt = (d) => 'DTSTART:202612' + String(d + 1).padStart(2, '0') + 'T045900Z';
const cal = (m) => m.calendarios.find((c) => c.nombre === 'Tareas Moodle');
const uidDe = (e) => JSON.parse(e.getTag('moodle')).u;

test('1) leerPropiedades devuelve el valor sin espacios ni saltos', () => {
  const m = crearMundo({ propiedades: { TELEGRAM_TOKEN: '  abc:123\n' } });
  assert.equal(m.ctx.leerPropiedades(['TELEGRAM_TOKEN']).TELEGRAM_TOKEN, 'abc:123');
  m.ctx.enviarTexto('hola');
  const url = m.peticiones.find((p) => p.url.includes('sendMessage')).url;
  assert.equal(url, 'https://api.telegram.org/botabc:123/sendMessage');
});

test('2) VoiceRSS: la clave no aparece en errores ni logs aunque el servicio rechace', () => {
  const m = crearMundo();
  m.ttsCuerpo = respuesta(200, 'ERROR: The API key is invalid! CLAVE_VOICERSS_SECRETA');
  m.nuevoCalendario('p', 'Principal');
  m.ctx.ejecutarEnvios({ ahoraMs: AHORA });
  assert.equal(m.envios[0].metodo, 'sendMessage');
  assert.ok(m.logs.every((l) => !l.includes('CLAVE_VOICERSS_SECRETA') && !l.includes('API key')));
  assert.ok(m.logs.some((l) => l.includes('VoiceRSS rechazó la petición')));
});

test('3) las lecturas de texto usan getContentText("UTF-8")', () => {
  const m = crearMundo();
  m.icsTexto = ics(ve('a', 'Tarea is due', dt(6)));
  const argumentos = [];
  const base = m.rutas.personalizada;
  // Envuelve las respuestas del enrutador por defecto para registrar el argumento.
  const fetchOriginal = m.ctx.UrlFetchApp.fetch;
  m.ctx.UrlFetchApp.fetch = (url, op) => {
    const r = fetchOriginal(url, op);
    const original = r.getContentText;
    return { getResponseCode: r.getResponseCode, getContentText: (c) => { argumentos.push(c); return original(); } };
  };
  m.ctx.obtenerClima();
  m.ctx.sincronizarMoodle(AHORA);
  m.ctx.enviarTexto('hola');
  assert.ok(argumentos.length >= 3);
  assert.ok(argumentos.every((a) => a === 'UTF-8'));
  assert.equal(base, undefined);
});

test('4) etiqueta única "moodle" con JSON, recorte a 200 y JSON inválido ignorado', () => {
  const m = crearMundo();
  const largo = 'T'.repeat(300);
  m.icsTexto = ics(ve('a', largo + ' is due', dt(6), ['CATEGORIES:' + 'M'.repeat(300)]));
  m.ctx.sincronizarMoodle(AHORA);
  const ev = cal(m).eventos[0];
  assert.deepEqual(Object.keys(ev.etiquetas), ['moodle']);
  const o = JSON.parse(ev.getTag('moodle'));
  assert.deepEqual(Object.keys(o).sort(), ['d', 'm', 'n', 't', 'u', 'v']);
  assert.equal(o.n.length, 200);
  assert.equal(o.m.length, 200);
  // sin actualización infinita
  const c2 = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.deepEqual([c2.creados, c2.actualizados, c2.recreados, c2.borrados], [0, 0, 0, 0]);
  // JSON inválido: se ignora y no se toca
  const raro = cal(m).agregar('raro', local(2026, 12, 9, 9), local(2026, 12, 9, 10));
  raro.setTag('moodle', 'esto no es json');
  const c3 = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c3.borrados, 0);
  assert.equal(raro.borrado, false);
  assert.ok(m.ctx.leerMoodleGuardado(local(2026, 12, 9, 5, 30)).every((i) => i.uid === 'a'));
});

test('4b) si setTag falla tras crear, se borra el evento recién creado y se registra el fallo', () => {
  const m = crearMundo();
  m.icsTexto = ics(ve('a', 'Tarea is due', dt(6)));
  m.ctx.sincronizarMoodle(AHORA);
  const c = cal(m);
  c.createEvent = (t, i, f) => {
    const e = c.agregar(t, i.getTime(), f.getTime(), false);
    e.setTag = () => { throw new Error('setTag caído'); };
    return e;
  };
  m.icsTexto = ics(ve('a', 'Tarea is due', dt(6)), ve('b', 'Otra is due', dt(8)));
  const r = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(r.fallos, 1);
  assert.equal(c.eventos.length, 1);
  assert.equal(uidDe(c.eventos[0]), 'a');
});

test('5) presupuesto de tiempo: para, informa pendientes, prioriza lo próximo y continúa después', () => {
  const m = crearMundo();
  m.icsTexto = ics(ve('d9', 'N9 is due', dt(9)), ve('d3', 'N3 is due', dt(3)), ve('d7', 'N7 is due', dt(7)), ve('d4', 'N4 is due', dt(4)), ve('viejo', 'Viejo is due', 'DTSTART:20261120T045900Z'));
  let n = 0;
  const reloj = () => (n++ < 3 ? 0 : 500000); // inicio, antes de op 1, antes de op 2, luego agotado
  const r = plano(m.ctx.sincronizarMoodle(AHORA, { reloj, presupuestoMs: 120000 }));
  assert.equal(r.creados, 2);
  assert.equal(r.pendientes, 3);
  assert.deepEqual(cal(m).eventos.map(uidDe).sort(), ['d3', 'd4']);
  assert.ok(m.logs.some((l) => /quedan 3 cambio/.test(l)));
  const r2 = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(r2.pendientes, 0);
  assert.equal(r2.creados, 3);
  assert.equal(cal(m).eventos.length, 5);
});

test('6) normalizarTitulo usa escapes (sin caracteres combinantes literales)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Redaccion.gs'), 'utf8');
  assert.equal(/[̀-ͯ]/.test(src), false);
  assert.ok(src.includes('[\\u0300-\\u036f]'));
  const { ctx } = crearMundo();
  assert.equal(ctx.normalizarTitulo('  Reunión  de   ÁRBOLES '), 'reunion de arboles');
});

test('7) duplicados de uid pasados no se borran; los futuros sí', () => {
  const { ctx } = crearMundo();
  const ex = (uid, v) => ({ uid, venceMs: v, titulo: 'T', materia: '', tipo: 'entrega', todoElDia: false, ref: {} });
  const item = (uid, v) => ({ uid, venceMs: v, titulo: 'T', materia: '', tipo: 'entrega', todoElDia: false });
  const pasado = AHORA - 86400000, futuro = AHORA + 86400000;
  const p1 = ctx.planificarSincronizacion([item('a', pasado)], [ex('a', pasado), ex('a', pasado)], AHORA, 0);
  assert.equal(p1.borrar.length, 0);
  const p2 = ctx.planificarSincronizacion([item('a', futuro)], [ex('a', futuro), ex('a', futuro)], AHORA, 0);
  assert.equal(p2.borrar.length, 1);
});
