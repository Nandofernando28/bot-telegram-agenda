'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, plano } = require('./mundo');

test('división por bytes UTF-8 con tildes y emoji', () => {
  const { ctx } = crearMundo();
  const frase = 'Éste ñandú vió á la 😀 señora, ¿qué hará mañana? ';
  const texto = frase.repeat(300);
  const piezas = plano(ctx.dividirParaVoz(texto));
  assert.ok(piezas.length > 1);
  for (const p of piezas) {
    assert.ok(Buffer.byteLength(p, 'utf8') <= 4500, 'excede 4500 bytes');
    assert.equal(Buffer.from(p, 'utf8').toString('utf8'), p);
  }
  assert.equal(piezas.join(' ').replace(/\s+/g, ' '), texto.trim().replace(/\s+/g, ' '));
  assert.equal(ctx.bytesUtf8('á😀a'), Buffer.byteLength('á😀a', 'utf8'));
});

test('respaldo por palabras y por carácter sin partir pares sustitutos', () => {
  const { ctx } = crearMundo();
  const sinPuntos = 'palabra '.repeat(1500);
  for (const p of plano(ctx.dividirParaVoz(sinPuntos))) assert.ok(Buffer.byteLength(p) <= 4500);
  const emojis = '😀'.repeat(3000); // 12000 bytes, una sola "palabra"
  const piezas = plano(ctx.dividirParaVoz(emojis));
  assert.ok(piezas.length >= 3);
  for (const p of piezas) {
    assert.ok(Buffer.byteLength(p) <= 4500);
    assert.equal(Buffer.from(p, 'utf8').toString('utf8'), p); // un sustituto suelto se corrompería
  }
  assert.equal(piezas.join(''), emojis);
});

test('fragmentos de Telegram de hasta 4000 caracteres', () => {
  const m = crearMundo();
  m.ctx.enviarTexto(('Hola mundo. ').repeat(1000));
  const msgs = m.envios.filter((e) => e.metodo === 'sendMessage');
  assert.ok(msgs.length >= 3);
  assert.ok(msgs.every((e) => e.payload.text.length <= 4000));
  assert.ok(msgs.every((e) => !('parse_mode' in e.payload)));
});

test('peticionSegura no filtra URL, mensaje original ni cuerpo', () => {
  const m = crearMundo();
  const url = 'https://api.telegram.org/botTOKEN_SECRETO_123/sendMessage';
  m.rutas.personalizada = (u) => (u.includes('/error404') ? { getResponseCode: () => 404, getContentText: () => 'CUERPO_SECRETO ' + u } : undefined);
  let err;
  try { m.ctx.peticionSegura('https://x.test/error404?token=TOKEN_SECRETO_123', {}, 'Prueba'); } catch (e) { err = e; }
  assert.equal(err.message, 'Prueba: HTTP 404');
  assert.ok(!/SECRETO|x\.test/.test(err.message + err.stack));
  // excepción de red
  const m2 = crearMundo({ rutas: { personalizada: () => new Error('fallo con ' + url) } });
  let err2;
  try { m2.ctx.peticionSegura(url, {}, 'Red'); } catch (e) { err2 = e; }
  assert.equal(err2.message, 'Red: error de red o de conexión');
  assert.ok(!/SECRETO|api\.telegram/.test(err2.message));
  assert.equal(m2.peticiones[0].op.muteHttpExceptions, true);
});

test('propiedad faltante: el error nombra la propiedad, nunca su valor', () => {
  const m = crearMundo();
  delete m.propiedades.VOICERSS_KEY;
  assert.throws(() => m.ctx.leerPropiedades(['VOICERSS_KEY', 'TELEGRAM_TOKEN']), (e) =>
    e.message.includes('VOICERSS_KEY') && !e.message.includes('TOKEN_SECRETO_123'));
});

test('Telegram: sendVoice multipart sin contentType, comprueba ok y reintenta solo 429/5xx', () => {
  const m = crearMundo();
  m.ctx.enviarVoz({ nombre: 'audio.mp3' });
  const p = m.peticiones.find((x) => x.url.endsWith('/sendVoice'));
  assert.deepEqual(Object.keys(p.op.payload).sort(), ['chat_id', 'voice']);
  assert.ok(!('contentType' in p.op));

  m.telegram.fallaVoz = 2; m.telegram.codigoVoz = 429;
  m.ctx.enviarVoz({});
  assert.equal(m.envios.filter((e) => e.metodo === 'sendVoice').length, 2);

  m.telegram.fallaVoz = 1; m.telegram.codigoVoz = 400;
  assert.throws(() => m.ctx.enviarVoz({}), /HTTP 400/);

  m.telegram.ok = false;
  assert.throws(() => m.ctx.enviarVoz({}), /no confirmó/);
  m.telegram.ok = true;

  // error de red: no se reintenta (podría duplicar)
  const antes = m.peticiones.length;
  m.rutas.personalizada = (url) => (url.endsWith('/sendVoice') ? new Error('timeout') : undefined);
  assert.throws(() => m.ctx.enviarVoz({}), /error de red/);
  assert.equal(m.peticiones.length - antes, 1);
});

test('obtenerChatId registra chats privados y avisa si no hay', () => {
  const m = crearMundo();
  delete m.propiedades.TELEGRAM_CHAT_ID;
  m.ctx.obtenerChatId();
  assert.ok(m.logs.some((l) => /Escríbele algo al bot/.test(l)));
  m.updates = { ok: true, result: [{ message: { chat: { id: 123, type: 'private', first_name: 'Fer' } } }, { message: { chat: { id: -5, type: 'group' } } }] };
  m.ctx.obtenerChatId();
  assert.ok(m.logs.some((l) => l === 'chat_id: 123 (Fer)'));
  assert.ok(!m.logs.some((l) => l.includes('-5')));
});
