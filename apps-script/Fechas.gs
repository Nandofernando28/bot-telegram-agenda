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
