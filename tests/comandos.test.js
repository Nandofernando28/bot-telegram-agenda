'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, plano } = require('./mundo');

const AHORA = local(2026, 12, 2, 5, 30); // miércoles 2 de diciembre, hora de Guayaquil
const HOY = '2026-12-02';
const GENERICO = 'No pude completar ese comando. Inténtalo de nuevo más tarde.';
const NO_ENTENDIDO = 'No entendí ese mensaje. Escribe /ayuda para ver los comandos.';
const SECRETOS = ['TOKEN_SECRETO_123', 'CLAVE_VOICERSS_SECRETA', 'SECRETO_MOODLE', 'moodle.ejemplo', 'GEMINI_SECRETA_XYZ'];

// Reloj controlable dentro del contexto de los .gs (Date.now y new Date()).
function fijarReloj(m, ms) {
  const reloj = { ms };
  m.ctx.Date = class extends Date {
    constructor(...a) { if (a.length === 0) super(reloj.ms); else super(...a); }
    static now() { return reloj.ms; }
  };
  return reloj;
}

function mundoCom(config) {
  const m = crearMundo(config);
  m.reloj = fijarReloj(m, AHORA);
  return m;
}

// Encola los textos, ejecuta una revisión y devuelve las respuestas enviadas al chat.
function correr(m, ...textos) {
  textos.forEach((t) => m.mensaje(t));
  m.ctx.revisarComandos();
  return m.respuestas();
}

const porHandler = (m, h) => m.triggers.filter((t) => t.getHandlerFunction() === h);
const peticionesA = (m, prefijo) => m.peticiones.filter((p) => p.url.startsWith(prefijo));
const voces = (m) => m.envios.filter((e) => e.metodo === 'sendVoice');

const CUENCA = { name: 'Cuenca', admin1: 'Azuay', country: 'Ecuador', latitude: -2.9, longitude: -79, timezone: 'America/Guayaquil' };

// ---------- interpretarComando ----------

test('interpretarComando: mayúsculas, @Bot, espacios y saltos de línea', () => {
  const { interpretarComando: i } = mundoCom().ctx;
  assert.deepEqual(plano(i('/hora 7:30')), { comando: 'hora', args: '7:30' });
  assert.deepEqual(plano(i('  /HORA@MiBot   7:30  ')), { comando: 'hora', args: '7:30' });
  assert.deepEqual(plano(i('/nombre\n  Ana   María \n')), { comando: 'nombre', args: 'Ana María' });
  assert.deepEqual(plano(i('/despedida_semana Buena semana')), { comando: 'despedida_semana', args: 'Buena semana' });
  assert.deepEqual(plano(i('/estado')), { comando: 'estado', args: '' });
  assert.equal(i('hola'), null);
  assert.equal(i(''), null);
  assert.equal(i(undefined), null);
  assert.equal(i('/'), null);
});

// ---------- ayuda y mensajes no entendidos ----------

test('/ayuda y /start: un ejemplo por comando y la nota de espera', () => {
  const m = mundoCom();
  const r = correr(m, '/ayuda', '/START');
  assert.equal(r.length, 2);
  assert.equal(r[0], r[1]);
  for (const c of ['/estado', '/nombre Alex', '/hora 6:30', '/ciudad Cuenca, Ecuador', '/despedida ', '/despedida_semana ', '/hoy', '/semana']) {
    assert.ok(r[0].includes(c), c);
  }
  assert.ok(r[0].includes('Puedo tardar uno o dos minutos en responder.'));
});

test('texto sin barra, comando desconocido y mensajes sin texto: una sola respuesta corta por revisión', () => {
  const m = mundoCom();
  m.mensaje('hola');
  m.mensaje('/inventado');
  m.mensaje(null, { sinTexto: true });
  m.mensaje('/ayuda');
  m.ctx.revisarComandos();
  const r = m.respuestas();
  assert.equal(r.filter((t) => t === NO_ENTENDIDO).length, 1);
  assert.equal(r.length, 2); // el aviso y la ayuda
  m.mensaje('otra vez');
  m.ctx.revisarComandos();
  assert.equal(m.respuestas().filter((t) => t === NO_ENTENDIDO).length, 2); // otra revisión, otro aviso
});

// ---------- seguridad ----------

test('otro chat, grupo y from distinto: se ignoran sin respuesta ni efecto', () => {
  const m = mundoCom();
  m.mensaje('/nombre Intruso', { chatId: 12345 });
  m.mensaje('/nombre Grupo', { chatId: 999, tipo: 'group' });
  m.mensaje('/nombre Otro', { chatId: 999, fromId: 777 });
  m.mensaje('/nombre Canal', { chatId: -1001, tipo: 'supergroup' });
  m.ctx.revisarComandos();
  assert.deepEqual(m.respuestas(), []);
  assert.equal(m.propiedades.CFG_NOMBRE, 'Alex');
  const ignorados = m.logs.filter((l) => l === 'Comandos: mensaje de otro chat ignorado');
  assert.equal(ignorados.length, 4);
  assert.ok(!m.logs.some((l) => /Intruso|12345|777/.test(l)));
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '4'); // se consumieron igualmente
});

test('un mensaje sin from o sin chat se ignora sin lanzar', () => {
  const m = mundoCom();
  m.cola.push({ update_id: 1, message: { chat: { id: 999, type: 'private' }, text: '/ayuda' } });
  m.cola.push({ update_id: 2, message: { text: '/ayuda' } });
  m.cola.push({ update_id: 3, edited_message: { text: 'x' } });
  assert.doesNotThrow(() => m.ctx.revisarComandos());
  assert.deepEqual(m.respuestas(), []);
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '3');
});

// ---------- offset ----------

test('getUpdates: POST con timeout 0, limit 20 y allowed_updates; el offset avanza y no se reprocesa', () => {
  const m = mundoCom();
  m.mensaje('/ayuda', { updateId: 10 });
  m.mensaje('/ayuda', { updateId: 11 });
  m.ctx.revisarComandos();
  const g1 = peticionesA(m, 'https://api.telegram.org/').filter((p) => p.url.endsWith('/getUpdates'));
  assert.equal(g1.length, 1);
  assert.equal(g1[0].op.method, 'post');
  assert.equal(g1[0].op.payload.timeout, '0');
  assert.equal(g1[0].op.payload.limit, '20');
  assert.equal(g1[0].op.payload.allowed_updates, '["message"]');
  assert.equal(g1[0].op.payload.offset, undefined);
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '11');
  assert.equal(m.respuestas().length, 2);
  m.mensaje('/ayuda', { updateId: 12 });
  m.ctx.revisarComandos();
  const g2 = peticionesA(m, 'https://api.telegram.org/').filter((p) => p.url.endsWith('/getUpdates'));
  assert.equal(g2[1].op.payload.offset, '12');
  assert.equal(m.respuestas().length, 3); // solo el nuevo
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '12');
  m.ctx.revisarComandos();
  assert.equal(m.respuestas().length, 3);
});

test('offset inválido: se pide sin offset', () => {
  const m = mundoCom({ propiedades: { TELEGRAM_OFFSET: 'abc' } });
  m.ctx.revisarComandos();
  const g = peticionesA(m, 'https://api.telegram.org/').find((p) => p.url.endsWith('/getUpdates'));
  assert.equal(g.op.payload.offset, undefined);
});

test('limit 20: 25 mensajes se atienden en dos revisiones', () => {
  const m = mundoCom();
  for (let i = 0; i < 25; i++) m.mensaje('/ayuda');
  m.ctx.revisarComandos();
  assert.equal(m.respuestas().length, 20);
  m.ctx.revisarComandos();
  assert.equal(m.respuestas().length, 25);
});

test('el offset se guarda antes de procesar los mensajes', () => {
  const m = mundoCom();
  const vistos = [];
  m.rutas.personalizada = (url) => { if (url.endsWith('/sendMessage')) vistos.push(m.propiedades.TELEGRAM_OFFSET); };
  m.mensaje('/ayuda', { updateId: 40 });
  m.mensaje('/ayuda', { updateId: 41 });
  m.ctx.revisarComandos();
  assert.deepEqual(vistos, ['41', '41']);
});

test('fallo de getUpdates: no lanza, no avanza el offset y no reintenta; la siguiente revisión lo procesa', () => {
  const m = mundoCom({ propiedades: { TELEGRAM_OFFSET: '5' } });
  m.mensaje('/ayuda', { updateId: 6 });
  m.telegram.fallaUpdates = 1;
  assert.doesNotThrow(() => m.ctx.revisarComandos());
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '5');
  assert.equal(peticionesA(m, 'https://api.telegram.org/').filter((p) => p.url.endsWith('/getUpdates')).length, 1);
  assert.equal(m.dormidas, 0);
  assert.equal(m.respuestas().length, 0);
  assert.equal(m.lockTomadoPor, null);
  m.ctx.revisarComandos();
  assert.equal(m.respuestas().length, 1);
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '6');
});

// ---------- candado ----------

test('candado ocupado: registra y sale sin leer mensajes', () => {
  const m = mundoCom();
  m.mensaje('/nombre Ana');
  m.lockLibre = false;
  m.ctx.revisarComandos();
  assert.equal(peticionesA(m, 'https://api.telegram.org/').length, 0);
  assert.equal(m.cola.length, 1);
  assert.equal(m.propiedades.CFG_NOMBRE, 'Alex');
  assert.ok(m.logs.some((l) => /candado/.test(l)));
});

test('revisarComandos libera el candado antes de ejecutar los envíos pedidos', () => {
  const m = mundoCom();
  m.mensaje('/nombre Ana');
  m.ctx.revisarComandos();
  assert.equal(m.lockTomadoPor, null);
  assert.equal(m.lockLiberado, 1);
  m.mensaje('/hoy');
  m.ctx.revisarComandos();
  assert.equal(m.lockTomadoPor, null);
  assert.equal(m.lockLiberado, 3); // revisión + ejecutarEnvios (la anterior ya sumó 1)
  assert.equal(voces(m).length, 1);
});

// ---------- /estado ----------

test('/estado: valores por defecto y sin secretos', () => {
  const m = mundoCom({ propiedades: { GEMINI_KEY: 'GEMINI_SECRETA_XYZ' } });
  const [r] = correr(m, '/estado');
  assert.match(r, /Nombre: Alex/);
  assert.match(r, /Ciudad: Guayaquil \(zona America\/Guayaquil\)/);
  assert.match(r, /Hora de envío: 5:30/);
  assert.match(r, /Gemini: 0 de 12/);
  assert.match(r, /VoiceRSS: 0 de 40/);
  assert.match(r, /Último envío diario: ninguno todavía/);
  assert.match(r, /Último envío semanal: ninguno todavía/);
  assert.match(r, /Pronóstico guardado para hoy: no/);
  assert.match(r, /Gemini configurado: sí/);
  assert.match(r, /Moodle configurado: sí/);
  for (const s of SECRETOS) assert.ok(!r.includes(s), s);
});

test('/estado: sin nombre, uso del día, otro día, corrupto, envíos y pronóstico', () => {
  const m = mundoCom({ propiedades: {
    CFG_NOMBRE: undefined, MOODLE_ICS_URL: '',
    GEMINI_USO: JSON.stringify({ dia: HOY, n: 7 }),
    VOZ_USO: JSON.stringify({ dia: '2026-12-01', n: 30 }),
    ENVIADO_dia: HOY, ENVIADO_semana: '2026-11-30',
    CLIMA_CACHE: JSON.stringify({ [HOY]: { codigo: 0, min: 1, max: 2, prob: 0, guardado: 0 } })
  } });
  delete m.propiedades.CFG_NOMBRE;
  let [r] = correr(m, '/estado');
  assert.match(r, /Nombre: sin nombre/);
  assert.match(r, /Gemini: 7 de 12/);
  assert.match(r, /VoiceRSS: 0 de 40/);
  assert.match(r, /Último envío diario: 2026-12-02/);
  assert.match(r, /Último envío semanal: 2026-11-30/);
  assert.match(r, /Pronóstico guardado para hoy: sí/);
  assert.match(r, /Gemini configurado: no/);
  assert.match(r, /Moodle configurado: no/);
  m.propiedades.VOZ_USO = 'no es json';
  r = correr(m, '/estado')[1];
  assert.match(r, /VoiceRSS: no disponible/);
});

// ---------- /nombre ----------

test('/nombre: guarda, borra y valida', () => {
  const m = mundoCom();
  let r = correr(m, '/nombre   Ana   María ');
  assert.equal(m.propiedades.CFG_NOMBRE, 'Ana María');
  assert.match(r[0], /^Listo\. .*Ana María/);
  r = correr(m, '/nombre');
  assert.equal(m.propiedades.CFG_NOMBRE, undefined);
  assert.match(r[1], /^Listo\./);
  r = correr(m, '/nombre ' + 'x'.repeat(41));
  assert.equal(r[2], 'El nombre debe tener entre 1 y 40 caracteres.');
  assert.equal(m.propiedades.CFG_NOMBRE, undefined);
});

// ---------- /despedida ----------

test('/despedida y /despedida_semana: guardan y sin argumento vuelven a la predeterminada', () => {
  const m = mundoCom();
  correr(m, '/despedida Éxitos hoy', '/despedida_semana Buena semana');
  assert.equal(m.propiedades.CFG_DESPEDIDA_DIA, 'Éxitos hoy');
  assert.equal(m.propiedades.CFG_DESPEDIDA_SEMANA, 'Buena semana');
  const r = correr(m, '/despedida', '/despedida_semana', '/despedida ' + 'y'.repeat(201));
  assert.equal(m.propiedades.CFG_DESPEDIDA_DIA, undefined);
  assert.equal(m.propiedades.CFG_DESPEDIDA_SEMANA, undefined);
  assert.equal(r[r.length - 1], 'La despedida diaria debe tener entre 1 y 200 caracteres.');
});

// ---------- /hora ----------

test('/hora: guarda hora y minuto y recrea solo el disparador diario sin tocar los ajenos', () => {
  const m = mundoCom();
  const ajeno = { getHandlerFunction: () => 'otraFuncion' };
  const diario = { getHandlerFunction: () => 'enviarAudiosDiarios' };
  const precarga = { getHandlerFunction: () => 'precargarClima' };
  m.triggers.push(ajeno, diario, precarga);
  const [r] = correr(m, '/hora 07:05');
  assert.match(r, /^Listo\. El audio llegará cada día hacia las 7:05/);
  assert.match(r, /15 minutos/);
  assert.equal(m.propiedades.CFG_HORA, '7');
  assert.equal(m.propiedades.CFG_MINUTO, '5');
  assert.equal(m.triggers.length, 3);
  assert.ok(m.triggers.includes(ajeno));
  assert.ok(m.triggers.includes(precarga));
  assert.ok(!m.triggers.includes(diario));
  const nuevo = porHandler(m, 'enviarAudiosDiarios')[0];
  assert.deepEqual(plano(nuevo.cfg), { dias: 1, hora: 7, min: 5, zona: 'America/Guayaquil' });
});

test('/hora: formatos y rangos inválidos no cambian nada', () => {
  const m = mundoCom();
  const r = correr(m, '/hora', '/hora 7', '/hora 7:5', '/hora abc', '/hora 24:00', '/hora 7:60', '/hora 7:30:10');
  assert.equal(r.length, 7);
  for (const t of [r[0], r[1], r[2], r[3], r[6]]) assert.match(t, /\/hora 6:30/);
  assert.equal(r[4], 'La hora debe ser un entero entre 0 y 23.');
  assert.equal(r[5], 'El minuto debe ser un entero entre 0 y 59.');
  assert.equal(m.propiedades.CFG_HORA, undefined);
  assert.equal(m.triggers.length, 0);
});

test('/hora: si falla la recreación se restauran los ajustes anteriores y el disparador viejo sigue', () => {
  const m = mundoCom({ propiedades: { CFG_HORA: '6', CFG_MINUTO: '15' } });
  const viejo = { getHandlerFunction: () => 'enviarAudiosDiarios' };
  m.triggers.push(viejo);
  m.fallaTrigger = true;
  const [r] = correr(m, '/hora 8:00');
  assert.match(r, /No pude cambiar la hora/);
  assert.equal(m.propiedades.CFG_HORA, '6');
  assert.equal(m.propiedades.CFG_MINUTO, '15');
  assert.deepEqual(m.triggers, [viejo]);
});

test('/hora: si falla y no había nada guardado, se borran las propiedades', () => {
  const m = mundoCom();
  m.fallaTrigger = 'enviarAudiosDiarios';
  const [r] = correr(m, '/hora 8:00');
  assert.match(r, /No pude cambiar la hora/);
  assert.equal(m.propiedades.CFG_HORA, undefined);
  assert.equal(m.propiedades.CFG_MINUTO, undefined);
  assert.equal(m.ctx.config().hora, 5);
});

// ---------- /ciudad ----------

test('/ciudad sin argumento: muestra la actual y el ejemplo', () => {
  const m = mundoCom();
  const [r] = correr(m, '/ciudad');
  assert.match(r, /Guayaquil/);
  assert.match(r, /\/ciudad Cuenca, Ecuador/);
  assert.equal(peticionesA(m, 'https://geocoding-api.open-meteo.com/').length, 0);
});

test('/ciudad: sin coincidencias', () => {
  const m = mundoCom();
  const [r] = correr(m, '/ciudad Lugarinexistente');
  assert.match(r, /^No encontré esa ciudad/);
  assert.match(r, /\/ciudad Cuenca, Ecuador/);
  assert.equal(m.propiedades.CFG_CIUDAD, undefined);
  const url = peticionesA(m, 'https://geocoding-api.open-meteo.com/')[0].url;
  assert.equal(url, 'https://geocoding-api.open-meteo.com/v1/search?name=Lugarinexistente&count=5&language=es&format=json');
});

test('/ciudad: un resultado se aplica completo (4 ajustes, caché, disparadores y precarga)', () => {
  const m = mundoCom({ propiedades: { CLIMA_CACHE: JSON.stringify({ '2026-12-05': { codigo: 0, min: 1, max: 2, prob: 0, guardado: 0 } }) } });
  m.geo.resultados = [CUENCA];
  m.clima.max = 40;
  const ajeno = { getHandlerFunction: () => 'otraFuncion' };
  const diario = { getHandlerFunction: () => 'enviarAudiosDiarios' };
  const precarga = { getHandlerFunction: () => 'precargarClima' };
  m.triggers.push(ajeno, diario, precarga);
  const [r] = correr(m, '/ciudad Cuenca, Ecuador');
  assert.match(r, /^Listo\. Ciudad: Cuenca, Azuay, Ecuador/);
  assert.equal(m.propiedades.CFG_CIUDAD, 'Cuenca');
  assert.equal(m.propiedades.CFG_LATITUD, '-2.9');
  assert.equal(m.propiedades.CFG_LONGITUD, '-79');
  assert.equal(m.propiedades.CFG_ZONA, 'America/Guayaquil');
  const cache = JSON.parse(m.propiedades.CLIMA_CACHE);
  assert.equal(cache['2026-12-05'], undefined);
  assert.equal(cache[HOY].max, 40);
  assert.ok(peticionesA(m, 'https://api.open-meteo.com/').some((p) => p.url.includes('latitude=-2.9')));
  assert.equal(m.triggers.length, 3);
  assert.ok(m.triggers.includes(ajeno));
  assert.ok(!m.triggers.includes(diario));
  assert.ok(!m.triggers.includes(precarga));
  assert.equal(m.propiedades.CIUDAD_OPCIONES, undefined);
  const url = peticionesA(m, 'https://geocoding-api.open-meteo.com/')[0].url;
  assert.equal(url, 'https://geocoding-api.open-meteo.com/v1/search?name=Cuenca%2C%20Ecuador&count=5&language=es&format=json');
});

test('/ciudad: varias coincidencias, lista numerada y elección por número', () => {
  const m = mundoCom();
  m.geo.resultados = [
    CUENCA,
    { name: 'Cuenca', admin1: 'Castilla-La Mancha', country: 'España', latitude: 40.07, longitude: -2.13, timezone: 'Europe/Madrid' },
    { name: 'Sin coordenadas', country: 'X', timezone: 'Europe/Madrid' },
    { name: 'Zona mala', country: 'X', latitude: 1, longitude: 1, timezone: 'zona inválida' }
  ];
  let [r] = correr(m, '/ciudad Cuenca');
  assert.match(r, /1\. Cuenca, Azuay, Ecuador\n2\. Cuenca, Castilla-La Mancha, España/);
  assert.ok(!/3\./.test(r));
  assert.match(r, /\/ciudad 2/);
  assert.equal(m.propiedades.CFG_CIUDAD, undefined);
  assert.equal(JSON.parse(m.propiedades.CIUDAD_OPCIONES).length, 2);
  r = correr(m, '/ciudad 2')[1];
  assert.match(r, /^Listo\. Ciudad: Cuenca, Castilla-La Mancha, España/);
  assert.equal(m.propiedades.CFG_ZONA, 'Europe/Madrid');
  assert.equal(m.propiedades.CFG_LATITUD, '40.07');
  assert.equal(m.propiedades.CIUDAD_OPCIONES, undefined);
  assert.equal(peticionesA(m, 'https://geocoding-api.open-meteo.com/').length, 1);
  const t = porHandler(m, 'precargarClima')[0];
  assert.equal(t.cfg.zona, 'Europe/Madrid');
});

test('/ciudad N: sin lista y fuera de rango dan mensajes claros', () => {
  const m = mundoCom();
  let r = correr(m, '/ciudad 2');
  assert.match(r[0], /No tengo una lista/);
  m.geo.resultados = [CUENCA, Object.assign({}, CUENCA, { admin1: 'Otra' })];
  correr(m, '/ciudad Cuenca');
  r = correr(m, '/ciudad 5', '/ciudad 0');
  assert.match(r[2], /entre 1 y 2/);
  assert.match(r[3], /entre 1 y 2/);
  assert.equal(m.propiedades.CFG_CIUDAD, undefined);
  assert.ok(m.propiedades.CIUDAD_OPCIONES);
});

test('/ciudad: argumento demasiado largo y fallo del geocodificador (error genérico, sin secretos)', () => {
  const m = mundoCom();
  let r = correr(m, '/ciudad ' + 'a'.repeat(81));
  assert.equal(r[0], 'La ciudad debe tener entre 1 y 80 caracteres.');
  m.geo.falla = true;
  r = correr(m, '/ciudad Cuenca', '/nombre Beto');
  assert.equal(r[1], GENERICO);
  assert.equal(m.propiedades.CFG_NOMBRE, 'Beto'); // un comando que falla no frena al siguiente
  assert.ok(m.logs.some((l) => l.startsWith('Comandos: falló /ciudad')));
  assert.ok(!m.logs.some((l) => l.includes('SECRETO_CUERPO')));
});

test('/ciudad hacia el oeste: el uso de voz del «día siguiente» se reescribe con la fecha de hoy', () => {
  // 2026-12-02 20:00 UTC: Auckland (UTC+13) ya es 3 de diciembre y Pago Pago (UTC-11) sigue en el 2.
  const m = mundoCom({ propiedades: {
    CFG_CIUDAD: 'Auckland', CFG_LATITUD: '-36.8', CFG_LONGITUD: '174.7', CFG_ZONA: 'Pacific/Auckland',
    VOZ_USO: JSON.stringify({ dia: '2026-12-03', n: 5 }),
    GEMINI_USO: JSON.stringify({ dia: '2026-12-03', n: 2 })
  } });
  m.reloj.ms = Date.UTC(2026, 11, 2, 20, 0);
  assert.equal(m.ctx.fechaIso(m.reloj.ms), '2026-12-03');
  m.geo.resultados = [{ name: 'Pago Pago', country: 'Samoa Americana', latitude: -14.27, longitude: -170.7, timezone: 'Pacific/Pago_Pago' }];
  const [r] = correr(m, '/ciudad Pago Pago');
  assert.match(r, /^Listo/);
  assert.deepEqual(JSON.parse(m.propiedades.VOZ_USO), { dia: '2026-12-02', n: 5 });
  assert.deepEqual(JSON.parse(m.propiedades.GEMINI_USO), { dia: '2026-12-02', n: 2 });
});

test('/ciudad: un contador de uso corrupto o de otro día no se toca', () => {
  const m = mundoCom({ propiedades: {
    VOZ_USO: 'corrupto{',
    GEMINI_USO: JSON.stringify({ dia: '2026-11-20', n: 4 })
  } });
  m.geo.resultados = [CUENCA];
  correr(m, '/ciudad Cuenca');
  assert.equal(m.propiedades.VOZ_USO, 'corrupto{');
  assert.deepEqual(JSON.parse(m.propiedades.GEMINI_USO), { dia: '2026-11-20', n: 4 });
});

test('/ciudad: si falla la creación de un disparador se restauran ajustes y caché', () => {
  const cacheAntes = JSON.stringify({ [HOY]: { codigo: 1, min: 5, max: 6, prob: 0, guardado: 0 } });
  const m = mundoCom({ propiedades: { CLIMA_CACHE: cacheAntes } });
  const diario = { getHandlerFunction: () => 'enviarAudiosDiarios' };
  const precarga = { getHandlerFunction: () => 'precargarClima' };
  m.triggers.push(diario, precarga);
  m.geo.resultados = [Object.assign({}, CUENCA, { timezone: 'Europe/Madrid' })];
  m.fallaTrigger = 'precargarClima';
  const [r] = correr(m, '/ciudad Cuenca');
  assert.match(r, /No pude cambiar la ciudad/);
  for (const k of ['CFG_CIUDAD', 'CFG_LATITUD', 'CFG_LONGITUD', 'CFG_ZONA']) assert.equal(m.propiedades[k], undefined, k);
  assert.equal(m.propiedades.CLIMA_CACHE, cacheAntes);
  assert.equal(m.ctx.config().zona, 'America/Guayaquil');
  assert.equal(porHandler(m, 'precargarClima').length, 1);
  assert.ok(m.triggers.includes(precarga));
  const d = porHandler(m, 'enviarAudiosDiarios');
  assert.equal(d.length, 1);
  assert.equal(d[0].cfg.zona, 'America/Guayaquil'); // se rehízo con los ajustes anteriores
});

// ---------- errores y respuestas ----------

test('un fallo al enviar la respuesta se registra y se sigue con el siguiente mensaje', () => {
  const m = mundoCom();
  m.mensaje('/nombre Ana');
  m.mensaje('/nombre Beto');
  m.telegram.fallaTexto = 3; // las tres tentativas de la primera respuesta
  assert.doesNotThrow(() => m.ctx.revisarComandos());
  assert.equal(m.propiedades.CFG_NOMBRE, 'Beto');
  assert.equal(m.respuestas().length, 1);
  assert.ok(m.logs.some((l) => l.startsWith('Comandos: no se pudo enviar la respuesta')));
});

// ---------- /hoy y /semana ----------

test('/hoy: un audio, sin marcar ENVIADO, tras «Preparando tu audio…»', () => {
  const m = mundoCom();
  const r = correr(m, '/hoy');
  assert.deepEqual(r, ['Preparando tu audio…']);
  assert.equal(voces(m).length, 1);
  assert.equal(m.propiedades.ENVIADO_dia, undefined);
  assert.equal(m.propiedades.ENVIADO_semana, undefined);
});

test('/hoy y /semana juntos (y repetidos): una sola ejecución, semana primero, una sola sincronización de Moodle', () => {
  const m = mundoCom();
  const orden = [];
  m.rutas.personalizada = (url, op) => { if (url.includes('voicerss')) orden.push(op.payload.src); };
  const r = correr(m, '/hoy', '/SEMANA', '/hoy');
  assert.equal(r.filter((t) => t === 'Preparando tu audio…').length, 1);
  assert.equal(voces(m).length, 2);
  assert.match(orden[0], /resumen de la semana/);
  assert.match(orden[1], /se espera un día soleado/);
  assert.equal(peticionesA(m, 'https://moodle.ejemplo.test/').length, 1);
  assert.equal(m.propiedades.ENVIADO_dia, undefined);
  assert.equal(m.propiedades.ENVIADO_semana, undefined);
});

test('/hoy con otro envío en curso: responde que está ocupado', () => {
  const m = mundoCom();
  m.mensaje('/hoy');
  // El candado de la revisión se libera; otro proceso lo toma justo antes de ejecutarEnvios.
  m.rutas.personalizada = (url) => { if (url.endsWith('/sendMessage') && !m.lockTomadoPor) m.lockTomadoPor = {}; };
  m.ctx.revisarComandos();
  const r = m.respuestas();
  assert.equal(r[0], 'Preparando tu audio…');
  assert.equal(r[1], 'Estoy ocupado con otro envío. Inténtalo en unos minutos.');
  assert.equal(voces(m).length, 0);
});

test('/hoy cuando el envío lanza: se responde el error genérico y se registra', () => {
  const m = mundoCom();
  m.telegram.fallaVoz = 99; // la voz falla y el texto de respaldo también (tras el aviso «Preparando…»)
  let n = 0;
  m.rutas.personalizada = (url) => { if (url.endsWith('/sendMessage') && ++n >= 2) return { getResponseCode: () => 500, getContentText: () => 'x', getContent: () => [] }; };
  const r = correr(m, '/hoy');
  assert.equal(r[0], 'Preparando tu audio…');
  assert.ok(m.logs.some((l) => l.startsWith('Comandos: falló el envío pedido')));
  assert.equal(m.propiedades.ENVIADO_dia, undefined);
});

// ---------- envío pendiente ----------

test('el disparador diario con el candado ocupado deja ENVIO_PENDIENTE y revisarComandos lo recupera sin duplicar', () => {
  const m = mundoCom();
  m.lockTomadoPor = {}; // otro proceso (p. ej. un /hoy en curso) tiene el candado
  m.ctx.enviarAudiosDiarios({});
  assert.equal(m.propiedades.ENVIO_PENDIENTE, HOY);
  assert.equal(m.envios.length, 0);
  m.lockTomadoPor = null;
  m.ctx.revisarComandos();
  assert.equal(voces(m).length, 1);
  assert.equal(m.propiedades.ENVIADO_dia, HOY);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
  m.ctx.revisarComandos();
  assert.equal(voces(m).length, 1);
});

test('envío pendiente cuando ya se envió hoy: no duplica y se borra', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY, ENVIADO_dia: HOY } });
  m.ctx.revisarComandos();
  assert.equal(m.envios.length, 0);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
});

test('envío pendiente de otro día: se borra sin enviar', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: '2026-12-01' } });
  m.ctx.revisarComandos();
  assert.equal(m.envios.length, 0);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
});

test('envío pendiente con el candado aún ocupado: se conserva para la siguiente revisión', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  // El candado lo toma otro proceso entre la revisión y ejecutarEnvios.
  const original = m.ctx.ejecutarEnvios;
  m.ctx.ejecutarEnvios = (o) => { m.lockTomadoPor = {}; try { return original(o); } finally { m.lockTomadoPor = null; } };
  m.ctx.revisarComandos();
  assert.equal(m.propiedades.ENVIO_PENDIENTE, HOY);
  assert.equal(m.envios.length, 0);
});

test('envío pendiente que lanza: se borra, se registra y revisarComandos lanza el error al final', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  m.telegram.fallaVoz = 99;
  m.telegram.fallaTexto = 99;
  assert.throws(() => m.ctx.revisarComandos(), /^Error: Fallaron envíos del bot/);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
  assert.ok(m.logs.some((l) => l.startsWith('Comandos: el envío pendiente falló')));
});

test('un fallo al leer Telegram no impide el envío pendiente', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  m.telegram.fallaUpdates = 1;
  m.ctx.revisarComandos();
  assert.equal(voces(m).length, 1);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
});

test('pendiente y /hoy en la misma revisión: primero el pendiente, luego /hoy', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  const r = correr(m, '/hoy');
  assert.equal(voces(m).length, 2);
  assert.equal(m.propiedades.ENVIADO_dia, HOY); // lo marcó el pendiente
  assert.deepEqual(r, ['Preparando tu audio…']);
});

test('pendiente lento (más de 2 minutos): /hoy se pospone con un aviso', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  m.rutas.personalizada = (url) => { if (url.includes('voicerss')) m.reloj.ms += 3 * 60000; };
  const r = correr(m, '/hoy');
  assert.equal(voces(m).length, 1);
  assert.equal(r.length, 1);
  assert.match(r[0], /unos minutos/);
});

// ---------- robustez y secretos ----------

test('revisarComandos no lanza aunque todo falle', () => {
  const m = mundoCom();
  m.mensaje('/ayuda');
  delete m.propiedades.TELEGRAM_TOKEN;
  delete m.propiedades.TELEGRAM_CHAT_ID;
  assert.doesNotThrow(() => m.ctx.revisarComandos());
  m.ctx.LockService = { getScriptLock: () => { throw new Error('sin servicio SECRETO_X'); } };
  assert.doesNotThrow(() => m.ctx.revisarComandos());
  assert.ok(m.logs.some((l) => l.startsWith('Comandos: error inesperado')));
  m.ctx.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => { throw new Error('fallo'); } }) };
  assert.doesNotThrow(() => m.ctx.revisarComandos());
});

test('ninguna respuesta ni registro contiene token, claves ni el enlace de Moodle', () => {
  const m = mundoCom({ propiedades: { GEMINI_KEY: 'GEMINI_SECRETA_XYZ' } });
  m.geo.resultados = [CUENCA, Object.assign({}, CUENCA, { admin1: 'Otra' })];
  correr(m, '/start', '/estado', '/nombre Ana', '/hora 7:15', '/ciudad Cuenca', '/ciudad 1', '/despedida Hola', '/hoy', '/semana', 'hola', '/hora 99:99');
  m.geo.falla = true;
  m.telegram.fallaVoz = 1;
  correr(m, '/ciudad Quito', '/hoy');
  m.telegram.fallaUpdates = 1;
  m.ctx.revisarComandos();
  const todo = m.respuestas().concat(m.logs).join('\n');
  for (const s of SECRETOS) assert.ok(!todo.includes(s), s);
});

test('getUpdates envía todos sus parámetros como texto (Apps Script serializa números con decimales)', () => {
  const m = crearMundo({ propiedades: { TELEGRAM_OFFSET: '700000001', TELEGRAM_OFFSET_MS: String(Date.now()) } });
  m.ctx.leerMensajesNuevos();
  const p = m.peticiones.find((x) => x.url.endsWith('/getUpdates')).op.payload;
  assert.deepEqual({ ...p }, { timeout: '0', limit: '20', allowed_updates: '["message"]', offset: '700000002' });
});

// ---------- offset caducado ----------

const DIAS = 86400000;
const getUpdatesDe = (m) => peticionesA(m, 'https://api.telegram.org/').filter((p) => p.url.endsWith('/getUpdates'));

test('offset de 7 días con un update de id menor: el comando se atiende y no se reprocesa', () => {
  const m = mundoCom({ propiedades: { TELEGRAM_OFFSET: '500', TELEGRAM_OFFSET_MS: String(AHORA - 7 * DIAS) } });
  m.mensaje('/ayuda', { updateId: 10 }); // Telegram eligió un id menor tras una semana sin updates
  m.ctx.revisarComandos();
  assert.equal(getUpdatesDe(m)[0].op.payload.offset, undefined);
  assert.equal(m.respuestas().length, 1);
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '10');
  assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, String(AHORA));
  m.ctx.revisarComandos();
  assert.equal(getUpdatesDe(m)[1].op.payload.offset, '11');
  assert.equal(m.respuestas().length, 1);
});

test('offset reciente (menos de 6 días): se conserva y se envía', () => {
  const m = mundoCom({ propiedades: { TELEGRAM_OFFSET: '500', TELEGRAM_OFFSET_MS: String(AHORA - 5 * DIAS) } });
  m.mensaje('/ayuda', { updateId: 501 });
  m.ctx.revisarComandos();
  assert.equal(getUpdatesDe(m)[0].op.payload.offset, '501');
  assert.equal(m.respuestas().length, 1);
});

test('el límite de 6 días es inclusivo y un milisegundo más ya omite el offset', () => {
  for (const [edad, esperado] of [[6 * DIAS, '501'], [6 * DIAS + 1, undefined]]) {
    const m = mundoCom({ propiedades: { TELEGRAM_OFFSET: '500', TELEGRAM_OFFSET_MS: String(AHORA - edad) } });
    m.ctx.revisarComandos();
    assert.equal(getUpdatesDe(m)[0].op.payload.offset, esperado, String(edad));
  }
});

test('fecha del offset ausente, inválida o futura: se pide sin offset y el comando se atiende', () => {
  const casos = [undefined, 'abc', '', '-5', '12.5', String(AHORA + 60000)];
  for (const fecha of casos) {
    const propiedades = { TELEGRAM_OFFSET: '500' };
    if (fecha !== undefined) propiedades.TELEGRAM_OFFSET_MS = fecha;
    const m = mundoCom({ propiedades });
    m.mensaje('/ayuda', { updateId: 10 });
    m.ctx.revisarComandos();
    assert.equal(getUpdatesDe(m)[0].op.payload.offset, undefined, String(fecha));
    assert.equal(m.respuestas().length, 1, String(fecha));
    assert.equal(m.propiedades.TELEGRAM_OFFSET, '10');
    assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, String(AHORA));
  }
});

test('reinstalar con un offset viejo no descarta los comandos pendientes', () => {
  const m = mundoCom({ propiedades: { TELEGRAM_OFFSET: '5', TELEGRAM_OFFSET_MS: String(AHORA - 30 * DIAS) } });
  m.mensaje('/nombre Pendiente', { updateId: 10 });
  m.ctx.crearDisparador();
  assert.equal(getUpdatesDe(m).length, 0);
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '5');
  assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, String(AHORA - 30 * DIAS));
  m.ctx.revisarComandos();
  assert.equal(m.propiedades.CFG_NOMBRE, 'Pendiente');
});

test('varias revisiones seguidas: la fecha solo se renueva cuando llegan updates', () => {
  const m = mundoCom();
  m.mensaje('/ayuda', { updateId: 10 });
  m.ctx.revisarComandos();
  assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, String(AHORA));
  m.reloj.ms = AHORA + 5 * 60000;
  m.ctx.revisarComandos(); // sin updates: no toca ni offset ni fecha
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '10');
  assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, String(AHORA));
  m.reloj.ms = AHORA + 5 * DIAS;
  m.mensaje('/ayuda', { updateId: 11 });
  m.ctx.revisarComandos();
  assert.equal(getUpdatesDe(m)[2].op.payload.offset, '11');
  assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, String(AHORA + 5 * DIAS));
  m.reloj.ms = AHORA + 10 * DIAS; // 10 días desde el primero, 5 desde el último update
  m.mensaje('/ayuda', { updateId: 12 });
  m.ctx.revisarComandos();
  assert.equal(getUpdatesDe(m)[3].op.payload.offset, '12');
  assert.equal(m.respuestas().length, 3);
  assert.equal(m.propiedades.TELEGRAM_OFFSET, '12');
});

test('se guarda primero la fecha y después el offset', () => {
  const m = mundoCom();
  const orden = [];
  const props = m.ctx.PropertiesService.getScriptProperties();
  m.ctx.PropertiesService = { getScriptProperties: () => Object.assign({}, props, {
    getProperty: props.getProperty,
    setProperty: (k, v) => { orden.push(k); props.setProperty(k, v); }
  }) };
  m.mensaje('/ayuda', { updateId: 3 });
  m.ctx.leerMensajesNuevos();
  assert.deepEqual(orden, ['TELEGRAM_OFFSET_MS', 'TELEGRAM_OFFSET']);
});

// ---------- tiempo de Gemini ----------

test('revisarComandos pasa su inicioMs al envío pendiente y a /hoy y /semana', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  const llamadas = [];
  const original = m.ctx.ejecutarEnvios;
  m.ctx.ejecutarEnvios = (o) => { llamadas.push({ sinMarcar: !!o.sinMarcar, inicioMs: o.inicioMs }); return original(o); };
  m.rutas.personalizada = (url) => { if (url.includes('voicerss')) m.reloj.ms += 30000; };
  correr(m, '/hoy', '/semana');
  assert.deepEqual(llamadas, [{ sinMarcar: false, inicioMs: AHORA }, { sinMarcar: true, inicioMs: AHORA }]);
});

// ---------- zona inexistente ----------

test('validarAjuste(zona): una zona con forma válida pero inexistente se rechaza; las reales se aceptan', () => {
  const { validarAjuste } = mundoCom().ctx;
  assert.throws(() => validarAjuste('zona', 'Foo/Bar'), /La zona horaria debe tener la forma/);
  assert.equal(validarAjuste('zona', 'Africa/Abidjan'), 'Africa/Abidjan'); // desfase 0 y es real
  assert.equal(validarAjuste('zona', 'UTC'), 'UTC');
  assert.equal(validarAjuste('zona', 'America/Argentina/Buenos_Aires'), 'America/Argentina/Buenos_Aires');
});

test('config(): una zona guardada inexistente cae al grupo de ubicación por defecto y se registra', () => {
  const m = mundoCom({ propiedades: { CFG_CIUDAD: 'Quito', CFG_LATITUD: '-0.2', CFG_LONGITUD: '-78.5', CFG_ZONA: 'Foo/Bar' } });
  const c = m.ctx.config();
  assert.equal(c.zona, 'America/Guayaquil');
  assert.equal(c.ciudad, 'Guayaquil');
  assert.ok(m.logs.some((l) => l === 'Ajuste inválido: CFG_ZONA; se usa el valor por defecto'));
});

test('/ciudad descarta un resultado del geocodificador con zona inexistente', () => {
  const m = mundoCom();
  m.geo.filtrarPorNombre = true;
  m.geo.resultados = [
    { name: 'Cuenca Falsa', country: 'X', latitude: 1, longitude: 1, timezone: 'Foo/Bar' },
    CUENCA
  ];
  const [r] = correr(m, '/ciudad Cuenca');
  assert.match(r, /^Listo\. Ciudad: Cuenca, Azuay, Ecuador/); // solo quedó una opción válida
  assert.equal(m.propiedades.CFG_ZONA, 'America/Guayaquil');
  m.geo.resultados = [{ name: 'Otra', country: 'X', latitude: 1, longitude: 1, timezone: 'Foo/Bar' }];
  assert.match(correr(m, '/ciudad Otra')[1], /^No encontré esa ciudad/);
  assert.equal(m.propiedades.CFG_CIUDAD, 'Cuenca');
});

test('la geocodificación simulada puede filtrar por nombre', () => {
  const m = mundoCom();
  m.geo.filtrarPorNombre = true;
  m.geo.resultados = [CUENCA, { name: 'Quito', country: 'Ecuador', latitude: -0.2, longitude: -78.5, timezone: 'America/Guayaquil' }];
  assert.match(correr(m, '/ciudad Quito, Ecuador')[0], /^Listo\. Ciudad: Quito/);
  assert.equal(m.propiedades.CFG_CIUDAD, 'Quito');
});

// ---------- guardar, rehacer disparadores y revertir ----------

test('/hora: un fallo transitorio al crear no deja duplicados ni pierde el disparador, y el estado vuelve al inicial', () => {
  const m = mundoCom({ propiedades: { CFG_HORA: '6', CFG_MINUTO: '15' } });
  m.triggers.push({ getHandlerFunction: () => 'enviarAudiosDiarios', cfg: { viejo: true } });
  let n = 0;
  m.fallaTrigger = (h) => h === 'enviarAudiosDiarios' && ++n === 1; // solo falla el primer intento
  const [r] = correr(m, '/hora 8:00');
  assert.match(r, /No pude cambiar la hora porque falló el disparador\. Conservé la hora anterior \(6:15\)\./);
  assert.equal(m.propiedades.CFG_HORA, '6');
  assert.equal(m.propiedades.CFG_MINUTO, '15');
  const d = porHandler(m, 'enviarAudiosDiarios');
  assert.equal(d.length, 1);
  assert.deepEqual(plano(d[0].cfg), { dias: 1, hora: 6, min: 15, zona: 'America/Guayaquil' });
});

test('/ciudad: si falla solo el segundo disparador, el estado final es idéntico al inicial', () => {
  const cacheAntes = JSON.stringify({ [HOY]: { codigo: 1, min: 5, max: 6, prob: 0, guardado: 0 } });
  const m = mundoCom({ propiedades: { CLIMA_CACHE: cacheAntes } });
  m.triggers.push({ getHandlerFunction: () => 'enviarAudiosDiarios' }, { getHandlerFunction: () => 'precargarClima' });
  m.geo.resultados = [Object.assign({}, CUENCA, { timezone: 'Europe/Madrid' })];
  let n = 0;
  m.fallaTrigger = (h) => h === 'precargarClima' && ++n === 1;
  const [r] = correr(m, '/ciudad Cuenca');
  assert.match(r, /No pude cambiar la ciudad porque falló el disparador\. Conservé la ciudad anterior \(Guayaquil\)\./);
  for (const k of ['CFG_CIUDAD', 'CFG_LATITUD', 'CFG_LONGITUD', 'CFG_ZONA']) assert.equal(m.propiedades[k], undefined, k);
  assert.equal(m.propiedades.CLIMA_CACHE, cacheAntes);
  assert.equal(m.triggers.length, 2);
  assert.deepEqual(plano(porHandler(m, 'enviarAudiosDiarios')[0].cfg), { dias: 1, hora: 5, min: 30, zona: 'America/Guayaquil' });
  assert.deepEqual(plano(porHandler(m, 'precargarClima')[0].cfg), { dias: 1, hora: 21, min: 0, zona: 'America/Guayaquil' });
});

// ---------- límites de /hora ----------

test('/hora: rechaza de 23:45 a 0:15 (incluidos) y acepta 0:16 y 23:44', () => {
  const MSG = 'Elige una hora entre 0:16 y 23:44. Cerca de la medianoche el audio podría llegar con fecha de otro día.';
  const m = mundoCom();
  const r = correr(m, '/hora 23:44', '/hora 23:45', '/hora 0:15', '/hora 0:16', '/hora 0:00', '/hora 23:59', '/hora 24:00');
  assert.match(r[0], /^Listo\. .* 23:44/);
  assert.equal(r[1], MSG);
  assert.equal(r[2], MSG);
  assert.match(r[3], /^Listo\. .* 0:16/);
  assert.equal(r[4], MSG);
  assert.equal(r[5], MSG);
  assert.equal(r[6], 'La hora debe ser un entero entre 0 y 23.'); // el formato/rango inválido conserva su mensaje
  assert.equal(m.propiedades.CFG_HORA, '0');
  assert.equal(m.propiedades.CFG_MINUTO, '16');
  assert.equal(porHandler(m, 'enviarAudiosDiarios').length, 1);
  assert.match(correr(m, '/hora abc')[7], /de 0:16 a 23:44/);
});

// ---------- el envío pendiente que falla lanza al final ----------

test('envío pendiente fallido: se atiende lo demás y al final se lanza su error, sin secretos', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  const original = m.ctx.ejecutarEnvios;
  m.ctx.ejecutarEnvios = (o) => {
    if (o.sinMarcar) return original(o);
    m.telegram.fallaVoz = 99;
    m.telegram.fallaTexto = 99;
    try { return original(o); } finally { m.telegram.fallaVoz = 0; m.telegram.fallaTexto = 0; }
  };
  m.mensaje('/ayuda');
  m.mensaje('/hoy');
  let error = null;
  try { m.ctx.revisarComandos(); } catch (e) { error = e; }
  assert.ok(error);
  assert.match(error.message, /^Fallaron envíos del bot: dia: /);
  for (const s of SECRETOS) assert.ok(!error.message.includes(s), s);
  const r = m.respuestas();
  assert.ok(r.some((t) => t.startsWith('Comandos disponibles:'))); // /ayuda respondido antes
  assert.ok(r.includes('Preparando tu audio…')); // /hoy atendido después del fallo
  assert.equal(voces(m).length, 1);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
  assert.equal(m.lockTomadoPor, null);
});

test('si además falla /hoy, no oculta el error del envío pendiente', () => {
  const m = mundoCom({ propiedades: { ENVIO_PENDIENTE: HOY } });
  m.ctx.ejecutarEnvios = (o) => { throw new Error(o.sinMarcar ? 'ERROR_DE_HOY' : 'ERROR_DEL_PENDIENTE'); };
  m.mensaje('/hoy');
  assert.throws(() => m.ctx.revisarComandos(), (e) => e.message === 'ERROR_DEL_PENDIENTE');
  assert.ok(m.respuestas().includes('No pude completar ese comando. Inténtalo de nuevo más tarde.'));
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
});
