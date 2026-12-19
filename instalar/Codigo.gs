// Generado con «npm run unir» a partir de apps-script/*.gs (menos Lame.gs). Copiar completo en Código.gs (Apps Script).

// ===== Config.gs =====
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

// ===== Fechas.gs =====
// Fechas locales en la zona de config().zona, con horario de verano.
// Nunca se usa la zona horaria del equipo: el desfase se obtiene de Utilities.formatDate y todo lo demás con getUTC*.
// Los auxiliares aceptan una zona opcional (por defecto config().zona).

var DIA_MS = 86400000;
var TRAMO_DESFASE_MS = 900000; // los cambios de horario ocurren en múltiplos de 15 minutos
var MAX_MEMO_DESFASE = 20000;
var _memoDesfase = {};
var _memoDesfaseN = 0;
var DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// Zona horaria del script (appsscript.json): la que usa CalendarApp para los eventos de todo el día.
function zonaScript() {
  return Session.getScriptTimeZone();
}

// Desfase (ms, local menos UTC) de la zona en el instante ms. Memorizado por zona y tramo de 15 minutos.
function desfaseMs(ms, zona) {
  zona = zona || config().zona;
  var clave = zona + '|' + Math.floor(ms / TRAMO_DESFASE_MS);
  if (Object.prototype.hasOwnProperty.call(_memoDesfase, clave)) return _memoDesfase[clave];
  var texto = Utilities.formatDate(new Date(ms), zona, 'yyyy-MM-dd HH:mm:ss');
  var m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(texto);
  if (!m) throw new Error('Fecha local ilegible para la zona ' + zona);
  var desfase = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - Math.floor(ms / 1000) * 1000;
  if (_memoDesfaseN >= MAX_MEMO_DESFASE) {
    _memoDesfase = {};
    _memoDesfaseN = 0;
  }
  _memoDesfase[clave] = desfase;
  _memoDesfaseN++;
  return desfase;
}

function partesLocales(ms, zona) {
  var d = new Date(ms + desfaseMs(ms, zona));
  return {
    anio: d.getUTCFullYear(),
    mes: d.getUTCMonth() + 1,
    dia: d.getUTCDate(),
    hora: d.getUTCHours(),
    min: d.getUTCMinutes(),
    diaSemana: d.getUTCDay()
  };
}

// Instante (ms) de una fecha y hora locales; admite día/mes desbordados (día 32, día 0).
// Hora repetida (otoño): la más temprana. Hora inexistente (primavera): la que cae tras el salto.
function msDesdeLocal(anio, mes, dia, hora, min, zona) {
  var utc = Date.UTC(anio, mes - 1, dia, hora || 0, min || 0);
  var a = desfaseMs(utc - DIA_MS, zona);
  var b = desfaseMs(utc + DIA_MS, zona);
  var valeA = desfaseMs(utc - a, zona) === a;
  var valeB = desfaseMs(utc - b, zona) === b;
  if (valeA && valeB) return Math.min(utc - a, utc - b);
  if (valeA) return utc - a;
  if (valeB) return utc - b;
  return utc - a;
}

// Primer instante del día local que contiene a ms.
function inicioDiaMs(ms, zona) {
  var p = partesLocales(ms, zona);
  return msDesdeLocal(p.anio, p.mes, p.dia, 0, 0, zona);
}

// Inicio del día local que está n días (puede ser negativo) del día que contiene a ms. Aritmética de fecha local.
function inicioDiaMas(ms, n, zona) {
  var p = partesLocales(ms, zona);
  return msDesdeLocal(p.anio, p.mes, p.dia + n, 0, 0, zona);
}

function dosDigitos(n) {
  return (n < 10 ? '0' : '') + n;
}

function fechaIso(ms) {
  var p = partesLocales(ms);
  return p.anio + '-' + dosDigitos(p.mes) + '-' + dosDigitos(p.dia);
}

// Hora de envío configurada, como «5:30».
function textoHora() {
  return config().hora + ':' + dosDigitos(config().minuto);
}

// Lunes 00:00 local de la semana que contiene a ms.
function inicioSemanaMs(ms) {
  var inicio = inicioDiaMs(ms);
  var ds = partesLocales(inicio).diaSemana;
  var atras = (ds + 6) % 7;
  return inicioDiaMas(inicio, -atras);
}

// Eventos de todo el día: CalendarApp usa la zona del script, que puede diferir de config().zona.
// Medianoche (zona del script) de una fecha civil -> medianoche de esa misma fecha en config().zona.
function diaScriptAMedianocheConfig(ms) {
  var p = partesLocales(ms, zonaScript());
  return msDesdeLocal(p.anio, p.mes, p.dia, 0, 0, config().zona);
}

// Inversa: fecha civil en config().zona -> Date a las 0:00 de esa fecha en la zona del script.
function diaConfigAFechaScript(ms) {
  var p = partesLocales(ms);
  return new Date(msDesdeLocal(p.anio, p.mes, p.dia, 0, 0, zonaScript()));
}

// "miércoles 2 de diciembre"
function fechaLarga(ms) {
  var p = partesLocales(ms);
  return DIAS_SEMANA[p.diaSemana] + ' ' + p.dia + ' de ' + MESES[p.mes - 1];
}

function esLunes(ms) {
  return partesLocales(ms).diaSemana === 1;
}

// ===== Ics.gs =====
// Parser ICS puro (sin servicios de Google).

function icsEsCompleto(texto) {
  if (typeof texto !== 'string') return false;
  return /BEGIN:VCALENDAR/i.test(texto) && /END:VCALENDAR/i.test(texto);
}

function icsDesplegar(texto) {
  return texto.replace(/\r\n|\r|\n/g, '\n').replace(/\n[ \t]/g, '');
}

function icsDesescapar(valor) {
  return valor.replace(/\\([\\;,nN])/g, function (m, c) {
    return (c === 'n' || c === 'N') ? '\n' : c;
  });
}

// Divide "NOMBRE;PARAM=x:valor" en {nombre, params, valor}; los ':' dentro de comillas no cuentan.
function icsPartirLinea(linea) {
  var enComillas = false;
  var corte = -1;
  for (var i = 0; i < linea.length; i++) {
    var c = linea.charAt(i);
    if (c === '"') enComillas = !enComillas;
    else if (c === ':' && !enComillas) { corte = i; break; }
  }
  if (corte < 0) return null;
  var izquierda = linea.substring(0, corte);
  var valor = linea.substring(corte + 1);
  var partes = izquierda.split(';');
  var params = {};
  for (var j = 1; j < partes.length; j++) {
    var kv = partes[j].split('=');
    if (kv.length >= 2) params[kv[0].toUpperCase()] = kv.slice(1).join('=').replace(/"/g, '');
  }
  return { nombre: partes[0].toUpperCase(), params: params, valor: valor };
}

// Devuelve {ms, todoElDia} o null si la fecha es inválida/imposible.
function icsParsearFecha(valor, params) {
  var v = String(valor).trim();
  var m;
  if ((params && params.VALUE === 'DATE') || /^\d{8}$/.test(v)) {
    m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    if (!m) return null;
    var a = +m[1], me = +m[2], d = +m[3];
    if (!fechaCalendarioValida(a, me, d)) return null;
    return { ms: msDesdeLocal(a, me, d, 0, 0), todoElDia: true };
  }
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/i.exec(v);
  if (!m) return null;
  var an = +m[1], mes = +m[2], dia = +m[3], h = +m[4], mi = +m[5], s = m[6] ? +m[6] : 0;
  if (!fechaCalendarioValida(an, mes, dia) || h > 23 || mi > 59 || s > 59) return null;
  var utc = (m[7] && m[7].toUpperCase() === 'Z') || (params && params.TZID && params.TZID.toUpperCase() === 'UTC');
  // Con TZID distinta de UTC se asume la zona configurada (config().zona).
  if (utc) return { ms: Date.UTC(an, mes - 1, dia, h, mi, s), todoElDia: false };
  return { ms: msDesdeLocal(an, mes, dia, h, mi) + s * 1000, todoElDia: false };
}

function fechaCalendarioValida(a, m, d) {
  if (m < 1 || m > 12 || d < 1 || a < 1970 || a > 2200) return false;
  var f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

// Devuelve {eventos, invalidos, total}. UID duplicado: gana la última versión.
function icsParsear(texto) {
  var lineas = icsDesplegar(String(texto)).split('\n');
  var porUid = {};
  var orden = [];
  var invalidos = 0;
  var total = 0;
  var actual = null;
  var profundidad = 0;

  lineas.forEach(function (linea) {
    var u = linea.trim().toUpperCase();
    if (u === 'BEGIN:VEVENT') {
      actual = { uid: null, titulo: '', materia: '', inicio: null, cancelado: false, malo: false };
      profundidad = 0;
      total++;
      return;
    }
    if (actual === null) return;
    if (u.indexOf('BEGIN:') === 0 && u !== 'BEGIN:VEVENT') { profundidad++; return; }
    if (u.indexOf('END:') === 0 && u !== 'END:VEVENT') { if (profundidad > 0) profundidad--; return; }
    if (u === 'END:VEVENT') {
      cerrarEvento(actual);
      actual = null;
      return;
    }
    if (profundidad > 0) return;
    var p = icsPartirLinea(linea);
    if (!p) return;
    if (p.nombre === 'UID') actual.uid = p.valor.trim();
    else if (p.nombre === 'SUMMARY') actual.titulo = icsDesescapar(p.valor);
    else if (p.nombre === 'CATEGORIES') actual.materia = icsDesescapar(p.valor.split(/(?<!\\),/)[0]);
    else if (p.nombre === 'STATUS') actual.cancelado = p.valor.trim().toUpperCase() === 'CANCELLED';
    else if (p.nombre === 'DTSTART') {
      var f = icsParsearFecha(p.valor, p.params);
      actual.inicio = f;
      if (!f) actual.malo = true;
    }
  });
  if (actual !== null) { total += 0; invalidos++; } // VEVENT sin cerrar

  function cerrarEvento(ev) {
    if (ev.cancelado) return;
    if (!ev.uid || !ev.inicio || ev.malo) { invalidos++; return; }
    if (!(ev.uid in porUid)) orden.push(ev.uid);
    porUid[ev.uid] = {
      uid: ev.uid,
      titulo: ev.titulo,
      materia: ev.materia,
      inicioMs: ev.inicio.ms,
      todoElDia: ev.inicio.todoElDia
    };
  }

  return { eventos: orden.map(function (u) { return porUid[u]; }), invalidos: invalidos, total: total };
}

// ===== Redaccion.gs =====
// Redacción de los textos hablados (lógica pura).

var TITULO_VACIO = 'Actividad sin título';
var NUMEROS_LETRAS = ['cero', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'];

// Colapsa espacios/saltos, quita caracteres de control y URLs.
function limpiarTexto(texto) {
  var t = String(texto === null || texto === undefined ? '' : texto);
  t = t.replace(/(https?:\/\/|www\.)\S+/gi, ' ');
  t = t.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function limpiarTitulo(texto) {
  var t = limpiarTexto(texto);
  return t === '' ? TITULO_VACIO : t;
}

// ---- Texto hablado: solo para la frase de voz; no cambia lo guardado ni la deduplicación ----

var CONECTORES_MATERIA = ['de', 'del', 'la', 'y', 'en', 'e'];
var TILDES_CURSOS = {
  analisis: 'análisis', metodos: 'métodos', logica: 'lógica', economica: 'económica',
  informatica: 'informática', matematica: 'matemática', matematicas: 'matemáticas',
  algebra: 'álgebra', fisica: 'física', quimica: 'química', estadistica: 'estadística',
  tecnologia: 'tecnología', ingenieria: 'ingeniería'
};

// Quita el sufijo de código ("-123-4567-9-1", " 123-4567"); si queda todo en mayúsculas, Mayúscula Inicial.
function limpiarMateria(texto) {
  var t = limpiarTexto(texto);
  var sinCodigo = t.replace(/(?:\s*-\s*|\s+)\d+(?:\s*-\s*\d+|\s+\d+)+\s*$/, '');
  if (sinCodigo === t) sinCodigo = t.replace(/\s*-\s*\d{3,}\s*$/, '');
  if (sinCodigo === t) return t;
  t = sinCodigo.replace(/[\s-]+$/, '').replace(/\s+/g, ' ').trim();
  if (/\p{L}/u.test(t) && t === t.toUpperCase()) {
    t = t.toLowerCase().split(' ').map(function (w, i) {
      if (i > 0 && CONECTORES_MATERIA.indexOf(w) >= 0) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }
  return t;
}

function esTituloExamenDosPuntos(t) {
  return /^examen\s*:/.test(normalizarTitulo(t));
}

// Si la materia limpia es prefijo de un único título distinto del calendario, usa ese título.
function resolverMateria(materia, titulosCalendario) {
  var limpio = limpiarMateria(materia);
  var n = normalizarTitulo(limpio);
  if (n.length < 6) return limpio;
  var vistos = {};
  var coincidencias = [];
  (titulosCalendario || []).forEach(function (t) {
    var tl = limpiarTexto(t);
    if (tl === '' || esTituloExamenDosPuntos(tl)) return;
    var nt = normalizarTitulo(tl);
    if (nt.indexOf(n) !== 0 || vistos[nt]) return;
    vistos[nt] = true;
    coincidencias.push(tl);
  });
  return coincidencias.length === 1 ? coincidencias[0] : limpio;
}

function aplicarMayusculas(original, nueva) {
  if (original.length > 1 && original === original.toUpperCase()) return nueva.toUpperCase();
  if (original.charAt(0) !== original.charAt(0).toLowerCase()) return nueva.charAt(0).toUpperCase() + nueva.slice(1);
  return nueva;
}

// "Eleccion" -> "Elección"; palabras de cursos sin tilde. Solo texto hablado.
function corregirTildes(texto) {
  var t = String(texto === null || texto === undefined ? '' : texto);
  t = t.replace(/(^|[^\p{L}\p{N}])(\p{L}+(?:cion|sion))(?![\p{L}\p{N}])/giu, function (m, pre, w) {
    if (w.length < 5) return m;
    var suf = w.slice(-4);
    var conTilde = suf.toLowerCase() === 'cion' ? 'ción' : 'sión';
    return pre + w.slice(0, -4) + (suf === suf.toUpperCase() ? conTilde.toUpperCase() : conTilde);
  });
  return t.replace(/(^|[^\p{L}\p{N}])(\p{L}+)(?![\p{L}\p{N}])/gu, function (m, pre, w) {
    var rep = TILDES_CURSOS[w.toLowerCase()];
    return rep ? pre + aplicarMayusculas(w, rep) : m;
  });
}

function expandirAbreviaturas(texto) {
  var t = String(texto === null || texto === undefined ? '' : texto);
  t = t.replace(/(^|[^\p{L}\p{N}])Ing\.(?=\s|$)/giu, '$1Ingeniería');
  t = t.replace(/(^|[^\p{L}\p{N}])Prof\./giu, '$1Profesor');
  t = t.replace(/(^|[^\p{L}\p{N}])Lab\./giu, '$1Laboratorio');
  t = t.replace(/(^|[^\p{L}\p{N}])Dra\./giu, '$1Doctora');
  t = t.replace(/(^|[^\p{L}\p{N}])Dr\./giu, '$1Doctor');
  return t;
}

function textoHablado(texto) {
  return corregirTildes(expandirAbreviaturas(texto));
}

function titulosDeEventos(eventos) {
  return (eventos || []).map(function (e) { return e.titulo; });
}

function numeroEnLetras(n) {
  return (n >= 0 && n <= 10) ? NUMEROS_LETRAS[n] : String(n);
}

function cantidadActividades(n) {
  return n === 1 ? 'una actividad' : numeroEnLetras(n) + ' actividades';
}

function terminarFrase(texto) {
  return /[.!?…]$/.test(texto) ? texto : texto + '.';
}

function horaHablada(h, m) {
  var hh = h % 12 === 0 ? 12 : h % 12;
  var minTxt = m === 0 ? '' : (m === 15 ? ' y cuarto' : (m === 30 ? ' y media' : ' y ' + m));
  var franja;
  if (h === 12 && m === 0) franja = 'del mediodía';
  else if (h === 0 && m === 0) franja = 'de la noche';
  else if (h < 6) franja = 'de la madrugada';
  else if (h < 12) franja = 'de la mañana';
  else if (h < 19) franja = 'de la tarde';
  else franja = 'de la noche';
  return { hh: hh, numero: hh + minTxt, franja: franja };
}

// "las 8 de la mañana" / "la 1 de la tarde"
function fraseHora(ms) {
  var p = partesLocales(ms);
  var x = horaHablada(p.hora, p.min);
  return (x.hh === 1 ? 'la ' : 'las ') + x.numero + ' ' + x.franja;
}

// "a las 8 de la mañana" / "a la 1 de la tarde"
function fraseHoraA(ms) {
  return 'a ' + fraseHora(ms);
}

// "de 8 de la mañana a 3 y media de la tarde" / "de 4 a 6 de la tarde" / "de la 1 a las 3 de la tarde"
function fraseRango(inicioMs, finMs) {
  var pa = partesLocales(inicioMs), pb = partesLocales(finMs);
  var a = horaHablada(pa.hora, pa.min), b = horaHablada(pb.hora, pb.min);
  var conArticulo = a.hh === 1 || b.hh === 1;
  var izq = conArticulo ? (a.hh === 1 ? 'la ' : 'las ') + a.numero : a.numero;
  var der = conArticulo ? (b.hh === 1 ? 'la ' : 'las ') + b.numero : b.numero;
  return 'de ' + izq + (a.franja !== b.franja ? ' ' + a.franja : '') + ' a ' + der + ' ' + b.franja;
}

// ¿El evento toca el intervalo [desde, hasta)? Los de duración cero cuentan si empiezan dentro.
function eventoSolapa(e, desde, hasta) {
  if (e.todoElDia || e.finMs > e.inicioMs) return e.inicioMs < hasta && e.finMs > desde;
  return e.inicioMs >= desde && e.inicioMs < hasta;
}

function eventoCubreDia(e, ds) {
  return eventoSolapa(e, ds, inicioDiaMas(ds, 1));
}

function normalizarTitulo(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Dedupe por id+inicio y por título normalizado+inicio+fin+todoElDia.
function deduplicarEventos(eventos) {
  var vistos = {};
  var salida = [];
  eventos.forEach(function (e) {
    var k1 = 'id|' + e.id + '|' + e.inicioMs;
    var k2 = 't|' + normalizarTitulo(e.titulo) + '|' + e.inicioMs + '|' + e.finMs + '|' + (e.todoElDia ? 1 : 0);
    if (vistos[k1] || vistos[k2]) return;
    vistos[k1] = true;
    vistos[k2] = true;
    salida.push(e);
  });
  return salida;
}

// Frases de actividades del calendario para el día que empieza en ds (ya ordenadas).
function actividadesDelDia(eventos, ds) {
  var de = inicioDiaMas(ds, 1);
  var items = deduplicarEventos(eventos).filter(function (e) { return eventoCubreDia(e, ds); }).map(function (e) {
    var titulo = textoHablado(limpiarTitulo(e.titulo));
    var texto;
    var orden;
    if (e.todoElDia) {
      texto = titulo;
      orden = 0;
    } else {
      var antes = e.inicioMs < ds;
      var despues = e.finMs > de;
      orden = 1 + Math.max(e.inicioMs, ds) - ds;
      if (!antes && !despues) {
        texto = titulo + ', ' + (e.finMs > e.inicioMs ? fraseRango(e.inicioMs, e.finMs) : fraseHoraA(e.inicioMs));
      } else if (antes && !despues) {
        texto = titulo + ', continúa hasta ' + fraseHora(e.finMs);
      } else if (!antes && despues) {
        texto = titulo + ', desde ' + fraseHora(e.inicioMs) + ' hasta el ' + fechaLarga(e.finMs - 1);
      } else {
        texto = titulo + ', continúa durante todo el día';
      }
    }
    return { texto: texto, orden: orden, titulo: titulo };
  });
  items.sort(function (a, b) {
    if (a.orden !== b.orden) return a.orden - b.orden;
    return a.titulo < b.titulo ? -1 : (a.titulo > b.titulo ? 1 : 0);
  });
  return items.map(function (i) { return terminarFrase(i.texto); });
}

function fraseMoodle(item, prefijoEntrega, titulosCalendario) {
  var titulo = textoHablado(limpiarTitulo(item.titulo));
  var materia = textoHablado(resolverMateria(item.materia, titulosCalendario));
  var hora = '';
  if (!item.todoElDia) {
    hora = esMedianoche(item.venceMs) ? ', a la medianoche' : ', ' + fraseHoraA(item.venceMs);
  }
  if (item.tipo === 'entrega') {
    return terminarFrase(prefijoEntrega + titulo + (materia ? ', de ' + materia : '') + hora);
  }
  return terminarFrase('En Moodle: ' + titulo + hora);
}

// Frases de Moodle del audio diario: lo de hoy y las entregas de mañana.
function frasesMoodleDia(moodle, ds, titulosCalendario) {
  var lista = (moodle || []).slice().sort(function (a, b) { return a.venceMs - b.venceMs; });
  var frases = [];
  lista.forEach(function (it) {
    if (diaDeEntrega(it) === ds) frases.push(fraseMoodle(it, 'Hoy vence ', titulosCalendario));
  });
  lista.forEach(function (it) {
    if (it.tipo === 'entrega' && diaDeEntrega(it) === inicioDiaMas(ds, 1)) frases.push(fraseMoodle(it, 'Mañana vence ', titulosCalendario));
  });
  return frases;
}

function frasesMoodleSemana(moodle, ds, titulosCalendario) {
  return (moodle || []).filter(function (it) { return diaDeEntrega(it) === ds; })
    .sort(function (a, b) { return a.venceMs - b.venceMs; })
    .map(function (it) { return fraseMoodle(it, 'Vence ', titulosCalendario); });
}

// Saludos con o sin nombre (el nombre es opcional).
function saludoBuenosDias() {
  var n = config().nombre;
  return n ? 'Buenos días ' + n : 'Buenos días';
}

function saludoHola() {
  var n = config().nombre;
  return n ? 'Hola ' + n : 'Hola';
}

// Despedida diaria: la configurada o, si no hay, la automática.
function despedidaDelDia() {
  var c = config();
  if (c.despedidaDia) return c.despedidaDia;
  return c.nombre ? 'Que tengas un excelente día, ' + c.nombre + '. ¡Hasta mañana!' : 'Que tengas un excelente día. ¡Hasta mañana!';
}

// Agrega la despedida al final del texto hablado.
function agregarDespedida(texto, despedida) {
  var d = String(despedida || '').trim();
  return d === '' ? texto : terminarFrase(String(texto).trim()) + ' ' + d;
}

// p: {ahoraMs, clima (frase sin punto final), eventos, moodle, titulosCalendario (opcional)}
function construirTextoDia(p) {
  var ds = inicioDiaMs(p.ahoraMs);
  var saludo = saludoBuenosDias() + ', ' + p.clima + '.';
  var acts = actividadesDelDia(p.eventos || [], ds);
  var mood = frasesMoodleDia(p.moodle, ds, p.titulosCalendario || titulosDeEventos(p.eventos));
  if (acts.length === 0 && mood.length === 0) return saludo;
  var partes = [saludo];
  var encabezado = 'Hoy, ' + fechaLarga(ds);
  partes.push(acts.length > 0 ? encabezado + ', tienes ' + cantidadActividades(acts.length) + '.' : encabezado + '.');
  return partes.concat(acts, mood).join(' ');
}

// p: {ahoraMs, eventos, moodle}. Sin clima.
function construirTextoSemana(p) {
  var ini = inicioSemanaMs(p.ahoraMs);
  var titulosCal = p.titulosCalendario || titulosDeEventos(p.eventos);
  var cabecera = saludoBuenosDias() + ', este es el resumen de la semana, del ' +
    fechaLarga(ini) + ' al ' + fechaLarga(inicioDiaMas(ini, 6)) + '.';
  var bloques = [];
  for (var i = 0; i < 7; i++) {
    var ds = inicioDiaMas(ini, i);
    var acts = actividadesDelDia(p.eventos || [], ds);
    var mood = frasesMoodleSemana(p.moodle, ds, titulosCal);
    if (acts.length === 0 && mood.length === 0) continue;
    var enc = 'El ' + fechaLarga(ds);
    bloques.push([acts.length > 0 ? enc + ', tienes ' + cantidadActividades(acts.length) + '.' : enc + '.'].concat(acts, mood).join(' '));
  }
  if (bloques.length === 0) return cabecera + ' No tienes actividades programadas esta semana.';
  return cabecera + ' ' + bloques.join(' ');
}

// ===== Clima.gs =====
// Clima con Open-Meteo (sin clave). La conversión a frase es pura.

var CLIMA_NO_DISPONIBLE = 'hoy no está disponible el clima';

function descripcionClima(codigo) {
  if (codigo === 0) return 'soleado';
  if (codigo === 1) return 'mayormente soleado';
  if (codigo === 2) return 'parcialmente nublado';
  if (codigo === 3) return 'nublado';
  if (codigo === 45 || codigo === 48) return 'con neblina';
  if (codigo >= 51 && codigo <= 57) return 'con llovizna';
  if (codigo >= 61 && codigo <= 67) return 'lluvioso';
  if (codigo >= 71 && codigo <= 77) return 'con nieve';
  if (codigo >= 80 && codigo <= 82) return 'con chubascos';
  if (codigo === 85 || codigo === 86) return 'con nevadas';
  if (codigo >= 95 && codigo <= 99) return 'con tormenta eléctrica';
  return null;
}

function esNumeroValido(x) {
  return typeof x === 'number' && isFinite(x);
}

function gradosEnTexto(x) {
  var r = Math.round(x);
  if (r === 0) return '0';
  return r < 0 ? 'menos ' + (-r) : String(r);
}

// Extrae los datos del día i de la respuesta de Open-Meteo (null en campos ausentes).
function datosClimaDia(json, i) {
  var d = json && json.daily;
  if (!d || !Array.isArray(d.weather_code)) throw new Error('Clima: respuesta sin datos');
  function de(arr) {
    return Array.isArray(arr) && arr[i] !== undefined ? arr[i] : null;
  }
  return {
    codigo: d.weather_code[i] === undefined ? null : d.weather_code[i],
    min: de(d.temperature_2m_min),
    max: de(d.temperature_2m_max),
    prob: de(d.precipitation_probability_max)
  };
}

// Convierte {codigo, min, max, prob} en frase. Lanza error si falta el código.
function fraseClimaDesdeDatos(datos) {
  var codigo = datos ? datos.codigo : null;
  var desc = esNumeroValido(codigo) ? descripcionClima(codigo) : null;
  if (desc === null) throw new Error('Clima: código desconocido');
  var min = datos.min;
  var max = datos.max;
  var prob = datos.prob;
  var partes = [];
  if (esNumeroValido(min) && esNumeroValido(max)) {
    partes.push('con una mínima de ' + gradosEnTexto(min) + ' y una máxima de ' + gradosEnTexto(max) + ' grados');
  }
  if (esNumeroValido(prob)) {
    if (prob <= 20) partes.push('poca probabilidad de lluvia');
    else if (prob <= 50) partes.push('probabilidad moderada de lluvia');
    else partes.push('alta probabilidad de lluvia');
  }
  var frase = 'se espera un día ' + desc;
  if (partes.length === 2) frase += ', ' + partes[0] + ', y ' + partes[1];
  else if (partes.length === 1) frase += ', ' + partes[0];
  return frase;
}

// Convierte la respuesta JSON de Open-Meteo (día 0) en frase. Lanza error si faltan datos esenciales.
function fraseClimaDesdeRespuesta(json) {
  return fraseClimaDesdeDatos(datosClimaDia(json, 0));
}

function urlClima(dias) {
  var params = {
    latitude: String(config().latitud),
    longitude: String(config().longitud),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: config().zona,
    forecast_days: String(dias || 1)
  };
  var consulta = Object.keys(params).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
  }).join('&');
  return 'https://api.open-meteo.com/v1/forecast?' + consulta;
}

// Guarda en la caché cada día válido de la respuesta y borra los días pasados. Nunca lanza.
function guardarClimaEnCache(json, ahoraMs) {
  try {
    var props = PropertiesService.getScriptProperties();
    var hoy = fechaIso(ahoraMs);
    var cache = {};
    try {
      var previo = JSON.parse(props.getProperty(PROP_CLIMA_CACHE));
      if (previo && typeof previo === 'object' && !Array.isArray(previo)) cache = previo;
    } catch (e0) {
      cache = {};
    }
    var d = json && json.daily;
    if (d && Array.isArray(d.weather_code)) {
      for (var i = 0; i < d.weather_code.length; i++) {
        if (!esNumeroValido(d.weather_code[i])) continue;
        var fecha = Array.isArray(d.time) && typeof d.time[i] === 'string'
          ? d.time[i]
          : fechaIso(inicioDiaMas(ahoraMs, i));
        var datos = datosClimaDia(json, i);
        datos.guardado = ahoraMs;
        cache[fecha] = datos;
      }
    }
    Object.keys(cache).forEach(function (k) {
      if (k < hoy) delete cache[k];
    });
    props.setProperty(PROP_CLIMA_CACHE, JSON.stringify(cache));
  } catch (e) {
    registrar('Clima: no se pudo guardar el pronóstico (' + String(e && e.message).substring(0, 80) + ')');
  }
}

// Frase guardada para el día de ahoraMs, o null. Nunca lanza.
function climaDeCache(ahoraMs) {
  try {
    var cache = JSON.parse(PropertiesService.getScriptProperties().getProperty(PROP_CLIMA_CACHE));
    var datos = cache && cache[fechaIso(ahoraMs)];
    if (!datos) return null;
    return fraseClimaDesdeDatos(datos);
  } catch (e) {
    return null;
  }
}

// Devuelve la frase del clima de hoy o lanza error tras 3 intentos. Guarda el pronóstico en la caché.
function obtenerClima(ahoraMs, dias) {
  if (typeof ahoraMs !== 'number') ahoraMs = Date.now();
  var esperas = [3000, 8000];
  var ultimo = null;
  for (var intento = 1; intento <= 3; intento++) {
    try {
      var resp = peticionSegura(urlClima(dias || 1), {}, 'Clima');
      var json = JSON.parse(resp.getContentText('UTF-8'));
      var frase = fraseClimaDesdeRespuesta(json);
      guardarClimaEnCache(json, ahoraMs);
      return frase;
    } catch (e) {
      ultimo = e;
      registrar('Clima: intento ' + intento + ' fallido (' + String(e.message).substring(0, 80) + ')');
      if (intento < 3) Utilities.sleep(esperas[intento - 1]);
    }
  }
  throw ultimo;
}

// Nunca lanza: si falla usa el pronóstico guardado o la frase de respaldo. opciones.forzarFalloClima para simulaciones.
function climaOrespaldo(opciones, ahoraMs) {
  if (typeof ahoraMs !== 'number') ahoraMs = Date.now();
  if (opciones && opciones.forzarFalloClima) return climaDeCache(ahoraMs) || CLIMA_NO_DISPONIBLE;
  try {
    return obtenerClima(ahoraMs, 1);
  } catch (e) {
    registrar('Clima no disponible: ' + e.message);
  }
  var guardado = climaDeCache(ahoraMs);
  if (guardado) {
    registrar('Clima: usando pronóstico guardado');
    return guardado;
  }
  return CLIMA_NO_DISPONIBLE;
}

// Handler del disparador nocturno: guarda hoy y mañana. Nunca lanza.
function precargarClima() {
  try {
    obtenerClima(Date.now(), 2);
    registrar('Clima: pronóstico precargado');
  } catch (e) {
    registrar('Clima: no se pudo precargar (' + String(e && e.message).substring(0, 80) + ')');
  }
}

// ===== Calendario.gs =====
// Lectura de calendarios del usuario (adaptador de CalendarApp). El formateo vive en Redaccion.gs.

// Convierte un evento de CalendarApp en objeto plano. Solo título y hora: nunca descripción/ubicación.
function convertirEvento(ev, nombreCalendario) {
  var todoElDia = ev.isAllDayEvent();
  var inicio, fin;
  if (todoElDia) {
    // CalendarApp da medianoche en la zona del script; se pasa a la misma fecha en config().zona.
    inicio = diaScriptAMedianocheConfig(ev.getAllDayStartDate().getTime());
    fin = diaScriptAMedianocheConfig(ev.getAllDayEndDate().getTime());
  } else {
    inicio = ev.getStartTime().getTime();
    fin = ev.getEndTime().getTime();
  }
  return {
    id: ev.getId(),
    titulo: ev.getTitle(),
    inicioMs: inicio,
    finMs: fin,
    todoElDia: todoElDia,
    calendario: nombreCalendario
  };
}

function estaRechazado(ev) {
  try {
    return ev.getMyStatus() === CalendarApp.GuestStatus.NO;
  } catch (e) {
    return false;
  }
}

// Lee los eventos de todos los calendarios (excepto el de Moodle) que tocan [desdeMs, hastaMs).
// Consulta con un día de margen por lado (las zonas del script y de config pueden diferir) y filtra tras convertir.
function leerEventosCalendario(desdeMs, hastaMs) {
  var moodleId = PropertiesService.getScriptProperties().getProperty(PROP_MOODLE_CALENDAR_ID);
  var calendarios = CalendarApp.getAllCalendars();
  var eventos = [];
  var fallos = 0;
  var leidos = 0;
  calendarios.forEach(function (cal) {
    try {
      var nombre = cal.getName();
      if ((moodleId && cal.getId() === moodleId) || nombre === NOMBRE_CALENDARIO_MOODLE) return;
      var lista = cal.getEvents(new Date(desdeMs - DIA_MS), new Date(hastaMs + DIA_MS));
      lista.forEach(function (ev) {
        if (estaRechazado(ev)) return;
        var e = convertirEvento(ev, nombre);
        if (eventoSolapa(e, desdeMs, hastaMs)) eventos.push(e);
      });
      leidos++;
    } catch (e) {
      fallos++;
      registrar('Calendario: no se pudo leer un calendario (' + String(e.message).substring(0, 80) + ')');
    }
  });
  if (leidos === 0 && fallos > 0) throw new Error('Calendario: fallaron todos los calendarios');
  return deduplicarEventos(eventos);
}

function leerEventosDia(ahoraMs) {
  var ds = inicioDiaMs(ahoraMs);
  return leerEventosCalendario(ds, inicioDiaMas(ds, 1));
}

function leerEventosSemana(ahoraMs) {
  var ini = inicioSemanaMs(ahoraMs);
  return leerEventosCalendario(ini, inicioDiaMas(ini, 7));
}

// ===== Moodle.gs =====
// Integración con Moodle vía ICS. Lógica pura arriba, adaptadores de CalendarApp/UrlFetchApp abajo.

var RE_ENTREGA = /vencimiento|vence|\bdue\b|entrega|cierra|cierre|closes/i;
var RE_APERTURA = /\babre\b|apertura|opens/i;
var ANTELACION_EVENTO_MS = 30 * 60000;
var DIAS_ATRAS_SINCRONIZAR = 60;
var DIAS_ADELANTE_SINCRONIZAR = 400;
var MAX_TEXTO_MOODLE = 200;
var PRESUPUESTO_SINCRONIZACION_MS = 90000;
var ETIQUETA_MOODLE = 'moodle';

// ---------- Lógica pura ----------

function esMedianoche(ms) {
  return ms - inicioDiaMs(ms) === 0;
}

// Día (inicio local, ms) al que pertenece la entrega. Con hora exacta 00:00 pertenece al final del día anterior.
function diaDeEntrega(item) {
  if (item.todoElDia) return inicioDiaMs(item.venceMs);
  return inicioDiaMs(esMedianoche(item.venceMs) ? item.venceMs - 1 : item.venceMs);
}

function limpiarTituloMoodle(texto) {
  var original = limpiarTexto(texto);
  var t = original
    .replace(/^(vencimiento|cierre|apertura)\s+de(l)?\s+/i, '')
    .replace(/\s+(is due|closes|opens|due)\s*$/i, '')
    .replace(/\s*\((vence|cierra|due|closes)\)\s*$/i, '')
    .trim();
  return t === '' ? original : t;
}

function clasificarTipoMoodle(texto) {
  return (RE_ENTREGA.test(texto) && !RE_APERTURA.test(texto)) ? 'entrega' : 'neutro';
}

// Convierte un evento del parser ICS en item de Moodle.
function recortar(texto, max) {
  return Array.from(String(texto)).slice(0, max).join('');
}

function itemDesdeIcs(ev) {
  var bruto = limpiarTexto(ev.titulo);
  return {
    uid: ev.uid,
    titulo: recortar(limpiarTituloMoodle(bruto) || TITULO_VACIO, MAX_TEXTO_MOODLE),
    materia: recortar(limpiarTexto(ev.materia), MAX_TEXTO_MOODLE),
    tipo: clasificarTipoMoodle(bruto),
    venceMs: ev.inicioMs,
    todoElDia: ev.todoElDia
  };
}

function itemsDesdeIcs(parseado) {
  return parseado.eventos.map(itemDesdeIcs);
}

function itemCambio(existente, item) {
  return existente.venceMs !== item.venceMs || existente.titulo !== item.titulo ||
    existente.materia !== item.materia || existente.tipo !== item.tipo;
}

// Decide qué hacer: crear / actualizar / recrear / borrar. existentes: [{uid, venceMs, titulo, materia, tipo, todoElDia, ref}]
function planificarSincronizacion(items, existentes, ahoraMs, invalidos) {
  var plan = { crear: [], actualizar: [], recrear: [], borrar: [] };
  var porUid = {};
  existentes.forEach(function (e) {
    var k = 'u:' + e.uid;
    if (porUid[k]) plan.borrar.push(e); else porUid[k] = e;
  });
  var enFeed = {};
  var maxVence = -Infinity;
  items.forEach(function (it) {
    enFeed['u:' + it.uid] = true;
    if (it.venceMs > maxVence) maxVence = it.venceMs;
  });
  var limiteViejo = ahoraMs - DIAS_ATRAS_SINCRONIZAR * DIA_MS;
  items.forEach(function (it) {
    var ex = porUid['u:' + it.uid];
    if (!ex) {
      if (it.venceMs >= limiteViejo) plan.crear.push(it);
      return;
    }
    if (ex.todoElDia !== it.todoElDia) plan.recrear.push({ existente: ex, item: it });
    else if (itemCambio(ex, it)) plan.actualizar.push({ existente: ex, item: it });
  });
  // Duplicados de uid ya detectados arriba: los pasados no se tocan.
  plan.borrar = plan.borrar.filter(function (e) { return e.venceMs > ahoraMs; });
  if (!invalidos) {
    Object.keys(porUid).forEach(function (k) {
      var ex = porUid[k];
      if (!enFeed[k] && ex.venceMs > ahoraMs && ex.venceMs <= maxVence) plan.borrar.push(ex);
    });
  }
  return plan;
}

// ---------- Adaptadores ----------

function tituloEventoMoodle(item) {
  return (item.tipo === 'entrega' ? 'Vence: ' : '') + item.titulo + (item.materia ? ' (' + item.materia + ')' : '');
}

// Una sola etiqueta con JSON: {u: uid, v: vence, t: tipo, m: materia, n: titulo, d: dia completo}.
function ponerEtiquetas(ev, item) {
  ev.setTag(ETIQUETA_MOODLE, JSON.stringify({
    u: item.uid, v: item.venceMs, t: item.tipo, m: item.materia, n: item.titulo, d: item.todoElDia ? 1 : 0
  }));
}

function itemDesdeEtiquetas(ev) {
  var crudo = ev.getTag(ETIQUETA_MOODLE);
  if (!crudo) return null;
  var o;
  try { o = JSON.parse(crudo); } catch (e) { return null; }
  if (!o || typeof o.u !== 'string' || o.u === '' || typeof o.v !== 'number' || !isFinite(o.v)) return null;
  return {
    uid: o.u,
    venceMs: o.v,
    tipo: o.t === 'entrega' ? 'entrega' : 'neutro',
    materia: typeof o.m === 'string' ? o.m : '',
    titulo: typeof o.n === 'string' && o.n !== '' ? o.n : TITULO_VACIO,
    todoElDia: o.d === 1,
    ref: ev
  };
}

// Obtiene el calendario propio por ID guardado; si no existe lo crea. Nunca adopta uno por nombre.
function obtenerCalendarioMoodle() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(PROP_MOODLE_CALENDAR_ID);
  var cal = id ? CalendarApp.getCalendarById(id) : null;
  if (!cal) {
    cal = CalendarApp.createCalendar(NOMBRE_CALENDARIO_MOODLE, { timeZone: config().zona });
    props.setProperty(PROP_MOODLE_CALENDAR_ID, cal.getId());
    registrar('Moodle: calendario propio creado');
  }
  return cal;
}

function crearEventoMoodle(cal, item) {
  var titulo = tituloEventoMoodle(item);
  var ev = item.todoElDia
    ? cal.createAllDayEvent(titulo, diaConfigAFechaScript(item.venceMs))
    : cal.createEvent(titulo, new Date(item.venceMs - ANTELACION_EVENTO_MS), new Date(item.venceMs));
  try {
    ponerEtiquetas(ev, item);
  } catch (e) {
    // Sin etiqueta el evento se duplicaría en la próxima pasada: se retira.
    try { ev.deleteEvent(); } catch (e2) { /* sin más */ }
    throw e;
  }
  return ev;
}

function actualizarEventoMoodle(ev, item) {
  ev.setTitle(tituloEventoMoodle(item));
  if (item.todoElDia) ev.setAllDayDate(diaConfigAFechaScript(item.venceMs));
  else ev.setTime(new Date(item.venceMs - ANTELACION_EVENTO_MS), new Date(item.venceMs));
  ponerEtiquetas(ev, item);
}

function leerExistentesMoodle(cal, ahoraMs) {
  var desde = new Date(ahoraMs - DIAS_ATRAS_SINCRONIZAR * DIA_MS);
  var hasta = new Date(ahoraMs + DIAS_ADELANTE_SINCRONIZAR * DIA_MS);
  var lista = [];
  cal.getEvents(desde, hasta).forEach(function (ev) {
    var it = itemDesdeEtiquetas(ev);
    if (it) lista.push(it);
  });
  return lista;
}

// Descarga el ICS y sincroniza. Si el feed no es fiable no toca nada. Devuelve conteos.
function sincronizarMoodle(ahoraMs, opciones) {
  opciones = opciones || {};
  var reloj = opciones.reloj || function () { return Date.now(); };
  var presupuesto = typeof opciones.presupuestoMs === 'number' ? opciones.presupuestoMs : PRESUPUESTO_SINCRONIZACION_MS;
  var inicio = reloj();
  var conteos = { pendientes: 0, omitido: false, creados: 0, actualizados: 0, recreados: 0, borrados: 0, fallos: 0, invalidos: 0 };
  var texto;
  try {
    var url = leerPropiedades([PROP_MOODLE_ICS_URL])[PROP_MOODLE_ICS_URL];
    texto = peticionSegura(url, {}, 'Moodle').getContentText('UTF-8');
  } catch (e) {
    registrar('Moodle: no se pudo descargar el calendario, se conserva lo guardado (' + e.message + ')');
    conteos.omitido = true;
    return conteos;
  }
  if (!icsEsCompleto(texto)) {
    registrar('Moodle: el ICS está incompleto o no es un calendario, se conserva lo guardado');
    conteos.omitido = true;
    return conteos;
  }
  var parseado = icsParsear(texto);
  if (parseado.total === 0) {
    registrar('Moodle: el ICS no tiene eventos, se conserva lo guardado');
    conteos.omitido = true;
    return conteos;
  }
  conteos.invalidos = parseado.invalidos;
  if (parseado.invalidos > 0) registrar('Moodle: ' + parseado.invalidos + ' evento(s) inválido(s); no se borrará nada en esta pasada');

  var cal = obtenerCalendarioMoodle();
  var items = itemsDesdeIcs(parseado);
  var plan = planificarSincronizacion(items, leerExistentesMoodle(cal, ahoraMs), ahoraMs, parseado.invalidos);

  function intentar(accion) {
    try { accion(); return true; } catch (e) {
      conteos.fallos++;
      registrar('Moodle: fallo al escribir un evento (' + String(e.message).substring(0, 80) + ')');
      return false;
    }
  }
  // Primero lo más próximo (futuras antes que pasadas), luego los borrados.
  var prioridad = function (ms) { return ms >= ahoraMs ? ms - ahoraMs : 1e15 + (ahoraMs - ms); };
  var ops = [];
  plan.crear.forEach(function (it) {
    ops.push({ p: prioridad(it.venceMs), campo: 'creados', run: function () { crearEventoMoodle(cal, it); } });
  });
  plan.actualizar.forEach(function (x) {
    ops.push({ p: prioridad(x.item.venceMs), campo: 'actualizados', run: function () { actualizarEventoMoodle(x.existente.ref, x.item); } });
  });
  plan.recrear.forEach(function (x) {
    ops.push({ p: prioridad(x.item.venceMs), campo: 'recreados', run: function () { x.existente.ref.deleteEvent(); crearEventoMoodle(cal, x.item); } });
  });
  ops.sort(function (a, b) { return a.p - b.p; });
  plan.borrar.forEach(function (ex) {
    ops.push({ p: 0, campo: 'borrados', run: function () { ex.ref.deleteEvent(); } });
  });
  for (var i = 0; i < ops.length; i++) {
    if (reloj() - inicio >= presupuesto) {
      conteos.pendientes = ops.length - i;
      registrar('Moodle: se agotó el tiempo de sincronización; quedan ' + conteos.pendientes + ' cambio(s) para la próxima ejecución');
      break;
    }
    if (intentar(ops[i].run)) conteos[ops[i].campo]++;
  }
  return conteos;
}

// Lee de "Tareas Moodle" los items cercanos (para los audios), usando las etiquetas.
function leerMoodleGuardado(ahoraMs) {
  var id = PropertiesService.getScriptProperties().getProperty(PROP_MOODLE_CALENDAR_ID);
  if (!id) return [];
  var cal = CalendarApp.getCalendarById(id);
  if (!cal) return [];
  var ds = inicioDiaMs(ahoraMs);
  var vistos = {};
  var items = [];
  cal.getEvents(new Date(ds - 2 * DIA_MS), new Date(ds + 10 * DIA_MS)).forEach(function (ev) {
    var it = itemDesdeEtiquetas(ev);
    if (!it || vistos['u:' + it.uid]) return;
    vistos['u:' + it.uid] = true;
    items.push(it);
  });
  return items;
}

// ===== Gemini.gs =====
// Voz principal con Gemini TTS (API Interactions). La clave va SOLO en la cabecera x-goog-api-key.
// Ningún error ni registro incluye cuerpos de respuesta ni la clave. Sin reintentos: cualquier fallo => VoiceRSS.

var URL_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/interactions';
var HZ_WAV_GEMINI = 24000;
var KBPS_MP3 = 64;
var BLOQUE_MP3 = 1152;
var HZ_MIN_WAV = 8000;
var HZ_MAX_WAV = 48000;

// Clave opcional: devuelve '' si no está configurada.
function leerClaveGemini() {
  var valor = PropertiesService.getScriptProperties().getProperty(PROP_GEMINI_KEY);
  if (valor === null || valor === undefined) return '';
  return String(valor).trim();
}

function dividirParaGemini(texto) {
  return dividirTexto(texto, LIMITE_CARACTERES_GEMINI, largoCaracteres);
}

// Pide el audio de un fragmento. Devuelve los bytes (con signo) del WAV.
function sintetizarGemini(fragmento, clave) {
  var cuerpo = {
    model: VOZ_GEMINI.modelo,
    input: [{
      type: 'user_input',
      content: [{
        type: 'text',
        text: fragmento,
        annotations: [{ type: 'speech_metadata', style: VOZ_GEMINI.estilo }]
      }]
    }],
    response_format: { type: 'audio', mime_type: 'audio/wav', sample_rate: HZ_WAV_GEMINI },
    generation_config: { speech_config: [{ voice: VOZ_GEMINI.voz }] }
  };
  var resp = peticionSegura(URL_GEMINI, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': clave },
    payload: JSON.stringify(cuerpo)
  }, 'Gemini');
  var json;
  try { json = JSON.parse(resp.getContentText('UTF-8')); } catch (e) { throw new Error('Gemini: respuesta ilegible'); }
  var datos = null;
  var pasos = json && Array.isArray(json.steps) ? json.steps : [];
  pasos.forEach(function (paso) {
    if (!paso || paso.type !== 'model_output' || !Array.isArray(paso.content)) return;
    paso.content.forEach(function (c) {
      if (c && c.type === 'audio' && typeof c.data === 'string' && c.data !== '') datos = c.data;
    });
  });
  if (datos === null) throw new Error('Gemini: respuesta sin audio');
  var bytes;
  try { bytes = Utilities.base64Decode(datos); } catch (e2) { throw new Error('Gemini: audio no válido'); }
  if (!bytes || bytes.length === 0) throw new Error('Gemini: respuesta sin audio');
  return bytes;
}

// ---------- WAV y MP3 ----------

function u16le(b, i) { return (b[i] & 255) | ((b[i + 1] & 255) << 8); }
function u32le(b, i) { return (b[i] & 255) + (b[i + 1] & 255) * 256 + (b[i + 2] & 255) * 65536 + (b[i + 3] & 255) * 16777216; }
function etiquetaChunk(b, i) { return String.fromCharCode(b[i] & 255, b[i + 1] & 255, b[i + 2] & 255, b[i + 3] & 255); }

// Lee un WAV PCM 16 bits mono. bytes: arreglo con signo. Devuelve {hz, muestras: Int16Array}.
function leerWav(bytes) {
  var n = bytes ? bytes.length : 0;
  if (n < 12 || etiquetaChunk(bytes, 0) !== 'RIFF' || etiquetaChunk(bytes, 8) !== 'WAVE') throw new Error('Gemini: el audio no es un WAV');
  var fmt = null;
  var datoIni = -1;
  var datoLargo = 0;
  var pos = 12;
  while (pos + 8 <= n) {
    var id = etiquetaChunk(bytes, pos);
    var tam = u32le(bytes, pos + 4);
    pos += 8;
    var disponible = n - pos;
    if (id === 'fmt ') {
      if (tam < 16 || disponible < 16) throw new Error('Gemini: WAV con formato incompleto');
      fmt = { formato: u16le(bytes, pos), canales: u16le(bytes, pos + 2), hz: u32le(bytes, pos + 4), bits: u16le(bytes, pos + 14) };
    } else if (id === 'data' && datoIni < 0) {
      if (tam === 0 || tam === 0xFFFFFFFF || tam > disponible) tam = disponible;
      datoIni = pos;
      datoLargo = tam;
    }
    pos += tam + (tam % 2);
  }
  if (!fmt) throw new Error('Gemini: WAV sin formato');
  if (datoIni < 0) throw new Error('Gemini: WAV sin datos');
  if (fmt.formato !== 1) throw new Error('Gemini: WAV no es PCM');
  if (fmt.bits !== 16) throw new Error('Gemini: WAV no es de 16 bits');
  if (fmt.canales !== 1) throw new Error('Gemini: WAV no es mono');
  if (fmt.hz < HZ_MIN_WAV || fmt.hz > HZ_MAX_WAV) throw new Error('Gemini: frecuencia de WAV no admitida');
  var total = Math.floor(datoLargo / 2);
  if (total === 0) throw new Error('Gemini: WAV sin muestras');
  var muestras = new Int16Array(total);
  for (var i = 0; i < total; i++) {
    var v = (bytes[datoIni + 2 * i] & 255) | ((bytes[datoIni + 2 * i + 1] & 255) << 8);
    muestras[i] = v >= 32768 ? v - 65536 : v;
  }
  return { hz: fmt.hz, muestras: muestras };
}

// Codifica a MP3 mono de 64 kbps. Devuelve un arreglo de bytes con signo (apto para Utilities.newBlob).
function wavAMp3(wav) {
  var segundos = wav.muestras.length / wav.hz;
  if (segundos > MAX_SEGUNDOS_MP3) throw new Error('Gemini: el audio dura más de ' + MAX_SEGUNDOS_MP3 + ' s');
  var salida = [];
  function volcar(trozo) {
    for (var k = 0; k < trozo.length; k++) salida.push(trozo[k]);
  }
  var codificador = new lamejs.Mp3Encoder(1, wav.hz, KBPS_MP3);
  for (var i = 0; i < wav.muestras.length; i += BLOQUE_MP3) {
    volcar(codificador.encodeBuffer(wav.muestras.subarray(i, i + BLOQUE_MP3)));
  }
  volcar(codificador.flush());
  if (!pareceMp3(bytesSinSigno(salida))) throw new Error('Gemini: la conversión a MP3 no es válida');
  return salida;
}

// ---------- Orquestación ----------

function comprobarTiempoGemini(opciones, reloj) {
  if (reloj() - opciones.inicioMs > TIEMPO_MAX_GEMINI_MS) throw new Error('Gemini: tiempo agotado');
}

// Sintetiza TODOS los fragmentos con Gemini. Cualquier fallo lanza error (el llamador usa VoiceRSS).
function sintetizarTodoGemini(texto, clave, opciones, ahoraMs, reloj) {
  var fragmentos = dividirParaGemini(texto);
  comprobarTiempoGemini(opciones, reloj);
  reservarUso(PROP_GEMINI_USO, LIMITE_PETICIONES_GEMINI_DIA, 'Gemini', fragmentos.length, ahoraMs);
  return fragmentos.map(function (f) {
    comprobarTiempoGemini(opciones, reloj);
    var wav = leerWav(sintetizarGemini(f, clave));
    comprobarTiempoGemini(opciones, reloj);
    return { texto: f, blob: Utilities.newBlob(wavAMp3(wav), 'audio/mpeg', 'audio.mp3') };
  });
}

// ===== Voz.gs =====
// Síntesis de voz con VoiceRSS (plan gratuito, sin Google Cloud). La clave va solo en el cuerpo POST.

var LIMITE_BYTES_TTS = 4500; // VoiceRSS admite hasta 100 KB por petición; se mantiene un margen prudente
var URL_VOICERSS = 'https://api.voicerss.org/';
var MIN_BYTES_MP3 = 200;

// ---------- Lógica pura ----------

function bytesUtf8(texto) {
  var total = 0;
  var s = String(texto);
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) total += 1;
    else if (c < 0x800) total += 2;
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xDC00 && s.charCodeAt(i + 1) <= 0xDFFF) {
      total += 4;
      i++;
    } else total += 3;
  }
  return total;
}

function largoCaracteres(texto) {
  return String(texto).length;
}

// Parte una palabra demasiado larga por carácter (puntos de código, sin partir pares sustitutos).
function partirPorCaracter(palabra, limite, medida) {
  var piezas = [];
  var actual = '';
  Array.from(palabra).forEach(function (ch) {
    if (actual !== '' && medida(actual + ch) > limite) {
      piezas.push(actual);
      actual = '';
    }
    actual += ch;
  });
  if (actual !== '') piezas.push(actual);
  return piezas;
}

function partirPorPalabras(frase, limite, medida) {
  var piezas = [];
  var actual = '';
  frase.trim().split(/\s+/).forEach(function (palabra) {
    if (medida(palabra) > limite) {
      if (actual !== '') { piezas.push(actual); actual = ''; }
      partirPorCaracter(palabra, limite, medida).forEach(function (p) { piezas.push(p); });
      return;
    }
    var candidato = actual === '' ? palabra : actual + ' ' + palabra;
    if (medida(candidato) <= limite) actual = candidato;
    else { piezas.push(actual); actual = palabra; }
  });
  if (actual !== '') piezas.push(actual);
  return piezas;
}

// Divide por frases con tope; respaldo por palabras y por carácter. medida: función de tamaño.
function dividirTexto(texto, limite, medida) {
  var t = String(texto).trim();
  if (t === '') return [];
  if (medida(t) <= limite) return [t];
  var frases = t.match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [t];
  var fragmentos = [];
  var actual = '';
  function vaciar() {
    var x = actual.trim();
    if (x !== '') fragmentos.push(x);
    actual = '';
  }
  frases.forEach(function (frase) {
    if (frase.trim() === '') return;
    if (medida(frase.trim()) > limite) {
      vaciar();
      partirPorPalabras(frase, limite, medida).forEach(function (p) { fragmentos.push(p); });
    } else if (medida(actual + frase) <= limite) {
      actual += frase;
    } else {
      vaciar();
      actual = frase;
    }
  });
  vaciar();
  return fragmentos;
}

function dividirParaVoz(texto) {
  return dividirTexto(texto, LIMITE_BYTES_TTS, bytesUtf8);
}

var RE_DIA_USO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

// Contador de uso: null si no existe, false si está corrupto, o {dia, n}.
function leerUsoGuardado(crudo) {
  if (crudo === null || crudo === undefined) return null;
  var dato;
  try { dato = JSON.parse(String(crudo)); } catch (e) { return false; }
  if (!dato || typeof dato !== 'object' || typeof dato.dia !== 'string' || !RE_DIA_USO.test(dato.dia)) return false;
  if (typeof dato.n !== 'number' || !isFinite(dato.n) || Math.floor(dato.n) !== dato.n || dato.n < 0) return false;
  return { dia: dato.dia, n: dato.n };
}

// Tras cambiar de zona, un registro de uso con fecha posterior al «hoy» nuevo dejaría el bot sin voz:
// se reescribe con la fecha de hoy conservando n. Un registro corrupto no se toca.
function ajustarUsoTrasCambioDeZona(ahoraMs) {
  var props = PropertiesService.getScriptProperties();
  var hoy = fechaIso(ahoraMs);
  [PROP_VOZ_USO, PROP_GEMINI_USO].forEach(function (nombre) {
    try {
      var uso = leerUsoGuardado(props.getProperty(nombre));
      if (uso && uso.dia > hoy) props.setProperty(nombre, JSON.stringify({ dia: hoy, n: uso.n }));
    } catch (e) {
      registrar('Comandos: no se pudo ajustar ' + nombre + ' (' + recortarDetalle(e) + ')');
    }
  });
}

// Evalúa el tope diario de peticiones. Falla seguro: dato ilegible o de un día futuro => no permitido.
function evaluarUsoVoz(crudo, dia, nuevas, limite) {
  var rechazo = { permitido: false, total: null };
  if (typeof dia !== 'string' || !RE_DIA_USO.test(dia)) return rechazo;
  if (typeof nuevas !== 'number' || !isFinite(nuevas) || Math.floor(nuevas) !== nuevas || nuevas < 0) return rechazo;
  var base = 0;
  var uso = leerUsoGuardado(crudo);
  if (uso === false) return rechazo;
  if (uso !== null) {
    if (uso.dia > dia) return rechazo;
    base = uso.dia === dia ? uso.n : 0;
  }
  var total = base + nuevas;
  return { permitido: total <= limite, total: total };
}

// Cuenta y guarda el uso ANTES de llamar al proveedor (no se devuelve aunque la llamada falle).
// propiedad: nombre de la propiedad del contador; etiqueta: prefijo de los mensajes ('Voz', 'Gemini').
function reservarUso(propiedad, limite, etiqueta, cantidadFragmentos, ahoraMs) {
  var dia = fechaIso(ahoraMs);
  var lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) throw new Error(etiqueta + ': no se pudo obtener el candado del contador');
  try {
    var props = PropertiesService.getScriptProperties();
    var crudo = props.getProperty(propiedad);
    var r = evaluarUsoVoz(crudo, dia, cantidadFragmentos, limite);
    if (!r.permitido) {
      if (r.total === null) throw new Error(etiqueta + ': el contador de uso no es válido');
      var errLimite = new Error(etiqueta + ': se alcanzó el límite diario de peticiones');
      errLimite.limiteVoz = true;
      throw errLimite;
    }
    try {
      props.setProperty(propiedad, JSON.stringify({ dia: dia, n: r.total }));
    } catch (e) {
      throw new Error(etiqueta + ': no se pudo guardar el contador de uso');
    }
  } finally {
    lock.releaseLock();
  }
}

// Bytes con signo (Apps Script) a 0-255.
function bytesSinSigno(contenido) {
  var r = [];
  for (var i = 0; i < contenido.length; i++) r.push(contenido[i] & 255);
  return r;
}

function pareceMp3(b) {
  if (b.length < MIN_BYTES_MP3) return false;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return true; // 'ID3'
  return b[0] === 0xFF && (b[1] & 0xE0) === 0xE0;
}

function empiezaPorError(b) {
  var marca = [0x45, 0x52, 0x52, 0x4F, 0x52]; // 'ERROR'
  if (b.length < marca.length) return false;
  for (var i = 0; i < marca.length; i++) if (b[i] !== marca[i]) return false;
  return true;
}

// ---------- Adaptadores ----------

function sintetizarFragmento(texto, clave) {
  var resp = peticionSegura(URL_VOICERSS, {
    method: 'post',
    payload: {
      key: clave,
      src: texto,
      hl: VOZ.idioma,
      v: VOZ.voz,
      c: 'MP3',
      f: VOZ.formato,
      r: String(VOZ.velocidad)
    }
  }, 'Voz síntesis');
  var bytes = bytesSinSigno(resp.getContent());
  if (!pareceMp3(bytes)) {
    // VoiceRSS responde errores con HTTP 200 y cuerpo "ERROR: ...": nunca se incluye el cuerpo.
    if (empiezaPorError(bytes)) throw new Error('Voz síntesis: VoiceRSS rechazó la petición');
    throw new Error('Voz síntesis: respuesta sin audio');
  }
  return Utilities.newBlob(resp.getContent(), 'audio/mpeg', 'audio.mp3');
}

// VoiceRSS: sintetiza TODOS los fragmentos. Devuelve [{texto, blob}].
function sintetizarTodoVoiceRss(texto, ahoraMs) {
  var clave = leerPropiedades([PROP_VOICERSS_KEY])[PROP_VOICERSS_KEY];
  var fragmentos = dividirParaVoz(texto);
  reservarUso(PROP_VOZ_USO, LIMITE_PETICIONES_VOZ_DIA, 'Voz', fragmentos.length, ahoraMs);
  return fragmentos.map(function (f) {
    return { texto: f, blob: sintetizarFragmento(f, clave) };
  });
}

// Sintetiza TODOS los fragmentos antes de enviar ninguno. Devuelve [{texto, blob}].
// Orden: Gemini (si hay GEMINI_KEY) -> VoiceRSS -> el llamador envía texto si esto lanza.
// opciones: {ahoraMs, inicioMs, reloj, forzarFalloVoz, forzarFalloGemini}; se anotan proveedorUsado y msConversion.
function sintetizarTodo(texto, opciones) {
  opciones = opciones || {};
  if (opciones.forzarFalloVoz) throw new Error('Voz: fallo simulado');
  var reloj = opciones.reloj || function () { return Date.now(); };
  var t0 = reloj();
  var ahoraMs = typeof opciones.ahoraMs === 'number' ? opciones.ahoraMs : Date.now();
  if (typeof opciones.inicioMs !== 'number') opciones.inicioMs = t0;
  opciones.proveedorUsado = null;
  var partes = null;
  if (opciones.forzarFalloGemini) {
    registrar('Voz: Gemini omitido por simulacro, se usa VoiceRSS');
  } else {
    var claveGemini = leerClaveGemini();
    if (claveGemini === '') {
      registrar('Voz: ' + PROP_GEMINI_KEY + ' no está configurada, se usa VoiceRSS');
    } else {
      try {
        partes = sintetizarTodoGemini(texto, claveGemini, opciones, ahoraMs, reloj);
        opciones.proveedorUsado = 'Gemini';
      } catch (e) {
        registrar('Voz: Gemini no disponible, se usa VoiceRSS (' + String(e.message).substring(0, 120) + ')');
      }
    }
  }
  if (!partes) {
    partes = sintetizarTodoVoiceRss(texto, ahoraMs);
    opciones.proveedorUsado = 'VoiceRSS';
  }
  opciones.msConversion = reloj() - t0;
  return partes;
}

// ===== Telegram.gs =====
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

// ===== Comandos.gs =====
// Comandos de Telegram: lee los mensajes del dueño cada pocos minutos y ajusta la configuración.
// Solo se atiende el chat privado del dueño; lo demás se ignora en silencio.

var MENSAJE_NO_ENTENDIDO = 'No entendí ese mensaje. Escribe /ayuda para ver los comandos.';
var MENSAJE_ERROR_GENERICO = 'No pude completar ese comando. Inténtalo de nuevo más tarde.';
var MENSAJE_OCUPADO = 'Estoy ocupado con otro envío. Inténtalo en unos minutos.';
var MENSAJE_REINTENTAR = 'Estuve ocupado con otro envío. Vuelve a pedirlo en unos minutos.';
var MAX_MS_ANTES_DE_PEDIDOS = 120000; // pasado este tiempo desde el inicio de la revisión no se atienden /hoy ni /semana
var NINGUNO_TODAVIA = 'ninguno todavía';

var TEXTO_ESPERA_SONDEO = 'Puedo tardar uno o dos minutos en responder.';
var TEXTO_ESPERA_RAPIDO = 'Respondo en unos segundos; los audios tardan un poco más.';

var TEXTO_AYUDA = [
  'Comandos disponibles:',
  '/estado - ver tu configuración. Ejemplo: /estado',
  '/nombre - cambiar cómo te llamo. Ejemplo: /nombre Alex (sin nombre lo borra)',
  '/hora - hora del audio diario. Ejemplo: /hora 6:30',
  '/ciudad - ciudad para el clima. Ejemplo: /ciudad Cuenca, Ecuador',
  '/despedida - frase final del audio diario. Ejemplo: /despedida Éxitos hoy (sin texto vuelve a la predeterminada)',
  '/despedida_semana - frase final del resumen semanal. Ejemplo: /despedida_semana Buena semana',
  '/hoy - recibir ahora el audio de hoy. Ejemplo: /hoy',
  '/semana - recibir ahora el resumen de la semana. Ejemplo: /semana',
  '/ayuda - mostrar esta lista. Ejemplo: /ayuda',
  ''
].join('\n');

// La última línea de la ayuda depende del modo de respuesta.
function textoAyuda() {
  return TEXTO_AYUDA + '\n' + (webhookActivo() ? TEXTO_ESPERA_RAPIDO : TEXTO_ESPERA_SONDEO);
}

// ---------- Utilidades ----------

// Error pensado para mostrarse tal cual al usuario.
function errorUsuario(mensaje) {
  var e = new Error(mensaje);
  e.paraUsuario = true;
  return e;
}

// validarAjuste con el error marcado para el usuario.
function validarParaUsuario(nombre, valor) {
  try {
    return validarAjuste(nombre, valor);
  } catch (e) {
    throw errorUsuario(e.message);
  }
}

// {nombrePropiedad: valorCrudoOnull} de las propiedades indicadas.
function capturarPropiedades(nombres) {
  var props = PropertiesService.getScriptProperties();
  var res = {};
  nombres.forEach(function (n) { res[n] = props.getProperty(n); });
  return res;
}

function restaurarPropiedades(guardado) {
  var props = PropertiesService.getScriptProperties();
  Object.keys(guardado).forEach(function (n) {
    if (guardado[n] === null || guardado[n] === undefined) props.deleteProperty(n);
    else props.setProperty(n, guardado[n]);
  });
  olvidarConfig();
}

// Guarda ajustes, rehace los disparadores y, si algo falla, lo deja todo como estaba.
// cambios: {ajuste: valor}. opc: {
//   extras: propiedades adicionales que también se restauran (p. ej. el caché del clima),
//   antesDeRehacer: función que prepara el nuevo estado (p. ej. borrar ese caché),
//   rehacer: función que crea los disparadores con los ajustes vigentes,
//   logFallo: texto del registro si falla, mensajeFallo: función que da el texto para el usuario }.
// Si rehacer falla: restaura las propiedades previas (también las que no existían) y vuelve a intentar
// rehacer los disparadores con los ajustes anteriores; luego lanza un error para el usuario.
function guardarYRehacerDisparadores(cambios, opc) {
  var nombres = Object.keys(cambios).map(function (k) { return PROPIEDADES_AJUSTES[k]; }).concat(opc.extras || []);
  var antes = capturarPropiedades(nombres);
  guardarAjustes(cambios);
  try {
    if (opc.antesDeRehacer) opc.antesDeRehacer();
    opc.rehacer();
  } catch (e) {
    restaurarPropiedades(antes);
    registrar(opc.logFallo + ' (' + recortarDetalle(e) + ')');
    try {
      opc.rehacer();
    } catch (e2) {
      registrar('Comandos: no se pudieron restablecer los disparadores anteriores (' + recortarDetalle(e2) + ')');
    }
    throw errorUsuario(opc.mensajeFallo());
  }
}

// Texto «n de límite» del uso de hoy.
function textoUsoDeHoy(crudo, hoy, limite) {
  var uso = leerUsoGuardado(crudo);
  if (uso === false) return 'no disponible';
  return (uso !== null && uso.dia === hoy ? uso.n : 0) + ' de ' + limite;
}

// ---------- Interpretación ----------

// {comando, args} o null si el texto no es un comando. Acepta mayúsculas, /comando@Bot y espacios extra.
function interpretarComando(texto) {
  if (typeof texto !== 'string') return null;
  var t = texto.trim();
  if (t.charAt(0) !== '/') return null;
  var m = /^\/([A-Za-z0-9_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/.exec(t);
  if (!m) return null;
  return { comando: m[1].toLowerCase(), args: (m[2] || '').replace(/\s+/g, ' ').trim() };
}

// ---------- Comandos (cada uno devuelve el texto de respuesta o null) ----------

function comandoAyuda() {
  return textoAyuda();
}

function comandoEstado() {
  var props = PropertiesService.getScriptProperties();
  var c = config();
  var ahoraMs = Date.now();
  var hoy = fechaIso(ahoraMs);
  var cache = null;
  try { cache = JSON.parse(props.getProperty(PROP_CLIMA_CACHE)); } catch (e) { cache = null; }
  var hayClima = !!(cache && typeof cache === 'object' && cache[hoy]);
  var presente = function (nombre) { return !_estaAusente(props.getProperty(nombre)); };
  var ultimo = function (tipo) { return props.getProperty(propEnviado(tipo)) || NINGUNO_TODAVIA; };
  return [
    'Estado del bot',
    'Nombre: ' + (c.nombre || 'sin nombre'),
    'Ciudad: ' + c.ciudad + ' (zona ' + c.zona + ')',
    'Hora de envío: ' + textoHora(),
    webhookActivo() ? 'Respuesta a comandos: modo rápido' : 'Respuesta a comandos: revisión cada ' + MINUTOS_REVISION_COMANDOS + ' min',
    'Uso de hoy, Gemini: ' + textoUsoDeHoy(props.getProperty(PROP_GEMINI_USO), hoy, LIMITE_PETICIONES_GEMINI_DIA),
    'Uso de hoy, VoiceRSS: ' + textoUsoDeHoy(props.getProperty(PROP_VOZ_USO), hoy, LIMITE_PETICIONES_VOZ_DIA),
    'Último envío diario: ' + ultimo('dia'),
    'Último envío semanal: ' + ultimo('semana'),
    'Pronóstico guardado para hoy: ' + (hayClima ? 'sí' : 'no'),
    'Gemini configurado: ' + (presente(PROP_GEMINI_KEY) ? 'sí' : 'no'),
    'Moodle configurado: ' + (presente(PROP_MOODLE_ICS_URL) ? 'sí' : 'no')
  ].join('\n');
}

function comandoNombre(args) {
  if (args === '') {
    guardarAjustes({ nombre: null });
    return 'Listo. Ya no te llamaré por tu nombre.';
  }
  var nombre = validarParaUsuario('nombre', args);
  guardarAjustes({ nombre: nombre });
  return 'Listo. Te llamaré ' + nombre + '.';
}

function comandoDespedida(clave, etiqueta) {
  return function (args) {
    if (args === '') {
      var borrar = {};
      borrar[clave] = null;
      guardarAjustes(borrar);
      return 'Listo. Volví a la despedida predeterminada ' + etiqueta + '.';
    }
    var texto = validarParaUsuario(clave, args);
    var cambio = {};
    cambio[clave] = texto;
    guardarAjustes(cambio);
    return 'Listo. La despedida ' + etiqueta + ' ahora es: ' + texto;
  };
}

// El disparador puede variar unos 15 minutos: de 23:45 a 0:15 el audio podría salir con la fecha de otro día.
var MINUTO_MAX_INICIO_VEDADO = 15; // 0:15
var MINUTO_MIN_FIN_VEDADO = 23 * 60 + 45; // 23:45

function comandoHora(args) {
  var uso = 'Escribe la hora así: /hora 6:30 (formato H:MM o HH:MM, de 0:16 a 23:44).';
  var m = /^(\d{1,2}):(\d{2})$/.exec(args);
  if (!m) throw errorUsuario(uso);
  var hora = validarParaUsuario('hora', Number(m[1]));
  var minuto = validarParaUsuario('minuto', Number(m[2]));
  var total = hora * 60 + minuto;
  if (total <= MINUTO_MAX_INICIO_VEDADO || total >= MINUTO_MIN_FIN_VEDADO) {
    throw errorUsuario('Elige una hora entre 0:16 y 23:44. Cerca de la medianoche el audio podría llegar con fecha de otro día.');
  }
  guardarYRehacerDisparadores({ hora: hora, minuto: minuto }, {
    rehacer: recrearDisparadorEnvio,
    logFallo: 'Comandos: no se pudo recrear el disparador diario',
    mensajeFallo: function () { return 'No pude cambiar la hora porque falló el disparador. Conservé la hora anterior (' + textoHora() + ').'; }
  });
  return 'Listo. El audio llegará cada día hacia las ' + hora + ':' + dosDigitos(minuto) +
    ' (el disparador puede variar unos 15 minutos).';
}

// ---- /ciudad ----

var EJEMPLO_CIUDAD = '/ciudad Cuenca, Ecuador';

function etiquetaDeLugar(r) {
  var partes = [r.name, r.admin1, r.country].filter(function (p) { return typeof p === 'string' && p.trim() !== ''; });
  return partes.join(', ');
}

// Convierte los resultados del geocodificador en opciones válidas; descarta los inválidos.
function opcionesDeGeocodificacion(json) {
  var lista = json && Array.isArray(json.results) ? json.results : [];
  var opciones = [];
  lista.forEach(function (r) {
    try {
      if (!r || typeof r.latitude !== 'number' || typeof r.longitude !== 'number') return;
      var op = {
        ciudad: validarAjuste('ciudad', r.name),
        latitud: validarAjuste('latitud', r.latitude),
        longitud: validarAjuste('longitud', r.longitude),
        zona: validarAjuste('zona', r.timezone)
      };
      op.etiqueta = etiquetaDeLugar(r) || op.ciudad;
      opciones.push(op);
    } catch (e) {
      // resultado descartado
    }
  });
  return opciones;
}

function buscarCiudades(nombre) {
  var url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(nombre) +
    '&count=5&language=es&format=json';
  var resp = peticionSegura(url, { method: 'get' }, 'Geocodificación');
  var json;
  try { json = JSON.parse(resp.getContentText('UTF-8')); } catch (e) { throw new Error('Geocodificación: respuesta ilegible'); }
  return opcionesDeGeocodificacion(json);
}

// op: {ciudad, latitud, longitud, zona, etiqueta}. Guarda los 4 ajustes juntos y rehace disparadores y clima.
function aplicarCiudad(op) {
  var props = PropertiesService.getScriptProperties();
  var cambios = { ciudad: op.ciudad, latitud: op.latitud, longitud: op.longitud, zona: op.zona };
  Object.keys(cambios).forEach(function (k) { validarParaUsuario(k, cambios[k]); });
  guardarYRehacerDisparadores(cambios, {
    extras: [PROP_CLIMA_CACHE],
    antesDeRehacer: function () { props.deleteProperty(PROP_CLIMA_CACHE); },
    rehacer: function () {
      recrearDisparadorEnvio();
      recrearDisparadorPrecarga();
    },
    logFallo: 'Comandos: no se pudieron recrear los disparadores',
    mensajeFallo: function () { return 'No pude cambiar la ciudad porque falló el disparador. Conservé la ciudad anterior (' + config().ciudad + ').'; }
  });
  ajustarUsoTrasCambioDeZona(Date.now());
  props.deleteProperty(PROP_CIUDAD_OPCIONES);
  precargarClima();
  return 'Listo. Ciudad: ' + (op.etiqueta || op.ciudad) + ' (zona ' + op.zona + '). El audio llegará hacia las ' + textoHora() + ', hora local.';
}

function comandoCiudad(args) {
  var props = PropertiesService.getScriptProperties();
  if (args === '') {
    return 'Tu ciudad actual es ' + config().ciudad + ' (zona ' + config().zona + ').\nPara cambiarla escribe, por ejemplo: ' + EJEMPLO_CIUDAD;
  }
  if (/^\d$/.test(args)) {
    var guardadas = null;
    try { guardadas = JSON.parse(props.getProperty(PROP_CIUDAD_OPCIONES)); } catch (e) { guardadas = null; }
    if (!Array.isArray(guardadas) || guardadas.length === 0) {
      throw errorUsuario('No tengo una lista de ciudades para elegir. Escribe primero el nombre, por ejemplo: ' + EJEMPLO_CIUDAD);
    }
    var n = Number(args);
    if (n < 1 || n > guardadas.length) {
      throw errorUsuario('Elige un número entre 1 y ' + guardadas.length + ', por ejemplo: /ciudad 1');
    }
    var elegida = guardadas[n - 1];
    if (!elegida || typeof elegida !== 'object') throw errorUsuario('Esa opción ya no es válida. Busca la ciudad de nuevo, por ejemplo: ' + EJEMPLO_CIUDAD);
    return aplicarCiudad(elegida);
  }
  var nombre = validarParaUsuario('ciudad', args);
  var opciones = buscarCiudades(nombre);
  if (opciones.length === 0) {
    throw errorUsuario('No encontré esa ciudad. Prueba con el nombre y el país, por ejemplo: ' + EJEMPLO_CIUDAD);
  }
  if (opciones.length === 1) return aplicarCiudad(opciones[0]);
  props.setProperty(PROP_CIUDAD_OPCIONES, JSON.stringify(opciones));
  var lineas = opciones.map(function (o, i) { return (i + 1) + '. ' + o.etiqueta; });
  return 'Encontré varias ciudades:\n' + lineas.join('\n') + '\nElige una escribiendo, por ejemplo: /ciudad 2';
}

// ---- /hoy y /semana ----

function comandoEnvio(tipo) {
  return function (args, ctx) {
    ctx.envios[tipo] = true;
    return null;
  };
}

var COMANDOS = {
  ayuda: comandoAyuda,
  start: comandoAyuda,
  estado: comandoEstado,
  nombre: comandoNombre,
  hora: comandoHora,
  despedida: comandoDespedida('despedidaDia', 'del día'),
  despedida_semana: comandoDespedida('despedidaSemana', 'semanal'),
  ciudad: comandoCiudad,
  hoy: comandoEnvio('dia'),
  semana: comandoEnvio('semana')
};

// ---------- Proceso ----------

function enviarRespuesta(texto) {
  try {
    enviarTexto(texto);
  } catch (e) {
    registrar('Comandos: no se pudo enviar la respuesta (' + recortarDetalle(e) + ')');
  }
}

function esMensajeDelDueno(msg, chatId) {
  return !!(msg && msg.chat && msg.chat.type === 'private' && String(msg.chat.id) === chatId &&
    msg.from && String(msg.from.id) === String(msg.chat.id));
}

function procesarMensaje(msg, ctx) {
  if (!esMensajeDelDueno(msg, ctx.chatId)) {
    registrar('Comandos: mensaje de otro chat ignorado');
    return;
  }
  var cmd = interpretarComando(msg.text);
  var handler = cmd && Object.prototype.hasOwnProperty.call(COMANDOS, cmd.comando) ? COMANDOS[cmd.comando] : null;
  if (!handler) {
    if (!ctx.avisoNoEntendido) {
      ctx.avisoNoEntendido = true;
      enviarRespuesta(MENSAJE_NO_ENTENDIDO);
    }
    return;
  }
  var texto;
  try {
    texto = handler(cmd.args, ctx);
  } catch (e) {
    if (e && e.paraUsuario) {
      texto = e.message;
    } else {
      registrar('Comandos: falló /' + cmd.comando + ' (' + recortarDetalle(e) + ')');
      texto = MENSAJE_ERROR_GENERICO;
    }
  }
  if (texto) enviarRespuesta(texto);
}

// Lee y procesa los mensajes con el candado tomado. Nunca lanza.
function procesarMensajesNuevos(ctx) {
  try {
    ctx.chatId = leerPropiedades([PROP_TELEGRAM_CHAT_ID])[PROP_TELEGRAM_CHAT_ID];
    var mensajes = leerMensajesNuevos();
    mensajes.forEach(function (msg) {
      try {
        procesarMensaje(msg, ctx);
      } catch (e) {
        registrar('Comandos: error al procesar un mensaje (' + recortarDetalle(e) + ')');
      }
    });
  } catch (e2) {
    registrar('Comandos: no se pudieron leer los mensajes (' + recortarDetalle(e2) + ')');
  }
}

// /hoy y /semana juntos en una sola ejecución (una sola sincronización de Moodle), en orden semana, dia.
function atenderPedidosDeEnvio(ctx, inicioMs) {
  var tipos = ['semana', 'dia'].filter(function (t) { return ctx.envios[t]; });
  if (tipos.length === 0) return;
  if (Date.now() - inicioMs > MAX_MS_ANTES_DE_PEDIDOS) {
    enviarRespuesta(MENSAJE_REINTENTAR);
    return;
  }
  enviarRespuesta('Preparando tu audio…');
  try {
    if (ejecutarEnvios({ sinMarcar: true, tipos: tipos, inicioMs: inicioMs }) === false) enviarRespuesta(MENSAJE_OCUPADO);
  } catch (e) {
    registrar('Comandos: falló el envío pedido (' + recortarDetalle(e) + ')');
    enviarRespuesta(MENSAJE_ERROR_GENERICO);
  }
}

// Handler del disparador de revisión. No lanza, salvo una excepción: si el envío diario pendiente falló,
// termina de atender todo lo demás y al final lanza ese error (ya redactado por ejecutarEnvios, sin datos
// sensibles) para que Google envíe su correo de fallo, igual que con el disparador diario.
function revisarComandos() {
  var inicioMs = Date.now();
  var ctx = { chatId: '', envios: {}, avisoNoEntendido: false };
  var errorEnvioPendiente = null;
  try {
    if (webhookActivo()) {
      // Modo rápido: los mensajes llegan por doPost y getUpdates no se puede usar; solo se retoma el envío pendiente.
      errorEnvioPendiente = atenderEnvioPendiente(inicioMs);
    } else {
      var lock = LockService.getScriptLock();
      if (!lock.tryLock(5000)) {
        registrar('Comandos: otra ejecución tiene el candado; se revisa en la próxima.');
        return;
      }
      try {
        procesarMensajesNuevos(ctx);
      } finally {
        try { lock.releaseLock(); } catch (e) { registrar('Comandos: no se pudo liberar el candado (' + recortarDetalle(e) + ')'); }
      }
      // Fuera del candado: ejecutarEnvios toma el suyo.
      errorEnvioPendiente = atenderEnvioPendiente(inicioMs);
      atenderPedidosDeEnvio(ctx, inicioMs);
    }
  } catch (e2) {
    registrar('Comandos: error inesperado (' + recortarDetalle(e2) + ')');
  }
  if (errorEnvioPendiente) throw errorEnvioPendiente;
}

// ===== Webhook.gs =====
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

// ===== Principal.gs =====
// Orquestación: audios diarios, semanal de los lunes y gestión del disparador.

var HANDLER_DISPARADOR = 'enviarAudiosDiarios';
var HANDLER_PRECARGA_CLIMA = 'precargarClima';
var HANDLER_COMANDOS = 'revisarComandos';
var AVISO_LIMITE_VOZ = '(Audio en pausa: se alcanzó el límite diario de voz.)';

// Función del disparador. Recibe un objeto evento que se ignora: el "ahora" real se toma aquí.
// Si otro proceso tenía el candado (p. ej. un /hoy justo antes de la hora), deja el envío pendiente
// para que revisarComandos lo retome ese mismo día.
function enviarAudiosDiarios(eventoDisparador) {
  var ahoraMs = Date.now();
  if (ejecutarEnvios({ ahoraMs: ahoraMs }) === false) {
    try {
      PropertiesService.getScriptProperties().setProperty(PROP_ENVIO_PENDIENTE, fechaIso(ahoraMs));
      registrar('Envío diario pendiente: se reintentará en la próxima revisión de comandos.');
    } catch (e) {
      registrar('No se pudo guardar el envío pendiente (' + recortarDetalle(e) + ')');
    }
  }
}

// Reintenta el envío diario que no pudo ejecutarse por el candado. Nunca lanza.
// Devuelve el error del envío si falló (ya redactado por ejecutarEnvios) o null; la propiedad pendiente se borra igual.
function atenderEnvioPendiente(inicioMs) {
  try {
    var props = PropertiesService.getScriptProperties();
    var pendiente = props.getProperty(PROP_ENVIO_PENDIENTE);
    if (pendiente === null || pendiente === undefined) return null;
    var ahoraMs = Date.now();
    if (String(pendiente) !== fechaIso(ahoraMs)) {
      props.deleteProperty(PROP_ENVIO_PENDIENTE);
      registrar('Comandos: envío pendiente de otro día descartado.');
      return null;
    }
    try {
      if (ejecutarEnvios({ ahoraMs: ahoraMs, inicioMs: inicioMs }) === true) props.deleteProperty(PROP_ENVIO_PENDIENTE);
    } catch (e) {
      props.deleteProperty(PROP_ENVIO_PENDIENTE);
      registrar('Comandos: el envío pendiente falló (' + recortarDetalle(e) + ')');
      return e;
    }
  } catch (e2) {
    registrar('Comandos: no se pudo atender el envío pendiente (' + recortarDetalle(e2) + ')');
  }
  return null;
}

// Envía el mensaje como voz; si la voz falla, como texto. Lanza error solo si ni el texto llega.
function entregarMensaje(texto, opciones) {
  var partes = null;
  var avisoLimite = false;
  try {
    partes = sintetizarTodo(texto, opciones);
  } catch (e) {
    avisoLimite = !!e.limiteVoz;
    registrar('Voz: fallo de síntesis, se enviará texto (' + String(e.message).substring(0, 120) + ')');
  }
  if (!partes || partes.length === 0) {
    enviarTexto(avisoLimite ? texto + '\n\n' + AVISO_LIMITE_VOZ : texto);
    return 'texto';
  }
  for (var i = 0; i < partes.length; i++) {
    try {
      enviarVoz(partes[i].blob);
    } catch (e2) {
      registrar('Voz: fallo al enviar la nota ' + (i + 1) + ', se enviará el resto como texto (' + String(e2.message).substring(0, 120) + ')');
      enviarTexto(partes.slice(i).map(function (p) { return p.texto; }).join(' '));
      return 'texto';
    }
  }
  return 'voz';
}

function construirTextoDeTipo(tipo, ahoraMs, moodle, opciones) {
  var vacio = !!opciones.forzarDiaVacio;
  var items = vacio ? [] : moodle;
  if (tipo === 'semana') {
    return agregarDespedida(construirTextoSemana({ ahoraMs: ahoraMs, eventos: vacio ? [] : leerEventosSemana(ahoraMs), moodle: items }), config().despedidaSemana);
  }
  var clima = climaOrespaldo(opciones, ahoraMs);
  var eventosDia = vacio ? [] : leerEventosDia(ahoraMs);
  var titulos = titulosDeEventos(eventosDia);
  if (!vacio) {
    try {
      titulos = titulos.concat(titulosDeEventos(leerEventosSemana(ahoraMs)));
    } catch (e) {
      registrar('Calendario: no se pudo leer la semana para resolver materias (' + String(e.message).substring(0, 120) + ')');
    }
  }
  return agregarDespedida(construirTextoDia({ ahoraMs: ahoraMs, clima: clima, eventos: eventosDia, moodle: items, titulosCalendario: titulos }), despedidaDelDia());
}

// Devuelve false si no pudo tomar el candado y true en los demás casos sin error.
// opciones: {ahoraMs, tipos, sinMarcar, forzarFalloVoz, forzarFalloGemini, inicioMs, reloj, forzarFalloClima, forzarDiaVacio}
function ejecutarEnvios(opciones) {
  opciones = opciones || {};
  var ahoraMs = typeof opciones.ahoraMs === 'number' ? opciones.ahoraMs : Date.now();
  if (typeof opciones.inicioMs !== 'number') opciones.inicioMs = (opciones.reloj || Date.now)();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    registrar('Otra ejecución está en curso; se omite esta.');
    return false;
  }
  var errores = [];
  try {
    var hoy = fechaIso(ahoraMs);
    var props = PropertiesService.getScriptProperties();
    var tipos = opciones.tipos || (esLunes(ahoraMs) ? ['semana', 'dia'] : ['dia']);
    var pendientes = tipos.filter(function (t) {
      return opciones.sinMarcar || props.getProperty(propEnviado(t)) !== hoy;
    });
    if (pendientes.length === 0) {
      registrar('Nada pendiente: ya se envió hoy.');
      return true;
    }

    var moodle = [];
    try {
      sincronizarMoodle(ahoraMs);
    } catch (e) {
      registrar('Moodle: la sincronización falló (' + String(e.message).substring(0, 120) + ')');
    }
    try {
      moodle = leerMoodleGuardado(ahoraMs);
    } catch (e2) {
      registrar('Moodle: no se pudo leer lo guardado (' + String(e2.message).substring(0, 120) + ')');
    }

    pendientes.forEach(function (tipo) {
      try {
        var texto = construirTextoDeTipo(tipo, ahoraMs, moodle, opciones);
        entregarMensaje(texto, opciones);
        if (!opciones.sinMarcar) props.setProperty(propEnviado(tipo), hoy);
      } catch (e3) {
        errores.push(tipo + ': ' + String(e3.message).substring(0, 160));
        registrar('Falló el envío "' + tipo + '": ' + String(e3.message).substring(0, 160));
      }
    });
  } finally {
    lock.releaseLock();
  }
  if (errores.length > 0) throw new Error('Fallaron envíos del bot: ' + errores.join(' | '));
  return true;
}

// Hora local (0-23) en config().zona que corresponde a HORA_UTC_PRECARGA_CLIMA UTC del día de ahoraMs (21 en Guayaquil).
function horaLocalPrecarga(ahoraMs) {
  var base = Math.floor(ahoraMs / DIA_MS) * DIA_MS + HORA_UTC_PRECARGA_CLIMA * 3600000;
  return partesLocales(base).hora;
}

function triggersDeHandler(handler) {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === handler; });
}

// Crea primero el disparador nuevo y después borra los anteriores del mismo handler,
// para no quedarse sin disparador si falla la creación.
// configurar recibe el builder (ya con timeBased()) y devuelve el builder configurado.
function reemplazarDisparador(handler, configurar) {
  var anteriores = triggersDeHandler(handler);
  configurar(ScriptApp.newTrigger(handler).timeBased()).create();
  anteriores.forEach(function (t) {
    try {
      ScriptApp.deleteTrigger(t);
    } catch (e) {
      registrar('No se pudo borrar un disparador anterior (' + String(e && e.message).substring(0, 80) + ')');
    }
  });
}

function reemplazarDisparadorDiario(handler, hora, minuto) {
  reemplazarDisparador(handler, function (b) {
    return b.everyDays(1).atHour(hora).nearMinute(minuto).inTimezone(config().zona);
  });
}

function recrearDisparadorEnvio() {
  reemplazarDisparadorDiario(HANDLER_DISPARADOR, config().hora, config().minuto);
  registrar('Disparador diario creado (hacia las ' + config().hora + ':' + dosDigitos(config().minuto) + ').');
}

function recrearDisparadorPrecarga() {
  var horaPrecarga = horaLocalPrecarga(Date.now());
  reemplazarDisparadorDiario(HANDLER_PRECARGA_CLIMA, horaPrecarga, 0);
  registrar('Disparador de precarga del clima creado (hacia las ' + horaPrecarga + ':00).');
}

function recrearDisparadorComandos() {
  var minutos = webhookActivo() ? MINUTOS_REVISION_CON_WEBHOOK : MINUTOS_REVISION_COMANDOS;
  reemplazarDisparador(HANDLER_COMANDOS, function (b) { return b.everyMinutes(minutos); });
  registrar('Disparador de comandos creado (cada ' + minutos + ' min).');
}

function textoBienvenida() {
  var c = config();
  return [
    '¡' + saludoHola() + '! El bot está listo.',
    'El audio llegará cada día hacia las ' + textoHora() + ' (hora de ' + c.ciudad + ').',
    'Los lunes recibirás también el resumen de la semana.',
    'Escribe /ayuda para ver los comandos.'
  ].join('\n');
}

// Instala todo en un paso: disparadores, descarte de mensajes viejos, precarga del clima y bienvenida.
function crearDisparador() {
  leerPropiedades([PROP_TELEGRAM_TOKEN, PROP_TELEGRAM_CHAT_ID]); // falla antes de tocar disparadores
  recrearDisparadorEnvio();
  recrearDisparadorPrecarga();
  if (!webhookActivo()) descartarMensajesAnteriores(); // con webhook no existe getUpdates
  recrearDisparadorComandos();
  precargarClima();
  try {
    enviarTexto(textoBienvenida());
  } catch (e) {
    registrar('No se pudo enviar la bienvenida (' + String(e && e.message).substring(0, 120) + ')');
    throw new Error('Los disparadores quedaron creados, pero no se pudo enviar el mensaje de bienvenida. Revisa TELEGRAM_TOKEN y TELEGRAM_CHAT_ID, y que le hayas escrito al bot.');
  }
}

function eliminarDisparador() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var h = t.getHandlerFunction();
    if (h === HANDLER_DISPARADOR || h === HANDLER_PRECARGA_CLIMA || h === HANDLER_COMANDOS) ScriptApp.deleteTrigger(t);
  });
}

// ===== Pruebas.gs =====
// Pruebas manuales (se ejecutan desde el editor de Apps Script). Ninguna marca ENVIADO_*.

function probarLecturaHoy() {
  var ahora = Date.now();
  var moodle = [];
  try { moodle = leerMoodleGuardado(ahora); } catch (e) { registrar('Moodle no legible: ' + e.message); }
  registrar(construirTextoDia({ ahoraMs: ahora, clima: 'clima omitido en esta prueba', eventos: leerEventosDia(ahora), moodle: moodle }));
}

function probarVoz() {
  var opciones = {};
  var res = entregarMensaje(saludoHola() + ', esta es una prueba de voz.', opciones);
  registrar('Voz: resultado ' + res + ', proveedor ' + (opciones.proveedorUsado || 'ninguno') +
    ', conversión ' + (typeof opciones.msConversion === 'number' ? opciones.msConversion + ' ms' : 'no completada'));
}

function verUsoVoz() {
  var props = PropertiesService.getScriptProperties();
  var dia = fechaIso(Date.now());
  [['VoiceRSS', PROP_VOZ_USO, LIMITE_PETICIONES_VOZ_DIA], ['Gemini', PROP_GEMINI_USO, LIMITE_PETICIONES_GEMINI_DIA]].forEach(function (c) {
    var r = evaluarUsoVoz(props.getProperty(c[1]), dia, 0, c[2]);
    registrar('Voz ' + c[0] + ': día ' + dia + ', peticiones usadas ' + (r.total === null ? 'contador no válido' : r.total) + ' de ' + c[2]);
  });
}

function probarAudioDia() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'] });
}

function probarAudioSemana() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['semana'] });
}

function probarClima() {
  registrar(climaOrespaldo({}));
}

function verClimaGuardado() {
  registrar('Clima guardado: ' + (PropertiesService.getScriptProperties().getProperty(PROP_CLIMA_CACHE) || 'nada'));
}

function probarMoodle() {
  var c = sincronizarMoodle(Date.now());
  registrar('Moodle: ' + JSON.stringify(c));
}

function simularLunes() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['semana', 'dia'] });
}

function simularFallaVoz() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarFalloVoz: true });
}

function simularFallaGemini() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarFalloGemini: true });
}

function simularFallaClima() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarFalloClima: true });
}

function simularDiaVacio() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarDiaVacio: true });
}
