'use strict';
// Servicios de Google simulados para las pruebas.
const { cargar } = require('./cargar');

const DIA = 86400000;
// Instante local (UTC-5) -> ms
function local(a, m, d, h = 0, mi = 0) {
  return Date.UTC(a, m - 1, d, h, mi) + 5 * 3600000;
}

class EventoFalso {
  constructor(cal, titulo, inicio, fin, todoElDia, opts = {}) {
    this.cal = cal;
    this.titulo = titulo;
    this.inicio = inicio;
    this.fin = fin;
    this.todoElDia = todoElDia;
    this.etiquetas = {};
    this.id = opts.id || 'ev' + Math.random().toString(36).slice(2);
    this.estado = opts.estado || 'YES';
    this.borrado = false;
    this.fallarAlBorrar = false;
  }
  getId() { return this.id; }
  getTitle() { return this.titulo; }
  setTitle(t) { this.titulo = t; }
  isAllDayEvent() { return this.todoElDia; }
  getStartTime() { return new Date(this.inicio); }
  getEndTime() { return new Date(this.fin); }
  getAllDayStartDate() { return new Date(this.inicio); }
  getAllDayEndDate() { return new Date(this.fin); }
  setTime(i, f) { this.inicio = i.getTime(); this.fin = f.getTime(); }
  setAllDayDate(d) { this.inicio = d.getTime(); this.fin = d.getTime() + DIA; }
  getMyStatus() { return this.estado; }
  getTag(k) { return k in this.etiquetas ? this.etiquetas[k] : null; }
  setTag(k, v) { this.etiquetas[k] = v; }
  deleteEvent() {
    if (this.fallarAlBorrar) throw new Error('fallo simulado');
    this.borrado = true;
    this.cal.eventos = this.cal.eventos.filter((e) => e !== this);
  }
}

class CalendarioFalso {
  constructor(id, nombre) {
    this.id = id;
    this.nombre = nombre;
    this.eventos = [];
    this.falla = false;
  }
  getId() { return this.id; }
  getName() { return this.nombre; }
  agregar(titulo, inicio, fin, todoElDia = false, opts = {}) {
    const e = new EventoFalso(this, titulo, inicio, fin, todoElDia, opts);
    this.eventos.push(e);
    return e;
  }
  getEvents(desde, hasta) {
    if (this.falla) throw new Error('calendario caído');
    const d = desde.getTime(), h = hasta.getTime();
    return this.eventos.filter((e) => e.inicio < h && (e.fin > d || e.inicio >= d));
  }
  createEvent(t, i, f) { return this.agregar(t, i.getTime(), f.getTime(), false); }
  createAllDayEvent(t, d) { return this.agregar(t, d.getTime(), d.getTime() + DIA, true); }
}

function respuesta(codigo, cuerpo) {
  const texto = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
  return {
    getResponseCode: () => codigo,
    getContentText: () => texto,
    getContent: () => Array.from(Int8Array.from(Buffer.from(texto, 'utf8')))
  };
}

// Respuesta binaria: bytes con signo, como en Apps Script.
function respuestaBytes(codigo, buffer) {
  return {
    getResponseCode: () => codigo,
    getContentText: () => buffer.toString('latin1'),
    getContent: () => Array.from(Int8Array.from(buffer))
  };
}

// MP3 falso: cabecera ID3 (o 0xFF 0xFB) + texto + relleno hasta 300 bytes.
function mp3Falso(texto, cabecera = 'ID3') {
  const base = Buffer.concat([
    cabecera === 'ID3' ? Buffer.from('ID3') : Buffer.from([0xFF, 0xFB]),
    Buffer.from('MP3:' + texto, 'utf8')
  ]);
  return Buffer.concat([base, Buffer.alloc(Math.max(0, 300 - base.length))]);
}

// Utilities.formatDate y Session.getScriptTimeZone simulados (solo el patrón que usa Fechas.gs).
// estado.zonaScript se puede cambiar en cualquier momento.
function serviciosFecha(estado = {}) {
  if (!estado.zonaScript) estado.zonaScript = 'America/Guayaquil';
  const formateadores = {};
  return {
    Utilities: {
      formatDate: (fecha, zona, patron) => {
        if (patron !== 'yyyy-MM-dd HH:mm:ss') throw new Error('Patrón de fecha no previsto: ' + patron);
        const partes = {};
        if (!formateadores[zona]) {
          formateadores[zona] = new Intl.DateTimeFormat('en-US', {
            timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit'
          });
        }
        formateadores[zona].formatToParts(fecha).forEach((p) => { partes[p.type] = p.value; });
        return `${partes.year}-${partes.month}-${partes.day} ${partes.hour}:${partes.minute}:${partes.second}`;
      }
    },
    Session: { getScriptTimeZone: () => estado.zonaScript }
  };
}

function crearMundo(config = {}) {
  const logs = [];
  const propiedades = Object.assign({
    TELEGRAM_TOKEN: 'TOKEN_SECRETO_123',
    TELEGRAM_CHAT_ID: '999',
    VOICERSS_KEY: 'CLAVE_VOICERSS_SECRETA',
    CFG_NOMBRE: 'Alex',
    MOODLE_ICS_URL: 'https://moodle.ejemplo.test/calendar/export_execute.php?userid=1&authtoken=SECRETO_MOODLE'
  }, config.propiedades || {});
  const calendarios = [];
  const mundo = {
    logs, propiedades, calendarios,
    peticiones: [], // {url, op}
    envios: [], // {metodo, payload}
    triggers: [],
    lockLibre: true,
    lockLiberado: 0,
    rutas: config.rutas || {}, // sobreescritura: (url, op) => respuesta | undefined
    dormidas: 0
  };

  const props = {
    getProperty: (k) => (k in propiedades ? propiedades[k] : null),
    getProperties: () => Object.assign({}, propiedades),
    setProperty: (k, v) => { if (mundo.falloGuardar && (k === 'VOZ_USO' || k === 'GEMINI_USO')) throw new Error('fallo simulado'); propiedades[k] = String(v); },
    deleteProperty: (k) => { delete propiedades[k]; }
  };

  mundo.telegram = { fallaVoz: 0, fallaTexto: 0, codigoVoz: 500, ok: true, fallaUpdates: 0 };
  mundo.cola = []; // updates pendientes de getUpdates
  // Webhook simulado: url registrada en Telegram y comportamiento de la aplicación web (/exec).
  // modo de web: 'ok' (ejecuta doPost), '302' (redirección), 'sinMarcador' (200 sin el marcador), 'caida' (error de red).
  mundo.webhook = { url: '', fallaSet: false, fallaDelete: false, pendientes: 0, info: null, solicitudes: [] };
  mundo.web = { modo: 'ok' };
  // Llama a doPost como lo haría Apps Script: clave en la consulta y cuerpo JSON. opts: {k, sinK, contenido}
  mundo.post = (cuerpo, opts = {}) => {
    const e = { parameter: {}, postData: { contents: opts.contenido !== undefined ? opts.contenido : JSON.stringify(cuerpo) } };
    if (!opts.sinK) e.parameter.k = opts.k !== undefined ? opts.k : mundo.propiedades.WEBHOOK_SECRETO;
    return mundo.ctx.doPost(opts.indefinido ? undefined : e);
  };
  // Update de mensaje del dueño listo para mundo.post.
  mundo.updateMensaje = (texto, opts = {}) => {
    const chatId = opts.chatId !== undefined ? opts.chatId : 999;
    return { update_id: opts.updateId !== undefined ? opts.updateId : ++secuenciaUpdates, message: { message_id: 1, chat: { id: chatId, type: opts.tipo || 'private' }, from: { id: opts.fromId !== undefined ? opts.fromId : chatId }, text: texto } };
  };
  mundo.geo = { resultados: [], falla: false };
  mundo.fallaTrigger = null; // true | handler | (handler) => bool: hace fallar create()
  mundo.lockTomadoPor = null;
  let secuenciaUpdates = 0;
  // Encola un mensaje del dueño (o de otro chat). opts: {chatId, tipo, fromId, sinTexto}
  mundo.mensaje = (texto, opts = {}) => {
    const chatId = opts.chatId !== undefined ? opts.chatId : 999;
    const u = {
      update_id: opts.updateId !== undefined ? opts.updateId : ++secuenciaUpdates,
      message: {
        message_id: secuenciaUpdates,
        chat: { id: chatId, type: opts.tipo || 'private' },
        from: { id: opts.fromId !== undefined ? opts.fromId : chatId }
      }
    };
    if (!opts.sinTexto) u.message.text = texto;
    if (u.update_id > secuenciaUpdates) secuenciaUpdates = u.update_id;
    mundo.cola.push(u);
    return u;
  };
  // Textos enviados al chat con sendMessage.
  mundo.respuestas = () => mundo.envios.filter((e) => e.metodo === 'sendMessage').map((e) => e.payload.text);
  mundo.clima = { codigo: 0, min: 22, max: 31, prob: 10, falla: false };
  mundo.icsTexto = null;
  mundo.icsCodigo = 200;
  mundo.ttsFalla = false;

  function enrutar(url, op) {
    mundo.peticiones.push({ url, op });
    if (mundo.rutas.personalizada) {
      const r = mundo.rutas.personalizada(url, op);
      if (r) return r;
    }
    if (url.startsWith('https://api.open-meteo.com/')) {
      if (mundo.clima.falla) return respuesta(mundo.clima.codigoHttp || 500, 'error interno SECRETO_CUERPO');
      const c = mundo.clima;
      const n = Number((/forecast_days=(\d+)/.exec(url) || [0, 1])[1]);
      const rep = (v) => Array.from({ length: n }, () => v);
      const daily = { weather_code: rep(c.codigo), temperature_2m_max: rep(c.max), temperature_2m_min: rep(c.min), precipitation_probability_max: rep(c.prob) };
      if (c.fechaBase) daily.time = Array.from({ length: n }, (_, k) => new Date(Date.parse(c.fechaBase + 'T00:00:00Z') + k * DIA).toISOString().slice(0, 10));
      return respuesta(200, { daily });
    }
    if (url.startsWith('https://api.voicerss.org/')) {
      if (mundo.ttsFalla) return respuesta(500, 'fallo');
      if (mundo.ttsCuerpo !== undefined) return mundo.ttsCuerpo;
      const texto = op.payload.src;
      mundo.sintetizados = (mundo.sintetizados || []).concat([texto]);
      return respuestaBytes(200, mp3Falso(texto, mundo.ttsCabecera));
    }
    if (url.startsWith('https://api.telegram.org/')) {
      const metodo = url.split('/').pop();
      if (metodo === 'sendVoice') {
        if (mundo.telegram.fallaVoz > 0) { mundo.telegram.fallaVoz--; return respuesta(mundo.telegram.codigoVoz, 'x'); }
        mundo.envios.push({ metodo, payload: op.payload });
        return respuesta(200, { ok: mundo.telegram.ok });
      }
      if (metodo === 'sendMessage') {
        if (mundo.telegram.fallaTexto > 0) { mundo.telegram.fallaTexto--; return respuesta(500, 'x'); }
        mundo.envios.push({ metodo, payload: op.payload });
        return respuesta(200, { ok: true });
      }
      if (metodo === 'setWebhook') {
        if (mundo.webhook.fallaSet) return respuesta(400, 'Bad Request');
        mundo.webhook.url = op.payload.url;
        mundo.webhook.solicitudes.push({ metodo, payload: op.payload });
        return respuesta(200, { ok: true, result: true });
      }
      if (metodo === 'deleteWebhook') {
        if (mundo.webhook.fallaDelete) return respuesta(500, 'x');
        mundo.webhook.url = '';
        mundo.webhook.solicitudes.push({ metodo, payload: op.payload });
        return respuesta(200, { ok: true, result: true });
      }
      if (metodo === 'getWebhookInfo') {
        return respuesta(200, { ok: true, result: Object.assign({ url: mundo.webhook.url, pending_update_count: mundo.webhook.pendientes }, mundo.webhook.info || {}) });
      }
      if (metodo === 'getUpdates') {
        if (mundo.webhook.url !== '') return respuesta(409, 'Conflict: can\'t use getUpdates method while webhook is active');
        if (mundo.telegram.fallaUpdates > 0) { mundo.telegram.fallaUpdates--; return respuesta(500, 'x'); }
        if (mundo.updates) return respuesta(200, mundo.updates); // forma antigua: respuesta fija
        // Cola con offset real: confirma (descarta) lo anterior al offset y respeta limit.
        const p = op.payload || {};
        if (p.offset !== undefined) {
          const off = Number(p.offset);
          if (off < 0) {
            // Offset negativo: devuelve los últimos |off| updates y olvida los anteriores.
            mundo.cola = mundo.cola.slice(off);
          } else {
            mundo.cola = mundo.cola.filter((u) => u.update_id >= off);
          }
        }
        const lim = p.limit !== undefined ? Number(p.limit) : 100;
        return respuesta(200, { ok: true, result: mundo.cola.slice(0, lim) });
      }
    }
    if (url.startsWith('https://script.google.com/')) {
      mundo.web.solicitudes = (mundo.web.solicitudes || []).concat([{ url, op }]);
      if (mundo.web.modo === 'caida') return new Error('red caída');
      if (mundo.web.modo === '302') return respuesta(302, 'Moved');
      if (mundo.web.modo === 'sinMarcador') return respuesta(200, '<html>otra versión</html>');
      const consulta = url.split('?')[1] || '';
      const k = /(?:^|&)k=([^&]*)/.exec(consulta);
      const salida = mundo.post(JSON.parse(op.payload), { sinK: !k, k: k ? decodeURIComponent(k[1]) : undefined });
      return respuesta(200, salida.getContent());
    }
    if (url.startsWith('https://geocoding-api.open-meteo.com/')) {
      if (mundo.geo.falla) return respuesta(500, 'error interno SECRETO_CUERPO');
      let r = mundo.geo.resultados;
      if (mundo.geo.filtrarPorNombre) { // opcional: solo los resultados cuyo nombre contiene la búsqueda (antes de la coma)
        const q = decodeURIComponent((/[?&]name=([^&]*)/.exec(url) || [0, ''])[1]).split(',')[0].trim().toLowerCase();
        r = r.filter((x) => String(x.name).toLowerCase().includes(q));
      }
      return respuesta(200, r && r.length > 0 ? { results: r } : { generationtime_ms: 0.5 }); // sin coincidencias falta results
    }
    if (url.startsWith('https://moodle.ejemplo.test/')) {
      if (mundo.icsCodigo !== 200) return respuesta(mundo.icsCodigo, 'error');
      return respuesta(200, mundo.icsTexto === null ? '' : mundo.icsTexto);
    }
    return respuesta(404, 'no encontrado');
  }

  mundo.zonaScript = config.zonaScript || 'America/Guayaquil';
  const fechas = serviciosFecha(mundo);
  const Utilities = {
    formatDate: fechas.Utilities.formatDate,
    sleep: () => { mundo.dormidas++; },
    base64Decode: (s) => {
      if (typeof s !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(s)) throw new Error('base64 inválido');
      return Array.from(Int8Array.from(Buffer.from(s, 'base64')));
    },
    newBlob: (bytes, mime, nombre) => ({ bytes, mime, nombre }),
    getUuid: () => require('node:crypto').randomUUID()
  };
  const HtmlService = { createHtmlOutput: (texto) => ({ esHtml: true, getContent: () => String(texto) }) };

  const CalendarApp = {
    GuestStatus: { NO: 'NO', YES: 'YES', MAYBE: 'MAYBE' },
    getAllCalendars: () => calendarios.slice(),
    getCalendarById: (id) => calendarios.find((c) => c.id === id) || null,
    createCalendar: (nombre) => {
      const c = new CalendarioFalso('cal-creado-' + (calendarios.length + 1), nombre);
      calendarios.push(c);
      mundo.calendariosCreados = (mundo.calendariosCreados || 0) + 1;
      return c;
    }
  };

  const ScriptApp = {
    getProjectTriggers: () => mundo.triggers.slice(),
    deleteTrigger: (t) => { mundo.triggers = mundo.triggers.filter((x) => x !== t); },
    newTrigger: (handler) => {
      const t = { handler, getHandlerFunction: () => handler, cfg: {} };
      const b = {
        timeBased: () => b,
        everyDays: (n) => { t.cfg.dias = n; return b; },
        atHour: (h) => { t.cfg.hora = h; return b; },
        nearMinute: (m) => { t.cfg.min = m; return b; },
        everyMinutes: (n) => { t.cfg.minutos = n; return b; },
        inTimezone: (z) => { t.cfg.zona = z; return b; },
        create: () => {
          const f = mundo.fallaTrigger;
          if (f === true || f === handler || (typeof f === 'function' && f(handler))) throw new Error('fallo simulado al crear el disparador');
          mundo.triggers.push(t);
          return t;
        }
      };
      return b;
    }
  };

  mundo.lockUsuarioLibre = true;
  const LockService = {
    getUserLock: () => ({
      tryLock: () => {
        if (mundo.lockUsuarioLibre) mundo.usuarioTomado = true;
        return mundo.lockUsuarioLibre;
      },
      releaseLock: () => { mundo.usuarioTomado = false; mundo.lockUsuarioLiberado = (mundo.lockUsuarioLiberado || 0) + 1; }
    }),
    // Candado realista: tryLock falla si otro objeto lo tiene tomado y no lo ha liberado.
    getScriptLock: () => {
      const yo = {
        tryLock: () => {
          if (!mundo.lockLibre) return false;
          if (mundo.usuarioTomado) mundo.candadosAnidados = true; // candado del script pedido con el de usuario tomado (el de usuario dentro del del script ya existe en reservarUso)
          if (mundo.lockTomadoPor && mundo.lockTomadoPor !== yo) return false;
          mundo.lockTomadoPor = yo;
          return true;
        },
        releaseLock: () => {
          if (mundo.lockTomadoPor === yo) { mundo.lockTomadoPor = null; mundo.lockLiberado++; }
        }
      };
      return yo;
    }
  };

  mundo.ctx = cargar({
    PropertiesService: { getScriptProperties: () => props },
    UrlFetchApp: { fetch: (url, op) => { const r = enrutar(url, op || {}); if (r instanceof Error) throw r; return r; } },
    Logger: { log: (m) => logs.push(String(m)) },
    Utilities, HtmlService, CalendarApp, ScriptApp, LockService, Session: fechas.Session
  });
  mundo.nuevoCalendario = (id, nombre) => { const c = new CalendarioFalso(id, nombre); calendarios.push(c); return c; };
  return mundo;
}

// Convierte objetos del contexto vm a objetos planos del realm principal.
const plano = (x) => JSON.parse(JSON.stringify(x));

module.exports = { crearMundo, serviciosFecha, local, DIA, plano, respuesta, respuestaBytes, mp3Falso };
