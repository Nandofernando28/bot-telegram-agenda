'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, plano, respuesta } = require('./mundo');

const AHORA = local(2026, 12, 2, 5, 30);
const CLAVE = 'CLAVE_GEMINI_SECRETA';
const URL_G = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const esGemini = (p) => p.url.startsWith('https://generativelanguage.googleapis.com/');
const llamadasG = (m) => m.peticiones.filter(esGemini);
const llamadasV = (m) => m.peticiones.filter((p) => /voicerss\.org/.test(p.url));
const usoG = (m) => JSON.parse(m.propiedades.GEMINI_USO);
const LARGO = 'Hola mundo. '.repeat(400); // 4800 caracteres => 3 fragmentos de Gemini

function wav({ hz = 24000, canales = 1, bits = 16, muestras, antes = [], despues = [], tamData, truncar = 0 }) {
  const datos = Buffer.alloc(muestras.length * 2);
  muestras.forEach((v, i) => datos.writeInt16LE(v, i * 2));
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); fmt.writeUInt16LE(canales, 2); fmt.writeUInt32LE(hz, 4);
  fmt.writeUInt32LE(hz * canales * bits / 8, 8); fmt.writeUInt16LE(canales * bits / 8, 12); fmt.writeUInt16LE(bits, 14);
  const chunk = (id, cuerpo, tam) => {
    const h = Buffer.alloc(8); h.write(id, 0, 'latin1'); h.writeUInt32LE(tam === undefined ? cuerpo.length : tam, 4);
    return Buffer.concat([h, cuerpo, cuerpo.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const partes = [chunk('fmt ', fmt), ...antes.map(([id, c]) => chunk(id, c)), chunk('data', datos, tamData), ...despues.map(([id, c]) => chunk(id, c))];
  const cuerpo = Buffer.concat([Buffer.from('WAVE'), ...partes]);
  const h = Buffer.alloc(8); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(cuerpo.length, 4);
  const todo = Buffer.concat([h, cuerpo]);
  return truncar ? todo.subarray(0, todo.length - truncar) : todo;
}
const tono = (seg, hz = 24000, f = 440) => Array.from({ length: Math.round(seg * hz) }, (_, i) => Math.round(8000 * Math.sin(2 * Math.PI * f * i / hz)));
const firmados = (buf) => Array.from(Int8Array.from(buf));
const cuerpoOk = (buf) => respuesta(200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: buf.toString('base64') }] }] });
const WAV_CORTO = wav({ muestras: tono(0.3) });

// m.gemini.respuesta(op, numeroDeLlamada) decide qué responde el simulado de Gemini.
function mundoG(extra = {}, cfg = {}) {
  const m = crearMundo({ propiedades: Object.assign({ GEMINI_KEY: CLAVE }, cfg.propiedades || {}) });
  m.gemini = { respuesta: () => cuerpoOk(WAV_CORTO) };
  m.rutas.personalizada = (url, op) => (url === URL_G ? m.gemini.respuesta(op, llamadasG(m).length) : undefined);
  Object.assign(m.gemini, extra);
  return m;
}

// Recorre marcos MP3 (MPEG-2 capa III).
function marcosMp3(bytes) {
  const b = Buffer.from(Int8Array.from(bytes).buffer);
  const kbps = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const hzs = [22050, 24000, 16000];
  let pos = 0, marcos = 0, hz = 0;
  while (pos + 4 <= b.length) {
    if (b[pos] !== 0xFF || (b[pos + 1] & 0xFE) !== 0xF2) break; // sincronía + MPEG-2 + capa III
    const br = kbps[b[pos + 2] >> 4], idx = (b[pos + 2] >> 2) & 3, pad = (b[pos + 2] >> 1) & 1;
    if (!br || idx > 2) break;
    hz = hzs[idx];
    pos += Math.floor(72000 * br / hz) + pad;
    marcos++;
  }
  return { marcos, fin: pos, largo: b.length, hz };
}

test('petición: cuerpo exacto y clave solo en la cabecera', () => {
  const m = mundoG();
  m.ctx.sintetizarTodo('Hola Alex', { ahoraMs: AHORA });
  const [p] = llamadasG(m);
  assert.equal(p.op.method, 'post');
  assert.equal(p.op.contentType, 'application/json');
  assert.deepEqual(plano(p.op.headers), { 'x-goog-api-key': CLAVE });
  assert.deepEqual(JSON.parse(p.op.payload), {
    model: 'gemini-3.8-flash-tts',
    input: [{ type: 'user_input', content: [{ type: 'text', text: 'Hola Alex', annotations: [{ type: 'speech_metadata', style: 'cálido y natural, a ritmo ágil' }] }] }],
    response_format: { type: 'audio', mime_type: 'audio/wav', sample_rate: 24000 },
    generation_config: { speech_config: [{ voice: 'Sulafat' }] }
  });
  assert.ok(!p.url.includes(CLAVE) && !p.op.payload.includes(CLAVE));
  assert.equal(llamadasV(m).length, 0);
});

test('Gemini feliz: MP3 con signo, proveedor, contador y registros sin secretos', () => {
  const m = mundoG();
  const op = { ahoraMs: AHORA };
  const r = m.ctx.sintetizarTodo('Hola Alex', op);
  assert.equal(r.length, 1);
  assert.equal(r[0].blob.mime, 'audio/mpeg');
  assert.equal(r[0].blob.nombre, 'audio.mp3');
  assert.ok(r[0].blob.bytes.every((v) => Number.isInteger(v) && v >= -128 && v <= 127));
  assert.equal(op.proveedorUsado, 'Gemini');
  assert.equal(typeof op.msConversion, 'number');
  assert.deepEqual(usoG(m), { dia: '2026-12-02', n: 1 });
  assert.equal(m.propiedades.VOZ_USO, undefined);
  assert.ok(m.logs.every((l) => !l.includes(CLAVE)));
});

test('se toma el ÚLTIMO audio del último model_output', () => {
  const m = mundoG();
  const w1 = wav({ muestras: tono(0.1) }), w2 = wav({ muestras: tono(0.2) });
  const audio = (b) => ({ type: 'audio', data: b.toString('base64') });
  m.gemini.respuesta = () => respuesta(200, { steps: [
    { type: 'user_input', content: [audio(w1)] },
    { type: 'model_output', content: [{ type: 'text', text: 'x' }, audio(w1)] },
    { type: 'model_output', content: [audio(w1), audio(w2), { type: 'text', text: 'y' }] }
  ] });
  assert.deepEqual(Array.from(m.ctx.sintetizarGemini('Hola', CLAVE)), firmados(w2));
});

test('fallos de Gemini (sin audio, JSON inválido, 429, 500, red) => VoiceRSS, sin reintentos ni secretos', () => {
  const casos = {
    'sin audio': () => respuesta(200, { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'hola' }] }] }),
    'sin steps': () => respuesta(200, { otra: 1 }),
    'JSON inválido': () => respuesta(200, 'no es json SECRETO_CUERPO'),
    'base64 inválido': () => respuesta(200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: '***' }] }] }),
    'WAV inválido': () => cuerpoOk(Buffer.from('esto no es un wav en absoluto')),
    '429': () => respuesta(429, 'SECRETO_CUERPO'),
    '500': () => respuesta(500, 'SECRETO_CUERPO'),
    red: () => new Error('fallo con ' + CLAVE)
  };
  for (const [nombre, fn] of Object.entries(casos)) {
    const m = mundoG({ respuesta: fn });
    const op = { ahoraMs: AHORA };
    const r = m.ctx.sintetizarTodo('Hola', op);
    assert.equal(r.length, 1, nombre);
    assert.equal(op.proveedorUsado, 'VoiceRSS', nombre);
    assert.equal(llamadasG(m).length, 1, nombre + ': sin reintentos');
    assert.equal(llamadasV(m).length, 1, nombre);
    assert.equal(m.logs.filter((l) => l.startsWith('Voz: Gemini no disponible, se usa VoiceRSS (')).length, 1, nombre);
    assert.ok(m.logs.every((l) => !/SECRETO|CLAVE_GEMINI|generativelanguage/.test(l)), nombre);
  }
});

test('sin GEMINI_KEY: VoiceRSS directo con aviso en el registro', () => {
  const m = crearMundo();
  const op = { ahoraMs: AHORA };
  m.ctx.sintetizarTodo('Hola', op);
  assert.equal(op.proveedorUsado, 'VoiceRSS');
  assert.equal(llamadasG(m).length, 0);
  assert.ok(m.logs.some((l) => l.includes('GEMINI_KEY')));
  const m2 = crearMundo({ propiedades: { GEMINI_KEY: '   ' } });
  m2.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA });
  assert.equal(llamadasG(m2).length, 0);
});

test('forzarFalloGemini salta Gemini; forzarFalloVoz va a texto', () => {
  const m = mundoG();
  m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA, forzarFalloGemini: true });
  assert.equal(llamadasG(m).length, 0);
  assert.equal(llamadasV(m).length, 1);
  const m2 = mundoG();
  assert.equal(m2.ctx.entregarMensaje('Hola', { ahoraMs: AHORA, forzarFalloVoz: true }), 'texto');
  assert.equal(llamadasG(m2).length, 0);
  assert.equal(m2.envios[0].metodo, 'sendMessage');
});

test('tope de Gemini => VoiceRSS y CERO llamadas a Gemini; el de VoiceRSS es aparte', () => {
  const m = mundoG({}, { propiedades: { GEMINI_USO: '{"dia":"2026-12-02","n":12}' } });
  const op = { ahoraMs: AHORA };
  assert.equal(m.ctx.entregarMensaje('Hola', op), 'voz');
  assert.equal(llamadasG(m).length, 0);
  assert.equal(llamadasV(m).length, 1);
  assert.equal(op.proveedorUsado, 'VoiceRSS');
  assert.deepEqual(usoG(m), { dia: '2026-12-02', n: 12 });
  assert.deepEqual(JSON.parse(m.propiedades.VOZ_USO), { dia: '2026-12-02', n: 1 });
  // ambos topes agotados => texto con aviso
  const m2 = mundoG({}, { propiedades: { GEMINI_USO: '{"dia":"2026-12-02","n":12}', VOZ_USO: '{"dia":"2026-12-02","n":40}' } });
  assert.equal(m2.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(llamadasG(m2).length, 0);
  assert.equal(llamadasV(m2).length, 0);
  assert.ok(m2.envios[0].payload.text.endsWith('(Audio en pausa: se alcanzó el límite diario de voz.)'));
  // los fragmentos se reservan juntos: 3 fragmentos con 10 usados no caben
  const m3 = mundoG({}, { propiedades: { GEMINI_USO: '{"dia":"2026-12-02","n":10}' } });
  assert.equal(plano(m3.ctx.dividirParaGemini(LARGO)).length, 3);
  m3.ctx.sintetizarTodo(LARGO, { ahoraMs: AHORA });
  assert.equal(llamadasG(m3).length, 0);
  // con 9 usados sí caben (frontera) y el contador sube 3
  const m4 = mundoG({}, { propiedades: { GEMINI_USO: '{"dia":"2026-12-02","n":9}' } });
  const r4 = m4.ctx.sintetizarTodo(LARGO, { ahoraMs: AHORA });
  assert.equal(r4.length, 3);
  assert.equal(llamadasG(m4).length, 3);
  assert.deepEqual(usoG(m4), { dia: '2026-12-02', n: 12 });
});

test('Gemini falla en el 2.º fragmento => todo VoiceRSS y un solo aviso', () => {
  const m = mundoG({ respuesta: (op, n) => (n === 2 ? respuesta(500, 'x') : cuerpoOk(WAV_CORTO)) });
  const op = { ahoraMs: AHORA };
  const r = m.ctx.sintetizarTodo(LARGO, op);
  assert.equal(llamadasG(m).length, 2);
  assert.equal(r.length, plano(m.ctx.dividirParaVoz(LARGO)).length);
  assert.equal(llamadasV(m).length, r.length);
  assert.equal(m.logs.filter((l) => l.includes('Gemini no disponible')).length, 1);
  assert.equal(op.proveedorUsado, 'VoiceRSS');
  assert.equal(usoG(m).n, 3); // se reservó antes y no se devuelve
});

test('Gemini y VoiceRSS fallan => texto; sin VOICERSS_KEY y sin Gemini => texto', () => {
  const m = mundoG({ respuesta: () => respuesta(500, 'x') });
  m.ttsFalla = true;
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(m.envios[0].metodo, 'sendMessage');
  assert.equal(m.envios[0].payload.text, 'Hola');
  const m2 = crearMundo();
  delete m2.propiedades.VOICERSS_KEY;
  assert.equal(m2.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  // Gemini bien y sin VOICERSS_KEY: voz (VoiceRSS no hace falta)
  const m3 = mundoG();
  delete m3.propiedades.VOICERSS_KEY;
  assert.equal(m3.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'voz');
});

test('tiempo agotado => VoiceRSS sin llamar a Gemini (también a mitad de camino)', () => {
  const m = mundoG();
  m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA, inicioMs: 0, reloj: () => 200001 });
  assert.equal(llamadasG(m).length, 0);
  assert.equal(llamadasV(m).length, 1);
  assert.equal(m.propiedades.GEMINI_USO, undefined, 'no se reserva si ya no hay tiempo');
  // justo en el límite todavía vale
  const m2 = mundoG();
  m2.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA, inicioMs: 0, reloj: () => 200000 });
  assert.equal(llamadasG(m2).length, 1);
  // se agota tras el primer fragmento: no se hace la 2.ª llamada
  const m3 = mundoG();
  let t = 0;
  m3.gemini.respuesta = () => { t = 250000; return cuerpoOk(WAV_CORTO); };
  const r = m3.ctx.sintetizarTodo(LARGO, { ahoraMs: AHORA, inicioMs: 0, reloj: () => t });
  assert.equal(llamadasG(m3).length, 1);
  assert.equal(llamadasV(m3).length, r.length);
});

test('ejecutarEnvios fija inicioMs y usa Gemini', () => {
  const m = mundoG();
  m.nuevoCalendario('p', 'Principal');
  const op = { ahoraMs: AHORA, tipos: ['dia'], sinMarcar: true };
  m.ctx.ejecutarEnvios(op);
  assert.equal(typeof op.inicioMs, 'number');
  assert.equal(op.proveedorUsado, 'Gemini');
});

test('leerWav: chunks extra (LIST, relleno impar), data 0xFFFFFFFF, data 0 y tamaño excesivo', () => {
  const { ctx } = crearMundo();
  const mu = tono(0.01);
  const lista = [['LIST', Buffer.from('INFOabc')], ['junk', Buffer.alloc(5)]];
  for (const w of [
    wav({ muestras: mu, antes: lista }),
    wav({ muestras: mu, despues: lista }),
    wav({ muestras: mu, tamData: 0xFFFFFFFF }),
    wav({ muestras: mu, tamData: 0 }),
    wav({ muestras: mu, tamData: mu.length * 2 + 1000 })
  ]) {
    const r = ctx.leerWav(firmados(w));
    assert.equal(r.hz, 24000);
    assert.deepEqual(Array.from(r.muestras), mu);
  }
  assert.equal(ctx.leerWav(Int8Array.from(wav({ muestras: mu }))).muestras.length, mu.length);
});

test('leerWav: rechaza estéreo, 8 bits, frecuencia, no PCM, sin datos y cabeceras truncadas', () => {
  const { ctx } = crearMundo();
  const mu = tono(0.01);
  const malo = (buf, re) => assert.throws(() => ctx.leerWav(firmados(buf)), re);
  malo(wav({ muestras: mu, canales: 2 }), /mono/);
  malo(wav({ muestras: mu, bits: 8 }), /16 bits/);
  malo(wav({ muestras: mu, hz: 7999 }), /frecuencia/);
  malo(wav({ muestras: mu, hz: 48001 }), /frecuencia/);
  const noPcm = wav({ muestras: mu });
  noPcm.writeUInt16LE(3, 20);
  malo(noPcm, /PCM/);
  malo(wav({ muestras: [] }), /sin muestras/);
  malo(Buffer.from('RIFF....WAVEfmt '), /Gemini/);
  malo(Buffer.from('hola'), /no es un WAV/);
  malo(Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.from('LIST\x04\0\0\0abcd')]), /sin formato/);
  malo(wav({ muestras: mu }).subarray(0, 30), /Gemini/);
  malo(wav({ muestras: mu }).subarray(0, 44), /sin muestras/);
  assert.throws(() => ctx.leerWav(null));
  // truncado a mitad de los datos: usa lo disponible
  const cortado = ctx.leerWav(firmados(wav({ muestras: mu, truncar: 101 })));
  assert.equal(cortado.muestras.length, mu.length - 51);
  assert.deepEqual(Array.from(cortado.muestras), mu.slice(0, mu.length - 51));
});

test('wavAMp3 real con Lame.gs: tono de 2 s a 24 kHz, marcos válidos y duración ~2 s', () => {
  const { ctx } = crearMundo();
  const wavL = ctx.leerWav(firmados(wav({ muestras: tono(2) })));
  const mp3 = ctx.wavAMp3(wavL);
  assert.ok(Array.isArray(mp3));
  assert.ok(mp3.every((v) => Number.isInteger(v) && v >= -128 && v <= 127));
  assert.ok(ctx.pareceMp3(ctx.bytesSinSigno(mp3)));
  const { marcos, fin, largo, hz } = marcosMp3(mp3);
  assert.equal(hz, 24000);
  assert.equal(fin, largo, 'los marcos deben cubrir todo el archivo');
  const segundos = marcos * 576 / 24000;
  assert.ok(segundos > 1.9 && segundos < 2.2, 'duración ' + segundos);
  assert.ok(Math.abs(mp3.length * 8 / 64000 - 2) < 0.2, 'tamaño acorde a 64 kbps');
});

test('wavAMp3: más de MAX_SEGUNDOS_MP3 es error', () => {
  const { ctx } = crearMundo();
  const largo = { hz: 8000, muestras: new Int16Array(8000 * 241) };
  assert.throws(() => ctx.wavAMp3(largo), /dura más de 240 s/);
});
