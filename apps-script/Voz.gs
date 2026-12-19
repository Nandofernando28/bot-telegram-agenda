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
