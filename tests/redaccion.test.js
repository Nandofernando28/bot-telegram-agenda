'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cargar } = require('./cargar');
const { serviciosFecha, local, DIA } = require('./mundo');

const ctx = cargar({ PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ CFG_NOMBRE: 'Alex' }) }) }, Logger: { log() {} }, ...serviciosFecha() });
const ahora = local(2026, 12, 2, 5, 30); // miércoles
const ev = (titulo, ini, fin, todo = false, id) => ({ id: id || titulo + ini, titulo, inicioMs: ini, finMs: fin, todoElDia: todo, calendario: 'x' });
const dia = (eventos, moodle = [], clima = 'se espera un día soleado', ahoraMs = ahora) =>
  ctx.construirTextoDia({ ahoraMs, clima, eventos, moodle });

test('día vacío: saludo + solo clima', () => {
  assert.equal(dia([]), 'Buenos días Alex, se espera un día soleado.');
});

test('miércoles 2 de diciembre con Trabajo y Métodos Formales', () => {
  const t = dia([
    ev('Métodos Formales', local(2026, 12, 2, 16), local(2026, 12, 2, 18)),
    ev('Trabajo', local(2026, 12, 2, 8), local(2026, 12, 2, 15, 30))
  ]);
  assert.equal(t, 'Buenos días Alex, se espera un día soleado. Hoy, miércoles 2 de diciembre, tienes dos actividades. ' +
    'Trabajo, de 8 de la mañana a 3 y media de la tarde. Métodos Formales, de 4 a 6 de la tarde.');
});

test('singular, plural y números hasta diez en letra', () => {
  assert.match(dia([ev('A', local(2026, 12, 2, 9), local(2026, 12, 2, 10))]), /tienes una actividad\./);
  const once = Array.from({ length: 11 }, (_, i) => ev('E' + i, local(2026, 12, 2, 8), local(2026, 12, 2, 9)));
  assert.match(dia(once), /tienes 11 actividades\./);
  const tres = Array.from({ length: 3 }, (_, i) => ev('E' + i, local(2026, 12, 2, 8), local(2026, 12, 2, 9)));
  assert.match(dia(tres), /tienes tres actividades\./);
});

test('examen de todo el día va primero y solo lleva el nombre', () => {
  const t = dia([
    ev('Clase', local(2026, 12, 2, 7), local(2026, 12, 2, 9)),
    ev('Examen de Cálculo', local(2026, 12, 2), local(2026, 12, 3), true)
  ]);
  assert.match(t, /tienes dos actividades\. Examen de Cálculo\. Clase, de 7 a 9 de la mañana\./);
});

test('horas habladas', () => {
  const h = (a, m) => ctx.fraseHora(local(2026, 12, 2, a, m));
  assert.equal(h(8, 0), 'las 8 de la mañana');
  assert.equal(h(15, 30), 'las 3 y media de la tarde');
  assert.equal(h(11, 15), 'las 11 y cuarto de la mañana');
  assert.equal(h(12, 0), 'las 12 del mediodía');
  assert.equal(h(0, 0), 'las 12 de la noche');
  assert.equal(h(13, 0), 'la 1 de la tarde');
  assert.equal(h(19, 0), 'las 7 de la noche');
  assert.equal(h(2, 0), 'las 2 de la madrugada');
  assert.equal(h(0, 1), 'las 12 y 1 de la madrugada');
  assert.equal(h(9, 20), 'las 9 y 20 de la mañana');
  assert.equal(ctx.fraseHoraA(local(2026, 12, 2, 1, 0)), 'a la 1 de la madrugada');
  assert.equal(ctx.fraseHoraA(local(2026, 12, 2, 14, 0)), 'a las 2 de la tarde');
  assert.equal(ctx.fraseRango(local(2026, 12, 2, 13), local(2026, 12, 2, 15)), 'de la 1 a las 3 de la tarde');
});

test('evento sin hora (todo el día) y título vacío / con URL y caracteres de control', () => {
  const t = dia([ev('  ', local(2026, 12, 2), local(2026, 12, 3), true), ev('Ver https://zoom.us/j/123\u0007  ahora\n\nya', local(2026, 12, 2, 10), local(2026, 12, 2, 11))]);
  assert.match(t, /Actividad sin título\./);
  assert.match(t, /Ver ahora ya, de 10 a 11 de la mañana\./);
  assert.ok(!t.includes('http'));
});

test('evento de varios días y cruce de medianoche', () => {
  const e = ev('Viaje', local(2026, 12, 1, 20), local(2026, 12, 3, 8));
  assert.match(dia([e]), /Viaje, continúa durante todo el día\./); // miércoles: cubre todo
  const jueves = local(2026, 12, 3, 5, 30);
  assert.match(dia([e], [], 'x', jueves), /Viaje, continúa hasta las 8 de la mañana\./);
  const martes = local(2026, 12, 1, 5, 30);
  assert.match(dia([e], [], 'x', martes), /Viaje, desde las 8 de la noche hasta el jueves 3 de diciembre\./);
  // termina exactamente a las 00:00: no ocupa el día siguiente
  const e2 = ev('Guardia', local(2026, 12, 2, 22), local(2026, 12, 3, 0));
  assert.match(dia([e2]), /Guardia, de 10 a 12 de la noche\./);
  assert.equal(dia([e2], [], 'x', jueves), 'Buenos días Alex, x.');
  // todo el día de varios días aparece cada día
  const v = ev('Congreso', local(2026, 12, 1), local(2026, 12, 4), true);
  assert.match(dia([v]), /Congreso\./);
  assert.match(dia([v], [], 'x', jueves), /Congreso\./);
  assert.equal(dia([v], [], 'x', local(2026, 12, 4, 5, 30)), 'Buenos días Alex, x.');
});

test('duplicados y serie con mismo id', () => {
  const a = ev('Reunión', local(2026, 12, 2, 9), local(2026, 12, 2, 10), false, 'idA');
  const b = ev('  reunión ', local(2026, 12, 2, 9), local(2026, 12, 2, 10), false, 'idB'); // otro calendario, mismo título
  const c = ev('Reunión', local(2026, 12, 2, 9), local(2026, 12, 2, 10), false, 'idA'); // mismo id e inicio
  assert.match(dia([a, b, c]), /tienes una actividad\./);
  // instancias de una serie: mismo id, distinto inicio
  const s1 = ev('Gimnasio', local(2026, 12, 2, 18), local(2026, 12, 2, 19), false, 'serie');
  const s2 = ev('Gimnasio', local(2026, 12, 3, 18), local(2026, 12, 3, 19), false, 'serie');
  const sem = ctx.construirTextoSemana({ ahoraMs: local(2026, 11, 30, 5, 30), eventos: [s1, s2], moodle: [] });
  assert.match(sem, /El miércoles 2 de diciembre, tienes una actividad\. Gimnasio/);
  assert.match(sem, /El jueves 3 de diciembre, tienes una actividad\. Gimnasio/);
});

test('semana completa agrupada por día, omite días vacíos y no lleva clima', () => {
  const lunes = local(2026, 11, 30, 5, 30);
  const t = ctx.construirTextoSemana({
    ahoraMs: lunes,
    eventos: [
      ev('Clase', local(2026, 11, 30, 8), local(2026, 11, 30, 10)),
      ev('Cena', local(2026, 12, 6, 20), local(2026, 12, 6, 22)),
      ev('Examen', local(2026, 12, 2), local(2026, 12, 3), true)
    ],
    moodle: []
  });
  assert.equal(t, 'Buenos días Alex, este es el resumen de la semana, del lunes 30 de noviembre al domingo 6 de diciembre. ' +
    'El lunes 30 de noviembre, tienes una actividad. Clase, de 8 a 10 de la mañana. ' +
    'El miércoles 2 de diciembre, tienes una actividad. Examen. ' +
    'El domingo 6 de diciembre, tienes una actividad. Cena, de 8 a 10 de la noche.');
  assert.ok(!/clima|grados/.test(t));
});

test('semana vacía lo dice', () => {
  const t = ctx.construirTextoSemana({ ahoraMs: local(2026, 11, 30, 5, 30), eventos: [], moodle: [] });
  assert.match(t, /No tienes actividades programadas esta semana\.$/);
});

const it = (o) => Object.assign({ uid: 'u', titulo: 'Tarea 1', materia: 'Física', tipo: 'entrega', venceMs: local(2026, 12, 2, 23, 59), todoElDia: false }, o);

test('entregas: hoy, mañana, 23:59 y 00:00', () => {
  assert.match(dia([], [it({})]), /Hoy, miércoles 2 de diciembre\. Hoy vence Tarea 1, de Física, a las 11 y 59 de la noche\.$/);
  const manana = it({ venceMs: local(2026, 12, 3, 15) });
  assert.match(dia([], [manana]), /Mañana vence Tarea 1, de Física, a las 3 de la tarde\.$/);
  // 00:00 del jueves pertenece al final del miércoles
  const medianoche = it({ venceMs: local(2026, 12, 3, 0) });
  assert.match(dia([], [medianoche]), /Hoy vence Tarea 1, de Física, a la medianoche\./);
  assert.equal(dia([], [medianoche], 'x', local(2026, 12, 3, 5, 30)), 'Buenos días Alex, x.');
  assert.match(dia([], [medianoche], 'x', local(2026, 12, 1, 5, 30)), /Mañana vence Tarea 1, de Física, a la medianoche\./);
  // todo el día: sin hora
  const todo = it({ venceMs: local(2026, 12, 2), todoElDia: true });
  assert.match(dia([], [todo]), /Hoy vence Tarea 1, de Física\.$/);
});

test('evento neutro de Moodle: "En Moodle" y no se avisa el día anterior', () => {
  const n = it({ tipo: 'neutro', titulo: 'Se abre el foro', venceMs: local(2026, 12, 3, 9) });
  assert.equal(dia([], [n]), 'Buenos días Alex, se espera un día soleado.');
  const hoy = it({ tipo: 'neutro', titulo: 'Se abre el foro', venceMs: local(2026, 12, 2, 9) });
  assert.match(dia([], [hoy]), /En Moodle: Se abre el foro, a las 9 de la mañana\./);
});
