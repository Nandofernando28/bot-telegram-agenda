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
