'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, DIA, plano } = require('./mundo');

const tagDe = (e) => JSON.parse(e.getTag('moodle'));
const uidDe = (e) => { const x = e.getTag('moodle'); return x ? JSON.parse(x).u : null; };
const AHORA = local(2026, 12, 2, 5, 30);
const ve = (uid, resumen, dt, extra = []) =>
  ['BEGIN:VEVENT', 'UID:' + uid, 'SUMMARY:' + resumen, dt, ...extra, 'END:VEVENT'].join('\r\n');
const ics = (...v) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...v, 'END:VCALENDAR'].join('\r\n');
const dtZ = (a, m, d, h, mi) => 'DTSTART:' + [a, m, d].map((x) => String(x).padStart(2, '0')).join('') + 'T' + String(h).padStart(2, '0') + String(mi).padStart(2, '0') + '00Z';
// 23:59 local = 04:59Z del día siguiente
const FEED = ics(
  ve('t1', 'Tarea 1 is due', dtZ(2026, 12, 6, 4, 59), ['CATEGORIES:Física']),
  ve('t2', 'Examen final cierra', dtZ(2026, 12, 20, 4, 59), ['CATEGORIES:Cálculo'])
);

function mundoConFeed(texto) {
  const m = crearMundo();
  m.icsTexto = texto;
  return m;
}
const calMoodle = (m) => m.calendarios.find((c) => c.nombre === 'Tareas Moodle');

test('clasificación: entrega, apertura y neutro; limpieza conservadora del título', () => {
  const { ctx } = crearMundo();
  const c = (s) => plano(ctx.itemDesdeIcs({ uid: 'x', titulo: s, materia: '', inicioMs: 0, todoElDia: false }));
  assert.equal(c('Tarea 1 is due').tipo, 'entrega');
  assert.equal(c('Tarea 1 is due').titulo, 'Tarea 1');
  assert.equal(c('Vencimiento de Tarea 2').titulo, 'Tarea 2');
  assert.equal(c('Cuestionario closes').tipo, 'entrega');
  assert.equal(c('Foro opens').tipo, 'neutro');
  assert.equal(c('Se abre el foro (apertura)').tipo, 'neutro');
  assert.equal(c('Reunión de grupo').tipo, 'neutro');
  assert.equal(c('Tarea due diligence report').titulo, 'Tarea due diligence report');
});

test('Moodle nueva: crea el calendario propio y el evento con etiquetas', () => {
  const m = mundoConFeed(FEED);
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c.creados, 2);
  assert.equal(m.calendariosCreados, 1);
  assert.equal(m.propiedades.MOODLE_CALENDAR_ID, calMoodle(m).id);
  const ev = calMoodle(m).eventos.find((e) => uidDe(e) === 't1');
  assert.equal(tagDe(ev).v, local(2026, 12, 5, 23, 59));
  assert.equal(tagDe(ev).t, 'entrega');
  assert.equal(tagDe(ev).m, 'Física');
  assert.equal(tagDe(ev).n, 'Tarea 1');
  assert.equal(tagDe(ev).d, 0);
  assert.deepEqual(Object.keys(ev.etiquetas), ['moodle']);
  assert.equal(ev.inicio, local(2026, 12, 5, 23, 59) - 30 * 60000);
  assert.equal(ev.fin, local(2026, 12, 5, 23, 59));
  // segunda pasada sin cambios: no toca nada
  const c2 = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.deepEqual([c2.creados, c2.actualizados, c2.recreados, c2.borrados], [0, 0, 0, 0]);
  assert.equal(m.calendariosCreados, 1);
});

test('nunca adopta un calendario existente por nombre', () => {
  const m = mundoConFeed(FEED);
  const ajeno = m.nuevoCalendario('ajeno', 'Tareas Moodle');
  m.ctx.sincronizarMoodle(AHORA);
  assert.equal(m.calendariosCreados, 1);
  assert.equal(ajeno.eventos.length, 0);
});

test('Moodle cambiada: actualiza el mismo evento con setTime', () => {
  const m = mundoConFeed(FEED);
  m.ctx.sincronizarMoodle(AHORA);
  const antes = calMoodle(m).eventos.find((e) => uidDe(e) === 't1');
  m.icsTexto = ics(ve('t1', 'Tarea 1 is due', dtZ(2026, 12, 7, 4, 59), ['CATEGORIES:Física']), ve('t2', 'Examen final cierra', dtZ(2026, 12, 20, 4, 59), ['CATEGORIES:Cálculo']));
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c.actualizados, 1);
  assert.equal(calMoodle(m).eventos.length, 2);
  assert.equal(antes.fin, local(2026, 12, 6, 23, 59));
  assert.equal(tagDe(antes).v, local(2026, 12, 6, 23, 59));
});

test('cambio entre todo el día y con hora: borra y recrea', () => {
  const m = mundoConFeed(ics(ve('t1', 'Tarea 1 is due', 'DTSTART;VALUE=DATE:20261206'), ve('t2', 'Otra is due', dtZ(2026, 12, 20, 4, 59))));
  m.ctx.sincronizarMoodle(AHORA);
  const antes = calMoodle(m).eventos.find((e) => uidDe(e) === 't1');
  assert.equal(antes.todoElDia, true);
  assert.equal(tagDe(antes).v, local(2026, 12, 6));
  m.icsTexto = ics(ve('t1', 'Tarea 1 is due', dtZ(2026, 12, 7, 4, 59)), ve('t2', 'Otra is due', dtZ(2026, 12, 20, 4, 59)));
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c.recreados, 1);
  assert.equal(antes.borrado, true);
  const nuevo = calMoodle(m).eventos.find((e) => uidDe(e) === 't1');
  assert.equal(nuevo.todoElDia, false);
});

test('retirada: borra futuro ausente salvo que supere el máximo del feed; nunca pasados', () => {
  const m = mundoConFeed(ics(
    ve('pasada', 'Vieja is due', dtZ(2026, 11, 20, 4, 59)),
    ve('t1', 'Tarea 1 is due', dtZ(2026, 12, 6, 4, 59)),
    ve('t2', 'Tarea 2 is due', dtZ(2026, 12, 10, 4, 59)),
    ve('t3', 'Tarea 3 is due', dtZ(2026, 12, 30, 4, 59))
  ));
  m.ctx.sincronizarMoodle(AHORA);
  assert.equal(calMoodle(m).eventos.length, 4);
  // el feed ahora solo trae t2: t1 (futuro, <= máx) se borra; t3 (> máx) y la pasada se conservan
  m.icsTexto = ics(ve('t2', 'Tarea 2 is due', dtZ(2026, 12, 10, 4, 59)));
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c.borrados, 1);
  const uids = calMoodle(m).eventos.map((e) => uidDe(e)).sort();
  assert.deepEqual(uids, ['pasada', 't2', 't3']);
});

test('evento ajeno sin moodle_uid queda intacto; duplicados por uid se reducen', () => {
  const m = mundoConFeed(FEED);
  m.ctx.sincronizarMoodle(AHORA);
  const cal = calMoodle(m);
  const ajeno = cal.agregar('Mi cita', local(2026, 12, 8, 9), local(2026, 12, 8, 10));
  const dup = cal.agregar('dup', local(2026, 12, 5, 23), local(2026, 12, 5, 23, 59));
  dup.setTag('moodle', JSON.stringify({ u: 't1', v: local(2026, 12, 5, 23, 59), t: 'entrega', m: '', n: 'x', d: 0 }));
  m.icsTexto = ics(ve('t1', 'Tarea 1 is due', dtZ(2026, 12, 6, 4, 59), ['CATEGORIES:Física']));
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(ajeno.borrado, false);
  assert.equal(c.borrados >= 1, true);
  assert.equal(cal.eventos.filter((e) => uidDe(e) === 't1').length, 1);
  assert.ok(cal.eventos.includes(ajeno));
});

test('no crea eventos con vencimiento anterior a hace 60 días', () => {
  const m = mundoConFeed(ics(ve('vieja', 'Vieja is due', dtZ(2026, 9, 1, 4, 59)), ve('t1', 'Tarea 1 is due', dtZ(2026, 12, 6, 4, 59))));
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c.creados, 1);
});

for (const [nombre, preparar] of [
  ['ICS caído (HTTP 500)', (m) => { m.icsCodigo = 500; }],
  ['ICS vacío', (m) => { m.icsTexto = ''; }],
  ['ICS truncado', (m) => { m.icsTexto = FEED.slice(0, FEED.length - 40); }],
  ['ICS sin VEVENT', (m) => { m.icsTexto = ics(); }],
  ['ICS con evento inválido', (m) => { m.icsTexto = ics(ve('t2', 'Examen final cierra', dtZ(2026, 12, 20, 4, 59)), ve('malo', 'X', 'DTSTART:20261399T000000Z')); }]
]) {
  test('feed no fiable no borra nada: ' + nombre, () => {
    const m = mundoConFeed(FEED);
    m.ctx.sincronizarMoodle(AHORA);
    const antes = calMoodle(m).eventos.length;
    preparar(m);
    m.logs.length = 0;
    m.ctx.sincronizarMoodle(AHORA);
    assert.equal(calMoodle(m).eventos.length, antes);
    assert.equal(calMoodle(m).eventos.every((e) => !e.borrado), true);
    assert.ok(m.logs.some((l) => l.startsWith('Moodle:')));
    assert.ok(m.logs.every((l) => !l.includes('SECRETO_MOODLE') && !l.includes('moodle.ejemplo')));
  });
}

test('si un evento falla al escribir, registra y sigue con los demás', () => {
  const m = mundoConFeed(FEED);
  m.ctx.sincronizarMoodle(AHORA);
  const cal = calMoodle(m);
  const t1 = cal.eventos.find((e) => uidDe(e) === 't1');
  t1.fallarAlBorrar = true;
  m.icsTexto = ics(ve('t1', 'Tarea 1 is due', 'DTSTART;VALUE=DATE:20261206'), ve('t2', 'Examen final cierra', dtZ(2026, 12, 21, 4, 59), ['CATEGORIES:Cálculo']));
  const c = plano(m.ctx.sincronizarMoodle(AHORA));
  assert.equal(c.fallos, 1);
  assert.equal(c.actualizados, 1);
});

test('plan puro: la medianoche y el todo el día no se confunden', () => {
  const { ctx } = crearMundo();
  const f = (o) => ctx.diaDeEntrega(Object.assign({ venceMs: 0, todoElDia: false }, o));
  assert.equal(f({ venceMs: local(2026, 12, 3, 0) }), local(2026, 12, 2));
  assert.equal(f({ venceMs: local(2026, 12, 3, 0), todoElDia: true }), local(2026, 12, 3));
  assert.equal(f({ venceMs: local(2026, 12, 2, 23, 59) }), local(2026, 12, 2));
});

test('lectura para audios usa las etiquetas (moodle_vence), no la hora del evento', () => {
  const m = mundoConFeed(FEED);
  m.ctx.sincronizarMoodle(AHORA);
  const ev = calMoodle(m).eventos.find((e) => uidDe(e) === 't1');
  ev.inicio += DIA; ev.fin += DIA; // el usuario lo movió a mano
  const items = m.ctx.leerMoodleGuardado(local(2026, 12, 5, 5, 30)).map((i) => ({ uid: i.uid, venceMs: i.venceMs }));
  const t1 = items.find((i) => i.uid === 't1');
  assert.equal(t1.venceMs, local(2026, 12, 5, 23, 59));
});

test('calendarios del usuario: excluye Moodle, rechazados y tolera un fallo', () => {
  const m = crearMundo();
  const a = m.nuevoCalendario('a', 'Principal');
  const b = m.nuevoCalendario('b', 'Familia');
  const mo = m.nuevoCalendario('moo', 'Tareas Moodle');
  m.propiedades.MOODLE_CALENDAR_ID = 'moo';
  a.agregar('Cita', local(2026, 12, 2, 9), local(2026, 12, 2, 10), false, { id: 'x1' });
  a.agregar('Rechazada', local(2026, 12, 2, 11), local(2026, 12, 2, 12), false, { estado: 'NO' });
  b.falla = true;
  mo.agregar('Tarea', local(2026, 12, 2, 9), local(2026, 12, 2, 10));
  const r = plano(m.ctx.leerEventosCalendario(local(2026, 12, 2), local(2026, 12, 3)));
  assert.deepEqual(r.map((e) => e.titulo), ['Cita']);
  assert.deepEqual(Object.keys(r[0]).sort(), ['calendario', 'finMs', 'id', 'inicioMs', 'titulo', 'todoElDia']);
  a.falla = true;
  assert.throws(() => m.ctx.leerEventosCalendario(local(2026, 12, 2), local(2026, 12, 3)), /fallaron todos/);
});

test('un evento de todo el día usa su fecha local (fin exclusivo)', () => {
  const m = crearMundo();
  const a = m.nuevoCalendario('a', 'Principal');
  a.agregar('Feriado', local(2026, 12, 2), local(2026, 12, 3), true);
  const r = plano(m.ctx.leerEventosCalendario(local(2026, 12, 2), local(2026, 12, 3)));
  assert.equal(r[0].todoElDia, true);
  assert.equal(r[0].inicioMs, local(2026, 12, 2));
  assert.equal(r[0].finMs, local(2026, 12, 3));
});
