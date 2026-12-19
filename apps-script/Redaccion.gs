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
