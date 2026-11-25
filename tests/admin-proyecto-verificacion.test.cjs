'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const start = html.indexOf('        async function sendProjectAdminVerification()');
const end = html.indexOf('        async function reviewProject(projectId)', start);
assert.ok(start >= 0 && end > start);

function harness(user) {
    const elements = {
        projectsList: { innerHTML: '' },
        'project-admin-verify': { disabled: false },
        'project-admin-verify-state': { textContent: '' }
    };
    let queries = 0;
    const context = {
        window: { auth: { currentUser: user } },
        document: { getElementById: id => elements[id] },
        console: { error() {} },
        db: {},
        collection: () => ({}),
        getDocs: async () => { queries++; return { empty: true }; }
    };
    vm.runInNewContext(html.slice(start, end) + '\nthis.api = { loadProjects, sendProjectAdminVerification };', context);
    return { ...context.api, elements, context, queries: () => queries };
}

test('administrador sin verificar puede solicitar el enlace sin consultar proyectos', async () => {
    let sent = 0;
    const user = { emailVerified: false, reload: async () => {}, sendEmailVerification: async () => { sent++; } };
    const h = harness(user);
    await h.loadProjects();
    assert.equal(h.queries(), 0);
    assert.match(h.elements.projectsList.innerHTML, /Enviar enlace de verificación/);
    await h.sendProjectAdminVerification();
    assert.equal(sent, 1);
    assert.match(h.elements['project-admin-verify-state'].textContent, /Enviamos el enlace/);
    assert.equal(h.elements['project-admin-verify'].disabled, false);
});

test('tras verificar se renueva el token y se consultan proyectos', async () => {
    const user = { emailVerified: false, reload: async function () { this.emailVerified = true; }, getIdToken: async force => { assert.equal(force, true); } };
    const h = harness(user);
    await h.loadProjects();
    assert.equal(h.queries(), 1);
    assert.match(h.elements.projectsList.innerHTML, /No hay proyectos/);
});

test('se muestra error si falla el envío y se bloquea la consulta si cambia la sesión', async () => {
    const user = { emailVerified: false, reload: async () => {}, sendEmailVerification: async () => { throw new Error('network'); } };
    const h = harness(user);
    await h.sendProjectAdminVerification();
    assert.match(h.elements['project-admin-verify-state'].textContent, /No se pudo enviar/);
    user.reload = async () => { h.context.window.auth.currentUser = null; };
    await h.loadProjects();
    assert.equal(h.queries(), 0);
    assert.match(h.elements.projectsList.innerHTML, /Error al cargar proyectos/);
});
