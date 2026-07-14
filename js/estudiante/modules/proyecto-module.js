import { getDoc, setDoc, deleteDoc, doc } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';

// =================== FUNCIÓN AUXILIAR PARA LLAMADAS A IA ===================
const AI_MODELS_FALLBACK = [
    'google/gemini-2.5-flash',
    'google/gemini-2.0-flash',
    'meta-llama/llama-3.3-70b-instruct:free'
];

async function callAIViaProxy(prompt, model = 'google/gemini-2.5-flash', maxTokens = 600, temperature = 0.7, maxRetries = 2) {
    let apiKey = '';
    if (typeof window.getOpenRouterApiKey === 'function') {
        apiKey = await window.getOpenRouterApiKey();
    } else {
        apiKey = localStorage.getItem('openrouter_api_key') || '';
    }
    if (!apiKey) throw new Error('No se pudo obtener la API key de OpenRouter.');

    const modelsToTry = [model, ...AI_MODELS_FALLBACK.filter(m => m !== model)];
    for (const currentModel of modelsToTry) {
        let retryCount = 0;
        while (retryCount <= maxRetries) {
            try {
                const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                        'HTTP-Referer': window.location.origin,
                        'X-Title': 'Charlotte Educational Platform'
                    },
                    body: JSON.stringify({
                        model: currentModel,
                        messages: [{ role: 'user', content: prompt }],
                        max_tokens: parseInt(maxTokens),
                        temperature: parseFloat(temperature)
                    })
                });
                if (response.ok) {
                    const data = await response.json();
                    const aiResponse = data.choices?.[0]?.message?.content;
                    if (aiResponse) return aiResponse;
                    throw new Error('La IA no generó una respuesta válida');
                }
                if (response.status === 429 && retryCount < maxRetries) {
                    retryCount++;
                    const waitTime = Math.pow(2, retryCount) * 2000;
                    console.log(`⏳ Reintento ${retryCount}/${maxRetries} en ${waitTime/1000}s...`);
                    await new Promise(resolve => setTimeout(resolve, waitTime));
                    continue;
                }
                const errorData = await response.json().catch(() => ({ error: 'Error desconocido' }));
                if (response.status === 404 && /no endpoints found/i.test(errorData.error?.message || '')) break;
                throw new Error(`Error de IA: ${response.status} - ${errorData.error?.message || 'Error'}`);
            } catch (fetchError) {
                if (retryCount < maxRetries && !fetchError.message.includes('Error de IA:')) {
                    retryCount++;
                    await new Promise(resolve => setTimeout(resolve, Math.pow(2, retryCount) * 1000));
                    continue;
                }
                throw fetchError;
            }
        }
    }
    throw new Error(`Se agotaron los reintentos. Modelos probados: ${modelsToTry.join(', ')}`);
}

// =================== FUNCIONES AUXILIARES ===================
function parseProductNames(text) {
    if (!text || typeof text !== 'string') return [];
    const products = [];
    const lines = text.split(/[\n,;]/).map(l => l.trim()).filter(l => l.length > 0);
    for (const line of lines) {
        const cleaned = line.replace(/^[\s\-–—•*]+/, '').replace(/^\(\d+\)\s*/, '').replace(/^(\d+)[\.\)]\s*/, '$1')
            .replace(/\s*\(\$[^)]*\)\s*$/, '').replace(/\s*\$[\d,.]+\s*/g, ' ').replace(/\s*-\s*$/, '').trim();
        if (cleaned.length >= 3 && !products.includes(cleaned)) products.push(cleaned);
        if (products.length >= 4) break;
    }
    if (products.length === 0 && text.trim().length > 0) products.push(text.trim().substring(0, 50));
    return products;
}

function calculateCostFromMaterials(materialesText) {
    if (!materialesText) return 0;
    const matches = materialesText.match(/\$[\d,.]+/g) || [];
    let total = 0;
    matches.forEach(match => {
        const num = parseFloat(match.replace(/[$,]/g, ''));
        if (!isNaN(num)) total += num;
    });
    return total;
}

function buildModule5Fields(productNames) {
    const fields = {
        inversion_inicial: {
            label: "Inversión Inicial Estimada",
            question: "Lista los principales gastos de inversión inicial con montos aproximados",
            validation: (answer) => answer.length >= 40,
            example: (program, ctx) => {
                const name = ctx.businessName || 'tu negocio';
                return `💡 Piensa en equipos, mobiliario, materia prima inicial, acondicionamiento del local y marketing para "${name}". Por ejemplo: "Equipo A: $X, Equipo B: $Y, Insumos: $Z, ..."`;
            }
        }
    };
    const names = productNames.length ? productNames : ['Producto Principal'];
    names.forEach((name, i) => {
        const safeName = name.substring(0, 35);
        fields[`prod_${i}_nombre`] = {
            label: `Producto ${i+1} - Nombre`,
            question: `¿Cuál es el nombre del producto/servicio #${i+1}?`,
            validation: (a) => a.length >= 3,
            example: () => `Ejemplo: "${safeName}"`
        };
        fields[`prod_${i}_proceso`] = {
            label: `Producto ${i+1} - Proceso de Elaboración`,
            question: `Describe paso a paso cómo produces o realizas "${safeName}"`,
            validation: (a) => a.length >= 20,
            example: (program, ctx) => {
                const existing = ctx.products[i]?.proceso || '';
                if (existing) return `💡 Basado en lo que ya me contaste: "${existing}" – ¿quieres ampliarlo o mejorarlo?`;
                return `💡 Ejemplo: "Paso 1: Preparar ingredientes... Paso 2: Mezclar... Paso 3: Cocinar/Hornear... Paso 4: Enfriar... Paso 5: Empaquetar." Adapta los pasos a tu producto.`;
            }
        };
        fields[`prod_${i}_materiales`] = {
            label: `Producto ${i+1} - Materiales e Ingredientes`,
            question: `¿Qué materiales, ingredientes o insumos necesitas para producir una unidad de "${safeName}"? Incluye cantidades y costo aproximado.`,
            validation: (a) => a.length >= 15,
            example: (program, ctx) => {
                const existing = ctx.products[i]?.materiales || '';
                if (existing) return `💡 Basado en lo que ya me contaste: "${existing}" – ¿quieres agregar más detalles o ajustar costos?`;
                return `💡 Ejemplo: "Ingrediente A: cantidad (costo), Ingrediente B: cantidad (costo) ... Total: $X."`;
            }
        };
        fields[`prod_${i}_precio`] = {
            label: `Producto ${i+1} - Precio de Venta`,
            question: `¿A qué precio venderás "${safeName}"?`,
            validation: (a) => a.length >= 5,
            example: (program, ctx) => {
                const existing = ctx.products[i]?.precio || '';
                if (existing) return `💡 Ya mencionaste "$ ${existing}". ¿Quieres revisarlo o mantenerlo?`;
                return `💡 Ejemplo: "$15 por unidad" o "$25 por servicio". Considera tus costos y el mercado.`;
            }
        };
        fields[`prod_${i}_proyeccion`] = {
            label: `Producto ${i+1} - Proyección de Ventas`,
            question: `Estima las ventas de "${safeName}" para los primeros 3 meses`,
            validation: (a) => a.length >= 20,
            example: (program, ctx) => {
                const existing = ctx.products[i]?.proyeccion || '';
                if (existing) return `💡 Basado en lo que ya me dijiste: "${existing}" – ¿quieres ajustar?`;
                return `💡 Ejemplo: "Mes 1: X unidades/semana, Mes 2: Y, Mes 3: Z." Sé realista y considera tu capacidad.`;
            }
        };
    });
    return fields;
}

// =================== ESTRUCTURA DEL PROYECTO CON EJEMPLOS PERSONALIZADOS ===================
// Los ejemplos ahora usan el contexto (ctx) para generar frases con el nombre del negocio y productos
const projectStructure = {
    1: {
        title: "Capítulo 1: Identificación del Negocio",
        fields: {
            nombre_negocio: {
                label: "Nombre del Negocio",
                question: "¿Cuál será el nombre de tu negocio?",
                validation: (a) => a.length >= 3,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'tu negocio';
                    return `💡 Piensa en un nombre que represente la esencia de ${name}. Si ya tienes una idea, escríbela. Si no, sugiere algo como "Artesanías ${name}" o "${name} Delicias" (adaptado a tu rubro).`;
                }
            },
            eslogan: {
                label: "Eslogan",
                question: "¿Cuál será el eslogan de tu negocio?",
                validation: (a) => a.length >= 5,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'tu negocio';
                    return `💡 Para "${name}", un eslogan podría ser algo como "Donde la calidad se encuentra con la pasión" o "Sabores que conquistan". Si ya tienes uno, escríbelo.`;
                }
            },
            descripcion: {
                label: "Descripción del Negocio",
                question: "Describe brevemente qué hace tu negocio y qué lo hace especial",
                validation: (a) => a.length >= 20,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'Mi Negocio';
                    const products = ctx.products.length ? ctx.products.map(p => p.name).join(', ') : 'productos/servicios';
                    return `💡 Ejemplo: "${name} es un negocio dedicado a ofrecer ${products}. Nuestra diferenciación es ... (puedes hablar de calidad, personalización, ingredientes, etc.)"`;
                }
            },
            mision: {
                label: "Misión",
                question: "¿Cuál es la misión de tu negocio?",
                validation: (a) => a.length >= 15,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'nuestro negocio';
                    const prod = ctx.products.length ? ctx.products[0].name : 'productos de calidad';
                    return `💡 Ejemplo: "Nuestra misión en ${name} es ofrecer ${prod} que superen las expectativas de nuestros clientes, mediante ... (calidad, servicio, innovación, etc.)"`;
                }
            },
            vision: {
                label: "Visión",
                question: "¿Cuál es la visión de tu negocio a 2 años?",
                validation: (a) => a.length >= 15,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'nuestro emprendimiento';
                    return `💡 Ejemplo: "Ser el referente en ${name} en nuestra ciudad, ampliando nuestra oferta y llegando a más clientes."`;
                }
            }
        }
    },
    2: {
        title: "Capítulo 2: Análisis de Mercado y Clientes",
        fields: {
            cliente_ideal: {
                label: "Perfil del Cliente Ideal",
                question: "Describe a tu cliente ideal (edad, género, profesión, intereses, etc.)",
                validation: (a) => a.length >= 30,
                example: (program, ctx) => {
                    const prod = ctx.products.length ? ctx.products[0].name : 'servicios';
                    const name = ctx.businessName || 'tu negocio';
                    return `💡 Ejemplo: "Personas de 25 a 50 años que valoran la calidad y buscan ${prod}. Pueden ser profesionales, emprendedores, etc. Interesados en ..." (adaptado a ${name})`;
                }
            },
            competencia: {
                label: "Análisis de Competencia",
                question: "Menciona 2-3 competidores principales y qué hacen mejor/peor que tú",
                validation: (a) => a.length >= 50,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'tu negocio';
                    const products = ctx.products.length ? ctx.products.map(p => p.name).join(', ') : 'tus productos';
                    return `💡 Basado en tu negocio "${name}" y tus productos (${products}), piensa en competidores cercanos y describe: 
1) [Competidor A] – ¿qué hacen bien? ¿qué hacen mal? 
2) [Competidor B] – ¿qué los diferencia? 
3) Tu ventaja frente a ellos.`;
                }
            },
            propuesta_valor: {
                label: "Propuesta Única de Valor",
                question: "¿Qué te diferencia de la competencia? ¿Cuál es tu ventaja única?",
                validation: (a) => a.length >= 20,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'Mi Negocio';
                    const products = ctx.products.length ? ctx.products.map(p => p.name).join(', ') : 'tus productos';
                    return `💡 Ejemplo: "${name} se diferencia por ... (personalización, ingredientes, servicio, etc.)" basado en tus productos (${products}).`;
                }
            }
        }
    },
    3: {
        title: "Capítulo 3: Operaciones y Procesos",
        fields: {
            servicios_principales: {
                label: "Servicios/Productos Principales",
                question: "Lista tus 3-4 servicios o productos principales",
                validation: (a) => {
                    const items = a.split(/[\n,;]/).filter(s => s.trim().length > 0);
                    return items.length >= 2 && a.length >= 20;
                },
                example: (program, ctx) => {
                    // Si ya hay productos definidos, usarlos para construir el ejemplo
                    if (ctx.products && ctx.products.length > 0) {
                        const names = ctx.products.map(p => p.name);
                        const exampleItems = names.map((name, i) => `${i+1}) ${name} – (describe precio y características)`).join('\n');
                        return `💡 Basado en tus respuestas anteriores, ya tienes estos productos: ${names.join(', ')}. Puedes ampliar la descripción de cada uno así:\n${exampleItems}\n4) Servicio adicional (opcional)`;
                    }
                    return `💡 Ejemplo: "1) Producto A (precio aproximado) – descripción. 2) Producto B – descripción. 3) Producto C – descripción."`;
                }
            },
            proceso_estrella: {
                label: "Proceso de tu Servicio/Producto Estrella",
                question: "Describe paso a paso cómo produces o realizas tu servicio/producto principal",
                validation: (a) => a.length >= 50,
                example: (program, ctx) => {
                    const prod = ctx.products.length ? ctx.products[0].name : 'producto estrella';
                    return `💡 Ejemplo para "${prod}":\nPaso 1: ...\nPaso 2: ...\nPaso 3: ...\nPaso 4: ...\nPaso 5: ...`;
                }
            },
            recursos_necesarios: {
                label: "Recursos Necesarios",
                question: "Lista los equipos, insumos y recursos principales que necesitas",
                validation: (a) => a.length >= 30,
                example: (program, ctx) => {
                    const prod = ctx.products.length ? ctx.products.map(p => p.name).join(', ') : 'tus productos';
                    return `💡 Ejemplo para ${prod}:\n- Equipos: ...\n- Insumos: ...\n- Otros: ...`;
                }
            }
        }
    },
    4: {
        title: "Capítulo 4: Plan de Marketing y Ventas",
        fields: {
            canales_venta: {
                label: "Canales de Venta",
                question: "¿Cómo venderás tus productos/servicios? (ej: local físico, redes sociales, etc.)",
                validation: (a) => a.length >= 20,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'Mi Negocio';
                    return `💡 Ejemplo: "${name} venderá a través de:\n- Canal 1\n- Canal 2\n- Canal 3"`;
                }
            },
            estrategia_redes: {
                label: "Estrategia en Redes Sociales",
                question: "Describe tu estrategia de marketing digital (redes sociales, contenido, etc.)",
                validation: (a) => a.length >= 40,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'Mi Negocio';
                    return `💡 Ejemplo: "${name} publicará contenido como: fotos, videos, testimonios, promociones. Usará plataformas como Instagram, Facebook, etc."`;
                }
            },
            campaña_lanzamiento: {
                label: "Campaña de Lanzamiento",
                question: "Describe tu plan para atraer los primeros clientes",
                validation: (a) => a.length >= 30,
                example: (program, ctx) => {
                    const name = ctx.businessName || 'Mi Negocio';
                    return `💡 Ejemplo: "Para el lanzamiento de ${name}, ofreceremos ... (descuentos, degustaciones, sorteos, etc.)"`;
                }
            }
        }
    },
    5: {
        title: "Capítulo 5: Finanzas Básicas",
        fields: {
            inversion_inicial: {
                label: "Inversión Inicial Estimada",
                question: "Lista los principales gastos de inversión inicial con montos aproximados",
                validation: (a) => a.length >= 40,
                example: (program, ctx) => {
                    return `💡 Ejemplo: "Equipo A: $X, Equipo B: $Y, Materia prima: $Z, Marketing: $W, ..."`;
                }
            }
        }
    }
};

// =================== EXPORTACIÓN PRINCIPAL ===================
export function init(db) {
    // Variables de estado
    let projectData = {};
    let projectConversations = [];
    let currentSuggestion = null;
    let userProgram = null;
    let currentField = null;
    let currentModule = 1;
    let awaitingStudentResponse = false;
    let awaitingImprovement = false;
    let awaitingModification = false;

    // ===== CONTEXTO DINÁMICO DEL ESTUDIANTE (ampliado) =====
    function getStudentContext() {
        const context = {
            products: [],
            rawServices: '',
            userName: '',
            program: 'belleza',
            tipoNegocio: 'desconocido',
            descripcion: '',
            businessName: '',
            mision: '',
            vision: '',
            clienteIdeal: '',
            competencia: '',
            propuestaValor: ''
        };

        try {
            const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
            if (currentUser) {
                context.userName = currentUser.displayName || currentUser.name || currentUser.email?.split('@')[0] || 'estudiante';
                const p = (currentUser.programa || '').toLowerCase();
                if (p.includes('panader') || p.includes('pasteler')) context.program = 'panaderia';
                else if (p.includes('bellez') || p.includes('estetic')) context.program = 'belleza';
            }
        } catch (e) { /* ignore */ }

        context.rawServices = projectData[3]?.servicios_principales?.answer || '';
        context.descripcion = projectData[1]?.descripcion?.answer || '';
        context.businessName = projectData[1]?.nombre_negocio?.answer || '';
        context.mision = projectData[1]?.mision?.answer || '';
        context.vision = projectData[1]?.vision?.answer || '';
        context.clienteIdeal = projectData[2]?.cliente_ideal?.answer || '';
        context.competencia = projectData[2]?.competencia?.answer || '';
        context.propuestaValor = projectData[2]?.propuesta_valor?.answer || '';

        const parsed = parseProductNames(context.rawServices);
        if (parsed.length > 0) {
            context.products = parsed.map((name, idx) => {
                const m5 = projectData[5] || {};
                return {
                    name,
                    idx,
                    proceso: m5[`prod_${idx}_proceso`]?.answer || '',
                    materiales: m5[`prod_${idx}_materiales`]?.answer || '',
                    costo: m5[`prod_${idx}_costo`]?.answer || '',
                    precio: m5[`prod_${idx}_precio`]?.answer || '',
                    proyeccion: m5[`prod_${idx}_proyeccion`]?.answer || ''
                };
            });
        }
        return context;
    }

    // ===== FUNCIONES DE GUARDADO Y CARGA =====
    function sanitizeForFirestore(data) {
        if (data === null || data === undefined) return null;
        if (typeof data === 'string' || typeof data === 'number' || typeof data === 'boolean') return data;
        if (data instanceof Date) return data.toISOString();
        if (Array.isArray(data)) return data.map(item => sanitizeForFirestore(item)).filter(item => item !== null);
        if (typeof data === 'object') {
            const sanitized = {};
            for (const [key, value] of Object.entries(data)) {
                const sanitizedValue = sanitizeForFirestore(value);
                if (sanitizedValue !== null && sanitizedValue !== undefined) sanitized[key] = sanitizedValue;
            }
            return sanitized;
        }
        return null;
    }

    async function saveProjectProgress() {
        const user = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!user.email) return;

        const projectKey = `project_${user.email}`;
        const progressData = {
            projectData,
            currentModule,
            currentField,
            awaitingStudentResponse,
            awaitingImprovement,
            awaitingModification,
            currentSuggestion,
            userProgram,
            lastSaved: new Date().toISOString()
        };
        if (projectData.finalDocument) progressData.finalDocument = projectData.finalDocument;

        localStorage.setItem(projectKey, JSON.stringify(progressData));

        if (db && user.email) {
            try {
                const firebaseData = {
                    conversations: sanitizeForFirestore(projectConversations) || [],
                    currentModule,
                    currentField,
                    userProgram,
                    lastUpdated: new Date().toISOString(),
                    userId: user.email,
                    userEmail: user.email,
                    program: user.programa || 'negocios'
                };
                for (let m = 1; m <= 5; m++) {
                    firebaseData[`module_${m}`] = sanitizeForFirestore(projectData[m] || {});
                }
                if (projectData.finalDocument) firebaseData.finalDocument = projectData.finalDocument;
                await setDoc(doc(db, 'projects', user.email), firebaseData);
            } catch (error) {
                console.warn('⚠️ Error guardando en Firebase:', error.message);
            }
        }
        updateProjectSummary();
        updateWizardSteps();
        showMotivationalFeedback();
    }

    function restoreProgressData(progressData) {
        if (progressData.projectData && Object.keys(progressData.projectData).length > 0) projectData = progressData.projectData;
        else if (progressData.data && Object.keys(progressData.data).length > 0) projectData = progressData.data;
        if (progressData.currentModule) currentModule = progressData.currentModule;
        if (progressData.currentField) currentField = progressData.currentField;
        if (progressData.awaitingStudentResponse !== undefined) awaitingStudentResponse = progressData.awaitingStudentResponse;
        if (progressData.awaitingImprovement !== undefined) awaitingImprovement = progressData.awaitingImprovement;
        if (progressData.awaitingModification !== undefined) awaitingModification = progressData.awaitingModification;
        if (progressData.currentSuggestion) currentSuggestion = progressData.currentSuggestion;
        if (progressData.userProgram) userProgram = progressData.userProgram;
        if (progressData.finalDocument) projectData.finalDocument = progressData.finalDocument;
        updateProjectSummary();
        updateWizardSteps();
    }

    async function loadProjectData() {
        const user = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!user.email) {
            currentModule = 1;
            currentField = null;
            return false;
        }
        const projectKey = `project_${user.email}`;
        let localData = null;
        let firebaseData = null;

        function countRealFields(pData) {
            if (!pData || typeof pData !== 'object') return 0;
            let count = 0;
            for (const key of Object.keys(pData)) {
                const mod = pData[key];
                if (mod && typeof mod === 'object' && key !== 'finalDocument') {
                    for (const fieldVal of Object.values(mod)) {
                        if (fieldVal && (fieldVal.approved || (fieldVal.answer && fieldVal.answer.length > 0))) count++;
                    }
                }
            }
            return count;
        }

        const saved = localStorage.getItem(projectKey);
        if (saved) {
            try { localData = JSON.parse(saved); } catch (e) {}
        }

        try {
            const docRef = doc(db, 'projects', user.email);
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                const rawData = docSnap.data();
                let projectContent = {};
                for (let m = 1; m <= 5; m++) {
                    if (rawData[`module_${m}`] && typeof rawData[`module_${m}`] === 'object' && Object.keys(rawData[`module_${m}`]).length > 0) {
                        projectContent[m] = rawData[`module_${m}`];
                    }
                }
                if (Object.keys(projectContent).length === 0 && rawData.data) {
                    for (const key of Object.keys(rawData.data)) {
                        const moduleNum = parseInt(key);
                        if (!isNaN(moduleNum) && moduleNum >= 1 && moduleNum <= 5) projectContent[moduleNum] = rawData.data[key];
                    }
                }
                firebaseData = {
                    projectData: projectContent,
                    currentModule: rawData.currentModule || 1,
                    currentField: rawData.currentField || null,
                    userProgram: rawData.userProgram || null,
                    finalDocument: rawData.finalDocument || null,
                    lastSaved: rawData.lastUpdated
                };
            }
        } catch (error) {
            console.warn('⚠️ Error cargando Firebase:', error.message);
        }

        const localFields = localData ? countRealFields(localData.projectData) : 0;
        const firebaseFields = firebaseData ? countRealFields(firebaseData.projectData) : 0;
        let chosenSource = null;
        if (firebaseFields > 0 && localFields > 0) {
            const fbTime = firebaseData.lastSaved ? new Date(firebaseData.lastSaved).getTime() : 0;
            const localTime = localData.lastSaved ? new Date(localData.lastSaved).getTime() : 0;
            chosenSource = fbTime >= localTime ? firebaseData : localData;
        } else if (firebaseFields > 0) {
            chosenSource = firebaseData;
        } else if (localFields > 0) {
            chosenSource = localData;
        }

        if (chosenSource) {
            restoreProgressData(chosenSource);
            localStorage.setItem(projectKey, JSON.stringify({
                projectData: chosenSource.projectData || {},
                currentModule: chosenSource.currentModule || 1,
                currentField: chosenSource.currentField || null,
                userProgram: chosenSource.userProgram || null,
                finalDocument: chosenSource.finalDocument || null,
                lastSaved: new Date().toISOString()
            }));
            return true;
        }

        currentModule = 1;
        currentField = null;
        return false;
    }

    // ===== FUNCIONES DE UI =====
    function addChatMessage(message, type, messageType) {
        const chat = document.getElementById('projectChat');
        if (!chat) return;
        const messageDiv = document.createElement('div');
        messageDiv.className = `chat-message ${type}`;
        if (type === 'ai') {
            messageDiv.innerHTML = message;
        } else {
            messageDiv.textContent = message;
        }
        chat.appendChild(messageDiv);
        chat.scrollTop = chat.scrollHeight;
        projectConversations.push({ role: type === 'user' ? 'user' : 'assistant', content: message });
    }

    function replaceLastMessage(newMessage, type) {
        const chat = document.getElementById('projectChat');
        const lastMessage = chat?.lastElementChild;
        if (lastMessage) {
            lastMessage.className = `chat-message ${type}`;
            if (type === 'ai') lastMessage.innerHTML = newMessage;
            else lastMessage.textContent = newMessage;
        }
    }

    function showTypingIndicator() {
        const chat = document.getElementById('projectChat');
        if (!chat) return;
        const typingDiv = document.createElement('div');
        typingDiv.className = 'chat-message ai typing';
        typingDiv.id = 'typingIndicator';
        typingDiv.innerHTML = `<div class="typing-dots"><span></span><span></span><span></span></div><small>Charlotte está escribiendo...</small>`;
        chat.appendChild(typingDiv);
        chat.scrollTop = chat.scrollHeight;
    }

    function hideTypingIndicator() {
        const typingDiv = document.getElementById('typingIndicator');
        if (typingDiv) typingDiv.remove();
    }

    function showInputForField() {
        const inputContainer = document.getElementById('projectInputContainer');
        const input = document.getElementById('projectInput');
        if (inputContainer) inputContainer.style.display = 'block';
        if (input) {
            input.focus();
            input.placeholder = 'Escribe tu respuesta aquí...';
        }
        awaitingStudentResponse = true;
        showActionButtons();
    }

    function showActionButtons() {
        // Añadir botones de acción si no existen
        let container = document.getElementById('actionButtonsContainer');
        if (!container) {
            const inputContainer = document.getElementById('projectInputContainer');
            if (!inputContainer) return;
            container = document.createElement('div');
            container.id = 'actionButtonsContainer';
            container.style.cssText = 'display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap;';
            const buttons = [
                { id: 'btnHelp', text: '❓ Ayuda', action: 'ayuda' },
                { id: 'btnSkip', text: '⏭️ Saltar', action: 'saltar' },
                { id: 'btnBack', text: '🔙 Atrás', action: 'atras' }
            ];
            buttons.forEach(b => {
                const btn = document.createElement('button');
                btn.id = b.id;
                btn.textContent = b.text;
                btn.style.cssText = 'padding: 6px 12px; border: none; border-radius: 6px; background: #f0f0f0; cursor: pointer; font-size: 13px;';
                btn.dataset.action = b.action;
                btn.addEventListener('click', () => {
                    document.getElementById('projectInput').value = b.action;
                    sendProjectMessage();
                });
                container.appendChild(btn);
            });
            inputContainer.parentNode.insertBefore(container, inputContainer.nextSibling);
        }
    }

    function hideActionButtons() {
        const container = document.getElementById('actionButtonsContainer');
        if (container) container.remove();
    }

    function updateWizardSteps() {
        const steps = document.querySelectorAll('.wizard-steps .step[data-step]');
        steps.forEach(stepElement => {
            const stepNum = parseInt(stepElement.getAttribute('data-step'));
            const moduleData = projectData[stepNum] || {};
            let moduleFields = projectStructure[stepNum]?.fields || {};
            let fieldKeys = Object.keys(moduleFields);
            let totalFields = fieldKeys.length;
            let completedFields = 0;

            if (stepNum === 5) {
                const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                if (Object.keys(dynamicFields).length > 0) {
                    moduleFields = dynamicFields;
                    fieldKeys = Object.keys(moduleFields);
                    totalFields = fieldKeys.length;
                }
            }

            completedFields = fieldKeys.filter(fk =>
                moduleData[fk] && (moduleData[fk].approved || (moduleData[fk].answer && moduleData[fk].answer.trim().length > 0))
            ).length;

            const isCompleted = completedFields >= totalFields && totalFields > 0;
            const isCurrent = stepNum === currentModule;
            stepElement.classList.remove('active', 'completed', 'hidden');
            if (isCompleted) stepElement.classList.add('completed');
            if (isCurrent) stepElement.classList.add('active');

            const statusElement = stepElement.querySelector('.step-status');
            if (statusElement) {
                statusElement.classList.remove('in-progress', 'completed', 'pending');
                if (isCompleted) {
                    statusElement.innerHTML = '<i class="fas fa-check"></i> Completado';
                    statusElement.classList.add('completed');
                } else if (isCurrent) {
                    statusElement.innerHTML = `<i class="fas fa-play"></i> En progreso (${completedFields}/${totalFields})`;
                    statusElement.classList.add('in-progress');
                } else if (completedFields > 0) {
                    statusElement.innerHTML = `<i class="fas fa-clock"></i> ${completedFields}/${totalFields} campos`;
                    statusElement.classList.add('in-progress');
                } else {
                    statusElement.innerHTML = '<i class="fas fa-circle"></i> Pendiente';
                    statusElement.classList.add('pending');
                }
            }
        });
    }

    function updateProjectSummary() {
        const summary = document.getElementById('projectSummary');
        if (!summary) return;
        let html = '';
        let totalFields = 0;
        let completedFields = 0;

        for (let module = 1; module <= 5; module++) {
            const moduleData = projectData[module] || {};
            let moduleFields = projectStructure[module]?.fields || {};
            let fieldKeys = Object.keys(moduleFields);

            if (module === 5) {
                const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                if (Object.keys(dynamicFields).length > 0) {
                    moduleFields = dynamicFields;
                    fieldKeys = Object.keys(moduleFields);
                }
            }

            const moduleCompleted = fieldKeys.filter(fk =>
                moduleData[fk] && (moduleData[fk].approved || (moduleData[fk].answer && moduleData[fk].answer.trim().length > 0))
            ).length;

            totalFields += fieldKeys.length;
            completedFields += moduleCompleted;

            const isCompleted = moduleCompleted >= fieldKeys.length;
            const isCurrent = module === currentModule;

            html += `
                <div class="summary-step ${isCompleted ? 'completed' : ''} ${isCurrent ? 'current' : ''}">
                    <h4>${projectStructure[module]?.title || `Módulo ${module}`}</h4>
                    <div class="step-progress">
                        ${isCompleted ? '<i class="fas fa-check-circle"></i> Completado' : isCurrent ? '<i class="fas fa-play-circle"></i> En progreso' : '<i class="fas fa-circle"></i> Pendiente'}
                        <span class="step-count">(${moduleCompleted}/${fieldKeys.length})</span>
                    </div>
                </div>
            `;
        }

        const overallProgress = totalFields > 0 ? Math.round((completedFields / totalFields) * 100) : 0;
        html = `
            <div class="overall-progress">
                <h4>Progreso General</h4>
                <div class="progress-bar"><div class="progress-fill" style="width: ${overallProgress}%"></div></div>
                <p>${completedFields} de ${totalFields} campos completados (${overallProgress}%)</p>
            </div>
            ${html}
        `;
        summary.innerHTML = html;

        const completeBtn = document.getElementById('completeProjectBtn');
        if (completeBtn) {
            completeBtn.style.display = (completedFields >= totalFields && totalFields > 0) ? 'inline-block' : 'none';
        }
    }

    function showMotivationalFeedback() {
        // Calcula el progreso y muestra un mensaje motivacional si ha avanzado
        const totalFields = 0;
        let completedFields = 0;
        for (let m = 1; m <= 5; m++) {
            const moduleData = projectData[m] || {};
            let moduleFields = projectStructure[m]?.fields || {};
            if (m === 5) {
                const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
            }
            const keys = Object.keys(moduleFields);
            completedFields += keys.filter(k => moduleData[k] && (moduleData[k].approved || (moduleData[k].answer && moduleData[k].answer.trim().length > 0))).length;
        }
        // Si completó al menos un campo y no hay un mensaje reciente, mostrar aliento
        if (completedFields > 0 && completedFields % 3 === 0) {
            const messages = [
                '¡Vas muy bien! Sigue así.',
                '¡Excelente progreso! Cada paso te acerca a tu meta.',
                '¡Qué buen ritmo! Estás construyendo un proyecto sólido.',
                '¡Increíble! Ya has avanzado bastante.'
            ];
            const idx = Math.floor(Math.random() * messages.length);
            addChatMessage(`🌟 ${messages[idx]}`, 'ai');
        }
    }

    // ===== FLUJO PRINCIPAL DE CONSULTORÍA =====
    function startConsultation() {
        currentModule = 1;
        currentField = null;
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        let programName = 'Belleza Integral';
        if (currentUser?.programa) {
            const p = currentUser.programa.toLowerCase();
            if (p.includes('panader') || p.includes('pasteler')) programName = 'Panadería y Pastelería';
            else if (p.includes('bellez') || p.includes('estetic')) programName = 'Belleza Integral';
        }
        addChatMessage(`¡Hola ${currentUser?.name || 'estudiante'}! Soy Charlotte, tu consultora especializada en emprendimiento para ${programName}. Vamos a crear juntos tu proyecto de negocio paso a paso.`, 'ai');
        setTimeout(() => showNextField(), 1000);
    }

    function showNextField() {
        const module = projectStructure[currentModule];
        if (!module) {
            completeConsultationProject();
            return;
        }

        let moduleFields = module.fields;
        if (currentModule === 5) {
            const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
            const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
            if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
        }

        const moduleData = projectData[currentModule] || {};
        const fields = Object.keys(moduleFields);
        const completedFields = fields.filter(fk =>
            moduleData[fk] && (moduleData[fk].approved || (moduleData[fk].answer && moduleData[fk].answer.trim().length > 0))
        );

        if (completedFields.length >= fields.length) {
            currentModule++;
            currentField = null;
            addChatMessage(`¡Excelente! Has completado el ${module.title}. Pasemos al siguiente módulo.`, 'ai');
            setTimeout(() => showNextField(), 2000);
            return;
        }

        const nextIncomplete = fields.find(fk =>
            !moduleData[fk] || (!moduleData[fk]?.approved && (!moduleData[fk]?.answer || moduleData[fk]?.answer.trim().length === 0))
        );

        if (!nextIncomplete) {
            currentModule++;
            currentField = null;
            addChatMessage(`¡Excelente! Has completado el ${module.title}. Pasemos al siguiente módulo.`, 'ai');
            setTimeout(() => showNextField(), 2000);
            return;
        }

        currentField = nextIncomplete;
        const field = moduleFields[currentField];
        addChatMessage(`${module.title} - ${field.label}`, 'ai');
        addChatMessage(field.question, 'ai');

        // Ejemplo personalizado usando el contexto actualizado
        if (field.example) {
            const context = getStudentContext();
            const program = context.program || 'belleza';
            const example = field.example(program, context);
            if (example) addChatMessage(`💡 ${example}`, 'ai');
        }

        showInputForField();
    }

    // ===== PROCESAMIENTO DE RESPUESTAS =====
    function processStudentResponse(response) {
        if (!currentField || !currentModule) return;

        const module = projectStructure[currentModule];
        let moduleFields = module.fields;
        if (currentModule === 5) {
            const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
            const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
            if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
        }
        const field = moduleFields[currentField];

        if (!field.validation(response)) {
            addChatMessage(`Tu respuesta es muy corta o no cumple con los requisitos. Por favor, proporciona una respuesta más detallada.`, 'ai');
            return;
        }

        if (!projectData[currentModule]) projectData[currentModule] = {};
        projectData[currentModule][currentField] = {
            answer: response,
            approved: true,
            timestamp: new Date().toISOString()
        };

        // Cálculo automático de costos si aplica
        if (currentModule === 5 && currentField?.startsWith('prod_') && currentField.endsWith('_materiales')) {
            const fieldMatch = currentField.match(/^prod_(\d+)_(\w+)$/);
            if (fieldMatch && fieldMatch[2] === 'materiales') {
                const prodIndex = fieldMatch[1];
                const costoField = `prod_${prodIndex}_costo`;
                const costoCalculado = calculateCostFromMaterials(response);
                projectData[currentModule][costoField] = {
                    answer: `Costo calculado automáticamente: $${costoCalculado.toFixed(2)}`,
                    approved: true,
                    calculated: true,
                    timestamp: new Date().toISOString()
                };
            }
        }

        saveProjectProgress();
        hideActionButtons();
        // Análisis con IA (asíncrono)
        analyzeResponseWithAI(response, field).catch(err => {
            console.error('Error en análisis de IA:', err);
            addChatMessage('✅ Tu respuesta ha sido guardada correctamente.', 'ai');
            awaitingImprovement = false;
            currentSuggestion = null;
            setTimeout(() => showNextField(), 1500);
        });
    }

    async function analyzeResponseWithAI(response, field) {
        try {
            showTypingIndicator();
            const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
            let programName = 'Belleza Integral';
            if (currentUser?.programa) {
                const p = currentUser.programa.toLowerCase();
                if (p.includes('panader') || p.includes('pasteler')) programName = 'Panadería y Pastelería';
                else if (p.includes('bellez') || p.includes('estetic')) programName = 'Belleza Integral';
            }

            // Obtener contexto completo del estudiante
            const ctx = getStudentContext();
            const contextoCompleto = `
Información completa del estudiante:
- Nombre: ${ctx.userName}
- Negocio: ${ctx.businessName || 'No definido'}
- Descripción: ${ctx.descripcion || 'No definida'}
- Misión: ${ctx.mision || 'No definida'}
- Visión: ${ctx.vision || 'No definida'}
- Cliente ideal: ${ctx.clienteIdeal || 'No definido'}
- Competencia mencionada: ${ctx.competencia || 'No definida'}
- Propuesta de valor: ${ctx.propuestaValor || 'No definida'}
- Productos: ${ctx.products.length ? ctx.products.map(p => p.name).join(', ') : 'Ninguno aún'}
- Programa: ${programName}
- Campo actual: ${field.label}
- Respuesta original del estudiante: "${response}"

INSTRUCCIONES ESTRICTAS:
- Genera 3 versiones mejoradas de la respuesta original, usando EXCLUSIVAMENTE la información que el estudiante ya ha proporcionado.
- NO inventes nombres de negocios, competidores, productos o datos que el estudiante no haya mencionado.
- Si el estudiante no ha dado algún dato (ej. competidores), sugiérele que piense en los suyos propios, pero no los inventes.
- Cada mejora debe mantener la esencia de la respuesta original, pero pulir la redacción, hacerla más clara y profesional.
- No uses frases genéricas como "Panadería La Familiar" a menos que el estudiante las haya mencionado.
- Adapta las mejoras al contexto del estudiante (su nombre de negocio, sus productos, etc.).

Formato obligatorio (cada línea debe comenzar con "MEJORA " y el número):
MEJORA 1: [texto mejorado]
MEJORA 2: [texto mejorado]
MEJORA 3: [texto mejorado]`;

            const analysis = await callAIViaProxy(contextoCompleto, 'google/gemini-2.5-flash', 900, 0.7);
            if (!analysis) throw new Error('Respuesta vacía de la IA');

            hideTypingIndicator();
            addChatMessage(`💡 ${analysis}`, 'ai');

            const options = extractOptionsFromAnalysis(analysis);
            if (options && options.length > 0) {
                awaitingImprovement = true;
                currentSuggestion = {
                    field: currentField,
                    original: response,
                    analysis: analysis,
                    options: options,
                    type: 'options'
                };
                addChatMessage('📋 He analizado tu respuesta y te ofrezco las siguientes opciones de mejora:', 'ai');
                options.forEach(opt => addChatMessage(`${opt.number}. ${opt.text}`, 'ai'));
                addChatMessage('💡 Para elegir una opción, escribe el número (1, 2 o 3) O escribe "original" para mantener tu respuesta escrita.', 'ai');
                showInputForField();
            } else {
                addChatMessage('✅ ¡Excelente! Tu respuesta ha sido aprobada.', 'ai');
                awaitingImprovement = false;
                currentSuggestion = null;
                awaitingStudentResponse = false;
                setTimeout(() => showNextField(), 1500);
            }
        } catch (error) {
            console.error('❌ Error analizando respuesta:', error);
            hideTypingIndicator();
            addChatMessage(`⚠️ Hubo un error al analizar tu respuesta. Por favor, intenta de nuevo.`, 'ai');
            awaitingStudentResponse = true;
            awaitingImprovement = false;
            currentSuggestion = null;
        }
    }

    function extractOptionsFromAnalysis(analysis) {
        const options = [];
        const lines = analysis.split('\n');
        const regex = /^MEJORA\s+(\d+)\s*:\s*(.+)/i;
        for (const line of lines) {
            const match = line.match(regex);
            if (match) {
                const num = parseInt(match[1]);
                const text = match[2].trim().replace(/[.,;:!?]$/, '');
                options.push({ number: num, text });
            }
        }
        // Si no encuentra con MEJORA, buscar con números solos
        if (options.length === 0) {
            const altRegex = /^(\d+)[\.\)\:]\s*(.+)/;
            for (const line of lines) {
                const match = line.match(altRegex);
                if (match) {
                    const num = parseInt(match[1]);
                    const text = match[2].trim().replace(/[.,;:!?]$/, '');
                    if (num >= 1 && num <= 3) options.push({ number: num, text });
                }
            }
        }
        return options.sort((a, b) => a.number - b.number);
    }

    function saveSelectedOption(selectedValue, choiceType) {
        if (!currentModule || !currentField) return;
        projectData[currentModule][currentField].answer = selectedValue;
        projectData[currentModule][currentField].approved = true;
        projectData[currentModule][currentField].choiceType = choiceType;
        addChatMessage(`✅ ¡Perfecto! He guardado: "${selectedValue}"`, 'ai');
        saveProjectProgress();
        awaitingImprovement = false;
        currentSuggestion = null;
        hideActionButtons();
        setTimeout(() => showNextField(), 2000);
    }

    function completeConsultationProject() {
        addChatMessage('🎉 ¡Felicitaciones! Has completado todos los módulos de tu proyecto.', 'ai');
        addChatMessage('Ahora voy a generar tu documento final completo...', 'ai');

        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        let programName = 'Belleza Integral';
        if (currentUser?.programa) {
            const p = currentUser.programa.toLowerCase();
            if (p.includes('panader') || p.includes('pasteler')) programName = 'Panadería y Pastelería';
            else if (p.includes('bellez') || p.includes('estetic')) programName = 'Belleza Integral';
        }

        let document = `# PROYECTO DE CREACIÓN DE NEGOCIO
## ${projectData[1]?.nombre_negocio?.answer || 'Nombre del Negocio'}

**Presentado por:** ${currentUser?.name || 'Estudiante'}
**Programa:** ${programName}
**Fecha:** ${new Date().toLocaleDateString()}

---

## ÍNDICE
1. Introducción
${Object.keys(projectStructure).map(moduleNum => `${parseInt(moduleNum) + 1}. ${projectStructure[moduleNum].title}`).join('\n')}
${Object.keys(projectStructure).length + 2}. Conclusión

---

## 1. INTRODUCCIÓN
Este documento presenta el plan de negocio completo desarrollado durante el proceso de consultoría interactiva.

`;

        for (const moduleNum of Object.keys(projectStructure)) {
            const module = projectStructure[moduleNum];
            document += `## ${parseInt(moduleNum) + 1}. ${module.title}\n\n`;
            let moduleFields = module.fields;
            if (parseInt(moduleNum) === 5) {
                const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
            }
            for (const fieldKey of Object.keys(moduleFields)) {
                const field = moduleFields[fieldKey];
                const answer = projectData[moduleNum]?.[fieldKey]?.answer;
                if (answer) {
                    document += `**${field.label}:**\n${answer}\n\n`;
                }
            }
        }

        document += `## ${Object.keys(projectStructure).length + 2}. CONCLUSIÓN
Proyecto completado exitosamente con la asesoría de Charlotte.
**Fecha de finalización:** ${new Date().toLocaleDateString()}
**Estado:** Completado ✅
`;

        projectData.finalDocument = document;
        saveProjectProgress();

        addChatMessage('📄 Tu documento final está listo. Escribe "descargar" para descargarlo, "vista previa" para verlo, o "reiniciar" para empezar un nuevo proyecto.', 'ai');
    }

    // ===== MANEJO DE COMANDOS =====
    function handleConsultationCommand(command) {
        if (!command) return;
        const cmd = String(command).trim().toLowerCase();

        // Comandos especiales
        if (cmd === 'ayuda') {
            const module = projectStructure[currentModule];
            let moduleFields = module.fields;
            if (currentModule === 5) {
                const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
            }
            const field = moduleFields[currentField];
            addChatMessage(`📘 **Ayuda para: ${field.label}**\n\n${field.question}\n\n💡 Recuerda: puedes basarte en tu experiencia y en lo que ya has contado sobre tu negocio. Si no sabes, puedes escribir "saltar" y lo dejamos pendiente.`, 'ai');
            return;
        }

        if (cmd === 'saltar') {
            if (currentField && currentModule) {
                const module = projectStructure[currentModule];
                let moduleFields = module.fields;
                if (currentModule === 5) {
                    const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                    const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                    if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
                }
                const field = moduleFields[currentField];
                // Guardar como pendiente (sin aprobar)
                if (!projectData[currentModule]) projectData[currentModule] = {};
                projectData[currentModule][currentField] = {
                    answer: 'Pendiente por responder',
                    approved: false,
                    timestamp: new Date().toISOString()
                };
                addChatMessage(`⏭️ Campo "${field.label}" marcado como pendiente. Puedes volver a editarlo después.`, 'ai');
                saveProjectProgress();
                awaitingStudentResponse = false;
                hideActionButtons();
                setTimeout(() => showNextField(), 1000);
            }
            return;
        }

        if (cmd === 'atras') {
            if (currentModule > 1) {
                // Ir al módulo anterior
                currentModule--;
                currentField = null;
                addChatMessage(`🔙 Volviendo al módulo anterior: ${projectStructure[currentModule]?.title}`, 'ai');
                updateWizardSteps();
                updateProjectSummary();
                setTimeout(() => showNextField(), 1000);
            } else {
                addChatMessage('Ya estás en el primer módulo.', 'ai');
            }
            return;
        }

        // Si está en modo de mejora
        if (awaitingImprovement && currentSuggestion?.type === 'options') {
            const numMatch = cmd.match(/^(\d+)$/);
            if (numMatch) {
                const num = parseInt(numMatch[1]);
                const option = currentSuggestion.options.find(o => o.number === num);
                if (option) {
                    saveSelectedOption(option.text, `opcion_${num}`);
                    return;
                }
            }
            if (cmd === 'original' || cmd === 'continuar') {
                saveSelectedOption(currentSuggestion.original, 'original');
                return;
            }
            addChatMessage('No entendí tu respuesta. Por favor responde con el número: 1, 2 o 3, o escribe "original".', 'ai');
            return;
        }

        // Comandos globales
        if (cmd === 'descargar') {
            downloadFinalDocument();
            return;
        }
        if (cmd === 'vista previa') {
            showDocumentPreview();
            return;
        }
        if (cmd === 'reiniciar') {
            if (confirm('¿Estás seguro de que quieres reiniciar el proyecto? Se perderá todo el progreso.')) {
                resetProject();
            }
            return;
        }

        // Si no se reconoce el comando, mostrar ayuda
        addChatMessage('No entendí tu comando. Puedes usar: "ayuda", "saltar", "atrás", "descargar", "vista previa", "reiniciar".', 'ai');
    }

    function downloadFinalDocument() {
        const doc = projectData.finalDocument;
        if (!doc) {
            addChatMessage('No hay documento final disponible.', 'ai');
            return;
        }
        const blob = new Blob([doc], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'proyecto-negocio.txt';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        addChatMessage('📥 Documento descargado exitosamente.', 'ai');
    }

    function showDocumentPreview() {
        const doc = projectData.finalDocument;
        if (!doc) {
            addChatMessage('No hay documento final disponible.', 'ai');
            return;
        }
        const win = window.open('', '_blank');
        win.document.write(`<html><head><title>Vista Previa - Proyecto de Negocio</title>
            <style>body{font-family:Arial;margin:40px;line-height:1.6}pre{white-space:pre-wrap}</style>
            </head><body><pre>${doc}</pre></body></html>`);
        win.document.close();
    }

    function resetProject() {
        if (!confirm('¿Estás seguro de que quieres reiniciar el proyecto? Se perderán todos los datos.')) return;
        projectData = {};
        projectConversations = [];
        currentModule = 1;
        currentField = null;
        awaitingStudentResponse = false;
        awaitingImprovement = false;
        awaitingModification = false;
        currentSuggestion = null;
        userProgram = null;

        const user = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (user.email) {
            localStorage.removeItem(`project_${user.email}`);
            if (db) {
                deleteDoc(doc(db, 'projects', user.email)).catch(() => {});
            }
        }
        document.getElementById('projectChat').innerHTML = '';
        document.getElementById('projectSummary').innerHTML = '';
        hideActionButtons();
        updateWizardSteps();
        startConsultation();
    }

    // ===== FUNCIÓN DE ENVÍO DE MENSAJES =====
    async function sendProjectMessage() {
        const input = document.getElementById('projectInput');
        const message = input.value.trim();
        if (!message) return;
        input.value = '';

        addChatMessage(message, 'user');

        // Si es un comando, manejarlo primero
        const cmd = message.trim().toLowerCase();
        const specialCommands = ['ayuda', 'saltar', 'atras', 'descargar', 'vista previa', 'reiniciar'];
        if (specialCommands.includes(cmd)) {
            handleConsultationCommand(cmd);
            return;
        }

        // Si estamos esperando respuesta del estudiante
        if (awaitingStudentResponse) {
            if (awaitingModification) {
                // Modificación de respuesta (cuando se elige "modificar")
                if (!currentField || !currentModule) return;
                const module = projectStructure[currentModule];
                let moduleFields = module.fields;
                if (currentModule === 5) {
                    const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                    const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                    if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
                }
                const field = moduleFields[currentField];
                if (!field.validation(message)) {
                    addChatMessage('Tu respuesta modificada aún necesita más detalles. Inténtalo de nuevo.', 'ai');
                    return;
                }
                projectData[currentModule][currentField].answer = message;
                projectData[currentModule][currentField].approved = true;
                addChatMessage('✅ ¡Excelente! Tu respuesta modificada ha sido aprobada.', 'ai');
                awaitingModification = false;
                awaitingImprovement = false;
                currentSuggestion = null;
                saveProjectProgress();
                hideActionButtons();
                setTimeout(() => showNextField(), 2000);
                return;
            }
            // Respuesta normal a un campo
            processStudentResponse(message);
            awaitingStudentResponse = false;
            return;
        }

        // Si está en modo de mejora (selección de opción)
        if (awaitingImprovement) {
            handleConsultationCommand(message);
            return;
        }

        // Si no está en ningún modo, interpretar como comando general
        handleConsultationCommand(message);
    }

    // ===== INICIALIZACIÓN =====
    async function initProjectWizard() {
        await loadApiKeyFromFirebase();
        const hasData = await loadProjectData();
        if (hasData) {
            showProgressSummary();
        } else {
            startConsultation();
        }
    }

    async function loadApiKeyFromFirebase() {
        try {
            if (db && typeof getDoc === 'function') {
                const configDoc = await getDoc(doc(db, 'config', 'openrouter'));
                if (configDoc.exists()) {
                    const key = configDoc.data().apiKey;
                    if (key) {
                        localStorage.setItem('openrouter_api_key', key);
                        if (!window.getOpenRouterApiKey) {
                            window.getOpenRouterApiKey = async () => key;
                        }
                    }
                }
            }
        } catch (e) {
            console.warn('No se pudo cargar API key desde Firebase:', e);
        }
    }

    function showProgressSummary() {
        let totalFields = 0;
        let completedFields = 0;
        for (let m = 1; m <= 5; m++) {
            const moduleData = projectData[m] || {};
            let moduleFields = projectStructure[m]?.fields || {};
            if (m === 5) {
                const parsed = parseProductNames(projectData[3]?.servicios_principales?.answer || '');
                const dynamicFields = parsed.length > 0 ? buildModule5Fields(parsed) : {};
                if (Object.keys(dynamicFields).length > 0) moduleFields = dynamicFields;
            }
            const keys = Object.keys(moduleFields);
            totalFields += keys.length;
            completedFields += keys.filter(k => moduleData[k] && (moduleData[k].approved || (moduleData[k].answer && moduleData[k].answer.trim().length > 0))).length;
        }
        const percent = totalFields > 0 ? Math.round((completedFields / totalFields) * 100) : 0;
        addChatMessage(`📊 Progreso actual: ${completedFields}/${totalFields} campos completados (${percent}%)`, 'ai');
        if (completedFields === totalFields && totalFields > 0) {
            addChatMessage('🎉 ¡Tu proyecto está completo! Puedes descargar tu documento final escribiendo "descargar" o ver una vista previa con "vista previa".', 'ai');
            return;
        }
        addChatMessage('¿Quieres continuar desde donde te quedaste?', 'ai');
        setTimeout(() => showNextField(), 2000);
    }

    // ===== EXPONER FUNCIONES PÚBLICAS =====
    window.sendProjectMessage = sendProjectMessage;
    window.addChatMessage = addChatMessage;
    window.replaceLastMessage = replaceLastMessage;
    window.saveProjectData = (userMsg, aiResp) => {
        projectConversations.push({ role: 'user', content: userMsg });
        projectConversations.push({ role: 'assistant', content: aiResp });
        saveProjectProgress();
    };
    window.updateProjectSummary = updateProjectSummary;
    window.loadProjectData = loadProjectData;
    window.resetProject = resetProject;
    window.goToModule = (moduleNum) => {
        if (moduleNum === 1 || (projectData[moduleNum-1] && Object.keys(projectData[moduleNum-1]).length > 0)) {
            currentModule = moduleNum;
            currentField = null;
            addChatMessage(`Vamos al ${projectStructure[moduleNum]?.title || 'Módulo ' + moduleNum}`, 'ai');
            updateWizardSteps();
            updateProjectSummary();
            setTimeout(() => showNextField(), 1000);
        } else {
            addChatMessage('Para acceder a ese módulo, primero completa el anterior.', 'ai');
        }
    };
    window.saveProjectProgress = saveProjectProgress;
    window.initProjectWizard = initProjectWizard;
    window.previewProjectBook = () => {
        addChatMessage('🔍 Generando vista previa del proyecto...', 'ai');
    };
    window.printProjectBook = () => {
        addChatMessage('🖨️ Preparando impresión...', 'ai');
    };
    window.completeProject = () => {
        addChatMessage('✅ Proyecto completado. Descarga tu documento.', 'ai');
    };

    // Iniciar automáticamente                          
    initProjectWizard();
}