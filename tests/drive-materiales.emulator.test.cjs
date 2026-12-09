'use strict';
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, setDoc, updateDoc, deleteDoc } = require('firebase/firestore');

test('solo administración controla la matrícula y las publicaciones que conceden acceso a Drive', async () => {
    const env = await initializeTestEnvironment({
        projectId: 'demo-charlotte-drive',
        firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') }
    });
    try {
        await env.withSecurityRulesDisabled(async context => {
            const db = context.firestore();
            await Promise.all([
                setDoc(doc(db, 'users', 'admin'), { role: 'admin' }),
                setDoc(doc(db, 'users', 'student'), {
                    role: 'student', email: 'alumno@example.test', programa: 'Panaderia',
                    sede: 'Quito', horario: 'Sabado', status: 'active'
                }),
                setDoc(doc(db, 'materials', 'private'), { visible: true, programa: 'Panaderia' })
            ]);
        });
        const student = env.authenticatedContext('student').firestore();
        const admin = env.authenticatedContext('admin').firestore();
        const newStudent = env.authenticatedContext('new-student').firestore();
        const profile = doc(student, 'users', 'student');
        for (const change of [{ programa: 'Otro' }, { sede: 'Otra' }, { horario: 'Otro' },
            { email: 'otro@example.test' }, { status: 'approved' }, { role: 'admin' }]) {
            await assertFails(updateDoc(profile, change));
        }
        await assertSucceeds(updateDoc(profile, { telefono: '123' }));
        await assertFails(setDoc(doc(newStudent, 'users', 'new-student'), { role: 'student', status: 'active' }));
        await assertSucceeds(setDoc(doc(newStudent, 'users', 'new-student'), { role: 'student', status: 'pending' }));
        await assertFails(setDoc(doc(student, 'materials', 'new'), { visible: true }));
        await assertFails(updateDoc(doc(student, 'materials', 'private'), { visible: true, programa: 'Otro' }));
        await assertFails(deleteDoc(doc(student, 'materials', 'private')));
        await assertSucceeds(updateDoc(doc(admin, 'users', 'student'), { status: 'retired', sede: 'Otra' }));
        await assertSucceeds(setDoc(doc(admin, 'materials', 'new'), { visible: true }));
        await assertSucceeds(deleteDoc(doc(admin, 'materials', 'private')));
    } finally {
        await env.cleanup();
    }
});
