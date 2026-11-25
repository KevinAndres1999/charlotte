'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'docente', 'proyecto.js'), 'utf8')
    .replace(/^import .*;\s*/gm, '').replace('export function ', 'function ');

function harness({ error, waiting } = {}) {
    class Element {
        constructor(tag) {
            this.tag = tag;
            this.children = [];
            this.textContent = '';
            this.value = '';
            this.hidden = false;
            this.style = {};
            this.listeners = {};
        }
        append(...children) { this.children.push(...children); }
        replaceChildren() { this.children = []; }
        setAttribute() {}
        addEventListener(type, callback) { this.listeners[type] = callback; }
    }
    const root = new Element('section');
    root.hidden = true;
    const user = { uid: 'teacher', email: 'docente@example.test', emailVerified: true };
    const auth = { currentUser: user };
    let observer;
    let writes = [];
    const context = {
        document: { createElement: tag => new Element(tag) },
        onAuthStateChanged: (_auth, callback) => { observer = callback; callback(user); },
        doc: (_db, collection, id) => ({ collection, id }),
        getDoc: async ref => {
            if (waiting) await waiting;
            if (error === ref.collection) throw new Error('permission-denied');
            return ref.collection === 'projects'
                ? { exists: () => true, data: () => ({ module_1: { nombre_negocio: { answer: '<img>' } }, module_5: { plan_financiero: { answer: 'Equilibrio: 40 unidades' } } }) }
                : { exists: () => true, data: () => ({ feedback: 'Anterior' }) };
        },
        setDoc: async (...args) => { writes.push(args); },
        console: { error() {} },
        Date
    };
    vm.runInNewContext(source + '\nthis.iniciarRevisionProyecto = iniciarRevisionProyecto;', context);
    const review = context.iniciarRevisionProyecto({}, auth, root, { email: user.email });
    const find = (tag, text) => root.children.find(child => child.tag === tag && (!text || child.textContent === text));
    return {
        root, review, auth, user, writes, find,
        change: changes => { Object.assign(user, changes); observer(user); }
    };
}

test('docente revisa el plan y guarda comentarios sin interpretar HTML', async () => {
    const h = harness();
    await h.review.revisar({ name: 'Estudiante', email: 'ALUMNO@example.test' });
    assert.equal(h.find('h2').textContent, 'Proyecto de Estudiante');
    assert.ok(h.find('p', '<img>'));
    assert.ok(h.find('p', 'Equilibrio: 40 unidades'));
    const input = h.find('label').children[0];
    assert.equal(input.value, 'Anterior');
    input.value = 'Sugerencia nueva';
    await h.find('button', 'Guardar comentarios').listeners.click();
    assert.equal(h.writes.length, 1);
    assert.equal(h.writes[0][0].id, 'alumno@example.test');
    assert.equal(h.writes[0][1].teacherEmail, 'docente@example.test');
    assert.equal(h.writes[0][1].feedback, 'Sugerencia nueva');
});

test('no permite editar comentarios si falla cualquiera de las lecturas', async () => {
    for (const error of ['projects', 'project_feedback']) {
        const h = harness({ error });
        await h.review.revisar({ email: 'alumno@example.test' });
        assert.match(h.find('p').textContent, /No se pudo cargar/);
        assert.equal(h.find('button', 'Guardar comentarios'), undefined);
        assert.equal(h.writes.length, 0);
    }
});

test('cambio de sesión oculta la revisión e impide presentar una lectura tardía', async () => {
    let resolve;
    const waiting = new Promise(done => { resolve = done; });
    const h = harness({ waiting });
    const loading = h.review.revisar({ email: 'alumno@example.test' });
    h.change({ uid: 'otro', email: 'otro@example.test' });
    resolve();
    await loading;
    assert.match(h.find('p').textContent, /sesión cambió/);
    assert.equal(h.find('h2'), undefined);
    assert.equal(h.writes.length, 0);
});

test('exige cuenta verificada coincidente y rechaza correos inválidos', async () => {
    const h = harness();
    h.user.emailVerified = false;
    await h.review.revisar({ email: 'alumno@example.test' });
    assert.match(h.find('p').textContent, /verifica tu correo/);
    h.user.emailVerified = true;
    await h.review.revisar({ email: 'mal/correo' });
    assert.match(h.find('p').textContent, /correo válido/);
    assert.equal(h.writes.length, 0);
});

test('el botón de calificación sigue deshabilitado tras volver a renderizar si no se cargaron notas', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'docente', 'app.js'), 'utf8');
    const gradeStart = app.indexOf('function getScaleMax()');
    const gradeEnd = app.indexOf('function valueByStudent(', gradeStart);
    assert.ok(gradeStart >= 0 && gradeEnd > gradeStart);
    const table = { innerHTML: '' };
    const context = {
        scoreType: { value: '100' }, moduleInput: { value: '' }, componentInput: { value: '' },
        studentsCache: [{ id: 'student', name: 'Alumno', email: 'alumno@example.test' }],
        gradesMap: new Map(), gradesAvailable: false, studentsTableWrap: table
    };
    vm.runInNewContext(app.slice(gradeStart, gradeEnd) + '\nthis.renderStudentsTable = renderStudentsTable;', context);
    context.renderStudentsTable();
    assert.match(table.innerHTML, /data-action="save-grade"[^>]*disabled/);
    assert.match(table.innerHTML, /data-action="review-project"/);
    context.renderStudentsTable();
    assert.match(table.innerHTML, /data-action="save-grade"[^>]*disabled/);
    context.gradesAvailable = true;
    context.renderStudentsTable();
    assert.doesNotMatch(table.innerHTML, /data-action="save-grade"[^>]*disabled/);
});
