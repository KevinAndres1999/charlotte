/**
 * Módulo de Clases Interactivas - Charlotte Estudiante
 * 
 * Funciones para gestionar y visualizar clases interactivas.
 */

import { getFirestore, collection, query, where, orderBy, limit, getDocs, doc, getDoc, updateDoc, addDoc, setDoc, deleteDoc, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';
import { construirCrucigrama, renderizarCrucigrama, activarCrucigrama } from './crucigrama.js';

// Variables globales del módulo
let allClasesInteractivas = [];
let filteredClasesInteractivas = [];
let currentClaseInteractivaViewing = null;
let currentSectionIndex = 0;
let estudianteProgressoClases = {};

// Obtener referencia a Firestore (se inicializa en app.js)
const db = window.db;

/**
 * Auto-formatea contenido con visualización mejorada: convierte texto plano en HTML con cajas y estilos
 * Si ya es HTML, lo retorna sin cambios
 */
function autoFormatContent(content) {
    // Si no hay contenido, retornar vacío
    if (!content || content.trim() === '') {
        return '';
    }

    const contentStr = String(content).trim();

    // Si ya contiene etiquetas HTML importantes, retornar como está
    if (contentStr.includes('<h') || contentStr.includes('<div') || contentStr.includes('<ol') || contentStr.includes('<ul') || contentStr.includes('<table')) {
        return contentStr;
    }

    // Dividir contenido por saltos de línea doble (párrafos)
    const sections = contentStr.split(/\n\n+/).map(s => s.trim()).filter(s => s);
    
    if (sections.length === 0) return contentStr;

    let html = '';

    sections.forEach((section, sectionIdx) => {
        // Dividir cada sección en líneas
        const lines = section.split('\n').map(l => l.trim()).filter(l => l);
        
        if (lines.length === 0) return;

        // Primera línea
        const firstLine = lines[0];
        const restLines = lines.slice(1);

        // Detectar patrón: "Título:" o título corto seguido de contenido
        const isTitledSection = (firstLine.includes(':') || firstLine.length < 80) && 
                               !firstLine.endsWith('.') && 
                               !firstLine.endsWith('?') && 
                               restLines.length > 0;

        if (isTitledSection) {
            // Es una sección con título y contenido
            const title = firstLine.replace(/:$/, '').trim();
            
            // Detectar tipo de contenido en las líneas siguientes
            const isNumberedList = restLines.some(l => /^\d+\.|\d+\)/.test(l));
            const isDefinition = restLines.length === 1 || (restLines.length === 2 && restLines[0].length > 50);
            const isBulletList = restLines.some(l => /^[-•*→]/.test(l));
            
            html += '<div style="margin-bottom: 1.5rem;">';
            
            // Título
            html += `<h4 style="color: #92400e; font-weight: bold; margin: 0 0 0.75rem 0; font-size: 1.1rem; display: flex; align-items: center; gap: 0.5rem;">`;
            if (isNumberedList || title.toLowerCase().includes('paso') || title.toLowerCase().includes('proceso')) {
                html += '🎯 ';
            } else if (isDefinition) {
                html += '📖 ';
            } else if (isBulletList || title.toLowerCase().includes('características') || title.toLowerCase().includes('propiedades')) {
                html += '⚡ ';
            } else {
                html += '📚 ';
            }
            html += title + '</h4>';
            
            // Contenido
            if (isDefinition && restLines.length === 1) {
                // Definición en caja amarilla
                html += `<div style="background: #fef3c7; padding: 1rem; border-left: 4px solid #f59e0b; border-radius: 6px; margin: 0.5rem 0;">`;
                html += `<p style="margin: 0; color: #4b5563; line-height: 1.8;">${restLines[0]}</p>`;
                html += `</div>`;
            } else if (isNumberedList) {
                // Lista numerada/pasos
                html += '<ol style="margin: 0.5rem 0; padding-left: 2rem; color: #4b5563; line-height: 1.9;">';
                restLines.forEach(line => {
                    const cleanLine = line.replace(/^\d+[.)]\s*/, '').replace(/^[-•*→]\s*/, '').trim();
                    if (cleanLine) {
                        html += `<li style="margin-bottom: 0.4rem;">${cleanLine}</li>`;
                    }
                });
                html += '</ol>';
            } else if (isBulletList || restLines.length > 2) {
                // Lista con bullets o características
                html += '<ul style="margin: 0.5rem 0; padding-left: 2rem; color: #4b5563; line-height: 1.9; list-style: disc;">';
                restLines.forEach(line => {
                    const cleanLine = line.replace(/^[-•*→]\s*/, '').trim();
                    if (cleanLine) {
                        html += `<li style="margin-bottom: 0.4rem;">${cleanLine}</li>`;
                    }
                });
                html += '</ul>';
            } else {
                // Contenido de párrafo normal
                html += '<div style="background: #f9fafb; padding: 1rem; border-radius: 6px; border-left: 3px solid #e5e7eb; margin: 0.5rem 0;">';
                restLines.forEach(line => {
                    if (line) {
                        html += `<p style="margin: 0.5rem 0; color: #4b5563; line-height: 1.8;">${line}</p>`;
                    }
                });
                html += '</div>';
            }
            
            html += '</div>';
            
        } else {
            // Es un párrafo simple sin título
            let allText = lines.join(' ');
            
            if (allText.length > 150) {
                // Párrafo largo - justificado CON ESTILOS VISIBLES
                html += `<div style="margin-bottom: 1.5rem; background: linear-gradient(135deg, #f9fafb 0%, #f3f4f6 100%); padding: 1.25rem; border-radius: 8px; border-left: 4px solid #d1d5db;">`;
                html += `<p style="color: #4b5563; margin: 0; line-height: 1.9; text-align: justify; text-indent: 1.5rem; font-size: 0.95rem;">${allText}</p>`;
                html += `</div>`;
            } else {
                // Párrafo corto CON ESTILOS VISIBLES
                html += `<div style="margin-bottom: 1.5rem; background: #f0f4f8; padding: 1rem; border-radius: 6px; border-left: 3px solid #93c5fd;">`;
                html += `<p style="color: #4b5563; margin: 0; line-height: 1.8;">${allText}</p>`;
                html += `</div>`;
            }
        }
    });

    return html || contentStr;
}

/**
 * Cargar la lista de clases interactivas disponibles
 * @param {string} selectedModulo - Módulo a filtrar (ej: 'modulo3')
 */
async function loadClasesInteractivas(selectedModulo = null) {
    const container = document.getElementById('clasesInteractivasContainer');
    if (!container) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser) {
            container.innerHTML = '<div style="text-align: center; padding: 2rem; color: #ef4444;">Por favor, inicia sesión para ver las clases.</div>';
            return;
        }

        container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-spinner fa-spin" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">Cargando clases interactivas...</p></div>';

        // Verificar si hay clases, si no hay, crear una de prueba
        const todosClases = await getDocs(collection(db, 'clasesInteractivas'));
        if (todosClases.size === 0) {
            console.log('📚 No hay clases. Creando clase de prueba...');
            await crearClaseInteractivaDePrueba();
        }

        console.log(`🔍 [DEBUG] selectedModulo recibido: "${selectedModulo}" (tipo: ${typeof selectedModulo})`);

        // Construir la query basada en si hay módulo seleccionado
        let q;
        if (selectedModulo) {
            // Filtrar por módulo y visibilidad
            // NOTA: Quitamos el filtro por 'estado' porque algunas clases están en 'borrador'
            q = query(
                collection(db, 'clasesInteractivas'),
                where('modulo', '==', selectedModulo),
                where('visible', '==', true)
            );
            console.log(`📚 Cargando clases interactivas para módulo: ${selectedModulo}`);
        } else {
            // Cargar todas las clases visibles (sin filtro de estado)
            q = query(
                collection(db, 'clasesInteractivas'),
                where('visible', '==', true)
            );
            console.log('📚 Cargando todas las clases interactivas...');
        }

        // Ejecutar la query
        const clasesSnapshot = await getDocs(q);
        console.log(`🔍 [DEBUG] Total de documentos encontrados en query: ${clasesSnapshot.size}`);
        
        allClasesInteractivas = [];
        
        clasesSnapshot.forEach(docSnap => {
            const clase = { id: docSnap.id, ...docSnap.data() };
            console.log(`✅ Clase interactiva cargada:`, {
                id: clase.id,
                titulo: clase.titulo,
                modulo: clase.modulo,
                visible: clase.visible,
                estado: clase.estado,
                programa: clase.programa
            });
            allClasesInteractivas.push(clase);
        });

        console.log(`📊 Total de clases interactivas cargadas: ${allClasesInteractivas.length}`);

        // Cargar progreso del estudiante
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

        // [TEMPORAL] Cargar TODAS las clases sin filtro para ver qué hay
        console.log('\n🔍 [DEBUG] Verificando TODAS las clases en la colección sin filtros...');
        try {
            const todasClasesSnapshot = await getDocs(collection(db, 'clasesInteractivas'));
            console.log(`📊 Total de clases en la colección (sin filtros): ${todasClasesSnapshot.size}`);
            todasClasesSnapshot.forEach((docSnap, idx) => {
                const clase = docSnap.data();
                console.log(`  [${idx}] modulo="${clase.modulo}" | visible=${clase.visible} | estado="${clase.estado}" | titulo="${clase.titulo}"`);
            });
        } catch (e) {
            console.error('Error cargando todas las clases:', e);
        }

        renderClasesInteractivas();

    } catch (error) {
        console.error('Error cargando clases interactivas:', error);
        container.innerHTML = '<div style="text-align: center; padding: 2rem; color: #ef4444;"><i class="fas fa-exclamation-circle"></i> Error al cargar las clases. Por favor, intenta nuevamente.</div>';
    }
}

/**
 * Renderizar la lista de clases interactivas
 */
function renderClasesInteractivas() {
    const container = document.getElementById('clasesInteractivasContainer');
    if (!container) {
        console.error('❌ Container no encontrado: clasesInteractivasContainer');
        return;
    }

    // Asegurar que la sección está visible agregando la clase active
    const section = document.getElementById('clasesInteractivas');
    if (section && !section.classList.contains('active')) {
        section.classList.add('active');
    }

    if (allClasesInteractivas.length === 0) {
        console.log('📭 [RENDER] Sin clases, mostrando mensaje vacío');
        container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-inbox" style="font-size: 3rem; margin-bottom: 1rem; display: block;"></i><p>No hay clases interactivas disponibles.</p></div>';
        return;
    }

    try {
        const html = allClasesInteractivas.map((clase, index) => {
            console.log(`🎨 [RENDER] Procesando clase ${index + 1}:`, {
                id: clase.id,
                titulo: clase.titulo,
                secciones: clase.secciones ? clase.secciones.length : 0,
                temasBase: clase.temasBase ? clase.temasBase.substring(0, 20) + '...' : 'SIN TEMA'
            });

            const progreso = estudianteProgressoClases[clase.id] || {};
            const nota = progreso.notaFinal || 0;  // Nota final cuando se completa
            const completada = progreso.completada || false;
            const totalSecciones = clase.secciones ? clase.secciones.length : 0;

            return `
            <div style="background: white; border: 1px solid #e5e7eb; border-radius: 12px; padding: 1.5rem; margin-bottom: 1rem; box-shadow: 0 1px 3px rgba(0,0,0,0.1); transition: all 0.3s;">
                <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 1rem;">
                    <div style="flex: 1;">
                        <div style="display: flex; align-items: center; gap: 0.75rem; margin-bottom: 0.5rem;">
                            <i class="fas fa-layer-group" style="color: #f59e0b; font-size: 1.3rem;"></i>
                            <h3 style="margin: 0; color: #1f2937; font-size: 1.3rem;">${clase.titulo}</h3>
                        </div>
                        <p style="margin: 0.5rem 0 0 0; color: #6b7280; font-size: 0.9rem;">
                            <strong>${clase.programa || 'Sin programa'}</strong> • ${clase.modulo}
                        </p>
                        <p style="margin: 0.3rem 0 0 0; color: #9ca3af; font-size: 0.85rem;">
                            ${totalSecciones} secciones • Tema: ${clase.temasBase ? clase.temasBase.substring(0, 50) + '...' : 'Sin tema'}
                        </p>
                    </div>
                    <div style="text-align: center; background: ${completada ? '#ecfdf5' : '#f3f4f6'}; padding: 1rem; border-radius: 8px; border: 2px solid ${completada ? '#10b981' : '#e5e7eb'};">
                        <div style="font-size: 1.8rem; font-weight: 700; color: ${completada ? '#10b981' : '#9ca3af'};">${completada ? nota.toFixed(1) : '—'}</div>
                        <div style="font-size: 0.75rem; color: #6b7280;">${completada ? 'Nota Final' : 'Por completar'}</div>
                    </div>
                </div>

                <!-- Barra de progreso (solo si no está completada) -->
                ${!completada ? `
                    <div style="background: #e5e7eb; height: 6px; border-radius: 3px; margin-bottom: 1rem; overflow: hidden;">
                        <div style="background: linear-gradient(90deg, #f59e0b, #d97706); height: 100%; width: 0%; transition: width 0.3s;"></div>
                    </div>
                ` : ''}
                ${completada ? `
                    <div style="background: #ecfdf5; padding: 0.75rem 1rem; border-radius: 8px; margin-bottom: 1rem; color: #065f46; text-align: center; font-weight: 600;">
                        <i class="fas fa-check-circle"></i> Clase completada
                    </div>
                ` : ''}

                <!-- Botón de acción -->
                <button onclick="iniciarClaseInteractiva('${clase.id}')" 
                    style="width: 100%; padding: 0.75rem 1rem; background: linear-gradient(135deg, ${completada ? '#10b981' : '#f59e0b'}, ${completada ? '#059669' : '#d97706'}); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; transition: all 0.3s; font-size: 0.95rem;">
                    ${completada ? '<i class="fas fa-check-circle"></i> Completada' : '<i class="fas fa-play"></i> Comenzar'}
                </button>
            </div>
        `;
        }).join('');

        console.log(`🎨 [RENDER] HTML generado, longitud: ${html.length} caracteres`);
        console.log(`🎨 [RENDER] HTML preview:`, html.substring(0, 200));
        
        console.log(`🎨 [RENDER] Container antes de asignar:`, {
            id: container.id,
            className: container.className,
            innerHTML_length: container.innerHTML.length
        });
        
        console.log(`🎨 [RENDER] Asignando innerHTML...`);
        container.innerHTML = html;
        console.log(`✅ [RENDER] innerHTML asignado correctamente`);
        
        console.log(`🎨 [RENDER] Container después de asignar:`, {
            innerHTML_length: container.innerHTML.length,
            childNodes: container.childNodes.length
        });
        
        // DEBUGGING: Verificar estilos
        const computedStyle = window.getComputedStyle(container);
        console.log(`🎨 [RENDER] Computed styles del container:`, {
            display: computedStyle.display,
            visibility: computedStyle.visibility,
            position: computedStyle.position,
            opacity: computedStyle.opacity,
            width: computedStyle.width,
            height: computedStyle.height,
            overflow: computedStyle.overflow
        });
        
        // Verificar el padre
        if (container.parentElement) {
            const parentStyle = window.getComputedStyle(container.parentElement);
            console.log(`🎨 [RENDER] Computed styles del PADRE:`, {
                display: parentStyle.display,
                visibility: parentStyle.visibility,
                className: container.parentElement.className,
                id: container.parentElement.id
            });
        }
        
        console.log(`✅ [RENDER] Clases renderizadas exitosamente`);
    } catch (error) {
        console.error('❌ [RENDER] Error durante el render:', error);
        container.innerHTML = `<div style="text-align: center; padding: 2rem; color: #ef4444;"><i class="fas fa-exclamation-circle"></i> Error al renderizar las clases: ${error.message}</div>`;
    }
}

/**
 * Iniciar una clase interactiva
 */
async function iniciarClaseInteractiva(claseId) {
    try {
        const clase = allClasesInteractivas.find(c => c.id === claseId);
        if (!clase) {
            alert('Clase no encontrada');
            return;
        }

        currentClaseInteractivaViewing = clase;
        currentSectionIndex = 0;

        // Cargar progreso si existe
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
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
        if (progreso && progreso.ultimaSeccion) {
            currentSectionIndex = progreso.ultimaSeccion;
        }

        mostrarVisorClaseInteractiva();

    } catch (error) {
        console.error('Error iniciando clase interactiva:', error);
        alert('Error al cargar la clase');
    }
}

/**
 * Mostrar visor de clase interactiva
 */
function mostrarVisorClaseInteractiva() {
    if (!currentClaseInteractivaViewing) return;

    const clase = currentClaseInteractivaViewing;
    const seccion = clase.secciones[currentSectionIndex];

    if (!seccion) {
        alert('Sección no encontrada');
        return;
    }

    // PROCESAR CONTENIDO ANTES DE RENDERIZAR
    const contenidoProcesado = autoFormatContent(seccion.contenido);
    
    // DEBUG: Verificar qué se está procesando
    console.log('=== CONTENIDO PROCESADO (mostrar) ===');
    console.log('Contenido original:', seccion.contenido);
    console.log('Contenido procesado:', contenidoProcesado);
    console.log('¿Tiene HTML?:', contenidoProcesado.includes('<'));

    const totalSecciones = clase.secciones.length;
    const porcentajeSeccion = Math.round(((currentSectionIndex + 1) / totalSecciones) * 100);

    const visorHtml = `
        <div id="visorClaseInteractiva" style="position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: linear-gradient(135deg, #fef3c7 0%, #fef9e7 100%); z-index: 10000; display: flex; flex-direction: column; overflow: hidden; font-family: 'Georgia', serif;">
            
            <!-- Header -->
            <div style="background: linear-gradient(135deg, #92400e, #78350f); color: white; padding: 1rem 1.25rem; flex-shrink: 0; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
                <div style="display: flex; justify-content: space-between; align-items: center; max-width: 1400px; margin: 0 auto;">
                    <div style="flex: 1; min-width: 0;">
                        <h2 style="margin: 0; font-size: 1.3rem; font-weight: bold; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${clase.titulo}</h2>
                        <p style="margin: 0.3rem 0 0 0; opacity: 0.95; font-size: 0.9rem;">Lección ${currentSectionIndex + 1} de ${totalSecciones}</p>
                    </div>
                    <button onclick="cerrarVisorClaseInteractiva()" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; font-size: 1rem; flex-shrink: 0; margin-left: 1rem;">
                        <i class="fas fa-times"></i>
                    </button>
                </div>

                <!-- Barra de progreso -->
                <div style="background: rgba(255,255,255,0.2); height: 5px; border-radius: 3px; margin-top: 1rem; overflow: hidden;">
                    <div style="background: #fbbf24; height: 100%; width: ${porcentajeSeccion}%; transition: width 0.5s ease;"></div>
                </div>
            </div>

            <!-- Contenido tipo Libro -->
            <div style="flex: 1; overflow-y: auto; padding: 2rem 1rem; display: flex; justify-content: center;">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; max-width: 1200px; width: 100%; animation: slideInPages 0.5s ease-out;">
                    
                    <!-- PÁGINA IZQUIERDA: Teoría -->
                    <div style="background: white; padding: 2rem; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.1); border-left: 6px solid #d97706; position: relative;">
                        <div style="position: absolute; top: 0.75rem; right: 1rem; color: #9ca3af; font-size: 0.85rem;">
                            ${currentSectionIndex + 1}
                        </div>
                        
                        <h3 style="color: #92400e; font-size: 1.5rem; margin: 0 0 1.2rem 0; font-weight: bold;">${seccion.titulo}</h3>

                        <!-- Contenido/Teoría -->
                        <div id="contenidoFormateado-${currentSectionIndex}" style="color: #4b5563; line-height: 1.8; font-size: 0.95rem; margin-bottom: 1.5rem;">
                            <!-- Placeholder para contenido formateado -->
                        </div>

                        <!-- Imagen -->
                        ${seccion.imagenDescripcion ? `
                            ${seccion.imagenDescripcion.startsWith('data:image') ? `
                                <img src="${seccion.imagenDescripcion}" alt="Imagen de la sección" style="width: 100%; max-height: 300px; object-fit: cover; border-radius: 8px;">
                            ` : `
                                <div style="background: linear-gradient(135deg, #f0f0f0, #e8e8e8); padding: 1.5rem; border-radius: 8px; text-align: center; min-height: 150px; display: flex; align-items: center; justify-content: center; border: 2px dashed #d1d5db;">
                                    <div style="color: #9ca3af;">
                                        <i class="fas fa-image" style="font-size: 2rem; margin-bottom: 0.5rem; display: block;"></i>
                                        <p style="margin: 0; font-size: 0.85rem;">${seccion.imagenDescripcion}</p>
                                    </div>
                                </div>
                            `}
                        ` : ''}
                    </div>

                    <!-- PÁGINA DERECHA: Actividad -->
                    <div style="background: white; padding: 2rem; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.1); border-right: 6px solid #3b82f6; position: relative;">
                        <div style="position: absolute; top: 0.75rem; right: 1rem; color: #9ca3af; font-size: 0.85rem;">
                            ${currentSectionIndex + 1}
                        </div>

                        <!-- Actividad -->
                        ${seccion.actividad ? `
                            <div>
                                <h4 style="color: #1e40af; font-size: 1.1rem; margin: 0 0 1rem 0; font-weight: bold;">
                                    <i class="fas fa-tasks"></i> ${seccion.actividad.titulo}
                                </h4>
                                <p style="color: #6b7280; font-size: 0.9rem; margin-bottom: 1.2rem; font-style: italic;">
                                    ${seccion.actividad.instruccion || 'Responde las siguientes preguntas:'}
                                </p>
                                <div id="actividadContainer-${currentSectionIndex}" style="max-height: 450px; overflow-y: auto;"></div>
                            </div>
                        ` : `
                            <div style="text-align: center; color: #9ca3af; padding: 2rem 1rem;">
                                <i class="fas fa-check-circle" style="font-size: 2rem; margin-bottom: 1rem; display: block;"></i>
                                <p>No hay actividades</p>
                            </div>
                        `}
                    </div>

                </div>
                
                <style>
                    @media (max-width: 768px) {
                        #visorClaseInteractiva > div:nth-child(2) > div {
                            grid-template-columns: 1fr !important;
                            gap: 1.5rem !important;
                            padding: 1rem !important;
                        }
                        #visorClaseInteractiva > div:nth-child(2) > div > div {
                            padding: 1.5rem !important;
                            border-left: none !important;
                            border-right: none !important;
                            border-top: 4px solid #d97706 !important;
                        }
                        #visorClaseInteractiva > div:nth-child(2) > div > div:last-child {
                            border-top-color: #3b82f6 !important;
                        }
                    }
                </style>
            </div>

            <!-- Footer - Navegación -->
            <div style="background: linear-gradient(to right, #f9fafb, #ffffff); padding: 1rem 1rem; border-top: 2px solid #e5e7eb; flex-shrink: 0; display: grid; grid-template-columns: auto 1fr auto; gap: 1rem; align-items: center; max-width: 100%;">
                <button onclick="seccionAnterior()" style="padding: 0.7rem 1.2rem; background: #e5e7eb; color: #374151; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; transition: all 0.3s; font-size: 0.85rem; display: flex; align-items: center; gap: 0.4rem; min-height: 44px;" ${currentSectionIndex === 0 ? 'disabled' : ''}>
                    <i class="fas fa-chevron-left"></i>
                </button>
                
                <div style="text-align: center;">
                    <div style="color: #6b7280; font-weight: 600; font-size: 0.85rem;">Pág ${currentSectionIndex + 1}/${totalSecciones}</div>
                    <div style="background: #e5e7eb; height: 6px; border-radius: 3px; margin-top: 0.4rem; overflow: hidden;">
                        <div style="background: linear-gradient(90deg, #f59e0b, #d97706); height: 100%; width: ${porcentajeSeccion}%; transition: width 0.5s ease;"></div>
                    </div>
                </div>
                
                <button onclick="seccionSiguiente()" style="padding: 0.7rem 1.2rem; background: linear-gradient(135deg, #f59e0b, #d97706); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; transition: all 0.3s; font-size: 0.85rem; display: flex; align-items: center; gap: 0.4rem; min-height: 44px;">
                    <i class="fas fa-chevron-right"></i>
                </button>
            </div>

            <style>
                @keyframes slideInPages {
                    from {
                        opacity: 0;
                        transform: translateY(20px);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0);
                    }
                }
                
                @keyframes slideOutPages {
                    from {
                        opacity: 1;
                        transform: translateY(0);
                    }
                    to {
                        opacity: 0;
                        transform: translateY(-20px);
                    }
                }
                
                #visorClaseInteractiva::-webkit-scrollbar {
                    width: 8px;
                }
                
                #visorClaseInteractiva::-webkit-scrollbar-track {
                    background: #f1f5f9;
                }
                
                #visorClaseInteractiva::-webkit-scrollbar-thumb {
                    background: #cbd5e1;
                    border-radius: 4px;
                }
                
                #visorClaseInteractiva::-webkit-scrollbar-thumb:hover {
                    background: #94a3b8;
                }
            </style>

        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', visorHtml);

    // INSERTAR CONTENIDO FORMATEADO EN EL PLACEHOLDER
    const contenidoContainer = document.getElementById(`contenidoFormateado-${currentSectionIndex}`);
    if (contenidoContainer) {
        console.log('🎯 Insertando HTML formateado en contenidoContainer...');
        contenidoContainer.innerHTML = contenidoProcesado;
        console.log('✅ HTML formateado insertado correctamente');
    }

    // Renderizar actividad si existe
    if (seccion.actividad) {
        renderizarActividad(seccion.actividad, currentSectionIndex);
    }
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
    
    let html = `<div style="display: flex; flex-direction: column; gap: 1.2rem;">`;
    
    if (tipo === 'verdadero_falso') {
        html += preguntas.map((pregunta, idx) => `
            <div style="background: #f9fafb; padding: 1.2rem; border-radius: 8px; border-left: 4px solid #f59e0b;">
                <p style="margin: 0 0 1rem 0; color: #1f2937; font-weight: 600; font-size: 0.95rem;">
                    ${idx + 1}. ${pregunta.pregunta}
                </p>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
                    <button onclick="responderVF(event, ${seccionIndex}, ${idx}, true)" 
                        style="padding: 0.8rem 1rem; background: white; color: #065f46; 
                                border: 2px solid #10b981; border-radius: 6px; font-weight: 600; 
                                cursor: pointer; transition: all 0.3s; font-size: 0.9rem; min-height: 44px;">
                        <i class="fas fa-check"></i> V
                    </button>
                    <button onclick="responderVF(event, ${seccionIndex}, ${idx}, false)" 
                        style="padding: 0.8rem 1rem; background: white; color: #991b1b; 
                                border: 2px solid #ef4444; border-radius: 6px; font-weight: 600; 
                                cursor: pointer; transition: all 0.3s; font-size: 0.9rem; min-height: 44px;">
                        <i class="fas fa-times"></i> F
                    </button>
                </div>
            </div>
        `).join('');
        
    } else if (tipo === 'multiple') {
        html += preguntas.map((pregunta, idx) => `
            <div style="background: #f9fafb; padding: 1.2rem; border-radius: 8px; border-left: 4px solid #3b82f6;">
                <p style="margin: 0 0 0.8rem 0; color: #1f2937; font-weight: 600; font-size: 0.95rem;">
                    ${idx + 1}. ${pregunta.pregunta}
                </p>
                <div style="display: flex; flex-direction: column; gap: 0.6rem;">
                    ${(pregunta.opciones || []).map((opcion, opIdx) => `
                        <label style="display: flex; align-items: center; cursor: pointer; padding: 0.8rem; 
                                      background: white; border-radius: 6px; border: 1px solid #e5e7eb; 
                                      transition: all 0.3s; margin: 0; min-height: 44px;">
                            <input type="radio" name="pregunta-${seccionIndex}-${idx}" value="${opIdx}" 
                                   style="margin-right: 0.75rem; cursor: pointer; width: 18px; height: 18px; flex-shrink: 0;" 
                                   onchange="guardarRespuestaMultiple(${seccionIndex}, ${idx}, ${opIdx})">
                            <span style="color: #374151; flex: 1; font-size: 0.9rem;">${opcion}</span>
                        </label>
                    `).join('')}
                </div>
            </div>
        `).join('');
        
    } else if (tipo === 'relacionar') {
        html += preguntas.map((pregunta, idx) => {
            const pares = pregunta.pares || [];
            const derechasShuffled = [...pares].sort(() => Math.random() - 0.5);
            
            return `
                <div style="background: #f9fafb; padding: 1.2rem; border-radius: 8px; border-left: 4px solid #8b5cf6;">
                    <p style="margin: 0 0 1rem 0; color: #1f2937; font-weight: 600; font-size: 0.95rem;">
                        ${idx + 1}. ${pregunta.pregunta}
                    </p>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; align-items: start;">
                        <div>
                            <h5 style="margin: 0 0 0.75rem 0; color: #6b7280; font-size: 0.75rem; text-transform: uppercase; font-weight: 600;">
                                <i class="fas fa-tag"></i> Términos
                            </h5>
                            ${pares.map((par, j) => `
                                <div style="padding: 0.75rem; background: white; border-radius: 6px; border-left: 3px solid #8b5cf6; 
                                            margin-bottom: 0.5rem; cursor: pointer; transition: all 0.3s; min-height: 40px; display: flex; align-items: center; font-size: 0.9rem;" 
                                     id="rel-izq-${seccionIndex}-${idx}-${j}"
                                     onclick="seleccionarRelacionarClaseIzq(${seccionIndex}, ${idx}, ${j}, this)">
                                    ${par.izquierda}
                                </div>
                            `).join('')}
                        </div>
                        <div>
                            <h5 style="margin: 0 0 0.75rem 0; color: #6b7280; font-size: 0.75rem; text-transform: uppercase; font-weight: 600;">
                                <i class="fas fa-align-left"></i> Definiciones
                            </h5>
                            ${derechasShuffled.map((par, j) => `
                                <div style="padding: 0.75rem; background: white; border-radius: 6px; border-left: 3px solid #06b6d4; 
                                            margin-bottom: 0.5rem; cursor: pointer; transition: all 0.3s; min-height: 40px; display: flex; align-items: center; font-size: 0.9rem;" 
                                     id="rel-der-${seccionIndex}-${idx}-${j}"
                                     data-original="${pares.indexOf(par)}"
                                     onclick="seleccionarRelacionarClaseDer(${seccionIndex}, ${idx}, ${j}, this)">
                                    ${par.derecha}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
        
    } else if (tipo === 'ordenar') {
        html += preguntas.map((pregunta, idx) => {
            const itemsOriginales = pregunta.items || [];
            // Revolver items para que aparezcan desordenados
            const itemsRevueltos = [...itemsOriginales].sort(() => Math.random() - 0.5);
            
            return `
                <div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #ec4899;">
                    <p style="margin: 0 0 1.5rem 0; color: #1f2937; font-weight: 600; font-size: 1rem;">
                        ${idx + 1}. ${pregunta.pregunta}
                    </p>
                    <p style="margin: 0 0 1rem 0; color: #6b7280; font-size: 0.9rem; font-style: italic;">
                        <i class="fas fa-hand-paper"></i> Arrastra los pasos para ordenarlos correctamente
                    </p>
                    <div id="ordenar-${seccionIndex}-${idx}" style="display: flex; flex-direction: column; gap: 0.75rem;" data-original-order="${itemsOriginales.join('|')}">
                        ${itemsRevueltos.map((item, i) => `
                            <div draggable="true" style="padding: 1rem; background: white; border-radius: 6px; border: 2px solid #e5e7eb; 
                                        cursor: grab; display: flex; align-items: center; gap: 1rem; transition: all 0.3s; user-select: none;"
                                 data-index="${i}" data-item="${item}" class="item-ordenar" 
                                 ondragstart="dragStartOrdenar(event, ${seccionIndex}, ${idx})" 
                                 ondragover="dragOverOrdenar(event)" 
                                 ondrop="dropOrdenar(event, ${seccionIndex}, ${idx})" 
                                 ondragend="dragEndOrdenar(event)">
                                <span style="background: #ec4899; color: white; width: 30px; height: 30px; border-radius: 50%; 
                                            display: flex; align-items: center; justify-content: center; font-weight: 600; font-size: 0.9rem;">
                                    ${i + 1}
                                </span>
                                <span style="color: #374151; flex: 1;">${item}</span>
                                <i class="fas fa-grip-vertical" style="color: #9ca3af; cursor: grab;"></i>
                            </div>
                        `).join('')}
                    </div>
                    <p style="margin: 1rem 0 0 0; color: #9ca3af; font-size: 0.85rem;">
                        <i class="fas fa-info-circle"></i> Total de pasos: ${itemsOriginales.length}
                    </p>
                </div>
            `;
        }).join('');
        
    } else if (tipo === 'completar') {
        html += preguntas.map((pregunta, idx) => {
            let texto = pregunta.texto || pregunta.pregunta || '';
            let blanks = 0;
            const textoConInputs = texto.replace(/\[BLANK\]/g, () => {
                const n = blanks++;
                return `<input type="text" style="padding: 0.5rem; border: 2px solid #3b82f6; border-radius: 4px; 
                                                   font-weight: 600; min-width: 100px; text-align: center;" 
                               id="clase-blank-${seccionIndex}-${idx}-${n}" placeholder="___"
                               oninput="actualizarCompletarClaseRespuesta(${seccionIndex}, ${idx})">`;
            });
            
            return `
                <div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #10b981;">
                    <p style="margin: 0 0 1.5rem 0; color: #1f2937; font-weight: 600; font-size: 1rem;">
                        ${idx + 1}. Completa:
                    </p>
                    <div style="line-height: 1.8; color: #374151; font-size: 1rem;">
                        ${textoConInputs}
                    </div>
                </div>
            `;
        }).join('');
        
    } else if (tipo === 'crucigrama') {
        html += preguntas.map((pregunta, idx) => {
            const resultado = renderizarCrucigrama(pregunta, `clase-${seccionIndex}-${idx}`);
            crucigramas[idx] = resultado.diseno;
            return `
                <div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #f59e0b;">
                    <p style="margin: 0 0 1.5rem 0; color: #1f2937; font-weight: 600; font-size: 1rem;">
                        ${idx + 1}. ${pregunta.pregunta}
                    </p>
                    ${resultado.html}
                </div>
            `;
        }).join('');
        
    } else if (tipo === 'clasificar') {
        html += preguntas.map((pregunta, idx) => {
            const elementos = pregunta.elementos || [];
            const categorias = pregunta.categorias || [];
            const elementosMezclados = [...elementos].sort(() => Math.random() - 0.5);
            
            return `
                <div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #8b5cf6;">
                    <p style="margin: 0 0 1.5rem 0; color: #1f2937; font-weight: 600; font-size: 1rem;">
                        ${idx + 1}. ${pregunta.pregunta}
                    </p>
                    <div style="margin-bottom: 2rem;">
                        <h5 style="color: #6b7280; margin-bottom: 1rem; font-weight: 600;">📌 Elementos a clasificar:</h5>
                        <div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
                            ${elementosMezclados.map(el => `
                                <div style="padding: 0.75rem 1rem; background: white; border: 2px solid #dbeafe; 
                                            border-radius: 20px; cursor: move; font-size: 0.9rem; color: #1f2937;">
                                    ${el.texto}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem;">
                        ${categorias.map(cat => `
                            <div style="padding: 1rem; background: white; border: 2px dashed #d1d5db; border-radius: 8px; min-height: 100px;">
                                <h6 style="color: #1f2937; margin: 0 0 1rem 0; font-weight: 600; font-size: 0.9rem;">
                                    🏷️ ${cat}
                                </h6>
                                <div style="display: flex; flex-direction: column; gap: 0.5rem; min-height: 50px; background: #f9fafb; padding: 0.5rem; border-radius: 4px;">
                                    <!-- Elementos irán aquí -->
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        }).join('');
        
    } else if (tipo === 'sopa_letras') {
        html += preguntas.map((pregunta, idx) => {
            const palabras = pregunta.palabras || [];
            
            return `
                <div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #f97316;">
                    <p style="margin: 0 0 1.5rem 0; color: #1f2937; font-weight: 600; font-size: 1rem;">
                        ${idx + 1}. ${pregunta.pregunta}
                    </p>
                    <p style="color: #6b7280; margin-bottom: 1.5rem; font-size: 0.9rem;">
                        <strong>Palabras a buscar:</strong> ${palabras.join(', ')}
                    </p>
                    <div style="background: white; padding: 1.5rem; border-radius: 8px; display: inline-block; border: 2px solid #fbbf24; font-family: monospace;">
                        <!-- La sopa de letras se generaría dinámicamente -->
                        <p style="color: #92400e; margin: 0;">[Sopa de letras generada dinámicamente]</p>
                    </div>
                </div>
            `;
        }).join('');
        
    } else if (tipo === 'escritura_libre') {
        html += preguntas.map((pregunta, idx) => {
            const rubrica = pregunta.rubrica || 'Escribe una respuesta clara y detallada';
            const longitudMinima = pregunta.longitudMinima || 0;
            
            return `
                <div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #06b6d4;">
                    <p style="margin: 0 0 1.5rem 0; color: #1f2937; font-weight: 600; font-size: 1rem;">
                        ${idx + 1}. ${pregunta.pregunta}
                    </p>
                    <div style="background: #eff6ff; padding: 1rem; border-radius: 6px; margin-bottom: 1rem; border-left: 4px solid #0ea5e9;">
                        <p style="margin: 0; color: #0c4a6e; font-size: 0.9rem; font-weight: 500;">
                            <i class="fas fa-clipboard-list"></i> Criterios:
                        </p>
                        <p style="margin: 0.5rem 0 0 0; color: #164e63; font-size: 0.85rem;">
                            ${rubrica}
                        </p>
                    </div>
                    <textarea style="width: 100%; min-height: 120px; padding: 1rem; border: 1px solid #d1d5db; border-radius: 6px; 
                                     font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; resize: vertical;"
                              id="escritura-${seccionIndex}-${idx}" 
                              placeholder="Escribe tu respuesta aquí..."
                              oninput="actualizarContadorEscritura(this)"></textarea>
                    <div style="margin-top: 0.75rem; color: #6b7280; font-size: 0.85rem;">
                        <span id="contador-${seccionIndex}-${idx}">0</span> 
                        palabras 
                        ${longitudMinima ? `(mínimo: ${longitudMinima})` : ''}
                    </div>
                </div>
            `;
        }).join('');
    } else {
        html += `<div style="background: #fef3c7; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #f59e0b; color: #92400e;">
            <p style="margin: 0;">⚠️ Tipo de actividad no implementado: <strong>${tipo}</strong></p>
        </div>`;
    }
    
    html += '</div>';
    container.innerHTML = html;
    if (tipo === 'relacionar') {
        preguntas.forEach((pregunta, indice) => actualizarColoresRelacionarClase(seccionIndex, indice));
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

/**
 * Seleccionar respuesta en pregunta de múltiple
 */
function seleccionarRespuesta(seccionIndex, preguntaIndex, element) {
    const radios = element.querySelectorAll('input[type="radio"]');
    radios.forEach(radio => radio.click());
}

/**
 * Responder verdadero/falso con feedback visual
 */
function responderVF(event, seccionIndex, preguntaIndex, valor) {
    const clase = currentClaseInteractivaViewing;
    const seccion = clase.secciones[seccionIndex];
    const pregunta = seccion.actividad.preguntas[preguntaIndex];
    
    // Inicializar respuestas si no existe
    if (!currentClaseInteractivaViewing.respuestas) {
        currentClaseInteractivaViewing.respuestas = {};
    }
    
    // Guardar respuesta
    currentClaseInteractivaViewing.respuestas[`${seccionIndex}-${preguntaIndex}`] = valor;
    
    // Obtener respuesta correcta
    const esCorrecta = pregunta.respuestaCorrecta === valor;
    
    // Guardar si fue correcta
    if (!currentClaseInteractivaViewing.respuestasCorrectas) {
        currentClaseInteractivaViewing.respuestasCorrectas = {};
    }
    currentClaseInteractivaViewing.respuestasCorrectas[`${seccionIndex}-${preguntaIndex}`] = esCorrecta;
    
    // Obtener el contenedor usando el evento
    const container = event.target.parentElement;
    if (!container) return;
    
    const buttons = container.querySelectorAll('button');
    const buttonVerdadero = buttons[0];
    const buttonFalso = buttons[1];
    
    if (!buttonVerdadero || !buttonFalso) return;
    
    // Deshabilitar ambos botones
    buttonVerdadero.disabled = true;
    buttonFalso.disabled = true;
    buttonVerdadero.style.opacity = '0.6';
    buttonFalso.style.opacity = '0.6';
    buttonVerdadero.style.cursor = 'not-allowed';
    buttonFalso.style.cursor = 'not-allowed';
    
    // Mostrar feedback visual
    if (valor) {
        // Usuario seleccionó Verdadero
        buttonVerdadero.style.background = esCorrecta ? '#10b981' : '#ef4444';
        buttonVerdadero.style.borderColor = esCorrecta ? '#059669' : '#dc2626';
        buttonVerdadero.innerHTML = esCorrecta 
            ? '<i class="fas fa-check-circle"></i> ✓ Correcto' 
            : '<i class="fas fa-times-circle"></i> ✗ Incorrecto';
        
        buttonFalso.style.opacity = '0.3';
    } else {
        // Usuario seleccionó Falso
        buttonFalso.style.background = esCorrecta ? '#10b981' : '#ef4444';
        buttonFalso.style.borderColor = esCorrecta ? '#059669' : '#dc2626';
        buttonFalso.innerHTML = esCorrecta 
            ? '<i class="fas fa-check-circle"></i> ✓ Correcto' 
            : '<i class="fas fa-times-circle"></i> ✗ Incorrecto';
        
        buttonVerdadero.style.opacity = '0.3';
    }
    
    // Mostrar feedback de texto
    const feedbackDiv = document.createElement('div');
    feedbackDiv.style.cssText = `
        margin-top: 1rem;
        padding: 1rem;
        border-radius: 8px;
        background: ${esCorrecta ? '#ecfdf5' : '#fee2e2'};
        border-left: 4px solid ${esCorrecta ? '#10b981' : '#ef4444'};
        color: ${esCorrecta ? '#065f46' : '#991b1b'};
    `;
    
    feedbackDiv.innerHTML = `
        <p style="margin: 0 0 0.5rem 0; font-weight: 600;">
            ${esCorrecta ? '✅ ¡Respuesta correcta!' : '❌ Respuesta incorrecta'}
        </p>
        <p style="margin: 0; font-size: 0.95rem;">
            ${esCorrecta 
                ? `Excelente, ${pregunta.pregunta}` 
                : `La respuesta correcta es: <strong>${pregunta.respuestaCorrecta ? 'Verdadero' : 'Falso'}</strong>`}
        </p>
        ${pregunta.explicacion ? `<p style="margin: 0.5rem 0 0 0; font-size: 0.9rem; opacity: 0.9;">${pregunta.explicacion}</p>` : ''}
    `;
    
    // Insertar feedback después del contenedor de botones
    const parentDiv = container.parentElement;
    if (parentDiv) {
        container.insertAdjacentElement('afterend', feedbackDiv);
    }
    
    console.log(`✅ Respuesta V/F: ${valor} | Correcta: ${esCorrecta}`);
}

/**
 * Ir a la sección anterior
 */
async function seccionAnterior() {
    if (currentSectionIndex > 0) {
        currentSectionIndex--;
        await guardarProgresoEstudiante();  // Esperar a que se guarde
        actualizarVisorClaseInteractiva();  // Solo actualizar contenido
    }
}

/**
 * Ir a la sección siguiente
 */
async function seccionSiguiente() {
    const clase = currentClaseInteractivaViewing;
    if (currentSectionIndex < clase.secciones.length - 1) {
        currentSectionIndex++;
        await guardarProgresoEstudiante();  // Esperar a que se guarde
        actualizarVisorClaseInteractiva();  // Solo actualizar contenido
    } else {
        // Completar clase
        await completarClaseInteractiva();  // Esperar a que se complete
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
        if (currentSectionIndex > 0) {
            for (let i = 0; i < currentSectionIndex; i++) {
                seccionesCompletadas[i] = true;
            }
        }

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

        console.log('✅ Progreso guardado exitosamente');

    } catch (error) {
        console.error('❌ Error guardando progreso:', error);
        console.error('Error details:', {
            code: error.code,
            message: error.message
        });
    }
}

/**
 * Seleccionar item izquierdo en actividad de relacionar
 */
const coloresRelacionarClase = [
    ['#dc2626', '#fef2f2'], ['#2563eb', '#eff6ff'], ['#15803d', '#f0fdf4'],
    ['#c2410c', '#fff7ed'], ['#7e22ce', '#faf5ff'], ['#0e7490', '#ecfeff'],
    ['#be185d', '#fdf2f8'], ['#4d7c0f', '#f7fee7']
];

function pintarRelacionarClaseItem(elemento, indice, colorOriginal) {
    let marcador = elemento.querySelector('.relacionar-marcador');
    if (indice === null || indice === undefined) {
        elemento.style.background = 'white';
        elemento.style.borderLeftColor = colorOriginal;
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
        marcador.className = 'relacionar-marcador';
        marcador.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:1.5rem;height:1.5rem;margin-right:0.5rem;border-radius:50%;color:white;font-size:0.8rem;font-weight:700;';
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
        pintarRelacionarClaseItem(elemento, activo ? colores[indice] : null, '#8b5cf6');
    });
    document.querySelectorAll(`[id^="rel-der-${seccionIndex}-${preguntaIndex}-"]`).forEach(elemento => {
        const original = Number(elemento.dataset.original);
        const entrada = Object.entries(conexiones).find(([, valor]) => valor === original);
        pintarRelacionarClaseItem(elemento, entrada ? colores[entrada[0]] : null, '#06b6d4');
    });
}

function seleccionarRelacionarClaseIzq(seccionIndex, preguntaIndex, itemIndex, element) {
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

/**
 * Seleccionar item derecho en actividad de relacionar
 */
function seleccionarRelacionarClaseDer(seccionIndex, preguntaIndex, itemIndex, element) {
    const clase = currentClaseInteractivaViewing;
    const clave = `${seccionIndex}-${preguntaIndex}`;
    const seleccion = clase.seleccionesRelacionar?.[clave];
    if (seleccion === null || seleccion === undefined) {
        alert('Primero selecciona un término de la izquierda');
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
        
        // Validar que notaData tiene valores válidos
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
        
        alert(`✅ ¡Felicidades! Completaste la clase: "${clase.titulo}"\n\n📊 Nota Final: ${(notaData.nota || 0).toFixed(1)}/10\n✓ Respuestas correctas: ${notaData.correctas || 0}/${notaData.total || 0}`);
        
        cerrarVisorClaseInteractiva();
        loadClasesInteractivas(); // Recargar lista

    } catch (error) {
        console.error('Error completando clase:', error);
        alert('Error al completar la clase: ' + error.message);
    }
}

/**
 * Calcular nota de la clase basada en respuestas correctas
 */
function calcularNotaClase() {
    if (!currentClaseInteractivaViewing) {
        return { nota: 0, porcentaje: 0, correctas: 0, total: 0 };
    }
    
    const clase = currentClaseInteractivaViewing;
    
    // Total de secciones (cada sección es una pregunta)
    const totalSecciones = clase.secciones ? clase.secciones.length : 0;
    
    if (totalSecciones === 0) {
        return { nota: 0, porcentaje: 0, correctas: 0, total: 0 };
    }
    
    // Contar respuestas guardadas (una por cada sección)
    const respuestasGuardadas = clase.respuestas || {};
    let respuestasCompletadas = 0;
    
    // Verificar si hay al menos una respuesta por sección
    for (let i = 0; i < totalSecciones; i++) {
        const actividad = clase.secciones[i]?.actividad;
        if (actividad?.tipo === 'crucigrama') {
            const preguntas = actividad.preguntas || [];
            const correcto = preguntas.length > 0 && preguntas.every((pregunta, indice) => {
                const diseno = construirCrucigrama(pregunta);
                const respuesta = respuestasGuardadas[`${i}-${indice}`];
                return diseno && respuesta && [...diseno.celdas].every(([clave, celda]) => respuesta[clave]?.valor === celda.letra);
            });
            if (correcto) respuestasCompletadas++;
            continue;
        }
        // Buscar cualquier respuesta de esta sección
        const tieneRespuesta = Object.keys(respuestasGuardadas).some(key => 
            key.startsWith(`${i}-`) && respuestasGuardadas[key] !== null && respuestasGuardadas[key] !== undefined && respuestasGuardadas[key] !== ''
        );
        if (tieneRespuesta) {
            respuestasCompletadas++;
        }
    }
    
    // Calificar: cada sección respondida cuenta como correcta
    const porcentaje = totalSecciones > 0 ? (respuestasCompletadas / totalSecciones) * 100 : 0;
    const nota = Math.round(porcentaje / 10); // Convertir a escala 0-10
    
    return {
        nota: nota || 0,
        porcentaje: Math.round(porcentaje) || 0,
        correctas: respuestasCompletadas || 0,
        total: totalSecciones || 0
    };
}

/**
 * Actualizar el contenido del visor sin cerrarlo
 */
function actualizarVisorClaseInteractiva() {
    if (!currentClaseInteractivaViewing) return;

    const clase = currentClaseInteractivaViewing;
    const seccion = clase.secciones[currentSectionIndex];
    const visor = document.getElementById('visorClaseInteractiva');

    if (!visor || !seccion) return;

    // PROCESAR CONTENIDO ANTES DE RENDERIZAR
    const contenidoProcesado = autoFormatContent(seccion.contenido);
    
    // DEBUG: Verificar qué se está procesando
    console.log('=== CONTENIDO PROCESADO (actualizar) ===');
    console.log('Contenido original:', seccion.contenido);
    console.log('Contenido procesado:', contenidoProcesado);
    console.log('¿Tiene HTML?:', contenidoProcesado.includes('<'));

    const totalSecciones = clase.secciones.length;
    const porcentajeSeccion = Math.round(((currentSectionIndex + 1) / totalSecciones) * 100);

    // Actualizar header
    const headerSubtitle = visor.querySelector('div:first-child p');
    if (headerSubtitle) {
        headerSubtitle.textContent = `Lección ${currentSectionIndex + 1} de ${totalSecciones}`;
    }
    
    // Actualizar barra de progreso del header
    const headerProgressBar = visor.querySelector('div:first-child div[style*="background: rgba(255,255,255,0.2)"] > div');
    if (headerProgressBar) {
        headerProgressBar.style.width = `${porcentajeSeccion}%`;
    }

    // Actualizar contenido (las dos páginas del libro)
    const gridContainer = visor.querySelector('div[style*="grid-template-columns: 1fr 1fr"]');
    if (gridContainer) {
        // Animar salida
        gridContainer.style.animation = 'slideOutPages 0.3s ease-out';
        
        setTimeout(() => {
            // PÁGINA IZQUIERDA
            const leftPage = gridContainer.children[0];
            const rightPage = gridContainer.children[1];
            
            if (leftPage) {
                leftPage.innerHTML = `
                    <div style="position: absolute; top: 1rem; right: 1.5rem; color: #9ca3af; font-size: 0.9rem; font-family: 'Arial', sans-serif;">
                        ${currentSectionIndex + 1}
                    </div>
                    
                    <h3 style="color: #92400e; font-size: 1.8rem; margin: 0 0 1.5rem 0; font-weight: bold;">${seccion.titulo}</h3>

                    <div id="contenidoFormateado-actualizar-${currentSectionIndex}" style="color: #4b5563; line-height: 1.9; font-size: 1rem; margin-bottom: 2rem;">
                        <!-- Placeholder para contenido formateado -->
                    </div>

                    ${seccion.imagenDescripcion ? `
                        ${seccion.imagenDescripcion.startsWith('data:image') ? `
                            <!-- Imagen real en base64 -->
                            <img src="${seccion.imagenDescripcion}" alt="Imagen de la sección" style="width: 100%; max-height: 400px; object-fit: cover; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1);">
                        ` : `
                            <!-- Placeholder para descripción de imagen -->
                            <div style="background: linear-gradient(135deg, #f0f0f0, #e8e8e8); padding: 2rem; border-radius: 8px; text-align: center; min-height: 200px; display: flex; align-items: center; justify-content: center; border: 2px dashed #d1d5db;">
                                <div style="color: #9ca3af;">
                                    <i class="fas fa-image" style="font-size: 2.5rem; margin-bottom: 0.5rem; display: block;"></i>
                                    <p style="margin: 0; font-size: 0.9rem; font-family: 'Arial', sans-serif;">${seccion.imagenDescripcion}</p>
                                </div>
                            </div>
                        `}
                    ` : ''}
                `;
                
                // INSERTAR CONTENIDO FORMATEADO DESPUÉS DE QUE EL HTML SE CREE
                const contenidoDiv = leftPage.querySelector(`#contenidoFormateado-actualizar-${currentSectionIndex}`);
                if (contenidoDiv) {
                    contenidoDiv.innerHTML = contenidoProcesado;
                }
            }

            // PÁGINA DERECHA
            if (rightPage) {
                rightPage.innerHTML = `
                    <div style="position: absolute; top: 1rem; right: 1.5rem; color: #9ca3af; font-size: 0.9rem; font-family: 'Arial', sans-serif;">
                        ${currentSectionIndex + 1}
                    </div>

                    ${seccion.actividad ? `
                        <div>
                            <h4 style="color: #1e40af; font-size: 1.3rem; margin: 0 0 1.5rem 0; font-weight: bold;">
                                <i class="fas fa-tasks"></i> ${seccion.actividad.titulo}
                            </h4>
                            <p style="color: #6b7280; font-size: 0.95rem; margin-bottom: 1.5rem; font-family: 'Arial', sans-serif; font-style: italic;">
                                ${seccion.actividad.instruccion || 'Responde las siguientes preguntas:'}
                            </p>
                            <div id="actividadContainer-${currentSectionIndex}" style="max-height: 450px; overflow-y: auto;"></div>
                        </div>
                    ` : `
                        <div style="text-align: center; color: #9ca3af; padding: 3rem 1rem;">
                            <i class="fas fa-check-circle" style="font-size: 2rem; margin-bottom: 1rem; display: block;"></i>
                            <p>No hay actividades en esta sección</p>
                        </div>
                    `}
                `;
            }

            // Animar entrada
            gridContainer.style.animation = 'slideInPages 0.5s ease-out';
            
            // Renderizar actividad si existe
            if (seccion.actividad) {
                renderizarActividad(seccion.actividad, currentSectionIndex);
            }
        }, 300);
    }

    // Actualizar footer - número de página
    const footerDiv = visor.querySelector('div[style*="border-top: 2px solid"]');
    if (footerDiv) {
        // Actualizar número de página
        const pageNum = footerDiv.querySelector('span[style*="color: #6b7280"]');
        if (pageNum) {
            pageNum.textContent = `Página ${currentSectionIndex + 1} de ${totalSecciones}`;
        }
        
        // Actualizar barra de progreso
        const progressBar = footerDiv.querySelector('div[style*="background: #e5e7eb"] > div');
        if (progressBar) {
            progressBar.style.width = `${porcentajeSeccion}%`;
        }
        
        // Actualizar botones
        const buttons = footerDiv.querySelectorAll('button');
        if (buttons.length >= 2) {
            const prevButton = buttons[0];
            const nextButton = buttons[buttons.length - 1];
            
            // Actualizar botón anterior
            prevButton.disabled = currentSectionIndex === 0;
            prevButton.style.opacity = currentSectionIndex === 0 ? '0.5' : '1';
            prevButton.style.cursor = currentSectionIndex === 0 ? 'not-allowed' : 'pointer';
            
            // Actualizar botón siguiente
            nextButton.innerHTML = (currentSectionIndex === totalSecciones - 1 
                ? 'Completar ' 
                : 'Siguiente ') + '<i class="fas fa-chevron-right"></i>';
        }
    }
}

/**
 * Cerrar visor de clase interactiva
 */
function cerrarVisorClaseInteractiva() {
    const visor = document.getElementById('visorClaseInteractiva');
    if (visor) {
        visor.remove();
    }
    currentClaseInteractivaViewing = null;
    currentSectionIndex = 0;
}

/**
 * Inicializar módulos 3 y 4 para mostrar clases interactivas
 */
function initializarModulosInteractivos() {
    // Después de que se cargue el DOM, agregar listeners a módulos 3 y 4
    if (typeof document !== 'undefined') {
        // Función para manejar clic en módulos
        window.handleModuloClick = function(numeroModulo, programa) {
            // Convertir numero a string con formato modX
            const moduloId = 'modulo' + numeroModulo;
            if (numeroModulo >= 3) {
                // Módulos 3 y 4 muestran clases interactivas
                loadClasesInteractivas(moduloId);  // Usar la función nueva que usa clasesInteractivasContainer
            }
        };

        // Buscar y agregar listeners a módulos cuando se carguen dinámicamente
        const observerConfig = { childList: true, subtree: true };
        const observer = new MutationObserver(() => {
            const moduloCards = document.querySelectorAll('.modulo-card.modulo3, .modulo-card.modulo4');
            moduloCards.forEach(card => {
                if (!card.dataset.interactivoListenerAdded) {
                    const programa = card.dataset.programa || 'Panadería y Pastelería'; // Default
                    const numeroModulo = card.classList.contains('modulo3') ? 3 : 4;
                    
                    card.onclick = () => {
                        window.handleModuloClick(numeroModulo, programa);
                    };
                    
                    card.dataset.interactivoListenerAdded = 'true';
                }
            });
        });

        // Observar cambios en el DOM
        const target = document.body || document.documentElement;
        if (target) {
            observer.observe(target, observerConfig);
        }
    }
}

// Inicializar cuando el módulo se carga
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    // Iniciar cuando el DOM esté listo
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

        clasesContainer.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-spinner fa-spin" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">Cargando clases interactivas...</p></div>';

        // Cargar todas las clases interactivas
        const clasesSnapshot = await getDocs(collection(db, 'clasesInteractivas'));
        const clasesDelModulo = [];

        clasesSnapshot.forEach(docSnap => {
            const clase = { id: docSnap.id, ...docSnap.data() };
            // Filtrar por programa y módulo
            if (clase.visible === true && clase.programa === programa && clase.modulo === modulo) {
                clasesDelModulo.push(clase);
            }
        });

        // Renderizar clases interactivas
        if (clasesDelModulo.length === 0) {
            clasesContainer.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-inbox" style="font-size: 3rem; margin-bottom: 1rem; display: block;"></i><p>No hay clases interactivas disponibles para este módulo.</p></div>';
            return;
        }

        const html = clasesDelModulo.map(clase => {
            const totalSecciones = clase.secciones ? clase.secciones.length : 0;
            return `
                <div style="background: white; border: 1px solid #e5e7eb; border-radius: 12px; padding: 1.5rem; margin-bottom: 1rem; box-shadow: 0 1px 3px rgba(0,0,0,0.1); transition: all 0.3s; cursor: pointer;" onclick="iniciarClaseInteractiva('${clase.id}')">
                    <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 1rem;">
                        <div style="flex: 1;">
                            <div style="display: flex; align-items: center; gap: 0.75rem; margin-bottom: 0.5rem;">
                                <i class="fas fa-layer-group" style="color: #f59e0b; font-size: 1.3rem;"></i>
                                <h3 style="margin: 0; color: #1f2937; font-size: 1.3rem;">${clase.titulo}</h3>
                            </div>
                            <p style="margin: 0.5rem 0 0 0; color: #6b7280; font-size: 0.9rem;">
                                <strong>${clase.programa}</strong> • ${clase.modulo}
                            </p>
                            <p style="margin: 0.3rem 0 0 0; color: #9ca3af; font-size: 0.85rem;">
                                ${totalSecciones} secciones • Tema: ${clase.temasBase.substring(0, 50)}...
                            </p>
                        </div>
                        <div style="text-align: center; background: #fef3c7; padding: 1rem; border-radius: 8px;">
                            <div style="font-size: 1.5rem; font-weight: 700; color: #d97706;">
                                <i class="fas fa-play-circle"></i>
                            </div>
                            <div style="font-size: 0.75rem; color: #92400e;">Iniciar</div>
                        </div>
                    </div>

                    <!-- Información de horario -->
                    ${clase.horarios && clase.horarios.length > 0 ? `
                        <div style="margin-bottom: 1rem;">
                            <span style="font-size: 0.8rem; color: #6b7280; font-weight: 600;">HORARIOS:</span>
                            <div style="display: flex; gap: 0.5rem; margin-top: 0.3rem; flex-wrap: wrap;">
                                ${clase.horarios.map(horario => `
                                    <span style="background: #fef3c7; color: #92400e; padding: 0.25rem 0.75rem; border-radius: 6px; font-size: 0.8rem;">${horario}</span>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');

        clasesContainer.innerHTML = html;

    } catch (error) {
        console.error('Error cargando clases interactivas por módulo:', error);
        const clasesContainer = document.getElementById('clasesContainer');
        if (clasesContainer) {
            clasesContainer.innerHTML = '<div style="text-align: center; padding: 2rem; color: #ef4444;"><i class="fas fa-exclamation-circle"></i> Error al cargar las clases.</div>';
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
            console.log('📚 Creando clase interactiva de prueba...');
            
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
            console.log('✅ Clase de prueba creada exitosamente');
            return true;
        } else {
            console.log(`✅ Ya existen ${todosClases.size} clases en Firestore`);
            return false;
        }
    } catch (error) {
        console.error('Error creando clase de prueba:', error);
        return false;
    }
}

/**
 * FUNCIONES INTERACTIVAS PARA NUEVOS TIPOS DE ACTIVIDADES
 */

// Actualizar respuesta en actividad COMPLETAR
function actualizarCompletarClaseRespuesta(seccionIndex, preguntaIndex) {
    if (!currentClaseInteractivaViewing) return;
    
    if (!currentClaseInteractivaViewing.respuestas) {
        currentClaseInteractivaViewing.respuestas = {};
    }
    
    const respuestasArray = [];
    document.querySelectorAll(`[id^="clase-blank-${seccionIndex}-${preguntaIndex}-"]`).forEach(input => {
        respuestasArray.push(input.value);
    });
    
    currentClaseInteractivaViewing.respuestas[`${seccionIndex}-${preguntaIndex}`] = respuestasArray;
    console.log(`Completar sección ${seccionIndex}:`, respuestasArray);
}

// Click en elemento CLASIFICAR
function clickClasificarChip(seccionIndex, element) {
    const texto = element.getAttribute('data-texto');
    const categoria = element.getAttribute('data-categoria');
    const categoriaContainer = document.getElementById(`catitems-${seccionIndex}-${encodeURIComponent(categoria)}`);
    
    if (categoriaContainer && element.parentElement.id === `banco-${seccionIndex}`) {
        const chip = element.cloneNode(true);
        chip.style.cursor = 'default';
        chip.style.opacity = '0.5';
        element.style.opacity = '0.3';
        categoriaContainer.appendChild(chip);
        
        if (!currentClaseInteractivaViewing.respuestas) {
            currentClaseInteractivaViewing.respuestas = {};
        }
        
        if (!currentClaseInteractivaViewing.respuestas[`${seccionIndex}-clasificar`]) {
            currentClaseInteractivaViewing.respuestas[`${seccionIndex}-clasificar`] = [];
        }
        
        currentClaseInteractivaViewing.respuestas[`${seccionIndex}-clasificar`].push({
            texto: texto,
            categoria: categoria
        });
    }
}

// Drag start CLASIFICAR
function dragStartClasificar(event, seccionIndex, texto, categoria) {
    event.dataTransfer.setData('texto', texto);
    event.dataTransfer.setData('categoria', categoria);
    event.dataTransfer.effectAllowed = 'move';
}

// Drop CLASIFICAR
function dropClasificar(event, seccionIndex, categoria) {
    event.preventDefault();
    const texto = event.dataTransfer.getData('texto');
    const categoriaOriginal = event.dataTransfer.getData('categoria');
    
    const catContainer = document.getElementById(`catitems-${seccionIndex}-${encodeURIComponent(categoria)}`);
    const bancoContainer = document.getElementById(`banco-${seccionIndex}`);
    
    if (catContainer) {
        const chipElement = document.getElementById(`chip-${seccionIndex}-${texto.replace(/\s/g, '_')}`);
        if (chipElement) {
            chipElement.style.opacity = '0.5';
            const chip = chipElement.cloneNode(true);
            chip.style.cursor = 'default';
            catContainer.appendChild(chip);
            
            if (!currentClaseInteractivaViewing.respuestas) {
                currentClaseInteractivaViewing.respuestas = {};
            }
            
            if (!currentClaseInteractivaViewing.respuestas[`${seccionIndex}-clasificar`]) {
                currentClaseInteractivaViewing.respuestas[`${seccionIndex}-clasificar`] = [];
            }
            
            currentClaseInteractivaViewing.respuestas[`${seccionIndex}-clasificar`].push({
                texto: texto,
                categoria: categoria
            });
            
            console.log(`Elemento "${texto}" clasificado en "${categoria}"`);
        }
    }
}

// Drag-drop para ORDENAR
let draggedItem = null;
let draggedFromIndex = null;

function dragStartOrdenar(event, seccionIndex, preguntaIndex) {
    draggedItem = event.target.closest('.item-ordenar');
    draggedFromIndex = Array.from(draggedItem.parentNode.querySelectorAll('.item-ordenar')).indexOf(draggedItem);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/html', event.target);
    
    draggedItem.style.opacity = '0.5';
    draggedItem.style.background = '#fef3c7';
}

function dragOverOrdenar(event) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
}

function dropOrdenar(event, seccionIndex, preguntaIndex) {
    event.preventDefault();
    event.stopPropagation();
    
    if (!draggedItem) return;
    
    const dropTarget = event.target.closest('.item-ordenar');
    if (!dropTarget || dropTarget === draggedItem) return;
    
    const allItems = Array.from(draggedItem.parentNode.querySelectorAll('.item-ordenar'));
    const dropIndex = allItems.indexOf(dropTarget);
    
    // Insertar elemento
    if (draggedFromIndex < dropIndex) {
        dropTarget.parentNode.insertBefore(draggedItem, dropTarget.nextSibling);
    } else {
        dropTarget.parentNode.insertBefore(draggedItem, dropTarget);
    }
    
    // Actualizar índices visuales
    Array.from(draggedItem.parentNode.querySelectorAll('.item-ordenar')).forEach((item, idx) => {
        const numeroCirculo = item.querySelector('span[style*="background: #ec4899"]');
        if (numeroCirculo) numeroCirculo.textContent = idx + 1;
    });
    
    guardarOrdenOrdenar(seccionIndex, preguntaIndex);
}

function dragEndOrdenar(event) {
    if (draggedItem) {
        draggedItem.style.opacity = '1';
        draggedItem.style.background = 'white';
    }
    draggedItem = null;
    draggedFromIndex = null;
}

function guardarOrdenOrdenar(seccionIndex, preguntaIndex) {
    if (!currentClaseInteractivaViewing) return;
    
    const clase = currentClaseInteractivaViewing;
    if (!clase.respuestas) {
        clase.respuestas = {};
    }
    
    // Obtener orden actual
    const container = document.getElementById(`ordenar-${seccionIndex}-${preguntaIndex}`);
    if (!container) return;
    
    const ordenActual = Array.from(container.querySelectorAll('.item-ordenar'))
        .map(item => item.getAttribute('data-item'));
    
    const ordenCorrecta = container.getAttribute('data-original-order').split('|');
    
    // Guardar respuesta
    clase.respuestas[`${seccionIndex}-${preguntaIndex}`] = {
        ordenActual: ordenActual,
        ordenCorrecta: ordenCorrecta,
        correcta: JSON.stringify(ordenActual) === JSON.stringify(ordenCorrecta)
    };
    
    // Feedback visual
    if (JSON.stringify(ordenActual) === JSON.stringify(ordenCorrecta)) {
        container.style.borderTop = '3px solid #10b981';
        const parentDiv = container.parentElement;
        let feedbackDiv = parentDiv.querySelector('.feedback-orden');
        if (!feedbackDiv) {
            feedbackDiv = document.createElement('div');
            feedbackDiv.className = 'feedback-orden';
            feedbackDiv.style.cssText = 'margin-top: 1rem; padding: 1rem; background: #ecfdf5; border-left: 4px solid #10b981; border-radius: 4px;';
            container.parentElement.appendChild(feedbackDiv);
        }
        feedbackDiv.innerHTML = '<p style="margin: 0.5rem 0; color: #10b981; font-weight: 600;"><i class="fas fa-check-circle" style="margin-right: 0.5rem;"></i> ¡Excelente! Ordenaste correctamente</p><p style="margin: 0.5rem 0; color: #047857; font-size: 0.9rem;">Orden: ' + ordenCorrecta.join(' → ') + '</p>';
    } else {
        container.style.borderTop = '3px solid #f59e0b';
    }
    
    console.log(`Orden guardado para sección ${seccionIndex}, pregunta ${preguntaIndex}:`, ordenActual);
}

// Actualizar contador de escritura libre
function actualizarContadorEscritura(textarea) {
    const palabras = textarea.value.trim().split(/\s+/).filter(p => p.length > 0).length;
    const idParts = textarea.id.split('-');
    const seccionIndex = idParts[1];
    const preguntaIndex = idParts[2];
    
    const contadorId = `contador-${seccionIndex}-${preguntaIndex}`;
    const contador = document.getElementById(contadorId);
    if (contador) contador.textContent = palabras;
    
    // Guardar respuesta
    if (!currentClaseInteractivaViewing) return;
    if (!currentClaseInteractivaViewing.respuestas) {
        currentClaseInteractivaViewing.respuestas = {};
    }
    
    currentClaseInteractivaViewing.respuestas[`${seccionIndex}-${preguntaIndex}`] = {
        texto: textarea.value,
        palabras: palabras
    };
}

// Actualizar respuesta de escritura libre
function actualizarEscrituraLibre(seccionIndex, preguntaIndex) {
    const textarea = document.getElementById(`escritura-${seccionIndex}-${preguntaIndex}`);
    if (textarea) {
        actualizarContadorEscritura(textarea);
    }
}

// Guardar respuesta múltiple con feedback visual
function guardarRespuestaMultiple(seccionIndex, preguntaIndex, opcionIndex) {
    if (!currentClaseInteractivaViewing) return;
    
    // Guardar respuesta
    if (!currentClaseInteractivaViewing.respuestas) {
        currentClaseInteractivaViewing.respuestas = {};
    }
    
    currentClaseInteractivaViewing.respuestas[`${seccionIndex}-${preguntaIndex}`] = opcionIndex;
    
    // Feedback visual
    const labels = document.querySelectorAll(`[name="pregunta-${seccionIndex}-${preguntaIndex}"]`);
    labels.forEach((label, idx) => {
        const parentLabel = label.closest('label');
        if (idx === opcionIndex) {
            if (parentLabel) {
                parentLabel.style.background = '#ecfdf5';
                parentLabel.style.borderColor = '#10b981';
                parentLabel.style.borderWidth = '2px';
            }
        } else {
            if (parentLabel) {
                parentLabel.style.background = 'white';
                parentLabel.style.borderColor = '#e5e7eb';
                parentLabel.style.borderWidth = '1px';
            }
        }
    });
    
    console.log(`✓ Respuesta guardada - Sección ${seccionIndex}, Pregunta ${preguntaIndex}: Opción ${opcionIndex}`);
}

// Exportar funciones globalmente cuando el módulo se carga
if (typeof window !== 'undefined') {
    window.loadClasesInteractivas = loadClasesInteractivas;
    window.iniciarClaseInteractiva = iniciarClaseInteractiva;
    window.cerrarVisorClaseInteractiva = cerrarVisorClaseInteractiva;
    window.actualizarVisorClaseInteractiva = actualizarVisorClaseInteractiva;
    window.seccionAnterior = seccionAnterior;
    window.seccionSiguiente = seccionSiguiente;
    window.responderVF = responderVF;
    window.seleccionarRespuesta = seleccionarRespuesta;
    window.loadClasesInteractivasPorModulo = loadClasesInteractivasPorModulo;
    window.volverAModulosDesdeInteractivas = volverAModulosDesdeInteractivas;
    window.autoFormatContent = autoFormatContent;
    
    // Funciones para nuevos tipos de actividades
    window.actualizarCompletarClaseRespuesta = actualizarCompletarClaseRespuesta;
    window.clickClasificarChip = clickClasificarChip;
    window.dragStartClasificar = dragStartClasificar;
    window.dropClasificar = dropClasificar;
    window.dragStartOrdenar = dragStartOrdenar;
    window.dragOverOrdenar = dragOverOrdenar;
    window.dropOrdenar = dropOrdenar;
    window.dragEndOrdenar = dragEndOrdenar;
    window.guardarOrdenOrdenar = guardarOrdenOrdenar;
    window.actualizarContadorEscritura = actualizarContadorEscritura;
    window.actualizarEscrituraLibre = actualizarEscrituraLibre;
    window.guardarRespuestaMultiple = guardarRespuestaMultiple;
    window.seleccionarRelacionarClaseIzq = seleccionarRelacionarClaseIzq;
    window.seleccionarRelacionarClaseDer = seleccionarRelacionarClaseDer;
    window.completarClaseInteractiva = completarClaseInteractiva;
    window.calcularNotaClase = calcularNotaClase;
    window.renderizarActividad = renderizarActividad;
}
