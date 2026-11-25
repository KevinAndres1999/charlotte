import { doc, getDoc, setDoc } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js';

export function iniciarRevisionProyecto(db, auth, root, portalUser) {
    let version = 0;
    let identidad = '';
    const crear = (tag, texto) => {
        const element = document.createElement(tag);
        if (texto !== undefined) element.textContent = texto;
        return element;
    };

    function limpiar(mensaje) {
        root.replaceChildren();
        root.hidden = !mensaje;
        if (mensaje) root.append(crear('p', mensaje));
    }

    function sesionValida(user) {
        return !!user?.uid && !!user.emailVerified && !!user.email &&
            user.email.trim().toLowerCase() === String(portalUser.email || '').trim().toLowerCase();
    }

    onAuthStateChanged(auth, user => {
        const siguiente = user ? `${user.uid}|${user.email}|${user.emailVerified}` : '';
        if (identidad !== siguiente) {
            version++;
            identidad = siguiente;
            if (!root.hidden) limpiar('La sesión cambió. Vuelve a abrir la revisión con tu cuenta verificada.');
        }
    }, error => {
        console.error('No se pudo comprobar la sesión docente:', error);
        version++;
        limpiar('No se pudo comprobar tu sesión. Vuelve a iniciar sesión.');
    });

    async function revisar(student) {
        const user = auth.currentUser;
        if (!sesionValida(user)) {
            limpiar('Inicia sesión con tu cuenta docente y verifica tu correo para revisar proyectos.');
            return;
        }
        if (typeof student.email !== 'string' || !student.email.trim() || student.email.includes('/')) {
            limpiar('El estudiante no tiene un correo válido para localizar su proyecto.');
            return;
        }
        const email = student.email.trim().toLowerCase();
        const actual = ++version;
        const vigente = () => version === actual && auth.currentUser?.uid === user.uid && sesionValida(auth.currentUser);
        limpiar('Cargando proyecto y comentarios...');
        try {
            const [project, feedback] = await Promise.all([
                getDoc(doc(db, 'projects', email)),
                getDoc(doc(db, 'project_feedback', email))
            ]);
            if (!vigente()) return;
            if (!project.exists()) {
                limpiar('Este estudiante aún no tiene un proyecto guardado.');
                return;
            }
            root.replaceChildren();
            root.append(crear('h2', `Proyecto de ${student.name || email}`));
            root.append(crear('p', email));
            const data = project.data();
            let respuestas = 0;
            const titulos = ['Identidad', 'Mercado', 'Operaciones', 'Marketing', 'Finanzas'];
            titulos.forEach((titulo, index) => {
                const modulo = data[`module_${index + 1}`];
                if (!modulo || typeof modulo !== 'object') return;
                const entradas = Object.entries(modulo).filter(([, campo]) =>
                    typeof campo?.answer === 'string' && campo.answer.trim());
                if (!entradas.length) return;
                root.append(crear('h3', titulo));
                entradas.forEach(([clave, campo]) => {
                    respuestas++;
                    root.append(crear('strong', clave.replace(/_/g, ' ')));
                    const contenido = crear('p', campo.answer);
                    contenido.style.whiteSpace = 'pre-wrap';
                    root.append(contenido);
                });
            });
            if (!respuestas) root.append(crear('p', 'El proyecto aún no tiene respuestas.'));
            const label = crear('label', 'Comentarios de revisión');
            const input = crear('textarea');
            input.rows = 4;
            input.value = feedback.exists() && typeof feedback.data().feedback === 'string' ? feedback.data().feedback : '';
            label.append(input);
            root.append(label);
            const state = crear('p');
            state.setAttribute('role', 'status');
            const button = crear('button', 'Guardar comentarios');
            button.type = 'button';
            button.className = 'btn-save';
            button.addEventListener('click', async () => {
                const mensaje = input.value.trim();
                if (!mensaje) {
                    state.textContent = 'Escribe un comentario antes de guardar.';
                    return;
                }
                if (!vigente()) {
                    limpiar('La sesión cambió. Vuelve a abrir la revisión.');
                    return;
                }
                button.disabled = true;
                state.textContent = 'Guardando comentario...';
                try {
                    await setDoc(doc(db, 'project_feedback', email), {
                        feedback: mensaje, teacherEmail: user.email,
                        timestamp: new Date()
                    }, { merge: true });
                    if (vigente()) state.textContent = 'Comentario guardado.';
                } catch (error) {
                    console.error('No se pudo guardar el comentario:', error);
                    if (vigente()) state.textContent = 'No se pudo guardar el comentario. Comprueba tus permisos y vuelve a intentarlo.';
                } finally {
                    button.disabled = false;
                }
            });
            const cerrar = crear('button', 'Cerrar revisión');
            cerrar.type = 'button';
            cerrar.className = 'btn';
            cerrar.addEventListener('click', () => { version++; limpiar(); });
            root.append(button, cerrar, state);
        } catch (error) {
            console.error('No se pudo cargar el proyecto o sus comentarios:', error);
            if (vigente()) limpiar('No se pudo cargar el proyecto o sus comentarios. Comprueba tus permisos y vuelve a intentarlo.');
        }
    }

    return { revisar, cerrar: () => { version++; limpiar(); } };
}
