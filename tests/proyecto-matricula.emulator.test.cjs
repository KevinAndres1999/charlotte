const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, getDocs, collection } = require('firebase/firestore');

test('un correo verificado accede a su proyecto con matrícula antigua sin asumir el UID del registro', async () => {
    const env = await initializeTestEnvironment({
        projectId: 'demo-charlotte-legacy',
        firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') }
    });
    const email = 'student@example.test';
    try {
        await env.withSecurityRulesDisabled(async context => {
            const db = context.firestore();
            await Promise.all([
                setDoc(doc(db, 'users', 'legacy-id'), { role: 'student', status: 'active', email }),
                setDoc(doc(db, 'users', 'auth-uid'), { email, puntos: 10 }),
                setDoc(doc(db, 'project_student_registry', email), { studentId: 'legacy-id' }),
                setDoc(doc(db, 'projects', email), { module_1: { name: 'Private' } }),
                setDoc(doc(db, 'users', 'wrong-id'), { role: 'student', email: 'other@example.test' }),
                setDoc(doc(db, 'project_student_registry', 'forged@example.test'), { studentId: 'wrong-id' })
            ]);
        });
        const student = env.authenticatedContext('auth-uid', { email, email_verified: true }).firestore();
        await assertSucceeds(getDoc(doc(student, 'projects', email)));
        await assertSucceeds(setDoc(doc(student, 'projects', email), { module_1: { name: 'Updated' } }));
        await assertSucceeds(getDoc(doc(student, 'project_student_registry', email)));
        await assertFails(getDocs(collection(student, 'project_student_registry')));
        await assertFails(setDoc(doc(student, 'project_student_registry', email), { studentId: 'wrong-id' }));
        const peer = env.authenticatedContext('peer', { email: 'peer@example.test', email_verified: true }).firestore();
        await assertFails(getDoc(doc(peer, 'projects', email)));
        await assertFails(getDoc(doc(peer, 'project_student_registry', email)));
        const unverified = env.authenticatedContext('auth-uid', { email, email_verified: false }).firestore();
        await assertFails(getDoc(doc(unverified, 'projects', email)));
        const wrong = env.authenticatedContext('wrong', { email: 'forged@example.test', email_verified: true }).firestore();
        await assertFails(getDoc(doc(wrong, 'projects', 'forged@example.test')));
        await assertSucceeds(getDoc(doc(student, 'projects', email)));
    } finally { await env.cleanup(); }
});
