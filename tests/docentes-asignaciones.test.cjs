'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'docentes.html'), 'utf8');
const start = html.indexOf('        const currentUserRaw = sessionStorage.getItem');
const end = html.indexOf('        init();', start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);

function harness({ users, legacy = [], access = [], marker = false } = {}) {
    const records = new Map([
        ['users', users || [
            { id: 'teacher', role: 'teacher', email: 'docente@example.test' },
            { id: 'student', role: 'student', email: 'alumno@example.test', programa: 'Panadería' }
        ]],
        ['teacher_assignments', legacy],
        ['project_teacher_access', access]
    ]);
    const elements = new Map();
    const writes = [];
    const getElement = id => {
        if (!elements.has(id)) elements.set(id, {
            value: '', innerHTML: '', textContent: '', disabled: false,
            addEventListener() {}
        });
        return elements.get(id);
    };
    const context = {
        sessionStorage: { getItem: () => JSON.stringify({ role: 'admin', email: 'admin@example.test' }) },
        window: { FIREBASE_CONFIG: {} },
        document: { getElementById: getElement },
        initializeApp: () => ({}), getFirestore: () => ({}),
        getAuth: () => ({ currentUser: { uid: 'admin' } }),
        collection: (_db, name) => name,
        doc: (_db, name, id) => ({ name, id }),
        getDocs: async name => ({
            docs: (records.get(name) || []).map(({ id, ...data }) => ({ id, data: () => data }))
        }),
        getDoc: async () => ({ exists: () => marker }),
        setDoc: async (ref, data) => { writes.push({ kind: 'set', ref, data }); },
        deleteDoc: async ref => { writes.push({ kind: 'delete', ref }); },
        writeBatch: () => {
            const pending = [];
            return {
                set: (ref, data) => pending.push({ kind: 'batch', ref, data }),
                commit: async () => { writes.push(...pending); }
            };
        },
        confirm: () => true,
        console: { error() {} },
        Date
    };
    vm.runInNewContext(source + '\nthis.api = { loadData, saveAssignment, deleteAssignment, prepararAccesos };', context);
    return { api: context.api, getElement, writes };
}

test('guardar y eliminar modifican el único documento de acceso del docente', async () => {
    const h = harness({ marker: true });
    await h.api.loadData();
    h.getElement('teacherSelect').value = 'teacher';
    h.getElement('programasInput').value = 'Panadería';
    h.getElement('emailsInput').value = 'ALUMNO@example.test';
    await h.api.saveAssignment();
    const saved = h.writes[0];
    assert.equal(saved.ref.name, 'project_teacher_access');
    assert.equal(saved.ref.id, 'teacher');
    assert.equal(saved.data.emails[0], 'alumno@example.test');
    assert.equal(saved.data.programs[0], 'panaderia');
    await h.api.deleteAssignment('teacher');
    assert.equal(h.writes[1].kind, 'delete');
    assert.equal(h.writes[1].ref.id, 'teacher');
});

test('preparación inicial agrupa asignaciones anteriores en un lote atómico', async () => {
    const h = harness({ legacy: [
        { id: 'uno', teacherId: 'teacher', studentEmails: ['alumno@example.test'] },
        { id: 'dos', teacherEmail: 'docente@example.test', programas: ['PANADERÍA'] }
    ] });
    await h.api.loadData();
    await h.api.prepararAccesos();
    const assignment = h.writes.find(write => write.ref.name === 'project_teacher_access');
    const registry = h.writes.find(write => write.ref.name === 'project_student_registry');
    assert.equal(assignment.ref.id, 'teacher');
    assert.equal(assignment.data.emails[0], 'alumno@example.test');
    assert.equal(assignment.data.programs[0], 'panaderia');
    assert.equal(registry.data.studentId, 'student');
    assert.equal(registry.data.programOriginal, 'Panadería');
    assert.ok(h.writes.some(write => write.ref.name === 'project_access_setup'));
});

test('preparación rechaza identidades ambiguas y no hace escrituras parciales', async () => {
    const h = harness({ legacy: [{ id: 'uno', teacherId: 'teacher', studentIds: ['desconocido'] }] });
    await h.api.loadData();
    await assert.rejects(h.api.prepararAccesos(), /ID de estudiante no identificado/);
    assert.equal(h.writes.length, 0);
    const already = harness({ marker: true });
    await already.api.loadData();
    await assert.rejects(already.api.prepararAccesos(), /ya se realizó/);
    assert.equal(already.writes.length, 0);
});
