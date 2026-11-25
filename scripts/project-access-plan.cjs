'use strict';

function normalizedText(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

function requiredString(value, label) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}: valor obligatorio.`);
    return value.trim();
}

function emailValue(value, label) {
    const email = requiredString(value, label).toLowerCase();
    if (!/^[^\s@/]+@[^\s@/]+$/.test(email)) throw new Error(`${label}: correo inválido.`);
    return email;
}

function docId(value, label) {
    const id = requiredString(value, label);
    if (id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id)) {
        throw new Error(`${label}: identificador inválido.`);
    }
    return id;
}

function list(value, label) {
    if (value === undefined || value === null || value === '') return [];
    const values = Array.isArray(value) ? value : [value];
    return values.map((entry, index) => requiredString(entry, `${label} [${index + 1}]`));
}

function canonicalRole(value, label) {
    const role = normalizedText(requiredString(value, label));
    if (role === 'estudiante') return 'student';
    if (role === 'docente') return 'teacher';
    return role;
}

function crearPlanAcceso({ users, assignments }) {
    if (!Array.isArray(users) || !Array.isArray(assignments)) {
        throw new Error('Se requieren listas completas de usuarios y asignaciones.');
    }

    const usersById = new Map();
    const usersByEmail = new Map();
    const teachers = new Map();
    const students = new Map();

    for (const user of users) {
        if (!user || typeof user !== 'object' || Array.isArray(user)) throw new Error('Usuario inválido.');
        const id = docId(user.id, 'UID de usuario');
        if (usersById.has(id)) throw new Error(`UID duplicado: ${id}.`);
        const role = canonicalRole(user.role || user.rol, `Rol de ${id}`);
        if (user.firebaseUID != null && docId(user.firebaseUID, `Firebase UID de ${id}`) !== id) {
            throw new Error(`El documento ${id} no coincide con su Firebase UID.`);
        }
        if (user.role && user.rol &&
            canonicalRole(user.role, `Rol de ${id}`) !== canonicalRole(user.rol, `Rol de ${id}`)) {
            throw new Error(`Roles contradictorios para ${id}.`);
        }
        if (!['student', 'teacher', 'admin', 'superadmin'].includes(role)) {
            throw new Error(`Rol no reconocido para ${id}.`);
        }
        const email = emailValue(user.email, `Correo de ${id}`);
        if (usersByEmail.has(email)) throw new Error(`Correo duplicado: ${email}.`);
        const normalized = { id, email, role };
        usersById.set(id, normalized);
        usersByEmail.set(email, normalized);
        if (role === 'teacher') teachers.set(id, normalized);
        if (role === 'student') {
            if (user.programa != null && typeof user.programa !== 'string') {
                throw new Error(`Programa inválido para ${id}.`);
            }
            students.set(email, {
                studentId: id,
                program: user.programa ? normalizedText(user.programa) : '',
                programOriginal: user.programa || ''
            });
        }
    }

    const access = new Map();
    const seenAssignments = new Set();
    for (const assignment of assignments) {
        if (!assignment || typeof assignment !== 'object' || Array.isArray(assignment)) {
            throw new Error('Asignación inválida.');
        }
        const assignmentId = docId(assignment.id, 'ID de asignación');
        if (seenAssignments.has(assignmentId)) throw new Error(`Asignación duplicada: ${assignmentId}.`);
        seenAssignments.add(assignmentId);
        const teacherId = assignment.teacherId ? docId(assignment.teacherId, `Docente de ${assignmentId}`) : '';
        const teacherEmail = assignment.teacherEmail ? emailValue(assignment.teacherEmail, `Docente de ${assignmentId}`) : '';
        const byId = teacherId ? teachers.get(teacherId) : undefined;
        const byEmail = teacherEmail ? usersByEmail.get(teacherEmail) : undefined;
        if ((!teacherId && !teacherEmail) || (teacherId && !byId) ||
            (teacherEmail && (!byEmail || !teachers.has(byEmail.id))) ||
            (byId && byEmail && byId.id !== byEmail.id)) {
            throw new Error(`Docente no identificado o contradictorio en la asignación ${assignmentId}.`);
        }
        const teacher = byId || byEmail;
        const entry = access.get(teacher.id) || { emails: new Set(), studentIds: new Set(), programs: new Set() };
        const emails = list(assignment.studentEmails, `Correos de ${assignmentId}`);
        const studentIds = list(assignment.studentIds, `IDs de ${assignmentId}`);
        const programs = list(assignment.programas, `Programas de ${assignmentId}`);
        if (!emails.length && !studentIds.length && !programs.length) {
            throw new Error(`Asignación sin estudiantes ni programas: ${assignmentId}.`);
        }
        for (const raw of emails) {
            const email = emailValue(raw, `Estudiante de ${assignmentId}`);
            if (!students.has(email)) throw new Error(`Estudiante no identificado en la asignación ${assignmentId}: ${email}.`);
            entry.emails.add(email);
        }
        for (const raw of studentIds) {
            const id = docId(raw, `Estudiante de ${assignmentId}`);
            const student = usersById.get(id);
            if (!student || !students.has(student.email)) {
                throw new Error(`Estudiante no identificado en la asignación ${assignmentId}: ${id}.`);
            }
            entry.studentIds.add(id);
        }
        for (const raw of programs) {
            entry.programs.add(normalizedText(raw));
        }
        access.set(teacher.id, entry);
    }

    const teacherAccess = Object.fromEntries([...access].sort(([a], [b]) => a.localeCompare(b)).map(([id, entry]) => [
        id, {
            emails: [...entry.emails].sort(),
            studentIds: [...entry.studentIds].sort(),
            programs: [...entry.programs].sort()
        }
    ]));
    const studentRegistry = Object.fromEntries([...students].sort(([a], [b]) => a.localeCompare(b)));
    return { teacherAccess, studentRegistry };
}

module.exports = { crearPlanAcceso };
