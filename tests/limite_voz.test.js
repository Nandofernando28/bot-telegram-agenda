'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, plano } = require('./mundo');

const AHORA = local(2026, 12, 2, 5, 30);
const LUNES = local(2026, 11, 30, 5, 30);
const AVISO = '(Audio en pausa: se alcanzó el límite diario de voz.)';
const usoGuardado = (m) => JSON.parse(m.propiedades.VOZ_USO);
const llamadasVoz = (m) => m.peticiones.filter((p) => /voicerss\.org/.test(p.url));

test('evaluarUsoVoz: acumula, frontera exacta y superar', () => {
  const { ctx } = crearMundo();
  assert.deepEqual(plano(ctx.evaluarUsoVoz(undefined, '2026-12-02', 10, 100)), { permitido: true, total: 10 });
  assert.deepEqual(plano(ctx.evaluarUsoVoz('{"dia":"2026-12-02","n":50}', '2026-12-02', 10, 100)), { permitido: true, total: 60 });
  assert.equal(ctx.evaluarUsoVoz('{"dia":"2026-12-02","n":90}', '2026-12-02', 10, 100).permitido, true);
  assert.equal(ctx.evaluarUsoVoz('{"dia":"2026-12-02","n":90}', '2026-12-02', 11, 100).permitido, false);
  assert.equal(ctx.evaluarUsoVoz('{"dia":"2026-12-01","n":99999}', '2026-12-02', 10, 100).total, 10);
  assert.equal(ctx.evaluarUsoVoz(null, '2026-12-02', 0, 100).total, 0);
});

test('evaluarUsoVoz: datos corruptos o día futuro fallan seguro', () => {
  const { ctx } = crearMundo();
  const malos = ['no json', '{"dia":"2026-12-02","n":-1}', '{"dia":"2026-12-02","n":1.5}', '{"dia":"2026-12-02","n":"5"}',
    '{"dia":"2026-12-02"}', '{"dia":"2026-13-01","n":1}', '{"dia":"2026-12-32","n":1}', '{"dia":"hoy","n":1}',
    '{"dia":"2026-12-03","n":1}', '{"dia":"2027-01-01","n":1}', '{"mes":"2026-12","n":1}', 'null', '[]', '5'];
  for (const c of malos) assert.equal(ctx.evaluarUsoVoz(c, '2026-12-02', 1, 100).permitido, false, c);
  assert.equal(ctx.evaluarUsoVoz(undefined, 'raro', 1, 100).permitido, false);
  assert.equal(ctx.evaluarUsoVoz(undefined, '2026-12-02', 1.5, 100).permitido, false);
});

test('sintetizarTodo acumula, y guarda el contador antes de llamar a VoiceRSS', () => {
  const m = crearMundo();
  let guardadoAntes = null;
  m.rutas.personalizada = (url) => {
    if (url.includes('voicerss') && guardadoAntes === null) guardadoAntes = m.propiedades.VOZ_USO;
  };
  m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA });
  assert.deepEqual(JSON.parse(guardadoAntes), { dia: '2026-12-02', n: 1 });
  m.ctx.sintetizarTodo('Adiós', { ahoraMs: AHORA });
  assert.deepEqual(usoGuardado(m), { dia: '2026-12-02', n: 2 });
});

test('si VoiceRSS falla no se devuelve el uso', () => {
  const m = crearMundo();
  m.ttsFalla = true;
  assert.throws(() => m.ctx.sintetizarTodo('Hola', { ahoraMs: AHORA }));
  assert.deepEqual(usoGuardado(m), { dia: '2026-12-02', n: 1 });
});

test('superar el límite: texto con aviso y CERO llamadas a VoiceRSS', () => {
  const m = crearMundo({ propiedades: { VOZ_USO: '{"dia":"2026-12-02","n":40}' } });
  const r = m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA });
  assert.equal(r, 'texto');
  assert.equal(llamadasVoz(m).length, 0);
  assert.equal(m.envios.length, 1);
  assert.equal(m.envios[0].metodo, 'sendMessage');
  assert.equal(m.envios[0].payload.text, 'Hola\n\n' + AVISO);
  assert.deepEqual(usoGuardado(m), { dia: '2026-12-02', n: 40 });
});

test('frontera exacta: llegar justo al límite sí sintetiza', () => {
  const m = crearMundo({ propiedades: { VOZ_USO: '{"dia":"2026-12-02","n":39}' } });
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'voz');
  assert.deepEqual(usoGuardado(m), { dia: '2026-12-02', n: 40 });
  assert.equal(m.ctx.entregarMensaje('a', { ahoraMs: AHORA }), 'texto');
});

test('cambio de día reinicia el contador', () => {
  const m = crearMundo({ propiedades: { VOZ_USO: '{"dia":"2026-12-01","n":40}' } });
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'voz');
  assert.deepEqual(usoGuardado(m), { dia: '2026-12-02', n: 1 });
});

test('contador corrupto o de día futuro: texto sin llamar a VoiceRSS ni aviso de límite', () => {
  for (const crudo of ['basura{', '{"dia":"2026-12-03","n":1}', '{"dia":"2026-12-02","n":-3}']) {
    const m = crearMundo({ propiedades: { VOZ_USO: crudo } });
    assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
    assert.equal(llamadasVoz(m).length, 0);
    assert.equal(m.envios[0].payload.text, 'Hola');
    assert.equal(m.propiedades.VOZ_USO, crudo);
  }
});

test('no se pudo guardar el contador o el candado: no se sintetiza', () => {
  const m = crearMundo();
  m.falloGuardar = true;
  assert.equal(m.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(llamadasVoz(m).length, 0);
  const m2 = crearMundo();
  m2.lockUsuarioLibre = false;
  assert.equal(m2.ctx.entregarMensaje('Hola', { ahoraMs: AHORA }), 'texto');
  assert.equal(llamadasVoz(m2).length, 0);
  assert.equal(m2.propiedades.VOZ_USO, undefined);
});

test('varios fragmentos cuentan una petición cada uno y se reservan juntos', () => {
  const m = crearMundo();
  const texto = ('Hola mundo. ').repeat(1000);
  const partes = plano(m.ctx.dividirParaVoz(texto));
  assert.ok(partes.length > 1);
  m.ctx.sintetizarTodo(texto, { ahoraMs: AHORA });
  assert.equal(usoGuardado(m).n, partes.length);
  assert.equal(llamadasVoz(m).length, partes.length);
  const m2 = crearMundo({ propiedades: { VOZ_USO: '{"dia":"2026-12-02","n":' + (41 - partes.length) + '}' } });
  assert.throws(() => m2.ctx.sintetizarTodo(texto, { ahoraMs: AHORA }), /límite diario/);
  assert.equal(llamadasVoz(m2).length, 0);
});

test('lunes: semana y día suman 2 peticiones', () => {
  const m = crearMundo();
  m.nuevoCalendario('p', 'Principal');
  m.ctx.ejecutarEnvios({ ahoraMs: LUNES });
  assert.equal(m.sintetizados.length, 2);
  assert.deepEqual(usoGuardado(m), { dia: '2026-11-30', n: 2 });
});
