'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cargar } = require('./cargar');
const { serviciosFecha, local } = require('./mundo');

const ctx = cargar({ PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ CFG_NOMBRE: 'Alex' }) }) }, Logger: { log() {} }, ...serviciosFecha() });
const ahora = local(2026, 12, 2, 5, 30);
const ev = (titulo, ini, fin) => ({ id: titulo + ini, titulo, inicioMs: ini, finMs: fin, todoElDia: false, calendario: 'x' });
const mood = (titulo, materia, venceMs) => ({ uid: 'u' + titulo, titulo, materia, tipo: 'entrega', venceMs, todoElDia: false });

test('limpiarMateria', () => {
  assert.equal(ctx.limpiarMateria('COCINA INTERNA-123-4567-9-1'), 'Cocina Interna');
  assert.equal(ctx.limpiarMateria('Cocina Interna 123-4567'), 'Cocina Interna');
  assert.equal(ctx.limpiarMateria('TEORIA DE LA COMPUTACION-123-4567'), 'Teoria de la Computacion');
  assert.equal(ctx.limpiarMateria('CALCULO'), 'CALCULO');
  assert.equal(ctx.limpiarMateria('Cálculo 2'), 'Cálculo 2');
  assert.equal(ctx.limpiarMateria('Bases de Datos-123-4567'), 'Bases de Datos');
});

test('corregirTildes', () => {
  assert.equal(ctx.corregirTildes('Eleccion y Transacciones'), 'Elección y Transacciones');
  assert.equal(ctx.corregirTildes('ELECCION'), 'ELECCIÓN');
  assert.equal(ctx.corregirTildes('Elección, Decisión'), 'Elección, Decisión');
  assert.equal(ctx.corregirTildes('computacion y revision'), 'computación y revisión');
  assert.equal(ctx.corregirTildes('Analisis de Metodos'), 'Análisis de Métodos');
  assert.equal(ctx.corregirTildes('LOGICA Matematicas'), 'LÓGICA Matemáticas');
  assert.equal(ctx.corregirTildes('pion calculo practica'), 'pion calculo practica');
});

test('expandirAbreviaturas', () => {
  assert.equal(ctx.expandirAbreviaturas('Ing. Ambiental'), 'Ingeniería Ambiental');
  assert.equal(ctx.expandirAbreviaturas('Prof. Pérez, Dr. Ruiz, Dra. Ana, Lab. 3'), 'Profesor Pérez, Doctor Ruiz, Doctora Ana, Laboratorio 3');
  assert.equal(ctx.expandirAbreviaturas('Ing.Civil Ing'), 'Ing.Civil Ing');
});

test('resolverMateria', () => {
  const m = 'COCINA INTERNA-123-4567-9-1';
  assert.equal(ctx.resolverMateria(m, ['Cocina Internacional', 'Cocina Internacional']), 'Cocina Internacional');
  assert.equal(ctx.resolverMateria(m, ['Cocina Internacional', 'Cocina Interna B']), 'Cocina Interna');
  assert.equal(ctx.resolverMateria(m, ['Otra']), 'Cocina Interna');
  assert.equal(ctx.resolverMateria(m, ['Examen: Cocina internacional']), 'Cocina Interna');
  assert.equal(ctx.resolverMateria('METODOS FORM-123-4567', ['Métodos Formales']), 'Métodos Formales');
  assert.equal(ctx.resolverMateria('AB-123-4567', ['Abecedario']), 'Ab');
});

test('caso real completo', () => {
  const vence = local(2026, 12, 2, 9);
  const t = ctx.construirTextoDia({
    ahoraMs: ahora, clima: 'despejado',
    eventos: [ev('Ing. Ambiental', local(2026, 12, 2, 16), local(2026, 12, 2, 18))],
    moodle: [mood('Eleccion y Recetas Regionales', 'COCINA INTERNA-123-4567-9-1', vence)]
  });
  assert.match(t, /Ingeniería Ambiental, de 4 a 6 de la tarde\./);
  assert.match(t, /Hoy vence Elección y Recetas Regionales, de COCINA INTERNA-123-4567-9-1, a las 9 de la mañana\.|Hoy vence Elección y Recetas Regionales, de Cocina Interna, a las 9 de la mañana\./);
  const t2 = ctx.construirTextoDia({
    ahoraMs: ahora, clima: 'despejado', eventos: [],
    titulosCalendario: ['Cocina Internacional'],
    moodle: [mood('Eleccion y Recetas Regionales', 'COCINA INTERNA-123-4567-9-1', vence)]
  });
  assert.match(t2, /Hoy vence Elección y Recetas Regionales, de Cocina Internacional, a las 9 de la mañana\./);
});

test('Vencimiento de ... no cambia y semana usa títulos de eventos', () => {
  const vence = local(2026, 12, 2, 9);
  const t = ctx.construirTextoSemana({
    ahoraMs: ahora,
    eventos: [ev('Cocina Internacional', local(2026, 12, 3, 10), local(2026, 12, 3, 12))],
    moodle: [mood('Tarea', 'COCINA INTERNA-123-4567-9-1', vence), { uid: 'x', titulo: 'Vencimiento de Tarea', materia: '', tipo: 'otro', venceMs: vence, todoElDia: false }]
  });
  assert.match(t, /Vence Tarea, de Cocina Internacional, a las 9 de la mañana\./);
  assert.match(t, /En Moodle: Vencimiento de Tarea, a las 9/);
});
