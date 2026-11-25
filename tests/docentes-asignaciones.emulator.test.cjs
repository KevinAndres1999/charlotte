'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const firestore = require('firebase/firestore');

test('gestión real prepara, modifica y revoca accesos atómicamente', async () => {
    const env = await initializeTestEnvironment({
        projectId: 'demo-charlotte',
        firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') }
    });
    const admin = env.authenticatedContext('admin', { email: 'admin@example.test', email_verified: true }).firestore();
    const teacher = env.authenticatedContext('teacher', { email: 'docente@example.test', email_verified: true }).firestore();
    const project = firestore.doc(teacher, 'projects', 'alumno@example.test');
    try {
        await env.clearFirestore();
        await env.withSecurityRulesDisabled(async context => {
            const db = context.firestore();
            await Promise.all([
                firestore.setDoc(firestore.doc(db, 'users', 'admin'), { role: 'admin', email: 'admin@example.test' }),
                firestore.setDoc(firestore.doc(db, 'users', 'teacher'), { role: 'teacher', email: 'docente@example.test' }),
                firestore.setDoc(firestore.doc(db, 'users', 'student'), {
                    role: 'student', email: 'alumno@example.test', programa: 'Panadería'
                }),
                firestore.setDoc(firestore.doc(db, 'teacher_assignments', 'legacy'), {
                    teacherId: 'teacher', programas: ['PANADERÍA']
                }),
                firestore.setDoc(firestore.doc(db, 'projects', 'alumno@example.test'), { idea: 'privada' })
            ]);
        });
        const html = fs.readFileSync(path.join(__dirname, '..', 'docentes.html'), 'utf8');
        const start = html.indexOf('        const currentUserRaw = sessionStorage.getItem');
        const end = html.indexOf('        init();', start);
        assert.ok(start >= 0 && end > start);
        const elements = new Map();
        const element = id => {
            if (!elements.has(id)) elements.set(id, {
                value: '', innerHTML: '', textContent: '', disabled: false, addEventListener() {}
            });
            return elements.get(id);
        };
        const context = {
            sessionStorage: { getItem: () => JSON.stringify({ role: 'admin', email: 'admin@example.test' }) },
            window: { FIREBASE_CONFIG: {} }, document: { getElementById: element },
            ...firestore, initializeApp: () => ({}), getFirestore: () => admin,
            getAuth: () => ({ currentUser: { uid: 'admin' } }),
            setDoc: (ref, data) => firestore.setDoc(ref, structuredClone(data)),
            writeBatch: db => {
                const batch = firestore.writeBatch(db);
                return {
                    set: (ref, data) => batch.set(ref, structuredClone(data)),
                    commit: () => batch.commit()
                };
            },
            confirm: () => true, console, Date
        };
        vm.runInNewContext(html.slice(start, end) +
            '\nthis.api = { loadData, saveAssignment, deleteAssignment, prepararAccesos };', context);
        await context.api.loadData();
        await assertFails(firestore.getDoc(project));
        await context.api.prepararAccesos();
        await assertSucceeds(firestore.getDoc(project));
        await assertFails(firestore.setDoc(firestore.doc(teacher, 'project_teacher_access', 'teacher'), {
            emails: ['otro@example.test']
        }));
        element('teacherSelect').value = 'teacher';
        element('assignmentId').value = 'teacher';
        element('programasInput').value = 'Belleza Integral';
        await context.api.saveAssignment();
        await assertFails(firestore.getDoc(project));
        element('teacherSelect').value = 'teacher';
        element('assignmentId').value = 'teacher';
        element('programasInput').value = '';
        element('emailsInput').value = 'alumno@example.test';
        await context.api.saveAssignment();
        await assertSucceeds(firestore.getDoc(project));
        await context.api.deleteAssignment('teacher');
        await assertFails(firestore.getDoc(project));
        await assert.rejects(context.api.prepararAccesos(), /ya se realizó/);
        await assertFails(firestore.getDoc(project));
    } finally {
        await env.cleanup();
    }
});
