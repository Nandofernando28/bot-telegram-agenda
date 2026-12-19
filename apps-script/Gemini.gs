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
