'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'admin', 'modules', 'usuarios.js'), 'utf8');

test('cambio de programa actualiza perfil y registro de proyectos en un mismo lote', async () => {
    const helperStart = source.indexOf('async function ensureVerifiedAdminForProjectRegistry(');
    const helperEnd = source.indexOf('function getUserTimestamp(', helperStart);
    const start = source.indexOf('async function guardarEdicionUsuarioAprobado(');
    const end = source.indexOf('async function convertirUsuarioADocente(', start);
    assert.ok(helperStart >= 0 && helperEnd > helperStart && start >= 0 && end > start);
    const operations = [];
    let commits = 0;
    const elements = {
        editUserAprobadoPrograma: { value: 'Panadería' },
        editUserAprobadoSede: { value: 'Sede' },
        editUserAprobadoHorario: { value: 'Mañana' },
        editUserAprobadoEstadoPagos: { value: 'pagos_al_dia' },
        editUserAprobadoModal: { remove() {} }
    };
    const context = {
        db: { batch: () => ({
            update: (ref, data) => operations.push({ kind: 'update', ref, data }),
            set: (ref, data) => operations.push({ kind: 'set', ref, data }),
            commit: async () => { commits++; }
        }) },
        doc: (_db, name, id) => ({ name, id }),
        document: { getElementById: id => elements[id] },
        allApprovedUsers: [{ id: 'student', email: 'Alumno@example.test' }],
        renderApprovedUsers() {}, actualizarDashboardUsuarios() {},
        alert() {}, console, Date,
        window: { auth: { currentUser: {
            emailVerified: true,
            reload: async () => {},
            getIdToken: async () => {}
        } } }
    };
    vm.runInNewContext(source.slice(helperStart, helperEnd) + source.slice(start, end) +
        '\nthis.guardarEdicionUsuarioAprobado = guardarEdicionUsuarioAprobado;', context);
    await context.guardarEdicionUsuarioAprobado('student');
    assert.equal(commits, 1);
    assert.equal(operations.length, 2);
    assert.equal(operations[0].ref.name, 'users');
    assert.equal(operations[0].data.programa, 'Panadería');
    assert.equal(operations[1].ref.name, 'project_student_registry');
    assert.equal(operations[1].ref.id, 'alumno@example.test');
    assert.equal(operations[1].data.program, 'panaderia');
    assert.equal(operations[1].data.programOriginal, 'Panadería');
});

test('administrador con correo sin verificar no persiste cambios en el registro de proyectos', async () => {
    const helperStart = source.indexOf('async function ensureVerifiedAdminForProjectRegistry(');
    const helperEnd = source.indexOf('function getUserTimestamp(', helperStart);
    const start = source.indexOf('async function guardarEdicionUsuarioAprobado(');
    const end = source.indexOf('async function convertirUsuarioADocente(', start);
    const operations = [];
    let commits = 0;
    let verificationsSent = 0;
    const elements = {
        editUserAprobadoPrograma: { value: 'Panadería' },
        editUserAprobadoSede: { value: 'Sede' },
        editUserAprobadoHorario: { value: 'Mañana' },
        editUserAprobadoEstadoPagos: { value: 'pagos_al_dia' },
        editUserAprobadoModal: { remove() {} }
    };
    const context = {
        db: { batch: () => ({
            update: (ref, data) => operations.push({ kind: 'update', ref, data }),
            set: (ref, data) => operations.push({ kind: 'set', ref, data }),
            commit: async () => { commits++; }
        }) },
        doc: (_db, name, id) => ({ name, id }),
        document: { getElementById: id => elements[id] },
        allApprovedUsers: [{ id: 'student', email: 'Alumno@example.test' }],
        renderApprovedUsers() {}, actualizarDashboardUsuarios() {},
        alert() {}, confirm: () => true, console, Date,
        window: { auth: { currentUser: {
            emailVerified: false,
            reload: async () => {},
            sendEmailVerification: async () => { verificationsSent++; }
        } } }
    };
    vm.runInNewContext(source.slice(helperStart, helperEnd) + source.slice(start, end) +
        '\nthis.guardarEdicionUsuarioAprobado = guardarEdicionUsuarioAprobado;', context);
    await context.guardarEdicionUsuarioAprobado('student');
    assert.equal(commits, 0);
    assert.equal(operations.length, 0);
    assert.equal(verificationsSent, 1);
});
