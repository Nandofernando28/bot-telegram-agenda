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
