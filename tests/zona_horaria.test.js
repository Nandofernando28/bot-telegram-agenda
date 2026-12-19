'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, DIA, plano } = require('./mundo');

const H = 3600000;
const GYE = 'America/Guayaquil';
const MAD = 'Europe/Madrid';
const SCL = 'America/Santiago';

function mundoEn(zona, zonaScript = GYE) {
  if (zona === GYE) return crearMundo({ zonaScript });
  return crearMundo({
    zonaScript,
    propiedades: { CFG_CIUDAD: 'X', CFG_LATITUD: '0', CFG_LONGITUD: '0', CFG_ZONA: zona }
  });
}
const utc = (a, m, d, h = 0, mi = 0) => Date.UTC(a, m - 1, d, h, mi);

// Cálculo fijo UTC-5 de referencia (el comportamiento anterior).
const ref = {
  partes: (ms) => {
    const d = new Date(ms - 5 * H);
    return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate(), hora: d.getUTCHours(), min: d.getUTCMinutes(), diaSemana: d.getUTCDay() };
  },
  inicioDia: (ms) => Math.floor((ms - 5 * H) / DIA) * DIA + 5 * H,
  iso: (ms) => new Date(ms - 5 * H).toISOString().slice(0, 10),
  desdeLocal: (a, m, d, h, mi) => Date.UTC(a, m - 1, d, h || 0, mi || 0) + 5 * H
};

test('Guayaquil: idéntico al cálculo fijo UTC-5 en muchos instantes del año', () => {
  const { ctx } = mundoEn(GYE);
  const inicio = utc(2026, 1, 1);
  for (let ms = inicio; ms < inicio + 366 * DIA; ms += 7 * H + 37 * 60000 + 13000) {
    assert.deepEqual(plano(ctx.partesLocales(ms)), ref.partes(ms));
    assert.equal(ctx.inicioDiaMs(ms), ref.inicioDia(ms));
    assert.equal(ctx.fechaIso(ms), ref.iso(ms));
    const ini = ref.inicioDia(ms);
    const atras = (ref.partes(ini).diaSemana + 6) % 7;
    assert.equal(ctx.inicioSemanaMs(ms), ini - atras * DIA);
    const p = ref.partes(ms);
    assert.equal(ctx.msDesdeLocal(p.anio, p.mes, p.dia, p.hora, p.min), ref.desdeLocal(p.anio, p.mes, p.dia, p.hora, p.min));
    assert.equal(ctx.inicioDiaMas(ms, 3), ref.inicioDia(ms) + 3 * DIA);
    assert.equal(ctx.inicioDiaMas(ms, -2), ref.inicioDia(ms) - 2 * DIA);
  }
  // días desbordados
  assert.equal(ctx.msDesdeLocal(2026, 1, 32, 0, 0), ref.desdeLocal(2026, 2, 1, 0, 0));
  assert.equal(ctx.msDesdeLocal(2026, 3, 0, 0, 0), ref.desdeLocal(2026, 2, 28, 0, 0));
});

test('Madrid: último domingo de marzo (día de 23 h)', () => {
  const { ctx } = mundoEn(MAD);
  const ini = utc(2027, 3, 27, 23); // 00:00 CET
  const sig = utc(2027, 3, 28, 22); // 00:00 CEST del lunes
  const lunes = utc(2027, 3, 21, 23); // lunes 22 de marzo 00:00 CET
  const medio = utc(2027, 3, 28, 10);
  assert.equal(ctx.inicioDiaMs(medio), ini);
  assert.equal(ctx.inicioDiaMs(ini), ini);
  assert.equal(ctx.inicioDiaMs(sig - 1), ini);
  assert.equal(ctx.inicioDiaMs(sig), sig);
  assert.equal(ctx.inicioDiaMas(medio, 1), sig);
  assert.equal(sig - ini, 23 * H);
  assert.equal(ctx.inicioSemanaMs(medio), lunes);
  assert.equal(ctx.inicioDiaMas(medio, 1), ctx.msDesdeLocal(2027, 3, 29, 0, 0));
  // 02:30 no existe: cae tras el salto (03:30 CEST = 01:30Z)
  assert.equal(ctx.msDesdeLocal(2027, 3, 28, 2, 30), utc(2027, 3, 28, 1, 30));
  assert.equal(ctx.msDesdeLocal(2027, 3, 28, 1, 30), utc(2027, 3, 28, 0, 30));
  assert.equal(ctx.msDesdeLocal(2027, 3, 28, 3, 30), utc(2027, 3, 28, 1, 30));
  assert.equal(ctx.fechaIso(sig - 1), '2027-03-28');
  assert.equal(ctx.fechaIso(sig), '2027-03-29');
});

test('Madrid: último domingo de octubre (día de 25 h)', () => {
  const { ctx } = mundoEn(MAD);
  const ini = utc(2027, 10, 30, 22); // 00:00 CEST
  const sig = utc(2027, 10, 31, 23); // 00:00 CET del lunes
  const lunes = utc(2027, 10, 24, 22); // lunes 25 de octubre 00:00 CEST
  const medio = utc(2027, 10, 31, 10);
  assert.equal(ctx.inicioDiaMs(medio), ini);
  assert.equal(ctx.inicioDiaMs(sig - 1), ini);
  assert.equal(ctx.inicioDiaMas(medio, 1), sig);
  assert.equal(sig - ini, 25 * H);
  assert.equal(ctx.inicioSemanaMs(medio), lunes);
  // 02:30 se repite: gana la más temprana (CEST = 00:30Z)
  assert.equal(ctx.msDesdeLocal(2027, 10, 31, 2, 30), utc(2027, 10, 31, 0, 30));
  assert.equal(ctx.msDesdeLocal(2027, 10, 31, 3, 30), utc(2027, 10, 31, 2, 30));
  assert.equal(ctx.fechaIso(utc(2027, 10, 31, 1, 30)), '2027-10-31');
});

// Busca con Intl un día de cambio de horario cuya medianoche local no existe.
function buscarMedianocheInexistente(zona, desdeAnio, hastaAnio) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const texto = (ms) => { const p = {}; f.formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; }); return p; };
  for (let ms = utc(desdeAnio, 1, 1); ms < utc(hastaAnio, 1, 1); ms += DIA) {
    const base = ms - 12 * H; // cubre cualquier fecha civil alrededor
    const fechas = {};
    for (let t = base; t < base + 3 * DIA; t += 15 * 60000) {
      const p = texto(t);
      const k = p.year + '-' + p.month + '-' + p.day;
      fechas[k] = fechas[k] || { primero: t, hayMedianoche: false };
      if (p.hour === '00' && p.minute === '00') fechas[k].hayMedianoche = true;
    }
    for (const k of Object.keys(fechas)) {
      if (!fechas[k].hayMedianoche && fechas[k].primero > base + 15 * 60000 && fechas[k].primero < base + 2 * DIA) {
        return { fecha: k, primero: fechas[k].primero };
      }
    }
  }
  return null;
}

test('Santiago: la medianoche del día de cambio no existe; inicioDiaMs da el primer instante', () => {
  const dato = buscarMedianocheInexistente(SCL, 2026, 2029);
  assert.ok(dato, 'se esperaba un día sin medianoche en America/Santiago');
  const { ctx } = mundoEn(SCL);
  const [a, m, d] = dato.fecha.split('-').map(Number);
  assert.equal(ctx.msDesdeLocal(a, m, d, 0, 0), dato.primero);
  const tarde = ctx.msDesdeLocal(a, m, d, 23, 30);
  assert.equal(ctx.inicioDiaMs(tarde), dato.primero);
  assert.equal(ctx.inicioDiaMs(dato.primero), dato.primero);
  assert.equal(ctx.fechaIso(dato.primero), dato.fecha);
  assert.equal(ctx.fechaIso(dato.primero - 1), ctx.fechaIso(ctx.inicioDiaMas(dato.primero, -1)));
  assert.notEqual(ctx.fechaIso(dato.primero - 1), dato.fecha);
  const lunesAntes = ctx.inicioSemanaMs(tarde);
  assert.ok(lunesAntes <= dato.primero);
});

for (const zona of [SCL, MAD, GYE, 'Asia/Kolkata']) {
  test('recorrido de dos años con inicioDiaMas en ' + zona + ': sin saltar ni repetir días', () => {
    const { ctx } = mundoEn(zona);
    let cur = ctx.inicioDiaMs(utc(2026, 1, 1, 12));
    const [a0, m0, d0] = ctx.fechaIso(cur).split('-').map(Number);
    for (let i = 1; i <= 730; i++) {
      const sig = ctx.inicioDiaMas(cur, 1);
      assert.ok(sig > cur, 'avanza ' + i);
      assert.ok(sig - cur >= 23 * H - 30 * 60000 && sig - cur <= 25 * H + 30 * 60000, 'día de duración razonable ' + i);
      const esperado = new Date(Date.UTC(a0, m0 - 1, d0 + i)).toISOString().slice(0, 10);
      assert.equal(ctx.fechaIso(sig), esperado, 'fecha ' + i);
      assert.equal(ctx.inicioDiaMs(sig), sig, 'inicio ' + i);
      assert.equal(ctx.inicioDiaMs(sig - 1), cur, 'el instante anterior es del día previo ' + i);
      assert.equal(ctx.inicioDiaMas(sig, -1), cur, 'retroceso ' + i);
      cur = sig;
    }
  });
}

test('resumen semanal en la semana del cambio de horario de Madrid', () => {
  const m = mundoEn(MAD);
  const { ctx } = m;
  const ev = (titulo, ini, fin) => ({ id: titulo, titulo, inicioMs: ini, finMs: fin, todoElDia: false, calendario: 'x' });
  const nombres = ['Alfa', 'Beta', 'Gamma', 'Delta', 'Zeta', 'Sigma'];
  const eventos = nombres.map((n, i) => ev(n, ctx.msDesdeLocal(2027, 3, 22 + i, 10, 0), ctx.msDesdeLocal(2027, 3, 22 + i, 11, 0)));
  // domingo 23:30 hasta la medianoche: solo cuenta en el domingo
  eventos.push(ev('Cena', ctx.msDesdeLocal(2027, 3, 28, 23, 30), ctx.msDesdeLocal(2027, 3, 29, 0, 0)));
  const texto = ctx.construirTextoSemana({ ahoraMs: ctx.msDesdeLocal(2027, 3, 24, 5, 30), eventos, moodle: [] });
  const fechas = texto.match(/El (lunes|martes|miércoles|jueves|viernes|sábado|domingo) \d+ de marzo/g) || [];
  assert.equal(new Set(fechas).size, 7);
  assert.equal(fechas.length, 7);
  assert.match(texto, /del lunes 22 de marzo al domingo 28 de marzo/);
  assert.equal(texto.split('Cena').length - 1, 1);
  assert.ok(texto.indexOf('Cena') > texto.indexOf('El domingo 28 de marzo'));
  nombres.forEach((n) => assert.equal(texto.split(n).length - 1, 1, n));
  assert.ok(!texto.includes('29 de marzo'));
});

test('Moodle: fecha sin zona se interpreta en la zona configurada', () => {
  const { ctx } = mundoEn(MAD);
  const hora = plano(ctx.icsParsearFecha('20261205T235900', {}));
  assert.deepEqual(hora, { ms: utc(2026, 12, 5, 22, 59), todoElDia: false });
  const verano = plano(ctx.icsParsearFecha('20270715T120000', { TZID: 'Europe/Madrid' }));
  assert.equal(verano.ms, utc(2027, 7, 15, 10, 0));
  const dia = plano(ctx.icsParsearFecha('20261205', { VALUE: 'DATE' }));
  assert.deepEqual(dia, { ms: utc(2026, 12, 4, 23), todoElDia: true });
  const z = plano(ctx.icsParsearFecha('20261205T235900Z', {}));
  assert.equal(z.ms, utc(2026, 12, 5, 23, 59));
});

test('evento de todo el día: script en Guayaquil y config en Madrid anuncia solo el día correcto', () => {
  const m = mundoEn(MAD, GYE);
  const cal = m.nuevoCalendario('c1', 'Personal');
  const ini = utc(2026, 12, 10, 5); // medianoche del 10 en Guayaquil (zona del script)
  cal.agregar('Feriado', ini, ini + DIA, true);
  const texto = (d) => {
    const ahoraMs = m.ctx.msDesdeLocal(2026, 12, d, 8, 0);
    const eventos = plano(m.ctx.leerEventosDia(ahoraMs));
    return { eventos, texto: m.ctx.construirTextoDia({ ahoraMs, clima: 'hace sol', eventos, moodle: [] }) };
  };
  const dia10 = texto(10);
  assert.equal(dia10.eventos.length, 1);
  assert.equal(dia10.eventos[0].inicioMs, utc(2026, 12, 9, 23));
  assert.equal(dia10.eventos[0].finMs, utc(2026, 12, 10, 23));
  assert.match(dia10.texto, /Feriado/);
  assert.equal(texto(9).eventos.length, 0);
  assert.equal(texto(11).eventos.length, 0);
  assert.ok(!/Feriado/.test(texto(11).texto));
  // semana: aparece una sola vez
  const sem = plano(m.ctx.leerEventosSemana(m.ctx.msDesdeLocal(2026, 12, 8, 8, 0)));
  assert.equal(sem.length, 1);
  assert.equal(plano(m.ctx.leerEventosSemana(m.ctx.msDesdeLocal(2026, 12, 15, 8, 0))).length, 0);
});

test('evento de todo el día de Moodle: crea el evento con la fecha civil correcta en la zona del script', () => {
  const m = mundoEn(MAD, GYE);
  m.icsTexto = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:d1', 'SUMMARY:Foro cierra', 'DTSTART;VALUE=DATE:20261210', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const ahora = utc(2026, 12, 2, 12);
  const c = plano(m.ctx.sincronizarMoodle(ahora));
  assert.equal(c.creados, 1);
  const cal = m.calendarios.find((x) => x.nombre === 'Tareas Moodle');
  const ev = cal.eventos[0];
  assert.equal(ev.todoElDia, true);
  assert.equal(ev.inicio, utc(2026, 12, 10, 5)); // 10 dic 00:00 en Guayaquil
  assert.equal(JSON.parse(ev.getTag('moodle')).v, utc(2026, 12, 9, 23)); // venceMs sin cambios
  const c2 = plano(m.ctx.sincronizarMoodle(ahora));
  assert.deepEqual([c2.creados, c2.actualizados, c2.recreados, c2.borrados], [0, 0, 0, 0]);
  // actualización: el título cambia y la fecha sigue siendo la misma
  m.icsTexto = m.icsTexto.replace('Foro cierra', 'Foro final cierra');
  const c3 = plano(m.ctx.sincronizarMoodle(ahora));
  assert.equal(c3.actualizados, 1);
  assert.equal(cal.eventos[0].inicio, utc(2026, 12, 10, 5));
  // lectura: las etiquetas conservan venceMs
  assert.equal(m.ctx.leerMoodleGuardado(utc(2026, 12, 9, 12))[0].venceMs, utc(2026, 12, 9, 23));
});

test('horaLocalPrecarga: 21 en Guayaquil y correcta en Madrid (invierno y verano)', () => {
  assert.equal(mundoEn(GYE).ctx.horaLocalPrecarga(local(2026, 12, 2, 5, 30)), 21);
  assert.equal(mundoEn(GYE).ctx.horaLocalPrecarga(local(2027, 7, 2, 5, 30)), 21);
  const mad = mundoEn(MAD).ctx;
  assert.equal(mad.horaLocalPrecarga(utc(2027, 1, 15, 12)), 3);
  assert.equal(mad.horaLocalPrecarga(utc(2027, 7, 15, 12)), 4);
  assert.equal(mad.HORA_UTC_PRECARGA_CLIMA, 2);
});

test('crearDisparador usa la hora local de la zona configurada para la precarga', () => {
  const m = mundoEn(MAD);
  m.ctx.crearDisparador();
  const t = m.triggers.find((x) => x.getHandlerFunction() === 'precargarClima');
  assert.equal(t.cfg.zona, MAD);
  assert.equal(t.cfg.min, 0);
  assert.ok([3, 4].includes(t.cfg.hora));
});
