'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local, plano } = require('./mundo');

const MIERCOLES = local(2026, 12, 2, 5, 30);
const sinNombre = (extra = {}) => crearMundo({ propiedades: Object.assign({ CFG_NOMBRE: '' }, extra) });
const textoVoz = (e) => (e.metodo === 'sendVoice'
  ? Buffer.from(Uint8Array.from(e.payload.voice.bytes)).toString('utf8').replace(/^ID3MP3:/, '').replace(/\x00+$/, '')
  : e.payload.text);

test('valores por defecto sin nada guardado', () => {
  const m = sinNombre();
  assert.deepEqual(plano(m.ctx.config()), plano(m.ctx.CONFIG_DEFECTO));
  assert.equal(m.ctx.config().ciudad, 'Guayaquil');
  assert.equal(m.logs.length, 0);
});

test('valores guardados se aplican y se normalizan', () => {
  const m = sinNombre({
    CFG_NOMBRE: '  Ana \n María ', CFG_CIUDAD: 'Madrid', CFG_LATITUD: '40.4168', CFG_LONGITUD: '-3.7038',
    CFG_ZONA: 'Europe/Madrid', CFG_HORA: '7', CFG_MINUTO: '15', CFG_DESPEDIDA_DIA: 'Chao', CFG_DESPEDIDA_SEMANA: 'Buena semana'
  });
  const c = plano(m.ctx.config());
  assert.deepEqual(c, { nombre: 'Ana María', ciudad: 'Madrid', latitud: 40.4168, longitud: -3.7038, zona: 'Europe/Madrid', hora: 7, minuto: 15, despedidaDia: 'Chao', despedidaSemana: 'Buena semana' });
  assert.equal(m.logs.length, 0);
});

test('cada tipo de inválido se ignora y se registra sin mostrar el valor', () => {
  const casos = {
    CFG_NOMBRE: 'x'.repeat(41), CFG_DESPEDIDA_DIA: 'y'.repeat(201), CFG_DESPEDIDA_SEMANA: 'z'.repeat(201)
  };
  for (const [k, v] of Object.entries(casos)) {
    const m = sinNombre({ [k]: v });
    m.ctx.config();
    assert.equal(m.logs.length, 1);
    assert.equal(m.logs[0], 'Ajuste inválido: ' + k + '; se usa el valor por defecto');
    assert.ok(!m.logs[0].includes(v));
  }
  const grupo = { CFG_CIUDAD: 'Quito', CFG_LATITUD: '-0.18', CFG_LONGITUD: '-78.46', CFG_ZONA: 'America/Guayaquil' };
  for (const [k, v] of [['CFG_LATITUD', '91'], ['CFG_LATITUD', 'abc'], ['CFG_LONGITUD', '-181'], ['CFG_ZONA', 'Mi zona rara'], ['CFG_CIUDAD', 'c'.repeat(81)]]) {
    const m = sinNombre(Object.assign({}, grupo, { [k]: v }));
    const c = m.ctx.config();
    assert.equal(c.ciudad, 'Guayaquil');
    assert.ok(m.logs.some((l) => l === 'Ajuste inválido: ' + k + '; se usa el valor por defecto'));
    assert.ok(!m.logs.join('|').includes(v));
  }
  for (const [k, v] of [['CFG_HORA', '24'], ['CFG_HORA', '5.5'], ['CFG_HORA', '-1'], ['CFG_MINUTO', '60'], ['CFG_MINUTO', 'x']]) {
    const m = sinNombre({ CFG_HORA: '8', CFG_MINUTO: '10', [k]: v });
    const c = m.ctx.config();
    assert.equal(c.hora, 5);
    assert.equal(c.minuto, 30);
    assert.ok(!m.logs.join('|').includes(v));
  }
});

test('vacío o solo espacios cuenta como ausente, también en números', () => {
  const m = sinNombre({ CFG_HORA: '   ', CFG_MINUTO: '' });
  assert.equal(m.ctx.config().hora, 5);
  assert.equal(m.logs.length, 0);
  assert.throws(() => m.ctx.validarAjuste('hora', ''), /número/);
  assert.throws(() => m.ctx.validarAjuste('latitud', '  '), /número/);
});

test('grupos incompletos usan todos los valores por defecto y se registran', () => {
  const m = sinNombre({ CFG_CIUDAD: 'Madrid', CFG_LATITUD: '40.4', CFG_ZONA: 'Europe/Madrid' });
  const c = m.ctx.config();
  assert.equal(c.ciudad, 'Guayaquil');
  assert.equal(c.latitud, -2.1894);
  assert.equal(c.zona, 'America/Guayaquil');
  assert.equal(m.logs.length, 1);
  const m2 = sinNombre({ CFG_HORA: '9' });
  const c2 = m2.ctx.config();
  assert.equal(c2.hora, 5);
  assert.equal(c2.minuto, 30);
  assert.equal(m2.logs.length, 1);
});

test('config() lee las propiedades una sola vez hasta olvidarConfig()', () => {
  const m = sinNombre();
  assert.equal(m.ctx.config().minuto, 30);
  m.propiedades.CFG_HORA = '8';
  m.propiedades.CFG_MINUTO = '0';
  assert.equal(m.ctx.config().hora, 5);
  m.ctx.olvidarConfig();
  assert.equal(m.ctx.config().hora, 8);
});

test('guardarAjustes valida todo antes de escribir, invalida la memoria y null borra', () => {
  const m = sinNombre();
  m.ctx.config();
  assert.throws(() => m.ctx.guardarAjustes({ nombre: 'Ana', hora: 99 }), /hora/);
  assert.equal(m.propiedades.CFG_NOMBRE, '');
  assert.throws(() => m.ctx.guardarAjustes({ nombre: 'Ana', inventado: 'x' }), /desconocido/);
  assert.throws(() => m.ctx.guardarAjustes({ inventado: null }), /desconocido/);
  assert.equal(m.propiedades.CFG_NOMBRE, '');
  m.ctx.guardarAjustes({ nombre: ' Ana ', hora: 7, minuto: 0 });
  assert.equal(m.propiedades.CFG_NOMBRE, 'Ana');
  assert.equal(m.propiedades.CFG_HORA, '7');
  assert.equal(m.ctx.config().nombre, 'Ana');
  assert.equal(m.ctx.config().hora, 7);
  m.ctx.guardarAjustes({ nombre: null });
  assert.ok(!('CFG_NOMBRE' in m.propiedades));
  assert.equal(m.ctx.config().nombre, '');
});

test('validarAjuste: zonas IANA aceptadas y rechazadas', () => {
  const m = sinNombre();
  for (const z of ['America/Guayaquil', 'Europe/Madrid', 'America/Argentina/Buenos_Aires', 'UTC']) assert.equal(m.ctx.validarAjuste('zona', z), z);
  for (const z of ['', 'Madrid', 'a b/c', '/x']) assert.throws(() => m.ctx.validarAjuste('zona', z));
  assert.throws(() => m.ctx.validarAjuste('otra', 'x'), /desconocido/);
});

test('saludo y despedida con y sin nombre, en diario', () => {
  const con = crearMundo({ propiedades: { CFG_NOMBRE: 'Ana' } });
  con.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES, tipos: ['dia'] });
  const t1 = textoVoz(con.envios[0]);
  assert.match(t1, /^Buenos días Ana, se espera/);
  assert.match(t1, /Que tengas un excelente día, Ana\. ¡Hasta mañana!$/);
  const sin = sinNombre();
  sin.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES, tipos: ['dia'] });
  const t2 = textoVoz(sin.envios[0]);
  assert.match(t2, /^Buenos días, se espera/);
  assert.match(t2, /Que tengas un excelente día\. ¡Hasta mañana!$/);
});

test('despedida diaria configurada se usa tal cual', () => {
  const m = crearMundo({ propiedades: { CFG_DESPEDIDA_DIA: 'Nos vemos' } });
  m.ctx.ejecutarEnvios({ ahoraMs: MIERCOLES, tipos: ['dia'] });
  assert.match(textoVoz(m.envios[0]), /Nos vemos$/);
});

test('saludo y despedida semanal con y sin nombre', () => {
  const lunes = local(2026, 11, 30, 5, 30);
  const con = crearMundo();
  con.ctx.ejecutarEnvios({ ahoraMs: lunes, tipos: ['semana'] });
  assert.match(textoVoz(con.envios[0]), /^Buenos días Alex, este es el resumen de la semana.*Que tengas una gran semana\. Enseguida te cuento tu día\.$/);
  const sin = sinNombre({ CFG_DESPEDIDA_SEMANA: 'Éxitos' });
  sin.ctx.ejecutarEnvios({ ahoraMs: lunes, tipos: ['semana'] });
  const t = textoVoz(sin.envios[0]);
  assert.match(t, /^Buenos días, este es el resumen de la semana/);
  assert.match(t, /Éxitos$/);
});

test('saludo de prueba de voz con y sin nombre', () => {
  assert.equal(crearMundo().ctx.saludoHola(), 'Hola Alex');
  assert.equal(sinNombre().ctx.saludoHola(), 'Hola');
});

test('el clima usa latitud, longitud y zona configuradas', () => {
  const m = sinNombre({ CFG_CIUDAD: 'Madrid', CFG_LATITUD: '40.4168', CFG_LONGITUD: '-3.7038', CFG_ZONA: 'Europe/Madrid' });
  m.ctx.obtenerClima();
  const url = m.peticiones.find((p) => p.url.startsWith('https://api.open-meteo.com/')).url;
  assert.match(url, /latitude=40\.4168/);
  assert.match(url, /longitude=-3\.7038/);
  assert.match(url, /timezone=Europe%2FMadrid/);
});

test('crearDisparador usa hora, minuto y zona configurados', () => {
  const m = sinNombre({ CFG_HORA: '7', CFG_MINUTO: '45', CFG_ZONA: 'Europe/Madrid', CFG_CIUDAD: 'Madrid', CFG_LATITUD: '40.4', CFG_LONGITUD: '-3.7' });
  m.ctx.crearDisparador();
  const t = m.triggers.find((x) => x.getHandlerFunction() === 'enviarAudiosDiarios');
  assert.deepEqual(plano(t.cfg), { dias: 1, hora: 7, min: 45, zona: 'Europe/Madrid' });
});
