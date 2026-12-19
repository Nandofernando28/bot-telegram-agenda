// Modo rápido OPCIONAL: Telegram entrega cada mensaje por webhook (doPost) en vez de esperar al sondeo.
// El secreto viaja en la consulta (?k=...) porque doPost no puede leer cabeceras. Con webhook activo
// getUpdates deja de funcionar (error 409), por eso activarWebhook/desactivarWebhook cambian también el disparador.
// Nunca se registra ni se muestra la dirección completa, el secreto ni el token.

var MARCADOR_WEBHOOK = 'BOTWEBHOOKOK';
var MAX_UPDATES_VISTOS = 50;
var MAX_SEGURO_ENTERO = 9007199254740991;
var PATRON_URL_WEBHOOK = /^https:\/\/script\.google\.com\/(a\/macros\/[^\/?#]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;

// true solo si el modo rápido está activado y hay secreto guardado.
function webhookActivo() {
  var props = PropertiesService.getScriptProperties();
  var activo = props.getProperty(PROP_WEBHOOK_ACTIVO);
  var secreto = props.getProperty(PROP_WEBHOOK_SECRETO);
  return String(activo) === '1' && secreto !== null && secreto !== undefined && String(secreto) !== '';
}

// Telegram exige 2xx y no sigue redirecciones: siempre HtmlService (ContentService responde con un 302).
function salidaWebhook(texto) {
  return HtmlService.createHtmlOutput(texto || '');
}

function esEnteroSeguro(n) {
  return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && Math.abs(n) <= MAX_SEGURO_ENTERO;
}

// Lista guardada de update_id vistos (vacía si no existe o está corrupta).
function leerUpdatesVistos(crudo) {
  if (crudo === null || crudo === undefined) return [];
  try {
    var lista = JSON.parse(crudo);
    return Array.isArray(lista) ? lista.filter(esEnteroSeguro) : [];
  } catch (e) {
    return [];
  }
}

// true si el update ya se había atendido; si no, lo anota (últimos 50). El candado se suelta ANTES de procesar.
// Si no hay candado o falla la propiedad se registra y se procesa igual (mejor un duplicado que perder el comando).
function esUpdateRepetido(updateId) {
  var lock = LockService.getUserLock();
  var tomado = false;
  try {
    tomado = lock.tryLock(10000);
  } catch (e) {
    tomado = false;
  }
  if (!tomado) {
    registrar('Webhook: no se obtuvo el candado de duplicados; se procesa igual.');
    return false;
  }
  try {
    var props = PropertiesService.getScriptProperties();
    var vistos = leerUpdatesVistos(props.getProperty(PROP_WEBHOOK_VISTOS));
    if (vistos.indexOf(updateId) !== -1) return true;
    vistos.push(updateId);
    props.setProperty(PROP_WEBHOOK_VISTOS, JSON.stringify(vistos.slice(-MAX_UPDATES_VISTOS)));
    return false;
  } catch (e2) {
    registrar('Webhook: no se pudo guardar el update visto (' + recortarDetalle(e2) + ')');
    return false;
  } finally {
    try { lock.releaseLock(); } catch (e3) { registrar('Webhook: no se pudo liberar el candado'); }
  }
}

// Lógica de doPost. Devuelve el texto de respuesta ('' casi siempre). Puede lanzar: doPost lo captura.
function atenderWebhook(e, inicioMs) {
  var props = PropertiesService.getScriptProperties();
  var secreto = props.getProperty(PROP_WEBHOOK_SECRETO);
  var clave = e && e.parameter ? e.parameter.k : undefined;
  if (secreto === null || secreto === undefined || String(secreto) === '' || typeof clave !== 'string' || clave !== String(secreto)) {
    registrar('Webhook: petición rechazada.');
    return '';
  }
  var cuerpo;
  try {
    cuerpo = JSON.parse(e.postData.contents);
  } catch (e1) {
    registrar('Webhook: cuerpo ilegible.');
    return '';
  }
  if (!cuerpo || typeof cuerpo !== 'object') return '';
  if (cuerpo.prueba === true) return MARCADOR_WEBHOOK;
  if (!webhookActivo()) return '';

  var msg = cuerpo.message;
  var chatId = leerPropiedades([PROP_TELEGRAM_CHAT_ID])[PROP_TELEGRAM_CHAT_ID];
  if (!esMensajeDelDueno(msg, chatId)) {
    registrar('Webhook: mensaje de otro chat ignorado');
    return '';
  }
  if (!esEnteroSeguro(cuerpo.update_id)) {
    registrar('Webhook: update sin identificador válido ignorado.');
    return '';
  }
  if (esUpdateRepetido(cuerpo.update_id)) {
    registrar('Webhook: update repetido ignorado.');
    return '';
  }
  var ctx = { chatId: chatId, envios: {}, avisoNoEntendido: false };
  try {
    procesarMensaje(msg, ctx);
  } catch (e2) {
    registrar('Comandos: error al procesar un mensaje (' + recortarDetalle(e2) + ')');
  }
  atenderPedidosDeEnvio(ctx, inicioMs);
  return '';
}

// Punto de entrada del webhook. Nunca lanza y siempre devuelve un HtmlOutput.
function doPost(e) {
  var inicioMs = Date.now();
  var texto = '';
  try {
    texto = atenderWebhook(e, inicioMs);
  } catch (err) {
    registrar('Webhook: error inesperado (' + recortarDetalle(err) + ')');
  }
  return salidaWebhook(texto);
}

// ---------- Activación y desactivación ----------

function restaurarSecretoWebhook(anterior) {
  var props = PropertiesService.getScriptProperties();
  if (anterior === null || anterior === undefined) props.deleteProperty(PROP_WEBHOOK_SECRETO);
  else props.setProperty(PROP_WEBHOOK_SECRETO, anterior);
}

function nuevoSecretoWebhook() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

var AYUDA_IMPLEMENTACION = 'Implementa el proyecto como aplicación web (Implementar > Nueva implementación) con «Ejecutar como: Yo» ' +
  'y acceso «Cualquier usuario» (sin exigir cuenta de Google), y copia la dirección que termina en /exec. ' +
  'Si cambiaste el código, publica una versión nueva (Implementar > Gestionar implementaciones > Editar > Nueva versión).';

// Prueba que la aplicación web responde a una petición firmada (POST con redirecciones desactivadas, como Telegram).
function autopruebaWebhook(urlConClave) {
  var resp;
  try {
    resp = peticionSegura(urlConClave, {
      method: 'post',
      contentType: 'application/json',
      payload: '{"prueba":true}',
      followRedirects: false
    }, 'Autoprueba del webhook');
  } catch (e) {
    throw new Error('La autoprueba del webhook falló (' + recortarDetalle(e) + '). ' + AYUDA_IMPLEMENTACION);
  }
  var texto = '';
  try { texto = String(resp.getContentText('UTF-8')); } catch (e2) { texto = ''; }
  if (texto.indexOf(MARCADOR_WEBHOOK) === -1) {
    throw new Error('La dirección respondió, pero no con la versión actual del código. Publica una versión nueva (Implementar > Gestionar implementaciones > Editar > Nueva versión). ' + AYUDA_IMPLEMENTACION);
  }
}

// Activa el modo rápido. Requiere TELEGRAM_TOKEN, TELEGRAM_CHAT_ID y WEBHOOK_URL (dirección /exec).
function activarWebhook() {
  var p = leerPropiedades([PROP_TELEGRAM_TOKEN, PROP_TELEGRAM_CHAT_ID, PROP_WEBHOOK_URL]);
  var url = p[PROP_WEBHOOK_URL].trim();
  if (/\/dev$/.test(url)) {
    throw new Error('WEBHOOK_URL termina en /dev (versión de prueba). Usa la dirección de la implementación, que termina en /exec.');
  }
  if (!PATRON_URL_WEBHOOK.test(url)) {
    throw new Error('WEBHOOK_URL no es válida. Debe ser la dirección de la aplicación web, que empieza por https://script.google.com/ y termina en /exec.');
  }
  var props = PropertiesService.getScriptProperties();
  var anterior = props.getProperty(PROP_WEBHOOK_SECRETO);
  var secreto = nuevoSecretoWebhook();
  var urlConClave = url + '?k=' + secreto;
  props.setProperty(PROP_WEBHOOK_SECRETO, secreto);
  try {
    autopruebaWebhook(urlConClave);
    llamarTelegram('setWebhook', {
      method: 'post',
      payload: { url: urlConClave, allowed_updates: '["message"]', max_connections: '1' }
    }, 'Telegram setWebhook', p[PROP_TELEGRAM_TOKEN], 1);
  } catch (e) {
    try { restaurarSecretoWebhook(anterior); } catch (e2) { registrar('Webhook: no se pudo restaurar el secreto anterior'); }
    registrar('Webhook: no se pudo activar (' + recortarDetalle(e) + ')');
    throw e;
  }
  props.setProperty(PROP_WEBHOOK_ACTIVO, '1');
  props.deleteProperty(PROP_TELEGRAM_OFFSET_MS); // no usar un offset viejo al volver al sondeo
  props.deleteProperty(PROP_TELEGRAM_OFFSET);
  try {
    recrearDisparadorComandos();
  } catch (e3) {
    registrar('Webhook: no se pudo recrear el disparador de comandos (' + recortarDetalle(e3) + ')');
  }
  registrar('Modo rápido (webhook) activado.');
  try {
    enviarTexto('Modo rápido activado. Escribe /estado para probarlo.');
  } catch (e4) {
    registrar('Webhook: no se pudo enviar el aviso de activación (' + recortarDetalle(e4) + ')');
  }
}

// Desactiva el modo rápido y vuelve al sondeo. Solo cambia el estado local si Telegram confirma.
function desactivarWebhook() {
  var token = leerPropiedades([PROP_TELEGRAM_TOKEN])[PROP_TELEGRAM_TOKEN];
  llamarTelegram('deleteWebhook', { method: 'post', payload: { drop_pending_updates: 'false' } }, 'Telegram deleteWebhook', token, 1);
  var props = PropertiesService.getScriptProperties();
  [PROP_WEBHOOK_ACTIVO, PROP_WEBHOOK_SECRETO, PROP_WEBHOOK_VISTOS, PROP_TELEGRAM_OFFSET_MS, PROP_TELEGRAM_OFFSET].forEach(function (n) {
    props.deleteProperty(n);
  });
  try {
    recrearDisparadorComandos();
  } catch (e) {
    registrar('Webhook: no se pudo recrear el disparador de comandos (' + recortarDetalle(e) + ')');
  }
  registrar('Modo rápido (webhook) desactivado: vuelve la revisión periódica. WEBHOOK_URL se conserva.');
}

// ---------- Diagnóstico ----------

// Quita del texto el secreto, el token, la dirección configurada y cualquier dirección o clave ?k=.
function redactarWebhook(texto, secretos) {
  var t = String(texto);
  secretos.forEach(function (s) {
    if (s) t = t.split(String(s)).join('[oculto]');
  });
  return t.replace(/https?:\/\/\S+/g, '[dirección]').replace(/([?&]k=)[^\s&]+/g, '$1[oculto]');
}

function textoFechaLocal(segundos) {
  var p = partesLocales(segundos * 1000);
  return p.anio + '-' + dosDigitos(p.mes) + '-' + dosDigitos(p.dia) + ' ' + dosDigitos(p.hora) + ':' + dosDigitos(p.min);
}

// Registra el estado del webhook sin mostrar la dirección completa ni el secreto.
function verWebhook() {
  var props = PropertiesService.getScriptProperties();
  var token = leerPropiedades([PROP_TELEGRAM_TOKEN])[PROP_TELEGRAM_TOKEN];
  var json = llamarTelegram('getWebhookInfo', { method: 'post', payload: {} }, 'Telegram getWebhookInfo', token, 1);
  var info = json.result && typeof json.result === 'object' ? json.result : {};
  var configurada = String(props.getProperty(PROP_WEBHOOK_URL) || '').trim();
  var registrada = typeof info.url === 'string' ? info.url : '';
  registrar('Webhook en el bot: ' + (webhookActivo() ? 'activo' : 'no activo') + '; en Telegram: ' + (registrada !== '' ? 'registrado' : 'sin webhook') + '.');
  registrar('Mensajes pendientes: ' + (typeof info.pending_update_count === 'number' ? info.pending_update_count : 'desconocido'));
  if (registrada !== '') {
    registrar('La dirección ' + (configurada !== '' && registrada.split('?')[0] === configurada ? 'coincide' : 'no coincide') + ' con WEBHOOK_URL.');
  }
  if (info.last_error_message) {
    var fecha = typeof info.last_error_date === 'number' ? textoFechaLocal(info.last_error_date) : 'fecha desconocida';
    var detalle = redactarWebhook(info.last_error_message, [props.getProperty(PROP_WEBHOOK_SECRETO), token, configurada]);
    registrar('Último error (' + fecha + '): ' + detalle.replace(/\s+/g, ' ').substring(0, 120));
  } else {
    registrar('Sin errores registrados por Telegram.');
  }
}
