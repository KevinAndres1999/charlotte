'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearPlanAcceso } = require('../scripts/project-access-plan.cjs');

const users = [
    { id: 'teacher-1', firebaseUID: 'teacher-1', role: 'teacher', email: 'Docente@example.test' },
    { id: 'teacher-2', rol: 'docente', email: 'otro-docente@example.test' },
    { id: 'student-1', role: 'student', rol: 'estudiante', email: 'ALUMNO@example.test', programa: 'Panadería y Pastelería' },
    { id: 'student-2', rol: 'estudiante', email: 'otro@example.test', programa: 'Belleza Integral' },
    { id: 'admin-1', role: 'admin', email: 'admin@example.test' }
];

const assignments = [
    { id: 'a', teacherId: 'teacher-1', teacherEmail: 'docente@example.test', studentEmails: ['ALUMNO@example.test'], programas: ['PANADERÍA Y PASTELERÍA'] },
    { id: 'b', teacherEmail: 'docente@example.test', studentIds: ['student-2'], programas: ['panaderia y pasteleria'] },
    { id: 'c', teacherId: 'teacher-2', studentEmails: ['otro@example.test'] }
];

test('prepara permisos por UID y normaliza programas de forma consistente', () => {
    const result = crearPlanAcceso({ users, assignments });
    assert.deepEqual(result.teacherAccess['teacher-1'], {
        emails: ['alumno@example.test'], studentIds: ['student-2'], programs: ['panaderia y pasteleria']
    });
    assert.deepEqual(result.teacherAccess['teacher-2'], {
        emails: ['otro@example.test'], studentIds: [], programs: []
    });
    assert.deepEqual(result.studentRegistry['alumno@example.test'], {
        studentId: 'student-1', program: 'panaderia y pasteleria', programOriginal: 'Panadería y Pastelería'
    });
});

test('una nueva instantánea refleja revocaciones, cambios de programa y eliminación', () => {
    const changedUsers = users.map(user => user.id === 'student-1' ? { ...user, programa: 'Belleza Integral' } : user);
    const result = crearPlanAcceso({ users: changedUsers, assignments: [assignments[2]] });
    assert.equal(result.teacherAccess['teacher-1'], undefined);
    assert.equal(result.studentRegistry['alumno@example.test'].program, 'belleza integral');
    assert.deepEqual(result.teacherAccess['teacher-2'].emails, ['otro@example.test']);
});

test('rechaza datos contradictorios y no produce un plan parcial', () => {
    const cases = [
        { users: [...users, { id: 'duplicate', role: 'student', email: 'alumno@example.test' }], assignments },
        { users: [...users, users[0]], assignments },
        { users: users.map(user => user.id === 'teacher-1' ? { ...user, firebaseUID: 'other' } : user), assignments },
        { users: users.map(user => user.id === 'teacher-1' ? { ...user, rol: 'student' } : user), assignments },
        { users, assignments: [{ id: 'bad', teacherId: 'teacher-1', teacherEmail: 'otro-docente@example.test', studentIds: ['student-1'] }] },
        { users, assignments: [{ id: 'bad', teacherId: 'missing', teacherEmail: 'docente@example.test', studentIds: ['student-1'] }] },
        { users, assignments: [{ id: 'bad', teacherId: 'teacher-1', studentEmails: ['nadie@example.test'] }] },
        { users, assignments: [{ id: 'bad', teacherId: 'teacher-1', studentIds: ['admin-1'] }] },
        { users, assignments: [assignments[0], { id: 'empty', teacherId: 'teacher-1' }] },
        { users, assignments: [assignments[0], assignments[0]] },
        { users, assignments: [{ id: 'bad', teacherId: 'teacher-1', programas: ['  '] }] },
        { users, assignments: [{ id: 'bad', teacherId: 'teacher-1', studentEmails: ['a/b@example.test'] }] },
        { users: null, assignments }
    ];
    for (const input of cases) assert.throws(() => crearPlanAcceso(input));
});

test('no convierte roles privilegiados ni usuarios incompletos en estudiantes', () => {
    assert.throws(() => crearPlanAcceso({
        users: [...users, { id: 'invalid', role: 'desconocido', email: 'invalid@example.test' }],
        assignments
    }), /Rol no reconocido/);
    assert.throws(() => crearPlanAcceso({
        users: [...users, { id: 'invalid', role: 'student', email: 'sin-correo' }],
        assignments
    }), /correo inválido/);
});
