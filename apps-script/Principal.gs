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
