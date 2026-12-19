'use strict';
// Carga los .gs en un contexto común de node:vm, con servicios de Google simulados.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'apps-script');
const ARCHIVOS = ['Config', 'Fechas', 'Ics', 'Redaccion', 'Clima', 'Calendario', 'Moodle', 'Lame', 'Voz', 'Gemini', 'Telegram', 'Comandos', 'Webhook', 'Principal', 'Pruebas'];

// globales: objetos que se inyectan (PropertiesService, UrlFetchApp, CalendarApp, Utilities, ...).
function cargar(globales = {}) {
  const ctx = vm.createContext(Object.assign({ console }, globales));
  for (const nombre of ARCHIVOS) {
    const archivo = path.join(DIR, nombre + '.gs');
    vm.runInContext(fs.readFileSync(archivo, 'utf8'), ctx, { filename: archivo });
  }
  return ctx;
}

module.exports = { cargar, ARCHIVOS, DIR };
