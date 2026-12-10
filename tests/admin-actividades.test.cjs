'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
require('../js/calificaciones-compartidas.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');

function extract(startText, endText) {
    const start = source.indexOf(startText);
    const end = source.indexOf(endText, start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
}

test('crear una segunda actividad interactiva conserva la anterior y sus entregas', async () => {
    const writes = [];
    const context = {
        actividadGeneradaActual: { claseId: 'clase', preguntas: [{ tipo: 'quiz' }] },
        claseSeleccionadaParaActividad: { sedes: ['Saquisilí'], visiblePara: ['Saquisilí-Sábado Matutina'] },
        document: { querySelectorAll: () => [{ dataset: { index: '0' } }], getElementById: () => ({ style: {} }) },
        db: {}, collection: (_db, name) => name, where: () => ({}), query: ref => ref,
        getDocs: async () => ({ empty: false }), addDoc: async (ref, data) => writes.push({ ref, data }),
        deleteDoc: async () => { throw new Error('No debe eliminar'); },
        confirm: () => true, alert() {}, cargarActividadesInteractivas() {}, console
    };
    vm.runInNewContext(extract('async function guardarActividadInteractiva()', '// Cargar lista de actividades interactivas'), context);
    await context.guardarActividadInteractiva();
    assert.equal(writes.length, 1);
    assert.deepEqual(Array.from(writes[0].data.visiblePara), ['Saquisilí-Sábado Matutina']);
});

test('impide modificar una actividad interactiva que ya tiene entregas', async () => {
    const alerts = [];
    let updated = false;
    const context = {
        actividadGeneradaActual: { id: 'existente', claseId: 'clase', preguntas: [{ tipo: 'quiz' }] },
        claseSeleccionadaParaActividad: null,
        document: { querySelectorAll: () => [{ dataset: { index: '0' } }] },
        db: {}, collection: (_db, name) => name, where: () => ({}), query: ref => ref, limit: () => ({}),
        getDocs: async () => ({ empty: false }), updateDoc: async () => { updated = true; },
        alert: text => alerts.push(text), console
    };
    vm.runInNewContext(extract('async function guardarActividadInteractiva()', '// Cargar lista de actividades interactivas'), context);
    await context.guardarActividadInteractiva();
    assert.equal(updated, false);
    assert.match(alerts[0], /ya tiene entregas/);
});

test('permite desactivar una actividad con entregas sin modificar sus calificaciones', async () => {
    let updated;
    const context = {
        db: {},
        doc: (_db, collectionName, id) => [collectionName, id],
        getDoc: async () => ({ exists: true, data: () => ({ activa: true, preguntas: [{ tipo: 'quiz' }] }) }),
        updateDoc: async (ref, data) => { updated = { ref, data }; },
        confirm: () => true,
        alert() {},
        console,
        cargarActividadesInteractivas: async () => {}
    };
    vm.runInNewContext(extract('async function toggleActividadInteractivaEstado(', '// Eliminar actividad interactiva'), context);
    await context.toggleActividadInteractivaEstado('actividad');
    assert.deepEqual(Array.from(updated.ref), ['actividades_interactivas', 'actividad']);
    assert.equal(updated.data.activa, false);
    assert.deepEqual(Object.keys(updated.data), ['activa', 'fechaActualizacion']);
});

test('la gestión premium conserva búsqueda, filtros y acciones de cada actividad', () => {
    assert.match(source, /id="buscarGestionActividad"/);
    assert.match(source, /id="filtroTipoGestionActividad"/);
    assert.match(source, /id="filtroEstadoGestionActividad"/);
    assert.match(source, /function renderizarActividadesGestion\(\)/);
    assert.match(source, /editarActividadDesdeGestion\('\$\{actividad\.id\}', '\$\{actividad\.coleccion\}'\)/);
    assert.match(source, /eliminarActividadDesdeGestion\('\$\{actividad\.id\}', 'esta actividad', '\$\{actividad\.coleccion\}'\)/);
});

test('la gestión de evaluaciones espera Firestore y usa un transporte resiliente', () => {
    assert.match(source, /experimentalAutoDetectLongPolling: true/);
    assert.doesNotMatch(source, /experimentalForceLongPolling: true/);
    assert.match(source, /useFetchStreams: false/);
    assert.match(source, /merge: true/);
    assert.match(source, /await aplicarFiltrosEvaluaciones\(\)/);
    assert.match(source, /await actualizarEstadisticasEvaluaciones\(\)/);
    assert.match(source, /onclick="loadEvaluacionesManager\(\)"/);
});

test('el detalle de entregas muestra el intento que corresponde a la nota final', () => {
    assert.match(source, /ultimoIntento\.puntaje == null \|\| Number\(ultimoIntento\.puntaje\) === Number\(entrega\.puntaje\)/);
    assert.match(source, /Respuesta histórica no registrada/);
    assert.match(source, /actividadCatalogo\?\.titulo/);
});

test('entregas y detalle usan las tarjetas compactas del rediseño', () => {
    assert.match(source, /id="entregasGrid"/);
    assert.match(source, /entrega-resumen-nota/);
    assert.match(source, /#entregasGrid \.clase-content-grid/);
    assert.match(source, /#entregaActividadInfo \.actividad-description/);
    assert.match(source, /centro-calificaciones-header/);
    assert.match(source, /centro-calificaciones-metrica/);
    assert.doesNotMatch(source, /id="total-entregas"[^>]*class="entregas-stat-value"/);
});

test('las acciones rápidas de entregas tienen implementaciones funcionales', () => {
    assert.match(source, /async function marcarComoRevisada\(\)/);
    assert.doesNotMatch(source, /function marcarComoRevisada\(\) \{\s*alert\('Función próximamente disponible'\)/);
    assert.match(source, /async function descargarEntrega\(\)/);
    assert.match(source, /new Blob/);
    assert.match(source, /async function contactarEstudiante\(\)/);
    assert.match(source, /https:\/\/wa\.me\//);
    assert.match(source, /mailto:/);
});

test('el módulo de usuarios usa la API compat aunque los helpers globales fallen', () => {
    const usuarios = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'usuarios.js'), 'utf8');
    assert.match(usuarios, /const collection = \(database, path\) => database\.collection\(path\)/);
    assert.match(usuarios, /const getDocs = reference => reference\.get\(\)/);
});

test('no elimina actividades con entregas', async () => {
    let deleted = false;
    const alerts = [];
    const context = {
        confirm: () => true, db: {}, collection: (_db, name) => name, where: () => ({}), query: ref => ref, limit: () => ({}),
        getDocs: async () => ({ empty: false }), deleteDoc: async () => { deleted = true; },
        alert: text => alerts.push(text), console
    };
    vm.runInNewContext(extract('async function eliminarActividadDesdeGestion(', '// Función para guardar edición de actividad'), context);
    await context.eliminarActividadDesdeGestion('actividad', 'actividad', 'actividades_interactivas');
    assert.equal(deleted, false);
    assert.match(alerts[0], /tiene entregas/);
});

test('el selector y el lector distinguen clases normales e interactivas con el mismo ID', async () => {
    const select = { innerHTML: '', children: [], appendChild(child) { this.children.push(child); } };
    const context = {
        document: {
            getElementById: id => id === 'actividadIAPrograma' ? { value: 'Belleza Integral' } : select,
            createElement: () => ({ children: [], appendChild(child) { this.children.push(child); } })
        },
        db: {}, collection: (_db, name) => name, where: () => ({}), query: ref => ref,
        getDocs: async ref => ({ docs: [{ id: 'mismo', data: () => ({ titulo: ref, modulo: 'modulo1' }) }] }),
        getDoc: async ref => ({ exists: true, data: () => ref[0] === 'clasesInteractivas'
            ? { secciones: [{ titulo: 'Lección', contenido: 'Contenido interactivo' }] }
            : { hasChunks: true, chunkVersion: 'v1' } }),
        doc: (_db, ...args) => args,
        loadContentFromChunks: async (id, version) => `${id}-${version}`,
        getModuloName: modulo => modulo, alert() {}, console
    };
    vm.runInNewContext(extract('async function cargarClasesParaActividad()', '// Función para cambiar entre tabs de actividades'), context);
    await context.cargarClasesParaActividad();
    assert.deepEqual(Array.from(select.children[0].children, o => o.value), ['classes:mismo', 'clasesInteractivas:mismo']);
    assert.match((await context.obtenerContenidoClase('mismo', 'clasesInteractivas')).contenido, /Lección\nContenido interactivo/);
    assert.equal((await context.obtenerContenidoClase('mismo')).contenido, 'mismo-v1');
});

test('la calificación del visor antiguo acepta cero y marca revisión docente', async () => {
    let value = '';
    let saved;
    const alerts = [];
    const context = {
        document: { getElementById: id => ({ value: id === 'calificacion' ? value : '' }) },
        db: {}, doc: () => ({ set: async data => { saved = data; } }),
        getDoc: async () => ({ exists: true }),
        alert: text => alerts.push(text), closeModal() {}, loadEntregas() {}, console
    };
    vm.runInNewContext(extract('async function calificarEntrega(event, entregaId)', 'function closeModal()'), context);
    await context.calificarEntrega({ preventDefault() {} }, 'e');
    assert.equal(saved, undefined);
    value = '0';
    await context.calificarEntrega({ preventDefault() {} }, 'e');
    assert.equal(saved.nota, 0);
    assert.equal(saved.revisadaPorDocente, true);
    assert.equal(saved.requiereRevision, false);
});

test('los resultados separan actividades y entregas de colecciones distintas con el mismo ID', async () => {
    const resultados = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'resultados-actividades.js'), 'utf8');
    const elements = {
        filtroActividadResultados: { value: '', innerHTML: '' },
        filtroActividadNoRespondidos: { value: '', innerHTML: '' },
        resultadosActividadesList: { innerHTML: '' }
    };
    const datos = {
        activities: [{ id: 'igual', data: () => ({ titulo: 'Manual', programa: 'Belleza Integral' }) }],
        actividades_interactivas: [{ id: 'igual', data: () => ({ titulo: 'Interactiva', programa: 'Belleza Integral' }) }],
        clasesInteractivas: [{ id: 'igual', data: () => ({ titulo: 'Clase', programa: 'Belleza Integral' }) }],
        entregas: [{ id: 'm', data: () => ({ actividadId: 'igual', estudianteId: 'a@example.test', nota: 20 }) }],
        entregas_interactivas: [{ id: 'i', data: () => ({ actividadId: 'igual', estudianteId: 'a@example.test', puntaje: 90 }) }],
        clasesInteractivasProgreso: [{ id: 'c', data: () => ({ claseId: 'igual', estudianteId: 'a@example.test', notaFinal: 8.5, completada: true }) }],
        users: []
    };
    const context = {
        window: {}, document: { getElementById: id => elements[id] || null },
        db: {}, collection: (_db, name) => name,
        getDocs: async ref => ({ forEach: fn => datos[ref].forEach(fn) }),
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones,
        console
    };
    vm.runInNewContext(resultados, context);
    await context.window.resultadosActividades.load();
    assert.match(elements.filtroActividadResultados.innerHTML, /actividad:igual/);
    assert.match(elements.filtroActividadResultados.innerHTML, /interactiva:igual/);
    assert.match(elements.filtroActividadResultados.innerHTML, /clase:igual/);
    assert.match(elements.resultadosActividadesList.innerHTML, /Manual/);
    assert.match(elements.resultadosActividadesList.innerHTML, /Interactiva/);
    assert.match(elements.resultadosActividadesList.innerHTML, /20%/);
    assert.match(elements.resultadosActividadesList.innerHTML, /90%/);
    assert.match(elements.resultadosActividadesList.innerHTML, /85%/);
    assert.match(elements.resultadosActividadesList.innerHTML, /Clase/);
    assert.equal((elements.resultadosActividadesList.innerHTML.match(/fa-redo/g) || []).length, 2);
});

test('respondidos agrupa todas las actividades debajo de un solo estudiante', async () => {
    const resultados = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'resultados-actividades.js'), 'utf8');
    assert.match(resultados, /const estudiantes = new Map\(\)/);
    assert.match(resultados, /grupo\.actividades\.length/);
    assert.match(resultados, /Ver actividades/);
    assert.match(resultados, /toggleEstudiante/);
    assert.match(resultados, /totalEl\) totalEl\.textContent = agrupados\.length/);
    assert.match(resultados, /combinarPerfilUsuario/);
    assert.match(resultados, /usuario\.name \|\| usuario\.nombre/);
    assert.match(resultados, /usuario\.programa \|\| usuario\.program/);
});

test('respondidos abre el visor calificable de la colección correcta y vuelve a los resultados', async () => {
    const resultados = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'resultados-actividades.js'), 'utf8');
    const calls = [];
    const context = {
        window: {}, abrirEntregaDesdeResultados: async (...args) => calls.push(args),
        document: { getElementById: () => null }, console,
        alert: message => { throw new Error(message); }
    };
    vm.runInNewContext(resultados, context);
    await context.window.resultadosActividades.verDetalle('manual', 'actividad');
    await context.window.resultadosActividades.verDetalle('interactive', 'interactiva');
    assert.deepEqual(calls, [['manual', 'entregas'], ['interactive', 'entregas_interactivas']]);
    assert.match(resultados, /Ver y calificar/);

    const elements = { actividadesGrid: { style: {} }, entregaDetail: { style: { display: 'block' } } };
    const tabs = [];
    const viewer = {
        entregasData: [], currentActividadId: 'old', entregaDesdeResultados: false,
        document: { getElementById: id => elements[id] },
        window: { resultadosActividades: { switchTab: tab => tabs.push(tab) } },
        loadEntregaDetail: async id => calls.push(id)
    };
    vm.runInNewContext(extract('async function abrirEntregaDesdeResultados(', '// Función para cargar detalles de una entrega específica'), viewer);
    vm.runInNewContext(extract('function backToEntregas()', '// Función para poblar el select de módulos'), viewer);
    await viewer.abrirEntregaDesdeResultados('manual', 'entregas');
    assert.equal(viewer.entregasData[0].coleccion, 'entregas');
    assert.equal(viewer.currentActividadId, null);
    assert.equal(elements.actividadesGrid.style.display, 'none');
    viewer.backToEntregas();
    assert.deepEqual(tabs, ['actividades', 'respondidos']);
    assert.equal(elements.entregaDetail.style.display, 'none');
});

test('la navegación principal reúne actividades, respondidos y no respondidos', () => {
    const resultados = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'resultados-actividades.js'), 'utf8');
    assert.match(source, /switchTab\('respondidos'\)/);
    assert.match(source, /switchTab\('noRespondidos'\)/);
    assert.doesNotMatch(source, /id="tabResultadosActividades"/);
    assert.match(source, /resultadosActividades\.abrirActividad/);
    assert.match(resultados, /cacheCatalogo/);
    assert.match(resultados, /sincronizarFiltros/);
    assert.match(resultados, /abrirActividad/);
});

test('no respondidos consulta la colección seleccionada y excluye alumnos no asignados', async () => {
    const resultados = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'resultados-actividades.js'), 'utf8');
    const elements = {
        filtroActividadResultados: { value: '', innerHTML: '' },
        filtroActividadNoRespondidos: { value: 'interactiva:igual', innerHTML: '' },
        noRespondidosActividadesList: { innerHTML: '' },
        totalNoRespondidosActividades: { textContent: '' }
    };
    const calls = [];
    const entry = (id, data) => ({ id, data: () => data });
    const datos = {
        activities: [entry('igual', { titulo: 'Manual' })],
        actividades_interactivas: [entry('igual', { titulo: 'Interactiva' })],
        clasesInteractivas: [entry('clase', { titulo: 'Clase', visible: true })],
        clasesInteractivasProgreso: [],
        entregas_interactivas: [entry('i', { estudianteId: 'respondio@example.test' })],
        users: [
            entry('a', { email: 'respondio@example.test', name: 'Respondió', role: 'student', programa: 'Belleza Integral', sede: 'A' }),
            entry('b', { email: 'pendiente@example.test', name: 'Pendiente', role: 'student', programa: 'Belleza Integral', sede: 'A' }),
            entry('c', { email: 'otra@example.test', name: 'Otra sede', role: 'student', programa: 'Belleza Integral', sede: 'B' })
        ]
    };
    const context = {
        window: {}, document: { getElementById: id => elements[id] || null },
        db: {}, collection: (_db, name) => name, query: ref => ref, where: () => ({}),
        getDocs: async ref => { calls.push(ref); return { forEach: fn => datos[ref].forEach(fn) }; },
        doc: (_db, ...args) => args,
        getDoc: async ref => ({ exists: ref[0] === 'actividades_interactivas', data: () => ({ programa: 'Belleza Integral', sedes: ['A'] }) }),
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones, console
    };
    vm.runInNewContext(resultados, context);
    await context.window.resultadosActividades.loadNoRespondidos();
    assert.ok(calls.includes('entregas_interactivas'));
    assert.ok(!calls.includes('entregas'));
    assert.equal(elements.totalNoRespondidosActividades.textContent, 1);
    assert.match(elements.noRespondidosActividadesList.innerHTML, /pendiente@example\.test/);
    assert.doesNotMatch(elements.noRespondidosActividadesList.innerHTML, /otra@example\.test|respondio@example\.test/);
});

test('no respondidos de una clase usa su progreso y solo excluye clases terminadas', async () => {
    const resultados = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'resultados-actividades.js'), 'utf8');
    const elements = {
        filtroActividadResultados: { value: '', innerHTML: '' },
        filtroActividadNoRespondidos: { value: 'clase:clase-1', innerHTML: '' },
        noRespondidosActividadesList: { innerHTML: '' },
        totalNoRespondidosActividades: { textContent: '' }
    };
    const entry = (id, data) => ({ id, data: () => data });
    const datos = {
        activities: [], actividades_interactivas: [],
        clasesInteractivas: [entry('clase-1', { titulo: 'Clase', visible: true, programa: 'Belleza Integral' })],
        clasesInteractivasProgreso: [
            entry('a', { claseId: 'clase-1', estudianteId: 'a@example.test', completada: true }),
            entry('b', { claseId: 'clase-1', estudianteId: 'b@example.test', completada: false })
        ],
        users: [
            entry('a', { email: 'a@example.test', role: 'student', programa: 'Belleza Integral' }),
            entry('b', { email: 'b@example.test', role: 'student', programa: 'Belleza Integral' })
        ]
    };
    const queries = [];
    const context = {
        window: {}, document: { getElementById: id => elements[id] || null },
        db: {}, collection: (_db, name) => name,
        query: ref => ref, where: (campo, op, valor) => { queries.push({ campo, op, valor }); return {}; },
        getDocs: async ref => ({ forEach: fn => datos[ref].forEach(fn) }),
        doc: (_db, ...args) => args,
        getDoc: async ref => ({ exists: ref[0] === 'clasesInteractivas', data: () => datos.clasesInteractivas[0].data() }),
        CharlotteCalificaciones: globalThis.CharlotteCalificaciones, console
    };
    vm.runInNewContext(resultados, context);
    await context.window.resultadosActividades.loadNoRespondidos();
    assert.ok(queries.some(q => q.campo === 'claseId' && q.valor === 'clase-1'));
    assert.equal(elements.totalNoRespondidosActividades.textContent, 1);
    assert.match(elements.noRespondidosActividadesList.innerHTML, /b@example\.test/);
    assert.doesNotMatch(elements.noRespondidosActividadesList.innerHTML, /a@example\.test/);
});
