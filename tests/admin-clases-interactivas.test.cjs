'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const source = fs.readFileSync(path.join(root, 'js', 'admin', 'modules', 'clases.js'), 'utf8');

function setup() {
    const alerts = [];
    const writes = [];
    const elements = {};
    for (const [id, value] of Object.entries({
        interactivaTitulo: 'Clase', interactivaPrograma: 'Belleza Integral', interactivaModulo: 'modulo1',
        interactivaTemasBase: 'Tema', interactivaDescripcion: 'Descripción',
        interactivaSecciones: '', interactivaActividadesPorSeccion: '3',
        'seccion-contenido-0': '<p>Contenido</p>', 'seccion-imagen-url-0': '',
        'seccion-actividad-tipo-0': 'multiple', 'seccion-actividad-titulo-0': 'Actividad',
        'seccion-actividad-preguntas-0': '[{"pregunta":"¿Cómo?"}]'
    })) elements[id] = { value };
    elements.seccionesContainer = { querySelectorAll: () => [{}], innerHTML: '' };
    elements.seccionesPreview = { style: {} };
    elements.claseInteractivaForm = { reset() {} };
    const document = {
        getElementById: id => elements[id],
        querySelectorAll: selector => selector.includes('interactivaSedes') ? [{ value: 'Carapungo' }] : [{ value: 'Sábado Matutina' }]
    };
    const window = {
        db: {}, auth: { currentUser: { uid: 'admin' } },
        collection: (_db, name) => name,
        doc: (_db, name, id) => ({ name, id }),
        addDoc: async (name, data) => { writes.push({ name, data }); return { id: 'nuevo' }; },
        updateDoc: async (ref, data) => { writes.push({ ref, data }); },
        loadClasesList: async () => {}
    };
    const context = { window, document, console, alert: message => alerts.push(message) };
    vm.runInNewContext(source.replace('export default window.clasesModule;', ''), context);
    const module = window.clasesModule;
    module.limpiarContenidoInteractivo = content => content;
    module.seccionesActuales = [{
        numero: 1, titulo: 'Título original', contenido: '<p>Contenido</p>', imagenDescripcion: '',
        actividad: { tipo: 'multiple', titulo: 'Actividad', instruccion: 'Instrucción original', preguntas: [{ pregunta: '¿Cómo?' }] }
    }];
    return { module, elements, alerts, writes };
}

test('el modo interactivo convive con los modos existentes', () => {
    const ids = ['claseManualSection', 'claseIASection', 'clasesInteractivas', 'btnClaseManual', 'btnClaseIA', 'btnClaseInteractiva'];
    const elements = Object.fromEntries(ids.map(id => [id, { style: {}, setAttribute(name, value) { this[name] = value; } }]));
    const begin = html.indexOf('        function mostrarModoClase(modo) {');
    const end = html.indexOf('\n        // Función para cambiar entre modo', begin);
    assert.ok(begin >= 0 && end > begin);
    const ctx = { document: { getElementById: id => elements[id] }, window: { clasesModule: {} } };
    vm.runInNewContext(html.slice(begin, end) + '\nthis.mostrarModoClase = mostrarModoClase;', ctx);
    ctx.mostrarModoClase('interactiva');
    assert.equal(elements.clasesInteractivas.style.display, 'block');
    assert.equal(elements.claseManualSection.style.display, 'none');
    assert.equal(elements.btnClaseInteractiva['aria-pressed'], 'true');
    ctx.mostrarModoClase('ia');
    assert.equal(elements.clasesInteractivas.style.display, 'none');
    assert.equal(elements.claseIASection.style.display, 'block');
});

test('crear una clase guarda los datos y conserva el título y las instrucciones de cada sección', async () => {
    const { module, writes } = setup();
    await module.guardarClaseInteractiva();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].name, 'clasesInteractivas');
    assert.equal(writes[0].data.visible, true);
    assert.equal(writes[0].data.secciones[0].titulo, 'Título original');
    assert.equal(writes[0].data.secciones[0].actividad.instruccion, 'Instrucción original');
    assert.deepEqual(Array.from(writes[0].data.visiblePara), ['Carapungo-Sábado Matutina']);
});

test('editar actualiza el documento existente sin publicar ni reemplazar sus datos de creación', async () => {
    const { module, elements, writes } = setup();
    module.editandoId = 'existente';
    elements.interactivaTitulo.value = 'Título modificado';
    await module.guardarClaseInteractiva();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].ref.id, 'existente');
    assert.equal(writes[0].data.titulo, 'Título modificado');
    for (const key of ['visible', 'estado', 'fechaCreacion', 'creadorId', 'generadaConIA']) assert.equal(key in writes[0].data, false);
});

test('editar conserva combinaciones de visibilidad personalizadas si no cambian sede y horario', async () => {
    const { module, writes } = setup();
    module.editandoId = 'existente';
    module.editandoOriginal = {
        sedes: ['Carapungo'], horarios: ['Sábado Matutina'], visiblePara: []
    };
    await module.guardarClaseInteractiva();
    assert.deepEqual(Array.from(writes[0].data.visiblePara), []);
});

test('no guarda preguntas JSON inválidas ni una lista vacía', async () => {
    for (const invalid of ['{', '[]', '{}']) {
        const { module, elements, writes, alerts } = setup();
        elements['seccion-actividad-preguntas-0'].value = invalid;
        await module.guardarClaseInteractiva();
        assert.equal(writes.length, 0);
        assert.ok(alerts.length);
    }
});

test('solicita una cantidad de secciones antes de generar la clase', async () => {
    const { module, alerts } = setup();
    module.getAdminApiKey = async () => { throw new Error('No debe solicitar la clave'); };
    await module.generarClaseInteractivaConIA();
    assert.match(alerts[0], /cantidad de secciones/);
});

test('la interfaz y la carga del módulo enlazan el formulario con la generación', () => {
    for (const id of ['btnClaseInteractiva', 'clasesInteractivas', 'claseInteractivaForm', 'interactivaTemasBase', 'seccionesPreview', 'clasesList']) {
        assert.match(html, new RegExp(`id="${id}"`));
    }
    assert.doesNotMatch(html, /id="listaClasesInteractivas"/);
    assert.match(html, /onclick="generarClaseInteractivaConIA\(\)"/);
    assert.match(source, /export default window\.clasesModule;/);
    const admin = fs.readFileSync(path.join(root, 'js', 'admin', 'admin.js'), 'utf8');
    assert.match(admin, /clasesModule\.init\(\)/);
});
