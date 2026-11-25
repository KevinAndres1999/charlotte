const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'registro.html'), 'utf8');
const start = html.indexOf('        const registerForm =');
const end = html.indexOf('    </script>', start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);

function harness({ fallaCorreo = false, fallaFirestore = false } = {}) {
    let submit;
    const button = { disabled: false, innerHTML: '' };
    const elements = {
        registerForm: { querySelector: () => button, addEventListener: (_, fn) => { submit = fn; } },
        message: { textContent: '', className: '', style: {} },
        password: { value: 'clave-segura' },
        confirmPassword: { value: 'clave-segura' },
        email: { value: 'estudiante@example.test' },
        name: { value: 'Estudiante' },
        cedula: { value: '123' }, telefono: { value: '123' },
        programa: { value: 'Panadería' }, sede: { value: 'Centro' }
    };
    const calls = { saved: [], email: [], deleted: [], timers: [] };
    const user = { uid: 'uid-prueba' };
    const context = {
        document: { getElementById: id => elements[id] },
        window: { location: {} },
        db: {}, auth: {},
        query: () => ({}), collection: () => ({}), where: () => ({}),
        getDocs: async () => ({ empty: true }),
        createUserWithEmailAndPassword: async () => ({ user }),
        doc: (_db, collectionName, id) => ({ collectionName, id }),
        setDoc: async (ref, data) => {
            if (fallaFirestore) throw new Error('Error Firestore');
            calls.saved.push({ ref, data });
        },
        sendEmailVerification: async actual => {
            if (fallaCorreo) throw new Error('Error de correo');
            calls.email.push(actual);
        },
        deleteUser: async actual => { calls.deleted.push(actual); },
        setTimeout: (callback, delay) => { calls.timers.push({ callback, delay }); },
        console: { log() {}, warn() {}, error() {} },
        Date
    };
    vm.runInNewContext(source, context);
    return { calls, elements, button, submit: () => submit({ preventDefault() {} }) };
}

test('registra la solicitud y envía el correo de verificación', async () => {
    const h = harness();
    await h.submit();
    assert.equal(h.calls.saved.length, 1);
    assert.equal(h.calls.saved[0].ref.collectionName, 'pendingStudents');
    assert.equal(h.calls.saved[0].data.password, undefined);
    assert.equal(h.calls.email.length, 1);
    assert.equal(h.calls.deleted.length, 0);
    assert.match(h.elements.message.textContent, /verifica tu dirección/);
    assert.match(h.elements.message.textContent, /aprobación del administrador/);
    assert.equal(h.calls.timers.length, 1);
});

test('fallar el correo no elimina la cuenta ni la solicitud creada', async () => {
    const h = harness({ fallaCorreo: true });
    await h.submit();
    assert.equal(h.calls.saved.length, 1);
    assert.equal(h.calls.deleted.length, 0);
    assert.match(h.elements.message.textContent, /no se pudo enviar el correo/);
    assert.match(h.elements.message.textContent, /Mi Proyecto/);
    assert.equal(h.calls.timers.length, 0);
    assert.equal(h.button.disabled, true);
});

test('si falla la solicitud se revierte la cuenta y no se envía correo', async () => {
    const h = harness({ fallaFirestore: true });
    await h.submit();
    assert.equal(h.calls.deleted.length, 1);
    assert.equal(h.calls.email.length, 0);
    assert.equal(h.button.disabled, false);
    assert.match(h.elements.message.textContent, /Error al registrar/);
});
