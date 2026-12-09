'use strict';
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, setDoc, getDoc, getDocs, collection, query, where, updateDoc, deleteDoc, runTransaction } = require('firebase/firestore');

test('entregas privadas conservan consultas propias, revisión docente y reintentos autorizados', async () => {
    const env = await initializeTestEnvironment({
        projectId: 'demo-charlotte-tareas',
        firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') }
    });
    const email = 'student@example.test';
    const id = `activity-${email}`;
    try {
        await env.withSecurityRulesDisabled(async context => {
            const db = context.firestore();
            await Promise.all([
                setDoc(doc(db, 'users', 'admin'), { role: 'admin' }),
                setDoc(doc(db, 'users', 'teacher'), { role: 'teacher' }),
                setDoc(doc(db, 'users', 'student'), { role: 'student', email, status: 'active' }),
                setDoc(doc(db, 'activities', 'activity'), { programa: 'Panaderia' }),
                setDoc(doc(db, 'entregas', `legacy-${email}`), { actividadId: 'legacy', estudianteId: email, entrega: 'Anterior' })
            ]);
        });
        const student = env.authenticatedContext('student', { email, email_verified: false }).firestore();
        const peer = env.authenticatedContext('peer', { email: 'peer@example.test', email_verified: true }).firestore();
        const admin = env.authenticatedContext('admin').firestore();
        const teacher = env.authenticatedContext('teacher').firestore();
        const reference = doc(student, 'entregas', id);
        const data = { actividadId: 'activity', estudianteId: email, estudianteUid: 'student',
            entrega: '', adjuntoDrive: { id: 'private-file' }, reintentoPermitido: false, calificada: false };

        await assertSucceeds(runTransaction(student, async transaction => {
            const missing = await transaction.get(reference);
            if (missing.exists()) throw new Error('Expected first submission');
            transaction.set(reference, data);
        }));
        await assertSucceeds(getDoc(reference));
        await assertSucceeds(getDocs(query(collection(student, 'entregas'), where('estudianteId', '==', email))));
        await assertSucceeds(getDoc(doc(student, 'entregas', `legacy-${email}`)));
        await assertFails(getDoc(doc(peer, 'entregas', id)));
        await assertFails(getDocs(collection(peer, 'entregas')));
        await assertFails(updateDoc(doc(peer, 'entregas', id), { entrega: 'Manipulada' }));
        await assertFails(deleteDoc(reference));
        await assertFails(setDoc(doc(student, 'entregas', 'forged-id'), data));
        await assertFails(setDoc(doc(student, 'entregas', `other-${email}`), { ...data, actividadId: 'other', estudianteUid: 'peer' }));
        await assertFails(updateDoc(reference, { reintentoPermitido: true }));
        await assertFails(updateDoc(reference, { estudianteId: 'peer@example.test' }));
        await assertFails(updateDoc(doc(student, 'activities', 'activity'), { programa: 'Otro' }));

        await assertSucceeds(getDocs(collection(teacher, 'entregas')));
        await assertSucceeds(updateDoc(doc(teacher, 'entregas', id), { calificada: true, nota: 90 }));
        await assertFails(updateDoc(reference, { entrega: 'Intento no autorizado' }));
        await assertSucceeds(updateDoc(doc(admin, 'entregas', id), { reintentoPermitido: true }));
        await assertSucceeds(updateDoc(reference, { entrega: 'Nuevo intento', reintentoPermitido: false }));
        await assertFails(updateDoc(reference, { entrega: 'Otro intento sin permiso' }));

        const unknown = env.authenticatedContext('unapproved', { email, email_verified: false }).firestore();
        await assertFails(getDoc(doc(unknown, 'entregas', `legacy-${email}`)));
    } finally { await env.cleanup(); }
});
