'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const modules = path.join(__dirname, '..', 'js', 'estudiante', 'modules');
const sopaSource = fs.readFileSync(path.join(modules, 'sopa-letras.js'), 'utf8').replace(/\r\n/g, '\n');
const claseSource = fs.readFileSync(path.join(modules, 'clases-interactivas.js'), 'utf8').replace(/\r\n/g, '\n');

function extraer(source, nombre) {
    const inicio = source.indexOf(`function ${nombre}(`);
    assert.ok(inicio >= 0, `No se encontró ${nombre}`);
    const fin = source.indexOf('\n}\n', inicio);
    assert.ok(fin > inicio, `No se encontró el final de ${nombre}`);
    return source.slice(inicio, fin + 2);
}

const sopa = {};
vm.runInNewContext(
    sopaSource.replace(/^export /gm, '') +
    '\nthis.api = { generarSopa, lineaSopa, palabraSeleccionada, normalizarPalabraSopa };',
    sopa
);
const { generarSopa, lineaSopa, palabraSeleccionada, normalizarPalabraSopa } = sopa.api;

const clases = {};
vm.runInNewContext(
    ['esc', 'formatoModulo', 'autoFormatContent', 'calcularPorcentajeClase', 'tarjetaClaseHtml']
        .map(nombre => extraer(claseSource, nombre)).join('\n') +
    '\nthis.api = { autoFormatContent, calcularPorcentajeClase, tarjetaClaseHtml };',
    clases
);
const { autoFormatContent, calcularPorcentajeClase, tarjetaClaseHtml } = clases.api;

test('la sopa es determinista y coloca todas las palabras con su ubicación exacta', () => {
    const palabras = ['Harina', 'levadura', 'Azúcar', 'horno'];
    const a = generarSopa(palabras);
    const b = generarSopa(palabras);
    assert.deepEqual(JSON.parse(JSON.stringify(a.grid)), JSON.parse(JSON.stringify(b.grid)));
    assert.equal(a.palabras.length, palabras.length);
    a.palabras.forEach(palabra => {
        const celdas = a.ubicaciones[palabra];
        assert.equal(celdas.map(([f, c]) => a.grid[f][c]).join(''), palabra);
    });
    assert.ok(a.grid.every(fila => fila.length === a.tam && fila.every(letra => /^[A-Z]$/.test(letra))));
});

test('normaliza acentos, descarta duplicados y palabras demasiado cortas', () => {
    assert.equal(normalizarPalabraSopa('Pastelería'), 'PASTELERIA');
    const { palabras } = generarSopa(['pan', 'PAN', 'a', 'Café']);
    assert.deepEqual(Array.from(palabras).sort(), ['CAFE', 'PAN']);
});

test('reconoce sopas antiguas guardadas accidentalmente como selección múltiple', () => {
    const resolver = {};
    vm.runInNewContext(
        extraer(claseSource, 'resolverTipoActividad') +
        '\nthis.resolverTipoActividad = resolverTipoActividad;',
        resolver
    );

    assert.equal(resolver.resolverTipoActividad({
        tipo: 'multiple',
        preguntas: [{ pregunta: 'Encuentra los ingredientes', palabras: ['HARINA', 'HUEVOS'] }]
    }), 'sopa_letras');
    assert.equal(resolver.resolverTipoActividad({
        tipo: 'multiple',
        preguntas: [{ pregunta: 'Resuelve', palabras: [{ palabra: 'PAN', pista: 'Alimento' }] }]
    }), 'crucigrama');
    assert.equal(resolver.resolverTipoActividad({
        tipo: 'multiple',
        preguntas: [{ pregunta: 'Elige', opciones: ['A', 'B'] }]
    }), 'multiple');
});

test('lineaSopa solo acepta líneas rectas y palabraSeleccionada reconoce el sentido inverso', () => {
    const grid = [['P', 'A', 'N'], ['X', 'O', 'Y'], ['Z', 'W', 'Q']];
    const linea = lineaSopa(grid, { fila: 0, col: 0 }, { fila: 0, col: 2 });
    assert.equal(linea.texto, 'PAN');
    assert.equal(linea.celdas.length, 3);
    assert.equal(lineaSopa(grid, { fila: 0, col: 0 }, { fila: 1, col: 2 }), null);
    assert.equal(lineaSopa(grid, { fila: 0, col: 0 }, { fila: 0, col: 0 }), null);
    assert.equal(lineaSopa(grid, { fila: 0, col: 0 }, { fila: 0, col: 5 }), null);
    assert.equal(palabraSeleccionada('NAP', ['PAN', 'SAL']), 'PAN');
    assert.equal(palabraSeleccionada('XYZ', ['PAN']), null);
});

test('el contenido teórico usa clases del libro en lugar de estilos en línea', () => {
    const definicion = autoFormatContent('Qué es la levadura:\nHongo microscópico que fermenta la masa');
    assert.match(definicion, /class="ci-callout"/);
    const pasos = autoFormatContent('Pasos del amasado:\n1. Mezclar\n2. Reposar\n3. Hornear');
    assert.match(pasos, /<ol class="ci-steps">/);
    assert.equal((pasos.match(/<li>/g) || []).length, 3);
    assert.doesNotMatch(definicion + pasos, /style=/);
    assert.equal(autoFormatContent('<div>Ya es HTML</div>'), '<div>Ya es HTML</div>');
    assert.equal(autoFormatContent('   '), '');
});

test('el progreso de la tarjeta refleja el avance real y nunca llega a 100 sin completar', () => {
    const clase = { secciones: [{}, {}, {}, {}] };
    assert.equal(calcularPorcentajeClase(clase, {}), 0);
    assert.equal(calcularPorcentajeClase(clase, { ultimaSeccion: 2, seccionesCompletadas: { 0: true, 1: true } }), 50);
    assert.equal(calcularPorcentajeClase(clase, { ultimaSeccion: 9 }), 99);
    assert.equal(calcularPorcentajeClase(clase, { completada: true }), 100);
    assert.equal(calcularPorcentajeClase({ secciones: [] }, { completada: true }), 0);
});

test('la tarjeta escapa el contenido, muestra el avance y adapta el botón', () => {
    const clase = { id: 'abc', titulo: '<img src=x onerror=alert(1)>', modulo: 'modulo3', programa: 'Panadería', secciones: [{}, {}] };
    const nueva = tarjetaClaseHtml(clase, {});
    assert.doesNotMatch(nueva, /<img src=x/);
    assert.match(nueva, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(nueva, /Módulo 3/);
    assert.match(nueva, /Comenzar/);

    const enCurso = tarjetaClaseHtml(clase, { ultimaSeccion: 1, seccionesCompletadas: { 0: true } });
    assert.match(enCurso, /width:50%/);
    assert.match(enCurso, /Continuar/);

    const lista = tarjetaClaseHtml(clase, { completada: true, notaFinal: 8 });
    assert.match(lista, /8\.0/);
    assert.match(lista, /Repasar clase/);
    assert.match(lista, /width:100%/);
});

test('los handlers del módulo no pisan los globales de Actividades en app.js', () => {
    ['clickClasificarChip', 'dragStartClasificar', 'dropClasificar', 'actualizarEscrituraLibre'].forEach(nombre => {
        assert.doesNotMatch(claseSource, new RegExp(`window\\.${nombre}\\s*=`));
    });
});

    test('solo muestra las interactivas publicadas del módulo y con acceso del estudiante', () => {
        const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
        const usuario = { programa: 'Belleza Integral', sede: 'Saquisilí', horario: 'Domingo Matutina' };
        const ctx = { window: {}, console: { log() {} }, sessionStorage: { getItem: () => JSON.stringify(usuario) } };
        vm.runInNewContext(
            [extraer(app, 'normalizeVisibilityValue'), extraer(app, 'filterByUserAccess')].join('\n') +
            '\nwindow.filtrarClasesPorAcceso = filterByUserAccess;\n' +
            extraer(claseSource, 'clasesInteractivasDisponibles') +
            '\nthis.filtrar = clasesInteractivasDisponibles;', ctx);
        const base = { programa: 'Belleza Integral', modulo: 'modulo1', visible: true, estado: 'publicado',
            visiblePara: ['Saquisilí-Domingo Matutina'] };
        const clases = [
            { ...base, id: 'permitida' },
            { ...base, id: 'borrador', estado: 'borrador' },
            { ...base, id: 'oculta', visible: false },
            { ...base, id: 'otro-programa', programa: 'Panadería y Pastelería' },
            { ...base, id: 'otro-modulo', modulo: 'modulo2' },
            { ...base, id: 'otra-sede', visiblePara: ['Carapungo-Domingo Matutina'] },
            { ...base, id: 'otro-horario', visiblePara: ['Saquisilí-Sábado Matutina'] }
        ];
        assert.deepEqual(Array.from(ctx.filtrar(clases, usuario, 'modulo1'), clase => clase.id), ['permitida']);
        const sinHorario = { ...usuario, horario: '' };
        assert.equal(ctx.filtrar([clases[0]], sinHorario, 'modulo1').length, 0);
    });

    test('el módulo muestra clases normales y carga las interactivas sin reemplazarlas', async () => {
        const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
        const comienzo = app.indexOf('async function loadClasesByModulo(');
        const fin = app.indexOf('\nfunction showModulosSelectorEstudiante()', comienzo);
        assert.ok(comienzo >= 0 && fin > comienzo);
        const calls = [];
        const elements = {};
        for (const id of ['clasesContainer', 'modulosSelector', 'clasesContent']) elements[id] = { style: {} };
        const ctx = {
            console: { log() {}, error() {} },
            document: { getElementById: id => elements[id], querySelector: () => ({}) },
            sessionStorage: { getItem: () => JSON.stringify({ programa: 'Belleza Integral' }) },
            localStorage: { getItem: () => null },
            window: {
                queryOptimized: async () => [{ id: 'normal', estado: 'publicado' }],
                history: { pushState() {} },
                loadClasesInteractivasPorModulo: modulo => calls.push(['interactivas', modulo])
            },
            where: () => ({}), normalizeVisibilityValue: v => String(v || '').toLowerCase(),
            getReintentosDisponibles: async () => [],
            filterByUserAccess: items => items,
            getModuloName: value => value,
            sortClases() {}, updateClasesStats() {}, renderClases() { calls.push(['normales', ctx.filteredClases.length]); },
            allClases: [], filteredClases: []
        };
        vm.runInNewContext(app.slice(comienzo, fin) + '\nthis.load = loadClasesByModulo;', ctx);
        await ctx.load('modulo1');
        assert.deepEqual(calls, [['normales', 1], ['interactivas', 'modulo1']]);
    });

test('el listado interactivo aparece en su contenedor sin modificar clases normales', async () => {
    const inicio = claseSource.indexOf('async function loadClasesInteractivasPorModulo(');
    const fin = claseSource.indexOf('\n/**\n * Volver al selector', inicio);
    assert.ok(inicio >= 0 && fin > inicio);
    const interactivo = { innerHTML: '' };
    const normal = { innerHTML: 'Clase normal existente' };
    const ctx = {
        console, db: {},
        sessionStorage: { getItem: () => JSON.stringify({ programa: 'Belleza Integral', horario: 'Domingo' }) },
        document: { getElementById: id => id === 'clasesInteractivasModuloContainer' ? interactivo : normal },
        collection: () => ({}), getDocs: async () => ({ forEach: cb => cb({ id: 'interactiva', data: () => ({ titulo: 'IA' }) }) }),
        clasesInteractivasDisponibles: clases => clases,
        cargarProgresoEstudiante: async () => {},
        tarjetaClaseHtml: clase => `<article>${clase.titulo}</article>`,
        estadoHtml: (_icon, text) => text
    };
    vm.runInNewContext('let cargaModuloInteractivo = 0, listaInteractivaEnModulo = false, allClasesInteractivas = [], estudianteProgressoClases = {};\n' +
        claseSource.slice(inicio, fin) + '\nthis.load = loadClasesInteractivasPorModulo;', ctx);
    await ctx.load('modulo1');
    assert.match(interactivo.innerHTML, /<article>IA<\/article>/);
    assert.equal(normal.innerHTML, 'Clase normal existente');
});

function crearCalificador(clase) {
    const contexto = {
        generarSopa: sopa.api.generarSopa,
        construirCrucigrama: () => ({ celdas: new Map([['0-0', { letra: 'A' }], ['0-1', { letra: 'B' }]]) }),
        currentClaseInteractivaViewing: clase
    };
    vm.runInNewContext(
        ['resolverTipoActividad', 'normalizarCategoria', 'normalizarRespuestaTexto', 'puntajePregunta', 'calcularNotaClase']
            .map(nombre => extraer(claseSource, nombre)).join('\n') +
        '\nthis.api = { puntajePregunta, calcularNotaClase };',
        contexto
    );
    return contexto.api;
}

test('la nota depende de los aciertos reales y no cuenta las lecciones sin actividad', () => {
    const clase = {
        secciones: [
            { actividad: { tipo: 'verdadero_falso', preguntas: [{ respuestaCorrecta: true }, { respuestaCorrecta: false }] } },
            { actividad: { tipo: 'multiple', preguntas: [{ respuestaCorrecta: 2 }] } },
            { contenido: 'solo lectura' }
        ],
        respuestas: { '0-0': true, '0-1': true, '1-0': 2 }
    };
    const { calcularNotaClase } = crearCalificador(clase);
    const resultado = calcularNotaClase();
    assert.equal(resultado.total, 2);
    assert.equal(resultado.correctas, 1.5);
    assert.equal(resultado.nota, 7.5);

    clase.respuestas = { '0-0': false, '0-1': true, '1-0': 1 };
    assert.equal(calcularNotaClase().nota, 0);
    clase.respuestas = { '0-0': true, '0-1': false, '1-0': 2 };
    assert.equal(calcularNotaClase().nota, 10);
});

test('cada tipo de actividad puntúa proporcionalmente a sus aciertos', () => {
    const { puntajePregunta } = crearCalificador({ secciones: [] });
    assert.equal(puntajePregunta('relacionar', { pares: [{}, {}, {}, {}] }, { 0: 0, 1: 1, 2: 0 }), 0.5);
    assert.equal(puntajePregunta('ordenar', {}, { correcta: true }), 1);
    assert.equal(puntajePregunta('ordenar', {}, { correcta: false }), 0);
    assert.equal(puntajePregunta('clasificar', { categorias: ['Secos', 'Líquidos'], elementos: [
        { categoria: 'Secos' }, { categoria: 'Líquidos' }, { categoria: 'Secos' }, { categoria: 'Líquidos' }] }, { 0: 0, 1: 1, 2: 1 }), 0.5);
    assert.equal(puntajePregunta('crucigrama', {}, { '0-0': { valor: 'A' }, '0-1': { valor: 'X' } }), 0.5);
    assert.equal(puntajePregunta('escritura_libre', { longitudMinima: 40 }, { palabras: 10 }), 0.25);
    assert.equal(puntajePregunta('escritura_libre', { longitudMinima: 40 }, { palabras: 90 }), 1);
    assert.equal(puntajePregunta('sopa_letras', { palabras: ['PAN', 'SAL'] }, { encontradas: ['PAN'] }), 0.5);
    assert.equal(puntajePregunta('verdadero_falso', { respuestaCorrecta: true }, undefined), 0);
});

test('completar usa la clave de respuestas si existe y, si no, puntúa por blancos llenados', () => {
    const { puntajePregunta } = crearCalificador({ secciones: [] });
    const sinClave = { texto: 'La [BLANK] y el [BLANK]' };
    assert.equal(puntajePregunta('completar', sinClave, ['sal', '']), 0.5);
    assert.equal(puntajePregunta('completar', sinClave, ['sal', 'agua']), 1);
    const conClave = { texto: 'La [BLANK] y el [BLANK]', respuestas: ['sal', 'agua'] };
    assert.equal(puntajePregunta('completar', conClave, ['SAL', 'harina']), 0.5);
});
