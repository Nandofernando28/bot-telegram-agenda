// Envío por Telegram. El token va en la URL: toda llamada pasa por peticionSegura.

var LIMITE_TEXTO_TELEGRAM = 4000;
var INTENTOS_TELEGRAM = 3;

function urlTelegram(metodo, token) {
  return 'https://api.telegram.org/bot' + token + '/' + metodo;
}

// Reintenta SOLO ante HTTP 429 o 5xx (no ante errores de red: podría duplicar el mensaje).
// intentosMax (opcional): por defecto INTENTOS_TELEGRAM; 1 = un solo intento, sin reintentos.
function llamarTelegram(metodo, opciones, etiqueta, token, intentosMax) {
  var resp = null;
  var maximo = typeof intentosMax === 'number' ? intentosMax : INTENTOS_TELEGRAM;
  for (var intento = 1; intento <= maximo; intento++) {
    try {
      resp = peticionSegura(urlTelegram(metodo, token), opciones, etiqueta);
      break;
    } catch (e) {
      var reintentable = e.codigoHttp === 429 || e.codigoHttp >= 500;
      if (!reintentable || intento === maximo) throw e;
      Utilities.sleep(2000 * intento);
    }
  }
  var json;
  try { json = JSON.parse(resp.getContentText('UTF-8')); } catch (e2) { throw new Error(etiqueta + ': respuesta ilegible'); }
  if (!json || json.ok !== true) throw new Error(etiqueta + ': Telegram no confirmó el envío');
  return json;
}

function enviarVoz(blob) {
  var p = leerPropiedades([PROP_TELEGRAM_TOKEN, PROP_TELEGRAM_CHAT_ID]);
  return llamarTelegram('sendVoice', {
    method: 'post',
    payload: { chat_id: p[PROP_TELEGRAM_CHAT_ID], voice: blob }
  }, 'Telegram sendVoice', p[PROP_TELEGRAM_TOKEN]);
}

// Texto plano, sin parse_mode, en fragmentos de hasta 4000 caracteres.
function enviarTexto(texto) {
  var p = leerPropiedades([PROP_TELEGRAM_TOKEN, PROP_TELEGRAM_CHAT_ID]);
  dividirTexto(texto, LIMITE_TEXTO_TELEGRAM, largoCaracteres).forEach(function (pieza) {
    llamarTelegram('sendMessage', {
      method: 'post',
      payload: { chat_id: p[PROP_TELEGRAM_CHAT_ID], text: pieza }
    }, 'Telegram sendMessage', p[PROP_TELEGRAM_TOKEN]);
  });
}

// Telegram guarda cada update 24 h, pero si pasa al menos una semana sin updates elige al azar el id del
// siguiente: un offset viejo podría quedar por encima de ese id y confirmaría (descartaría) comandos nuevos en
// silencio. Por eso un offset guardado hace más de 6 días (con margen sobre la semana) no se envía.
var MAX_EDAD_OFFSET_MS = 6 * 86400000;

// Offset guardado con formato válido (solo dígitos) o null.
function leerOffsetGuardado() {
  var guardado = PropertiesService.getScriptProperties().getProperty(PROP_TELEGRAM_OFFSET);
  var previo = guardado === null || guardado === undefined ? '' : String(guardado).trim();
  return /^\d{1,15}$/.test(previo) ? previo : null;
}

// Offset guardado que aún se puede enviar: formato válido y fecha de guardado presente, válida,
// no futura y de menos de 6 días. Si no, null (se pide sin offset).
function leerOffsetVigente(ahoraMs) {
  var previo = leerOffsetGuardado();
  if (previo === null) return null;
  var crudo = PropertiesService.getScriptProperties().getProperty(PROP_TELEGRAM_OFFSET_MS);
  var fecha = crudo === null || crudo === undefined ? '' : String(crudo).trim();
  if (!/^\d{1,15}$/.test(fecha)) return null;
  var edad = ahoraMs - Number(fecha);
  return edad >= 0 && edad <= MAX_EDAD_OFFSET_MS ? previo : null;
}

// update_id más alto de una lista de updates, o null si no hay ninguno válido.
function maximoUpdateId(updates) {
  var maximoId = null;
  updates.forEach(function (u) {
    if (u && typeof u.update_id === 'number' && isFinite(u.update_id) && (maximoId === null || u.update_id > maximoId)) maximoId = u.update_id;
  });
  return maximoId;
}

// Llama a getUpdates sin reintentos (enseguida hay otra revisión) y, si llegaron updates, guarda su
// update_id más alto junto con el instante (primero la fecha, después el offset). Devuelve la lista de updates.
// Si la llamada falla lanza y el offset no cambia.
function pedirUpdates(payload) {
  var token = leerPropiedades([PROP_TELEGRAM_TOKEN])[PROP_TELEGRAM_TOKEN];
  var json = llamarTelegram('getUpdates', { method: 'post', payload: payload }, 'Telegram getUpdates', token, 1);
  var updates = Array.isArray(json.result) ? json.result : [];
  var maximoId = maximoUpdateId(updates);
  if (maximoId !== null) {
    var props = PropertiesService.getScriptProperties();
    props.setProperty(PROP_TELEGRAM_OFFSET_MS, String(Date.now()));
    props.setProperty(PROP_TELEGRAM_OFFSET, String(maximoId));
  }
  return updates;
}

// Lee los mensajes nuevos (hasta 20). Guarda el update_id más alto ANTES de devolver, para que cada
// mensaje se procese como máximo una vez. Si la llamada falla lanza y el offset no avanza.
function leerMensajesNuevos() {
  // Como texto: Apps Script puede serializar los números de un formulario con decimales ("20.0").
  var payload = { timeout: '0', limit: '20', allowed_updates: '["message"]' };
  var previo = leerOffsetVigente(Date.now());
  if (previo !== null) payload.offset = String(Number(previo) + 1);
  return pedirUpdates(payload).map(function (u) { return u && u.message; }).filter(function (m) { return !!m; });
}

// Primera instalación: ignora los mensajes anteriores guardando el update_id del último.
// Si ya hay un offset con formato válido (aunque sea viejo) no hace nada, para no perder comandos pendientes. Nunca lanza.
// Con offset -1 la Bot API devuelve solo el último update y olvida los anteriores.
function descartarMensajesAnteriores() {
  try {
    if (leerOffsetGuardado() !== null) return;
    pedirUpdates({ offset: '-1', limit: '1', timeout: '0', allowed_updates: '["message"]' });
  } catch (e) {
    registrar('No se pudieron descartar los mensajes anteriores (' + recortarDetalle(e) + ')');
  }
}

// Utilidad de instalación: muestra los chat_id privados que han escrito al bot.
function obtenerChatId() {
  if (webhookActivo()) {
    throw new Error('El modo rápido (webhook) está activo y Telegram no permite leer mensajes así. Ejecuta primero desactivarWebhook, escríbele al bot y vuelve a ejecutar obtenerChatId.');
  }
  var token = leerPropiedades([PROP_TELEGRAM_TOKEN])[PROP_TELEGRAM_TOKEN];
  var json = llamarTelegram('getUpdates', { method: 'get' }, 'Telegram getUpdates', token);
  var vistos = {};
  var encontrados = 0;
  (json.result || []).forEach(function (u) {
    var chat = u.message && u.message.chat;
    if (!chat || chat.type !== 'private' || vistos[chat.id]) return;
    vistos[chat.id] = true;
    encontrados++;
    registrar('chat_id: ' + chat.id + ' (' + (chat.first_name || 'sin nombre') + ')');
  });
  if (encontrados === 0) {
    registrar('No hay mensajes. Escríbele algo al bot desde Telegram y vuelve a ejecutar obtenerChatId.');
  }
}
