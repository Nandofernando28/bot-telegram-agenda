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
