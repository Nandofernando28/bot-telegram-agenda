'use strict';
// Une apps-script/*.gs (menos Lame.gs) en instalar/Codigo.gs y copia los otros archivos de instalación.
// Uso: npm run unir
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const ORIGEN = path.join(RAIZ, 'apps-script');
const DESTINO = path.join(RAIZ, 'instalar');
const ORDEN = ['Config', 'Fechas', 'Ics', 'Redaccion', 'Clima', 'Calendario', 'Moodle', 'Gemini', 'Voz', 'Telegram', 'Comandos', 'Webhook', 'Principal', 'Pruebas'];
const CABECERA = '// Generado con «npm run unir» a partir de apps-script/*.gs (menos Lame.gs). Copiar completo en Código.gs (Apps Script).\n';

const presentes = fs.readdirSync(ORIGEN).filter((f) => f.endsWith('.gs')).map((f) => f.slice(0, -3));
const olvidados = presentes.filter((n) => n !== 'Lame' && !ORDEN.includes(n));
if (olvidados.length > 0) throw new Error('Agrega a ORDEN en herramientas/unir.js: ' + olvidados.join(', '));

const partes = ORDEN.map((n) => {
  const codigo = fs.readFileSync(path.join(ORIGEN, n + '.gs'), 'utf8').replace(/\r/g, '');
  return '\n// ===== ' + n + '.gs =====\n' + (codigo.endsWith('\n') ? codigo : codigo + '\n');
});
fs.writeFileSync(path.join(DESTINO, 'Codigo.gs'), CABECERA + partes.join(''));
for (const f of ['Lame.gs', 'appsscript.json']) fs.copyFileSync(path.join(ORIGEN, f), path.join(DESTINO, f));
console.log('instalar/Codigo.gs generado con ' + ORDEN.length + ' archivos.');
