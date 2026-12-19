'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, DIA } = require('./mundo');

const MIERCOLES = local(2026, 12, 2, 5, 30);
const LUNES = local(2026, 11, 30, 5, 30);

// Texto de cada envío en orden: voz (decodificada del blob) o mensaje.
const textoDeEnvio = (e) => (e.metodo === 'sendVoice'
  ? 'VOZ:' + Buffer.from(Uint8Array.from(e.payload.voice.bytes)).toString('utf8').replace(/^ID3MP3:/, '').replace(/\x00+$/, '')
  : 'TXT:' + e.payload.text);

function mundoBase() {
  const m = crearMundo();
  const cal = m.nuevoCalendario('p', 'Principal');
  cal.agregar('Trabajo', local(2026, 12, 2, 8), local(2026, 12, 2, 15, 30), false, { id: 'a' });
  cal.agregar('Métodos Formales', local(2026, 12, 2, 16), local(2026, 12, 2, 18), false, { id: 'b' });
  cal.agregar('Clase del lunes', local(2026, 11, 30, 9), local(2026, 11, 30, 10), false, { id: 'c' });
  m.cal = cal;
  return m;
}

test('día normal: un audio con clima y actividades, marca ENVIADO_dia', () => {
  const m = mundoBase();
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.equal(m.envios.length, 1);
  assert.equal(m.envios[0].metodo, 'sendVoice');
  const t = textoDeEnvio(m.envios[0]);
  assert.match(t, /^VOZ:Buenos días Alex, se espera un día soleado, con una mínima de 22 y una máxima de 31 grados, y poca probabilidad de lluvia\. Hoy, miércoles 2 de diciembre, tienes dos actividades\./);
  assert.equal(m.propiedades.ENVIADO_dia, '2026-12-02');
  assert.equal(m.propiedades.ENVIADO_semana, undefined);
  assert.equal(m.lockLiberado, 1);
});

test('doble ejecución el mismo día no duplica', () => {
  const m = mundoBase();
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES + 3600000 });
  assert.equal(m.envios.length, 1);
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES + DIA }); // al día siguiente sí
  assert.equal(m.envios.length, 2);
});

test('el disparador pasa un objeto evento: no se confunde con la fecha', () => {
  const m = mundoBase();
  m.ctx.enviarAudiosDiarios({ 'triggerUid': '1', 'year': 2020 });
  assert.ok(m.envios.length >= 1);
  assert.match(m.propiedades.ENVIADO_dia, /^\d{4}-\d{2}-\d{2}$/);
});

test('lunes: primero el resumen de la semana (sin clima) y luego el diario', () => {
  const m = mundoBase();
  m.ctx.ejecutarEnvios({ ahoraMs: LUNES });
  const t = m.envios.map(textoDeEnvio);
  assert.equal(t.length, 2);
  assert.match(t[0], /resumen de la semana, del lunes 30 de noviembre al domingo 6 de diciembre/);
  assert.ok(!/grados|clima|soleado/.test(t[0]));
  assert.match(t[1], /se espera un día soleado/);
  assert.equal(m.propiedades.ENVIADO_semana, '2026-11-30');
  assert.equal(m.propiedades.ENVIADO_dia, '2026-11-30');
});

test('día sin actividades: saludo y clima', () => {
  const m = crearMundo();
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.match(textoDeEnvio(m.envios[0]), /^VOZ:Buenos días Alex, se espera un día soleado, [^.]*\. Que tengas un excelente día, Alex\. ¡Hasta mañana!$/);
});

test('falla del clima: audio igual con "hoy no está disponible el clima"', () => {
  const m = mundoBase();
  m.clima.falla = true;
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.match(textoDeEnvio(m.envios[0]), /^VOZ:Buenos días Alex, hoy no está disponible el clima\. Hoy, miércoles/);
});

test('falla la síntesis de voz: llega el texto', () => {
  const m = mundoBase();
  m.ttsFalla = true;
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.equal(m.envios.length, 1);
  assert.equal(m.envios[0].metodo, 'sendMessage');
  assert.match(textoDeEnvio(m.envios[0]), /^TXT:Buenos días Alex/);
  assert.equal(m.propiedades.ENVIADO_dia, '2026-12-02');
});

test('falla sendVoice (400): se envía el texto; sin duplicar voz', () => {
  const m = mundoBase();
  m.telegram.fallaVoz = 1; m.telegram.codigoVoz = 400;
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.deepEqual(m.envios.map((e) => e.metodo), ['sendMessage']);
  assert.equal(m.propiedades.ENVIADO_dia, '2026-12-02');
});

test('si falla la voz y también el texto: no marca, lanza error redactado y libera el lock', () => {
  const m = mundoBase();
  m.telegram.fallaVoz = 99; m.telegram.codigoVoz = 400;
  m.telegram.fallaTexto = 99;
  assert.throws(() => m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES }), (e) => {
    assert.match(e.message, /Fallaron envíos/);
    assert.ok(!/TOKEN_SECRETO|SECRETO_MOODLE|ACCESS_TOKEN/.test(e.message));
    return true;
  });
  assert.equal(m.propiedades.ENVIADO_dia, undefined);
  assert.equal(m.lockLiberado, 1);
  assert.ok(m.logs.every((l) => !/TOKEN_SECRETO|SECRETO_MOODLE|ACCESS_TOKEN|api\.telegram/.test(l)));
});

test('falla de "semana" no impide "dia"; se lanza error al final', () => {
  const m = mundoBase();
  m.cal.getEvents = (d, h) => {
    if (h.getTime() - d.getTime() > 3 * DIA) throw new Error('rango semanal caído');
    return m.cal.eventos.filter((e) => e.inicio < h.getTime() && e.fin > d.getTime());
  };
  assert.throws(() => m.ctx.ejecutarEnvios({ ahoraMs: LUNES }), /semana/);
  assert.equal(m.propiedades.ENVIADO_semana, undefined);
  assert.equal(m.propiedades.ENVIADO_dia, '2026-11-30');
  assert.equal(m.envios.length, 1);
  assert.equal(m.lockLiberado, 1);
  // reintento: ahora solo falta la semana
  m.cal.getEvents = CalendarioProto(m.cal);
  m.ctx.ejecutarEnvios({ ahoraMs: LUNES });
  assert.equal(m.envios.length, 2);
  assert.match(textoDeEnvio(m.envios[1]), /resumen de la semana/);
});
function CalendarioProto(cal) {
  return (d, h) => cal.eventos.filter((e) => e.inicio < h.getTime() && e.fin > d.getTime());
}

test('lock ocupado: sale sin enviar', () => {
  const m = mundoBase();
  m.lockLibre = false;
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.equal(m.envios.length, 0);
  assert.equal(m.lockLiberado, 0);
});

test('Moodle caído: el audio sale igual sin Moodle', () => {
  const m = mundoBase();
  m.icsCodigo = 500;
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  assert.equal(m.envios.length, 1);
  assert.ok(m.logs.some((l) => l.startsWith('Moodle:')));
});

test('Moodle incluido en el audio: entrega de hoy y de mañana', () => {
  const m = mundoBase();
  m.icsTexto = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:h\r\nSUMMARY:Informe is due\r\nCATEGORIES:Física\r\nDTSTART:20261203T045900Z\r\nEND:VEVENT\r\n' +
    'BEGIN:VEVENT\r\nUID:m\r\nSUMMARY:Lab is due\r\nDTSTART:20261203T200000Z\r\nEND:VEVENT\r\nEND:VCALENDAR';
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  const t = textoDeEnvio(m.envios[0]);
  assert.match(t, /Hoy vence Informe, de Física, a las 11 y 59 de la noche\./);
  assert.match(t, /Mañana vence Lab, a las 3 de la tarde\./);
  assert.ok(!t.includes('moodle.ejemplo'));
});

test('simulaciones por opciones: día vacío, sin marcar', () => {
  const m = mundoBase();
  m.ctx.simularDiaVacio();
  assert.match(textoDeEnvio(m.envios[0]), /^VOZ:Buenos días Alex, [^.]*\. Que tengas un excelente día, Alex\. ¡Hasta mañana!$/);
  m.ctx.simularFallaVoz();
  assert.equal(m.envios[1].metodo, 'sendMessage');
  m.ctx.simularFallaClima();
  assert.match(textoDeEnvio(m.envios[2]), /se espera un día soleado/); // usa el pronóstico guardado por el envío anterior
  m.ctx.simularLunes();
  assert.equal(m.envios.length, 5);
  assert.equal(m.propiedades.ENVIADO_dia, undefined);
  assert.equal(m.propiedades.ENVIADO_semana, undefined);
});

test('varios fragmentos de voz: se sintetizan todos antes de enviar y salen en orden', () => {
  const m = crearMundo();
  const cal = m.nuevoCalendario('p', 'Principal');
  for (let i = 0; i < 60; i++) cal.agregar('Actividad número ' + i + ' ' + 'larga '.repeat(30), local(2026, 12, 2, 8), local(2026, 12, 2, 9), false, { id: 'e' + i });
  const secuencia = [];
  m.rutas.personalizada = (url) => { if (/voicerss|sendVoice/.test(url)) secuencia.push(url.includes('voicerss') ? 'S' : 'V'); };
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES });
  const s = secuencia.join('');
  assert.match(s, /^S{2,}V{2,}$/);
  const voces = m.envios.map(textoDeEnvio);
  assert.ok(voces[0].includes('Buenos días Alex'));
  assert.ok(voces.every((v) => Buffer.byteLength(v) < 4600));
});

const cfgDe = (t) => JSON.parse(JSON.stringify(t.cfg));
const porHandler = (m, h) => m.triggers.filter((t) => t.getHandlerFunction() === h);

test('crearDisparador crea 3 disparadores, no duplica y respeta otros', () => {
  const m = crearMundo();
  m.triggers.push({ getHandlerFunction: () => 'otraFuncion' });
  m.ctx.crearDisparador();
  m.ctx.crearDisparador();
  assert.equal(porHandler(m, 'enviarAudiosDiarios').length, 1);
  assert.equal(porHandler(m, 'precargarClima').length, 1);
  assert.equal(porHandler(m, 'revisarComandos').length, 1);
  assert.equal(m.triggers.length, 4);
  assert.deepEqual(cfgDe(porHandler(m, 'enviarAudiosDiarios')[0]), { dias: 1, hora: 5, min: 30, zona: 'America/Guayaquil' });
  assert.deepEqual(cfgDe(porHandler(m, 'precargarClima')[0]), { dias: 1, hora: 21, min: 0, zona: 'America/Guayaquil' });
  assert.deepEqual(cfgDe(porHandler(m, 'revisarComandos')[0]), { minutos: 1 });
  assert.ok(m.propiedades.CLIMA_CACHE);
  m.ctx.eliminarDisparador();
  assert.equal(m.triggers.length, 1);
  assert.equal(m.triggers[0].getHandlerFunction(), 'otraFuncion');
});

test('crearDisparador envía la bienvenida con nombre', () => {
  const m = crearMundo();
  m.ctx.crearDisparador();
  assert.deepEqual(m.respuestas(), [
    '¡Hola Alex! El bot está listo.\nEl audio llegará cada día hacia las 5:30 (hora de Guayaquil).\nLos lunes recibirás también el resumen de la semana.\nEscribe /ayuda para ver los comandos.'
  ]);
});

test('la bienvenida sin nombre no lleva nombre', () => {
  const m = crearMundo();
  delete m.propiedades.CFG_NOMBRE;
  m.ctx.crearDisparador();
  assert.match(m.respuestas()[0], /^¡Hola! El bot está listo\./);
});

test('la bienvenida usa la hora y la ciudad configuradas', () => {
  const m = crearMundo({ propiedades: { CFG_HORA: '6', CFG_MINUTO: '5', CFG_CIUDAD: 'Quito', CFG_LATITUD: '-0.18', CFG_LONGITUD: '-78.46', CFG_ZONA: 'America/Guayaquil' } });
  m.ctx.crearDisparador();
  assert.match(m.respuestas()[0], /hacia las 6:05 \(hora de Quito\)/);
});

test('crearDisparador sin TELEGRAM_TOKEN o TELEGRAM_CHAT_ID no toca los disparadores', () => {
  for (const faltante of ['TELEGRAM_TOKEN', 'TELEGRAM_CHAT_ID']) {
    const m = crearMundo();
    delete m.propiedades[faltante];
    const previo = { getHandlerFunction: () => 'enviarAudiosDiarios' };
    m.triggers.push(previo);
    assert.throws(() => m.ctx.crearDisparador(), (e) => e.message.includes(faltante) && !e.message.includes('SECRETO'));
    assert.deepEqual(m.triggers, [previo]);
    assert.equal(m.peticiones.length, 0);
  }
});

test('si la bienvenida falla, los disparadores quedan creados y el error no expone secretos', () => {
  const m = crearMundo();
  m.telegram.fallaTexto = 99;
  assert.throws(() => m.ctx.crearDisparador(), (e) => {
    assert.match(e.message, /Los disparadores quedaron creados, pero no se pudo enviar el mensaje de bienvenida/);
    assert.ok(!e.message.includes('TOKEN_SECRETO_123') && !e.message.includes('999'));
    return true;
  });
  assert.equal(m.triggers.length, 3);
  assert.ok(m.logs.every((l) => !l.includes('TOKEN_SECRETO_123')));
});

test('primera instalación: ignora mensajes viejos y atiende los posteriores', () => {
  const m = crearMundo();
  m.mensaje('/nombre Viejo');
  m.ctx.crearDisparador();
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '1');
  m.mensaje('/nombre Nuevo');
  m.ctx.revisarComandos();
  assert.equal(m.propiedades.CFG_NOMBRE, 'Nuevo');
  const getUpdates = m.peticiones.filter((p) => p.url.endsWith('/getUpdates'))[0];
  assert.deepEqual(JSON.parse(JSON.stringify(getUpdates.op.payload)), { offset: '-1', limit: '1', timeout: '0', allowed_updates: '["message"]' });
});

test('sin mensajes anteriores no se guarda offset', () => {
  const m = crearMundo();
  m.ctx.crearDisparador();
  assert.equal(m.propiedades.TELEGRAM_OFFSET, undefined);
});

test('segunda ejecución de crearDisparador conserva los comandos pendientes', () => {
  const m = crearMundo();
  m.mensaje('/nombre Viejo');
  m.ctx.crearDisparador();
  m.mensaje('/nombre Pendiente');
  m.ctx.crearDisparador();
  m.ctx.revisarComandos();
  assert.equal(m.propiedades.CFG_NOMBRE, 'Pendiente');
});

test('un fallo al descartar mensajes no impide instalar', () => {
  const m = crearMundo();
  m.telegram.fallaUpdates = 1;
  m.ctx.crearDisparador();
  assert.equal(m.triggers.length, 3);
  assert.equal(m.respuestas().length, 1);
  assert.ok(m.logs.some((l) => l.includes('No se pudieron descartar')));
});

test('/hora y /ciudad no tocan el disparador de comandos', () => {
  const m = crearMundo();
  m.ctx.crearDisparador();
  const antes = porHandler(m, 'revisarComandos')[0];
  m.mensaje('/hora 6:15');
  m.ctx.revisarComandos();
  m.geo.resultados = [{ name: 'Quito', latitude: -0.18, longitude: -78.46, timezone: 'America/Guayaquil', country: 'Ecuador' }];
  m.mensaje('/ciudad Quito');
  m.ctx.revisarComandos();
  assert.equal(m.triggers.length, 3);
  assert.equal(porHandler(m, 'revisarComandos')[0], antes);
  assert.equal(porHandler(m, 'enviarAudiosDiarios')[0].cfg.hora, 6);
});

test('despedida: el audio diario y el semanal terminan con su frase', () => {
  const m = crearMundo();
  m.ctx.ejecutarEnvios({ ahoraMs: LUNES });
  const t = m.envios.map(textoDeEnvio);
  assert.equal(t.length, 2);
  assert.match(t[0], /\. Que tengas una gran semana\. Enseguida te cuento tu día\.$/);
  assert.match(t[1], /\. Que tengas un excelente día, Alex\. ¡Hasta mañana!$/);
  assert.equal((t[1].match(/Hasta mañana/g) || []).length, 1);
});

test('despedida: también va en el texto de respaldo', () => {
  const m = crearMundo();
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES, forzarFalloVoz: true });
  assert.match(textoDeEnvio(m.envios[0]), /^TXT:Buenos días Alex[\s\S]*¡Hasta mañana!$/);
});

test('agregarDespedida: añade punto si falta y respeta una despedida vacía', () => {
  const m = crearMundo();
  assert.equal(m.ctx.agregarDespedida('Hola', 'Adiós.'), 'Hola. Adiós.');
  assert.equal(m.ctx.agregarDespedida('Hola.', 'Adiós.'), 'Hola. Adiós.');
  assert.equal(m.ctx.agregarDespedida('Hola.', ''), 'Hola.');
});
