/**
 * Módulo de Clases - Charlotte Admin
 * Funciones relacionadas con gestión de clases
 */

window.clasesModule = {
    name: 'clases',
    
    init: function() {
        console.log('Clases module initialized');
        window.generarClaseInteractivaConIA = this.generarClaseInteractivaConIA.bind(this);
        window.mostrarPreviewSecciones = this.mostrarPreviewSecciones.bind(this);
        window.guardarClaseInteractiva = this.guardarClaseInteractiva.bind(this);
    },
    
    // Exponer funciones al ámbito global
    exposeToGlobal: function() {
        if (typeof window.getModuloName !== 'function') {
            window.getModuloName = this.getModuloName;
        }
        if (typeof window.mostrarModoClase !== 'function') {
            window.mostrarModoClase = this.mostrarModoClase;
        }
        // Exponer funciones placeholder
        if (typeof window.marcarComoRevisada !== 'function') {
            window.marcarComoRevisada = this.marcarComoRevisada;
        }
        if (typeof window.descargarEntrega !== 'function') {
            window.descargarEntrega = this.descargarEntrega;
        }
        if (typeof window.contactarEstudiante !== 'function') {
            window.contactarEstudiante = this.contactarEstudiante;
        }
        if (typeof window.marcarRespuestaComoRevisada !== 'function') {
            window.marcarRespuestaComoRevisada = this.marcarRespuestaComoRevisada;
        }
        if (typeof window.descargarRespuestas !== 'function') {
            window.descargarRespuestas = this.descargarRespuestas;
        }
        if (typeof window.contactarEstudianteRespuesta !== 'function') {
            window.contactarEstudianteRespuesta = this.contactarEstudianteRespuesta;
        }
        // Funciones del visor de clases
        if (typeof window.printClaseFromViewer !== 'function') {
            window.printClaseFromViewer = this.printClaseFromViewer;
        }
        if (typeof window.shareClaseFromViewer !== 'function') {
            window.shareClaseFromViewer = this.shareClaseFromViewer;
        }
        if (typeof window.toggleBookmarkFromViewer !== 'function') {
            window.toggleBookmarkFromViewer = this.toggleBookmarkFromViewer;
        }
        if (typeof window.downloadClaseFromViewer !== 'function') {
            window.downloadClaseFromViewer = this.downloadClaseFromViewer;
        }
        // Funciones de Clases desde admin.html
        if (typeof window.loadClasesList !== 'function') {
            window.loadClasesList = this.loadClasesList;
        }
        if (typeof window.loadActividadesList !== 'function') {
            window.loadActividadesList = this.loadActividadesList;
        }
        if (typeof window.filtrarClases !== 'function') {
            window.filtrarClases = this.filtrarClases;
        }
        if (typeof window.limpiarFiltrosClases !== 'function') {
            window.limpiarFiltrosClases = this.limpiarFiltrosClases;
        }
        if (typeof window.renderClasesFiltradasNuevo !== 'function') {
            window.renderClasesFiltradasNuevo = this.renderClasesFiltradasNuevo;
        }
        if (typeof window.mostrarResumenClases !== 'function') {
            window.mostrarResumenClases = this.mostrarResumenClases;
        }
        // Funciones de Clases Interactivas
        if (typeof window.generarClaseInteractivaConIA !== 'function') {
            window.generarClaseInteractivaConIA = this.generarClaseInteractivaConIA.bind(this);
        }
        if (typeof window.mostrarPreviewSecciones !== 'function') {
            window.mostrarPreviewSecciones = this.mostrarPreviewSecciones.bind(this);
        }
        if (typeof window.guardarClaseInteractiva !== 'function') {
            window.guardarClaseInteractiva = this.guardarClaseInteractiva.bind(this);
        }
        if (typeof window.escapeHtml !== 'function') {
            window.escapeHtml = this.escapeHtml;
        }
        console.log('✅ Funciones de Clases expuestas al ámbito global');
    },
    
    // Mostrar modo de clase (manual, IA o interactiva)
    mostrarModoClase: function(modo) {
        const seccionManual = document.getElementById('claseManualSection');
        const seccionIA = document.getElementById('claseIASection');
        const seccionInteractiva = document.getElementById('clasesInteractivas');
        const btnManual = document.getElementById('btnClaseManual');
        const btnIA = document.getElementById('btnClaseIA');
        const btnInteractiva = document.getElementById('btnClaseInteractiva');
        
        if (!seccionManual || !seccionIA) return;

        // Ocultar todas las secciones
        seccionManual.style.display = 'none';
        seccionIA.style.display = 'none';
        if (seccionInteractiva) seccionInteractiva.style.display = 'none';
        
        // Resetear todos los botones
        if (btnManual) {
            btnManual.style.background = 'white';
            btnManual.style.color = '#0a2463';
        }
        if (btnIA) {
            btnIA.style.background = 'white';
            btnIA.style.color = '#10b981';
        }
        if (btnInteractiva) {
            btnInteractiva.style.background = 'white';
            btnInteractiva.style.color = '#f59e0b';
        }

        // Mostrar la sección seleccionada
        if (modo === 'manual') {
            seccionManual.style.display = 'block';
            if (btnManual) {
                btnManual.style.background = '#0a2463';
                btnManual.style.color = 'white';
            }
        } else if (modo === 'ia') {
            seccionIA.style.display = 'block';
            if (btnIA) {
                btnIA.style.background = '#10b981';
                btnIA.style.color = 'white';
            }
        } else if (modo === 'interactiva') {
            if (seccionInteractiva) {
                seccionInteractiva.style.display = 'block';
            }
            if (btnInteractiva) {
                btnInteractiva.style.background = '#f59e0b';
                btnInteractiva.style.color = 'white';
            }
        }
    },
    
    // Obtener nombre del módulo
    getModuloName: function(moduloKey, programa = null) {
        // Si no se especifica programa, intentar obtenerlo del filtro
        if (!programa) {
            const filter = document.getElementById('filterProgramaClases');
            if (filter) {
                programa = filter.value;
            }
        }
        
        const modulos = {
            'Panadería y Pastelería': {
                'modulo1': 'Módulo 1: Panadería',
                'modulo2': 'Módulo 2: Galletaría',
                'modulo3': 'Módulo 3: Pastelería',
                'modulo4': 'Módulo 4: Repostería'
            },
            'Belleza Integral': {
                'modulo1': 'Módulo 1: Diseño de Mirada',
                'modulo2': 'Módulo 2: Maquillaje',
                'modulo3': 'Módulo 3: Estilismo',
                'modulo4': 'Módulo 4: Nails Designer'
            },
            'Asesoría Técnica': {
                'modulo1': 'Módulo 1: Fundamentos',
                'modulo2': 'Módulo 2: Estrategias',
                'modulo3': 'Módulo 3: Gestión',
                'modulo4': 'Módulo 4: Especialización'
            }
        };
        
        const programaModulos = modulos[programa] || modulos['Panadería y Pastelería'];
        return programaModulos[moduloKey] || moduloKey;
    },
    
    // Cargar lista de clases
    loadList: async function(selectedModulo = null) {
        if (typeof loadClasesList === 'function') {
            return await loadClasesList(selectedModulo);
        }
    },
    
    // Ver clase
    view: async function(claseId) {
        if (typeof viewClase === 'function') {
            await viewClase(claseId);
        }
    },
    
    // Editar clase
    edit: async function(claseId) {
        if (typeof editClase === 'function') {
            await editClase(claseId);
        }
    },
    
    // Cancelar edición
    cancelEdit: function() {
        if (typeof cancelClaseEdit === 'function') {
            cancelClaseEdit();
        }
    },
    
    // Preview de clase
    loadPreview: async function(claseId) {
        if (typeof loadClasePreview === 'function') {
            await loadClasePreview(claseId);
        }
    },
    
    // Guardar contenido en chunks
    saveInChunks: async function(claseId, content) {
        if (typeof saveContentInChunks === 'function') {
            await saveContentInChunks(claseId, content);
        }
    },
    
    // Cargar contenido desde chunks
    loadFromChunks: async function(claseId) {
        if (typeof loadContentFromChunks === 'function') {
            return await loadContentFromChunks(claseId);
        }
    },
    
    // ==================== FUNCIONES PLACEHOLDER ====================
    // Estas funciones están migradas desde admin.html
    
    // Placeholder: Marcar entrega como revisada
    marcarComoRevisada: function() {
        if (typeof showToast === 'function') {
            showToast('Función próximamente disponible', 'info');
        } else {
            alert('Función próximamente disponible');
        }
    },
    
    // Placeholder: Descargar entrega
    descargarEntrega: function() {
        if (typeof showToast === 'function') {
            showToast('Función próximamente disponible', 'info');
        } else {
            alert('Función próximamente disponible');
        }
    },
    
    // Placeholder: Contactar estudiante
    contactarEstudiante: function() {
        if (typeof showToast === 'function') {
            showToast('Función próximamente disponible', 'info');
        } else {
            alert('Función próximamente disponible');
        }
    },
    
    // Placeholder: Marcar respuesta como revisada
    marcarRespuestaComoRevisada: function() {
        if (typeof showToast === 'function') {
            showToast('Función próximamente disponible', 'info');
        } else {
            alert('Función próximamente disponible');
        }
    },
    
    // Placeholder: Descargar respuestas
    descargarRespuestas: function() {
        if (typeof showToast === 'function') {
            showToast('Función próximamente disponible', 'info');
        } else {
            alert('Función próximamente disponible');
        }
    },
    
    // Placeholder: Contactar estudiante por respuesta
    contactarEstudianteRespuesta: function() {
        if (typeof showToast === 'function') {
            showToast('Función próximamente disponible', 'info');
        } else {
            alert('Función próximamente disponible');
        }
    },
    
    // Placeholder: Cancelar edición de clase
    cancelClaseEdit: function() {
        // Esta función ya existe en admin.html
        // Se mantiene aquí para referencia
        if (typeof cancelClaseEdit === 'function') {
            cancelClaseEdit();
        }
    },
    
    // Imprimir clase desde el visor
    printClaseFromViewer: function() {
        window.print();
    },
    
    // Compartir clase desde el visor
    shareClaseFromViewer: function() {
        const claseTitle = document.getElementById('clase-viewer-title')?.textContent || 'Clase';
        const url = window.location.href;
        const shareText = `Mira esta clase: "${claseTitle}" en la plataforma ECE CHARLOTTE`;

        if (navigator.share) {
            navigator.share({
                title: claseTitle,
                text: shareText,
                url: url
            });
        } else {
            // Fallback para navegadores que no soportan Web Share API
            const shareUrl = `https://wa.me/?text=${encodeURIComponent(shareText + ' ' + url)}`;
            window.open(shareUrl, '_blank');
        }
    },
    
    // Toggle bookmark desde el visor
    toggleBookmarkFromViewer: function() {
        if (typeof showToast === 'function') {
            showToast('Función no disponible para administradores', 'info');
        } else {
            alert('Función no disponible para administradores');
        }
    },
    
    // Descargar clase desde el visor
    downloadClaseFromViewer: function() {
        const claseTitle = document.getElementById('clase-viewer-title')?.textContent || 'clase';
        const contentElement = document.getElementById('clase-viewer-content');
        
        if (!contentElement) {
            if (typeof showToast === 'function') {
                showToast('No se pudo obtener el contenido', 'error');
            }
            return;
        }
        
        const content = contentElement.innerHTML;
        
        const blob = new Blob([
            `<!DOCTYPE html>
            <html>
            <head>
                <title>${claseTitle}</title>
                <meta charset="UTF-8">
                <style>
                    body { font-family: Arial, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; line-height: 1.6; }
                    h1 { color: #333; border-bottom: 2px solid #667eea; padding-bottom: 10px; }
                    img { max-width: 100%; height: auto; }
                    .video-container { position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; }
                    .video-container iframe { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
                </style>
            </head>
            <body>
                <h1>${claseTitle}</h1>
                ${content}
            </body>
            </html>`
        ], { type: 'text/html' });
        
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${claseTitle.replace(/[^a-z0-9]/gi, '_')}.html`;
        link.click();
        URL.revokeObjectURL(link.href);
    },

    // =================== FUNCIONES PARA CLASES INTERACTIVAS ===================
    
    // Helper para escapar HTML
    escapeHtml: function(text) {
        text = String(text ?? '');
        const map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.replace(/[&<>"']/g, function(m) { return map[m]; });
    },

    // Generar clase interactiva con IA
    generarClaseInteractivaConIA: async function() {
        const titulo = document.getElementById('interactivaTitulo').value.trim();
        const programa = document.getElementById('interactivaPrograma').value;
        const modulo = document.getElementById('interactivaModulo').value;
        const numSecciones = document.getElementById('interactivaSecciones').value;
        const numActividades = document.getElementById('interactivaActividadesPorSeccion').value;
        const temasBase = document.getElementById('interactivaTemasBase').value.trim();
        
        // Obtener sedes seleccionadas
        const sedesCheckboxes = document.querySelectorAll('input[name="interactivaSedes"]:checked');
        const sedes = Array.from(sedesCheckboxes).map(cb => cb.value);
        
        // Obtener horarios seleccionados
        const horariosCheckboxes = document.querySelectorAll('input[name="interactivaHorarios"]:checked');
        const horarios = Array.from(horariosCheckboxes).map(cb => cb.value);
        
        // Obtener tipos de actividades seleccionados
        const actividadesCheckboxes = document.querySelectorAll('input[name="interactivaTiposActividad"]:checked');
        const tiposActividades = Array.from(actividadesCheckboxes).map(cb => cb.value);

        // Validaciones
        if (!titulo) {
            alert('Por favor, ingresa un título para la clase interactiva.');
            return;
        }
        if (!programa || !modulo) {
            alert('Por favor, selecciona el programa y módulo.');
            return;
        }
        if (!temasBase) {
            alert('Por favor, ingresa el tema o contenido base.');
            return;
        }
        if (!numSecciones) {
            alert('Por favor, selecciona la cantidad de secciones.');
            return;
        }
        if (!numActividades) {
            alert('Por favor, selecciona la cantidad de preguntas por sección.');
            return;
        }
        if (sedes.length === 0) {
            alert('Por favor, selecciona al menos una sede.');
            return;
        }
        if (horarios.length === 0) {
            alert('Por favor, selecciona al menos un horario.');
            return;
        }
        if (tiposActividades.length === 0) {
            alert('Por favor, selecciona al menos un tipo de actividad.');
            return;
        }
        if (this.editandoId && !confirm('Se reemplazarán las secciones cargadas en el editor. La clase guardada solo cambiará cuando pulses Guardar. ¿Continuar?')) {
            return;
        }

        // Obtener API key
        const apiKey = await this.getAdminApiKey();
        if (!apiKey || !apiKey.startsWith('sk-or-v1-')) {
            alert('Por favor, ingresa tu API Key de OpenRouter en el campo de arriba.');
            return;
        }

        // Mostrar estado de generación
        const btn = document.getElementById('btnGenerarClaseInteractiva');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generando descripción y secciones interactivas...';
        btn.disabled = true;

        try {
            // PASO 1: Generar descripción
            console.log('Generando descripción automática...');
            const promptDescripcion = `Eres un redactor educativo creativo. Basándote en el siguiente tema/contenido, crea una descripción breve (2-3 oraciones) y atractiva para una clase interactiva. La descripción debe ser motivadora y clara.

Tema: ${titulo}
Contenido: ${temasBase}

Responde SOLO con la descripción, sin comillas, sin explicaciones adicionales.`;

            const { data: dataDesc } = await window.callOpenRouterWithFallback(
                apiKey,
                [
                    {
                        role: 'system',
                        content: 'Eres un redactor educativo. Responde de forma breve, clara y motivadora.'
                    },
                    {
                        role: 'user',
                        content: promptDescripcion
                    }
                ],
                2000,
                0.7
            );

            const descripcion = (dataDesc.choices?.[0]?.message?.content || 'Clase interactiva generada automáticamente').trim();
            document.getElementById('interactivaDescripcion').value = descripcion;
            console.log('Descripción generada:', descripcion);

            // PASO 2: Generar secciones
            // Crear rotación de tipos de actividades
            const tiposRotacion = [];
            for (let i = 0; i < parseInt(numSecciones); i++) {
                tiposRotacion.push(tiposActividades[i % tiposActividades.length]);
            }
            
            console.log('Tipos de actividades en rotación:', tiposRotacion);
            
            // Crear plantillas de ejemplo para cada tipo
            const ejemplos = tiposRotacion.map((tipo, idx) => {
                let ejemplo = '';
                if (tipo === 'verdadero_falso') {
                    ejemplo = '\n      {"pregunta": "Afirmación verdadera", "respuestaCorrecta": true}';
                } else if (tipo === 'multiple') {
                    ejemplo = '\n      {"pregunta": "¿Cuál es...?", "opciones": ["Opción A","Opción B","Opción C","Opción D"], "respuestaCorrecta": 0}';
                } else if (tipo === 'relacionar') {
                    ejemplo = '\n      {"pregunta": "Relaciona los términos", "pares": [{"izquierda": "Término 1", "derecha": "Definición 1"}, {"izquierda": "Término 2", "derecha": "Definición 2"}]}';
                } else if (tipo === 'ordenar') {
                    ejemplo = '\n      {"pregunta": "Ordena los pasos", "items": ["Paso 1", "Paso 2", "Paso 3"]}';
                } else if (tipo === 'completar') {
                    ejemplo = '\n      {"pregunta": "Completa el texto", "texto": "La respuesta es [BLANK] en [BLANK]"}';
                } else if (tipo === 'crucigrama') {
                    ejemplo = '\n      {"pregunta": "Resuelve el crucigrama", "palabras": [{"palabra": "PAN", "pista": "Alimento hecho con harina"}, {"palabra": "MASA", "pista": "Mezcla de ingredientes para hornear"}, {"palabra": "AGUA", "pista": "Líquido usado para hidratar"}]}';
                } else if (tipo === 'clasificar') {
                    ejemplo = '\n      {"pregunta": "Clasifica los elementos", "categorias": ["Categoría 1", "Categoría 2"], "elementos": [{"texto": "Elemento 1", "categoria": "Categoría 1"}, {"texto": "Elemento 2", "categoria": "Categoría 2"}]}';
                } else if (tipo === 'sopa_letras') {
                    ejemplo = '\n      {"pregunta": "Encuentra las palabras", "palabras": ["PALABRA1", "PALABRA2", "PALABRA3"]}';
                } else if (tipo === 'escritura_libre') {
                    ejemplo = '\n      {"pregunta": "Escribe tu respuesta", "rubrica": "Evalúa claridad, precisión y detalle", "longitudMinima": 50}';
                }
                return `Sección ${idx + 1} (tipo: ${tipo}):` + ejemplo;
            }).join('\n');
            
            const prompt = 'GENERARÁS SECCIONES EN JSON. CADA CAMPO "contenido" DEBE CONTENER HTML FORMATEADO CON ETIQUETAS Y ESTILOS INLINE. NUNCA texto plano.' +
                '\n\nFORMATOS HTML OBLIGATORIOS:' +
                '\n1. Definiciones: <h4 color:#92400e>Título</h4><div style="background:#fef3c7;padding:1rem;border-left:4px solid #f59e0b"><strong>Término:</strong> Definición</div>' +
                '\n2. Procesos: <h4 color:#92400e>Titulo</h4><ol style="padding-left:2rem"><li><strong>Paso:</strong> Descripción</li></ol>' +
                '\n3. Características: <h4 color:#92400e>Titulo</h4><ul style="padding-left:2rem"><li><strong>Prop:</strong> Desc</li></ul>' +
                '\n4. Conceptos: <div style="background:#ede9fe;padding:1rem;border:2px solid #7c3aed"><strong color:#6d28d9>🔑Concepto:</strong> Explicación</div>' +
                '\n\nCRÍTICO: Genera SIEMPRE contenido con etiquetas HTML. Si necesitas describir pasos → <ol>. Si propiedades → <ul>. Si es definición → <div amarillo>.' +
                '\n\nCada sección tiene ESTE FORMATO JSON EXACTO:' +
                '\n{' +
                '\n  "numero": 1,' +
                '\n  "titulo": "Título único",' +
                '\n  "contenido": "HTML FORMATEADO CON ETIQUETAS Y ESTILOS (ver ejemplos arriba)",' +
                '\n  "imagenDescripcion": "Descripción de imagen",' +
                '\n  "actividad": {' +
                '\n    "tipo": "TIPO_ESPECIFICO_PARA_ESTA_SECCION",' +
                '\n    "titulo": "Título actividad",' +
                '\n    "instruccion": "Instrucción",' +
                '\n    "preguntas": [' +
                '\n      {...preguntas en formato del tipo...}' +
                '\n    ]' +
                '\n  }' +
                '\n}' +
                '\n\nTIPOS DE ACTIVIDADES PARA CADA SECCIÓN (en orden):' +
                '\n' + tiposRotacion.map((tipo, idx) => `${idx + 1}. ${tipo}`).join('\n') +
                '\n\nEJEMPLOS DE FORMATO PARA CADA TIPO:' +
                '\n' + ejemplos +
                '\n\nDETALLES DE CADA TIPO:' +
                '\n- Verdadero/Falso: {"pregunta": "...", "respuestaCorrecta": true/false}' +
                '\n- Múltiple: {"pregunta": "...", "opciones": [4 strings], "respuestaCorrecta": 0-3}' +
                '\n- Relacionar: {"pregunta": "...", "pares": [{"izquierda": "...", "derecha": "..."}, ...]} (2-4 pares)' +
                '\n- Ordenar: {"pregunta": "...", "items": [items en orden correcto]} (3-5 items)' +
                '\n- Completar: {"pregunta": "...", "texto": "Texto con [BLANK] donde van respuestas"} (2-3 blancos)' +
                '\n- Crucigrama: {"pregunta": "...", "palabras": [{"palabra": "...", "pista": "..."}]} (3-5 palabras distintas conectadas entre sí por letras comunes; no incluyas posiciones ni respuestas en las pistas)' +
                '\n- Clasificar: {"pregunta": "...", "categorias": [strings], "elementos": [{"texto": "...", "categoria": "..."}]} (3-4 categorías, 4-8 elementos)' +
                '\n- Sopa de Letras: {"pregunta": "...", "palabras": [3-5 palabras en MAYÚSCULAS]}' +
                '\n- Escritura Libre: {"pregunta": "...", "rubrica": "Criterios de evaluación", "longitudMinima": 50}' +
                '\n\nGENERA: ' + numSecciones + ' secciones para "' + titulo + '"' +
                '\n\nTEMA: ' + temasBase +
                '\n\nREGLAS CRÍTICAS:' +
                '\n- ALTERNA LOS TIPOS EXACTAMENTE EN ESTE ORDEN: ' + tiposRotacion.join(', ') +
                '\n- ⭐ CADA SECCIÓN DEBE TENER "contenido" EN HTML FORMATEADO (ver ejemplos concretos arriba)' +
                '\n- Elige el formato HTML que mejor se adapte al tema de cada sección' +
                '\n- Para Verdadero/Falso: respuestaCorrecta SOLO true o false' +
                '\n- Para Múltiple: respuestaCorrecta es ÍNDICE (0, 1, 2, 3), opciones siempre array de 4 strings' +
                '\n- Para Relacionar: izquierda y derecha arrays de 2-4 items, respuestaCorrecta array de índices' +
                '\n- Para Ordenar: items array en ORDEN CORRECTO, respuestaCorrecta [0, 1, 2, ...]' +
                '\n- GENERAR EXACTAMENTE ' + numActividades + ' preguntas por sección (no más, no menos)' +
                '\n- Cada sección DEBE tener "titulo" (no puede estar vacío)' +
                '\n\nRESPONDE SOLO JSON ARRAY (sin código markdown).';

            console.log('Enviando solicitud a OpenRouter para generar secciones interactivas...');
            const { data, model } = await window.callOpenRouterWithFallback(
                apiKey,
                [
                    {
                        role: 'system',
                        content: 'Eres un experto en diseño educativo constructivista y comunicación visual. Respondes SOLO en JSON válido. CRÍTICO: 1) CADA SECCIÓN DEBE TENER UN "titulo" (nunca vacío). 2) El campo "contenido" DEBE incluir HTML formateado con <h4>, <div>, <ol>, <ul>, estilos CSS inline, y emojis significativos. 3) Cumple exactamente con el número de preguntas solicitado. 4) ALTERNA los tipos de actividades EXACTAMENTE como se especifica. 5) HTML permitido: SOLO etiquetas de presentación, NUNCA <script> u otras peligrosas.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ],
                6000,
                0.7
            );

            console.log('Modelo usado:', model);
            let generatedText = data.choices?.[0]?.message?.content || '';
            console.log('Respuesta de IA (primeros 500 chars):', generatedText.substring(0, 500));

            // Parsear JSON
            generatedText = generatedText.replace(/\`\`\`json\s*/g, '').replace(/\`\`\`\s*/g, '').trim();
            const jsonMatch = generatedText.match(/\[[\s\S]*\]/);
            if (!jsonMatch) {
                throw new Error('No se encontró JSON válido en la respuesta de IA');
            }

            const secciones = JSON.parse(jsonMatch[0]);
            
            if (!Array.isArray(secciones) || secciones.length === 0) {
                throw new Error('La IA no generó secciones válidas');
            }
            secciones.forEach(seccion => {
                if (typeof seccion.contenido === 'string') {
                    seccion.contenido = this.limpiarContenidoInteractivo(seccion.contenido);
                }
            });

            // Mostrar preview de secciones
            this.mostrarPreviewSecciones(secciones, titulo, programa, modulo, sedes, horarios, temasBase);

        } catch (error) {
            console.error('Error generando clase interactiva:', error);
            alert('Error al generar la clase interactiva: ' + error.message);
        } finally {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    },

    // Mostrar preview de las secciones generadas
    mostrarPreviewSecciones: function(secciones, titulo, programa, modulo, sedes, horarios, temasBase) {
        const previewDiv = document.getElementById('seccionesPreview');
        const containerDiv = document.getElementById('seccionesContainer');
        if (!Array.isArray(secciones) || !secciones.length || secciones.some(s =>
            !s || !s.actividad || !Array.isArray(s.actividad.preguntas))) {
            throw new Error('Las secciones no tienen actividades y preguntas válidas.');
        }
        this.seccionesActuales = secciones;

        // Limpiar
        containerDiv.innerHTML = '';

        // Crear tabs para Vista Previa y Edición
        const tabsDiv = document.createElement('div');
        tabsDiv.style.cssText = 'display: flex; gap: 1rem; margin-bottom: 1.5rem; border-bottom: 2px solid #e5e7eb;';
        tabsDiv.innerHTML = 
            '<button type="button" class="tab-btn active" data-tab="preview" ' +
            'style="padding: 0.75rem 1.5rem; background: none; border: none; border-bottom: 3px solid #f59e0b; cursor: pointer; font-weight: 600; font-size: 1rem; color: #1f2937;">' +
            '<i class="fas fa-eye"></i> Vista previa del contenido' +
            '</button>' +
            '<button type="button" class="tab-btn" data-tab="edit" ' +
            'style="padding: 0.75rem 1.5rem; background: none; border: none; border-bottom: 3px solid transparent; cursor: pointer; font-weight: 600; font-size: 1rem; color: #6b7280;">' +
            '<i class="fas fa-edit"></i> Editar contenido' +
            '</button>';
        containerDiv.appendChild(tabsDiv);

        // TAB 1: Vista Previa Visual
        const previewTabDiv = document.createElement('div');
        previewTabDiv.id = 'preview-tab';
        previewTabDiv.style.cssText = 'display: block;';
        
        const previewHeader = document.createElement('div');
        previewHeader.style.cssText = 'background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: white; padding: 2rem; border-radius: 12px; margin-bottom: 2rem; text-align: center;';
        previewHeader.innerHTML = 
            '<h2 style="margin: 0 0 0.5rem 0; font-size: 2rem;">' + this.escapeHtml(titulo) + '</h2>' +
            '<p style="margin: 0; color: rgba(255,255,255,0.9); font-size: 1rem;"><strong>' + this.escapeHtml(programa) + '</strong> - ' + this.escapeHtml(modulo) + '</p>';
        previewTabDiv.appendChild(previewHeader);

        // Mostrar cada sección como la vería el estudiante
        secciones.forEach((seccion, index) => {
            const seccionPreviewDiv = document.createElement('div');
            seccionPreviewDiv.style.cssText = 'background: white; border: 2px solid #f3f4f6; border-radius: 12px; padding: 2rem; margin-bottom: 2rem; box-shadow: 0 4px 6px rgba(0,0,0,0.1);';
            
            let actividadHTML = '';
            if (seccion.actividad.tipo === 'multiple') {
                actividadHTML = '<div style="background: #f0f9ff; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #3b82f6;"><h5 style="color: #1e40af; margin-top: 0;">📋 ' + this.escapeHtml(seccion.actividad.titulo) + '</h5>';
                if (seccion.actividad.preguntas && seccion.actividad.preguntas.length > 0) {
                    const preg = seccion.actividad.preguntas[0];
                    actividadHTML += '<p style="margin: 0 0 1rem 0; font-weight: 600;">' + this.escapeHtml(preg.pregunta) + '</p>';
                    actividadHTML += '<div style="display: flex; flex-direction: column; gap: 0.5rem;">';
                    if (preg.opciones) {
                        preg.opciones.slice(0, 3).forEach((opt, i) => {
                            actividadHTML += '<label style="display: flex; align-items: center; gap: 0.75rem; cursor: pointer;"><input type="radio" disabled style="cursor: pointer;"> ' + this.escapeHtml(opt) + '</label>';
                        });
                    }
                    actividadHTML += '</div>';
                }
                actividadHTML += '</div>';
            } else if (seccion.actividad.tipo === 'verdadero_falso') {
                actividadHTML = '<div style="background: #fef3c7; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #f59e0b;"><h5 style="color: #92400e; margin-top: 0;">✓/✗ ' + this.escapeHtml(seccion.actividad.titulo) + '</h5>';
                if (seccion.actividad.preguntas && seccion.actividad.preguntas.length > 0) {
                    const preg = seccion.actividad.preguntas[0];
                    actividadHTML += '<p style="margin: 0 0 1rem 0; font-weight: 600;">' + this.escapeHtml(preg.pregunta) + '</p>';
                    actividadHTML += '<div style="display: flex; gap: 1rem;"><button disabled style="padding: 0.5rem 1.5rem; background: #10b981; color: white; border: none; border-radius: 6px; cursor: not-allowed;">Verdadero</button><button disabled style="padding: 0.5rem 1.5rem; background: #ef4444; color: white; border: none; border-radius: 6px; cursor: not-allowed;">Falso</button></div>';
                }
                actividadHTML += '</div>';
            } else {
                actividadHTML = '<div style="background: #dbeafe; padding: 1.5rem; border-radius: 8px; border-left: 4px solid #0ea5e9;"><h5 style="color: #0369a1; margin-top: 0;">🎯 ' + this.escapeHtml(seccion.actividad.titulo) + '</h5><p style="margin: 0; color: #0c4a6e;">Actividad de ' + this.escapeHtml(seccion.actividad.tipo) + '</p></div>';
            }

            seccionPreviewDiv.innerHTML = 
                '<div style="display: flex; align-items: center; gap: 1rem; margin-bottom: 1.5rem; padding-bottom: 1.5rem; border-bottom: 2px solid #f3f4f6;">' +
                '<div style="background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: white; width: 50px; height: 50px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 1.5rem;">' + (index + 1) + '</div>' +
                '<h3 style="margin: 0; color: #1f2937; font-size: 1.5rem;">' + this.escapeHtml(seccion.titulo) + '</h3>' +
                '</div>' +
                '<div style="background: #f9fafb; padding: 1.5rem; border-radius: 8px; margin-bottom: 1.5rem; line-height: 1.6; color: #374151;">' +
                '<div style="margin: 0;">' + this.limpiarContenidoInteractivo(String(seccion.contenido || '')) + '</div>' +
                '</div>' +
                (seccion.imagenDescripcion ? '<div style="background: #e5e7eb; padding: 2rem; border-radius: 8px; margin-bottom: 1.5rem; text-align: center; color: #6b7280;">[Imagen: ' + this.escapeHtml(seccion.imagenDescripcion) + ']</div>' : '') +
                actividadHTML;

            previewTabDiv.appendChild(seccionPreviewDiv);
        });

        containerDiv.appendChild(previewTabDiv);

        // TAB 2: Edición de contenido
        const editTabDiv = document.createElement('div');
        editTabDiv.id = 'edit-tab';
        editTabDiv.style.cssText = 'display: none;';

        secciones.forEach((seccion, index) => {
            const seccionDiv = document.createElement('div');
            seccionDiv.style.cssText = 'background: #f9fafb; padding: 1.5rem; border-radius: 12px; border: 2px solid #e5e7eb; margin-bottom: 1.5rem;';
            
            const selectMultiple = seccion.actividad.tipo === 'multiple' ? ' selected' : '';
            const selectRelacionar = seccion.actividad.tipo === 'relacionar' ? ' selected' : '';
            const selectVF = seccion.actividad.tipo === 'verdadero_falso' ? ' selected' : '';
            const selectOrdenar = seccion.actividad.tipo === 'ordenar' ? ' selected' : '';
            const selectCrucigrama = seccion.actividad.tipo === 'crucigrama' ? ' selected' : '';

            seccionDiv.innerHTML = 
                '<div style="display: flex; align-items: center; gap: 1rem; margin-bottom: 1rem; padding-bottom: 1rem; border-bottom: 2px solid #e5e7eb;">' +
                '<div style="background: #3b82f6; color: white; width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 1.1rem;">' + (index + 1) + '</div>' +
                '<h4 style="margin: 0; color: #1f2937; font-size: 1.3rem; flex: 1;">Sección ' + (index + 1) + ': ' + this.escapeHtml(seccion.titulo) + '</h4>' +
                '</div>' +
                '<div style="background: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">' +
                '<label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: #374151;">Contenido/Teoría:</label>' +
                '<textarea id="seccion-contenido-' + index + '" style="width: 100%; min-height: 100px; padding: 0.75rem; border: 1px solid #d1d5db; border-radius: 6px; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', sans-serif;">' + this.escapeHtml(seccion.contenido) + '</textarea>' +
                '</div>' +
                '<div style="background: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">' +
                '<label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: #374151;">Imagen de la Sección:</label>' +
                '<div style="display: flex; gap: 0.75rem; align-items: flex-start; flex-wrap: wrap; margin-bottom: 0.75rem;">' +
                '  <input type="file" id="seccion-imagen-file-' + index + '" accept="image/*" style="flex: 1; min-width: 200px; padding: 0.75rem; border: 1px solid #d1d5db; border-radius: 6px;">' +
                '  <button type="button" onclick="subirImagenSeccion(' + index + ')" style="padding: 0.75rem 1.5rem; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 600; white-space: nowrap;">' +
                '    <i class="fas fa-cloud-upload-alt"></i> Subir Imagen' +
                '  </button>' +
                '</div>' +
                '<div id="seccion-imagen-preview-' + index + '" style="margin-bottom: 0.75rem;"></div>' +
                '<input type="hidden" id="seccion-imagen-url-' + index + '" value="' + this.escapeHtml(String(seccion.imagenDescripcion || '')) + '">' +
                '<small style="color: #6b7280; display: block;">Sube una imagen JPG, PNG o WebP</small>' +
                '</div>' +
                '<div style="background: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">' +
                '<label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: #374151;">Actividad - Tipo:</label>' +
                '<select id="seccion-actividad-tipo-' + index + '" style="width: 100%; padding: 0.75rem; border: 1px solid #d1d5db; border-radius: 6px;">' +
                '<option value="multiple"' + selectMultiple + '>Selección Múltiple</option>' +
                '<option value="relacionar"' + selectRelacionar + '>Relacionar</option>' +
                '<option value="verdadero_falso"' + selectVF + '>Verdadero/Falso</option>' +
                '<option value="ordenar"' + selectOrdenar + '>Ordenar</option>' +
                '<option value="crucigrama"' + selectCrucigrama + '>Crucigrama</option>' +
                '<option value="completar"' + (seccion.actividad.tipo === 'completar' ? ' selected' : '') + '>Completar</option>' +
                '<option value="clasificar"' + (seccion.actividad.tipo === 'clasificar' ? ' selected' : '') + '>Clasificar</option>' +
                '<option value="sopa_letras"' + (seccion.actividad.tipo === 'sopa_letras' ? ' selected' : '') + '>Sopa de letras</option>' +
                '<option value="escritura_libre"' + (seccion.actividad.tipo === 'escritura_libre' ? ' selected' : '') + '>Escritura libre</option>' +
                '</select>' +
                '</div>' +
                '<div style="background: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">' +
                '<label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: #374151;">Actividad - Título:</label>' +
                '<input type="text" id="seccion-actividad-titulo-' + index + '" value="' + this.escapeHtml(seccion.actividad.titulo) + '" style="width: 100%; padding: 0.75rem; border: 1px solid #d1d5db; border-radius: 6px;">' +
                '</div>' +
                '<div style="background: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">' +
                '<label style="display: block; margin-bottom: 0.5rem; font-weight: 600; color: #374151;">Preguntas JSON (puedes editar):</label>' +
                '<textarea id="seccion-actividad-preguntas-' + index + '" style="width: 100%; min-height: 150px; padding: 0.75rem; border: 1px solid #d1d5db; border-radius: 6px; font-family: monospace; font-size: 0.85rem;">' + this.escapeHtml(JSON.stringify(seccion.actividad.preguntas, null, 2)) + '</textarea>' +
                '<small style="color: #6b7280;">JSON con estructura: pregunta, opciones[], respuestaCorrecta (índice), explicacion</small>' +
                '</div>';

            editTabDiv.appendChild(seccionDiv);
        });

        containerDiv.appendChild(editTabDiv);

        // Botón para guardar (global)
        const buttonDiv = document.createElement('div');
        buttonDiv.style.cssText = 'margin-top: 2rem; display: flex; gap: 1rem; justify-content: center; padding-top: 2rem; border-top: 2px solid #e5e7eb;';
        buttonDiv.innerHTML = 
            '<button type="button" class="guardar-clase-interactiva" ' +
            'style="padding: 1rem 2rem; background: #10b981; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1rem; display: flex; align-items: center; gap: 0.5rem;">' +
            '<i class="fas fa-save"></i> Guardar Clase Interactiva' +
            '</button>' +
            '<button type="button" onclick="cancelarEdicionInteractiva()" ' +
            'style="padding: 1rem 2rem; background: #ef4444; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1rem; display: flex; align-items: center; gap: 0.5rem;">' +
            '<i class="fas fa-times"></i> Cancelar' +
            '</button>';
        buttonDiv.querySelector('.guardar-clase-interactiva').addEventListener('click', async event => {
            const boton = event.currentTarget;
            boton.disabled = true;
            try {
                await this.guardarClaseInteractiva();
            } finally {
                boton.disabled = false;
            }
        });
        containerDiv.appendChild(buttonDiv);

        // Event listeners para tabs
        const tabButtons = tabsDiv.querySelectorAll('.tab-btn');
        tabButtons.forEach(btn => {
            btn.addEventListener('click', function() {
                const tabName = this.getAttribute('data-tab');
                
                // Actualizar botones
                tabButtons.forEach(b => {
                    b.style.borderBottomColor = 'transparent';
                    b.style.color = '#6b7280';
                });
                this.style.borderBottomColor = '#f59e0b';
                this.style.color = '#1f2937';
                
                // Actualizar tabs
                document.getElementById('preview-tab').style.display = tabName === 'preview' ? 'block' : 'none';
                document.getElementById('edit-tab').style.display = tabName === 'edit' ? 'block' : 'none';
            });
        });

        previewDiv.style.display = 'block';
    },

    // Guardar clase interactiva a Firestore
    guardarClaseInteractiva: async function() {
        const metadatos = {
            titulo: document.getElementById('interactivaTitulo').value.trim(),
            programa: document.getElementById('interactivaPrograma').value,
            modulo: document.getElementById('interactivaModulo').value,
            temasBase: document.getElementById('interactivaTemasBase').value.trim(),
            sedes: Array.from(document.querySelectorAll('input[name="interactivaSedes"]:checked'), cb => cb.value),
            horarios: Array.from(document.querySelectorAll('input[name="interactivaHorarios"]:checked'), cb => cb.value)
        };
        if (!metadatos.titulo || !metadatos.programa || !metadatos.modulo || !metadatos.sedes.length || !metadatos.horarios.length) {
            alert('Completa el título, programa, módulo, sedes y horarios antes de guardar.');
            return;
        }
        const descripcion = document.getElementById('interactivaDescripcion').value.trim() || 'Clase interactiva';
        const seccionesContainer = document.getElementById('seccionesContainer');
        const seccionElements = seccionesContainer.querySelectorAll('[id^="seccion-contenido-"]');

        const secciones = [];
        for (const [index] of Array.from(seccionElements).entries()) {
            const contenido = document.getElementById('seccion-contenido-' + index).value;
            const imagenDescripcion = document.getElementById('seccion-imagen-url-' + index).value;
            const actividadTipo = document.getElementById('seccion-actividad-tipo-' + index).value;
            const actividadTitulo = document.getElementById('seccion-actividad-titulo-' + index).value;
            const preguntasJson = document.getElementById('seccion-actividad-preguntas-' + index).value;

            let preguntas;
            try {
                preguntas = JSON.parse(preguntasJson);
            } catch (e) {
                alert('El JSON de preguntas de la sección ' + (index + 1) + ' no es válido.');
                return;
            }
            if (!Array.isArray(preguntas) || !preguntas.length) {
                alert('La sección ' + (index + 1) + ' debe tener una lista de preguntas.');
                return;
            }
            const original = this.seccionesActuales[index];
            
            secciones.push({
                ...original,
                numero: original.numero || index + 1,
                titulo: original.titulo || `Lección ${index + 1}`,
                contenido: contenido === original.contenido ? contenido : this.limpiarContenidoInteractivo(contenido),
                imagenDescripcion,
                actividad: {
                    ...original.actividad,
                    tipo: actividadTipo,
                    titulo: actividadTitulo,
                    preguntas
                }
            });
        }
        if (!secciones.length) {
            alert('Genera o carga las secciones antes de guardar.');
            return;
        }

        try {
            const crucigramas = secciones.filter(seccion => seccion.actividad.tipo === 'crucigrama');
            if (crucigramas.length) {
                const { construirCrucigrama } = await import('../../estudiante/modules/crucigrama.js');
                if (crucigramas.some(seccion => !seccion.actividad.preguntas.length || seccion.actividad.preguntas.some(pregunta => !construirCrucigrama(pregunta)))) {
                    alert('No se puede guardar: hay un crucigrama con palabras o pistas que no forman una cuadrícula válida. Revisa las preguntas de la sección.');
                    return;
                }
            }
            // Generar visiblePara como producto cartesiano de sedes × horarios
            let visiblePara = [];
            if (metadatos.sedes && metadatos.horarios) {
                metadatos.sedes.forEach(sede => {
                    metadatos.horarios.forEach(horario => {
                        visiblePara.push(`${sede}-${horario}`);
                    });
                });
            }
            const original = this.editandoOriginal;
            const mismosValores = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
            if (this.editandoId && original && Array.isArray(original.visiblePara) &&
                mismosValores(metadatos.sedes, original.sedes) && mismosValores(metadatos.horarios, original.horarios)) {
                visiblePara = original.visiblePara;
            }

            const claseInteractiva = {
                titulo: metadatos.titulo || 'Sin título',
                descripcion: descripcion || 'Clase interactiva',
                programa: metadatos.programa || 'Panadería y Pastelería',
                modulo: metadatos.modulo || 'modulo1',
                sedes: Array.isArray(metadatos.sedes) ? metadatos.sedes : [],
                horarios: Array.isArray(metadatos.horarios) ? metadatos.horarios : [],
                visiblePara: Array.isArray(visiblePara) ? visiblePara : [],
                secciones,
                temasBase: metadatos.temasBase || 'Tema general',
                generadaConIA: true,
                estado: 'publicado',
                visible: true,
                fechaCreacion: new Date().toISOString(),
                creadorId: window.auth?.currentUser?.uid || 'unknown'
            };

            // Validar que no hay undefined o valores inválidos
            const validarObjeto = (obj, path = '') => {
                for (const [key, value] of Object.entries(obj)) {
                    const currentPath = `${path}.${key}`;
                    if (value === undefined) {
                        console.warn(`⚠️ Campo undefined encontrado en ${currentPath}, asignando valor por defecto`);
                        obj[key] = '';
                    }
                    if (typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)) {
                        validarObjeto(value, currentPath);
                    }
                    if (Array.isArray(value)) {
                        value.forEach((item, idx) => {
                            if (typeof item === 'object' && item !== null) {
                                validarObjeto(item, `${currentPath}[${idx}]`);
                            }
                        });
                    }
                }
            };

            validarObjeto(claseInteractiva);

            // Guardar a Firestore
            if (window.db && window.addDoc && window.collection) {
                if (this.editandoId) {
                    const { estado, visible, fechaCreacion, creadorId, generadaConIA, ...cambios } = claseInteractiva;
                    await window.updateDoc(window.doc(window.db, 'clasesInteractivas', this.editandoId), cambios);
                    alert('Clase interactiva actualizada.');
                } else {
                    const docRef = await window.addDoc(window.collection(window.db, 'clasesInteractivas'), claseInteractiva);
                    alert('Clase interactiva guardada con ID: ' + docRef.id);
                }
                this.cancelarEdicionInteractiva();
                await window.loadClasesList();
            } else {
                throw new Error('Firestore no está disponible');
            }

        } catch (error) {
            console.error('Error guardando clase interactiva:', error);
            alert('Error al guardar: ' + error.message);
        }
    },

    limpiarContenidoInteractivo: function(contenido) {
        const plantilla = document.createElement('template');
        plantilla.innerHTML = contenido;
        const permitidas = new Set(['P', 'BR', 'DIV', 'SPAN', 'STRONG', 'B', 'EM', 'I', 'H3', 'H4', 'H5', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);
        const limpiar = nodo => {
            for (const hijo of Array.from(nodo.children)) {
                if (!permitidas.has(hijo.tagName)) {
                    hijo.remove();
                } else {
                    Array.from(hijo.attributes).forEach(atributo => hijo.removeAttribute(atributo.name));
                    limpiar(hijo);
                }
            }
        };
        limpiar(plantilla.content);
        return plantilla.innerHTML;
    },

    cancelarEdicionInteractiva: function() {
        this.editandoId = null;
        this.editandoOriginal = null;
        this.seccionesActuales = [];
        document.getElementById('claseInteractivaForm').reset();
        document.getElementById('seccionesPreview').style.display = 'none';
        document.getElementById('seccionesContainer').innerHTML = '';
    },

    editarClaseInteractiva: function(id, clase) {
        this.mostrarPreviewSecciones(clase.secciones, clase.titulo || '', clase.programa || '', clase.modulo || '', clase.sedes || [], clase.horarios || [], clase.temasBase || '');
        this.editandoId = id;
        this.editandoOriginal = clase;
        document.getElementById('interactivaTitulo').value = clase.titulo || '';
        document.getElementById('interactivaPrograma').value = clase.programa || '';
        window.populateModuloSelect('interactivaModulo', 'interactivaPrograma');
        document.getElementById('interactivaModulo').value = clase.modulo || '';
        document.getElementById('interactivaTemasBase').value = clase.temasBase || '';
        document.getElementById('interactivaDescripcion').value = clase.descripcion || '';
        for (const nombre of ['sedes', 'horarios']) {
            const campo = nombre === 'sedes' ? 'interactivaSedes' : 'interactivaHorarios';
            document.querySelectorAll(`input[name="${campo}"]`).forEach(cb => { cb.checked = (clase[nombre] || []).includes(cb.value); });
        }
        document.getElementById('seccionesPreview').scrollIntoView({ behavior: 'smooth' });
    },

    // Helper para obtener API key (reutilizado de admin.html)
    getAdminApiKey: async function() {
        // 1. localStorage
        let apiKey = localStorage.getItem('openrouter_api_key') || '';
        if (apiKey && apiKey.startsWith('sk-or-v1-')) return apiKey;

        // 2. Campo de cuestionarios
        apiKey = document.getElementById('openaiApiKey')?.value?.trim() || '';
        if (apiKey && apiKey.startsWith('sk-or-v1-')) return apiKey;

        // 3. Firebase
        try {
            if (window.db && window.getDoc && window.doc) {
                const configDoc = await window.getDoc(window.doc(window.db, 'config', 'openrouter'));
                const docExists = configDoc && (typeof configDoc.exists === 'function' ? configDoc.exists() : !!configDoc.exists);
                if (docExists) {
                    apiKey = configDoc.data()?.apiKey || '';
                    if (apiKey && apiKey.startsWith('sk-or-v1-')) {
                        localStorage.setItem('openrouter_api_key', apiKey);
                        return apiKey;
                    }
                }
            }
        } catch (e) {
            console.warn('No se pudo obtener API key desde Firebase:', e);
        }

        return '';
    }
};

// ============================================
// FUNCIONES PARA CARGA DE IMÁGENES
// ============================================

/**
 * Subir imagen a base64 y guardar en Firestore
 */
async function subirImagenSeccion(seccionIndex) {
    try {
        const fileInput = document.getElementById(`seccion-imagen-file-${seccionIndex}`);
        if (!fileInput || !fileInput.files || !fileInput.files[0]) {
            alert('Por favor selecciona una imagen');
            return;
        }

        const file = fileInput.files[0];
        
        // Validar tipo de archivo
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            alert('Solo se permiten archivos JPG, PNG o WebP');
            return;
        }

        // Validar tamaño (máximo 1MB)
        if (file.size > 1 * 1024 * 1024) {
            alert('La imagen no puede superar 1MB. Por favor, comprime tu imagen primero.');
            return;
        }

        // Mostrar estado de carga
        const previewDiv = document.getElementById(`seccion-imagen-preview-${seccionIndex}`);
        previewDiv.innerHTML = '<div style="padding: 10px; background: #e0e7ff; color: #4338ca; border-radius: 4px;"><i class="fas fa-spinner fa-spin"></i> Procesando imagen...</div>';

        // Convertir a base64
        const reader = new FileReader();
        reader.onload = async function(e) {
            let base64String = e.target.result;
            
            // Si es muy grande, comprimir usando Canvas
            if (base64String.length > 500000) {
                base64String = await comprimirImagenBase64(base64String, 0.7);
            }
            
            // Guardar en campo hidden
            document.getElementById(`seccion-imagen-url-${seccionIndex}`).value = base64String;

            // Mostrar preview
            const sizeKB = (base64String.length / 1024).toFixed(2);
            previewDiv.innerHTML = `
                <div style="background: #f0fdf4; padding: 10px; border-radius: 4px; border-left: 4px solid #22c55e;">
                    <p style="margin: 0 0 8px 0; color: #166534; font-weight: 600; font-size: 0.9rem;">
                        <i class="fas fa-check-circle"></i> Imagen cargada exitosamente
                    </p>
                    <img src="${base64String}" alt="Preview" style="max-width: 100%; max-height: 200px; border-radius: 4px; margin-bottom: 8px;">
                    <p style="margin: 0; color: #365a40; font-size: 0.8rem;">
                        <strong>Tamaño:</strong> ${sizeKB} KB
                    </p>
                </div>
            `;

            console.log('✅ Imagen procesada:', sizeKB, 'KB');
        };

        reader.onerror = function(error) {
            console.error('Error leyendo archivo:', error);
            previewDiv.innerHTML = `<div style="padding: 10px; background: #fee2e2; color: #991b1b; border-radius: 4px;"><i class="fas fa-exclamation-circle"></i> Error al leer el archivo</div>`;
        };

        reader.readAsDataURL(file);

    } catch (error) {
        console.error('Error procesando imagen:', error);
        const previewDiv = document.getElementById(`seccion-imagen-preview-${seccionIndex}`);
        previewDiv.innerHTML = `<div style="padding: 10px; background: #fee2e2; color: #991b1b; border-radius: 4px;"><i class="fas fa-exclamation-circle"></i> Error: ${error.message}</div>`;
    }
}

/**
 * Comprimir imagen en base64
 */
async function comprimirImagenBase64(base64String, quality = 0.7) {
    return new Promise((resolve, reject) => {
        try {
            const img = new Image();
            img.onload = function() {
                const canvas = document.createElement('canvas');
                const maxWidth = 800;
                const maxHeight = 600;
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > maxWidth) {
                        height = (height * maxWidth) / width;
                        width = maxWidth;
                    }
                } else {
                    if (height > maxHeight) {
                        width = (width * maxHeight) / height;
                        height = maxHeight;
                    }
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                const comprimida = canvas.toDataURL('image/jpeg', quality);
                console.log(`Imagen comprimida de ${base64String.length} a ${comprimida.length} bytes`);
                resolve(comprimida);
            };
            img.onerror = reject;
            img.src = base64String;
        } catch (err) {
            reject(err);
        }
    });
}

// Exportar función globalmente
if (typeof window !== 'undefined') {
    window.subirImagenSeccion = subirImagenSeccion;
    window.cancelarEdicionInteractiva = () => window.clasesModule.cancelarEdicionInteractiva();
}

export default window.clasesModule;
