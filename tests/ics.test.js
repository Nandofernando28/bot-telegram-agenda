'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cargar } = require('./cargar');
const { serviciosFecha, local, plano } = require('./mundo');

const ctx = cargar({ PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ CFG_NOMBRE: 'Alex' }) }) }, Logger: { log() {} }, ...serviciosFecha() });
const envolver = (...vevents) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...vevents, 'END:VCALENDAR'].join('\r\n');
const vevent = (...lineas) => ['BEGIN:VEVENT', ...lineas, 'END:VEVENT'].join('\r\n');
const parsear = (t) => plano(ctx.icsParsear(t));

test('UTC, VALUE=DATE, TZID y flotante', () => {
  const r = parsear(envolver(
    vevent('UID:a', 'SUMMARY:Utc', 'DTSTART:20261203T040000Z'),
    vevent('UID:b', 'SUMMARY:Fecha', 'DTSTART;VALUE=DATE:20261203'),
    vevent('UID:c', 'SUMMARY:Tz', 'DTSTART;TZID=America/Guayaquil:20261203T090000'),
    vevent('UID:d', 'SUMMARY:Flot', 'DTSTART:20261203T090000'),
    vevent('UID:e', 'SUMMARY:TzUtc', 'DTSTART;TZID=UTC:20261203T140000')
  ));
  const por = Object.fromEntries(r.eventos.map((e) => [e.uid, e]));
  assert.equal(por.a.inicioMs, Date.UTC(2026, 11, 3, 4));
  assert.equal(por.b.inicioMs, local(2026, 12, 3));
  assert.equal(por.b.todoElDia, true);
  assert.equal(por.c.inicioMs, local(2026, 12, 3, 9));
  assert.equal(por.d.inicioMs, local(2026, 12, 3, 9));
  assert.equal(por.e.inicioMs, Date.UTC(2026, 11, 3, 14));
  assert.equal(r.invalidos, 0);
  assert.equal(r.total, 5);
});

test('líneas plegadas (CRLF/LF, espacio o tab), escapes y materia', () => {
  const t = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x1\nSUMMARY:Entrega de la tar\n ea\\, con\\; coma\\ny salto \\\\\n\tfin\nCATEGORIES:Matem\\,áticas,Otra\nDTSTART:20261203T040000Z\nEND:VEVENT\nEND:VCALENDAR\n';
  const r = parsear(t);
  assert.equal(r.eventos[0].titulo, 'Entrega de la tarea, con; coma\ny salto \\fin');
  assert.equal(r.eventos[0].materia, 'Matem,áticas');
});

test('inválidos, cancelados y UID duplicado (gana el último)', () => {
  const r = parsear(envolver(
    vevent('UID:ok', 'SUMMARY:Uno', 'DTSTART:20261203T040000Z'),
    vevent('SUMMARY:SinUid', 'DTSTART:20261203T040000Z'),
    vevent('UID:sinfecha', 'SUMMARY:SinFecha'),
    vevent('UID:imposible', 'SUMMARY:X', 'DTSTART:20261302T040000Z'),
    vevent('UID:feb30', 'SUMMARY:X', 'DTSTART;VALUE=DATE:20260230'),
    vevent('UID:canc', 'SUMMARY:Cancelado', 'STATUS:CANCELLED', 'DTSTART:20261203T040000Z'),
    vevent('UID:ok', 'SUMMARY:Dos', 'DTSTART:20261204T040000Z')
  ));
  assert.equal(r.eventos.length, 1);
  assert.equal(r.eventos[0].titulo, 'Dos');
  assert.equal(r.invalidos, 4);
});

test('VALARM anidado no contamina el evento', () => {
  const r = parsear(envolver(vevent('UID:v', 'SUMMARY:Real', 'DTSTART:20261203T040000Z', 'BEGIN:VALARM', 'SUMMARY:Alarma', 'ACTION:DISPLAY', 'END:VALARM')));
  assert.equal(r.eventos[0].titulo, 'Real');
});

test('icsEsCompleto detecta truncados y vacíos', () => {
  assert.equal(ctx.icsEsCompleto(''), false);
  assert.equal(ctx.icsEsCompleto('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a'), false);
  assert.equal(ctx.icsEsCompleto('<html>error</html>'), false);
  assert.equal(ctx.icsEsCompleto(envolver()), true);
  assert.equal(plano(ctx.icsParsear(envolver())).total, 0);
});
