/**
 * Módulo de Clases Interactivas - Charlotte Estudiante
 *
 * Lista de clases (tarjetas) y visor de lectura tipo libro:
 * página izquierda = teoría, página derecha = actividad.
 * Los estilos viven en css/clases-interactivas.css.
 */

import { collection, query, where, getDocs, doc, setDoc, addDoc } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';
import { construirCrucigrama, renderizarCrucigrama, activarCrucigrama } from './crucigrama.js';
import { generarSopa, lineaSopa, palabraSeleccionada, normalizarPalabraSopa } from './sopa-letras.js';

// Variables globales del módulo
let allClasesInteractivas = [];
let currentClaseInteractivaViewing = null;
let currentSectionIndex = 0;
let estudianteProgressoClases = {};
let ultimoModuloCargado = null;
let navegando = false;
let animandoPagina = false;
let temporizadorPagina = null;
let overflowPrevio = '';
let clasifSeleccion = {};
let sopaEstado = {};

// Obtener referencia a Firestore (se inicializa en app.js)
const db = window.db;

const TIPOS_ACTIVIDAD = {
    verdadero_falso: { label: 'Verdadero o falso', icon: 'fa-check-double' },
    multiple: { label: 'Selección múltiple', icon: 'fa-list-check' },
    relacionar: { label: 'Relacionar', icon: 'fa-link' },
    ordenar: { label: 'Ordenar', icon: 'fa-sort' },
    completar: { label: 'Completar', icon: 'fa-pen-to-square' },
    crucigrama: { label: 'Crucigrama', icon: 'fa-border-all' },
    clasificar: { label: 'Clasificar', icon: 'fa-layer-group' },
    sopa_letras: { label: 'Sopa de letras', icon: 'fa-magnifying-glass' },
    escritura_libre: { label: 'Escritura libre', icon: 'fa-feather' }
};

/* ==========================================================================
   Utilidades
   ========================================================================== */

function esc(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, caracter =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[caracter]);
}

function formatoModulo(modulo) {
    return String(modulo || '').replace(/^modulo\s*(\d+)$/i, 'Módulo $1');
}

function mezclar(lista) {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
}

function mostrarAviso(mensaje) {
    document.querySelectorAll('.ci-toast').forEach(aviso => aviso.remove());
    const aviso = document.createElement('div');
    aviso.className = 'ci-toast';
    aviso.setAttribute('role', 'status');
    aviso.textContent = mensaje;
    document.body.appendChild(aviso);
    setTimeout(() => aviso.remove(), 2600);
}

function estadoHtml(icono, mensaje, esError = false) {
    return `<div class="ci-state${esError ? ' is-error' : ''}"><i class="fas ${icono}"></i><p>${esc(mensaje)}</p></div>`;
}

function respuestasClase() {
    const clase = currentClaseInteractivaViewing;
    clase.respuestas = clase.respuestas || {};
    return clase.respuestas;
}

function obtenerPregunta(seccionIndex, preguntaIndex) {
    return currentClaseInteractivaViewing?.secciones?.[seccionIndex]?.actividad?.preguntas?.[preguntaIndex] || {};
}

function ciTecla(evento, elemento) {
    if (evento.key === 'Enter' || evento.key === ' ') {
        evento.preventDefault();
        elemento.click();
    }
}

/* ==========================================================================
   Formato del contenido teórico
   ========================================================================== */

/**
 * Convierte texto plano en HTML con cajas y listas. Si ya es HTML, lo retorna sin cambios.
 */
function autoFormatContent(content) {
    if (!content || String(content).trim() === '') {
        return '';
    }

    const contentStr = String(content).trim();

    if (contentStr.includes('<h') || contentStr.includes('<div') || contentStr.includes('<ol') || contentStr.includes('<ul') || contentStr.includes('<table')) {
        return contentStr;
    }

    const sections = contentStr.split(/\n\n+/).map(s => s.trim()).filter(s => s);
    if (sections.length === 0) return contentStr;

    let html = '';

    sections.forEach(section => {
        const lines = section.split('\n').map(l => l.trim()).filter(l => l);
        if (lines.length === 0) return;

        const firstLine = lines[0];
        const restLines = lines.slice(1);

        const isTitledSection = (firstLine.includes(':') || firstLine.length < 80) &&
                               !firstLine.endsWith('.') &&
                               !firstLine.endsWith('?') &&
                               restLines.length > 0;

        if (isTitledSection) {
            const title = firstLine.replace(/:$/, '').trim();
            const isNumberedList = restLines.some(l => /^\d+\.|\d+\)/.test(l));
            const isDefinition = restLines.length === 1 || (restLines.length === 2 && restLines[0].length > 50);
            const isBulletList = restLines.some(l => /^[-•*→]/.test(l));

            let icono = 'fa-bookmark';
            if (isNumberedList || title.toLowerCase().includes('paso') || title.toLowerCase().includes('proceso')) {
                icono = 'fa-list-ol';
            } else if (isDefinition) {
                icono = 'fa-book';
            } else if (isBulletList || title.toLowerCase().includes('características') || title.toLowerCase().includes('propiedades')) {
                icono = 'fa-star';
            }

            html += `<div class="ci-sec"><h4 class="ci-sec-title"><i class="fas ${icono}"></i><span>${title}</span></h4>`;

            if (isDefinition && restLines.length === 1) {
                html += `<div class="ci-callout"><p>${restLines[0]}</p></div>`;
            } else if (isNumberedList) {
                html += '<ol class="ci-steps">';
                restLines.forEach(line => {
                    const cleanLine = line.replace(/^\d+[.)]\s*/, '').replace(/^[-•*→]\s*/, '').trim();
                    if (cleanLine) html += `<li>${cleanLine}</li>`;
                });
                html += '</ol>';
            } else if (isBulletList || restLines.length > 2) {
                html += '<ul class="ci-bullets">';
                restLines.forEach(line => {
                    const cleanLine = line.replace(/^[-•*→]\s*/, '').trim();
                    if (cleanLine) html += `<li>${cleanLine}</li>`;
                });
                html += '</ul>';
            } else {
                html += '<div class="ci-note">';
                restLines.forEach(line => {
                    if (line) html += `<p>${line}</p>`;
                });
                html += '</div>';
            }

            html += '</div>';
        } else {
            const allText = lines.join(' ');
            if (allText.length > 150) {
                html += `<p class="ci-para ci-para-long">${allText}</p>`;
            } else {
                html += `<div class="ci-note"><p>${allText}</p></div>`;
            }
        }
    });

    return html || contentStr;
}

/* ==========================================================================
   Lista de clases
   ========================================================================== */

async function cargarProgresoEstudiante(currentUser) {
    try {
        const progresoSnapshot = await getDocs(
            query(
                collection(db, 'clasesInteractivasProgreso'),
                where('estudianteId', '==', currentUser.email)
            )
        );

        estudianteProgressoClases = {};
        progresoSnapshot.forEach(docSnap => {
            const progreso = docSnap.data();
            estudianteProgressoClases[progreso.claseId] = progreso;
        });
    } catch (progresoError) {
        console.log('Nota: No hay datos de progreso o la colección no existe aún');
    }
}

function calcularPorcentajeClase(clase, progreso) {
    const total = clase.secciones ? clase.secciones.length : 0;
    if (!total) return 0;
    if (progreso.completada) return 100;
    const hechas = Object.keys(progreso.seccionesCompletadas || {}).length;
    const ultima = Number.isFinite(progreso.ultimaSeccion) ? progreso.ultimaSeccion : 0;
    return Math.min(99, Math.round((Math.max(hechas, ultima) / total) * 100));
}

function tarjetaClaseHtml(clase, progreso = {}) {
    const completada = Boolean(progreso.completada);
    const nota = Number(progreso.notaFinal) || 0;
    const totalSecciones = clase.secciones ? clase.secciones.length : 0;
    const porcentaje = calcularPorcentajeClase(clase, progreso);

    let boton;
    if (completada) {
        boton = '<i class="fas fa-rotate-left"></i> Repasar clase';
    } else if (porcentaje > 0) {
        boton = '<i class="fas fa-play"></i> Continuar';
    } else {
        boton = '<i class="fas fa-book-open"></i> Comenzar';
    }

    const horarios = Array.isArray(clase.horarios) ? clase.horarios.slice(0, 3) : [];

    return `
        <article class="ci-card${completada ? ' is-done' : ''}">
            <div class="ci-card-head">
                <div class="ci-card-icon"><i class="fas ${completada ? 'fa-circle-check' : 'fa-book-open'}"></i></div>
                <div class="ci-card-info">
                    <h3 class="ci-card-title">${esc(clase.titulo)}</h3>
                    <p class="ci-card-meta">${esc(clase.programa || 'Sin programa')} · ${esc(formatoModulo(clase.modulo))}</p>
                </div>
                <div class="ci-grade${completada ? ' is-done' : ''}">
                    <strong>${completada ? nota.toFixed(1) : '—'}</strong>
                    <span>${completada ? 'Nota final' : 'Por completar'}</span>
                </div>
            </div>
            ${clase.temasBase ? `<p class="ci-card-topic">${esc(clase.temasBase)}</p>` : ''}
            <div class="ci-tags">
                <span class="ci-tag"><i class="fas fa-layer-group"></i> ${totalSecciones} ${totalSecciones === 1 ? 'lección' : 'lecciones'}</span>
                ${horarios.map(horario => `<span class="ci-tag"><i class="far fa-clock"></i> ${esc(horario)}</span>`).join('')}
            </div>
            <div class="ci-meter" role="progressbar" aria-label="Progreso de la clase" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${porcentaje}"><span style="width:${porcentaje}%"></span></div>
            <p class="ci-meter-label">${completada ? 'Clase completada' : `${porcentaje}% completado`}</p>
            <button type="button" class="ci-btn ${completada ? 'ci-btn-success' : 'ci-btn-primary'} ci-btn-block" onclick="iniciarClaseInteractiva('${esc(clase.id)}')">${boton}</button>
        </article>`;
}

/**
 * Cargar la lista de clases interactivas disponibles
 * @param {string} selectedModulo - Módulo a filtrar (ej: 'modulo3')
 */
async function loadClasesInteractivas(selectedModulo = null) {
    const container = document.getElementById('clasesInteractivasContainer');
    if (!container) return;
    container.classList.add('ci-grid');

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser) {
            container.innerHTML = estadoHtml('fa-lock', 'Por favor, inicia sesión para ver las clases.', true);
            return;
        }

        ultimoModuloCargado = selectedModulo;
        container.innerHTML = estadoHtml('fa-spinner fa-spin', 'Cargando clases interactivas...');

        // Verificar si hay clases, si no hay, crear una de prueba
        const todosClases = await getDocs(collection(db, 'clasesInteractivas'));
        if (todosClases.size === 0) {
            await crearClaseInteractivaDePrueba();
        }

        // Filtrar por módulo y visibilidad (sin filtrar por 'estado': algunas clases siguen en 'borrador')
        const q = selectedModulo
            ? query(collection(db, 'clasesInteractivas'), where('modulo', '==', selectedModulo), where('visible', '==', true))
            : query(collection(db, 'clasesInteractivas'), where('visible', '==', true));

        const clasesSnapshot = await getDocs(q);
        allClasesInteractivas = [];
        clasesSnapshot.forEach(docSnap => {
            allClasesInteractivas.push({ id: docSnap.id, ...docSnap.data() });
        });

        await cargarProgresoEstudiante(currentUser);
        renderClasesInteractivas();

    } catch (error) {
        console.error('Error cargando clases interactivas:', error);
        container.innerHTML = estadoHtml('fa-circle-exclamation', 'Error al cargar las clases. Por favor, intenta nuevamente.', true);
    }
}

/**
 * Renderizar la lista de clases interactivas
 */
function renderClasesInteractivas() {
    const container = document.getElementById('clasesInteractivasContainer');
    if (!container) return;
    container.classList.add('ci-grid');

    // Asegurar que la sección está visible agregando la clase active
    const section = document.getElementById('clasesInteractivas');
    if (section && !section.classList.contains('active')) {
        section.classList.add('active');
    }

    if (allClasesInteractivas.length === 0) {
        container.innerHTML = estadoHtml('fa-inbox', 'No hay clases interactivas disponibles.');
        return;
    }

    try {
        container.innerHTML = allClasesInteractivas
            .map(clase => tarjetaClaseHtml(clase, estudianteProgressoClases[clase.id] || {}))
            .join('');
    } catch (error) {
        console.error('Error durante el render de clases:', error);
        container.innerHTML = estadoHtml('fa-circle-exclamation', `Error al renderizar las clases: ${error.message}`, true);
    }
}

/**
 * Iniciar una clase interactiva
 */
async function iniciarClaseInteractiva(claseId) {
    try {
        const clase = allClasesInteractivas.find(c => c.id === claseId) || null;
        if (!clase) {
            alert('Clase no encontrada');
            return;
        }
        if (!clase.secciones || clase.secciones.length === 0) {
            alert('Esta clase aún no tiene lecciones.');
            return;
        }

        currentClaseInteractivaViewing = clase;
        currentSectionIndex = 0;
        clasifSeleccion = {};
        sopaEstado = {};

        // Cargar progreso si existe
        const progreso = estudianteProgressoClases[claseId];
        clase.respuestas = clase.respuestas || progreso?.respuestas || {};
        clase.relacionesColores = clase.relacionesColores || progreso?.relacionesColores || {};
        clase.coloresRelaciones = clase.coloresRelaciones || progreso?.coloresRelaciones || {};
        clase.seleccionesRelacionar = {};
        Object.entries(clase.coloresRelaciones).forEach(([clave, colores]) => {
            const conexiones = clase.relacionesColores[clave] || {};
            Object.keys(colores).forEach(indice => {
                if (!Object.prototype.hasOwnProperty.call(conexiones, indice)) delete colores[indice];
            });
        });
        if (progreso && progreso.ultimaSeccion && !progreso.completada) {
            currentSectionIndex = Math.min(progreso.ultimaSeccion, clase.secciones.length - 1);
        }

        mostrarVisorClaseInteractiva();

    } catch (error) {
        console.error('Error iniciando clase interactiva:', error);
        alert('Error al cargar la clase');
    }
}

/* ==========================================================================
   Visor tipo libro
   ========================================================================== */

function figuraHtml(descripcion) {
    if (!descripcion) return '';
    const valor = String(descripcion);
    if (/^data:image\//.test(valor) || /^https?:\/\//i.test(valor)) {
        return `<figure class="ci-figure"><img src="${esc(valor)}" alt="Ilustración de la lección" loading="lazy"></figure>`;
    }
    return `<figure class="ci-figure ci-figure-placeholder"><i class="fas fa-image"></i><figcaption>${esc(valor)}</figcaption></figure>`;
}

function paginaTeoriaHtml(seccion, indice) {
    return `
        <div class="ci-chapter-eyebrow">Lección ${indice + 1}</div>
        <h3 class="ci-chapter-title">${esc(seccion.titulo || `Lección ${indice + 1}`)}</h3>
        <div class="ci-rule"></div>
        <div class="ci-content">${autoFormatContent(seccion.contenido)}</div>
        ${figuraHtml(seccion.imagenDescripcion)}
        <span class="ci-page-num">${indice * 2 + 1}</span>`;
}

function paginaActividadHtml(seccion, indice) {
    const actividad = seccion.actividad;
    const numeroPagina = `<span class="ci-page-num">${indice * 2 + 2}</span>`;
    if (!actividad) {
        return `<div class="ci-empty"><i class="fas fa-book-open"></i><p>Esta lección no tiene actividad. Pasa a la siguiente página.</p></div>${numeroPagina}`;
    }
    const tipo = TIPOS_ACTIVIDAD[actividad.tipo] || { label: 'Actividad', icon: 'fa-puzzle-piece' };
    return `
        <div class="ci-activity">
            <span class="ci-type-chip"><i class="fas ${tipo.icon}"></i> ${tipo.label}</span>
            <h4 class="ci-activity-title">${esc(actividad.titulo || 'Actividad')}</h4>
            <p class="ci-instruction">${esc(actividad.instruccion || 'Responde las siguientes preguntas:')}</p>
            <div id="actividadContainer-${indice}"></div>
        </div>${numeroPagina}`;
}

/**
 * Mostrar visor de clase interactiva
 */
function mostrarVisorClaseInteractiva() {
    if (!currentClaseInteractivaViewing) return;

    const clase = currentClaseInteractivaViewing;
    if (!clase.secciones[currentSectionIndex]) {
        alert('Sección no encontrada');
        return;
    }

    document.getElementById('visorClaseInteractiva')?.remove();

    document.body.insertAdjacentHTML('beforeend', `
        <div id="visorClaseInteractiva" class="ci-visor" role="dialog" aria-modal="true" aria-label="${esc(clase.titulo)}" tabindex="-1">
            <header class="ci-visor-header">
                <div class="ci-visor-header-row">
                    <div class="ci-visor-title">
                        <div class="ci-visor-eyebrow" id="ciSubtitle"></div>
                        <h2>${esc(clase.titulo)}</h2>
                    </div>
                    <button type="button" class="ci-close" onclick="cerrarVisorClaseInteractiva()" aria-label="Cerrar clase"><i class="fas fa-times"></i></button>
                </div>
                <div class="ci-progress"><span id="ciHeaderBar"></span></div>
            </header>

            <main class="ci-visor-body">
                <div class="ci-book" id="ciBook">
                    <article class="ci-page ci-page-left" id="ciPageLeft"></article>
                    <article class="ci-page ci-page-right" id="ciPageRight"></article>
                </div>
            </main>

            <footer class="ci-visor-footer">
                <button type="button" class="ci-btn ci-btn-ghost ci-prev" id="ciPrev" onclick="seccionAnterior()" aria-label="Lección anterior">
                    <i class="fas fa-chevron-left"></i><span class="ci-btn-label">Anterior</span>
                </button>
                <div class="ci-footer-center">
                    <div class="ci-footer-label" id="ciFooterLabel"></div>
                    <div class="ci-meter" role="progressbar" aria-label="Progreso de la clase" aria-valuemin="0" aria-valuemax="100" id="ciFooterMeter"><span id="ciFooterBar"></span></div>
                </div>
                <button type="button" class="ci-btn ci-btn-primary" id="ciNext" onclick="seccionSiguiente()"></button>
            </footer>
        </div>
    `);

    overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', manejarTeclasVisor);

    renderizarPaginas();
    actualizarNavegacion();
    document.getElementById('visorClaseInteractiva')?.focus();
}

/** Dibuja las dos páginas del libro con la lección actual (o solo una de ellas). */
function renderizarPaginas(partes = 'ambas') {
    const clase = currentClaseInteractivaViewing;
    const izquierda = document.getElementById('ciPageLeft');
    const derecha = document.getElementById('ciPageRight');
    const seccion = clase?.secciones?.[currentSectionIndex];
    if (!izquierda || !derecha || !seccion) return;

    if (partes !== 'derecha') {
        izquierda.innerHTML = paginaTeoriaHtml(seccion, currentSectionIndex);
    }
    if (partes !== 'izquierda') {
        derecha.innerHTML = paginaActividadHtml(seccion, currentSectionIndex);
        if (seccion.actividad) {
            renderizarActividad(seccion.actividad, currentSectionIndex);
        }
    }

    const cuerpo = document.querySelector('#visorClaseInteractiva .ci-visor-body');
    if (cuerpo) cuerpo.scrollTop = 0;
}

/** Actualiza encabezado, barra de progreso y botones de navegación. */
function actualizarNavegacion() {
    const clase = currentClaseInteractivaViewing;
    if (!clase) return;

    const total = clase.secciones.length;
    const porcentaje = Math.round(((currentSectionIndex + 1) / total) * 100);
    const esUltima = currentSectionIndex === total - 1;

    const subtitulo = document.getElementById('ciSubtitle');
    if (subtitulo) subtitulo.textContent = `Lección ${currentSectionIndex + 1} de ${total}`;

    const barraEncabezado = document.getElementById('ciHeaderBar');
    if (barraEncabezado) barraEncabezado.style.width = `${porcentaje}%`;

    const etiqueta = document.getElementById('ciFooterLabel');
    if (etiqueta) etiqueta.textContent = `${porcentaje}% de la clase`;

    const barraPie = document.getElementById('ciFooterBar');
    if (barraPie) barraPie.style.width = `${porcentaje}%`;
    document.getElementById('ciFooterMeter')?.setAttribute('aria-valuenow', String(porcentaje));

    const anterior = document.getElementById('ciPrev');
    if (anterior) anterior.disabled = currentSectionIndex === 0;

    const siguiente = document.getElementById('ciNext');
    if (siguiente) {
        siguiente.innerHTML = esUltima
            ? 'Completar <i class="fas fa-flag-checkered"></i>'
            : 'Siguiente <i class="fas fa-chevron-right"></i>';
        siguiente.setAttribute('aria-label', esUltima ? 'Completar la clase' : 'Lección siguiente');
    }
}

const DURACION_PAGINA_MS = 800;

/** Copia visual de una página (sin ids ni interacción) para usarla como cara de la hoja que gira. */
function copiaDePagina(pagina, clases) {
    const copia = pagina.cloneNode(true);
    copia.removeAttribute('id');
    copia.className = `ci-flip-face ci-page ${clases}`;
    copia.querySelectorAll('[id]').forEach(elemento => elemento.removeAttribute('id'));
    copia.querySelectorAll('[name]').forEach(elemento => elemento.removeAttribute('name'));
    copia.setAttribute('inert', '');
    copia.setAttribute('aria-hidden', 'true');
    return copia;
}

/** Dibuja la página derecha de la lección actual fuera de pantalla y devuelve una copia estática. */
function instantaneaPaginaDerecha(derecha) {
    const seccion = currentClaseInteractivaViewing.secciones[currentSectionIndex];
    const guardados = [...derecha.childNodes];
    derecha.replaceChildren();
    derecha.innerHTML = paginaActividadHtml(seccion, currentSectionIndex);
    if (seccion.actividad) renderizarActividad(seccion.actividad, currentSectionIndex);
    const copia = copiaDePagina(derecha, 'ci-page-right ci-flip-back');
    derecha.replaceChildren(...guardados);
    return copia;
}

/**
 * Pasa la hoja: al avanzar, la página derecha gira sobre el lomo y deja ver la nueva teoría;
 * al retroceder, la izquierda gira hacia la derecha y deja ver la nueva actividad.
 */
function animarPasoDePagina(direccion) {
    const libro = document.getElementById('ciBook');
    const izquierda = document.getElementById('ciPageLeft');
    const derecha = document.getElementById('ciPageRight');
    const seccion = currentClaseInteractivaViewing.secciones[currentSectionIndex];
    const hoja = document.createElement('div');
    hoja.className = `ci-flipper ${direccion > 0 ? 'is-next' : 'is-prev'}`;
    let alTerminar;

    if (direccion > 0) {
        const dorso = document.createElement('div');
        dorso.className = 'ci-flip-face ci-flip-back ci-page ci-page-left';
        dorso.innerHTML = paginaTeoriaHtml(seccion, currentSectionIndex);
        const frente = copiaDePagina(derecha, 'ci-page-right ci-flip-front');
        hoja.append(frente, dorso);
        libro.appendChild(hoja);
        renderizarPaginas('derecha');
        alTerminar = () => renderizarPaginas('izquierda');
    } else {
        const dorso = instantaneaPaginaDerecha(derecha);
        const frente = copiaDePagina(izquierda, 'ci-page-left ci-flip-front');
        hoja.append(frente, dorso);
        libro.appendChild(hoja);
        renderizarPaginas('izquierda');
        alTerminar = () => renderizarPaginas('derecha');
    }

    animandoPagina = true;
    temporizadorPagina = setTimeout(() => {
        animandoPagina = false;
        if (!currentClaseInteractivaViewing || !document.getElementById('ciBook')) return;
        alTerminar();
        hoja.remove();
    }, DURACION_PAGINA_MS);
}

/**
 * Cambia de página. `direccion` es 1 (siguiente) o -1 (anterior); sin dirección,
 * en pantallas pequeñas o con "reducir movimiento" se usa una transición simple.
 */
function actualizarVisorClaseInteractiva(direccion = 0) {
    const libro = document.getElementById('ciBook');
    if (!currentClaseInteractivaViewing || !libro) return;

    actualizarNavegacion();
    clearTimeout(temporizadorPagina);
    animandoPagina = false;
    libro.querySelectorAll('.ci-flipper').forEach(hoja => hoja.remove());

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        renderizarPaginas();
        return;
    }
    if (direccion && !window.matchMedia('(max-width: 860px)').matches) {
        animarPasoDePagina(direccion);
        return;
    }

    libro.classList.remove('is-turning-in');
    libro.classList.add('is-turning-out');
    temporizadorPagina = setTimeout(() => {
        if (!currentClaseInteractivaViewing || !document.getElementById('ciBook')) return;
        renderizarPaginas();
        libro.classList.remove('is-turning-out');
        libro.classList.add('is-turning-in');
    }, 220);
}

function manejarTeclasVisor(evento) {
    if (!document.getElementById('visorClaseInteractiva')) return;
    if (evento.target.closest && evento.target.closest('input, textarea, select, [contenteditable]')) return;
    const clase = currentClaseInteractivaViewing;
    if (!clase) return;

    if (evento.key === 'ArrowRight' && currentSectionIndex < clase.secciones.length - 1) {
        seccionSiguiente();
    } else if (evento.key === 'ArrowLeft') {
        seccionAnterior();
    } else if (evento.key === 'Escape' && !document.querySelector('.ci-result')) {
        cerrarVisorClaseInteractiva();
    }
}

/**
 * Cerrar visor de clase interactiva
 * @param {boolean} guardar - Guardar el avance antes de cerrar (por defecto sí)
 */
function cerrarVisorClaseInteractiva(guardar = true) {
    const clase = currentClaseInteractivaViewing;
    const hayAvance = clase && (currentSectionIndex > 0 || Object.keys(clase.respuestas || {}).length > 0);
    if (guardar !== false && hayAvance) {
        guardarProgresoEstudiante();
    }

    clearTimeout(temporizadorPagina);
    animandoPagina = false;
    document.removeEventListener('keydown', manejarTeclasVisor);
    document.getElementById('visorClaseInteractiva')?.remove();
    document.querySelectorAll('.ci-toast').forEach(aviso => aviso.remove());
    document.body.style.overflow = overflowPrevio;
    currentClaseInteractivaViewing = null;
    currentSectionIndex = 0;
    clasifSeleccion = {};
    sopaEstado = {};

    if (allClasesInteractivas.length > 0 && document.getElementById('clasesInteractivasContainer')) {
        renderClasesInteractivas();
    }
}

/**
 * Ir a la sección anterior
 */
async function seccionAnterior() {
    if (navegando || animandoPagina || currentSectionIndex <= 0) return;
    navegando = true;
    try {
        currentSectionIndex--;
        await guardarProgresoEstudiante();
        actualizarVisorClaseInteractiva(-1);
    } finally {
        navegando = false;
    }
}

/**
 * Ir a la sección siguiente
 */
async function seccionSiguiente() {
    if (navegando || animandoPagina || !currentClaseInteractivaViewing) return;
    navegando = true;
    try {
        const clase = currentClaseInteractivaViewing;
        if (currentSectionIndex < clase.secciones.length - 1) {
            currentSectionIndex++;
            await guardarProgresoEstudiante();
            actualizarVisorClaseInteractiva(1);
        } else {
            await completarClaseInteractiva();
        }
    } finally {
        navegando = false;
    }
}

/**
 * Guardar progreso del estudiante
 */
async function guardarProgresoEstudiante() {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser || !currentClaseInteractivaViewing) return;

        const clase = currentClaseInteractivaViewing;
        // Usar colección raíz 'clasesInteractivasProgreso' para consistencia con firestore.rules
        const docId = `${clase.id}_${currentUser.email}`;
        const progresoRef = doc(db, 'clasesInteractivasProgreso', docId);

        const seccionesCompletadas = estudianteProgressoClases[clase.id]?.seccionesCompletadas || {};
        for (let i = 0; i < currentSectionIndex; i++) {
            seccionesCompletadas[i] = true;
        }

        // Reflejar el avance en la lista sin esperar a Firestore
        estudianteProgressoClases[clase.id] = {
            ...(estudianteProgressoClases[clase.id] || {}),
            ultimaSeccion: currentSectionIndex,
            seccionesCompletadas
        };

        await setDoc(progresoRef, {
            estudianteId: currentUser.email,
            claseId: clase.id,
            ultimaSeccion: currentSectionIndex,
            seccionesCompletadas,
            fechaActualizacion: new Date(),
            respuestas: clase.respuestas || {},
            relacionesColores: clase.relacionesColores || {},
            coloresRelaciones: clase.coloresRelaciones || {}
        }, { merge: true });

    } catch (error) {
        console.error('❌ Error guardando progreso:', error);
    }
}

/* ==========================================================================
   Actividades
   ========================================================================== */

function cabeceraPregunta(indice, texto) {
    return `<div class="ci-q-head"><span class="ci-q-num">${indice + 1}</span><p class="ci-q-text">${esc(texto)}</p></div>`;
}

function htmlVerdaderoFalso(preguntas, s) {
    return preguntas.map((pregunta, i) => `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <div class="ci-vf" id="ci-vf-${s}-${i}" role="group" aria-label="Verdadero o falso">
                <button type="button" class="ci-vf-btn" data-valor="true" onclick="ciResponderVF(${s}, ${i}, true)"><i class="fas fa-check"></i> Verdadero</button>
                <button type="button" class="ci-vf-btn" data-valor="false" onclick="ciResponderVF(${s}, ${i}, false)"><i class="fas fa-times"></i> Falso</button>
            </div>
            <div id="ci-vf-fb-${s}-${i}" aria-live="polite"></div>
        </div>`).join('');
}

function htmlMultiple(preguntas, s) {
    return preguntas.map((pregunta, i) => {
        const guardada = respuestasClase()[`${s}-${i}`];
        return `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <div class="ci-options" role="radiogroup">
                ${(pregunta.opciones || []).map((opcion, k) => `
                    <label class="ci-option${guardada === k ? ' is-selected' : ''}">
                        <input type="radio" name="pregunta-${s}-${i}" value="${k}" ${guardada === k ? 'checked' : ''} onchange="ciGuardarMultiple(${s}, ${i}, ${k})">
                        <span class="ci-option-key">${String.fromCharCode(65 + (k % 26))}</span>
                        <span class="ci-option-text">${esc(opcion)}</span>
                    </label>`).join('')}
            </div>
        </div>`;
    }).join('');
}

function htmlRelacionar(preguntas, s) {
    return preguntas.map((pregunta, i) => {
        const pares = pregunta.pares || [];
        const derechas = mezclar(pares);
        return `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <p class="ci-hint"><i class="fas fa-hand-pointer"></i> Toca un término y luego su definición.</p>
            <div class="ci-match">
                <div>
                    <h5 class="ci-match-label"><i class="fas fa-tag"></i> Términos</h5>
                    ${pares.map((par, j) => `
                        <div class="ci-match-item" id="rel-izq-${s}-${i}-${j}" role="button" tabindex="0"
                             onclick="seleccionarRelacionarClaseIzq(${s}, ${i}, ${j}, this)" onkeydown="ciTecla(event, this)">${esc(par.izquierda)}</div>`).join('')}
                </div>
                <div>
                    <h5 class="ci-match-label"><i class="fas fa-align-left"></i> Definiciones</h5>
                    ${derechas.map((par, j) => `
                        <div class="ci-match-item is-def" id="rel-der-${s}-${i}-${j}" data-original="${pares.indexOf(par)}" role="button" tabindex="0"
                             onclick="seleccionarRelacionarClaseDer(${s}, ${i}, ${j}, this)" onkeydown="ciTecla(event, this)">${esc(par.derecha)}</div>`).join('')}
                </div>
            </div>
        </div>`;
    }).join('');
}

function htmlOrdenar(preguntas, s) {
    return preguntas.map((pregunta, i) => {
        const originales = (pregunta.items || []).map(String);
        const guardado = respuestasClase()[`${s}-${i}`]?.ordenActual;
        const valido = Array.isArray(guardado) && guardado.length === originales.length &&
            [...guardado].sort().join('\u0000') === [...originales].sort().join('\u0000');
        let orden = valido ? guardado : mezclar(originales);
        if (!valido && originales.length > 1 && orden.join('\u0000') === originales.join('\u0000')) {
            orden = mezclar(originales);
        }
        return `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <p class="ci-hint"><i class="fas fa-hand-pointer"></i> Arrastra los pasos o usa las flechas para ordenarlos.</p>
            <div class="ci-order" id="ordenar-${s}-${i}" data-original-order="${esc(JSON.stringify(originales))}">
                ${orden.map((item, n) => `
                    <div class="ci-order-item" draggable="true" data-item="${esc(item)}"
                         ondragstart="ciDragStartOrdenar(event)" ondragover="ciDragOverOrdenar(event)"
                         ondrop="ciDropOrdenar(event, ${s}, ${i})" ondragend="ciDragEndOrdenar(event)">
                        <span class="ci-order-num">${n + 1}</span>
                        <span class="ci-order-text">${esc(item)}</span>
                        <span class="ci-order-btns">
                            <button type="button" class="ci-order-btn" aria-label="Subir" onclick="ciMoverOrdenar(${s}, ${i}, this, -1)"><i class="fas fa-chevron-up"></i></button>
                            <button type="button" class="ci-order-btn" aria-label="Bajar" onclick="ciMoverOrdenar(${s}, ${i}, this, 1)"><i class="fas fa-chevron-down"></i></button>
                        </span>
                    </div>`).join('')}
            </div>
            <div id="ci-order-fb-${s}-${i}" aria-live="polite"></div>
        </div>`;
    }).join('');
}

function htmlCompletar(preguntas, s) {
    return preguntas.map((pregunta, i) => {
        const partes = esc(pregunta.texto || pregunta.pregunta || '').split('[BLANK]');
        const texto = partes.map((parte, n) => parte + (n < partes.length - 1
            ? `<input type="text" class="ci-blank" id="clase-blank-${s}-${i}-${n}" placeholder="…" autocomplete="off" aria-label="Espacio ${n + 1}" oninput="actualizarCompletarClaseRespuesta(${s}, ${i})">`
            : '')).join('');
        return `
        <div class="ci-q">
            <div class="ci-q-head"><span class="ci-q-num">${i + 1}</span><p class="ci-q-text">Completa:</p></div>
            <div class="ci-fill">${texto}</div>
        </div>`;
    }).join('');
}

function htmlClasificar(preguntas, s) {
    return preguntas.map((pregunta, i) => `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <p class="ci-hint"><i class="fas fa-hand-pointer"></i> Toca un elemento y luego la categoría donde va (o arrástralo). Toca uno ya colocado para devolverlo.</p>
            <div class="ci-sort-bank" id="ci-sort-bank-${s}-${i}" aria-label="Elementos por clasificar"
                 ondragover="event.preventDefault()" ondrop="ciDropClasificar(event, ${s}, ${i}, -1)"></div>
            <div class="ci-sort-cats">
                ${(pregunta.categorias || []).map((categoria, k) => `
                    <div class="ci-sort-cat" id="ci-sort-cat-${s}-${i}-${k}" role="button" tabindex="0"
                         onclick="ciColocarClasificar(${s}, ${i}, ${k})" onkeydown="ciTecla(event, this)"
                         ondragover="event.preventDefault()" ondrop="ciDropClasificar(event, ${s}, ${i}, ${k})">
                        <h6>${esc(categoria)}</h6>
                        <div class="ci-sort-drop" id="ci-sort-drop-${s}-${i}-${k}"></div>
                    </div>`).join('')}
            </div>
            <div id="ci-sort-fb-${s}-${i}" aria-live="polite"></div>
        </div>`).join('');
}

function htmlSopa(preguntas, s) {
    return preguntas.map((pregunta, i) => {
        const datos = datosSopa(s, i).datos;
        let celdas = '';
        datos.grid.forEach((fila, f) => fila.forEach((letra, c) => {
            celdas += `<button type="button" class="ci-ws-cell" id="ci-ws-${s}-${i}-${f}-${c}" onclick="ciSopaClick(${s}, ${i}, ${f}, ${c})" aria-label="Letra ${letra}, fila ${f + 1}, columna ${c + 1}">${letra}</button>`;
        }));
        return `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <p class="ci-hint"><i class="fas fa-hand-pointer"></i> Toca la primera y la última letra de cada palabra (en línea recta).</p>
            <div class="ci-wordsearch" style="--tam:${datos.tam}" role="group" aria-label="Sopa de letras">${celdas}</div>
            <ul class="ci-ws-words" id="ci-ws-words-${s}-${i}"></ul>
            <div id="ci-ws-fb-${s}-${i}" aria-live="polite"></div>
        </div>`;
    }).join('');
}

function htmlEscrituraLibre(preguntas, s) {
    return preguntas.map((pregunta, i) => {
        const rubrica = Array.isArray(pregunta.rubrica) ? pregunta.rubrica.join(' · ') : (pregunta.rubrica || 'Escribe una respuesta clara y detallada');
        const minimo = Number(pregunta.longitudMinima) || 0;
        const guardada = respuestasClase()[`${s}-${i}`];
        const texto = guardada && typeof guardada.texto === 'string' ? guardada.texto : '';
        const palabras = texto.trim() ? texto.trim().split(/\s+/).length : 0;
        return `
        <div class="ci-q">
            ${cabeceraPregunta(i, pregunta.pregunta)}
            <div class="ci-rubric"><strong><i class="fas fa-clipboard-list"></i> Criterios</strong>${esc(rubrica)}</div>
            <textarea class="ci-textarea" id="escritura-${s}-${i}" data-minimo="${minimo}" placeholder="Escribe tu respuesta aquí..."
                      aria-label="Respuesta ${i + 1}" oninput="ciActualizarEscritura(this)">${esc(texto)}</textarea>
            <div class="ci-counter${minimo && palabras >= minimo ? ' is-met' : ''}"><strong id="contador-${s}-${i}">${palabras}</strong> palabras${minimo ? ` (mínimo: ${minimo})` : ''}</div>
        </div>`;
    }).join('');
}

/**
 * Renderizar una actividad específica
 */
function renderizarActividad(actividad, seccionIndex) {
    const container = document.getElementById(`actividadContainer-${seccionIndex}`);
    if (!container || !actividad) return;

    const tipo = actividad.tipo;
    const preguntas = actividad.preguntas || [];
    const crucigramas = [];
    let html = '';

    if (tipo === 'verdadero_falso') {
        html = htmlVerdaderoFalso(preguntas, seccionIndex);
    } else if (tipo === 'multiple') {
        html = htmlMultiple(preguntas, seccionIndex);
    } else if (tipo === 'relacionar') {
        html = htmlRelacionar(preguntas, seccionIndex);
    } else if (tipo === 'ordenar') {
        html = htmlOrdenar(preguntas, seccionIndex);
    } else if (tipo === 'completar') {
        html = htmlCompletar(preguntas, seccionIndex);
    } else if (tipo === 'crucigrama') {
        html = preguntas.map((pregunta, idx) => {
            const resultado = renderizarCrucigrama(pregunta, `clase-${seccionIndex}-${idx}`);
            crucigramas[idx] = resultado.diseno;
            return `<div class="ci-q">${cabeceraPregunta(idx, pregunta.pregunta)}<div style="margin-top:1rem">${resultado.html}</div></div>`;
        }).join('');
    } else if (tipo === 'clasificar') {
        html = htmlClasificar(preguntas, seccionIndex);
    } else if (tipo === 'sopa_letras') {
        html = htmlSopa(preguntas, seccionIndex);
    } else if (tipo === 'escritura_libre') {
        html = htmlEscrituraLibre(preguntas, seccionIndex);
    } else {
        html = `<div class="ci-feedback is-warn"><i class="fas fa-triangle-exclamation"></i> Tipo de actividad no disponible: <strong>${esc(tipo)}</strong></div>`;
    }

    container.innerHTML = `<div class="ci-questions">${html}</div>`;

    if (tipo === 'verdadero_falso') {
        preguntas.forEach((pregunta, indice) => ciPintarVF(seccionIndex, indice));
    }
    if (tipo === 'relacionar') {
        preguntas.forEach((pregunta, indice) => actualizarColoresRelacionarClase(seccionIndex, indice));
    }
    if (tipo === 'ordenar') {
        preguntas.forEach((pregunta, indice) => {
            if (respuestasClase()[`${seccionIndex}-${indice}`]?.ordenActual) ciPintarOrden(seccionIndex, indice);
        });
    }
    if (tipo === 'clasificar') {
        preguntas.forEach((pregunta, indice) => ciPintarClasificar(seccionIndex, indice));
    }
    if (tipo === 'sopa_letras') {
        preguntas.forEach((pregunta, indice) => ciPintarSopa(seccionIndex, indice));
    }
    if (tipo === 'crucigrama') {
        preguntas.forEach((pregunta, indice) => {
            const clave = `${seccionIndex}-${indice}`;
            const crucigrama = container.querySelector(`[data-crucigrama="clase-${clave}"]`);
            activarCrucigrama(crucigrama, crucigramas[indice], currentClaseInteractivaViewing?.respuestas?.[clave], respuesta => {
                currentClaseInteractivaViewing.respuestas = currentClaseInteractivaViewing.respuestas || {};
                currentClaseInteractivaViewing.respuestas[clave] = respuesta;
            });
        });
    }
    if (tipo === 'completar') {
        preguntas.forEach((pregunta, indice) => {
            const respuestas = currentClaseInteractivaViewing?.respuestas?.[`${seccionIndex}-${indice}`];
            if (!Array.isArray(respuestas)) return;
            container.querySelectorAll(`[id^="clase-blank-${seccionIndex}-${indice}-"]`).forEach((input, posicion) => {
                input.value = respuestas[posicion] ?? '';
            });
        });
    }
}

/* ---------- Verdadero / Falso ---------- */

function ciResponderVF(seccionIndex, preguntaIndex, valor) {
    if (!currentClaseInteractivaViewing) return;
    const clave = `${seccionIndex}-${preguntaIndex}`;
    const respuestas = respuestasClase();
    if (typeof respuestas[clave] === 'boolean') return;

    respuestas[clave] = valor;
    currentClaseInteractivaViewing.respuestasCorrectas = currentClaseInteractivaViewing.respuestasCorrectas || {};
    currentClaseInteractivaViewing.respuestasCorrectas[clave] = obtenerPregunta(seccionIndex, preguntaIndex).respuestaCorrecta === valor;
    ciPintarVF(seccionIndex, preguntaIndex);
}

function ciPintarVF(seccionIndex, preguntaIndex) {
    const valor = respuestasClase()[`${seccionIndex}-${preguntaIndex}`];
    const grupo = document.getElementById(`ci-vf-${seccionIndex}-${preguntaIndex}`);
    const espacio = document.getElementById(`ci-vf-fb-${seccionIndex}-${preguntaIndex}`);
    if (typeof valor !== 'boolean' || !grupo || !espacio) return;

    const pregunta = obtenerPregunta(seccionIndex, preguntaIndex);
    const esCorrecta = pregunta.respuestaCorrecta === valor;

    grupo.querySelectorAll('.ci-vf-btn').forEach(boton => {
        const elegido = boton.dataset.valor === String(valor);
        boton.disabled = true;
        boton.classList.toggle('is-chosen', elegido);
        boton.classList.toggle('is-ok', elegido && esCorrecta);
        boton.classList.toggle('is-bad', elegido && !esCorrecta);
    });

    espacio.innerHTML = `
        <div class="ci-feedback ${esCorrecta ? 'is-ok' : 'is-bad'}">
            <strong><i class="fas ${esCorrecta ? 'fa-circle-check' : 'fa-circle-xmark'}"></i> ${esCorrecta ? '¡Respuesta correcta!' : 'Respuesta incorrecta'}</strong>
            ${esCorrecta ? '' : `<p>La respuesta correcta es: <strong>${pregunta.respuestaCorrecta ? 'Verdadero' : 'Falso'}</strong></p>`}
            ${pregunta.explicacion ? `<p>${esc(pregunta.explicacion)}</p>` : ''}
        </div>`;
}

/* ---------- Opción múltiple ---------- */

function ciGuardarMultiple(seccionIndex, preguntaIndex, opcionIndex) {
    if (!currentClaseInteractivaViewing) return;
    respuestasClase()[`${seccionIndex}-${preguntaIndex}`] = opcionIndex;

    document.querySelectorAll(`input[name="pregunta-${seccionIndex}-${preguntaIndex}"]`).forEach(radio => {
        radio.closest('.ci-option')?.classList.toggle('is-selected', Number(radio.value) === opcionIndex);
    });
}

/* ---------- Relacionar ---------- */

const coloresRelacionarClase = [
    ['#dc2626', '#fef2f2'], ['#2563eb', '#eff6ff'], ['#15803d', '#f0fdf4'],
    ['#c2410c', '#fff7ed'], ['#7e22ce', '#faf5ff'], ['#0e7490', '#ecfeff'],
    ['#be185d', '#fdf2f8'], ['#4d7c0f', '#f7fee7']
];

function pintarRelacionarClaseItem(elemento, indice) {
    let marcador = elemento.querySelector('.ci-match-marker');
    if (indice === null || indice === undefined) {
        elemento.style.background = '';
        elemento.style.borderLeftColor = '';
        elemento.style.color = '';
        if (marcador) marcador.remove();
        return;
    }
    const [color, fondo] = coloresRelacionarClase[indice % coloresRelacionarClase.length];
    elemento.style.background = fondo;
    elemento.style.borderLeftColor = color;
    elemento.style.color = color;
    if (!marcador) {
        marcador = document.createElement('span');
        marcador.className = 'ci-match-marker';
        elemento.prepend(marcador);
    }
    marcador.style.background = color;
    marcador.textContent = String(indice + 1);
}

function actualizarColoresRelacionarClase(seccionIndex, preguntaIndex) {
    const clase = currentClaseInteractivaViewing;
    const clave = `${seccionIndex}-${preguntaIndex}`;
    const conexiones = clase.relacionesColores?.[clave] || {};
    const colores = clase.coloresRelaciones?.[clave] || {};
    const seleccion = clase.seleccionesRelacionar?.[clave];
    document.querySelectorAll(`[id^="rel-izq-${seccionIndex}-${preguntaIndex}-"]`).forEach(elemento => {
        const indice = Number(elemento.id.split('-').pop());
        const activo = seleccion === indice || Object.prototype.hasOwnProperty.call(conexiones, indice);
        pintarRelacionarClaseItem(elemento, activo ? colores[indice] : null);
    });
    document.querySelectorAll(`[id^="rel-der-${seccionIndex}-${preguntaIndex}-"]`).forEach(elemento => {
        const original = Number(elemento.dataset.original);
        const entrada = Object.entries(conexiones).find(([, valor]) => valor === original);
        pintarRelacionarClaseItem(elemento, entrada ? colores[entrada[0]] : null);
    });
}

function seleccionarRelacionarClaseIzq(seccionIndex, preguntaIndex, itemIndex) {
    const clase = currentClaseInteractivaViewing;
    const clave = `${seccionIndex}-${preguntaIndex}`;
    clase.seleccionesRelacionar = clase.seleccionesRelacionar || {};
    clase.coloresRelaciones = clase.coloresRelaciones || {};
    const colores = clase.coloresRelaciones[clave] = clase.coloresRelaciones[clave] || {};
    const seleccionAnterior = clase.seleccionesRelacionar[clave];
    const conexiones = clase.relacionesColores?.[clave] || {};
    if (seleccionAnterior !== undefined && !Object.prototype.hasOwnProperty.call(conexiones, seleccionAnterior)) {
        delete colores[seleccionAnterior];
    }
    if (colores[itemIndex] === undefined) {
        let color = 0;
        while (Object.values(colores).includes(color)) color++;
        colores[itemIndex] = color;
    }
    clase.seleccionesRelacionar[clave] = itemIndex;
    actualizarColoresRelacionarClase(seccionIndex, preguntaIndex);
}

function seleccionarRelacionarClaseDer(seccionIndex, preguntaIndex, itemIndex, element) {
    const clase = currentClaseInteractivaViewing;
    const clave = `${seccionIndex}-${preguntaIndex}`;
    const seleccion = clase.seleccionesRelacionar?.[clave];
    if (seleccion === null || seleccion === undefined) {
        mostrarAviso('Primero selecciona un término de la izquierda');
        return;
    }
    const original = Number(element.dataset.original);
    clase.relacionesColores = clase.relacionesColores || {};
    const conexiones = clase.relacionesColores[clave] = clase.relacionesColores[clave] || {};
    Object.keys(conexiones).forEach(indice => {
        if (conexiones[indice] === original && Number(indice) !== seleccion) {
            delete conexiones[indice];
            delete clase.coloresRelaciones[clave][indice];
        }
    });
    conexiones[seleccion] = original;
    clase.respuestas = clase.respuestas || {};
    clase.respuestas[clave] = { ...conexiones };
    delete clase.seleccionesRelacionar[clave];
    actualizarColoresRelacionarClase(seccionIndex, preguntaIndex);
}

/* ---------- Ordenar ---------- */

let elementoArrastrado = null;

function ciRenumerarOrden(contenedor) {
    contenedor.querySelectorAll('.ci-order-item').forEach((item, indice) => {
        const numero = item.querySelector('.ci-order-num');
        if (numero) numero.textContent = indice + 1;
    });
}

function ciDragStartOrdenar(evento) {
    elementoArrastrado = evento.target.closest('.ci-order-item');
    if (!elementoArrastrado) return;
    evento.dataTransfer.effectAllowed = 'move';
    evento.dataTransfer.setData('text/plain', '');
    elementoArrastrado.classList.add('is-dragging');
}

function ciDragOverOrdenar(evento) {
    evento.preventDefault();
    evento.dataTransfer.dropEffect = 'move';
    const destino = evento.target.closest('.ci-order-item');
    if (!destino || !elementoArrastrado || destino.parentNode !== elementoArrastrado.parentNode) return;
    destino.parentNode.querySelectorAll('.is-over').forEach(item => item.classList.remove('is-over'));
    if (destino !== elementoArrastrado) destino.classList.add('is-over');
}

function ciDropOrdenar(evento, seccionIndex, preguntaIndex) {
    evento.preventDefault();
    evento.stopPropagation();
    if (!elementoArrastrado) return;

    const destino = evento.target.closest('.ci-order-item');
    if (!destino || destino === elementoArrastrado || destino.parentNode !== elementoArrastrado.parentNode) return;

    const items = Array.from(elementoArrastrado.parentNode.querySelectorAll('.ci-order-item'));
    if (items.indexOf(elementoArrastrado) < items.indexOf(destino)) {
        destino.parentNode.insertBefore(elementoArrastrado, destino.nextSibling);
    } else {
        destino.parentNode.insertBefore(elementoArrastrado, destino);
    }

    ciRenumerarOrden(elementoArrastrado.parentNode);
    ciGuardarOrden(seccionIndex, preguntaIndex);
}

function ciDragEndOrdenar() {
    if (elementoArrastrado) {
        elementoArrastrado.classList.remove('is-dragging');
        elementoArrastrado.parentNode?.querySelectorAll('.is-over').forEach(item => item.classList.remove('is-over'));
    }
    elementoArrastrado = null;
}

function ciMoverOrdenar(seccionIndex, preguntaIndex, boton, delta) {
    const item = boton.closest('.ci-order-item');
    const contenedor = item?.parentElement;
    if (!contenedor) return;

    if (delta < 0 && item.previousElementSibling) {
        contenedor.insertBefore(item, item.previousElementSibling);
    } else if (delta > 0 && item.nextElementSibling) {
        contenedor.insertBefore(item.nextElementSibling, item);
    } else {
        return;
    }
    ciRenumerarOrden(contenedor);
    ciGuardarOrden(seccionIndex, preguntaIndex);
    boton.focus();
}

function ciGuardarOrden(seccionIndex, preguntaIndex) {
    if (!currentClaseInteractivaViewing) return;
    const contenedor = document.getElementById(`ordenar-${seccionIndex}-${preguntaIndex}`);
    if (!contenedor) return;

    let ordenCorrecta = [];
    try {
        ordenCorrecta = JSON.parse(contenedor.dataset.originalOrder || '[]');
    } catch (error) {
        ordenCorrecta = [];
    }
    const ordenActual = Array.from(contenedor.querySelectorAll('.ci-order-item')).map(item => item.dataset.item);

    respuestasClase()[`${seccionIndex}-${preguntaIndex}`] = {
        ordenActual,
        ordenCorrecta,
        correcta: JSON.stringify(ordenActual) === JSON.stringify(ordenCorrecta)
    };
    ciPintarOrden(seccionIndex, preguntaIndex);
}

function ciPintarOrden(seccionIndex, preguntaIndex) {
    const guardada = respuestasClase()[`${seccionIndex}-${preguntaIndex}`];
    const contenedor = document.getElementById(`ordenar-${seccionIndex}-${preguntaIndex}`);
    const espacio = document.getElementById(`ci-order-fb-${seccionIndex}-${preguntaIndex}`);
    if (!guardada || !contenedor || !espacio) return;

    contenedor.classList.toggle('is-correct', Boolean(guardada.correcta));
    espacio.innerHTML = guardada.correcta
        ? `<div class="ci-feedback is-ok"><strong><i class="fas fa-circle-check"></i> ¡Excelente! Ordenaste correctamente</strong><p>${esc((guardada.ordenCorrecta || []).join(' → '))}</p></div>`
        : '';
}

/* ---------- Completar ---------- */

function actualizarCompletarClaseRespuesta(seccionIndex, preguntaIndex) {
    if (!currentClaseInteractivaViewing) return;
    const respuestasArray = [];
    document.querySelectorAll(`[id^="clase-blank-${seccionIndex}-${preguntaIndex}-"]`).forEach(input => {
        respuestasArray.push(input.value);
    });
    respuestasClase()[`${seccionIndex}-${preguntaIndex}`] = respuestasArray;
}

/* ---------- Clasificar ---------- */

function normalizarCategoria(valor) {
    return String(valor ?? '').trim().toLowerCase();
}

function leerClasificacion(seccionIndex, preguntaIndex) {
    const valor = respuestasClase()[`${seccionIndex}-${preguntaIndex}`];
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : {};
}

function escribirClasificacion(seccionIndex, preguntaIndex, asignaciones) {
    const respuestas = respuestasClase();
    const clave = `${seccionIndex}-${preguntaIndex}`;
    if (Object.keys(asignaciones).length) {
        respuestas[clave] = asignaciones;
    } else {
        delete respuestas[clave];
    }
}

function chipClasificarHtml(s, i, elemento, texto, extra) {
    return `<button type="button" class="ci-chip ${extra}" draggable="true"
        onclick="ciChipClasificar(event, ${s}, ${i}, ${elemento})" ondragstart="ciDragStartClasificar(event, ${s}, ${i}, ${elemento})">${esc(texto)}</button>`;
}

function ciPintarClasificar(s, i) {
    const pregunta = obtenerPregunta(s, i);
    const elementos = pregunta.elementos || [];
    const categorias = pregunta.categorias || [];
    const asignaciones = leerClasificacion(s, i);
    const seleccionado = clasifSeleccion[`${s}-${i}`];
    const completa = elementos.length > 0 && elementos.every((el, e) => asignaciones[e] !== undefined);
    let aciertos = 0;

    const banco = document.getElementById(`ci-sort-bank-${s}-${i}`);
    if (banco) {
        banco.innerHTML = elementos
            .map((el, e) => asignaciones[e] === undefined
                ? chipClasificarHtml(s, i, e, el.texto, seleccionado === e ? 'is-selected' : '')
                : '')
            .join('');
    }

    categorias.forEach((categoria, k) => {
        const zona = document.getElementById(`ci-sort-drop-${s}-${i}-${k}`);
        document.getElementById(`ci-sort-cat-${s}-${i}-${k}`)?.classList.toggle('is-target', seleccionado !== undefined);
        if (!zona) return;
        zona.innerHTML = elementos.map((el, e) => {
            if (asignaciones[e] !== k) return '';
            const correcto = normalizarCategoria(el.categoria) === normalizarCategoria(categoria);
            if (correcto) aciertos++;
            return chipClasificarHtml(s, i, e, el.texto, completa ? (correcto ? 'is-ok' : 'is-bad') : '');
        }).join('');
    });

    const espacio = document.getElementById(`ci-sort-fb-${s}-${i}`);
    if (espacio) {
        espacio.innerHTML = completa
            ? `<div class="ci-feedback ${aciertos === elementos.length ? 'is-ok' : 'is-warn'}"><strong><i class="fas ${aciertos === elementos.length ? 'fa-circle-check' : 'fa-circle-info'}"></i> ${aciertos === elementos.length ? '¡Todo en su lugar!' : `${aciertos} de ${elementos.length} bien clasificados`}</strong>${aciertos === elementos.length ? '' : '<p>Toca los elementos en rojo para moverlos a otra categoría.</p>'}</div>`
            : '';
    }
}

function ciChipClasificar(evento, s, i, elemento) {
    evento.stopPropagation();
    const clave = `${s}-${i}`;
    const asignaciones = { ...leerClasificacion(s, i) };

    if (asignaciones[elemento] !== undefined) {
        // Con otro elemento seleccionado, tocar dentro de la categoría equivale a tocar la categoría
        if (clasifSeleccion[clave] !== undefined) {
            ciAsignarClasificar(s, i, clasifSeleccion[clave], asignaciones[elemento]);
            return;
        }
        delete asignaciones[elemento];
        escribirClasificacion(s, i, asignaciones);
    } else {
        clasifSeleccion[clave] = clasifSeleccion[clave] === elemento ? undefined : elemento;
    }
    ciPintarClasificar(s, i);
}

function ciColocarClasificar(s, i, categoria) {
    const clave = `${s}-${i}`;
    const elemento = clasifSeleccion[clave];
    if (elemento === undefined) {
        mostrarAviso('Primero toca un elemento y luego su categoría');
        return;
    }
    ciAsignarClasificar(s, i, elemento, categoria);
}

function ciAsignarClasificar(s, i, elemento, categoria) {
    const asignaciones = { ...leerClasificacion(s, i) };
    if (categoria < 0) {
        delete asignaciones[elemento];
    } else {
        asignaciones[elemento] = categoria;
    }
    escribirClasificacion(s, i, asignaciones);
    clasifSeleccion[`${s}-${i}`] = undefined;
    ciPintarClasificar(s, i);
}

function ciDragStartClasificar(evento, s, i, elemento) {
    evento.dataTransfer.effectAllowed = 'move';
    evento.dataTransfer.setData('text/plain', `${s}-${i}-${elemento}`);
}

function ciDropClasificar(evento, s, i, categoria) {
    evento.preventDefault();
    evento.stopPropagation();
    const [ds, di, de] = (evento.dataTransfer.getData('text/plain') || '').split('-').map(Number);
    if (ds !== s || di !== i || !Number.isInteger(de)) return;
    ciAsignarClasificar(s, i, de, categoria);
}

/* ---------- Sopa de letras ---------- */

function datosSopa(s, i) {
    const clave = `${s}-${i}`;
    if (!sopaEstado[clave]) {
        const pregunta = obtenerPregunta(s, i);
        const datos = generarSopa(pregunta.palabras);
        const guardada = respuestasClase()[clave];
        const encontradas = new Set(
            Array.isArray(guardada?.encontradas) ? guardada.encontradas.filter(palabra => datos.palabras.includes(palabra)) : []
        );
        const pistas = {};
        (pregunta.palabras || []).forEach((palabra, indice) => {
            const pista = pregunta.pistas?.[indice];
            if (pista) pistas[normalizarPalabraSopa(palabra)] = pista;
        });
        sopaEstado[clave] = { datos, encontradas, pistas, celdas: {}, inicio: null };
    }
    return sopaEstado[clave];
}

function ciPintarSopa(s, i) {
    const estado = datosSopa(s, i);
    const lista = document.getElementById(`ci-ws-words-${s}-${i}`);

    estado.encontradas.forEach(palabra => {
        const celdas = estado.celdas[palabra] || (estado.datos.ubicaciones[palabra] || []).map(([fila, col]) => ({ fila, col }));
        celdas.forEach(({ fila, col }) => document.getElementById(`ci-ws-${s}-${i}-${fila}-${col}`)?.classList.add('is-found'));
    });

    if (lista) {
        lista.innerHTML = estado.datos.palabras.map(palabra => {
            const encontrada = estado.encontradas.has(palabra);
            const pista = estado.pistas[palabra];
            const texto = encontrada || !pista ? palabra : `${esc(pista)} (${palabra.length} letras)`;
            return `<li class="ci-ws-word${encontrada ? ' is-found' : ''}">${encontrada ? palabra : texto}</li>`;
        }).join('');
    }
}

function ciSopaClick(s, i, fila, col) {
    const estado = datosSopa(s, i);
    const celda = document.getElementById(`ci-ws-${s}-${i}-${fila}-${col}`);
    if (!celda) return;

    if (!estado.inicio) {
        estado.inicio = { fila, col };
        celda.classList.add('is-start');
        return;
    }

    const inicio = estado.inicio;
    estado.inicio = null;
    document.getElementById(`ci-ws-${s}-${i}-${inicio.fila}-${inicio.col}`)?.classList.remove('is-start');
    if (inicio.fila === fila && inicio.col === col) return;

    const linea = lineaSopa(estado.datos.grid, inicio, { fila, col });
    if (!linea) {
        mostrarAviso('Selecciona en línea recta: horizontal, vertical o diagonal');
        return;
    }

    const pendientes = estado.datos.palabras.filter(palabra => !estado.encontradas.has(palabra));
    const hallada = palabraSeleccionada(linea.texto, pendientes);
    if (!hallada) {
        mostrarAviso('Esa no es una de las palabras de la lista');
        return;
    }

    estado.encontradas.add(hallada);
    estado.celdas[hallada] = linea.celdas;
    respuestasClase()[`${s}-${i}`] = { encontradas: [...estado.encontradas], total: estado.datos.palabras.length };
    ciPintarSopa(s, i);

    const completa = estado.encontradas.size === estado.datos.palabras.length;
    mostrarAviso(completa ? '¡Encontraste todas las palabras!' : `¡Encontraste ${hallada}!`);
}

/* ---------- Escritura libre ---------- */

function ciActualizarEscritura(textarea) {
    const palabras = textarea.value.trim().split(/\s+/).filter(p => p.length > 0).length;
    const [, seccionIndex, preguntaIndex] = textarea.id.split('-');

    const contador = document.getElementById(`contador-${seccionIndex}-${preguntaIndex}`);
    if (contador) {
        contador.textContent = palabras;
        const minimo = Number(textarea.dataset.minimo) || 0;
        contador.parentElement?.classList.toggle('is-met', minimo > 0 && palabras >= minimo);
    }

    if (!currentClaseInteractivaViewing) return;
    respuestasClase()[`${seccionIndex}-${preguntaIndex}`] = {
        texto: textarea.value,
        palabras
    };
}

/* ==========================================================================
   Finalización y nota
   ========================================================================== */

function mostrarResultadoClase(clase, notaData) {
    const visor = document.getElementById('visorClaseInteractiva');
    if (!visor) return;
    visor.querySelector('.ci-result')?.remove();
    visor.insertAdjacentHTML('beforeend', `
        <div class="ci-result" role="alertdialog" aria-labelledby="ciResultTitle">
            <div class="ci-result-card">
                <div class="ci-result-medal"><i class="fas fa-award"></i></div>
                <h3 id="ciResultTitle">¡Clase completada!</h3>
                <p class="ci-result-name">${esc(clase.titulo)}</p>
                <div class="ci-result-grade"><strong>${(notaData.nota || 0).toFixed(1)}</strong><span>/ 10</span></div>
                <p class="ci-result-detail">${notaData.total ? `Puntaje en las actividades: ${notaData.correctas} de ${notaData.total}` : 'Lectura completada'}</p>
                <button type="button" class="ci-btn ci-btn-primary ci-btn-block" onclick="ciCerrarResultado()"><i class="fas fa-book-open"></i> Volver a mis clases</button>
            </div>
        </div>`);
    visor.querySelector('.ci-result .ci-btn')?.focus();
}

function ciCerrarResultado() {
    cerrarVisorClaseInteractiva(false);
    loadClasesInteractivas(ultimoModuloCargado);
}

/**
 * Completar clase interactiva
 */
async function completarClaseInteractiva() {
    try {
        const clase = currentClaseInteractivaViewing;
        const crucigramaInvalido = (clase?.secciones || []).some(seccion =>
            seccion.actividad?.tipo === 'crucigrama' && (!(seccion.actividad.preguntas || []).length ||
                seccion.actividad.preguntas.some(pregunta => !construirCrucigrama(pregunta)))
        );
        if (crucigramaInvalido) {
            alert('No se puede finalizar la clase porque hay un crucigrama que necesita revisión del docente.');
            return;
        }
        await guardarProgresoEstudiante();
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');

        // Calcular nota final
        const notaData = calcularNotaClase();

        if (!notaData || typeof notaData.nota === 'undefined') {
            console.error('Error: notaData no es válida', notaData);
            alert('Error al calcular la nota. Por favor recarga la página e intenta de nuevo.');
            return;
        }

        // Guardar nota final en Firestore
        const docId = `${clase.id}_${currentUser.email}`;
        const progresoRef = doc(db, 'clasesInteractivasProgreso', docId);

        await setDoc(progresoRef, {
            estudianteId: currentUser.email,
            claseId: clase.id,
            notaFinal: Number(notaData.nota) || 0,
            porcentajeAciertos: Number(notaData.porcentaje) || 0,
            respuestasCorrectas: Number(notaData.correctas) || 0,
            totalRespuestas: Number(notaData.total) || 0,
            completada: true,
            fechaCompletacion: new Date(),
            respuestas: currentClaseInteractivaViewing.respuestas || {}
        }, { merge: true });

        estudianteProgressoClases[clase.id] = {
            ...(estudianteProgressoClases[clase.id] || {}),
            notaFinal: Number(notaData.nota) || 0,
            completada: true
        };
        mostrarResultadoClase(clase, notaData);

    } catch (error) {
        console.error('Error completando clase:', error);
        alert('Error al completar la clase: ' + error.message);
    }
}

function normalizarRespuestaTexto(valor) {
    return String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

/**
 * Puntaje de una pregunta entre 0 y 1 según los aciertos reales.
 * Completar no guarda clave de respuestas (la IA solo genera el texto), así que
 * puntúa por blancos llenados salvo que la pregunta traiga "respuestas".
 * Escritura libre puntúa por llegar a la longitud mínima.
 */
function puntajePregunta(tipo, pregunta, respuesta) {
    if (respuesta === undefined || respuesta === null || respuesta === '') return 0;

    switch (tipo) {
        case 'verdadero_falso':
            return respuesta === pregunta.respuestaCorrecta ? 1 : 0;
        case 'multiple':
            return Number(respuesta) === Number(pregunta.respuestaCorrecta) ? 1 : 0;
        case 'relacionar': {
            const pares = pregunta.pares || [];
            if (!pares.length || typeof respuesta !== 'object') return 0;
            return pares.filter((par, indice) => respuesta[indice] === indice).length / pares.length;
        }
        case 'ordenar':
            return respuesta.correcta === true ? 1 : 0;
        case 'completar': {
            if (!Array.isArray(respuesta)) return 0;
            const blancos = (String(pregunta.texto || pregunta.pregunta || '').match(/\[BLANK\]/g) || []).length || respuesta.length;
            if (!blancos) return 0;
            const esperadas = Array.isArray(pregunta.respuestas) ? pregunta.respuestas : null;
            const aciertos = respuesta.slice(0, blancos).filter((valor, indice) => esperadas
                ? normalizarRespuestaTexto(valor) === normalizarRespuestaTexto(esperadas[indice])
                : normalizarRespuestaTexto(valor) !== '').length;
            return aciertos / blancos;
        }
        case 'crucigrama': {
            const diseno = construirCrucigrama(pregunta);
            if (!diseno || typeof respuesta !== 'object') return 0;
            const celdas = [...diseno.celdas];
            return celdas.filter(([clave, celda]) => respuesta[clave]?.valor === celda.letra).length / celdas.length;
        }
        case 'clasificar': {
            const elementos = pregunta.elementos || [];
            const categorias = pregunta.categorias || [];
            if (!elementos.length || typeof respuesta !== 'object') return 0;
            return elementos.filter((elemento, indice) => respuesta[indice] !== undefined &&
                normalizarCategoria(categorias[respuesta[indice]]) === normalizarCategoria(elemento.categoria)).length / elementos.length;
        }
        case 'sopa_letras': {
            const total = generarSopa(pregunta.palabras).palabras.length;
            return total && Array.isArray(respuesta.encontradas) ? Math.min(respuesta.encontradas.length / total, 1) : 0;
        }
        case 'escritura_libre': {
            const palabras = Number(respuesta.palabras) || 0;
            const minimo = Number(pregunta.longitudMinima) || 1;
            return Math.min(palabras / minimo, 1);
        }
        default:
            return 0;
    }
}

/**
 * Calcular la nota de la clase (0-10) promediando el puntaje de cada actividad.
 * Las lecciones sin actividad no cuentan.
 */
function calcularNotaClase() {
    if (!currentClaseInteractivaViewing) {
        return { nota: 0, porcentaje: 0, correctas: 0, total: 0 };
    }

    const clase = currentClaseInteractivaViewing;
    const respuestas = clase.respuestas || {};
    let actividades = 0;
    let suma = 0;

    (clase.secciones || []).forEach((seccion, indice) => {
        const actividad = seccion?.actividad;
        const preguntas = actividad?.preguntas || [];
        if (!actividad || !preguntas.length) return;

        actividades++;
        const puntaje = preguntas.reduce((acumulado, pregunta, posicion) =>
            acumulado + puntajePregunta(actividad.tipo, pregunta, respuestas[`${indice}-${posicion}`]), 0);
        suma += puntaje / preguntas.length;
    });

    if (actividades === 0) {
        return { nota: 10, porcentaje: 100, correctas: 0, total: 0 };
    }

    const porcentaje = (suma / actividades) * 100;
    return {
        nota: Math.round(porcentaje) / 10,
        porcentaje: Math.round(porcentaje),
        correctas: Number(suma.toFixed(1)),
        total: actividades
    };
}

/* ==========================================================================
   Integración con la sección de Clases (módulos 3 y 4)
   ========================================================================== */

/**
 * Inicializar módulos 3 y 4 para mostrar clases interactivas
 */
function initializarModulosInteractivos() {
    if (typeof document !== 'undefined') {
        window.handleModuloClick = function(numeroModulo) {
            const moduloId = 'modulo' + numeroModulo;
            if (numeroModulo >= 3) {
                loadClasesInteractivas(moduloId);
            }
        };

        // Buscar y agregar listeners a módulos cuando se carguen dinámicamente
        const observer = new MutationObserver(() => {
            const moduloCards = document.querySelectorAll('.modulo-card.modulo3, .modulo-card.modulo4');
            moduloCards.forEach(card => {
                if (!card.dataset.interactivoListenerAdded) {
                    const programa = card.dataset.programa || 'Panadería y Pastelería';
                    const numeroModulo = card.classList.contains('modulo3') ? 3 : 4;

                    card.onclick = () => {
                        window.handleModuloClick(numeroModulo, programa);
                    };

                    card.dataset.interactivoListenerAdded = 'true';
                }
            });
        });

        const target = document.body || document.documentElement;
        if (target) {
            observer.observe(target, { childList: true, subtree: true });
        }
    }
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializarModulosInteractivos);
    } else {
        initializarModulosInteractivos();
    }
}

/**
 * Cargar y mostrar clases interactivas por módulo en la sección de clases
 */
async function loadClasesInteractivasPorModulo(modulo, programa) {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser) {
            alert('Por favor, inicia sesión');
            return;
        }

        // Mostrar selector de módulos oculto y contenido visible
        const modulosSelector = document.getElementById('modulosSelector');
        const clasesContent = document.getElementById('clasesContent');
        if (modulosSelector) modulosSelector.style.display = 'none';
        if (clasesContent) clasesContent.style.display = 'block';

        const clasesContainer = document.getElementById('clasesContainer');
        if (!clasesContainer) return;

        clasesContainer.innerHTML = estadoHtml('fa-spinner fa-spin', 'Cargando clases interactivas...');

        const clasesSnapshot = await getDocs(collection(db, 'clasesInteractivas'));
        const clasesDelModulo = [];

        clasesSnapshot.forEach(docSnap => {
            const clase = { id: docSnap.id, ...docSnap.data() };
            if (clase.visible === true && clase.programa === programa && clase.modulo === modulo) {
                clasesDelModulo.push(clase);
            }
        });

        if (clasesDelModulo.length === 0) {
            clasesContainer.innerHTML = estadoHtml('fa-inbox', 'No hay clases interactivas disponibles para este módulo.');
            return;
        }

        // iniciarClaseInteractiva busca la clase en allClasesInteractivas
        allClasesInteractivas = clasesDelModulo;
        await cargarProgresoEstudiante(currentUser);

        clasesContainer.innerHTML = clasesDelModulo
            .map(clase => tarjetaClaseHtml(clase, estudianteProgressoClases[clase.id] || {}))
            .join('');

    } catch (error) {
        console.error('Error cargando clases interactivas por módulo:', error);
        const clasesContainer = document.getElementById('clasesContainer');
        if (clasesContainer) {
            clasesContainer.innerHTML = estadoHtml('fa-circle-exclamation', 'Error al cargar las clases.', true);
        }
    }
}

/**
 * Volver al selector de módulos desde clases interactivas
 */
function volverAModulosDesdeInteractivas() {
    const modulosSelector = document.getElementById('modulosSelector');
    const clasesContent = document.getElementById('clasesContent');
    if (modulosSelector) modulosSelector.style.display = '';
    if (clasesContent) clasesContent.style.display = 'none';
}

/**
 * Crear una clase interactiva de prueba si no hay clases en Firestore
 * Útil para inicializar el sistema
 */
async function crearClaseInteractivaDePrueba() {
    try {
        const todosClases = await getDocs(collection(db, 'clasesInteractivas'));

        if (todosClases.size === 0) {
            const clasePrueba = {
                titulo: 'Introducción a las Clases Interactivas',
                programa: 'Belleza y Panadería',
                modulo: 'modulo3',
                temasBase: 'Fundamentos de aprendizaje interactivo',
                visible: true,
                estado: 'publicada',
                creada: new Date(),
                secciones: [
                    {
                        numero: 1,
                        titulo: '¿Qué son las Clases Interactivas?',
                        contenido: 'Las clases interactivas son una herramienta educativa moderna que combina teoría y práctica en un mismo espacio. Permiten al estudiante aprender de forma activa, resolviendo ejercicios y recibiendo retroalimentación inmediata. Esta metodología ha demostrado mejorar significativamente la retención del conocimiento y la comprensión de conceptos complejos.',
                        imagenDescripcion: 'Ilustración de un estudiante interactuando con contenido educativo',
                        actividad: {
                            tipo: 'verdadero_falso',
                            titulo: 'Actividad 1: Conceptos Básicos',
                            instruccion: 'Indica si las siguientes afirmaciones son verdaderas o falsas:',
                            preguntas: [
                                {
                                    pregunta: 'Las clases interactivas permiten recibir retroalimentación inmediata',
                                    respuestaCorrecta: true,
                                    explicacion: 'Correcto, la retroalimentación inmediata es una característica clave de las clases interactivas.'
                                },
                                {
                                    pregunta: 'Las clases interactivas solo utilizan texto escrito',
                                    respuestaCorrecta: false,
                                    explicacion: 'Incorrecto, las clases interactivas utilizan múltiples formatos de contenido.'
                                }
                            ]
                        }
                    },
                    {
                        numero: 2,
                        titulo: 'Beneficios del Aprendizaje Interactivo',
                        contenido: 'El aprendizaje interactivo tiene múltiples ventajas. Primero, mantiene al estudiante enganchado y motivado. Segundo, permite identificar rápidamente qué temas requieren refuerzo. Tercero, facilita la adquisición de competencias prácticas junto con conocimiento teórico. Los estudios demuestran que los estudiantes retienen hasta un 80% más información cuando aprenden de forma interactiva comparado con métodos tradicionales.',
                        imagenDescripcion: 'Gráfico mostrando mejora en retención de conocimiento',
                        actividad: {
                            tipo: 'multiple',
                            titulo: 'Actividad 2: Comprensión de Beneficios',
                            instruccion: 'Selecciona la opción correcta:',
                            preguntas: [
                                {
                                    pregunta: '¿Cuánto más de información retienen los estudiantes con aprendizaje interactivo?',
                                    opciones: ['40%', '60%', '80%', '100%'],
                                    respuestaCorrecta: 2,
                                    explicacion: 'Según estudios, los estudiantes retienen hasta un 80% más información con aprendizaje interactivo.'
                                }
                            ]
                        }
                    }
                ],
                sedes: ['Sede Principal', 'Sede Virtual'],
                horarios: ['Lunes 10:00', 'Miércoles 14:00']
            };

            await addDoc(collection(db, 'clasesInteractivas'), clasePrueba);
            return true;
        }
        return false;
    } catch (error) {
        console.error('Error creando clase de prueba:', error);
        return false;
    }
}

// Exportar funciones globalmente (los handlers nuevos llevan prefijo "ci" para no
// pisar funciones con el mismo nombre de app.js, como las de Clasificar o Escritura libre)
if (typeof window !== 'undefined') {
    window.loadClasesInteractivas = loadClasesInteractivas;
    window.iniciarClaseInteractiva = iniciarClaseInteractiva;
    window.cerrarVisorClaseInteractiva = cerrarVisorClaseInteractiva;
    window.actualizarVisorClaseInteractiva = actualizarVisorClaseInteractiva;
    window.seccionAnterior = seccionAnterior;
    window.seccionSiguiente = seccionSiguiente;
    window.loadClasesInteractivasPorModulo = loadClasesInteractivasPorModulo;
    window.volverAModulosDesdeInteractivas = volverAModulosDesdeInteractivas;
    window.autoFormatContent = autoFormatContent;
    window.completarClaseInteractiva = completarClaseInteractiva;
    window.calcularNotaClase = calcularNotaClase;
    window.renderizarActividad = renderizarActividad;

    window.actualizarCompletarClaseRespuesta = actualizarCompletarClaseRespuesta;
    window.seleccionarRelacionarClaseIzq = seleccionarRelacionarClaseIzq;
    window.seleccionarRelacionarClaseDer = seleccionarRelacionarClaseDer;

    window.ciTecla = ciTecla;
    window.ciResponderVF = ciResponderVF;
    window.ciGuardarMultiple = ciGuardarMultiple;
    window.ciDragStartOrdenar = ciDragStartOrdenar;
    window.ciDragOverOrdenar = ciDragOverOrdenar;
    window.ciDropOrdenar = ciDropOrdenar;
    window.ciDragEndOrdenar = ciDragEndOrdenar;
    window.ciMoverOrdenar = ciMoverOrdenar;
    window.ciChipClasificar = ciChipClasificar;
    window.ciColocarClasificar = ciColocarClasificar;
    window.ciDragStartClasificar = ciDragStartClasificar;
    window.ciDropClasificar = ciDropClasificar;
    window.ciSopaClick = ciSopaClick;
    window.ciActualizarEscritura = ciActualizarEscritura;
    window.ciCerrarResultado = ciCerrarResultado;
}
