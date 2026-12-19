'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearMundo, local } = require('./mundo');

const AHORA = local(2026, 12, 2, 5, 30);
const HOY = '2026-12-02';
const URL_EXEC = 'https://script.google.com/macros/s/AKfycbxEJEMPLO_123-abc/exec';
const TOKEN = 'TOKEN_SECRETO_123';
const GENERICO = 'No pude completar ese comando. Inténtalo de nuevo más tarde.';

function mundoWh(config = {}) {
  const m = crearMundo(Object.assign({}, config, { propiedades: Object.assign({ WEBHOOK_URL: URL_EXEC }, config.propiedades || {}) }));
  const reloj = { ms: AHORA };
  m.ctx.Date = class extends Date {
    constructor(...a) { if (a.length === 0) super(reloj.ms); else super(...a); }
    static now() { return reloj.ms; }
  };
  m.reloj = reloj;
  return m;
}

// Mundo con el modo rápido ya activado (registros y envíos de la activación descartados).
function mundoActivo(config) {
  const m = mundoWh(config);
  m.ctx.activarWebhook();
  m.logs.length = 0;
  m.envios.length = 0;
  m.peticiones.length = 0;
  return m;
}

const secreto = (m) => m.propiedades.WEBHOOK_SECRETO;
const voces = (m) => m.envios.filter((e) => e.metodo === 'sendVoice');
const porHandler = (m, h) => m.triggers.filter((t) => t.getHandlerFunction() === h);
const getUpdates = (m) => m.peticiones.filter((p) => p.url.endsWith('/getUpdates'));
const salidaTexto = (s) => s.getContent();

// Verifica que nada sensible aparezca en registros, mensajes enviados ni texto dado.
function sinSecretos(m, extra = []) {
  const prohibidos = [TOKEN, URL_EXEC, 'AKfycbxEJEMPLO'].concat(secreto(m) ? [secreto(m)] : [], extra);
  const texto = JSON.stringify([m.logs, m.respuestas()]);
  for (const p of prohibidos) assert.ok(!texto.includes(p), 'aparece ' + p.slice(0, 12));
}

// ---------- doPost: seguridad ----------

test('doPost: clave ausente, errónea o vacía devuelve salida vacía sin procesar', () => {
  const m = mundoActivo();
  const upd = m.updateMensaje('/estado');
  for (const opts of [{ sinK: true }, { k: 'otra' }, { k: '' }]) {
    const s = m.post(upd, opts);
    assert.equal(s.esHtml, true);
    assert.equal(salidaTexto(s), '');
  }
  assert.deepEqual(m.respuestas(), []);
  sinSecretos(m);
});

test('doPost: sin secreto guardado no acepta ni clave vacía ni cualquier clave, ni siquiera la prueba', () => {
  const m = mundoWh();
  for (const opts of [{ k: '' }, { k: 'algo' }, { sinK: true }]) {
    assert.equal(salidaTexto(m.post({ prueba: true }, opts)), '');
  }
  assert.deepEqual(m.respuestas(), []);
});

test('doPost: evento indefinido o sin postData no lanza y devuelve HtmlOutput', () => {
  const m = mundoActivo();
  assert.equal(salidaTexto(m.post({}, { indefinido: true })), '');
  assert.equal(m.ctx.doPost({ parameter: { k: secreto(m) } }).esHtml, true);
  assert.equal(m.ctx.doPost({}).esHtml, true);
});

test('doPost: cuerpo ilegible devuelve salida vacía', () => {
  const m = mundoActivo();
  assert.equal(salidaTexto(m.post(null, { contenido: '{no es json' })), '');
  assert.equal(salidaTexto(m.post(null, { contenido: 'null' })), '');
  assert.deepEqual(m.respuestas(), []);
});

test('doPost: la prueba devuelve el marcador aunque WEBHOOK_ACTIVO no exista', () => {
  const m = mundoWh({ propiedades: { WEBHOOK_SECRETO: 'abc' } });
  assert.equal(salidaTexto(m.post({ prueba: true })), 'BOTWEBHOOKOK');
  assert.deepEqual(m.respuestas(), []);
});

test('doPost: con webhook desactivado no procesa mensajes', () => {
  const m = mundoWh({ propiedades: { WEBHOOK_SECRETO: 'abc' } });
  assert.equal(salidaTexto(m.post(m.updateMensaje('/estado'))), '');
  assert.deepEqual(m.respuestas(), []);
});

test('doPost: mensajes de otro chat o de un grupo se ignoran y no llenan WEBHOOK_VISTOS', () => {
  const m = mundoActivo();
  m.post(m.updateMensaje('/estado', { chatId: 555 }));
  m.post(m.updateMensaje('/estado', { chatId: -100, tipo: 'group' }));
  m.post(m.updateMensaje('/estado', { chatId: 999, fromId: 555 }));
  m.post({ update_id: 77, edited_message: { text: '/estado' } });
  assert.deepEqual(m.respuestas(), []);
  assert.equal(m.propiedades.WEBHOOK_VISTOS, undefined);
});

// ---------- doPost: procesamiento ----------

test('doPost: /estado, /nombre y /hora se atienden con la misma lógica del sondeo', () => {
  const m = mundoActivo();
  m.post(m.updateMensaje('/estado'));
  m.post(m.updateMensaje('/nombre Ana'));
  m.post(m.updateMensaje('/hora 6:30'));
  const r = m.respuestas();
  assert.equal(r.length, 3);
  assert.ok(r[0].includes('Respuesta a comandos: modo rápido'));
  assert.equal(r[1], 'Listo. Te llamaré Ana.');
  assert.ok(r[2].startsWith('Listo. El audio llegará cada día hacia las 6:30'));
  assert.equal(m.propiedades.CFG_NOMBRE, 'Ana');
  assert.equal(porHandler(m, 'enviarAudiosDiarios').length, 1);
  assert.equal(m.candadosAnidados, undefined);
  sinSecretos(m);
});

test('doPost: un comando que falla responde el mensaje genérico y no lanza', () => {
  const m = mundoActivo();
  m.rutas.personalizada = (url) => (url.includes('geocoding') ? new Error('red caída') : undefined);
  const s = m.post(m.updateMensaje('/ciudad Cuenca'));
  assert.equal(salidaTexto(s), '');
  assert.deepEqual(m.respuestas(), [GENERICO]);
});

test('doPost: duplicado (reintento de Telegram) se atiende una sola vez', () => {
  const m = mundoActivo();
  const upd = m.updateMensaje('/nombre Ana');
  m.post(upd);
  m.post(upd);
  m.post(JSON.parse(JSON.stringify(upd)));
  assert.equal(m.respuestas().length, 1);
  assert.deepEqual(JSON.parse(m.propiedades.WEBHOOK_VISTOS), [upd.update_id]);
});

test('doPost: ids no monótonos (tras una semana Telegram elige ids al azar) se atienden todos', () => {
  const m = mundoActivo();
  m.post(m.updateMensaje('/estado', { updateId: 900000 }));
  m.post(m.updateMensaje('/estado', { updateId: 12 }));
  m.post(m.updateMensaje('/estado', { updateId: 500000 }));
  assert.equal(m.respuestas().length, 3);
  m.post(m.updateMensaje('/estado', { updateId: 12 }));
  assert.equal(m.respuestas().length, 3);
});

test('doPost: update_id no entero seguro se descarta', () => {
  const m = mundoActivo();
  for (const id of [undefined, '5', 1.5, 2 ** 60, null]) {
    const u = m.updateMensaje('/estado');
    u.update_id = id;
    m.post(u);
  }
  assert.deepEqual(m.respuestas(), []);
});

test('doPost: WEBHOOK_VISTOS corrupto cuenta como lista vacía', () => {
  const m = mundoActivo();
  m.propiedades.WEBHOOK_VISTOS = '{corrupto';
  m.post(m.updateMensaje('/estado', { updateId: 5 }));
  assert.equal(m.respuestas().length, 1);
  assert.deepEqual(JSON.parse(m.propiedades.WEBHOOK_VISTOS), [5]);
  m.propiedades.WEBHOOK_VISTOS = '{"a":1}';
  m.post(m.updateMensaje('/estado', { updateId: 6 }));
  assert.deepEqual(JSON.parse(m.propiedades.WEBHOOK_VISTOS), [6]);
});

test('doPost: la lista de vistos se recorta a los últimos 50', () => {
  const m = mundoActivo();
  for (let i = 1; i <= 60; i++) m.post(m.updateMensaje('/nombre N' + i, { updateId: 1000 + i }));
  const vistos = JSON.parse(m.propiedades.WEBHOOK_VISTOS);
  assert.equal(vistos.length, 50);
  assert.equal(vistos[0], 1011);
  assert.equal(vistos[49], 1060);
});

test('doPost: candado de usuario ocupado o propiedad que falla: se registra y se procesa igual', () => {
  const m = mundoActivo();
  m.lockUsuarioLibre = false;
  m.post(m.updateMensaje('/nombre Ana'));
  assert.equal(m.propiedades.CFG_NOMBRE, 'Ana');
  assert.ok(m.logs.some((l) => l.includes('candado de duplicados')));
  m.lockUsuarioLibre = true;
  const original = m.propiedades.WEBHOOK_VISTOS;
  m.ctx.PropertiesService.getScriptProperties().setProperty = () => { throw new Error('fallo simulado'); };
  m.post(m.updateMensaje('/estado'));
  assert.equal(m.respuestas().length, 2);
  assert.equal(m.propiedades.WEBHOOK_VISTOS, original);
  sinSecretos(m);
});

test('doPost: /hoy genera un solo audio aunque Telegram reintente mientras se genera', () => {
  const m = mundoActivo();
  const upd = m.updateMensaje('/hoy');
  let reintentos = 0;
  m.rutas.personalizada = (url) => {
    if (url.includes('voicerss') && reintentos === 0) {
      reintentos++;
      assert.equal(salidaTexto(m.post(upd)), ''); // reintento durante la generación
    }
    return undefined;
  };
  m.post(upd);
  assert.equal(reintentos, 1);
  assert.equal(voces(m).length, 1);
  assert.equal(m.respuestas().filter((t) => t === 'Preparando tu audio…').length, 1);
  assert.equal(m.candadosAnidados, undefined);
  assert.equal(m.lockTomadoPor, null);
});

test('doPost: /hoy con el candado de envíos ocupado avisa sin lanzar', () => {
  const m = mundoActivo();
  m.lockLibre = false;
  m.post(m.updateMensaje('/hoy'));
  assert.ok(m.respuestas().includes('Estoy ocupado con otro envío. Inténtalo en unos minutos.'));
  assert.equal(voces(m).length, 0);
});

// ---------- activarWebhook ----------

test('activarWebhook: activa, registra el webhook con la clave y recrea el disparador', () => {
  const m = mundoWh({ propiedades: { TELEGRAM_OFFSET: '50', TELEGRAM_OFFSET_MS: String(AHORA) } });
  m.triggers.push({ getHandlerFunction: () => 'revisarComandos', cfg: { minutos: 1 } });
  m.ctx.activarWebhook();
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, '1');
  assert.match(secreto(m), /^[0-9a-f]{64}$/);
  const set = m.webhook.solicitudes[0].payload;
  assert.equal(set.url, URL_EXEC + '?k=' + secreto(m));
  assert.equal(set.allowed_updates, '["message"]');
  assert.equal(set.max_connections, '1');
  assert.equal(m.propiedades.TELEGRAM_OFFSET, undefined);
  assert.equal(m.propiedades.TELEGRAM_OFFSET_MS, undefined);
  const t = porHandler(m, 'revisarComandos');
  assert.equal(t.length, 1);
  assert.equal(t[0].cfg.minutos, 5);
  assert.deepEqual(m.respuestas(), ['Modo rápido activado. Escribe /estado para probarlo.']);
  // la autoprueba usó POST JSON sin seguir redirecciones
  const prueba = m.web.solicitudes[0].op;
  assert.equal(prueba.method, 'post');
  assert.equal(prueba.contentType, 'application/json');
  assert.equal(prueba.followRedirects, false);
  assert.equal(prueba.payload, '{"prueba":true}');
  sinSecretos(m);
});

test('activarWebhook: URL inválida o /dev se rechaza sin tocar nada', () => {
  for (const url of ['http://script.google.com/macros/s/AKfy/exec', 'https://ejemplo.com/macros/s/AKfy/exec', 'https://script.google.com/macros/s/AKfy/exec?x=1', 'https://script.google.com/macros/s/AKfy/']) {
    const m = mundoWh({ propiedades: { WEBHOOK_URL: url } });
    assert.throws(() => m.ctx.activarWebhook(), /WEBHOOK_URL no es válida/);
    assert.equal(secreto(m), undefined);
    assert.equal((m.web.solicitudes || []).length, 0);
  }
  const dev = mundoWh({ propiedades: { WEBHOOK_URL: 'https://script.google.com/macros/s/AKfy/dev' } });
  assert.throws(() => dev.ctx.activarWebhook(), /termina en \/dev/);
  const falta = crearMundo();
  assert.throws(() => falta.ctx.activarWebhook(), /WEBHOOK_URL/);
});

test('activarWebhook: acepta direcciones de cuentas Workspace (/a/macros/dominio/)', () => {
  const m = mundoWh({ propiedades: { WEBHOOK_URL: '  https://script.google.com/a/macros/ejemplo.edu/s/AKfy_1-x/exec  ' } });
  m.ctx.activarWebhook();
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, '1');
});

test('activarWebhook: autoprueba con redirección 302 falla, restaura y explica cómo desplegar', () => {
  const m = mundoWh();
  m.web.modo = '302';
  assert.throws(() => m.ctx.activarWebhook(), (e) => {
    assert.match(e.message, /aplicación web/);
    assert.match(e.message, /Yo/);
    assert.match(e.message, /Cualquier usuario/);
    assert.match(e.message, /versión nueva/);
    assert.ok(!e.message.includes(URL_EXEC));
    return true;
  });
  assert.equal(secreto(m), undefined);
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, undefined);
  assert.equal(m.webhook.solicitudes.length, 0);
  sinSecretos(m);
});

test('activarWebhook: respuesta 2xx sin el marcador se trata como fallo y menciona la versión nueva', () => {
  const m = mundoWh({ propiedades: { WEBHOOK_SECRETO: 'previo', WEBHOOK_ACTIVO: '1' } });
  m.web.modo = 'sinMarcador';
  assert.throws(() => m.ctx.activarWebhook(), /Publica una versión nueva/);
  assert.equal(secreto(m), 'previo');
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, '1');
  assert.equal(m.webhook.solicitudes.length, 0);
});

test('activarWebhook: error de red en la autoprueba restaura y no filtra la dirección', () => {
  const m = mundoWh();
  m.web.modo = 'caida';
  assert.throws(() => m.ctx.activarWebhook(), (e) => !e.message.includes('AKfycbx') && /autoprueba/.test(e.message));
  assert.equal(secreto(m), undefined);
  sinSecretos(m);
});

test('activarWebhook: setWebhook fallido sin webhook previo borra el secreto y no activa', () => {
  const m = mundoWh();
  m.webhook.fallaSet = true;
  assert.throws(() => m.ctx.activarWebhook(), (e) => {
    assert.ok(!e.message.includes(TOKEN));
    assert.ok(!e.message.includes('AKfycbx'));
    return true;
  });
  assert.equal(secreto(m), undefined);
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, undefined);
  assert.equal(porHandler(m, 'revisarComandos').length, 0);
  sinSecretos(m);
});

test('activarWebhook: setWebhook fallido con webhook previo conserva el secreto anterior y sigue funcionando', () => {
  const m = mundoActivo();
  const previo = secreto(m);
  m.webhook.fallaSet = true;
  assert.throws(() => m.ctx.activarWebhook());
  assert.equal(secreto(m), previo);
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, '1');
  m.post(m.updateMensaje('/nombre Ana'));
  assert.equal(m.propiedades.CFG_NOMBRE, 'Ana');
  sinSecretos(m);
});

test('activarWebhook: reactivar cambia el secreto y el anterior deja de valer', () => {
  const m = mundoActivo();
  const previo = secreto(m);
  m.ctx.activarWebhook();
  assert.notEqual(secreto(m), previo);
  m.post(m.updateMensaje('/nombre Ana'), { k: previo });
  assert.equal(m.propiedades.CFG_NOMBRE, 'Alex');
});

test('activarWebhook: si falla el disparador o el aviso, queda activo y solo se registra', () => {
  const m = mundoWh();
  m.fallaTrigger = 'revisarComandos';
  m.telegram.fallaTexto = 5;
  m.ctx.activarWebhook();
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, '1');
  assert.ok(m.logs.some((l) => l.includes('no se pudo recrear el disparador de comandos')));
  assert.ok(m.logs.some((l) => l.includes('aviso de activación')));
  sinSecretos(m);
});

// ---------- desactivarWebhook y vuelta al sondeo ----------

test('desactivarWebhook: borra el estado, conserva WEBHOOK_URL y vuelve a revisar cada minuto', () => {
  const m = mundoActivo();
  m.post(m.updateMensaje('/estado'));
  m.ctx.desactivarWebhook();
  assert.equal(m.webhook.url, '');
  assert.equal(m.webhook.solicitudes.at(-1).metodo, 'deleteWebhook');
  assert.notEqual(m.webhook.solicitudes.at(-1).payload.drop_pending_updates, 'true');
  for (const p of ['WEBHOOK_ACTIVO', 'WEBHOOK_SECRETO', 'WEBHOOK_VISTOS', 'TELEGRAM_OFFSET', 'TELEGRAM_OFFSET_MS']) assert.equal(m.propiedades[p], undefined, p);
  assert.equal(m.propiedades.WEBHOOK_URL, URL_EXEC);
  assert.equal(porHandler(m, 'revisarComandos')[0].cfg.minutos, 1);
  sinSecretos(m);
});

test('desactivarWebhook: si deleteWebhook falla no cambia nada', () => {
  const m = mundoActivo();
  m.webhook.fallaDelete = true;
  assert.throws(() => m.ctx.desactivarWebhook());
  assert.equal(m.propiedades.WEBHOOK_ACTIVO, '1');
  assert.ok(secreto(m));
  assert.equal(porHandler(m, 'revisarComandos')[0].cfg.minutos, 5);
});

test('desactivar y volver al sondeo: el primer comando pendiente con un id menor no se pierde', () => {
  const m = mundoActivo();
  m.post(m.updateMensaje('/estado', { updateId: 90000 })); // id alto del webhook
  m.ctx.desactivarWebhook();
  m.mensaje('/nombre Beto', { updateId: 100 }); // lo escribió el dueño y Telegram lo guardó con un id menor
  m.ctx.revisarComandos();
  assert.ok(m.respuestas().includes('Listo. Te llamaré Beto.'));
  assert.equal(m.propiedades.CFG_NOMBRE, 'Beto');
});

// ---------- revisarComandos y disparadores ----------

test('revisarComandos con webhook: no llama a getUpdates ni toma el candado, pero atiende el envío pendiente', () => {
  const m = mundoActivo({ propiedades: { ENVIO_PENDIENTE: HOY } });
  m.mensaje('/nombre Zoe'); // en la cola de getUpdates: no debe leerse
  m.ctx.revisarComandos();
  assert.equal(getUpdates(m).length, 0);
  assert.equal(m.propiedades.CFG_NOMBRE, 'Alex');
  assert.equal(voces(m).length, 1);
  assert.equal(m.propiedades.ENVIO_PENDIENTE, undefined);
  assert.equal(m.propiedades.ENVIADO_dia, HOY);
});

test('revisarComandos con webhook: sigue lanzando al final el error del envío pendiente', () => {
  const m = mundoActivo({ propiedades: { ENVIO_PENDIENTE: HOY } });
  m.telegram.fallaVoz = 9;
  m.telegram.fallaTexto = 9;
  assert.throws(() => m.ctx.revisarComandos(), /Fallaron envíos del bot/);
  assert.equal(getUpdates(m).length, 0);
});

test('revisarComandos con webhook y candado de script ocupado no falla ni consulta getUpdates', () => {
  const m = mundoActivo();
  m.lockLibre = false;
  m.ctx.revisarComandos();
  assert.equal(getUpdates(m).length, 0);
});

test('crearDisparador: con webhook no descarta mensajes anteriores y revisa cada 5 min; sin webhook, cada 1 min', () => {
  const a = mundoActivo();
  a.triggers.length = 0;
  a.ctx.crearDisparador();
  assert.equal(getUpdates(a).length, 0);
  assert.equal(porHandler(a, 'revisarComandos')[0].cfg.minutos, 5);
  const b = mundoWh();
  b.ctx.crearDisparador();
  assert.equal(getUpdates(b).length, 1);
  assert.equal(porHandler(b, 'revisarComandos')[0].cfg.minutos, 1);
});

// ---------- textos ----------

test('/ayuda y /estado dependen del modo', () => {
  const s = mundoWh();
  s.mensaje('/ayuda');
  s.mensaje('/estado');
  s.ctx.revisarComandos();
  const [ayudaS, estadoS] = s.respuestas();
  assert.ok(ayudaS.endsWith('Puedo tardar uno o dos minutos en responder.'));
  assert.ok(estadoS.includes('Respuesta a comandos: revisión cada 1 min'));
  const w = mundoActivo();
  w.post(w.updateMensaje('/ayuda'));
  w.post(w.updateMensaje('/estado'));
  const [ayudaW, estadoW] = w.respuestas();
  assert.ok(ayudaW.endsWith('Respondo en unos segundos; los audios tardan un poco más.'));
  assert.ok(!ayudaW.includes('uno o dos minutos'));
  assert.ok(estadoW.includes('Respuesta a comandos: modo rápido'));
});

test('obtenerChatId con webhook activo pide ejecutar desactivarWebhook primero', () => {
  const m = mundoActivo();
  assert.throws(() => m.ctx.obtenerChatId(), /desactivarWebhook/);
  assert.equal(getUpdates(m).length, 0);
});

// ---------- verWebhook ----------

test('verWebhook: resume el estado sin mostrar la URL ni el secreto, y redacta el último error', () => {
  const m = mundoActivo();
  m.webhook.pendientes = 3;
  m.webhook.info = {
    last_error_date: Math.floor(AHORA / 1000),
    last_error_message: 'Wrong response from the webhook: 302 ' + URL_EXEC + '?k=' + secreto(m) + ' ' + secreto(m)
  };
  m.ctx.verWebhook();
  const t = m.logs.join('\n');
  assert.ok(t.includes('activo'));
  assert.ok(t.includes('Mensajes pendientes: 3'));
  assert.ok(t.includes('coincide con WEBHOOK_URL'));
  assert.ok(!t.includes('no coincide'));
  assert.ok(t.includes('2026-12-02 05:30'));
  assert.ok(t.includes('Wrong response from the webhook: 302'));
  sinSecretos(m);
});

test('verWebhook: dirección distinta, sin errores y sin webhook', () => {
  const m = mundoActivo();
  m.propiedades.WEBHOOK_URL = 'https://script.google.com/macros/s/OTRA/exec';
  m.ctx.verWebhook();
  assert.ok(m.logs.some((l) => l.includes('no coincide con WEBHOOK_URL')));
  assert.ok(m.logs.some((l) => l.includes('Sin errores')));
  const v = mundoWh();
  v.ctx.verWebhook();
  assert.ok(v.logs.some((l) => l.includes('no activo') && l.includes('sin webhook')));
});

test('ni el secreto, ni la URL con clave, ni el token aparecen en registros, errores o mensajes', () => {
  const m = mundoWh();
  const errores = [];
  const intenta = (f) => { try { f(); } catch (e) { errores.push(e.message); } };
  m.web.modo = '302';
  intenta(() => m.ctx.activarWebhook());
  m.web.modo = 'ok';
  m.webhook.fallaSet = true;
  intenta(() => m.ctx.activarWebhook());
  m.webhook.fallaSet = false;
  m.ctx.activarWebhook();
  m.post(m.updateMensaje('/ayuda'));
  m.post(m.updateMensaje('/estado'));
  m.post(null, { contenido: 'basura ' + secreto(m) });
  m.post(m.updateMensaje('/estado'), { k: 'mala' });
  m.ctx.verWebhook();
  m.webhook.fallaDelete = true;
  intenta(() => m.ctx.desactivarWebhook());
  const prohibidos = [TOKEN, URL_EXEC, 'AKfycbxEJEMPLO', secreto(m)];
  const todo = JSON.stringify([m.logs, m.respuestas(), errores]);
  for (const p of prohibidos) assert.ok(!todo.includes(p), p.slice(0, 10));
});
