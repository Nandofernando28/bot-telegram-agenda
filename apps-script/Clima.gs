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
