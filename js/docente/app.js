import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js';
import { iniciarRevisionProyecto } from './proyecto.js';
import {
    getFirestore,
    collection,
    query,
    where,
    getDocs,
    getDoc,
    doc,
    setDoc,
    serverTimestamp,
    limit
} from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';

const currentUserRaw = sessionStorage.getItem('currentUser');
const currentUser = currentUserRaw ? JSON.parse(currentUserRaw) : null;

if (!currentUser) {
    window.location.href = 'login.html';
    throw new Error('Sesion no encontrada');
}

const role = (currentUser.role || '').toString().toLowerCase();
if (role !== 'teacher' && role !== 'docente') {
    window.location.href = 'login.html';
    throw new Error('Rol sin acceso a docente');
}

if (!window.FIREBASE_CONFIG) {
    throw new Error('FIREBASE_CONFIG no disponible');
}

const app = initializeApp(window.FIREBASE_CONFIG);
const db = getFirestore(app);
const auth = getAuth(app);
const revisionProyecto = iniciarRevisionProyecto(db, auth, document.getElementById('teacherProjectReview'), currentUser);

const teacherNameEl = document.getElementById('teacherName');
const teacherEmailEl = document.getElementById('teacherEmail');
const teacherIdEl = document.getElementById('teacherId');
const teacherAvatarEl = document.getElementById('teacherAvatar');

const moduleInput = document.getElementById('moduleInput');
const componentInput = document.getElementById('componentInput');
const scoreType = document.getElementById('scoreType');
const refreshBtn = document.getElementById('refreshBtn');
const studentsTableWrap = document.getElementById('studentsTableWrap');
const tableState = document.getElementById('tableState');
const logoutBtn = document.getElementById('logoutBtn');
const goDocentesBtn = document.getElementById('goDocentesBtn');

const statAssignments = document.getElementById('statAssignments');
const statStudents = document.getElementById('statStudents');
const statPrograms = document.getElementById('statPrograms');

let studentsCache = [];
let assignmentsCache = [];
let gradesMap = new Map();
let gradesAvailable = false;

function normalizeText(value) {
    return (value || '')
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function toArray(value) {
    if (Array.isArray(value)) return value;
    if (value == null || value === '') return [];
    return [value];
}

function keyForGrade(studentId, modulo, componente) {
    return [studentId, normalizeText(modulo).replace(/\s+/g, ''), normalizeText(componente)].join('::');
}

function sanitizeDocKey(value) {
    return normalizeText(value)
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80) || 'item';
}

function showState(message, kind = '') {
    tableState.textContent = message;
    tableState.className = kind ? `state ${kind}` : 'state';
}

function updateTeacherProfile() {
    teacherNameEl.textContent = currentUser.name || 'Docente';
    teacherEmailEl.textContent = currentUser.email || 'Sin correo';
    teacherIdEl.textContent = `ID: ${currentUser.id || 'sin-id'}`;

    const initial = (currentUser.name || currentUser.email || 'D').trim().charAt(0).toUpperCase();
    teacherAvatarEl.textContent = initial || 'D';
}

async function loadTeacherAssignments() {
    if (!auth.currentUser?.uid || !auth.currentUser.emailVerified ||
        normalizeText(auth.currentUser.email) !== normalizeText(currentUser.email)) {
        throw new Error('Inicia sesión con tu cuenta docente y verifica tu correo.');
    }
    const snapshot = await getDoc(doc(db, 'project_teacher_access', auth.currentUser.uid));
    assignmentsCache = snapshot.exists() ? [{ ...snapshot.data(), id: snapshot.id }] : [];
    statAssignments.textContent = String(assignmentsCache.length);

    return assignmentsCache;
}

function filterStudentsByAssignments(users, assignments) {
    if (!assignments.length) return [];

    const allowedIds = new Set();
    const allowedEmails = new Set();
    const allowedPrograms = new Set();

    assignments.forEach((assignment) => {
        toArray(assignment.studentIds).forEach((id) => {
            if (id) allowedIds.add(String(id));
        });
        toArray(assignment.emails).forEach((email) => {
            const normalized = normalizeText(email);
            if (normalized) allowedEmails.add(normalized);
        });
        toArray(assignment.programas).forEach((programa) => {
            const normalized = normalizeText(programa);
            if (normalized) allowedPrograms.add(normalized);
        });
    });

    const filtered = users.filter((user) => {
        const userRole = normalizeText(user?.role || user?.rol);
        if (!user || (userRole !== 'student' && userRole !== 'estudiante')) {
            return false;
        }

        const byId = allowedIds.has(String(user.id));
        const byEmail = allowedEmails.has(normalizeText(user.email));
        const byProgram = allowedPrograms.has(normalizeText(user.programa));

        return byId || byEmail || byProgram;
    });

    statPrograms.textContent = String(allowedPrograms.size);
    return filtered;
}

async function loadStudents() {
    const usersRef = collection(db, 'users');
    // Fetch a broader user set and then filter in-memory to support role/rol legacy variants.
    const snapshot = await getDocs(query(usersRef, limit(1000)));

    const users = snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id }));
    studentsCache = filterStudentsByAssignments(users, assignmentsCache);
    statStudents.textContent = String(studentsCache.length);

    return studentsCache;
}

async function loadGrades() {
    gradesMap = new Map();

    const gradesRef = collection(db, 'teacher_grades');
    const queryByTeacher = currentUser.id
        ? query(gradesRef, where('teacherId', '==', currentUser.id), limit(800))
        : query(gradesRef, where('teacherEmail', '==', currentUser.email || ''), limit(800));

    const snapshot = await getDocs(queryByTeacher);
    snapshot.forEach((entry) => {
        const grade = entry.data();
        const mapKey = keyForGrade(grade.studentId, grade.modulo, grade.componente);
        gradesMap.set(mapKey, { id: entry.id, ...grade });
    });
}

function getScaleMax() {
    const value = Number(scoreType.value || 100);
    if (!Number.isFinite(value) || value <= 0) return 100;
    return value;
}

function gradeCellHtml(student) {
    const modulo = moduleInput.value.trim();
    const componente = componentInput.value.trim();
    const existing = modulo && componente
        ? gradesMap.get(keyForGrade(student.id, modulo, componente))
        : null;

    const previousScore = existing?.puntaje ?? '';
    const previousFeedback = existing?.comentario ?? '';

    return `
        <input type="number" min="0" max="${getScaleMax()}" step="0.1" data-input="score" data-student-id="${escapeHtml(student.id)}" value="${escapeHtml(previousScore)}" placeholder="Puntaje" />
        <textarea data-input="feedback" data-student-id="${escapeHtml(student.id)}" placeholder="Observacion corta">${escapeHtml(previousFeedback)}</textarea>
    `;
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function renderStudentsTable() {
    if (!studentsCache.length) {
        studentsTableWrap.innerHTML = '<div class="empty">No hay estudiantes asignados para este docente.</div>';
        return;
    }

    const rows = studentsCache.map((student) => {
        const status = student.status || 'cursando';
        return `
            <tr>
                <td>
                    <div class="student-name">${escapeHtml(student.name || 'Sin nombre')}</div>
                    <div>${escapeHtml(student.email || 'Sin correo')}</div>
                </td>
                <td>${escapeHtml(student.programa || 'Sin programa')}</td>
                <td>${escapeHtml(status)}</td>
                <td>${gradeCellHtml(student)}</td>
                <td>
                    <div class="grade-actions">
                        <button class="btn-save" data-action="save-grade" data-student-id="${escapeHtml(student.id)}" ${gradesAvailable ? '' : 'disabled'}>Guardar</button>
                        <button class="btn-save" data-action="review-project" data-student-id="${escapeHtml(student.id)}">Revisar proyecto</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    studentsTableWrap.innerHTML = `
        <table>
            <thead>
                <tr>
                    <th>Estudiante</th>
                    <th>Programa</th>
                    <th>Estado</th>
                    <th>Calificacion</th>
                    <th>Accion</th>
                </tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    `;
}

function valueByStudent(inputType, studentId) {
    const element = Array.from(studentsTableWrap.querySelectorAll('[data-input]'))
        .find(input => input.dataset.input === inputType && input.dataset.studentId === studentId);
    return element ? element.value : '';
}

async function saveGrade(studentId, button) {
    if (!gradesAvailable) {
        showState('Las calificaciones no se pudieron cargar; vuelve a actualizar antes de guardar.', 'error');
        return;
    }
    const modulo = moduleInput.value.trim();
    const componente = componentInput.value.trim();

    if (!modulo || !componente) {
        showState('Debes completar modulo y componente antes de guardar.', 'error');
        return;
    }

    const scaleMax = getScaleMax();
    const score = Number(valueByStudent('score', studentId));
    const feedback = valueByStudent('feedback', studentId).trim();

    if (!Number.isFinite(score) || score < 0 || score > scaleMax) {
        showState(`El puntaje debe estar entre 0 y ${scaleMax}.`, 'error');
        return;
    }

    const student = studentsCache.find((entry) => entry.id === studentId);
    if (!student) {
        showState('No se pudo ubicar el estudiante seleccionado.', 'error');
        return;
    }

    const docId = [
        sanitizeDocKey(studentId),
        sanitizeDocKey(modulo),
        sanitizeDocKey(componente)
    ].join('__');

    const gradeRef = doc(db, 'teacher_grades', docId);

    button.disabled = true;
    const previousLabel = button.textContent;
    button.textContent = 'Guardando...';

    try {
        await setDoc(gradeRef, {
            teacherId: currentUser.id || null,
            teacherEmail: currentUser.email || null,
            teacherName: currentUser.name || null,
            studentId,
            studentEmail: student.email || null,
            studentName: student.name || null,
            studentProgram: student.programa || null,
            modulo,
            componente,
            puntaje: score,
            escalaMaxima: scaleMax,
            comentario: feedback,
            actualizadoEn: serverTimestamp()
        }, { merge: true });

        gradesMap.set(keyForGrade(studentId, modulo, componente), {
            studentId,
            modulo,
            componente,
            puntaje: score,
            comentario: feedback
        });

        showState(`Calificacion guardada para ${student.name || student.email}.`, 'ok');
    } catch (error) {
        console.error(error);
        showState('No se pudo guardar la calificacion. Revisa permisos en Firestore.', 'error');
    } finally {
        button.disabled = false;
        button.textContent = previousLabel;
    }
}

function attachTableActions() {
    studentsTableWrap.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;

        const studentId = button.getAttribute('data-student-id');
        if (!studentId) return;

        if (button.dataset.action === 'review-project') {
            const student = studentsCache.find(entry => entry.id === studentId);
            if (student) await revisionProyecto.revisar(student);
            else showState('No se pudo ubicar el estudiante seleccionado.', 'error');
        } else if (button.dataset.action === 'save-grade') {
            await saveGrade(studentId, button);
        }
    });
}

async function refreshData() {
    revisionProyecto.cerrar();
    gradesAvailable = false;
    showState('Cargando asignaciones y estudiantes...');
    refreshBtn.disabled = true;

    try {
        await loadTeacherAssignments();

        if (!assignmentsCache.length) {
            studentsCache = [];
            statStudents.textContent = '0';
            statPrograms.textContent = '0';
            renderStudentsTable();
            showState('No hay asignaciones para este docente. Solicita al administrador que las prepare.', 'error');
            return;
        }

        await loadStudents();
        renderStudentsTable();
        try {
            await loadGrades();
        } catch (error) {
            console.error('Error cargando calificaciones:', error);
            showState('Se cargaron los estudiantes, pero no sus calificaciones. No guardes notas hasta solucionar los permisos o la conexión.', 'error');
            return;
        }
        gradesAvailable = true;
        renderStudentsTable();
        showState('Datos actualizados.', 'ok');
    } catch (error) {
        console.error(error);
        showState('Error cargando datos del panel docente.', 'error');
    } finally {
        refreshBtn.disabled = false;
    }
}

function setupDefaultFields() {
    if (!moduleInput.value) moduleInput.value = 'modulo1';
    if (!componentInput.value) componentInput.value = 'practica';
}

function handleLogout() {
    sessionStorage.clear();
    window.location.href = 'login.html';
}

function goToDocentesManagement() {
    window.location.href = 'docentes.html';
}

function initEvents() {
    refreshBtn.addEventListener('click', refreshData);
    scoreType.addEventListener('change', renderStudentsTable);
    moduleInput.addEventListener('change', renderStudentsTable);
    componentInput.addEventListener('change', renderStudentsTable);
    logoutBtn.addEventListener('click', handleLogout);
    if (goDocentesBtn) {
        goDocentesBtn.addEventListener('click', goToDocentesManagement);
    }
}

async function init() {
    updateTeacherProfile();
    setupDefaultFields();
    initEvents();
    attachTableActions();
    try {
        await new Promise((resolve, reject) => {
            const unsubscribe = onAuthStateChanged(auth, user => { unsubscribe(); resolve(user); }, reject);
        });
        await refreshData();
    } catch (error) {
        console.error('Error comprobando la sesión docente:', error);
        showState('No se pudo comprobar la sesión. Vuelve a iniciar sesión.', 'error');
    }
}

init();
