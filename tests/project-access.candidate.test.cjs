const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
    initializeTestEnvironment, assertSucceeds, assertFails
} = require('@firebase/rules-unit-testing');
const { collection, deleteDoc, doc, getDoc, getDocs, setDoc } = require('firebase/firestore');
const { crearPlanAcceso } = require('../scripts/project-access-plan.cjs');

// Run with the Firestore emulator and locally installed firebase and
// @firebase/rules-unit-testing. Local rules are not deployed automatically.
test('reglas locales de acceso a proyectos y comentarios', async t => {
    const env = await initializeTestEnvironment({
        projectId: 'demo-charlotte',
        firestore: {
            rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8')
        }
    });
    const email = 'alumno@example.test';
    const db = (uid, address, verified = true) => env.authenticatedContext(uid, {
        email: address, email_verified: verified
    }).firestore();
    const owner = db('alumno', email);
    const other = db('otro', 'otro@example.test');
    const unverified = db('alumno', email, false);
    const teacher = db('docente', 'docente@example.test');
    const unassigned = db('no-asignado', 'otrodocente@example.test');
    const admin = db('admin', 'admin@example.test');
    const anonymous = env.unauthenticatedContext().firestore();
    const project = database => doc(database, 'projects', email);
    const feedback = database => doc(database, 'project_feedback', email);
    const access = database => doc(database, 'project_teacher_access', 'docente');
    const registry = database => doc(database, 'project_student_registry', email);

    try {
        await env.clearFirestore();
        await env.withSecurityRulesDisabled(async context => {
            const seed = context.firestore();
            await Promise.all([
                setDoc(doc(seed, 'users', 'admin'), { role: 'admin' }),
                setDoc(doc(seed, 'users', 'alumno'), { role: 'student' }),
                setDoc(doc(seed, 'users', 'docente'), { rol: 'docente' }),
                setDoc(doc(seed, 'users', 'no-asignado'), { role: 'teacher' }),
                setDoc(doc(seed, 'users', 'legado-123'), { role: 'student', email, programa: 'panaderia' }),
                setDoc(project(seed), { idea: 'datos privados', program: 'no confiable' }),
                setDoc(feedback(seed), { feedback: 'orientación', teacherEmail: 'admin@example.test' }),
                setDoc(access(seed), { emails: [email], studentIds: [], programs: [] }),
                setDoc(registry(seed), { studentId: 'legado-123', program: 'panaderia', programOriginal: 'panaderia' })
            ]);
        });

        await t.test('propietario verificado puede leer y guardar; otros no', async () => {
            await assertSucceeds(getDoc(project(owner)));
            await assertSucceeds(setDoc(project(owner), { idea: 'actualizada' }, { merge: true }));
            await assertSucceeds(getDoc(feedback(owner)));
            await assertFails(setDoc(feedback(owner), { feedback: 'comentario falso', teacherEmail: email }));
            await assertFails(deleteDoc(project(owner)));
            for (const database of [other, unverified, anonymous]) {
                await assertFails(getDoc(project(database)));
                await assertFails(setDoc(project(database), { idea: 'intrusión' }));
                await assertFails(getDoc(feedback(database)));
                await assertFails(setDoc(feedback(database), { feedback: 'falso', teacherEmail: email }));
            }
            await assertFails(getDocs(collection(owner, 'projects')));
        });

        await t.test('administrador verificado gestiona proyectos, comentarios y autorización', async () => {
            await assertSucceeds(getDocs(collection(admin, 'projects')));
            await assertSucceeds(getDocs(collection(admin, 'project_feedback')));
            await assertSucceeds(setDoc(feedback(admin), { feedback: 'revisión', teacherEmail: 'admin@example.test' }));
            await assertSucceeds(setDoc(registry(admin), { studentId: 'legado-123', program: 'panaderia', programOriginal: 'panaderia' }));
            await assertSucceeds(setDoc(access(admin), { emails: [email] }));
            const noVerificado = db('admin', 'admin@example.test', false);
            await assertFails(getDoc(project(noVerificado)));
            await assertFails(setDoc(access(noVerificado), { emails: [email] }));
        });

        await t.test('docente asignado por correo solo lee y comenta con su identidad', async () => {
            await assertSucceeds(getDoc(access(teacher)));
            await assertFails(getDoc(doc(unassigned, 'project_teacher_access', 'docente')));
            await assertFails(getDoc(doc(teacher, 'teacher_assignments', 'legacy')));
            await assertSucceeds(getDoc(project(teacher)));
            await assertSucceeds(getDoc(feedback(teacher)));
            await assertFails(getDoc(project(db('docente', 'docente@example.test', false))));
            await assertSucceeds(setDoc(feedback(teacher), {
                feedback: 'Sugerencia', teacherEmail: 'docente@example.test'
            }));
            await assertFails(setDoc(feedback(teacher), {
                feedback: 'Falsificación', teacherEmail: 'admin@example.test'
            }));
            await assertFails(setDoc(project(teacher), { idea: 'intrusión' }));
            await assertFails(getDocs(collection(teacher, 'projects')));
            await assertFails(getDoc(project(unassigned)));
            await assertFails(setDoc(feedback(unassigned), {
                feedback: 'Sin asignación', teacherEmail: 'otrodocente@example.test'
            }));
        });

        await t.test('asignaciones por ID y programa usan únicamente el registro confiable', async () => {
            await assertSucceeds(setDoc(access(admin), { studentIds: ['legado-123'] }));
            await assertSucceeds(getDoc(project(teacher)));
            await assertSucceeds(setDoc(access(admin), { programs: ['panaderia'] }));
            await assertSucceeds(getDoc(project(teacher)));
            await assertSucceeds(setDoc(registry(admin), { studentId: 'legado-123', program: 'belleza' }));
            await assertFails(getDoc(project(teacher)));
            await assertSucceeds(setDoc(project(owner), { program: 'panaderia' }, { merge: true }));
            await assertFails(getDoc(project(teacher)));
            await assertFails(setDoc(registry(owner), { program: 'panaderia' }));
            await assertFails(setDoc(registry(teacher), { program: 'panaderia' }));
            await assertFails(setDoc(access(teacher), { emails: [email] }));
            await assertFails(setDoc(doc(unassigned, 'project_teacher_access', 'no-asignado'), { emails: [email] }));
        });

        await t.test('el plan normalizado coincide con las reglas para un programa con acentos', async () => {
            const users = [
                { id: 'docente', role: 'docente', email: 'docente@example.test' },
                { id: 'alumno', role: 'student', email, programa: 'Panadería y Pastelería' }
            ];
            const assignments = [{ id: 'asignacion', teacherId: 'docente', programas: ['PANADERIA Y PASTELERIA'] }];
            const plan = crearPlanAcceso({ users, assignments });
            await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users', 'alumno'), users[1]));
            await assertSucceeds(setDoc(access(admin), plan.teacherAccess.docente));
            await assertSucceeds(setDoc(registry(admin), plan.studentRegistry[email]));
            await assertSucceeds(getDoc(project(teacher)));
            await assertFails(setDoc(doc(owner, 'users', 'alumno'), { programa: 'Otro' }, { merge: true }));
            users[1].programa = 'Belleza integral';
            const changed = crearPlanAcceso({ users, assignments });
            await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), 'users', 'alumno'), users[1]));
            await assertFails(getDoc(project(teacher)));
            await assertSucceeds(setDoc(registry(admin), changed.studentRegistry[email]));
            await assertFails(getDoc(project(teacher)));
        });

        await t.test('una asignación de otro UID y datos incompletos no conceden acceso', async () => {
            await assertSucceeds(deleteDoc(access(admin)));
            await assertSucceeds(setDoc(doc(admin, 'project_teacher_access', 'docente-distinto'), {
                emails: [email]
            }));
            await assertFails(getDoc(project(teacher)));
            await assertSucceeds(setDoc(access(admin), { studentIds: [''], programs: [''] }));
            await assertSucceeds(setDoc(registry(admin), {}));
            await assertFails(getDoc(project(teacher)));
            await assertSucceeds(setDoc(access(admin), { programs: ['panaderia'] }));
            await assertSucceeds(deleteDoc(registry(admin)));
            await assertFails(getDoc(project(teacher)));
        });

        await t.test('revocar asignación o rol elimina el acceso inmediatamente', async () => {
            await assertSucceeds(setDoc(access(admin), { emails: [email] }));
            await assertSucceeds(getDoc(project(teacher)));
            await assertSucceeds(deleteDoc(access(admin)));
            await assertFails(getDoc(project(teacher)));
            await assertFails(getDoc(feedback(teacher)));
            await assertFails(setDoc(feedback(teacher), { feedback: 'Sin acceso', teacherEmail: 'docente@example.test' }));
            await assertSucceeds(setDoc(access(admin), { emails: [email] }));
            await env.withSecurityRulesDisabled(context =>
                setDoc(doc(context.firestore(), 'users', 'docente'), { role: 'student' })
            );
            await assertFails(getDoc(project(teacher)));
        });

        await t.test('la preparación inicial es única y solo del administrador', async () => {
            const marker = database => doc(database, 'project_access_setup', 'initial');
            await assertFails(setDoc(marker(teacher), { completedBy: 'docente' }));
            await assertSucceeds(setDoc(marker(admin), { completedBy: 'admin' }));
            await assertFails(setDoc(marker(admin), { completedBy: 'admin' }));
            await assertFails(deleteDoc(marker(admin)));
        });

        await t.test('un correo coincidente no sustituye al rol de estudiante', async () => {
            const wrongRole = db('no-asignado', email);
            await assertFails(getDoc(project(wrongRole)));
            await assertFails(setDoc(project(wrongRole), { idea: 'intrusión' }));
            await env.withSecurityRulesDisabled(context =>
                setDoc(doc(context.firestore(), 'users', 'otro-uid'), { role: 'student', email })
            );
            await assertFails(getDoc(project(db('sin-perfil', email))));
            await env.withSecurityRulesDisabled(context =>
                setDoc(doc(context.firestore(), 'users', 'alumno'), { role: 'inactive' })
            );
            await assertFails(getDoc(project(owner)));
            await assertFails(setDoc(project(owner), { idea: 'sin rol' }));
        });
    } finally {
        await env.cleanup();
    }
});
