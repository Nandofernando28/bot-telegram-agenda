// Configuración general del bot. Los secretos viven SOLO en las propiedades del script.

// Ajustes personales: viven en las propiedades del script (CFG_*). Estos son los valores por defecto.
// despedidaDia vacía = usar la despedida automática.
var CONFIG_DEFECTO = {
  nombre: '',
  ciudad: 'Guayaquil',
  latitud: -2.1894,
  longitud: -79.8891,
  zona: 'America/Guayaquil',
  hora: 5,
  minuto: 30,
  despedidaDia: '',
  despedidaSemana: 'Que tengas una gran semana. Enseguida te cuento tu día.'
};
var PROPIEDADES_AJUSTES = {
  nombre: 'CFG_NOMBRE',
  ciudad: 'CFG_CIUDAD',
  latitud: 'CFG_LATITUD',
  longitud: 'CFG_LONGITUD',
  zona: 'CFG_ZONA',
  hora: 'CFG_HORA',
  minuto: 'CFG_MINUTO',
  despedidaDia: 'CFG_DESPEDIDA_DIA',
  despedidaSemana: 'CFG_DESPEDIDA_SEMANA'
};
// Grupos que se aplican completos o no se aplican.
var GRUPOS_AJUSTES = [
  { nombre: 'ubicación', claves: ['ciudad', 'latitud', 'longitud', 'zona'] },
  { nombre: 'hora de envío', claves: ['hora', 'minuto'] }
];
var _configMemo = null;

// Cada cuántos minutos se revisan los comandos de Telegram. Apps Script solo acepta 1, 5, 10, 15 o 30.
// Cada revisión gasta de los 90 min diarios de disparadores de Google: con 1 son 1440 al día; si tardan ~3 s o más, usar 5.
var MINUTOS_REVISION_COMANDOS = 1;
// Con el modo rápido (webhook) la revisión solo retoma envíos pendientes, así que basta cada 5 minutos.
var MINUTOS_REVISION_CON_WEBHOOK = 5;

var HORA_UTC_PRECARGA_CLIMA = 2; // Open-Meteo reinicia su límite diario a las 00:00 UTC; se precarga 2 horas después
var NOMBRE_CALENDARIO_MOODLE = 'Tareas Moodle';

// Tope diario de peticiones a VoiceRSS (el plan gratuito da 350 al día).
var LIMITE_PETICIONES_VOZ_DIA = 40;

// Voz principal: Gemini TTS (opcional). Tope diario de peticiones (una por fragmento) y límites de audio.
var VOZ_GEMINI = { modelo: 'gemini-3.8-flash-tts', voz: 'Sulafat', estilo: 'cálido y natural, a ritmo ágil' };
var LIMITE_PETICIONES_GEMINI_DIA = 12;
var LIMITE_CARACTERES_GEMINI = 1800; // por fragmento
var MAX_SEGUNDOS_MP3 = 240;
var TIEMPO_MAX_GEMINI_MS = 200000; // pasado este tiempo desde el inicio de la ejecución, se usa VoiceRSS

var VOZ = { idioma: 'es-mx', voz: 'Juana', formato: '24khz_16bit_mono', velocidad: 0 };

// Propiedades requeridas (nombres, nunca valores).
var PROP_TELEGRAM_TOKEN = 'TELEGRAM_TOKEN';
var PROP_TELEGRAM_CHAT_ID = 'TELEGRAM_CHAT_ID';
var PROP_VOICERSS_KEY = 'VOICERSS_KEY';
var PROP_GEMINI_KEY = 'GEMINI_KEY'; // OPCIONAL: si falta, se usa VoiceRSS directamente
var PROP_MOODLE_ICS_URL = 'MOODLE_ICS_URL';
// Propiedades internas.
var PROP_MOODLE_CALENDAR_ID = 'MOODLE_CALENDAR_ID';
var PROP_VOZ_USO = 'VOZ_USO'; // JSON {"dia":"2026-12-01","n":3}
var PROP_GEMINI_USO = 'GEMINI_USO'; // mismo formato que VOZ_USO
var PROP_CLIMA_CACHE = 'CLIMA_CACHE'; // JSON {"2026-12-03":{"codigo":0,"min":22,"max":31,"prob":10,"guardado":0}}
var PROP_TELEGRAM_OFFSET = 'TELEGRAM_OFFSET'; // update_id más alto ya leído
var PROP_TELEGRAM_OFFSET_MS = 'TELEGRAM_OFFSET_MS'; // instante (ms) en que se guardó ese offset; se escribe siempre junto a él
var PROP_CIUDAD_OPCIONES = 'CIUDAD_OPCIONES'; // JSON con las opciones de /ciudad pendientes de elegir
var PROP_ENVIO_PENDIENTE = 'ENVIO_PENDIENTE'; // fecha local (AAAA-MM-DD) de un envío diario que no pudo ejecutarse
// Modo rápido por webhook (opcional).
var PROP_WEBHOOK_URL = 'WEBHOOK_URL'; // la pone el usuario: dirección /exec de la aplicación web
var PROP_WEBHOOK_SECRETO = 'WEBHOOK_SECRETO'; // clave que viaja en la consulta (?k=...)
var PROP_WEBHOOK_ACTIVO = 'WEBHOOK_ACTIVO'; // '1' cuando el modo rápido está activo
var PROP_WEBHOOK_VISTOS = 'WEBHOOK_VISTOS'; // JSON con los últimos update_id atendidos

// Propiedad que guarda la fecha del último envío de un tipo ('dia' o 'semana').
function propEnviado(tipo) {
  return 'ENVIADO_' + tipo;
}

// Lee las propiedades pedidas. Si falta alguna, lanza error con el NOMBRE (nunca el valor).
function leerPropiedades(nombres) {
  var props = PropertiesService.getScriptProperties();
  var resultado = {};
  var faltan = [];
  nombres.forEach(function (nombre) {
    var valor = props.getProperty(nombre);
    if (valor === null || valor === undefined || String(valor).trim() === '') {
      faltan.push(nombre);
    } else {
      resultado[nombre] = String(valor).trim();
    }
  });
  if (faltan.length > 0) {
    throw new Error('Falta configurar la propiedad del script: ' + faltan.join(', '));
  }
  return resultado;
}

// Valida y normaliza un ajuste. Devuelve el valor normalizado o lanza Error en español.
function validarAjuste(nombre, valor) {
  if (!Object.prototype.hasOwnProperty.call(PROPIEDADES_AJUSTES, nombre)) {
    throw new Error('Ajuste desconocido: ' + nombre);
  }
  var textos = { nombre: [40, 'El nombre'], ciudad: [80, 'La ciudad'], despedidaDia: [200, 'La despedida diaria'], despedidaSemana: [200, 'La despedida semanal'] };
  if (textos[nombre]) {
    if (typeof valor !== 'string') throw new Error(textos[nombre][1] + ' debe ser un texto.');
    var t = valor.replace(/\s+/g, ' ').trim();
    if (t.length < 1 || t.length > textos[nombre][0]) {
      throw new Error(textos[nombre][1] + ' debe tener entre 1 y ' + textos[nombre][0] + ' caracteres.');
    }
    return t;
  }
  if (nombre === 'zona') {
    var z = typeof valor === 'string' ? valor.trim() : '';
    if (!/^(UTC|GMT|[A-Za-z]+(\/[A-Za-z0-9_+\-]+)+)$/.test(z) || z.length > 64) {
      throw new Error('La zona horaria debe tener la forma America/Guayaquil o UTC.');
    }
    // La regex solo comprueba la forma: se confirma que la zona exista (Intl y Utilities.formatDate).
    try {
      if (typeof Intl !== 'undefined') new Intl.DateTimeFormat('en-US', { timeZone: z });
      Utilities.formatDate(new Date(0), z, 'yyyy-MM-dd HH:mm:ss');
    } catch (e) {
      throw new Error('La zona horaria debe tener la forma America/Guayaquil o UTC.');
    }
    return z;
  }
  var n;
  if (typeof valor === 'number') {
    n = valor;
  } else if (typeof valor === 'string' && /^-?\d+(\.\d+)?$/.test(valor.trim())) {
    n = Number(valor.trim());
  } else {
    throw new Error('El valor de ' + nombre + ' debe ser un número.');
  }
  if (!isFinite(n)) throw new Error('El valor de ' + nombre + ' debe ser un número.');
  if (nombre === 'latitud') {
    if (n < -90 || n > 90) throw new Error('La latitud debe estar entre -90 y 90.');
  } else if (nombre === 'longitud') {
    if (n < -180 || n > 180) throw new Error('La longitud debe estar entre -180 y 180.');
  } else if (nombre === 'hora') {
    if (Math.floor(n) !== n || n < 0 || n > 23) throw new Error('La hora debe ser un entero entre 0 y 23.');
  } else if (nombre === 'minuto') {
    if (Math.floor(n) !== n || n < 0 || n > 59) throw new Error('El minuto debe ser un entero entre 0 y 59.');
  }
  return n;
}

function olvidarConfig() {
  _configMemo = null;
}

function _estaAusente(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

// Todos los ajustes: valor guardado válido o, si falta o es inválido, el valor por defecto.
function config() {
  if (_configMemo) return _configMemo;
  var guardadas = PropertiesService.getScriptProperties().getProperties() || {};
  var res = {};
  var estado = {}; // clave -> 'ausente' | 'valido' | 'invalido'
  Object.keys(CONFIG_DEFECTO).forEach(function (k) {
    var prop = PROPIEDADES_AJUSTES[k];
    var crudo = guardadas[prop];
    res[k] = CONFIG_DEFECTO[k];
    if (_estaAusente(crudo)) {
      estado[k] = 'ausente';
      return;
    }
    try {
      res[k] = validarAjuste(k, String(crudo));
      estado[k] = 'valido';
    } catch (e) {
      estado[k] = 'invalido';
      registrar('Ajuste inválido: ' + prop + '; se usa el valor por defecto');
    }
  });
  GRUPOS_AJUSTES.forEach(function (g) {
    var ausentes = g.claves.filter(function (k) { return estado[k] === 'ausente'; }).length;
    var invalidos = g.claves.filter(function (k) { return estado[k] === 'invalido'; }).length;
    if (ausentes === g.claves.length) return; // caso normal: nada guardado
    if (ausentes === 0 && invalidos === 0) return; // grupo completo y válido
    if (invalidos === 0) registrar('Ajustes incompletos (' + g.nombre + '); se usan los valores por defecto del grupo');
    g.claves.forEach(function (k) { res[k] = CONFIG_DEFECTO[k]; });
  });
  _configMemo = res;
  return res;
}

// cambios: {ajuste: valor}. Valida todo antes de escribir; null borra (vuelve al valor por defecto).
function guardarAjustes(cambios) {
  var nuevos = {};
  var borrar = [];
  Object.keys(cambios || {}).forEach(function (k) {
    if (cambios[k] === null) {
      if (!Object.prototype.hasOwnProperty.call(PROPIEDADES_AJUSTES, k)) throw new Error('Ajuste desconocido: ' + k);
      borrar.push(PROPIEDADES_AJUSTES[k]);
    } else {
      var valor = String(validarAjuste(k, cambios[k]));
      nuevos[PROPIEDADES_AJUSTES[k]] = valor;
    }
  });
  var props = PropertiesService.getScriptProperties();
  Object.keys(nuevos).forEach(function (p) { props.setProperty(p, nuevos[p]); });
  borrar.forEach(function (p) { props.deleteProperty(p); });
  olvidarConfig();
}

function registrar(mensaje) {
  Logger.log(String(mensaje));
}

// Mensaje de un error en una sola línea y de hasta 120 caracteres, para los registros.
function recortarDetalle(e) {
  return String(e && e.message !== undefined ? e.message : e).replace(/\s+/g, ' ').substring(0, 120);
}

// Única vía para todo UrlFetchApp. Si falla lanza un Error SIN url, sin mensaje original y sin cuerpo.
function peticionSegura(url, opciones, etiqueta) {
  var op = {};
  var origen = opciones || {};
  Object.keys(origen).forEach(function (k) { op[k] = origen[k]; });
  op.muteHttpExceptions = true;
  var respuesta;
  try {
    respuesta = UrlFetchApp.fetch(url, op);
  } catch (e) {
    throw new Error(etiqueta + ': error de red o de conexión');
  }
  var codigo;
  try {
    codigo = respuesta.getResponseCode();
  } catch (e2) {
    throw new Error(etiqueta + ': respuesta ilegible');
  }
  if (codigo < 200 || codigo >= 300) {
    var err = new Error(etiqueta + ': HTTP ' + codigo);
    err.codigoHttp = codigo;
    throw err;
  }
  return respuesta;
}
