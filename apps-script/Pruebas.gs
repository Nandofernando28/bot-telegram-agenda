// Pruebas manuales (se ejecutan desde el editor de Apps Script). Ninguna marca ENVIADO_*.

function probarLecturaHoy() {
  var ahora = Date.now();
  var moodle = [];
  try { moodle = leerMoodleGuardado(ahora); } catch (e) { registrar('Moodle no legible: ' + e.message); }
  registrar(construirTextoDia({ ahoraMs: ahora, clima: 'clima omitido en esta prueba', eventos: leerEventosDia(ahora), moodle: moodle }));
}

function probarVoz() {
  var opciones = {};
  var res = entregarMensaje(saludoHola() + ', esta es una prueba de voz.', opciones);
  registrar('Voz: resultado ' + res + ', proveedor ' + (opciones.proveedorUsado || 'ninguno') +
    ', conversión ' + (typeof opciones.msConversion === 'number' ? opciones.msConversion + ' ms' : 'no completada'));
}

function verUsoVoz() {
  var props = PropertiesService.getScriptProperties();
  var dia = fechaIso(Date.now());
  [['VoiceRSS', PROP_VOZ_USO, LIMITE_PETICIONES_VOZ_DIA], ['Gemini', PROP_GEMINI_USO, LIMITE_PETICIONES_GEMINI_DIA]].forEach(function (c) {
    var r = evaluarUsoVoz(props.getProperty(c[1]), dia, 0, c[2]);
    registrar('Voz ' + c[0] + ': día ' + dia + ', peticiones usadas ' + (r.total === null ? 'contador no válido' : r.total) + ' de ' + c[2]);
  });
}

function probarAudioDia() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'] });
}

function probarAudioSemana() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['semana'] });
}

function probarClima() {
  registrar(climaOrespaldo({}));
}

function verClimaGuardado() {
  registrar('Clima guardado: ' + (PropertiesService.getScriptProperties().getProperty(PROP_CLIMA_CACHE) || 'nada'));
}

function probarMoodle() {
  var c = sincronizarMoodle(Date.now());
  registrar('Moodle: ' + JSON.stringify(c));
}

function simularLunes() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['semana', 'dia'] });
}

function simularFallaVoz() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarFalloVoz: true });
}

function simularFallaGemini() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarFalloGemini: true });
}

function simularFallaClima() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarFalloClima: true });
}

function simularDiaVacio() {
  ejecutarEnvios({ sinMarcar: true, tipos: ['dia'], forzarDiaVacio: true });
}
