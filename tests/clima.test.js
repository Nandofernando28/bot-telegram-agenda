'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo } = require('./mundo');

const frase = (m, datos) => {
  Object.assign(m.clima, datos);
  return m.ctx.obtenerClima();
};

test('soleado, nublado, lluvia y tormenta', () => {
  const m = crearMundo();
  assert.equal(frase(m, { codigo: 0, min: 22, max: 31, prob: 5 }),
    'se espera un día soleado, con una mínima de 22 y una máxima de 31 grados, y poca probabilidad de lluvia');
  assert.equal(frase(m, { codigo: 3, min: 21.6, max: 28.2, prob: 30 }),
    'se espera un día nublado, con una mínima de 22 y una máxima de 28 grados, y probabilidad moderada de lluvia');
  assert.match(frase(m, { codigo: 63, prob: 90 }), /^se espera un día lluvioso, .*alta probabilidad de lluvia$/);
  assert.match(frase(m, { codigo: 95 }), /^se espera un día con tormenta eléctrica/);
  assert.match(frase(m, { codigo: 61 }), /lluvioso/);
  assert.match(frase(m, { codigo: 45 }), /neblina/);
  assert.match(frase(m, { codigo: 80 }), /chubascos/);
});

test('datos incompletos: frase razonable sin "undefined" ni "NaN"; código desconocido o nulo es fallo', () => {
  const m = crearMundo();
  const f = frase(m, { codigo: 2, min: null, max: 30, prob: null });
  assert.equal(f, 'se espera un día parcialmente nublado');
  assert.ok(!/undefined|NaN|null/.test(f));
  assert.throws(() => frase(m, { codigo: 42 }));
  assert.throws(() => frase(m, { codigo: null }));
});

test('URL con parámetros codificados', () => {
  const m = crearMundo();
  m.ctx.obtenerClima();
  const u = m.peticiones[0].url;
  assert.match(u, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=-2\.1894&longitude=-79\.8891&daily=weather_code%2Ctemperature_2m_max%2Ctemperature_2m_min%2Cprecipitation_probability_max&timezone=America%2FGuayaquil&forecast_days=1$/);
});

test('sin datos tras 3 intentos: "hoy no está disponible el clima"', () => {
  const m = crearMundo();
  m.clima.falla = true;
  assert.equal(m.ctx.climaOrespaldo({}), 'hoy no está disponible el clima');
  assert.equal(m.peticiones.filter((p) => p.url.includes('open-meteo')).length, 3);
  assert.equal(m.dormidas, 2);
  assert.ok(m.logs.every((l) => !l.includes('SECRETO_CUERPO')));
});

test('un fallo transitorio se recupera en el segundo intento', () => {
  const m = crearMundo();
  let n = 0;
  m.rutas.personalizada = (url) => (url.includes('open-meteo') && n++ === 0 ? { getResponseCode: () => 503, getContentText: () => '' } : undefined);
  assert.match(m.ctx.climaOrespaldo({}), /soleado/);
});

// --- Pronóstico guardado como respaldo ---
const { local, DIA } = require('./mundo');
const AHORA = local(2026, 12, 2, 5, 30);
const cacheDe = (m) => JSON.parse(m.propiedades.CLIMA_CACHE);

test('éxito guarda la caché de hoy; precargarClima guarda hoy y mañana', () => {
  const m = crearMundo();
  m.ctx.climaOrespaldo({}, AHORA);
  assert.deepEqual(Object.keys(cacheDe(m)), ['2026-12-02']);
  assert.equal(cacheDe(m)['2026-12-02'].codigo, 0);
  const m2 = crearMundo();
  m2.clima.fechaBase = new Date().toISOString().slice(0, 10);
  m2.ctx.precargarClima();
  assert.equal(Object.keys(cacheDe(m2)).length, 2);
  assert.ok(m2.peticiones[0].url.endsWith('forecast_days=2'));
});

test('sin daily.time se calculan las fechas desde ahoraMs', () => {
  const m = crearMundo();
  m.ctx.obtenerClima(AHORA, 2);
  assert.deepEqual(Object.keys(cacheDe(m)).sort(), ['2026-12-02', '2026-12-03']);
});

test('fallo en vivo con caché de hoy: usa la frase guardada y lo registra', () => {
  const m = crearMundo();
  m.ctx.obtenerClima(AHORA, 1);
  m.clima.falla = true;
  m.clima.codigoHttp = 429;
  const f = m.ctx.climaOrespaldo({}, AHORA);
  assert.match(f, /^se espera un día soleado, con una mínima de 22/);
  assert.ok(m.logs.some((l) => l.includes('usando pronóstico guardado')));
});

test('fallo sin caché: "hoy no está disponible el clima"', () => {
  const m = crearMundo();
  m.clima.falla = true;
  m.clima.codigoHttp = 429;
  assert.equal(m.ctx.climaOrespaldo({}, AHORA), 'hoy no está disponible el clima');
});

test('caché solo de ayer: no se usa y se limpia en el siguiente guardado', () => {
  const m = crearMundo();
  m.ctx.obtenerClima(AHORA - DIA, 1);
  assert.deepEqual(Object.keys(cacheDe(m)), ['2026-12-01']);
  m.clima.falla = true;
  assert.equal(m.ctx.climaOrespaldo({}, AHORA), 'hoy no está disponible el clima');
  m.clima.falla = false;
  m.ctx.obtenerClima(AHORA, 1);
  assert.deepEqual(Object.keys(cacheDe(m)), ['2026-12-02']);
});

test('JSON corrupto en CLIMA_CACHE: no lanza y devuelve el respaldo', () => {
  const m = crearMundo({ propiedades: { CLIMA_CACHE: '{no es json' } });
  m.clima.falla = true;
  assert.equal(m.ctx.climaOrespaldo({}, AHORA), 'hoy no está disponible el clima');
  assert.equal(m.ctx.climaDeCache(AHORA), null);
  m.clima.falla = false;
  m.ctx.obtenerClima(AHORA, 1);
  assert.deepEqual(Object.keys(cacheDe(m)), ['2026-12-02']);
});

test('forzarFalloClima usa la caché si existe', () => {
  const m = crearMundo();
  assert.equal(m.ctx.climaOrespaldo({ forzarFalloClima: true }, AHORA), 'hoy no está disponible el clima');
  m.ctx.obtenerClima(AHORA, 1);
  assert.match(m.ctx.climaOrespaldo({ forzarFalloClima: true }, AHORA), /soleado/);
});

test('esperas de reintento 3000 y 8000 ms', () => {
  const m = crearMundo();
  const esperas = [];
  m.ctx.Utilities.sleep = (ms) => esperas.push(ms);
  m.clima.falla = true;
  m.ctx.climaOrespaldo({}, AHORA);
  assert.deepEqual(esperas, [3000, 8000]);
});

test('precargarClima no lanza aunque Open-Meteo falle', () => {
  const m = crearMundo();
  m.clima.falla = true;
  m.clima.codigoHttp = 429;
  assert.doesNotThrow(() => m.ctx.precargarClima());
  assert.equal(m.propiedades.CLIMA_CACHE, undefined);
});
