'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, plano, respuesta, respuestaBytes, mp3Falso } = require('./mundo');

const AHORA = local(2026, 12, 2, 5, 30);
const CLAVE = 'CLAVE_VOICERSS_SECRETA';
const llamadasVoz = (m) => m.peticiones.filter((p) => /voicerss\.org/.test(p.url));

test('POST con la clave en el cuerpo y nunca en la URL; blob MP3', () => {
  const m = crearMundo();
  const r = plano(m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA }));
  assert.equal(r.length, 1);
  const p = llamadasVoz(m)[0];
  assert.equal(p.url, 'https://api.voicerss.org/');
  assert.ok(!p.url.includes(CLAVE));
  assert.equal(p.op.method, 'post');
  assert.deepEqual(plano(p.op.payload), { key: CLAVE, src: 'Hola', hl: 'es-mx', v: 'Juana', c: 'MP3', f: '24khz_16bit_mono', r: '0' });
  assert.equal(r[0].blob.mime, 'audio/mpeg');
  assert.equal(r[0].blob.nombre, 'audio.mp3');
  assert.ok(m.logs.every((l) => !l.includes(CLAVE)));
});

test('MP3 con ID3 y con 0xFF (bytes con signo) se aceptan', () => {
  for (const cab of ['ID3', 'FF']) {
    const m = crearMundo();
    const buf = mp3Falso('Hola', cab);
    if (cab === 'FF') assert.equal(Int8Array.from(buf)[0], -1);
    m.ttsCuerpo = respuestaBytes(200, buf);
    assert.equal(m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA }).length, 1);
  }
});

test('cuerpo "ERROR: ..." con HTTP 200: texto, sin filtrar clave ni cuerpo', () => {
  const m = crearMundo();
  m.ttsCuerpo = respuesta(200, 'ERROR: The API key is invalid! ' + CLAVE);
  assert.throws(() => m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA }), (e) => {
    assert.equal(e.message, 'Voz síntesis: VoiceRSS rechazó la petición');
    assert.ok(!(e.message + e.stack).includes(CLAVE));
    return true;
  });
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(m.envios[0].metodo, 'sendMessage');
  assert.ok(m.logs.every((l) => !l.includes(CLAVE) && !l.includes('API key')));
});

test('HTML, vacía o corta: texto', () => {
  const casos = [
    respuesta(200, '<html><body>' + 'x'.repeat(400) + '</body></html>'),
    respuesta(200, ''),
    respuestaBytes(200, Buffer.concat([Buffer.from('ID3'), Buffer.alloc(50)]))
  ];
  for (const c of casos) {
    const m = crearMundo();
    m.ttsCuerpo = c;
    assert.throws(() => m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA }), /respuesta sin audio/);
    assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  }
});

test('HTTP 500: texto y sin reintento', () => {
  const m = crearMundo();
  m.ttsFalla = true;
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(llamadasVoz(m).length, 1);
  assert.equal(m.dormidas, 0);
  assert.ok(m.logs.some((l) => l.includes('HTTP 500')));
});

test('clave ausente: texto, el error nombra la propiedad y no gasta cuota', () => {
  const m = crearMundo();
  delete m.propiedades.VOICERSS_KEY;
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(llamadasVoz(m).length, 0);
  assert.equal(m.propiedades.VOZ_USO, undefined);
  assert.ok(m.logs.some((l) => l.includes('VOICERSS_KEY')));
});
