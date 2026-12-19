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
