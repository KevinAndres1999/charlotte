import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js';
import { getFirestore, collection, query, where, orderBy, limit, getDocs, doc, getDoc, updateDoc, addDoc, setDoc, deleteDoc, onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';
import { getAuth, onAuthStateChanged, reload, sendEmailVerification } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js';
import { init as initForos } from './modules/foros-module.js';
import { init as initProyecto } from './modules/estudio-proyecto.js';
import { init as initCalculadora } from './modules/calculadora-module.js';
import { init as initVideoconferencia } from './modules/videoconferencia-estudiante.js';
import { renderizarCrucigrama, activarCrucigrama } from './modules/crucigrama.js';
import { generarSopa, lineaSopa, palabraSeleccionada, normalizarPalabraSopa } from './modules/sopa-letras.js';

function normalizeVisibilityValue(value) {
    return (value || '')
        .toString()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

// Puntaje de "completitud" de un documento de usuario para elegir el más completo
// entre documentos duplicados (mismo email, distinto ID).
function scoreUsuario(data) {
    if (!data) return -1;
    let s = 0;
    if (data.sede) s += 2;
    if (data.horario) s += 2;
    if (data.programa) s += 1;
    if (data.name) s += 1;
    return s;
}

// =================== CONFIGURACIÓN ===================
try {
    if (!window.FIREBASE_CONFIG) {
        throw new Error('Firebase config not found');
    }
    
    const firebaseConfig = window.FIREBASE_CONFIG;
    console.log('Initializing Firebase with config:', firebaseConfig);
    
    const app = initializeApp(firebaseConfig);
    const db = getFirestore(app);
    window.db = db;
    const auth = getAuth(app);
    window.auth = auth;
    
    // Asignar funciones globales para compatibilidad
    window.db = db;
    window.getDocs = getDocs;
    window.collection = collection;
    window.query = query;
    window.where = where;
    window.doc = doc;
    window.getDoc = getDoc;
    window.setDoc = setDoc;
    window.updateDoc = updateDoc;
    window.addDoc = addDoc;
    
    // === Inicializar módulos ===
    initForos(db);
    initProyecto(db, auth, onAuthStateChanged, reload, sendEmailVerification);
    initCalculadora('calculadora-container');
    initVideoconferencia(db, auth);

    
    console.log('Firebase initialized successfully');

    // =================== FUNCIÓN HELPER PARA OBTENER API KEY ===================
    // Ahora usa el SDK de Firebase normal ya que las reglas permiten lectura de config
    async function fetchApiKeyFromFirebase() {
        try {
            if (!window.db) {
                console.warn('Firebase no disponible');
                return null;
            }
            
            const configDoc = await window.getDoc(window.doc(window.db, 'config', 'openrouter'));
            console.log('📡 Respuesta de config/openrouter:', configDoc);
            
            if (configDoc && configDoc.exists && configDoc.exists()) {
                const data = configDoc.data();
                console.log('📄 Datos del documento:', data);
                if (data && data.apiKey) {
                    return data.apiKey;
                }
            }
            return null;
        } catch (e) {
            console.error('Error obteniendo API key:', e);
            return null;
        }
    }

    // Cache para la API key
    let cachedApiKey = null;
    let apiKeyCacheTime = 0;
    const API_KEY_CACHE_DURATION = 5 * 60 * 1000; // 5 minutos

    async function getOpenRouterApiKey() {
        const now = Date.now();
        
        // Verificar cache
        if (cachedApiKey && (now - apiKeyCacheTime) < API_KEY_CACHE_DURATION) {
            return cachedApiKey;
        }
        
        // 1. Primero intentar desde cookie
        const cookieMatch = document.cookie.match(/openrouter_api_key=([^;]+)/);
        if (cookieMatch && cookieMatch[1] && !cookieMatch[1].startsWith('sk-or-v1-fake')) {
            cachedApiKey = cookieMatch[1];
            apiKeyCacheTime = now;
            return cachedApiKey;
        }
        // 2. Luego intentar desde localStorage
        const localKey = localStorage.getItem('openrouter_api_key');
        if (localKey && !localKey.startsWith('sk-or-v1-fake')) {
            cachedApiKey = localKey;
            apiKeyCacheTime = now;
            return cachedApiKey;
        }
        // 3. Luego desde window
        if (window.OPENROUTER_API_KEY && !window.OPENROUTER_API_KEY.startsWith('sk-or-v1-fake')) {
            cachedApiKey = window.OPENROUTER_API_KEY;
            apiKeyCacheTime = now;
            return cachedApiKey;
        }
        // 4. Finalmente intentar desde Firebase SDK
        const firebaseKey = await fetchApiKeyFromFirebase();
        if (firebaseKey) {
            cachedApiKey = firebaseKey;
            apiKeyCacheTime = now;
            console.log('✅ API key obtenida desde Firebase');
        }
        return cachedApiKey || '';
    }
    
    // Exponer función globally
    window.getOpenRouterApiKey = getOpenRouterApiKey;

    // =================== SISTEMA DE OPTIMIZACIÓN DE CONSULTAS ===================
    class FirebaseQueryOptimizer {
      constructor() {
        this.cache = new Map();
        this.cacheTimeout = 5 * 60 * 1000; // 5 minutos
      }

      // Método para consultas con cache
      async queryWithCache(collectionName, queryConstraints = [], options = {}) {
        const cacheKey = this.generateCacheKey(collectionName, queryConstraints);
        const cached = this.getFromCache(cacheKey);

        if (cached && !options.forceRefresh) {
          return cached;
        }

        try {
          let queryRef = collection(db, collectionName);

          // Aplicar constraints
          if (queryConstraints.length > 0) {
            queryRef = query(queryRef, ...queryConstraints);
          }

          // Aplicar límite por defecto si no se especifica
          if (!queryConstraints.some(c => c.type === 'limit') && !options.noLimit) {
            queryRef = query(queryRef, limit(50));
          }

          const snapshot = await getDocs(queryRef);
          const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

          // Cachear resultado
          this.setCache(cacheKey, data);

          return data;
        } catch (error) {
          console.error(`Error querying ${collectionName}:`, error);
          return []; // Devolver vacío en lugar de relanzar (evita que falle todo el dashboard)
        }
      }

      // Método para consultas paralelas
      async parallelQueries(queries) {
        const promises = queries.map(({ collection: collectionName, constraints, options }) =>
          this.queryWithCache(collectionName, constraints, options)
        );

        // Promise.allSettled: si una query falla, las demás siguen adelante
        const results = await Promise.allSettled(promises);
        return results.map((r, i) => {
          if (r.status === 'fulfilled') return r.value;
          console.warn(`Query ${queries[i]?.collection} falló:`, r.reason);
          return [];
        });
      }

      // Utilidades de cache
      generateCacheKey(collectionName, constraints) {
        const constraintsStr = constraints.map(c => JSON.stringify(c)).join('|');
        return `${collectionName}:${constraintsStr}`;
      }

      getFromCache(key) {
        const cached = this.cache.get(key);
        if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
          return cached.data;
        }
        this.cache.delete(key);
        return null;
      }

      setCache(key, data) {
        this.cache.set(key, {
          data,
          timestamp: Date.now()
        });
      }

      clearCache() {
        this.cache.clear();
      }
    }

    // Crear instancia global del optimizador
    window.firebaseOptimizer = new FirebaseQueryOptimizer();

    // Función helper para consultas optimizadas
    window.queryOptimized = (collectionName, constraints, options) =>
      window.firebaseOptimizer.queryWithCache(collectionName, constraints, options);

    // Función helper para consultas paralelas
    window.parallelQueries = (queries) =>
      window.firebaseOptimizer.parallelQueries(queries);

    // =================== FIN SISTEMA DE OPTIMIZACIÓN DE CONSULTAS ===================

    // Variable global para el ID de la clase actual en el viewer
    let currentClaseId = null;
    let currentClaseData = null; // Datos completos de la clase abierta (fallback cuando filteredClases está vacío)

// =================== FUNCIONES GLOBALES ===================
// Definidas más abajo en el archivo

// Verificar autenticación al cargar la página
document.addEventListener('DOMContentLoaded', function() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser || currentUser.role !== 'student') {
        window.location.href = 'login.html';
    } else {
        // Usuario válido, cargar datos iniciales
        updateDashboard();
        
        // Inicializar cache de reintentos
        initializeReintentosCache();
        
        // Inicializar sistema de notificaciones después de que Firebase esté listo
        setTimeout(() => {
            if (window.initializeNotifications) {
                window.initializeNotifications();
            }
        }, 1000); // Pequeño delay para asegurar que Firebase esté completamente inicializado
    }

    // Si venimos de enviar un cuestionario y queremos abrir la revisión automáticamente
    try {
        const review = sessionStorage.getItem('reviewAfterRedirect');
        if (review) {
            const info = JSON.parse(review);
            // Limpiar antes de navegar para no repetir
            sessionStorage.removeItem('reviewAfterRedirect');
            // Esperar un pequeño delay para que la UI esté lista
            setTimeout(() => {
                try {
                    if (typeof window.mostrarRespuestasModal === 'function') {
                        window.mostrarRespuestasModal(info.id, info.tipo || 'cuestionario');
                    } else if (typeof window.verRespuestasCuestionario === 'function') {
                        window.verRespuestasCuestionario(info.id, info.tipo || 'cuestionario');
                    }
                } catch (e) {
                    console.error('Error opening review after redirect:', e);
                }
            }, 800);
        }
    } catch (e) {
        console.warn('No se pudo procesar reviewAfterRedirect:', e);
    }
});

// Limpiar historial para evitar volver a login con botón atrás
if (window.history && window.history.pushState) {
    // Reemplazar la entrada actual del historial para que no vuelva a login
    window.history.replaceState({page: 'estudiante', section: 'dashboard'}, 'Dashboard', 'estudiante.html');
}

// Sincronizar dashboard al volver a la pestaña (después de completar quiz/evaluación)
window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible') {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (currentUser && currentUser.role === 'student') {
            updateDashboard();
        }
    }
});

// Interceptar el botón atrás del navegador
window.addEventListener('popstate', function(event) {
    if (event.state && event.state.section) {
        // Si estamos volviendo desde clase-viewer, necesitamos manejar especial
        if (document.querySelector('.section[id="clase-viewer"]').classList.contains('active')) {
            // Ocultar clase-viewer y mostrar la sección anterior
            document.querySelector('.section[id="clase-viewer"]').classList.remove('active');
            document.querySelector('.nav-item[data-section="clase-viewer"]').style.display = 'none';
        }
        
        // Ir a la sección guardada en el estado
        showSectionV2(event.state.section, true);
        
        // Si es la sección de clases o actividades y hay un módulo específico, cargarlo
        if ((event.state.section === 'clases' || event.state.section === 'actividades') && event.state.modulo !== undefined) {
            if (event.state.modulo === null) {
                // Mostrar selector de módulos
                if (event.state.section === 'clases') {
                    window.loadClases();
                } else {
                    window.loadActividades();
                }
            } else {
                // Cargar el módulo específico
                if (event.state.section === 'clases') {
                    window.loadClases(event.state.modulo);
                } else {
                    window.loadActividades(event.state.modulo);
                }
            }
        }
    } else {
        // Si no hay estado, verificar si estamos en clase-viewer
        if (document.querySelector('.section[id="clase-viewer"]').classList.contains('active')) {
            // Volver a la sección de clases
            document.querySelector('.section[id="clase-viewer"]').classList.remove('active');
            document.querySelector('.nav-item[data-section="clase-viewer"]').style.display = 'none';
            showSectionV2('clases', true);
            window.loadClases();
        } else {
            // Por defecto, ir al dashboard
            showSectionV2('dashboard');
        }
    }
});

// Restaurar la sección activa al recargar la página
const savedSection = sessionStorage.getItem('activeSection');
if (savedSection) {
    // Esperar a que el DOM esté listo antes de restaurar la sección
    window.addEventListener('DOMContentLoaded', () => {
        if (savedSection === 'clase-viewer') {
            // Si estábamos en clase-viewer, restaurar la clase específica
            const savedClaseId = sessionStorage.getItem('currentClaseId');
            if (savedClaseId) {
                loadClaseDetail(savedClaseId);
            } else {
                // Si no hay clase guardada, ir a clases
                showSectionV2('clases');
                window.loadClases();
            }
        } else {
            showSectionV2(savedSection);
        }
    });
} else {
    // Si no hay sección guardada, establecer dashboard por defecto
    sessionStorage.setItem('activeSection', 'dashboard');
}

// Función para volver desde el viewer de clase
function volverDesdeClaseViewer() {
    // Ocultar clase-viewer
    document.querySelector('.section[id="clase-viewer"]').classList.remove('active');
    document.querySelector('.nav-item[data-section="clase-viewer"]').style.display = 'none';
    
    // Determinar a qué sección volver (clases por defecto)
    const sectionToReturn = sessionStorage.getItem('activeSection') || 'clases';
    
    showSectionV2(sectionToReturn);
}

window.volverDesdeClaseViewer = volverDesdeClaseViewer;
function getVideoId(url) {
    const match = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
    return match ? match[1] : null;
}

function loadStudentInfo() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) return;

    // Cargar API key de OpenRouter de forma segura
    if (typeof loadOpenRouterKey === 'function') {
        loadOpenRouterKey();
    }

    const userNameEl = document.getElementById('userName');
    const studentNameEl = document.getElementById('studentName');
    const programBadgeEl = document.getElementById('programBadge');
    const userEmailEl = document.getElementById('userEmail');
    const userProgramEl = document.getElementById('userProgram');
    const userSedeEl = document.getElementById('userSede');
    const welcomeNameEl = document.getElementById('welcomeName');
    
    const safeName = currentUser.name || currentUser.nombre || ('Estudiante ' + (currentUser.email ? currentUser.email.split('@')[0] : ''));
    if (userNameEl) userNameEl.textContent = safeName;
    if (studentNameEl) studentNameEl.textContent = safeName;
    if (programBadgeEl) programBadgeEl.textContent = currentUser.programa;
    if (userEmailEl) userEmailEl.textContent = currentUser.email;
    if (userProgramEl) userProgramEl.textContent = currentUser.programa;
    if (userSedeEl) userSedeEl.textContent = currentUser.sede;
    if (welcomeNameEl) welcomeNameEl.textContent = safeName;
}

function filterByUserAccess(items, reintentosDisponibles = []) {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) {
        console.log('❌ filterByUserAccess: No hay usuario logueado');
        return [];
    }

    console.log('🔍 filterByUserAccess: Usuario actual:', currentUser);
    console.log('🔍 filterByUserAccess: Items totales:', items.length);
    console.log('🎯 Reintentos disponibles:', reintentosDisponibles.length);

    const filtered = items.filter(item => {
        console.log('🔍 Evaluando item:', item.id, item.titulo || item.nombre);

        // PRIMERO: Verificar si hay reintento concedido para este item (caso especial)
        const reintentoValido = reintentosDisponibles.find(reintento => {
            const esParaEsteItem = reintento.evaluacionId === item.id || reintento.cuestionarioId === item.id;
            if (!esParaEsteItem) return false;
            
            // Verificar si el reintento tiene fecha de expiración
            if (reintento.fechaExpiracion) {
                const ahora = new Date();
                const fechaExpiracion = new Date(reintento.fechaExpiracion);
                if (ahora > fechaExpiracion) {
                    console.log('⏰ Reintento expirado:', reintento.fechaExpiracion);
                    return false;
                }
            }
            
            // Verificar si tiene días de validez desde la creación
            if (reintento.diasValidez && reintento.fechaCreacion) {
                const fechaCreacion = new Date(reintento.fechaCreacion);
                const ahora = new Date();
                const diasTranscurridos = Math.floor((ahora - fechaCreacion) / (1000 * 60 * 60 * 24));
                if (diasTranscurridos > reintento.diasValidez) {
                    console.log('⏰ Reintento expirado por días de validez:', reintento.diasValidez, 'días transcurridos:', diasTranscurridos);
                    return false;
                }
            }
            
            return true;
        });
        
        if (reintentoValido) {
            console.log('🎯 Item aprobado por reintento concedido (caso especial)');
            return true;
        }

        // SEGUNDO: Aplicar restricciones normales si no hay reintento
        // Filtrar por programa
        const itemPrograma = normalizeVisibilityValue(item.programa);
        const userPrograma = normalizeVisibilityValue(currentUser.programa);
        console.log('🔍 Programa - Item:', itemPrograma, 'Usuario:', userPrograma);

        if (!itemPrograma || itemPrograma !== userPrograma) {
            console.log('❌ Rechazado por programa diferente');
            return false;
        }

        // Filtrar por visiblePara (control granular del admin: "Sede-Horario")
        if (item.visiblePara && Array.isArray(item.visiblePara) && item.visiblePara.length > 0) {
            const userSede = normalizeVisibilityValue(currentUser.sede);
            const userHorario = normalizeVisibilityValue(currentUser.horario);
            const visibleParaNormalizado = item.visiblePara.map(normalizeVisibilityValue);
            const claveCompleta = userSede && userHorario ? `${userSede}-${userHorario}` : '';
            const coincideCompleto = claveCompleta ? visibleParaNormalizado.includes(claveCompleta) : false;
            const coincidePorSede = userSede ? visibleParaNormalizado.some(valor => valor.startsWith(`${userSede}-`)) : false;

            console.log('🔍 visiblePara:', item.visiblePara, '| Clave usuario:', claveCompleta || '(sin horario)');
            if (!coincideCompleto && !(coincidePorSede && !userHorario)) {
                console.log('❌ Rechazado por visiblePara');
                return false;
            }
        }
        // Compatibilidad con sistema anterior (sedes y horarios separados, sin visiblePara)
        else {
            console.log('🔍 Usando sistema anterior (sedes/horarios separados)');

            // Filtrar por sede: si la clase tiene sedes definidas, el estudiante debe tener una que coincida
            if (item.sedes && Array.isArray(item.sedes) && item.sedes.length > 0) {
                const userSede = normalizeVisibilityValue(currentUser.sede);
                const sedesNormalizadas = item.sedes.map(normalizeVisibilityValue);
                console.log('🔍 Sedes del item:', item.sedes, 'Sede usuario:', userSede || '(sin sede)');
                if (!userSede || !sedesNormalizadas.includes(userSede)) {
                    console.log('❌ Rechazado por sede no incluida');
                    return false;
                }
            }

            // Filtrar por horario: si la clase tiene horarios definidos, el estudiante debe tener uno que coincida
            if (item.horarios && Array.isArray(item.horarios) && item.horarios.length > 0) {
                const userHorario = normalizeVisibilityValue(currentUser.horario);
                const horariosNormalizados = item.horarios.map(normalizeVisibilityValue);
                console.log('🔍 Horarios del item:', item.horarios, 'Horario usuario:', userHorario || '(sin horario)');
                if (userHorario && !horariosNormalizados.includes(userHorario)) {
                    console.log('❌ Rechazado por horario no incluido');
                    return false;
                }
            }
        }

        // Filtrar por fechas de disponibilidad
        const now = new Date();
        if (item.fechaInicio && new Date(item.fechaInicio) > now) {
            console.log('❌ Rechazado por fecha de inicio futura');
            return false;
        }
        if (item.fechaFin && new Date(item.fechaFin) < now) {
            console.log('❌ Rechazado por fecha de fin pasada');
            return false;
        }

        console.log('✅ Item aprobado por restricciones normales');
        return true;
    });

    console.log('📊 Resultado filtrado:', filtered.length, 'de', items.length);

    return filtered;
}
window.filtrarClasesPorAcceso = filterByUserAccess;

async function loadDashboardStats() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) return;

    try {
        // === BLOQUE 3: ACTUALIZAR BADGE DE NOTIFICACIONES ===
        const noLeidas = await contarNotificacionesNoLeidas();
        const badgeEl = document.getElementById('notificationBadge');
        if (badgeEl) {
            badgeEl.textContent = noLeidas > 0 ? noLeidas : '0';
            badgeEl.style.display = noLeidas > 0 ? 'flex' : 'flex';
            badgeEl.style.background = noLeidas > 0 ? '#ef4444' : 'transparent';
        }
        
        if (!currentUser.programa) {
            // Si no tiene programa asignado, mostrar 0
            const elements = ['totalClases', 'totalVideos', 'totalActividades', 'totalMateriales', 'totalCuestionarios', 'totalEvaluaciones',
                            'progressClasesPercent', 'progressVideosPercent', 'progressActividadesPercent', 'progressMaterialesPercent', 'progressCuestionariosPercent', 'progressEvaluacionesPercent',
                            'progressClasesText', 'progressVideosText', 'progressActividadesText', 'progressMaterialesText', 'progressCuestionariosText', 'progressEvaluacionesText'];
            elements.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.textContent = id.startsWith('progress') && id.endsWith('Percent') ? '0%' : (id.startsWith('progress') && id.endsWith('Text') ? 'No hay contenido disponible' : '0');
            });
            return;
        }

        // Obtener completados desde localStorage (usando el sistema existente)
        function isCompleted(type, id) {
            const suffix = type === 'video' ? 'watched' : 'completed';
            const key = type === 'actividad' ? actividadStorageKey(id, suffix) : `${type}-${id}-${suffix}`;
            return localStorage.getItem(key) === 'true';
        }

        // Función helper para filtrar items por sede, horario y visibilidad
        function shouldIncludeItem(itemData, type = 'general') {
            // 1. Verificar visibilidad (aplica a clases, videos, actividades)
            if (itemData.visible === false) {
                return false;
            }
            
            // 2. Verificar estado de publicación (solo para clases)
            // Acepta: 'publicada', 'publicado', o vacío (clases creadas antes del campo)
            if (type === 'clase') {
                const estado = normalizeVisibilityValue(itemData.estado);
                if (estado && estado !== 'publicada' && estado !== 'publicado') {
                    return false;
                }
            }
            
            // 3. Verificar fechas de publicación (si existen)
            const ahora = Date.now();
            if (itemData.fechaPublicacion) {
                const fechaPublicacion = itemData.fechaPublicacion;
                if (ahora < fechaPublicacion) {
                    return false; // No ha llegado la fecha de publicación
                }
            }
            
            if (itemData.fechaFinalizacion) {
                const fechaFinalizacion = itemData.fechaFinalizacion;
                if (ahora > fechaFinalizacion) {
                    return false; // Ha pasado la fecha de finalización
                }
            }
            
            // 4. Verificar visiblePara (control granular del admin: "Sede-Horario")
            if (itemData.visiblePara && Array.isArray(itemData.visiblePara) && itemData.visiblePara.length > 0) {
                const userSede = normalizeVisibilityValue(currentUser.sede);
                const userHorario = normalizeVisibilityValue(currentUser.horario);
                const visibleParaNormalizado = itemData.visiblePara.map(normalizeVisibilityValue);
                const claveCompleta = userSede && userHorario ? `${userSede}-${userHorario}` : '';
                const coincideCompleto = claveCompleta ? visibleParaNormalizado.includes(claveCompleta) : false;
                const coincidePorSede = userSede ? visibleParaNormalizado.some(valor => valor.startsWith(`${userSede}-`)) : false;
                if (!coincideCompleto && !(coincidePorSede && !userHorario)) return false;
            }
            // Compatibilidad: sin visiblePara, usar sedes/horarios separados
            else {
                // 4b. Verificar sede
                if (itemData.sedes && Array.isArray(itemData.sedes) && itemData.sedes.length > 0) {
                    const userSede = normalizeVisibilityValue(currentUser.sede);
                    const sedesNormalizadas = itemData.sedes.map(normalizeVisibilityValue);
                    if (!userSede || !sedesNormalizadas.includes(userSede)) return false;
                }
                // 5b. Verificar horario
                if (itemData.horarios && Array.isArray(itemData.horarios) && itemData.horarios.length > 0) {
                    const userHorario = normalizeVisibilityValue(currentUser.horario);
                    const horariosNormalizados = itemData.horarios.map(normalizeVisibilityValue);
                    if (userHorario && !horariosNormalizados.includes(userHorario)) return false;
                }
            }

            return true;
        }

        // Función helper para actualizar progreso
        function updateProgress(type, total, completed, totalEl, percentEl, textEl, fillEl) {
            if (totalEl) totalEl.textContent = total;
            const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
            if (percentEl) percentEl.textContent = `${percent}%`;
            if (textEl) textEl.textContent = total > 0 ? `Hay ${total} ${type.toLowerCase()}, has completado ${completed}` : `No hay ${type.toLowerCase()} disponibles`;

            // Actualizar círculo de progreso
            const circumference = 2 * Math.PI * 30; // r=30
            const dashArray = `${(completed / Math.max(total, 1)) * circumference}, ${circumference}`;
            if (fillEl) fillEl.style.strokeDasharray = dashArray;
        }

        // ===== CONSULTAS OPTIMIZADAS EN PARALELO =====
        const queries = [
            {
                collection: 'classes',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            },
            {
                collection: 'content',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            },
            {
                collection: 'activities',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            },
            {
                collection: 'materials',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            },
            {
                collection: 'cuestionarios',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            },
            {
                collection: 'evaluaciones',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            },
            {
                collection: 'actividades_interactivas',
                constraints: [where('programa', '==', currentUser.programa)],
                options: { noLimit: false }
            }
        ];

        // Ejecutar todas las consultas en paralelo
        let clasesData = [], videosData = [], actividadesData = [], materialesData = [], cuestionariosData = [], evaluacionesData = [], actividadesIAData = [];
        try {
            [clasesData, videosData, actividadesData, materialesData, cuestionariosData, evaluacionesData, actividadesIAData] =
                await window.parallelQueries(queries);
        } catch (error) {
            console.warn('Error loading dashboard stats, using cached/empty data:', error);
            // Usar datos vacíos si falla la conexión
        }

        // Consultar Firestore para obtener IDs de contenido completado
        let completedCuestionarioIds = new Set();
        let completedEvaluacionIds = new Set();
        let completedActividadIds = new Set();
        let completedActividadIAIds = new Set();
        try {
            const [cuestionariosSnapshot, evaluacionesSnapshot, entregasSnapshot, entregasIASnapshot] = await Promise.all([
                getDocs(query(collection(db, 'respuestasCuestionarios'), where('estudianteId', '==', currentUser.email))),
                getDocs(query(collection(db, 'respuestasEvaluaciones'), where('estudianteId', '==', currentUser.email))),
                getDocs(query(collection(db, 'entregas'), where('estudianteId', '==', currentUser.email))),
                getDocs(query(collection(db, 'entregas_interactivas'), where('estudianteId', '==', currentUser.email)))
            ]);
            
            cuestionariosSnapshot.forEach(doc => {
                const data = doc.data();
                if (data.cuestionarioId) completedCuestionarioIds.add(data.cuestionarioId);
            });
            
            evaluacionesSnapshot.forEach(doc => {
                const data = doc.data();
                if (data.evaluacionId || data.cuestionarioId) completedEvaluacionIds.add(data.evaluacionId || data.cuestionarioId);
            });
            
            entregasSnapshot.forEach(doc => {
                const data = doc.data();
                if (data.actividadId) completedActividadIds.add(data.actividadId);
            });

            entregasIASnapshot.forEach(doc => {
                const data = doc.data();
                if (data.actividadId) completedActividadIAIds.add(data.actividadId);
            });
        } catch (error) {
            console.warn('Error loading completion data from Firestore:', error);
        }

        // Procesar clases
        let filteredClasesCount = 0;
        let completedClasesCount = 0;
        console.log(`📚 Total clases en BD para ${currentUser.programa}:`, clasesData.length);
        clasesData.forEach(item => {
            if (shouldIncludeItem(item, 'clase')) {
                filteredClasesCount++;
                if (isCompleted('clase', item.id)) {
                    completedClasesCount++;
                }
            } else {
                // Log de clases filtradas para debugging
                const razones = [];
                if (item.visible === false) razones.push('no visible');
                if (item.estado !== 'publicada') razones.push(`estado: ${item.estado}`);
                if (item.fechaPublicacion && Date.now() < item.fechaPublicacion) razones.push('no publicada aún');
                if (item.fechaFinalizacion && Date.now() > item.fechaFinalizacion) razones.push('finalizada');
                if (item.sedes && item.sedes.length > 0 && !item.sedes.includes(currentUser.sede)) razones.push('sede no coincide');
                if (item.horarios && item.horarios.length > 0 && !item.horarios.includes(currentUser.horario)) razones.push('horario no coincide');
                console.log(`⏭️ Clase "${item.titulo}" filtrada:`, razones.join(', '));
            }
        });
        console.log(`✅ Clases visibles para estudiante:`, filteredClasesCount);

        updateProgress('Clases', filteredClasesCount, completedClasesCount,
                      document.getElementById('totalClases'),
                      document.getElementById('progressClasesPercent'),
                      document.getElementById('progressClasesText'),
                      document.getElementById('progressClasesFill'));

        // Procesar videos
        let filteredVideosCount = 0;
        let completedVideosCount = 0;
        videosData.forEach(item => {
            if (shouldIncludeItem(item, 'video')) {
                filteredVideosCount++;
                if (isCompleted('video', item.id)) {
                    completedVideosCount++;
                }
            }
        });

        updateProgress('Videos', filteredVideosCount, completedVideosCount,
                      document.getElementById('totalVideos'),
                      document.getElementById('progressVideosPercent'),
                      document.getElementById('progressVideosText'),
                      document.getElementById('progressVideosFill'));

        // Procesar actividades (manual + interactivas IA)
        const todasActividades = [...actividadesData.map(item => ({ ...item, esInteractiva: false })),
            ...(actividadesIAData || []).map(item => ({ ...item, esInteractiva: true }))];
        let filteredActividadesCount = 0;
        let completedActividadesCount = 0;
        console.log(`📝 Total actividades en BD para ${currentUser.programa}:`, todasActividades.length, '(manual:', actividadesData.length, '+ IA:', (actividadesIAData || []).length, ')');
        todasActividades.forEach(item => {
            if (shouldIncludeItem(item, 'actividad')) {
                filteredActividadesCount++;
                if (item.esInteractiva ? completedActividadIAIds.has(item.id) :
                    (isCompleted('actividad', item.id) || completedActividadIds.has(item.id))) {
                    completedActividadesCount++;
                }
            } else {
                // Log de actividades filtradas para debugging
                const razones = [];
                if (item.visible === false) razones.push('no visible');
                if (item.fechaPublicacion && Date.now() < item.fechaPublicacion) razones.push('no publicada aún');
                if (item.fechaFinalizacion && Date.now() > item.fechaFinalizacion) razones.push('finalizada');
                if (item.sedes && item.sedes.length > 0 && !item.sedes.includes(currentUser.sede)) razones.push('sede no coincide');
                if (item.horarios && item.horarios.length > 0 && !item.horarios.includes(currentUser.horario)) razones.push('horario no coincide');
                console.log(`⏭️ Actividad "${item.titulo || item.id}" filtrada:`, razones.join(', '));
            }
        });
        console.log(`✅ Actividades visibles para estudiante:`, filteredActividadesCount);

        updateProgress('Actividades', filteredActividadesCount, completedActividadesCount,
                      document.getElementById('totalActividades'),
                      document.getElementById('progressActividadesPercent'),
                      document.getElementById('progressActividadesText'),
                      document.getElementById('progressActividadesFill'));

        // Procesar materiales
        let filteredMaterialesCount = 0;
        let completedMaterialesCount = 0;
        materialesData.forEach(item => {
            if (shouldIncludeItem(item, 'material')) {
                filteredMaterialesCount++;
                if (isCompleted('material', item.id)) {
                    completedMaterialesCount++;
                }
            }
        });

        updateProgress('Materiales', filteredMaterialesCount, completedMaterialesCount,
                      document.getElementById('totalMateriales'),
                      document.getElementById('progressMaterialesPercent'),
                      document.getElementById('progressMaterialesText'),
                      document.getElementById('progressMaterialesFill'));

        // Procesar cuestionarios
        let filteredCuestionariosCount = 0;
        let completedCuestionariosCount = 0;
        cuestionariosData.forEach(item => {
            if (shouldIncludeItem(item, 'cuestionario')) {
                filteredCuestionariosCount++;
                if (isCompleted('cuestionario', item.id) || completedCuestionarioIds.has(item.id)) {
                    completedCuestionariosCount++;
                }
            }
        });

        updateProgress('Cuestionarios', filteredCuestionariosCount, completedCuestionariosCount,
                      document.getElementById('totalCuestionarios'),
                      document.getElementById('progressCuestionariosPercent'),
                      document.getElementById('progressCuestionariosText'),
                      document.getElementById('progressCuestionariosFill'));

        // Procesar evaluaciones
        let filteredEvaluacionesCount = 0;
        let completedEvaluacionesCount = 0;
        evaluacionesData.forEach(item => {
            if (shouldIncludeItem(item, 'evaluacion')) {
                filteredEvaluacionesCount++;
                if (isCompleted('evaluacion', item.id) || completedEvaluacionIds.has(item.id)) {
                    completedEvaluacionesCount++;
                }
            }
        });

        updateProgress('Evaluaciones', filteredEvaluacionesCount, completedEvaluacionesCount,
                      document.getElementById('totalEvaluaciones'),
                      document.getElementById('progressEvaluacionesPercent'),
                      document.getElementById('progressEvaluacionesText'),
                      document.getElementById('progressEvaluacionesFill'));

    } catch (error) {
        console.error('Error cargando estadísticas:', error);
    }
}

function showSectionV2(sectionId, noPush = false) {
    if (!sectionId) {
        console.error('showSection called with null or undefined sectionId');
        return;
    }
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const section = document.getElementById(sectionId);
    if (section) {
        section.classList.add('active');
    } else {
        console.error('Section not found:', sectionId);
        return; // Exit if section not found
    }
    
    // Guardar la sección actual en sessionStorage para mantenerla al recargar
    sessionStorage.setItem('activeSection', sectionId);
    
    // Agregar al historial del navegador para control de navegación
    if (!noPush && window.history && window.history.pushState) {
        if (sectionId === 'clases' || sectionId === 'actividades') {
            window.history.pushState({page: 'estudiante', section: sectionId, modulo: null}, sectionId, 'estudiante.html');
        } else {
            window.history.pushState({page: 'estudiante', section: sectionId}, sectionId, 'estudiante.html');
        }
    }
    
    // Marcar el nav-item correspondiente como activo
    const navItems = document.querySelectorAll('.nav-item[data-section]');
    navItems.forEach(item => {
        if (item.getAttribute('data-section') === sectionId) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
    
    if (window.innerWidth <= 768) {
        closeSidebar(); // Cerrar sidebar automáticamente en móvil
    }
    if (sectionId === 'evaluaciones') {
        loadEvaluaciones();
    } else if (sectionId === 'videos') {
        loadVideos();
    } else if (sectionId === 'actividades') {
        window.loadActividades();
    } else if (sectionId === 'cuestionarios') {
        loadCuestionarios();
    } else if (sectionId === 'materiales') {
        loadMateriales();
    } else if (sectionId === 'clases') {
        window.loadClases();
    } else if (sectionId === 'calificaciones') {
        loadCalificaciones();
    } else if (sectionId === 'recursos') {
        loadRecursos();
    } else if (sectionId === 'quizzes') {
        loadQuizzesList();
    } else if (sectionId === 'foros') {        
        window.loadForosList?.();
    } else if (sectionId === 'gamificacion') {
        loadGamificacionStats();
    } else if (sectionId === 'proyecto') {
        // Inicializar el sistema de proyectos
        window.initProjectWizard?.();
    } else if (sectionId === 'asistencias') {
        loadAsistencias();
    } else if (sectionId === 'pagos') {
        loadPagos();
    }
}

async function loadAsistencias() {
    const tbody = document.getElementById('asistenciasTableBody');
    if (!tbody) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser) return;

        const q = query(
            collection(db, 'asistencias'),
            where('estudianteEmail', '==', currentUser.email),
            limit(50)
        );
        const snap = await getDocs(q);

        if (snap.empty) {
            tbody.innerHTML = '<tr style="text-align: center; padding: 2rem; color: #94a3b8;"><td colspan="4">No hay registros de asistencia aún</td></tr>';
            document.getElementById('asistenciaTotal').textContent = '0%';
            document.getElementById('asistenciaPresente').textContent = '0';
            document.getElementById('asistenciaAusente').textContent = '0';
            document.getElementById('asistenciaJustificada').textContent = '0';
            return;
        }

        const asistencias = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => {
                const dateA = new Date(a.fecha?.seconds || a.fecha || 0);
                const dateB = new Date(b.fecha?.seconds || b.fecha || 0);
                return dateB - dateA;
            });
        const presentes = asistencias.filter(a => a.estado === 'presente').length;
        const ausentes = asistencias.filter(a => a.estado === 'ausente').length;
        const justificadas = asistencias.filter(a => a.estado === 'justificada').length;
        const total = asistencias.length;
        const porcentaje = total > 0 ? Math.round((presentes / total) * 100) : 0;

        document.getElementById('asistenciaTotal').textContent = porcentaje + '%';
        document.getElementById('asistenciaPresente').textContent = presentes;
        document.getElementById('asistenciaAusente').textContent = ausentes;
        document.getElementById('asistenciaJustificada').textContent = justificadas;

        tbody.innerHTML = asistencias.map(a => `
            <tr>
                <td style="padding: 1rem;">${a.fecha ? new Date(a.fecha.seconds || a.fecha).toLocaleDateString('es-ES') : 'N/A'}</td>
                <td style="padding: 1rem;">${a.claseNombre || 'Clase'}</td>
                <td style="padding: 1rem; text-align: center;">
                    <span style="padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.85rem; font-weight: 600; background: ${a.estado === 'presente' ? '#dcfce7' : a.estado === 'ausente' ? '#fee2e2' : '#fef3c7'}; color: ${a.estado === 'presente' ? '#166534' : a.estado === 'ausente' ? '#991b1b' : '#92400e'};">
                        ${a.estado === 'presente' ? '✅ Presente' : a.estado === 'ausente' ? '❌ Ausente' : '⚠️ Justificada'}
                    </span>
                </td>
                <td style="padding: 1rem;">${a.observaciones || '-'}</td>
            </tr>
        `).join('');
    } catch (error) {
        console.error('Error cargando asistencias:', error);
        tbody.innerHTML = '<tr style="text-align: center; padding: 2rem; color: #ef4444;"><td colspan="4">Error al cargar asistencias</td></tr>';
    }
}

async function loadPagos() {
    const tbody = document.getElementById('pagosTableBody');
    if (!tbody) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser) return;

        // Obtener estado de pagos del documento de usuario
        const userRef = doc(db, 'users', currentUser.id);
        const userSnap = await getDoc(userRef);
        const userData = userSnap.exists() ? userSnap.data() : {};
        const estadoPagos = userData.estadoPagos || 'pagos_al_dia';

        // Calcular totales básicos
        const saldoActual = userData.saldoActual || 0;
        const totalPagado = userData.totalPagado || 0;
        const totalPendiente = Math.max(0, saldoActual - totalPagado);

        document.getElementById('saldoActual').textContent = saldoActual > 0 ? `$${saldoActual.toFixed(2)}` : '$0.00';
        document.getElementById('totalPagado').textContent = totalPagado > 0 ? `$${totalPagado.toFixed(2)}` : '$0.00';
        document.getElementById('totalPendiente').textContent = totalPendiente > 0 ? `$${totalPendiente.toFixed(2)}` : '$0.00';

        // Buscar pagos individuales si existen
        const pagosSnap = await getDocs(query(
            collection(db, 'pagos'),
            where('estudianteId', '==', currentUser.id),
            limit(20)
        ));

        if (pagosSnap.empty) {
            tbody.innerHTML = '<tr style="text-align: center; padding: 2rem; color: #94a3b8;"><td colspan="5">No hay transacciones registradas</td></tr>';
            return;
        }

        const pagos = pagosSnap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => {
                const dateA = new Date(a.fecha?.seconds || a.fecha || 0);
                const dateB = new Date(b.fecha?.seconds || b.fecha || 0);
                return dateB - dateA;
            });

        tbody.innerHTML = pagos.map(d => {
            const pago = d;
            return `
                <tr>
                    <td style="padding: 1rem;">${pago.fecha ? new Date(pago.fecha.seconds || pago.fecha).toLocaleDateString('es-ES') : 'N/A'}</td>
                    <td style="padding: 1rem;">${pago.concepto || 'Pago'}</td>
                    <td style="padding: 1rem; text-align: right; font-weight: 600;">$${(pago.monto || 0).toFixed(2)}</td>
                    <td style="padding: 1rem; text-align: center;">
                        <span style="padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.85rem; font-weight: 600; background: ${pago.estado === 'pagado' ? '#dcfce7' : '#fef3c7'}; color: ${pago.estado === 'pagado' ? '#166534' : '#92400e'};">
                            ${pago.estado === 'pagado' ? '✅ Pagado' : '⏳ Pendiente'}
                        </span>
                    </td>
                    <td style="padding: 1rem;">${pago.referencia || '-'}</td>
                </tr>
            `;
        }).join('');
    } catch (error) {
        console.error('Error cargando pagos:', error);
        tbody.innerHTML = '<tr style="text-align: center; padding: 2rem; color: #ef4444;"><td colspan="5">Error al cargar pagos</td></tr>';
    }
}

window.showSection = showSectionV2;
window.showSectionV2 = showSectionV2;

function toggleMenu() {
    const sidebar = document.getElementById('sidebar');
    const menuBtn = document.getElementById('menuToggle');
    const overlay = document.getElementById('sidebarOverlay');
    
    if (sidebar) sidebar.classList.toggle('open');
    if (menuBtn) menuBtn.classList.toggle('open');
    if (overlay) overlay.classList.toggle('active');
    
    // Prevenir scroll del body cuando el sidebar está abierto
    if (sidebar && sidebar.classList.contains('open')) {
        document.body.style.overflow = 'hidden';
    } else {
        document.body.style.overflow = '';
    }
}

function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const menuBtn = document.getElementById('menuToggle');
    const overlay = document.getElementById('sidebarOverlay');
    
    if (sidebar) sidebar.classList.remove('open');
    if (menuBtn) menuBtn.classList.remove('open');
    if (overlay) overlay.classList.remove('active');
    document.body.style.overflow = '';
}

function logout() {
    sessionStorage.removeItem('currentUser');
    sessionStorage.removeItem('activeSection');
    window.location.href = 'login.html';
}

// Exponer funciones globales
window.toggleMenu = toggleMenu;
window.closeSidebar = closeSidebar;
window.logout = logout;

// Agregar event listeners después de que el DOM esté cargado
document.addEventListener('DOMContentLoaded', function() {
    try {
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', logout);
        }

        const menuToggle = document.getElementById('menuToggle');
        if (menuToggle) {
            menuToggle.addEventListener('click', toggleMenu);
        }

        // Event listener para el overlay (cerrar sidebar al tocar fuera)
        const sidebarOverlay = document.getElementById('sidebarOverlay');
        if (sidebarOverlay) {
            sidebarOverlay.addEventListener('click', closeSidebar);
        }

        // Event listeners para navegación
        const navItems = document.querySelectorAll('.nav-item[data-section]');
        navItems.forEach(item => {
            item.addEventListener('click', function() {
                const sectionId = this.getAttribute('data-section');
                if (typeof showSection === 'function') {
                    showSectionV2(sectionId);
                }
            });
        });

        const statCards = document.querySelectorAll('.stat-card[data-section]');
        statCards.forEach(card => {
            card.addEventListener('click', function() {
                const sectionId = this.getAttribute('data-section');
                if (typeof showSection === 'function') {
                    showSectionV2(sectionId);
                }
            });
        });

        const quickLinks = document.querySelectorAll('.quick-link[data-section]');
        quickLinks.forEach(link => {
            link.addEventListener('click', function() {
                const sectionId = this.getAttribute('data-section');
                if (typeof showSection === 'function') {
                    showSectionV2(sectionId);
                }
            });
        });

        // Event listener para el botón volver a módulos
        const volverBtn = document.querySelector('button[onclick*="volverAModulos"]');
        if (volverBtn) {
            volverBtn.removeAttribute('onclick');
            volverBtn.addEventListener('click', volverAModulos);
        }

        // Event listener para el botón volver a módulos de actividades
        const volverActividadesBtn = document.querySelector('button[onclick*="volverAModulosActividades"]');
        if (volverActividadesBtn) {
            volverActividadesBtn.removeAttribute('onclick');
            volverActividadesBtn.addEventListener('click', volverAModulosActividades);
        }

        // Cargar datos iniciales
        updateDashboard();
        
        // Cargar secciones que deberían estar disponibles inicialmente
        window.loadClases();
        loadVideos();
        window.loadActividades();
        loadMateriales();
        loadCuestionarios();
        
        // Mostrar sección inicial (dashboard)
        showSectionV2('dashboard');

    } catch (error) {
        console.error('Error in DOMContentLoaded:', error);
    }
});

// Sistema básico de notificaciones
function initializeNotifications() {
    // Verificar si hay notificaciones pendientes al cargar
    checkForNewContent();

    // Verificar cada 5 minutos por nuevo contenido
    setInterval(checkForNewContent, 300000);
}

async function checkForNewContent() {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser || !currentUser.programa) return;

        const lastCheck = localStorage.getItem('lastNotificationCheck') || '0';
        const currentTime = Date.now();

        // Solo verificar si han pasado al menos 5 minutos
        if (currentTime - parseInt(lastCheck) < 300000) return;

        // Verificar conectividad antes de consultar
        if (!navigator.onLine) {
            console.log('Offline: skipping content check');
            return;
        }

        // Agregar filtro por programa para reducir la cantidad de datos
        const q = query(collection(db, 'classes'), where('programa', '==', currentUser.programa));
        const snapshot = await getDocs(q);
        let newContentCount = 0;

        snapshot.forEach(doc => {
            try {
                const clase = doc.data();
                
                // Validar que los datos necesarios existan
                if (!clase || typeof clase !== 'object') return;
                
                // Manejar diferentes formatos de fecha
                let claseDate;
                if (clase.fechaCreacion && clase.fechaCreacion.seconds) {
                    claseDate = new Date(clase.fechaCreacion.seconds * 1000);
                } else if (clase.fechaCreacion && typeof clase.fechaCreacion === 'string') {
                    claseDate = new Date(clase.fechaCreacion);
                } else if (clase.fechaCreacion && clase.fechaCreacion.toDate) {
                    claseDate = clase.fechaCreacion.toDate();
                } else {
                    claseDate = new Date(doc.updateTime ? doc.updateTime.seconds * 1000 : Date.now());
                }

                // Verificar que la fecha sea válida
                if (isNaN(claseDate.getTime())) {
                    claseDate = new Date();
                }

                // Verificar si es nuevo contenido
                if (claseDate.getTime() > parseInt(lastCheck)) {
                    newContentCount++;
                }
            } catch (docError) {
                console.warn('Error procesando documento de clase:', docError);
                // Continuar con el siguiente documento
            }
        });

        if (newContentCount > 0) {
            showNotification(`¡${newContentCount} nuevo${newContentCount > 1 ? 's' : ''} contenido${newContentCount > 1 ? 's' : ''} disponible${newContentCount > 1 ? 's' : ''} en tu programa!`, 'info');
        }

        localStorage.setItem('lastNotificationCheck', currentTime.toString());
        
    } catch (error) {
        console.error('Error checking for new content:', error);
        // No mostrar error al usuario, solo log
    }
}

function showNotification(message, type = 'info') {
    // Crear elemento de notificación
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.innerHTML = `
        <i class="fas ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-exclamation-circle' : 'fa-info-circle'}"></i>
        <span>${message}</span>
        <button onclick="this.parentElement.remove()" class="notification-close">
            <i class="fas fa-times"></i>
        </button>
    `;

    // Agregar al DOM
    document.body.appendChild(notification);

    // Auto-remover después de 5 segundos
    setTimeout(() => {
        if (notification.parentElement) {
            notification.remove();
        }
    }, 5000);
}

// Exponer funciones globalmente
window.initializeNotifications = initializeNotifications;
window.checkForNewContent = checkForNewContent;
window.showNotification = showNotification;

let allCuestionarios = [];
let allEvaluaciones = [];
let preguntasOriginalesMap = new Map(); // Mapa global de preguntas originales

// Función para recalcular calificación (igual que admin.html)
function recalcularCalificacion(respuestas, preguntas) {
    if (!respuestas || !preguntas || preguntas.length === 0) return null;

    // Normalizador simple para comparar índices que pueden venir como string/number
    const normalize = (v) => {
        if (v === null || v === undefined) return null;
        if (Array.isArray(v)) return v.map(normalize);
        if (typeof v === 'object') return v;
        return String(v).trim();
    };

    let correctas = 0;
    preguntas.forEach((pregunta, idx) => {
        const respuestaEstudiante = respuestas[idx];
        const textoPregunta = (pregunta.texto || pregunta.pregunta || '').trim().toLowerCase();

        // Buscar respuesta correcta: primero en la pregunta, luego en el mapa global
        let respuestaCorrectaIdx = pregunta.respuesta !== undefined ? pregunta.respuesta :
                                   (pregunta.correcta !== undefined ? pregunta.correcta : null);

        if (respuestaCorrectaIdx === null || respuestaCorrectaIdx === undefined) {
            const preguntaOriginal = preguntasOriginalesMap.get(textoPregunta);
            if (preguntaOriginal) {
                respuestaCorrectaIdx = preguntaOriginal.correcta;
            }
        }

        const a = normalize(respuestaEstudiante);
        const b = normalize(respuestaCorrectaIdx);

        // Comparar como strings para tolerar '0' vs 0, etc.
        if (a !== null && b !== null && a === b) {
            correctas++;
        }
    });

    const resultado = Math.round((correctas / preguntas.length) * 100);
    return resultado;
}

// Función para cargar el mapa de preguntas originales
async function cargarPreguntasOriginales() {
    if (preguntasOriginalesMap.size > 0) return; // Ya está cargado
    
    try {
        // Cargar preguntas de cuestionarios
        const cuestionariosSnapshot = await getDocs(collection(db, 'cuestionarios'));
        cuestionariosSnapshot.forEach(docSnap => {
            const cuest = docSnap.data();
            if (cuest.preguntas && Array.isArray(cuest.preguntas)) {
                cuest.preguntas.forEach(p => {
                    const texto = (p.texto || p.pregunta || '').trim().toLowerCase();
                    if (texto) {
                        preguntasOriginalesMap.set(texto, {
                            opciones: p.opciones || [],
                            correcta: p.correcta !== undefined ? p.correcta : (p.respuesta !== undefined ? p.respuesta : null)
                        });
                    }
                });
            }
        });
        
        // También cargar preguntas de evaluaciones
        const evaluacionesSnapshot = await getDocs(collection(db, 'evaluaciones'));
        evaluacionesSnapshot.forEach(docSnap => {
            const eval_ = docSnap.data();
            if (eval_.preguntas && Array.isArray(eval_.preguntas)) {
                eval_.preguntas.forEach(p => {
                    const texto = (p.texto || p.pregunta || '').trim().toLowerCase();
                    if (texto && !preguntasOriginalesMap.has(texto)) {
                        preguntasOriginalesMap.set(texto, {
                            opciones: p.opciones || [],
                            correcta: p.correcta !== undefined ? p.correcta : (p.respuesta !== undefined ? p.respuesta : null)
                        });
                    }
                });
            }
        });
        
    } catch (error) {
        console.error('Error cargando preguntas originales:', error);
    }
}

// =================== FUNCIONES PARA PREGUNTAS ALEATORIAS POR ESTUDIANTE ===================
function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return Math.abs(hash);
}

function seededRandom(seed) {
    let state = seed;
    return function() {
        state = (state * 1664525 + 1013904223) & 0xFFFFFFFF;
        return (state >>> 0) / 0xFFFFFFFF;
    };
}

function fisherYatesShuffle(array, seed) {
    const rng = seededRandom(seed);
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

async function generarPreguntasAleatoriasParaEstudiante(cuestionarioId, numPreguntas, estudianteId) {
    try {
        const cuestionarioDoc = await getDoc(doc(db, 'cuestionarios', cuestionarioId));
        if (!cuestionarioDoc.exists()) {
            console.error('Cuestionario no encontrado:', cuestionarioId);
            return [];
        }
        const data = cuestionarioDoc.data();
        const allQuestions = data.preguntas || [];
        
        const validQuestions = allQuestions.filter(q => q && (q.texto || q.pregunta) && (q.texto || q.pregunta).trim());
        if (validQuestions.length === 0) return [];
        
        const normalizedQuestions = validQuestions.map(q => {
            const respuestaCorrecta = q.respuesta !== undefined ? q.respuesta : (q.correcta !== undefined ? q.correcta : null);
            return {
                texto: q.texto || q.pregunta || `Pregunta sin texto (${validQuestions.indexOf(q) + 1})`,
                opciones: q.opciones || [],
                tipo: q.tipo || 'multiple',
                respuesta: respuestaCorrecta,
                correcta: respuestaCorrecta,
                explicacion: q.explicacion || ''
            };
        });
        
        const seed = hashString(estudianteId + cuestionarioId + numPreguntas);
        const shuffled = fisherYatesShuffle(normalizedQuestions, seed);
        const selected = shuffled.slice(0, Math.min(numPreguntas, normalizedQuestions.length));
        
        return selected;
    } catch (error) {
        console.error('Error generando preguntas aleatorias:', error);
        return [];
    }
}

// Variable global para almacenar reintentos disponibles
let reintentosCache = [];

// Función para inicializar cache de reintentos al cargar la página
async function initializeReintentosCache() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (currentUser && currentUser.email) {
        await getReintentosDisponibles(currentUser.email);
        console.log('🎯 Cache de reintentos inicializada:', reintentosCache.length, 'reintentos');
    }
}

// Función helper para obtener reintentos disponibles
async function getReintentosDisponibles(email) {
    try {
        const reintentosQuery = query(
            collection(db, 'reintentosEvaluaciones'), 
            where('estudianteId', '==', email)
        );
        const reintentosSnapshot = await getDocs(reintentosQuery);
        const ahora = new Date();
        
        reintentosCache = reintentosSnapshot.docs
            .map(doc => doc.data())
            .filter(reintento => {
                // Filtrar por usado
                if (reintento.usado === true) return false;
                if (reintento.usado === undefined) return true; // Considerar undefined como no usado
                
                // Verificar fecha de expiración
                if (reintento.fechaExpiracion) {
                    const fechaExpiracion = new Date(reintento.fechaExpiracion);
                    if (ahora > fechaExpiracion) return false;
                }
                
                // Verificar días de validez
                if (reintento.diasValidez && reintento.fechaCreacion) {
                    const fechaCreacion = new Date(reintento.fechaCreacion);
                    const diasTranscurridos = Math.floor((ahora - fechaCreacion) / (1000 * 60 * 60 * 24));
                    if (diasTranscurridos > reintento.diasValidez) return false;
                }
                
                return true;
            });
        return reintentosCache;
    } catch (error) {
        console.log('Error obteniendo reintentos:', error);
        return [];
    }
}

// Función para obtener reintentos de cache (síncrona)
function getReintentosFromCache() {
    return reintentosCache;
}

async function loadCuestionarios() {
    const container = document.getElementById('cuestionariosContainer');
    if (!container) return;

    try {
        // Cargar preguntas originales primero
        await cargarPreguntasOriginales();
        
        const snapshot = await getDocs(collection(db, 'cuestionarios'));
        allCuestionarios = [];
        snapshot.forEach(doc => {
            const cuestionario = { id: doc.id, ...doc.data() };
            // Agregar campos calculados
            cuestionario.isCompleted = false; // Se actualizará con respuestas
            cuestionario.progress = 0;
            allCuestionarios.push(cuestionario);
        });

        // Cargar estado de respuestas con listener en tiempo real
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (currentUser) {
            // Obtener reintentos disponibles para este estudiante
            const reintentosDisponibles = await getReintentosDisponibles(currentUser.email);
            
            const respuestasQuery = query(collection(db, 'respuestasCuestionarios'), where('estudianteId', '==', currentUser.email));
            onSnapshot(respuestasQuery, (snapshot) => {
                const respuestasMap = {};
                snapshot.forEach(doc => {
                    const data = doc.data();
                    const clave = `${data.estudianteId}_${data.cuestionarioId}`;
                    if (!respuestasMap[clave]) respuestasMap[clave] = [];
                    respuestasMap[clave].push(data);
                });
                allCuestionarios.forEach(cuestionario => {
                    const clave = `${currentUser.email}_${cuestionario.id}`;
                    const misRespuestas = respuestasMap[clave] || [];

                    // Determinar número de intentos: preferir el mayor numeroIntento reportado,
                    // si no existe, usar la cantidad de documentos encontrados (caso histórico con addDoc)
                    const maxNumeroIntento = misRespuestas.reduce((m, r) => {
                        const n = r.numeroIntento || r.numeroRespuesta || 0;
                        return Math.max(m, n);
                    }, 0);
                    cuestionario.intentosRealizados = maxNumeroIntento > 0 ? maxNumeroIntento : misRespuestas.length;

                    if (misRespuestas.length > 0) {
                        cuestionario.isCompleted = true;
                        // Elegir la respuesta más reciente por fecha (campo preferido: fechaEnvio, fechaRespuesta)
                        const ultimaRespuesta = misRespuestas.reduce((a, b) => {
                            const ta = a.fechaEnvio || a.fechaRespuesta || a.fechaCalificacion || 0;
                            const tb = b.fechaEnvio || b.fechaRespuesta || b.fechaCalificacion || 0;
                            return new Date(ta) >= new Date(tb) ? a : b;
                        }, misRespuestas[0]);

                        cuestionario.respuestas = ultimaRespuesta;
                        cuestionario.progress = 100;

                        // PRE-CALCULAR la calificación usando el mismo método que admin.html
                        if (ultimaRespuesta.respuestas && cuestionario.preguntas) {
                            cuestionario.calificacionRecalculada = recalcularCalificacion(ultimaRespuesta.respuestas, cuestionario.preguntas);
                        } else {
                            cuestionario.calificacionRecalculada = null;
                        }
                    } else {
                        cuestionario.isCompleted = false;
                        cuestionario.respuestas = null;
                        cuestionario.calificacionRecalculada = null;
                    }
                });
        
        const filtered = filterByUserAccess(allCuestionarios, reintentosDisponibles);
                filteredCuestionarios = filtered;
                sortCuestionarios();
                updateCuestionariosStats();
                renderCuestionarios();
            }, (error) => {
                console.error('Error listening respuestas:', error);
            });
        }
    } catch (error) {
        console.error('Error al cargar cuestionarios:', error);
        container.innerHTML = '<div class="empty-state"><i class="fas fa-file-alt"></i><h3>Error al cargar cuestionarios</h3><p>Intenta recargar la página</p></div>';
    }
}

function sortCuestionarios() {
    filteredCuestionarios.sort((a, b) => new Date(b.fechaRegistro || 0) - new Date(a.fechaRegistro || 0));
}

function updateCuestionariosStats() {
    // Opcional: agregar estadísticas
}

function renderCuestionarios() {
    
    const container = document.getElementById('cuestionariosContainer');
    if (!container) {
        console.log('Container cuestionariosContainer not found');
        return;
    }

    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-user-times"></i><h3>Acceso requerido</h3><p>Inicia sesión para ver los cuestionarios disponibles.</p></div>';
        return;
    }

    const ahora = new Date();
    container.className = `clases-container ${currentCuestionariosViewMode}-view`;

    container.innerHTML = filteredCuestionarios.map((cuestionario, index) => {
        
        const fecha = cuestionario.fechaRegistro ? new Date(cuestionario.fechaRegistro).toLocaleDateString('es-ES') : 'Sin fecha';
        const fechaLimite = cuestionario.fechaLimite ? new Date(cuestionario.fechaLimite) : null;
        const fechaInicio = cuestionario.fechaInicio ? new Date(cuestionario.fechaInicio) : null;
        const fechaFin = cuestionario.fechaFin ? new Date(cuestionario.fechaFin) : null;
        const ahora = new Date();
        const vencido = fechaLimite && ahora > fechaLimite;
        const disponible = (!fechaInicio || ahora >= fechaInicio) && (!fechaFin || ahora <= fechaFin);
        const isNew = cuestionario.fechaRegistro && (new Date() - new Date(cuestionario.fechaRegistro)) < (7 * 24 * 60 * 60 * 1000); // 7 días
        const intentosRealizados = cuestionario.intentosRealizados || 0;
        const maxIntentos = cuestionario.intentosMaximos || cuestionario.numeroIntentos || cuestionario.intentos || 1;
        const intentosRestantes = maxIntentos - intentosRealizados;
        
        // Verificar si hay reintento válido para este cuestionario
        const reintentosDisponibles = getReintentosFromCache();
        const tieneReintentoValido = reintentosDisponibles.some(reintento => {
            if (reintento.cuestionarioId !== cuestionario.id) return false;
            
            // Verificar expiración
            if (reintento.fechaExpiracion) {
                const fechaExpiracion = new Date(reintento.fechaExpiracion);
                if (ahora > fechaExpiracion) return false;
            }
            if (reintento.diasValidez && reintento.fechaCreacion) {
                const fechaCreacion = new Date(reintento.fechaCreacion);
                const diasTranscurridos = Math.floor((ahora - fechaCreacion) / (1000 * 60 * 60 * 24));
                if (diasTranscurridos > reintento.diasValidez) return false;
            }
            return true;
        });
        
        const puedeResponder = (disponible || tieneReintentoValido) && !vencido && (intentosRestantes > 0 || tieneReintentoValido);
        const isCompleted = intentosRealizados > 0;
        const progress = isCompleted ? 100 : 0;

        const lapsoDisponibilidad = fechaInicio && fechaFin ? `Disponible del ${fechaInicio.toLocaleString('es-ES')} al ${fechaFin.toLocaleString('es-ES')}` : '';

        return `
        <div class="clase-card ${currentCuestionariosViewMode === 'list' ? 'list-view' : ''} ${isCompleted ? 'completed' : ''} ${vencido ? 'vencido' : ''} ${isNew ? 'new' : ''}" data-id="${cuestionario.id}">
            <div class="clase-header">
                <div class="clase-title">
                    <i class="fas fa-question-circle"></i> ${cuestionario.titulo}
                </div>
                <div class="clase-meta">
                    <div class="meta-item"><i class="fas fa-calendar"></i> ${fecha}</div>
                    <div class="meta-item"><i class="fas fa-clock"></i> ${cuestionario.tiempoLimite ? `${cuestionario.tiempoLimite} min` : 'Sin límite'}</div>
                </div>
            </div>
            <div class="clase-content">
                <div class="clase-description">
                    ${cuestionario.descripcion || 'Sin descripción'}
                    ${lapsoDisponibilidad ? `<br><small style="color: #64748b;"><i class="fas fa-calendar-check"></i> ${lapsoDisponibilidad}</small>` : ''}
                </div>
                <div class="clase-stats">
                    <div class="stat-item">
                        <i class="fas fa-list"></i> ${cuestionario.preguntas?.length || 0} preguntas
                    </div>
                    <div class="stat-item">
                        <i class="fas fa-redo"></i> ${intentosRealizados}/${Math.max(cuestionario.intentosMaximos || cuestionario.numeroIntentos || cuestionario.intentos || 1, intentosRealizados)} intentos
                    </div>
                </div>
                ${fechaLimite ? `<div class="clase-deadline ${vencido ? 'expired' : ''}">
                    <i class="fas fa-calendar-alt"></i> Límite: ${fechaLimite.toLocaleDateString('es-ES')}
                    ${vencido ? ' <strong>(VENCIDO)</strong>' : ''}
                </div>` : ''}
                <div class="clase-actions">
                    <button class="btn-primary-clase" onclick="verificarPagosYAcceder('${cuestionario.id.replace(/'/g, '\\\'')}', 'cuestionario')" ${!puedeResponder ? 'disabled' : ''}>
                        <i class="fas fa-play"></i> ${!disponible && !tieneReintentoValido ? 'No disponible en este momento' : isCompleted && !puedeResponder ? 'Ya has realizado todos los intentos posibles' : isCompleted ? 'Revisar Respuesta' : tieneReintentoValido ? 'Reintentar Cuestionario' : 'Responder Cuestionario'}
                    </button>
                    ${isCompleted ? `<button class="btn-eye-clase" onclick="mostrarRespuestasModal('${cuestionario.id.replace(/'/g, '\\\'')}', 'cuestionario')" title="Ver respuestas detalladas">
                        <i class="fas fa-eye"></i>
                    </button>` : ''}
                </div>
                ${cuestionario.respuestas && cuestionario.respuestas.length > 0 ? `
                <div class="clase-calificacion">
                    <div class="calificacion-badge">
                        <i class="fas fa-star"></i> Calificación: ${cuestionario.calificacionRecalculada !== null && cuestionario.calificacionRecalculada !== undefined ? cuestionario.calificacionRecalculada + '%' : 'Pendiente'}
                    </div>
                </div>
                ` : ''}
                <div class="clase-progress">
                    <div class="progress-bar" style="width: ${progress}%"></div>
                </div>
            </div>
        </div>
        `;
    }).join('');

    if (filteredCuestionarios.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-file-alt"></i><h3>No hay cuestionarios disponibles</h3><p>No se encontraron cuestionarios que coincidan con tu búsqueda.</p></div>';
    } else {
    }
}

function sortEvaluaciones() {
    filteredEvaluaciones.sort((a, b) => new Date(b.fechaRegistro || 0) - new Date(a.fechaRegistro || 0));
}

function updateEvaluacionesStats() {
    // Opcional: agregar estadísticas
}

function renderEvaluaciones() {
    const container = document.getElementById('evaluacionesList');
    if (!container) return;

    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-user-times"></i><h3>Acceso requerido</h3><p>Inicia sesión para ver las evaluaciones disponibles.</p></div>';
        return;
    }

    const ahora = new Date();
    container.className = `clases-container ${currentEvaluacionesViewMode || 'grid'}-view`;

    container.innerHTML = filteredEvaluaciones.map(evaluacion => {
        const fecha = evaluacion.fechaRegistro ? new Date(evaluacion.fechaRegistro).toLocaleDateString('es-ES') : 'Sin fecha';
        const fechaLimite = evaluacion.fechaFin ? new Date(evaluacion.fechaFin) : null;
        const fechaInicio = evaluacion.fechaInicio ? new Date(evaluacion.fechaInicio) : null;
        const fechaFin = evaluacion.fechaFin ? new Date(evaluacion.fechaFin) : null;
        const ahora = new Date();
        const vencido = fechaLimite && ahora > fechaLimite;
        const disponible = (!fechaInicio || ahora >= fechaInicio) && (!fechaFin || ahora <= fechaFin);
        const isNew = evaluacion.fechaRegistro && (new Date() - new Date(evaluacion.fechaRegistro)) < (7 * 24 * 60 * 60 * 1000); // 7 días
        const intentosRealizados = evaluacion.intentosRealizados || 0;
        const maxIntentos = evaluacion.intentosMaximos || evaluacion.numeroIntentos || evaluacion.intentos || 1; // Evaluaciones pueden tener múltiples intentos
        const intentosRestantes = maxIntentos - intentosRealizados;
        const tieneReintentoPermitido = evaluacion.reintentoPermitido === true;
        const puedeResponder = disponible && !vencido && (intentosRestantes > 0 || tieneReintentoPermitido);
        const isCompleted = intentosRealizados > 0 && !tieneReintentoPermitido;
        const progress = isCompleted ? 100 : 0;

        const lapsoDisponibilidad = fechaInicio && fechaFin ? `Disponible del ${fechaInicio.toLocaleString('es-ES')} al ${fechaFin.toLocaleString('es-ES')}` : '';

        return `
        <div class="clase-card ${currentEvaluacionesViewMode === 'list' ? 'list-view' : ''} ${isCompleted ? 'completed' : ''} ${vencido ? 'vencido' : ''} ${isNew ? 'new' : ''}" data-id="${evaluacion.id}">
            <div class="clase-header">
                <div class="clase-title">
                    <i class="fas fa-clipboard-check"></i> ${evaluacion.titulo}
                </div>
                <div class="clase-meta">
                    <div class="meta-item"><i class="fas fa-calendar"></i> ${fecha}</div>
                    <div class="meta-item"><i class="fas fa-clock"></i> ${evaluacion.tiempoLimite ? `${evaluacion.tiempoLimite} min` : 'Sin límite'}</div>
                </div>
            </div>
            <div class="clase-content">
                <div class="clase-description">
                    ${evaluacion.descripcion || 'Sin descripción'}
                    ${lapsoDisponibilidad ? `<br><small style="color: #64748b;"><i class="fas fa-calendar-check"></i> ${lapsoDisponibilidad}</small>` : ''}
                </div>
                <div class="clase-stats">
                    <div class="stat-item">
                        <i class="fas fa-list"></i> ${evaluacion.preguntas?.length || 0} preguntas
                    </div>
                    <div class="stat-item">
                        <i class="fas fa-redo"></i> ${intentosRealizados}/${Math.max(maxIntentos, intentosRealizados)} intentos
                    </div>
                </div>
                ${fechaLimite ? `<div class="clase-deadline ${vencido ? 'expired' : ''}">
                    <i class="fas fa-calendar-alt"></i> Límite: ${fechaLimite.toLocaleDateString('es-ES')}
                    ${vencido ? ' <strong>(VENCIDO)</strong>' : ''}
                </div>` : ''}
                <div class="clase-actions">
                    <button class="btn-primary-clase" onclick="verificarPagosYAcceder('${evaluacion.id.replace(/'/g, '\\\'')}', 'evaluacion')" ${!puedeResponder ? 'disabled' : ''}>
                        <i class="fas fa-play"></i> ${!disponible ? 'No disponible en este momento' : tieneReintentoPermitido ? 'Reintentar Evaluación' : isCompleted && !puedeResponder ? 'Ya has realizado la evaluación' : isCompleted ? 'Revisar Respuesta' : 'Responder Evaluación'}
                    </button>
                    ${isCompleted && !tieneReintentoPermitido ? `<button class="btn-eye-clase" onclick="verRespuestasCuestionario('${evaluacion.id.replace(/'/g, '\\\'')}', 'evaluacion')" title="Ver respuestas detalladas">
                        <i class="fas fa-eye"></i>
                    </button>` : ''}
                </div>
                ${(evaluacion.respuestas && evaluacion.respuestas.length > 0 && !tieneReintentoPermitido) ? `
                <div class="clase-calificacion">
                    <div class="calificacion-badge">
                        <i class="fas fa-star"></i> Calificación: ${evaluacion.calificacionRecalculada !== null && evaluacion.calificacionRecalculada !== undefined ? evaluacion.calificacionRecalculada + '%' : 'Pendiente'}
                    </div>
                </div>
                ` : ''}
                ${tieneReintentoPermitido ? `
                <div class="clase-calificacion">
                    <div class="calificacion-badge reintento">
                        <i class="fas fa-redo"></i> Reintento permitido por el administrador
                    </div>
                </div>
                ` : ''}
                <div class="clase-progress">
                    <div class="progress-bar" style="width: ${progress}%"></div>
                </div>
            </div>
        </div>
        `;
    }).join('');

    if (filteredEvaluaciones.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-file-alt"></i><h3>No hay evaluaciones disponibles</h3><p>No se encontraron evaluaciones que coincidan con tu búsqueda.</p></div>';
    }
}

// =================== FUNCIONES PARA VER RESPUESTAS DETALLADAS ===================
// Función wrapper para manejar llamadas desde HTML onclick
window.mostrarRespuestasModal = function(cuestionarioId, tipo) {
    verRespuestasCuestionario(cuestionarioId, tipo).catch(error => {
        console.error('Error al mostrar respuestas:', error);
        alert('Error al cargar las respuestas detalladas: ' + error.message);
    });
};

// Exponer también verRespuestasCuestionario para evaluaciones
window.verRespuestasCuestionario = verRespuestasCuestionario;

async function verRespuestasCuestionario(cuestionarioId, tipo) {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser) {
            alert('Usuario no autenticado');
            return;
        }

        // Obtener las respuestas del estudiante
        const collectionName = tipo === 'cuestionario' ? 'respuestasCuestionarios' : 'respuestasEvaluaciones';
        // Para evaluaciones, buscar por evaluacionId; para cuestionarios, buscar por cuestionarioId
        const campoId = tipo === 'evaluacion' ? 'evaluacionId' : 'cuestionarioId';
        const respuestasQuery = query(
            collection(db, collectionName), 
            where('estudianteId', '==', currentUser.email),
            where(campoId, '==', cuestionarioId)
        );
        const respuestasSnapshot = await getDocs(respuestasQuery);
        
        if (respuestasSnapshot.empty) {
            alert('No se encontraron respuestas para este ' + (tipo === 'cuestionario' ? 'cuestionario' : 'evaluación'));
            return;
        }
        
        // Tomar la respuesta más reciente
        const respuestaDoc = respuestasSnapshot.docs[0];
        const respuestaData = respuestaDoc.data();
        
        // Obtener el cuestionario/evaluación
        const cuestionarioRef = await getDoc(doc(db, tipo === 'cuestionario' ? 'cuestionarios' : 'evaluaciones', cuestionarioId));
        if (!cuestionarioRef.exists()) {
            alert('Cuestionario no encontrado');
            return;
        }
        
        const cuestionarioData = cuestionarioRef.data();
        
        // RECALCULAR las respuestas usando el MISMO MÉTODO que admin.html
        let preguntasRecalculadas = [];
        let correctasCount = 0;
        
        // Cargar TODOS los cuestionarios para buscar respuestas correctas por texto de pregunta
        const cuestionariosSnapshot = await getDocs(collection(db, 'cuestionarios'));
        const todasLasPreguntasCuestionarios = [];
        cuestionariosSnapshot.forEach(docSnap => {
            const cuest = docSnap.data();
            if (cuest.preguntas && Array.isArray(cuest.preguntas)) {
                cuest.preguntas.forEach(p => {
                    todasLasPreguntasCuestionarios.push({
                        texto: (p.texto || p.pregunta || '').trim().toLowerCase(),
                        opciones: p.opciones || [],
                        // Considerar múltiples nombres de campo donde puede guardarse la respuesta correcta
                        correcta: p.respuestaCorrecta !== undefined ? p.respuestaCorrecta : (p.respuesta !== undefined ? p.respuesta : (p.correcta !== undefined ? p.correcta : null))
                    });
                });
            }
        });
        
        // PRIORIDAD: si la respuesta guardada ya incluye `preguntasDetalladas`, usarla
        if (respuestaData.preguntasDetalladas && respuestaData.preguntasDetalladas.length > 0) {
            console.log('DEBUG_RECALC: usando preguntasDetalladas guardadas en la respuesta');
            preguntasRecalculadas = respuestaData.preguntasDetalladas.map((p, index) => {
                const preguntaOriginal = cuestionarioData.preguntas && cuestionarioData.preguntas[index] ? cuestionarioData.preguntas[index] : {};
                const tipoInferido = p.tipo || preguntaOriginal.tipo || (() => {
                    if (p.pares) return 'relacionar';
                    if (p.elementos && p.categorias) return 'clasificar';
                    if (p.itemsCorrectos || p.items) return 'ordenar';
                    if (p.respuestaCorrecta === true || p.respuestaCorrecta === false || typeof p.respuestaEstudiante === 'boolean') return 'verdadero_falso';
                    if (p.respuestasCorrectas) return 'completar';
                    return 'multiple';
                })();
                const tipo = tipoInferido || 'multiple';
                const opciones = p.opciones || preguntaOriginal.opciones || [];
                const respuestaEstudianteRaw = p.respuestaEstudiante !== undefined ? p.respuestaEstudiante : (p.respuesta !== undefined ? p.respuesta : (p.respuestaEstudianteIdx !== undefined ? p.respuestaEstudianteIdx : null));
                const respuestaCorrectaRaw = p.respuestaCorrecta !== undefined ? p.respuestaCorrecta : (p.respuestaCorrectaIdx !== undefined ? p.respuestaCorrectaIdx : (p.respuestaCorrectaTexto !== undefined ? p.respuestaCorrectaTexto : null));

                const isOptionIndex = (value) => value !== null && value !== undefined && (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)));
                const formatAnswer = (value) => {
                    if (value === null || value === undefined) return 'Sin respuesta';
                    if (typeof value === 'boolean') return value ? 'Verdadero' : 'Falso';
                    if (Array.isArray(value)) return value.length ? value.map(v => typeof v === 'object' ? JSON.stringify(v) : String(v)).join(', ') : 'Sin respuesta';
                    if (typeof value === 'object') return JSON.stringify(value);
                    return String(value);
                };

                const respuestaEstudianteIndex = isOptionIndex(respuestaEstudianteRaw) ? Number(respuestaEstudianteRaw) : undefined;
                const respuestaCorrectaIndex = isOptionIndex(respuestaCorrectaRaw) ? Number(respuestaCorrectaRaw) : undefined;

                return {
                    pregunta: p.pregunta || p.texto || preguntaOriginal.pregunta || preguntaOriginal.texto || `Pregunta ${index + 1}`,
                    opciones: opciones,
                    respuestaEstudiante: respuestaEstudianteRaw,
                    respuestaEstudianteIdx: respuestaEstudianteIndex,
                    respuestaCorrecta: respuestaCorrectaRaw,
                    respuestaCorrectaIdx: respuestaCorrectaIndex,
                    correcta: p.correcta === true || p.correcta === 'true' || p.correcta === 1 || p.correcta === '1',
                    tipo: tipo,
                    pares: p.pares || preguntaOriginal.pares || [],
                    derechas: p.derechas || preguntaOriginal.derechas || (preguntaOriginal.pares ? preguntaOriginal.pares.map(item => item.derecha) : []),
                    categorias: p.categorias || preguntaOriginal.categorias || [],
                    elementos: p.elementos || preguntaOriginal.elementos || [],
                    itemsCorrectos: p.itemsCorrectos || p.items || preguntaOriginal.itemsCorrectos || preguntaOriginal.items || [],
                    respuestasCorrectas: p.respuestasCorrectas || preguntaOriginal.respuestas || []
                };
            });
            correctasCount = preguntasRecalculadas.filter(p => p.correcta === true || p.correcta === 'true' || p.correcta === 1 || p.correcta === '1').length;
        } else if (cuestionarioData.preguntas && cuestionarioData.preguntas.length > 0 && respuestaData.respuestas) {
            console.log('DEBUG_RECALC: respuestaData.respuestas:', respuestaData.respuestas);
            console.log('DEBUG_RECALC: respuestaData.preguntasDetalladas (if any):', respuestaData.preguntasDetalladas);
            cuestionarioData.preguntas.forEach((pregunta, index) => {
                const textoPregunta = (pregunta.texto || pregunta.pregunta || '').trim().toLowerCase();
                
                // Buscar la respuesta correcta: primero en la pregunta, luego en cuestionarios
                // Consider various possible fields for the stored correct answer
                let respuestaCorrectaIdx = pregunta.respuestaCorrecta !== undefined ? pregunta.respuestaCorrecta :
                                           (pregunta.respuesta !== undefined ? pregunta.respuesta : (pregunta.correcta !== undefined ? pregunta.correcta : null));
                
                // Si no encontramos la respuesta en la evaluación, buscar en cuestionarios
                if (respuestaCorrectaIdx === null || respuestaCorrectaIdx === undefined) {
                    const preguntaEnCuestionario = todasLasPreguntasCuestionarios.find(p => p.texto === textoPregunta);
                    if (preguntaEnCuestionario) {
                        respuestaCorrectaIdx = preguntaEnCuestionario.correcta;
                    }
                }
                
                // Extraer la respuesta del estudiante; muchos registros la guardan como
                // { tipo: '...', valor: ... } o { tipo: 'completar', valor: [...] }
                let respuestaEstudianteIdx = null;
                try {
                    const rawResp = Array.isArray(respuestaData.respuestas) ? respuestaData.respuestas[index] : (respuestaData.respuestas && typeof respuestaData.respuestas === 'object' ? respuestaData.respuestas[index] : undefined);
                    if (rawResp && typeof rawResp === 'object' && rawResp.valor !== undefined) {
                        respuestaEstudianteIdx = rawResp.valor;
                    } else {
                        respuestaEstudianteIdx = rawResp;
                    }
                } catch (e) {
                    respuestaEstudianteIdx = respuestaData.respuestas[index];
                }

                // Normalizar y comparar (soporta índices almacenados como strings, arrays, booleans)
                const normalize = (v) => {
                    if (v === null || v === undefined) return null;
                    if (Array.isArray(v)) return v.map(normalize);
                    if (typeof v === 'object') return JSON.stringify(v);
                    if (typeof v === 'boolean') return v;
                    return String(v).trim();
                };
                const a = normalize(respuestaEstudianteIdx);
                const b = normalize(respuestaCorrectaIdx);
                const esCorrecta = (a !== null && b !== null && a === b);
                console.log(`DEBUG_RECALC Q${index+1}: pregunta="${textoPregunta}" estudiante=`, respuestaEstudianteIdx, 'normalized=', a, 'correcta=', respuestaCorrectaIdx, 'normalized=', b, '=>', esCorrecta);
                
                if (esCorrecta) {
                    correctasCount++;
                }
                
                // Obtener textos de las respuestas
                const formatAnswer = (value) => {
                    if (value === null || value === undefined) return 'Sin respuesta';
                    if (typeof value === 'boolean') return value ? 'Verdadero' : 'Falso';
                    if (Array.isArray(value)) return value.length ? value.map(v => (v === null || v === undefined) ? 'Sin respuesta' : (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(', ') : 'Sin respuesta';
                    if (typeof value === 'object') return JSON.stringify(value);
                    return String(value);
                };

                let textoRespuestaEstudiante = formatAnswer(respuestaEstudianteIdx);
                let textoRespuestaCorrecta = formatAnswer(respuestaCorrectaIdx);

                if (pregunta.opciones && Array.isArray(pregunta.opciones)) {
                    textoRespuestaEstudiante = (respuestaEstudianteIdx !== undefined && respuestaEstudianteIdx !== null && pregunta.opciones[respuestaEstudianteIdx] !== undefined)
                        ? pregunta.opciones[respuestaEstudianteIdx]
                        : textoRespuestaEstudiante;
                    textoRespuestaCorrecta = (respuestaCorrectaIdx !== undefined && respuestaCorrectaIdx !== null && pregunta.opciones[respuestaCorrectaIdx] !== undefined)
                        ? pregunta.opciones[respuestaCorrectaIdx]
                        : textoRespuestaCorrecta;
                }
                
                preguntasRecalculadas.push({
                    pregunta: pregunta.texto || pregunta.pregunta || `Pregunta ${index + 1}`,
                    opciones: pregunta.opciones || [],
                    respuestaEstudiante: textoRespuestaEstudiante,
                    respuestaEstudianteIdx: respuestaEstudianteIdx,
                    respuestaCorrecta: textoRespuestaCorrecta,
                    respuestaCorrectaIdx: respuestaCorrectaIdx,
                    correcta: esCorrecta
                });
            });
        } else if (respuestaData.preguntasDetalladas && respuestaData.preguntasDetalladas.length > 0) {
            // Fallback a preguntasDetalladas si existen
            preguntasRecalculadas = respuestaData.preguntasDetalladas;
            correctasCount = preguntasRecalculadas.filter(p => p.correcta === true).length;
        }
        
        // Calcular solo con preguntas auto-corrigibles (excluir 'escritura_libre' y 'open')
        const totalAutoGradable = preguntasRecalculadas.length > 0
            ? preguntasRecalculadas.filter(p => (p.tipo || '').toString() !== 'escritura_libre' && (p.tipo || '').toString() !== 'open').length
            : 0;
        const calificacionRecalculada = totalAutoGradable > 0
            ? Math.round((correctasCount / totalAutoGradable) * 100)
            : 0;
        
        // Generar HTML de las preguntas
        function generarHTMLPregunta(pregunta, index) {
            const normalizeBoolean = (value) => {
                if (value === true || value === 'true' || value === 1 || value === '1') return true;
                if (value === false || value === 'false' || value === 0 || value === '0') return false;
                return null;
            };
            const formatAnswer = (value) => {
                if (value === null || value === undefined) return 'Sin respuesta';
                if (typeof value === 'boolean') return value ? 'Verdadero' : 'Falso';
                if (Array.isArray(value)) return value.length ? value.map(v => formatAnswer(v)).join(', ') : 'Sin respuesta';
                if (typeof value === 'object') return JSON.stringify(value);
                return String(value);
            };
            const resolveOptionIndex = (value, opciones) => {
                if (!Array.isArray(opciones) || opciones.length === 0) return undefined;
                if (value === null || value === undefined) return undefined;
                if (typeof value === 'number') {
                    return Number.isInteger(value) && value >= 0 && value < opciones.length ? value : undefined;
                }
                if (typeof value === 'string') {
                    if (/^\d+$/.test(value)) {
                        const num = Number(value);
                        return Number.isInteger(num) && num >= 0 && num < opciones.length ? num : undefined;
                    }
                    const found = opciones.findIndex(op => String(op).trim() === value.trim());
                    if (found !== -1) return found;
                }
                return undefined;
            };
            const estudianteIndex = pregunta.respuestaEstudianteIdx !== undefined && pregunta.respuestaEstudianteIdx !== null
                ? pregunta.respuestaEstudianteIdx
                : resolveOptionIndex(pregunta.respuestaEstudiante, pregunta.opciones);
            const correctaIndex = pregunta.respuestaCorrectaIdx !== undefined && pregunta.respuestaCorrectaIdx !== null
                ? pregunta.respuestaCorrectaIdx
                : resolveOptionIndex(pregunta.respuestaCorrecta, pregunta.opciones);
            const esCorrecta = normalizeBoolean(pregunta.correcta) === true;
            const statusIcon = esCorrecta ? '✅' : '❌';
            const statusText = esCorrecta ? 'Correcta' : 'Incorrecta';
            const bgPregunta = esCorrecta ? '#f0fdf4' : '#fef2f2';
            const borderPregunta = esCorrecta ? '#10b981' : '#ef4444';
            const colorStatus = esCorrecta ? '#10b981' : '#ef4444';
            
            let opcionesHTML = '';
            if (pregunta.opciones && pregunta.opciones.length > 0 && pregunta.tipo !== 'completar' && pregunta.tipo !== 'ordenar' && pregunta.tipo !== 'relacionar' && pregunta.tipo !== 'clasificar') {
                opcionesHTML = '<div style="display: grid; gap: 0.5rem;">';
                pregunta.opciones.forEach((opcion, opIdx) => {
                    // Comparar directamente como lo hace el admin (sin parseInt)
                    const esRespuestaEstudiante = opIdx === pregunta.respuestaEstudianteIdx;
                    const esRespuestaCorrecta = opIdx === pregunta.respuestaCorrectaIdx;
                    let bgColor = '#f8fafc';
                    let borderColor = '#e2e8f0';
                    let label = '';
                    
                    if (esRespuestaCorrecta && esRespuestaEstudiante) {
                        bgColor = '#d1fae5';
                        borderColor = '#10b981';
                        label = '<span style="background: #10b981; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; margin-left: 0.5rem;">✓ TU RESPUESTA (CORRECTA)</span>';
                    } else if (esRespuestaEstudiante && !esCorrecta) {
                        bgColor = '#fee2e2';
                        borderColor = '#ef4444';
                        label = '<span style="background: #ef4444; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; margin-left: 0.5rem;">✗ TU RESPUESTA</span>';
                    } else if (esRespuestaCorrecta) {
                        bgColor = '#d1fae5';
                        borderColor = '#10b981';
                        label = '<span style="background: #10b981; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; margin-left: 0.5rem;">✓ CORRECTA</span>';
                    }
                    
                    opcionesHTML += '<div style="background: ' + bgColor + '; border: 2px solid ' + borderColor + '; padding: 0.75rem; border-radius: 6px;">' +
                        '<span style="font-weight: 500;">' + String.fromCharCode(65 + opIdx) + '.</span> ' + opcion + ' ' + label +
                    '</div>';
                });
                opcionesHTML += '</div>';
            } else if (pregunta.tipo === 'completar') {
                const estudiante = Array.isArray(pregunta.respuestaEstudiante) ? pregunta.respuestaEstudiante : [];
                const correcta = Array.isArray(pregunta.respuestasCorrectas) ? pregunta.respuestasCorrectas : [];
                opcionesHTML = '<div style="display: grid; gap: 0.75rem;">';
                opcionesHTML += '<div style="background: #f8fafc; border: 2px solid #e2e8f0; padding: 0.75rem; border-radius: 6px;"><strong>Tu respuesta:</strong><br>' + (estudiante.length ? estudiante.map((v, i) => '<div><strong>Blank ' + (i+1) + ':</strong> ' + (v || '<em>Sin respuesta</em>') + '</div>').join('') : '<div><em>Sin respuesta</em></div>') + '</div>';
                opcionesHTML += '<div style="background: #d1fae5; border: 2px solid #10b981; padding: 0.75rem; border-radius: 6px;"><strong>Respuestas correctas:</strong><br>' + (correcta.length ? correcta.map((v, i) => '<div><strong>Blank ' + (i+1) + ':</strong> ' + v + '</div>').join('') : '<div><em>Sin respuesta correcta</em></div>') + '</div>';
                opcionesHTML += '</div>';
            } else if (pregunta.tipo === 'relacionar' && Array.isArray(pregunta.pares)) {
                const estudiante = pregunta.respuestaEstudiante || {};
                const pares = pregunta.pares;
                const derechas = pregunta.derechas || pares.map(p => p.derecha);
                opcionesHTML = '<div style="display: grid; gap: 0.75rem;">';
                pares.forEach((par, i) => {
                    const selectedIdx = estudiante[i];
                    const selectedText = selectedIdx !== undefined && derechas[selectedIdx] ? derechas[selectedIdx] : '<em>Sin respuesta</em>';
                    const correctoText = par.derecha;
                    const isCorrect = selectedText === correctoText;
                    opcionesHTML += '<div style="background: ' + (isCorrect ? '#d1fae5' : '#fee2e2') + '; border: 2px solid ' + (isCorrect ? '#10b981' : '#ef4444') + '; padding: 0.75rem; border-radius: 6px;">' +
                        '<div><strong>' + par.izquierda + '</strong></div>' +
                        '<div>Tu respuesta: ' + selectedText + '</div>' +
                        '<div>Correcto: ' + correctoText + '</div>' +
                    '</div>';
                });
                opcionesHTML += '</div>';
            } else if (pregunta.tipo === 'clasificar' && Array.isArray(pregunta.elementos) && Array.isArray(pregunta.categorias)) {
                const estudiante = pregunta.respuestaEstudiante || {};
                opcionesHTML = '<div style="display: grid; gap: 0.75rem;">';
                pregunta.elementos.forEach((el, i) => {
                    const catIdx = estudiante[i];
                    const catText = catIdx !== undefined && pregunta.categorias[catIdx] ? pregunta.categorias[catIdx] : '<em>Sin respuesta</em>';
                    const correctoText = el.categoria || '<em>No definido</em>';
                    const isCorrect = catText === correctoText;
                    opcionesHTML += '<div style="background: ' + (isCorrect ? '#d1fae5' : '#fee2e2') + '; border: 2px solid ' + (isCorrect ? '#10b981' : '#ef4444') + '; padding: 0.75rem; border-radius: 6px;">' +
                        '<div><strong>' + el.texto + '</strong></div>' +
                        '<div>Tu categoría: ' + catText + '</div>' +
                        '<div>Correcta: ' + correctoText + '</div>' +
                    '</div>';
                });
                opcionesHTML += '</div>';
            } else if (pregunta.tipo === 'ordenar') {
                const estudiante = Array.isArray(pregunta.respuestaEstudiante) ? pregunta.respuestaEstudiante : [];
                const correcto = Array.isArray(pregunta.itemsCorrectos) ? pregunta.itemsCorrectos : (Array.isArray(pregunta.items) ? pregunta.items : []);
                opcionesHTML = '<div style="display: grid; gap: 0.75rem;">';
                opcionesHTML += '<div style="background: #f8fafc; border: 2px solid #e2e8f0; padding: 0.75rem; border-radius: 6px;"><strong>Tu orden:</strong><br>' + (estudiante.length ? estudiante.map((item, i) => '<div>' + (i + 1) + '. ' + item + '</div>').join('') : '<div><em>Sin respuesta</em></div>') + '</div>';
                opcionesHTML += '<div style="background: #d1fae5; border: 2px solid #10b981; padding: 0.75rem; border-radius: 6px;"><strong>Orden correcto:</strong><br>' + (correcto.length ? correcto.map((item, i) => '<div>' + (i + 1) + '. ' + item + '</div>').join('') : '<div><em>Sin respuesta correcta</em></div>') + '</div>';
                opcionesHTML += '</div>';
            } else if (pregunta.tipo === 'verdadero_falso') {
                const toBoolLabel = (value) => {
                    if (value === true || value === 'true' || value === 1 || value === '1') return 'Verdadero';
                    if (value === false || value === 'false' || value === 0 || value === '0') return 'Falso';
                    return '<em>Sin respuesta</em>';
                };
                const estudiante = pregunta.respuestaEstudiante;
                const correcto = pregunta.respuestaCorrecta !== undefined ? pregunta.respuestaCorrecta : pregunta.respuestaCorrectaIdx;
                opcionesHTML = '<div style="display: grid; gap: 0.75rem;">';
                opcionesHTML += '<div style="background: #f8fafc; border: 2px solid #e2e8f0; padding: 0.75rem; border-radius: 6px;"><strong>Tu respuesta:</strong> ' + toBoolLabel(estudiante) + '</div>';
                opcionesHTML += '<div style="background: #d1fae5; border: 2px solid #10b981; padding: 0.75rem; border-radius: 6px;"><strong>Correcto:</strong> ' + toBoolLabel(correcto) + '</div>';
                opcionesHTML += '</div>';
            } else {
                const estudianteTexto = formatAnswer(pregunta.respuestaEstudiante);
                const correctaTexto = formatAnswer(pregunta.respuestaCorrecta);
                opcionesHTML = '<div style="display: grid; gap: 0.5rem;">' +
                    '<div style="background: #fee2e2; border: 2px solid #ef4444; padding: 0.75rem; border-radius: 6px;">' +
                        '<strong>Tu respuesta:</strong> ' + estudianteTexto +
                    '</div>' +
                    '<div style="background: #d1e5; border: 2px solid #10b981; padding: 0.75rem; border-radius: 6px;">' +
                        '<strong>Respuesta correcta:</strong> ' + correctaTexto +
                    '</div>' +
                '</div>';
            }
            
            return '<div class="respuesta-item" style="background: ' + bgPregunta + '; border-left: 4px solid ' + borderPregunta + '; padding: 1rem; margin-bottom: 1rem; border-radius: 8px;">' +
                '<div class="respuesta-header" style="display: flex; justify-content: space-between; margin-bottom: 0.5rem;">' +
                    '<h4 style="margin: 0; color: #1e3a8a;">Pregunta ' + (index + 1) + '</h4>' +
                    '<span style="font-weight: bold; color: ' + colorStatus + ';">' + statusIcon + ' ' + statusText + '</span>' +
                '</div>' +
                '<div class="respuesta-content">' +
                    '<p style="font-weight: 500; color: #374151; margin-bottom: 1rem;">' + pregunta.pregunta + '</p>' +
                    opcionesHTML +
                '</div>' +
            '</div>';
        }
        
        const preguntasHTML = preguntasRecalculadas.length > 0 
            ? preguntasRecalculadas.map((p, i) => generarHTMLPregunta(p, i)).join('')
            : '<p style="text-align: center; color: #64748b; padding: 2rem;">No hay respuestas disponibles para mostrar</p>';
        
        // Crear el modal
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content respuestas-modal">
                <div class="modal-header">
                    <h2><i class="fas fa-eye"></i> ${cuestionarioData.titulo || 'Cuestionario'} - Revisión de Respuestas</h2>
                    <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                <div class="modal-body">
                    <div style="background: linear-gradient(135deg, #667eea, #764ba2); color: white; padding: 1rem; border-radius: 8px; margin-bottom: 1rem; text-align: center;">
                        <h3 style="margin: 0;">Calificación: ${calificacionRecalculada}%</h3>
                        <p style="margin: 0.5rem 0 0 0; opacity: 0.9;">${correctasCount} de ${totalAutoGradable} respuestas correctas (auto-evaluables)</p>
                    </div>
                    <div class="respuestas-container">
                        ${preguntasHTML}
                    </div>
                </div>
                <div class="modal-footer">
                    <button class="btn-secondary" onclick="this.closest('.modal-overlay').remove()">Cerrar</button>
                </div>
            </div>
        `;
        
        document.body.appendChild(modal);
        
        try {
            // Forzar estilos del modal para asegurar visibilidad
            modal.style.display = 'flex';
            modal.style.position = 'fixed';
            modal.style.top = '0';
            modal.style.left = '0';
            modal.style.width = '100%';
            modal.style.height = '100%';
            modal.style.background = 'rgba(0, 0, 0, 0.7)';
            modal.style.zIndex = '10000';
            modal.style.alignItems = 'center';
            modal.style.justifyContent = 'center';
            
            // Verificar nuevamente después de forzar estilos
            setTimeout(() => {
                const modalAfterForce = document.querySelector('.modal-overlay');
                if (modalAfterForce) {
                    // Logs de verificación silenciosos (solo en desarrollo)
                }
            }, 100);
        } catch (error) {
            console.error('Error in modal styling:', error);
        }
        
        // Prevenir scroll del body cuando el modal está abierto
        document.body.style.overflow = 'hidden';
        
        // Cerrar modal al hacer clic fuera
        modal.addEventListener('click', function(e) {
            if (e.target === modal) {
                modal.remove();
                document.body.style.overflow = '';
            }
        });
        
    } catch (error) {
        console.error('Error al cargar respuestas detalladas:', error);
        alert('Error al cargar las respuestas detalladas');
    }
}

async function loadVideos() {
    const container = document.getElementById('videosContainer');
    if (!container) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser || !currentUser.programa) {
            container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Usuario no válido</h3><p>Inicia sesión nuevamente</p></div>';
            return;
        }

        // Usar consultas optimizadas con filtro de programa
        const videosData = await window.queryOptimized('content', [
            where('programa', '==', currentUser.programa)
        ]);

        allVideos = [];
        videosData.forEach(video => {
            // Agregar campos calculados desde localStorage
            video.isWatched = localStorage.getItem(`video-${video.id}-watched`) === 'true';
            video.lastWatched = localStorage.getItem(`video-${video.id}-lastWatched`);
            video.progress = parseInt(localStorage.getItem(`video-${video.id}-progress`) || '0');
            allVideos.push(video);
        });

        // Obtener reintentos disponibles para este estudiante
        const reintentosDisponibles = await getReintentosDisponibles(currentUser.email);

        const filtered = filterByUserAccess(allVideos, reintentosDisponibles);
        filteredVideos = filtered;
        sortVideos();
        updateVideosStats();
        renderVideos();

    } catch (error) {
        console.error('Error al cargar videos:', error);
        container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Error al cargar videos</h3><p>Intenta recargar la página</p></div>';
    }
}

async function loadActividades(selectedModulo = null) {
    try {
        // Si no hay módulo seleccionado, mostrar selector de módulos
        if (!selectedModulo) {
            versionCargaActividades++;
            listenersActividades.forEach(unsubscribe => unsubscribe());
            listenersActividades = [];
            showModulosSelectorActividades();
            return;
        }

        // Cargar actividades y filtrar por módulo
        loadActividadesContent(selectedModulo);
    } catch (error) {
        console.error('Error al cargar actividades:', error);
        const container = document.getElementById('actividadesContainer');
        if (container) {
            container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Error al cargar actividades</h3><p>Intenta recargar la página</p></div>';
        }
    }
}

// Asignar función al objeto window para acceso global
window.loadActividades = loadActividades;

async function loadActividadesContent(selectedModulo) {
    const version = ++versionCargaActividades;
    listenersActividades.forEach(unsubscribe => unsubscribe());
    listenersActividades = [];
    currentActividadesPage = 1;
    console.log(`loadActividadesContent called with selectedModulo: ${selectedModulo}`);
    const container = document.getElementById('actividadesContainer');
    if (!container) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser || !currentUser.programa) {
            container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Usuario no válido</h3><p>Inicia sesión nuevamente</p></div>';
            return;
        }
        console.log(`Usuario programa: ${currentUser.programa}`);

        // Cargar actividades manuales desde 'activities'
        const actividadesSnap = await getDocs(query(collection(db, 'activities'), where('programa', '==', currentUser.programa)));
        const actividadesData = actividadesSnap.docs.map(d => ({ id: d.id, ...d.data() }));

        // Cargar actividades interactivas IA desde 'actividades_interactivas'
        const actividadesInteractivasData = [];
        const iaSnap = await getDocs(query(collection(db, 'actividades_interactivas'), where('programa', '==', currentUser.programa)));
        iaSnap.forEach(d => actividadesInteractivasData.push({ ...d.data(), id: d.id, esInteractiva: true }));
        if (version !== versionCargaActividades) return;

        // Filtrar actividades manuales por módulo en cliente
        const actividadesFiltradas = [];
        actividadesData.forEach(actividad => {
            if (actividad.visible === false || actividad.activa === false) return;
            console.log(`Actividad: ${actividad.titulo}, programa: ${actividad.programa}, modulo: ${actividad.modulo}`);
            // Si no tiene módulo asignado, mostrar en módulo 3 por defecto
            let actividadModulo = actividad.modulo;
            if (typeof actividadModulo === 'number') {
                actividadModulo = `modulo${actividadModulo}`;
            } else if (!actividadModulo) {
                actividadModulo = 'modulo3';
            }
            const selectedModuloStr = selectedModulo.toString();
            console.log(`ActividadModulo asignado: ${actividadModulo}, selectedModulo: ${selectedModuloStr}`);
            if (actividadModulo === selectedModuloStr) {
                actividadesFiltradas.push(actividad);
                console.log('Actividad incluida en filtro');
            } else {
                console.log('Actividad excluida del filtro');
            }
        });

        // Filtrar actividades interactivas IA por módulo
        actividadesInteractivasData.forEach(actividad => {
            if (actividad.visible === false || actividad.activa === false) return;
            let actividadModulo = actividad.modulo;
            if (typeof actividadModulo === 'number') {
                actividadModulo = `modulo${actividadModulo}`;
            } else if (!actividadModulo) {
                actividadModulo = 'modulo3';
            }
            if (actividadModulo === selectedModulo.toString()) {
                actividadesFiltradas.push(actividad);
            }
        });

        console.log(`Actividades filtradas para modulo ${selectedModulo}:`, actividadesFiltradas);

        console.log(`Cargando actividades para programa: ${currentUser.programa}, modulo: ${selectedModulo}`);
        console.log('Actividades encontradas:', actividadesFiltradas);

        allActividades = [];
        actividadesFiltradas.forEach(actividad => {
            actividad.isCompleted = !actividad.esInteractiva && localStorage.getItem(actividadStorageKey(actividad.id, 'completed')) === 'true';
            if (actividad.esInteractiva && !actividad.isCompleted) {
                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                if (currentUser?.email) {
                    const claveIA = `actividad-interactiva-resultado-${actividad.id}-${currentUser.email}`;
                    const resultadoIA = localStorage.getItem(claveIA);
                    if (resultadoIA) {
                        try {
                            actividad.isCompleted = JSON.parse(resultadoIA).aprobado === true;
                        } catch(e) {}
                    }
                }
            }
            actividad.lastCompleted = actividad.esInteractiva ? null : localStorage.getItem(actividadStorageKey(actividad.id, 'lastCompleted'));
            actividad.progress = actividad.esInteractiva ? 0 : parseInt(localStorage.getItem(actividadStorageKey(actividad.id, 'progress')) || '0');
            allActividades.push(actividad);
        });

        // Cargar estado de entregas con listener en tiempo real
        if (currentUser) {
            // Obtener reintentos disponibles para este estudiante
            const reintentosDisponibles = await getReintentosDisponibles(currentUser.email);
            if (version !== versionCargaActividades) return;
            
            const entregasQuery = query(collection(db, 'entregas'), where('estudianteId', '==', currentUser.email));
            listenersActividades.push(onSnapshot(entregasQuery, (snapshot) => {
                if (version !== versionCargaActividades) return;
                const entregasMap = {};
                snapshot.forEach(doc => {
                    const data = doc.data();
                    const anterior = entregasMap[data.actividadId];
                    if (!anterior || CharlotteCalificaciones.fecha(data) >= CharlotteCalificaciones.fecha(anterior)) {
                        entregasMap[data.actividadId] = data;
                    }
                });
                allActividades.forEach(actividad => {
                    if (actividad.esInteractiva) return;
                    const entrega = entregasMap[actividad.id];
                    if (entrega) {
                        actividad.isSubmitted = true;
                        actividad.isCompleted = entrega.calificada || false;
                        actividad.entrega = entrega;
                    } else {
                        actividad.isSubmitted = false;
                        actividad.isCompleted = localStorage.getItem(actividadStorageKey(actividad.id, 'completed')) === 'true';
                        actividad.entrega = null;
                    }
                });

                // Filtrar por acceso del usuario (ya filtrado por programa y módulo en la consulta)
                const filteredByAccess = filterByUserAccess(allActividades, reintentosDisponibles);

                filteredActividades = filteredByAccess;

                // Mostrar contenido de actividades
                document.getElementById('modulosSelectorActividades').style.display = 'none';
                document.getElementById('actividadesContent').style.display = 'block';

                // Push history state for the selected module
                window.history.pushState({page: 'estudiante', section: 'actividades', modulo: selectedModulo}, `${getModuloName(selectedModulo)} - Actividades`, 'estudiante.html');

                // Actualizar título
                const tituloElement = document.querySelector('#actividades .page-title');
                tituloElement.innerHTML = `<i class="fas fa-tasks"></i> ${getModuloName(selectedModulo)} - Actividades`;

                sortActividades();
                updateActividadesStats();
                renderActividades();
            }, (error) => {
                console.error('Error listening entregas:', error);
                container.innerHTML = '<div class="empty-state">No se pudieron cargar tus entregas. Intenta nuevamente.</div>';
            }));

            const entregasIAQuery = query(collection(db, 'entregas_interactivas'), where('estudianteId', '==', currentUser.email));
            listenersActividades.push(onSnapshot(entregasIAQuery, (snapshot) => {
                if (version !== versionCargaActividades) return;
                const entregasIAMap = {};
                snapshot.forEach(doc => {
                    const data = doc.data();
                    const anterior = entregasIAMap[data.actividadId];
                    if (!anterior || CharlotteCalificaciones.fecha(data) >= CharlotteCalificaciones.fecha(anterior)) {
                        entregasIAMap[data.actividadId] = data;
                    }
                });
                allActividades.forEach(actividad => {
                    if (actividad.esInteractiva) {
                        const entregaIA = entregasIAMap[actividad.id];
                        if (entregaIA) {
                            actividad.isSubmitted = true;
                            const nota = CharlotteCalificaciones.actividadNota(entregaIA);
                            actividad.isCompleted = nota !== null && nota >= (actividad.puntuacionMinima ?? 70);
                            actividad.entrega = entregaIA;
                        } else {
                            actividad.isSubmitted = false;
                            actividad.isCompleted = false;
                            if (!actividad.isCompleted) {
                                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                                if (currentUser?.email) {
                                    const claveIA = `actividad-interactiva-resultado-${actividad.id}-${currentUser.email}`;
                                    const resultadoIA = localStorage.getItem(claveIA);
                                    if (resultadoIA) {
                                        try {
                                            actividad.isCompleted = JSON.parse(resultadoIA).aprobado === true;
                                        } catch(e) {}
                                    }
                                }
                            }
                            actividad.entrega = null;
                        }
                    }
                });

                const filteredByAccess = filterByUserAccess(allActividades, reintentosDisponibles);
                filteredActividades = filteredByAccess;

                document.getElementById('modulosSelectorActividades').style.display = 'none';
                document.getElementById('actividadesContent').style.display = 'block';

                const tituloElement = document.querySelector('#actividades .page-title');
                if (tituloElement) tituloElement.innerHTML = `<i class="fas fa-tasks"></i> ${getModuloName(selectedModulo)} - Actividades`;

                sortActividades();
                updateActividadesStats();
                renderActividades();
            }, (error) => {
                console.error('Error listening entregas_interactivas:', error);
                container.innerHTML = '<div class="empty-state">No se pudieron cargar tus resultados interactivos. Intenta nuevamente.</div>';
            }));
        }

    } catch (error) {
        console.error('Error al cargar actividades:', error);
        container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Error al cargar actividades</h3><p>Intenta recargar la página</p></div>';
    }
}

async function loadMateriales() {
    const container = document.getElementById('materialesList');
    if (!container) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser || !currentUser.programa) {
            container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Usuario no válido</h3><p>Inicia sesión nuevamente</p></div>';
            return;
        }

        // Usar consultas optimizadas con filtro de programa
        const materialesData = await window.queryOptimized('materials', [
            where('programa', '==', currentUser.programa)
        ]);

        allMateriales = [];
        materialesData.forEach(material => {
            // Agregar campos calculados desde localStorage
            material.isDownloaded = localStorage.getItem(`material-${material.id}-downloaded`) === 'true';
            allMateriales.push(material);
        });

        // Obtener reintentos disponibles para este estudiante
        const reintentosDisponibles = await getReintentosDisponibles(currentUser.email);

        const filtered = filterByUserAccess(allMateriales, reintentosDisponibles);
        filteredMateriales = filtered;
        sortMateriales();
        updateMaterialesStats();
        renderMateriales();
    } catch (error) {
        console.error('Error al cargar materiales:', error);
        container.innerHTML = '<div class="empty-state"><i class="fas fa-folder-open"></i><h3>Error al cargar materiales</h3><p>Intenta recargar la página</p></div>';
    }
}

function sortMateriales() {
    filteredMateriales.sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
}

function updateMaterialesStats() {
    // Opcional: agregar estadísticas
}

function renderMateriales() {
    const container = document.getElementById('materialesList');
    if (!container) return;

    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-user-times"></i><h3>Acceso requerido</h3><p>Inicia sesión para ver los materiales disponibles.</p></div>';
        return;
    }

    container.className = `clases-container grid-view`;
    const escapeHtml = window.VideoUtils.escapeHtml;

    container.innerHTML = filteredMateriales.map((material, index) => {
        const fecha = material.fecha ? new Date(material.fecha).toLocaleDateString('es-ES') : 'Sin fecha';
        const tipoIcon = material.tipo === 'pdf' ? '📄' : material.tipo === 'docx' ? '📗' : material.tipo === 'video' ? '🎥' : material.tipo === 'link' ? '🔗' : material.tipo === 'imagen' ? '🖼️' : '📎';
        const tamanoText = material.tamano > 0 ? `${material.tamano} MB` : '';
        const isNew = material.fecha && (new Date() - new Date(material.fecha)) < (7 * 24 * 60 * 60 * 1000); // 7 días
        const archivoDrive = material.almacenamiento === 'drive';
        const archivoDirecto = Boolean(material.storagePath);
        const urlValida = archivoDrive ? esArchivoDrive(material) : archivoDirecto ? esUrlArchivoMaterial(material) : isValidUrl(material.url);
        const tieneVisor = archivoDrive || (archivoDirecto && ['pdf', 'video', 'imagen'].includes(material.tipo));

        return `
        <div class="clase-card grid-view ${isNew ? 'new' : ''}">
            <div class="clase-header">
                <div class="clase-title">
                    ${tipoIcon} ${escapeHtml(material.titulo)}
                </div>
                <div class="clase-meta">
                    <div class="meta-item"><i class="fas fa-calendar"></i> ${fecha}</div>
                    ${tamanoText ? `<div class="meta-item"><i class="fas fa-file"></i> ${escapeHtml(tamanoText)}</div>` : ''}
                    ${material.nombreArchivo ? `<div class="meta-item"><i class="fas fa-paperclip"></i> ${escapeHtml(material.nombreArchivo)}</div>` : ''}
                    ${archivoDrive ? '<div class="meta-item"><i class="fas fa-lock"></i> Acceso restringido con tu cuenta de Google</div>' : ''}
                </div>
            </div>
            <div class="clase-content">
                <div class="clase-description">
                    ${escapeHtml(material.descripcion || 'Sin descripción')}
                </div>
                <div class="clase-actions">
                    ${urlValida && tieneVisor ? `
                        <button type="button" class="btn-primary-clase" onclick="abrirMaterial(${index})">
                            <i class="fas fa-eye"></i> Ver material
                        </button>
                    ` : urlValida ? `
                        <a href="${escapeHtml(material.url)}" target="_blank" class="btn-primary-clase material-link" data-index="${index}" rel="noopener noreferrer">
                            <i class="fas fa-${material.tipo === 'video' ? 'play' : material.tipo === 'link' ? 'external-link-alt' : 'download'}"></i>
                            ${material.tipo === 'video' ? 'Ver Video' : material.tipo === 'link' ? 'Abrir Enlace' : 'Abrir o descargar material'}
                        </a>
                    ` : `
                        <div class="material-error">
                            <button class="btn-primary-clase btn-disabled" disabled>
                                <i class="fas fa-exclamation-triangle"></i> Material no disponible
                            </button>
                            <small class="error-hint">
                                El archivo o enlace no está disponible.
                            </small>
                        </div>
                    `}
                </div>
            </div>
        </div>
        `;
    }).join('');

    container.querySelectorAll('.material-link').forEach(link => {
        link.addEventListener('click', () => markAsDownloaded(filteredMateriales[Number(link.dataset.index)].id));
    });

    if (filteredMateriales.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-folder-open"></i><h3>No hay materiales disponibles</h3><p>No se encontraron materiales que coincidan con tu búsqueda.</p></div>';
    }
}

function esArchivoDrive(material) {
    return material.almacenamiento === 'drive' && typeof material.driveFileId === 'string' &&
        /^[A-Za-z0-9_-]{10,200}$/.test(material.driveFileId) &&
        material.url === `https://drive.google.com/file/d/${material.driveFileId}/view`;
}

function esUrlArchivoMaterial(material) {
    if (typeof material.url !== 'string' || typeof material.storagePath !== 'string' ||
        !/^materiales\/[A-Za-z0-9]+$/.test(material.storagePath)) return false;
    let url;
    try {
        url = new URL(material.url);
    } catch (error) {
        return false;
    }
    const bucket = window.FIREBASE_CONFIG.storageBucket;
    const ruta = `/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(material.storagePath)}`;
    return url.protocol === 'https:' && url.hostname === 'firebasestorage.googleapis.com' && url.pathname === ruta;
}

function abrirMaterial(index) {
    const material = filteredMateriales[index];
    const archivoDrive = material && esArchivoDrive(material);
    if (!material || (!archivoDrive && (!esUrlArchivoMaterial(material) || !['pdf', 'video', 'imagen'].includes(material.tipo)))) {
        alert('Este material no está disponible.');
        return;
    }

    const dialog = document.getElementById('materialViewer');
    const body = document.getElementById('materialViewerBody');
    const title = document.getElementById('materialViewerTitle');
    const link = document.getElementById('materialViewerLink');
    title.textContent = material.titulo || 'Material de estudio';
    link.href = material.url;
    link.textContent = archivoDrive ? 'Abrir en Drive / Iniciar sesión con Google' : 'Abrir archivo en otra pestaña';

    const element = document.createElement(archivoDrive || material.tipo === 'pdf' ? 'iframe' : material.tipo === 'video' ? 'video' : 'img');
    element.src = archivoDrive ? `https://drive.google.com/file/d/${material.driveFileId}/preview` : material.url;
    if (archivoDrive || material.tipo === 'pdf') {
        element.title = title.textContent;
        element.setAttribute('sandbox', archivoDrive
            ? 'allow-scripts allow-same-origin allow-popups allow-forms allow-popups-to-escape-sandbox'
            : 'allow-scripts allow-same-origin');
    } else if (material.tipo === 'video') {
        element.controls = true;
    } else {
        element.alt = title.textContent;
    }
    if (!archivoDrive && material.tipo !== 'pdf') {
        element.onerror = () => { body.textContent = 'No se pudo mostrar el archivo. Intenta abrirlo en otra pestaña.'; };
    }
    body.replaceChildren(element);
    document.getElementById('materialViewerClose').onclick = () => dialog.close();
    dialog.onclose = () => body.replaceChildren();
    dialog.showModal();
    markAsDownloaded(material.id);
}

function markAsDownloaded(materialId) {
    // Marcar como descargado/visto y completado
    localStorage.setItem(`material-${materialId}-downloaded`, 'true');
    localStorage.setItem(`material-${materialId}-completed`, 'true');

    // Registrar la fecha de último acceso
    localStorage.setItem(`material-${materialId}-lastAccess`, new Date().toISOString());

    // Actualizar dashboard si está visible
    updateDashboard();
}

function isValidUrl(url) {
    if (!url || typeof url !== 'string') {
        return false;
    }

    // Trim whitespace
    url = url.trim();

    if (url === '') {
        return false;
    }

    // Check if it's a relative URL (starts with /)
    if (url.startsWith('/')) {
        return true;
    }

    // Check if it's a protocol-relative URL (starts with //)
    if (url.startsWith('//')) {
        return true;
    }

    try {
        const urlObj = new URL(url);

        // Check if it has a valid protocol
        if (!['http:', 'https:', 'ftp:', 'mailto:'].includes(urlObj.protocol)) {
            return false;
        }

        return true;
    } catch (error) {
        return false;
    }
}

function volverAModulos() {
    // Mostrar el selector de módulos
    document.getElementById('modulosSelector').style.display = 'block';
    document.getElementById('clasesContent').style.display = 'none';
    const tituloElement = document.querySelector('#clases .page-title');
    tituloElement.innerHTML = '<i class="fas fa-book-open"></i> Mis Clases';
    // Llamar a loadClases para asegurar que se cargue el selector
    loadClases();
}

function showModulosSelectorActividades() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
    const programa = currentUser.programa || '';
    
    // Determinar el programa de manera más flexible
    let programaNormalizado = 'Panadería y Pastelería'; // Default
    
    if (programa.toLowerCase().includes('belleza')) {
        programaNormalizado = 'Belleza Integral';
    } else if (programa.toLowerCase().includes('asesoría') || programa.toLowerCase().includes('asesoria')) {
        programaNormalizado = 'Asesoría Técnica';
    } else if (programa.toLowerCase().includes('panadería') || programa.toLowerCase().includes('panaderia') || programa.toLowerCase().includes('pastelería') || programa.toLowerCase().includes('pasteleria')) {
        programaNormalizado = 'Panadería y Pastelería';
    }
    
    // Definir módulos según el programa
    const modulosPorPrograma = {
        'Panadería y Pastelería': [
            { id: 'modulo1', icon: 'fa-bread-slice', nombre: 'Módulo 1', descripcion: 'Panadería', color: '#667eea' },
            { id: 'modulo2', icon: 'fa-cookie-bite', nombre: 'Módulo 2', descripcion: 'Galletaría', color: '#f093fb' },
            { id: 'modulo3', icon: 'fa-birthday-cake', nombre: 'Módulo 3', descripcion: 'Pastelería', color: '#4facfe' },
            { id: 'modulo4', icon: 'fa-utensils', nombre: 'Módulo 4', descripcion: 'Repostería', color: '#43e97b' }
        ],
        'Belleza Integral': [
            { id: 'modulo1', icon: 'fa-eye', nombre: 'Módulo 1', descripcion: 'Diseño de Mirada', color: '#ec4899' },
            { id: 'modulo2', icon: 'fa-magic', nombre: 'Módulo 2', descripcion: 'Maquillaje', color: '#f472b6' },
            { id: 'modulo3', icon: 'fa-cut', nombre: 'Módulo 3', descripcion: 'Estilismo', color: '#a855f7' },
            { id: 'modulo4', icon: 'fa-hand-sparkles', nombre: 'Módulo 4', descripcion: 'Nails Designer', color: '#8b5cf6' }
        ],
        'Asesoría Técnica': [
            { id: 'modulo1', icon: 'fa-chalkboard-teacher', nombre: 'Módulo 1', descripcion: 'Fundamentos', color: '#3b82f6' },
            { id: 'modulo2', icon: 'fa-chart-line', nombre: 'Módulo 2', descripcion: 'Estrategias', color: '#6366f1' },
            { id: 'modulo3', icon: 'fa-users', nombre: 'Módulo 3', descripcion: 'Gestión', color: '#8b5cf6' },
            { id: 'modulo4', icon: 'fa-award', nombre: 'Módulo 4', descripcion: 'Especialización', color: '#a855f7' }
        ]
    };
    
    const modulos = modulosPorPrograma[programaNormalizado] || modulosPorPrograma['Panadería y Pastelería'];
    
    const container = document.getElementById('modulosSelectorActividades');
    container.innerHTML = `
        <div style="text-align: center; padding: 2rem;">
            <h3 style="color: #1e3a8a; margin-bottom: 0.5rem;"><i class="fas fa-layer-group"></i> Selecciona un Módulo</h3>
            <p style="color: #6b7280; margin-bottom: 2rem;">${programa}</p>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1rem; max-width: 800px; margin: 0 auto;">
                ${modulos.map(m => `
                    <div class="modulo-card" data-modulo="${m.id}" style="background: linear-gradient(135deg, ${m.color} 0%, ${m.color}dd 100%);">
                        <i class="fas ${m.icon}"></i>
                        <h4>${m.nombre}</h4>
                        <p>${m.descripcion}</p>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
    
    // Agregar event listeners para los clics
    const cards = container.querySelectorAll('.modulo-card');
    cards.forEach(card => {
        card.addEventListener('click', () => {
            const modulo = card.getAttribute('data-modulo');
            window.loadActividades(modulo);
        });
        card.addEventListener('mouseenter', () => card.style.transform = 'translateY(-5px)');
        card.addEventListener('mouseleave', () => card.style.transform = 'translateY(0)');
    });
}

function volverAModulosActividades() {
    // Mostrar el selector de módulos
    document.getElementById('modulosSelectorActividades').style.display = 'block';
    document.getElementById('actividadesContent').style.display = 'none';
    const tituloElement = document.querySelector('#actividades .page-title');
    tituloElement.innerHTML = '<i class="fas fa-tasks"></i> Actividades';
    // Llamar a loadActividades para asegurar que se cargue el selector
    loadActividades();
}

function getModuloName(moduloKey) {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
    const programa = currentUser.programa || '';
    
    // Determinar el programa de manera más flexible
    let programaNormalizado = 'Panadería y Pastelería'; // Default
    
    if (programa.toLowerCase().includes('belleza')) {
        programaNormalizado = 'Belleza Integral';
    } else if (programa.toLowerCase().includes('asesoría') || programa.toLowerCase().includes('asesoria')) {
        programaNormalizado = 'Asesoría Técnica';
    } else if (programa.toLowerCase().includes('panadería') || programa.toLowerCase().includes('panaderia') || programa.toLowerCase().includes('pastelería') || programa.toLowerCase().includes('pasteleria')) {
        programaNormalizado = 'Panadería y Pastelería';
    }
    
    const modulosPorPrograma = {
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
    
    const modulos = modulosPorPrograma[programaNormalizado] || modulosPorPrograma['Panadería y Pastelería'];
    return modulos[moduloKey] || moduloKey;
}

// =================== FUNCIONES DE MATERIALES ===================
async function filterMaterialesByCategory(category) {
    switch (category) {
        case 'recientes':
            filteredMateriales = allMateriales.filter(material =>
                material.fecha && (new Date() - new Date(material.fecha)) < (30 * 24 * 60 * 60 * 1000) // 30 días
            );
            break;
        case 'pdf':
            filteredMateriales = allMateriales.filter(material => material.tipo === 'pdf');
            break;
        case 'video':
            filteredMateriales = allMateriales.filter(material => material.tipo === 'video');
            break;
        case 'documento':
            filteredMateriales = allMateriales.filter(material => material.tipo === 'docx');
            break;
        default:
            filteredMateriales = [...allMateriales];
    }

    // Obtener reintentos disponibles para este estudiante
    const reintentosDisponibles = getReintentosFromCache();

    // Aplicar filtro de programa
    filteredMateriales = filterByUserAccess(filteredMateriales, reintentosDisponibles);
    sortMateriales();
    renderMateriales();
}

async function filterMateriales() {
    const searchTerm = document.getElementById('materialesSearch')?.value.toLowerCase() || '';

    if (!searchTerm) {
        filteredMateriales = [...allMateriales];
    } else {
        filteredMateriales = allMateriales.filter(material =>
            material.titulo.toLowerCase().includes(searchTerm) ||
            (material.descripcion && material.descripcion.toLowerCase().includes(searchTerm))
        );
    }

    // Obtener reintentos disponibles para este estudiante
    const reintentosDisponibles = getReintentosFromCache();

    // Aplicar filtro de programa
    filteredMateriales = filterByUserAccess(filteredMateriales, reintentosDisponibles);
    sortMateriales();
    renderMateriales();
}

// =================== CLASES ===================
// Variables globales para las clases
let allClases = [];
let filteredClases = [];
let currentViewMode = 'grid';
let currentPage = 1;
let itemsPerPage = 12;
let currentFilter = 'all';
let currentSort = 'fecha-desc';

// =================== MATERIALES ===================
// Variables globales para los materiales
let allMateriales = [];
let filteredMateriales = [];

// =================== CLASES MEJORADAS ===================
async function loadClases(selectedModulo = null) {
    try {
        // Si no hay módulo seleccionado, mostrar selector de módulos
        if (!selectedModulo) {
            showModulosSelectorEstudiante();
            return;
        }

        // Cargar clases y filtrar por módulo
        loadClasesByModulo(selectedModulo);
    } catch (error) {
        console.error('Error al cargar clases:', error);
        const container = document.getElementById('clasesContainer');
        if (container) {
            container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Error al cargar clases</h3><p>Intenta recargar la página</p></div>';
        }
    }
}

// Asignar función al objeto window para acceso global
window.loadClases = loadClases;

async function loadClasesByModulo(selectedModulo) {
    const container = document.getElementById('clasesContainer');
    if (!container) return;

    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser || !currentUser.programa) {
            container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Usuario no válido</h3><p>Inicia sesión nuevamente</p></div>';
            return;
        }

        // Usar consultas optimizadas con filtros
        const clasesData = await window.queryOptimized('classes', [
            where('programa', '==', currentUser.programa),
            where('modulo', '==', selectedModulo)
        ]);

        allClases = [];
        const ahora = Date.now();
        
        clasesData.forEach(clase => {
            // === FILTRO DE VISIBILIDAD Y FECHAS (BLOQUE 1) ===
            const esVisible = clase.visible !== false; // Por defecto visible
            // Acepta: 'publicada', 'publicado', o vacío (clases creadas antes del campo estado)
            const estadoNormalizado = normalizeVisibilityValue(clase.estado);
            const estadoPublicada = !estadoNormalizado || estadoNormalizado === 'publicada' || estadoNormalizado === 'publicado';
            const fechaPublicacion = clase.fechaPublicacion ? clase.fechaPublicacion : 0;
            const fechaFinalizacion = clase.fechaFinalizacion ? clase.fechaFinalizacion : Infinity;

            console.log(`📋 Clase "${clase.titulo}" | estado: "${clase.estado}" (normalizado: "${estadoNormalizado}") | visible: ${clase.visible} (esVisible: ${esVisible}) | estadoPublicada: ${estadoPublicada} | visiblePara: ${JSON.stringify(clase.visiblePara)} | sedes: ${JSON.stringify(clase.sedes)} | horarios: ${JSON.stringify(clase.horarios)}`);
            
            // Si no es visible o no está publicada, excluir
            // estadoPublicada = true si: estado vacío (compatibilidad), 'publicada' o 'publicado'
            if (!esVisible || !estadoPublicada) {
                console.log(`❌ BLOQUE1 — Clase "${clase.titulo}" excluida (estado: "${clase.estado}", esVisible: ${esVisible})`);
                return; // Saltar esta clase
            }
            
            // Si el tiempo actual está fuera del rango de fechas, excluir
            if (ahora < fechaPublicacion) {
                console.log(`⏳ Clase "${clase.titulo}" se publicará a las ${new Date(fechaPublicacion).toLocaleString()}`);
                return; // No ha llegado la hora aún
            }
            
            if (ahora > fechaFinalizacion) {
                console.log(`❌ Clase "${clase.titulo}" fue despublicada el ${new Date(fechaFinalizacion).toLocaleString()}`);
                return; // Ha pasado la fecha límite
            }
            
            // Agregar campos calculados desde localStorage
            clase.isCompleted = localStorage.getItem(`clase-${clase.id}-completed`) === 'true';
            clase.isRead = localStorage.getItem(`clase-${clase.id}-read`) === 'true';
            clase.lastRead = localStorage.getItem(`clase-${clase.id}-lastRead`);
            clase.progress = parseInt(localStorage.getItem(`clase-${clase.id}-progress`) || '0');
            
            // === VALIDACIÓN DE PREREQUISITOS (BLOQUE 2) ===
            clase.prerequisitosCompletos = true;
            if (clase.prerequisitos && clase.prerequisitos.length > 0) {
                clase.prerequisitosCompletos = clase.prerequisitos.every(prereqId => 
                    localStorage.getItem(`clase-${prereqId}-completed`) === 'true'
                );
            }
            
            allClases.push(clase);
        });

        // Obtener reintentos disponibles para este estudiante
        const reintentosDisponibles = await getReintentosDisponibles(currentUser.email);

        // Filtrar por acceso del usuario (sede, horario, etc.)
        const filteredByAccess = filterByUserAccess(allClases, reintentosDisponibles);

        filteredClases = filteredByAccess;

        // Mostrar contenido de clases
        document.getElementById('modulosSelector').style.display = 'none';
        document.getElementById('clasesContent').style.display = 'block';

        // Push history state for the selected module
        window.history.pushState({page: 'estudiante', section: 'clases', modulo: selectedModulo}, `${getModuloName(selectedModulo)} - Mis Clases`, 'estudiante.html');

        // Actualizar título
        const tituloElement = document.querySelector('#clases .page-title');
        tituloElement.innerHTML = `<i class="fas fa-book-open"></i> ${getModuloName(selectedModulo)} - Mis Clases`;

        sortClases();
        updateClasesStats();
        renderClases();
        if (typeof window.loadClasesInteractivasPorModulo === 'function') {
            window.loadClasesInteractivasPorModulo(selectedModulo);
        } else {
            document.getElementById('clasesInteractivasModuloContainer').textContent =
                'No se pudieron cargar las clases interactivas. Recarga la página.';
        }

    } catch (error) {
        console.error('Error al cargar clases:', error);
        container.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><h3>Error al cargar clases</h3><p>Intenta recargar la página</p></div>';
    }
}

function showModulosSelectorEstudiante() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
    const programa = currentUser.programa || '';
    
    // Determinar el programa de manera más flexible
    let programaNormalizado = 'Panadería y Pastelería'; // Default
    
    if (programa.toLowerCase().includes('belleza')) {
        programaNormalizado = 'Belleza Integral';
    } else if (programa.toLowerCase().includes('asesoría') || programa.toLowerCase().includes('asesoria')) {
        programaNormalizado = 'Asesoría Técnica';
    } else if (programa.toLowerCase().includes('panadería') || programa.toLowerCase().includes('panaderia') || programa.toLowerCase().includes('pastelería') || programa.toLowerCase().includes('pasteleria')) {
        programaNormalizado = 'Panadería y Pastelería';
    }
    
    // Definir módulos según el programa
    const modulosPorPrograma = {
        'Panadería y Pastelería': [
            { id: 'modulo1', icon: 'fa-bread-slice', nombre: 'Módulo 1', descripcion: 'Panadería', color: '#667eea' },
            { id: 'modulo2', icon: 'fa-cookie-bite', nombre: 'Módulo 2', descripcion: 'Galletaría', color: '#f093fb' },
            { id: 'modulo3', icon: 'fa-birthday-cake', nombre: 'Módulo 3', descripcion: 'Pastelería', color: '#4facfe' },
            { id: 'modulo4', icon: 'fa-utensils', nombre: 'Módulo 4', descripcion: 'Repostería', color: '#43e97b' }
        ],
        'Belleza Integral': [
            { id: 'modulo1', icon: 'fa-eye', nombre: 'Módulo 1', descripcion: 'Diseño de Mirada', color: '#ec4899' },
            { id: 'modulo2', icon: 'fa-magic', nombre: 'Módulo 2', descripcion: 'Maquillaje', color: '#f472b6' },
            { id: 'modulo3', icon: 'fa-cut', nombre: 'Módulo 3', descripcion: 'Estilismo', color: '#a855f7' },
            { id: 'modulo4', icon: 'fa-hand-sparkles', nombre: 'Módulo 4', descripcion: 'Nails Designer', color: '#8b5cf6' }
        ],
        'Asesoría Técnica': [
            { id: 'modulo1', icon: 'fa-chalkboard-teacher', nombre: 'Módulo 1', descripcion: 'Fundamentos', color: '#3b82f6' },
            { id: 'modulo2', icon: 'fa-chart-line', nombre: 'Módulo 2', descripcion: 'Estrategias', color: '#6366f1' },
            { id: 'modulo3', icon: 'fa-users', nombre: 'Módulo 3', descripcion: 'Gestión', color: '#8b5cf6' },
            { id: 'modulo4', icon: 'fa-award', nombre: 'Módulo 4', descripcion: 'Especialización', color: '#a855f7' }
        ]
    };
    
    const modulos = modulosPorPrograma[programaNormalizado] || modulosPorPrograma['Panadería y Pastelería'];
    
    const container = document.getElementById('modulosSelector');
    container.innerHTML = `
        <div style="text-align: center; padding: 2rem;">
            <h3 style="color: #1e3a8a; margin-bottom: 0.5rem;"><i class="fas fa-layer-group"></i> Selecciona un Módulo</h3>
            <p style="color: #6b7280; margin-bottom: 2rem;">${programa}</p>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1rem; max-width: 800px; margin: 0 auto;">
                ${modulos.map(m => `
                    <div class="modulo-card" data-modulo="${m.id}" style="background: linear-gradient(135deg, ${m.color} 0%, ${m.color}dd 100%);">
                        <i class="fas ${m.icon}"></i>
                        <h4>${m.nombre}</h4>
                        <p>${m.descripcion}</p>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
    
    // Agregar event listeners para los clics
    const cards = container.querySelectorAll('.modulo-card');
    cards.forEach(card => {
        card.addEventListener('click', () => {
            const modulo = card.getAttribute('data-modulo');
            window.loadClases(modulo);
        });
        card.addEventListener('mouseenter', () => card.style.transform = 'translateY(-5px)');
        card.addEventListener('mouseleave', () => card.style.transform = 'translateY(0)');
    });
}

function updateClasesStats() {
    const total = filteredClases.length;
    const leidas = filteredClases.filter(c => c.isRead).length;
    const progreso = total > 0 ? Math.round((leidas / total) * 100) : 0;

    const totalElement = document.getElementById('totalClasesCount');
    const leidasElement = document.getElementById('leidasCount');
    const progresoElement = document.getElementById('progresoCount');
    
    if (totalElement) totalElement.textContent = total;
    if (leidasElement) leidasElement.textContent = leidas;
    if (progresoElement) progresoElement.textContent = progreso + '%';
}

// =================== RECURSOS PREMIUM ===================

function renderClases() {
    const container = document.getElementById('clasesContainer');
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    const clasesToShow = filteredClases.slice(startIndex, endIndex);

    if (clasesToShow.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-book-open"></i><h3>No hay clases disponibles</h3><p>No se encontraron clases que coincidan con tu búsqueda.</p></div>';
        const paginationEl = document.getElementById('clasesPagination');
        if (paginationEl) paginationEl.style.display = 'none';
        return;
    }

    container.className = `clases-container ${currentViewMode}-view`;

    container.innerHTML = clasesToShow.map(clase => {
        const fecha = clase.fechaCreacion ? new Date(clase.fechaCreacion).toLocaleDateString('es-ES') : 'Sin fecha';
        const isNew = clase.fechaCreacion && (new Date() - new Date(clase.fechaCreacion)) < (7 * 24 * 60 * 60 * 1000); // 7 días
        const tags = clase.tags ? clase.tags.split(',').map(tag => tag.trim()) : [];

        return `
            <div class="clase-card ${currentViewMode === 'list' ? 'list-view' : ''} ${clase.isCompleted ? 'completed' : ''} ${isNew ? 'new' : ''}" data-id="${clase.id}">
                <div class="clase-header">
                    <h3 class="clase-title">
                        <i class="fas fa-book-open"></i>
                        ${clase.titulo}
                    </h3>
                    <div class="clase-meta">
                        <span class="meta-item">
                            <i class="fas fa-calendar"></i>
                            ${fecha}
                        </span>
                        <span class="meta-item">
                            <i class="fas fa-graduation-cap"></i>
                            ${clase.programa || 'General'}
                        </span>
                        ${clase.duracion ? `<span class="meta-item"><i class="fas fa-clock"></i> ${clase.duracion}</span>` : ''}
                    </div>
                </div>

                <div class="clase-content">
                    <p class="clase-description">${clase.descripcion || 'Sin descripción disponible.'}</p>

                    ${tags.length > 0 ? `
                        <div class="clase-tags">
                            ${tags.map(tag => `<span class="clase-tag">${tag}</span>`).join('')}
                        </div>
                    ` : ''}

                    <div class="clase-progress">
                        <div class="progress-bar" style="width: ${clase.progress}%"></div>
                    </div>

                    <div class="clase-actions">
                        <button class="btn-primary-clase" onclick="openModal('clase', '${clase.id}')">
                            <i class="fas fa-eye"></i>
                            ${clase.isRead ? 'Revisar' : 'Leer'}
                        </button>
                        <button class="btn-secondary-clase" onclick="toggleClaseCompleted('${clase.id}')">
                            <i class="fas fa-${clase.isCompleted ? 'check-circle' : 'circle'}"></i>
                            ${clase.isCompleted ? 'Completada' : 'Marcar como leída'}
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    updatePagination();
}

function updatePagination() {
    const totalPages = Math.ceil(filteredClases.length / itemsPerPage);
    const pagination = document.getElementById('clasesPagination');

    if (!pagination) return;

    if (totalPages <= 1) {
        pagination.style.display = 'none';
        return;
    }

    pagination.style.display = 'flex';
    
    const currentPageEl = document.getElementById('currentPage');
    const totalPagesEl = document.getElementById('totalPages');
    const prevPageEl = document.getElementById('prevPage');
    const nextPageEl = document.getElementById('nextPage');
    
    if (currentPageEl) currentPageEl.textContent = currentPage;
    if (totalPagesEl) totalPagesEl.textContent = totalPages;
    if (prevPageEl) prevPageEl.disabled = currentPage === 1;
    if (nextPageEl) nextPageEl.disabled = currentPage === totalPages;
}

function changePage(direction) {
    const totalPages = Math.ceil(filteredClases.length / itemsPerPage);
    currentPage += direction;

    if (currentPage < 1) currentPage = 1;
    if (currentPage > totalPages) currentPage = totalPages;

    renderClases();
}

function setViewMode(mode) {
    currentViewMode = mode;
    document.querySelectorAll('.view-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`[onclick="setViewMode('${mode}')"]`).classList.add('active');
    renderClases();
}

function filterByCategory(category) {
    currentFilter = category;
    document.querySelectorAll('.filter-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelector(`[onclick="filterByCategory('${category}')"]`).classList.add('active');

    switch (category) {
        case 'recientes':
            filteredClases = filteredClases.filter(clase =>
                clase.fechaCreacion && (new Date() - new Date(clase.fechaCreacion)) < (30 * 24 * 60 * 60 * 1000)
            );
            break;
        case 'no-leidas':
            filteredClases = filteredClases.filter(clase => !clase.isRead);
            break;
        case 'completadas':
            filteredClases = filteredClases.filter(clase => clase.isCompleted);
            break;
        default:
            // Ya está filtrado por programa desde loadClases
            break;
    }
    currentPage = 1;
    sortClases();
    renderClases();
}

function filterClases() {
    const searchTerm = document.getElementById('clasesSearch').value.toLowerCase();

    // Guardar referencia a las clases filtradas por programa antes de aplicar búsqueda
    const programFilteredClases = [...filteredClases];

    if (!searchTerm) {
        filteredClases = [...programFilteredClases];
    } else {
        filteredClases = programFilteredClases.filter(clase =>
            clase.titulo.toLowerCase().includes(searchTerm) ||
            (clase.descripcion && clase.descripcion.toLowerCase().includes(searchTerm)) ||
            (clase.tags && clase.tags.toLowerCase().includes(searchTerm))
        );
    }

    // Aplicar filtro de programa
    filteredClases = filterByUserAccess(filteredClases);
    currentPage = 1;
    sortClases();
    renderClases();
}

function sortClases() {
    const sortElement = document.getElementById('sortClases');
    if (!sortElement) return; // Si no existe el elemento, no hacer nada
    
    const sortBy = sortElement.value;

    filteredClases.sort((a, b) => {
        switch (sortBy) {
            case 'fecha-desc':
                return new Date(b.fechaCreacion || 0) - new Date(a.fechaCreacion || 0);
            case 'fecha-asc':
                return new Date(a.fechaCreacion || 0) - new Date(b.fechaCreacion || 0);
            case 'titulo-asc':
                return a.titulo.localeCompare(b.titulo);
            case 'titulo-desc':
                return b.titulo.localeCompare(a.titulo);
            default:
                return 0;
        }
    });

    renderClases();
}

function toggleClaseCompleted(claseId) {
    const clase = allClases.find(c => c.id === claseId);
    if (!clase) return;

    clase.isCompleted = !clase.isCompleted;
    clase.isRead = true;
    clase.progress = clase.isCompleted ? 100 : Math.max(clase.progress, 50);

    // Guardar en localStorage
    localStorage.setItem(`clase-${claseId}-completed`, clase.isCompleted);
    localStorage.setItem(`clase-${claseId}-read`, clase.isRead);
    localStorage.setItem(`clase-${claseId}-progress`, clase.progress);
    localStorage.setItem(`clase-${claseId}-lastRead`, new Date().toISOString());

    updateClasesStats();
    renderClases();
}

// =================== VIDEOS ===================
// Variables globales para los videos
let allVideos = [];
let filteredVideos = [];
let currentVideosViewMode = 'grid';
let currentVideosPage = 1;
let itemsPerVideosPage = 12;
let currentVideosFilter = 'all';
let currentVideosSort = 'fecha-desc';

// Funciones para videos
function updateVideosStats() {
    const total = filteredVideos.length;
    const vistas = filteredVideos.filter(v => v.isWatched).length;
    const progreso = total > 0 ? Math.round((vistas / total) * 100) : 0;
    
    const totalElement = document.getElementById('totalVideosCount');
    const vistasElement = document.getElementById('vistasCount');
    const progresoElement = document.getElementById('progresoVideosCount');
    
    if (totalElement) totalElement.textContent = total;
    if (vistasElement) vistasElement.textContent = vistas;
    if (progresoElement) progresoElement.textContent = progreso + '%';
}

function renderVideos() {
    const container = document.getElementById('videosContainer');
    const startIndex = (currentVideosPage - 1) * itemsPerVideosPage;
    const endIndex = startIndex + itemsPerVideosPage;
    const videosToShow = filteredVideos.slice(startIndex, endIndex);

    if (videosToShow.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-play-circle"></i><h3>No hay videos disponibles</h3><p>No se encontraron videos que coincidan con tu búsqueda.</p></div>';
        const paginationEl = document.getElementById('videosPagination');
        if (paginationEl) paginationEl.style.display = 'none';
        return;
    }

    container.className = `clases-container ${currentVideosViewMode}-view`;

    container.innerHTML = videosToShow.map(video => {
        const fecha = video.fechaCreacion ? new Date(video.fechaCreacion).toLocaleDateString('es-ES') : 'Sin fecha';
        const isNew = video.fechaCreacion && (new Date() - new Date(video.fechaCreacion)) < (7 * 24 * 60 * 60 * 1000); // 7 días
        const tags = video.tags ? video.tags.split(',').map(tag => tag.trim()) : [];

        return `
            <div class="clase-card ${currentVideosViewMode === 'list' ? 'list-view' : ''} ${video.isWatched ? 'completed' : ''} ${isNew ? 'new' : ''}" data-id="${video.id}">
                <div class="clase-header">
                    <div class="clase-title">
                        <i class="fas fa-play-circle"></i> ${video.titulo}
                    </div>
                    <div class="clase-meta">
                        <div class="meta-item"><i class="fas fa-calendar"></i> ${fecha}</div>
                        <div class="meta-item"><i class="fas fa-clock"></i> ${video.duracion || 'N/A'}</div>
                    </div>
                </div>
                <div class="clase-content">
                    <div class="clase-description">
                        ${video.descripcion || 'Sin descripción'}
                    </div>
                    <div class="clase-tags">
                        ${tags.map(tag => `<span class="clase-tag">${tag}</span>`).join('')}
                    </div>
                    <div class="clase-actions">
                        <button class="btn-primary-clase" onclick="openModal('video', '${video.id}')">
                            <i class="fas fa-play"></i> Ver Video
                        </button>
                        <button class="btn-secondary-clase" onclick="toggleVideoWatched('${video.id}')">
                            <i class="fas fa-check"></i> ${video.isWatched ? 'Marcar no visto' : 'Marcar visto'}
                        </button>
                    </div>
                    <div class="clase-progress">
                        <div class="progress-bar" style="width: ${video.progress}%"></div>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    updateVideosPagination();
}

function updateVideosPagination() {
    const totalPages = Math.ceil(filteredVideos.length / itemsPerVideosPage);
    const pagination = document.getElementById('videosPagination');

    if (!pagination) return;

    if (totalPages <= 1) {
        pagination.style.display = 'none';
        return;
    }

    pagination.style.display = 'flex';
    
    const currentPageEl = document.getElementById('currentVideosPage');
    const totalPagesEl = document.getElementById('totalVideosPages');
    const prevPageEl = document.getElementById('prevVideosPage');
    const nextPageEl = document.getElementById('nextVideosPage');
    
    if (currentPageEl) currentPageEl.textContent = currentVideosPage;
    if (totalPagesEl) totalPagesEl.textContent = totalPages;
    if (prevPageEl) prevPageEl.disabled = currentVideosPage === 1;
    if (nextPageEl) nextPageEl.disabled = currentVideosPage === totalPages;
}

function changeVideosPage(direction) {
    const totalPages = Math.ceil(filteredVideos.length / itemsPerVideosPage);
    currentVideosPage += direction;
    if (currentVideosPage < 1) currentVideosPage = 1;
    if (currentVideosPage > totalPages) currentVideosPage = totalPages;
    renderVideos();
}

function setVideosViewMode(mode) {
    currentVideosViewMode = mode;
    document.querySelectorAll('#videos .view-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`#videos [onclick="setVideosViewMode('${mode}')"]`).classList.add('active');
    renderVideos();
}

function filterVideosByCategory(category) {
    currentVideosFilter = category;
    document.querySelectorAll('#videos .filter-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelector(`#videos [onclick="filterVideosByCategory('${category}')"]`).classList.add('active');

    switch (category) {
        case 'recientes':
            filteredVideos = allVideos.filter(video =>
                video.fechaCreacion && (new Date() - new Date(video.fechaCreacion)) < (30 * 24 * 60 * 60 * 1000) // 30 días
            );
            break;
        case 'no-vistas':
            filteredVideos = allVideos.filter(video => !video.isWatched);
            break;
        case 'vistas':
            filteredVideos = allVideos.filter(video => video.isWatched);
            break;
        default:
            filteredVideos = [...allVideos];
    }

    // Aplicar filtro de programa
    filteredVideos = filterByUserAccess(filteredVideos);
    currentVideosPage = 1;
    sortVideos();
    renderVideos();
}

function filterVideos() {
    const searchTerm = document.getElementById('videosSearch').value.toLowerCase();

    if (!searchTerm) {
        filteredVideos = [...allVideos];
    } else {
        filteredVideos = allVideos.filter(video =>
            video.titulo.toLowerCase().includes(searchTerm) ||
            (video.descripcion && video.descripcion.toLowerCase().includes(searchTerm)) ||
            (video.tags && video.tags.toLowerCase().includes(searchTerm))
        );
    }

    // Aplicar filtro de programa
    filteredVideos = filterByUserAccess(filteredVideos);
    currentVideosPage = 1;
    sortVideos();
    renderVideos();
}

function sortVideos() {
    const sortElement = document.getElementById('sortVideos');
    if (!sortElement) return; // Si no existe el elemento, no hacer nada
    
    const sortBy = sortElement.value;

    filteredVideos.sort((a, b) => {
        switch (sortBy) {
            case 'fecha-desc':
                return new Date(b.fechaCreacion || 0) - new Date(a.fechaCreacion || 0);
            case 'fecha-asc':
                return new Date(a.fechaCreacion || 0) - new Date(b.fechaCreacion || 0);
            case 'titulo-asc':
                return a.titulo.localeCompare(b.titulo);
            case 'titulo-desc':
                return b.titulo.localeCompare(a.titulo);
            default:
                return 0;
        }
    });

    renderVideos();
}

function toggleVideoWatched(videoId) {
    const video = allVideos.find(v => v.id === videoId);
    if (!video) return;

    video.isWatched = !video.isWatched;
    video.progress = video.isWatched ? 100 : Math.max(video.progress, 50);

    // Guardar en localStorage
    localStorage.setItem(`video-${videoId}-watched`, video.isWatched);
    localStorage.setItem(`video-${videoId}-progress`, video.progress);
    localStorage.setItem(`video-${videoId}-lastWatched`, new Date().toISOString());

    updateVideosStats();
    renderVideos();
}

// =================== ACTIVIDADES ===================
// Variables globales para las actividades
let versionCargaActividades = 0;
let listenersActividades = [];
let allActividades = [];
let filteredActividades = [];
let filteredCuestionarios = [];
let filteredEvaluaciones = [];
let currentActividadesViewMode = 'grid';
let currentActividadesPage = 1;
let itemsPerActividadesPage = 12;
let currentActividadesFilter = 'all';
let currentActividadesSort = 'fecha-desc';

function actividadStorageKey(id, suffix) {
    const user = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    return `actividad-${id}-${encodeURIComponent(user?.email || '')}-${suffix}`;
}

// =================== CUESTIONARIOS ===================
// Variables globales para los cuestionarios
let currentCuestionariosViewMode = 'grid';
let currentEvaluacionesViewMode = 'grid';
let currentCuestionariosFilter = 'all';
let currentCuestionariosSort = 'fecha-desc';

// Variable global para el editor de entregas
let entregaEditor;
async function loadContentFromChunks(claseId, chunkVersion) {
    const chunksQuery = query(collection(db, 'class_chunks'), where('claseId', '==', claseId));
    const chunksSnapshot = await getDocs(chunksQuery);
    const chunks = [];
    chunksSnapshot.forEach(snapshot => {
        const data = snapshot.data();
        if ((data.chunkVersion || null) === (chunkVersion || null)) chunks.push(data);
    });
    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
    if (!chunks.length || chunks.some((chunk, index) =>
        chunk.chunkIndex !== index || chunk.totalChunks !== chunks.length || typeof chunk.content !== 'string'
    )) {
        throw new Error('Los fragmentos de la clase están incompletos o duplicados.');
    }
    return chunks.map(chunk => chunk.content).join('');
}
function updateActividadesStats() {
    const total = filteredActividades.length;
    const completadas = filteredActividades.filter(a => a.isCompleted).length;
    const progreso = total > 0 ? Math.round((completadas / total) * 100) : 0;
    
    const totalElement = document.getElementById('totalActividadesCount');
    const completadasElement = document.getElementById('completadasCount');
    const progresoElement = document.getElementById('progresoActividadesCount');
    
    if (totalElement) totalElement.textContent = total;
    if (completadasElement) completadasElement.textContent = completadas;
    if (progresoElement) progresoElement.textContent = progreso + '%';
}

function renderActividades() {
    const container = document.getElementById('actividadesContainer');
    const startIndex = (currentActividadesPage - 1) * itemsPerActividadesPage;
    const endIndex = startIndex + itemsPerActividadesPage;
    const actividadesToShow = filteredActividades.slice(startIndex, endIndex);

    if (actividadesToShow.length === 0) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-tasks"></i><h3>No hay actividades disponibles</h3><p>No se encontraron actividades que coincidan con tu búsqueda.</p></div>';
        const paginationEl = document.getElementById('actividadesPagination');
        if (paginationEl) paginationEl.style.display = 'none';
        return;
    }

    container.className = `clases-container ${currentActividadesViewMode}-view`;

    container.innerHTML = actividadesToShow.map(actividad => {
        const fecha = actividad.fechaRegistro ? new Date(actividad.fechaRegistro).toLocaleDateString('es-ES') : (actividad.fechaCreacion ? new Date(actividad.fechaCreacion).toLocaleDateString('es-ES') : 'Sin fecha');
        const isNew = (actividad.fechaRegistro || actividad.fechaCreacion) && (new Date() - new Date(actividad.fechaRegistro || actividad.fechaCreacion)) < (7 * 24 * 60 * 60 * 1000);
        const dificultadClass = actividad.dificultad === 'principiante' ? 'success' : actividad.dificultad === 'avanzado' ? 'danger' : 'warning';
        const dificultadIcon = actividad.dificultad === 'principiante' ? 'fa-seedling' : actividad.dificultad === 'avanzado' ? 'fa-fire' : 'fa-balance-scale';
        const tiempoText = actividad.tiempoEstimado ? `${actividad.tiempoEstimado} min` : 'Sin especificar';
        const esInteractiva = !!actividad.esInteractiva;
        const tieneCalificacion = actividad.entrega && (actividad.entrega.calificada || actividad.entrega.puntaje !== undefined);
        const puntaje = actividad.entrega ? CharlotteCalificaciones.actividadNota(actividad.entrega) : null;

        return `
            <div class="clase-card ${currentActividadesViewMode === 'list' ? 'list-view' : ''} ${actividad.isCompleted ? 'completed' : actividad.isSubmitted ? 'submitted' : ''} ${isNew ? 'new' : ''} ${esInteractiva ? 'interactiva' : ''}" data-id="${actividad.id}">
                <div class="clase-header">
                    <div class="clase-title">
                        <i class="fas ${esInteractiva ? 'fa-bolt' : 'fa-tasks'}"></i> ${actividad.titulo}
                        ${esInteractiva ? '<span class="badge-interactiva"><i class="fas fa-star"></i> Interactiva</span>' : ''}
                    </div>
                    <div class="clase-meta">
                        <div class="meta-item"><i class="fas fa-calendar"></i> ${fecha}</div>
                        <div class="meta-item"><i class="fas fa-clock"></i> ${tiempoText}</div>
                        <div class="meta-item dificultad-${dificultadClass}"><i class="fas ${dificultadIcon}"></i> ${actividad.dificultad || 'Intermedio'}</div>
                        ${esInteractiva ? `<div class="meta-item" style="color:#6366f1;"><i class="fas fa-question-circle"></i> ${actividad.preguntas?.length || 0} preguntas</div>` : ''}
                    </div>
                </div>
                <div class="clase-content">
                    ${actividad.objetivos ? `<div class="clase-objetivos"><strong>Objetivos:</strong> ${actividad.objetivos}</div>` : ''}
                    <div class="clase-description">
                        ${actividad.descripcion || actividad.instrucciones || 'Sin instrucciones detalladas'}
                    </div>
                    ${actividad.materiales ? `<div class="clase-materiales"><strong>Materiales:</strong> ${actividad.materiales}</div>` : ''}
                    ${actividad.archivoUrl ? `<div class="clase-archivo"><i class="fas fa-link"></i> <a href="${actividad.archivoUrl}" target="_blank">Recursos adicionales</a></div>` : ''}
                    <div class="clase-actions">
                        <button class="btn-primary-clase ${esInteractiva ? 'btn-interactiva' : ''}" onclick="openModal('actividad', '${actividad.id}', ${esInteractiva})">
                            <i class="fas ${esInteractiva ? 'fa-play-circle' : 'fa-upload'}"></i> ${actividad.entrega?.reintentoPermitido ? 'Realizar reintento' : actividad.isCompleted ? (esInteractiva ? 'Ver Resultado' : 'Revisar Entrega') : actividad.isSubmitted ? (esInteractiva ? 'Ver Resultado' : 'Ver Entrega') : (esInteractiva ? 'Iniciar Actividad' : 'Entregar Actividad')}
                        </button>
                        ${!esInteractiva ? `<button class="btn-secondary-clase" onclick="toggleActividadCompleted('${actividad.id}')" ${actividad.isSubmitted ? 'disabled' : ''}><i class="fas fa-check"></i> ${actividad.isCompleted ? 'Marcar pendiente' : 'Marcar completada'}</button>` : ''}
                    </div>
                    ${tieneCalificacion ? `
                    <div class="clase-calificacion">
                        <div class="calificacion-badge">
                            <i class="fas fa-star"></i> ${puntaje !== null ? `Calificación: ${puntaje}/100` : 'Pendiente'}
                            ${actividad.entrega.requiereRevision && !actividad.entrega.revisadaPorDocente && puntaje !== null ? '<br><small>Nota provisional, pendiente de revisión docente</small>' : ''}
                            ${actividad.entrega.comentario ? `<br><small>Comentario: ${actividad.entrega.comentario}</small>` : ''}
                        </div>
                    </div>
                    ` : ''}
                    <div class="clase-progress">
                        <div class="progress-bar" style="width: ${actividad.progress}%"></div>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    updateActividadesPagination();
}

function updateActividadesPagination() {
    const totalPages = Math.ceil(filteredActividades.length / itemsPerActividadesPage);
    const pagination = document.getElementById('actividadesPagination');

    if (!pagination) return;

    if (totalPages <= 1) {
        pagination.style.display = 'none';
        return;
    }

    pagination.style.display = 'flex';
    
    const currentPageEl = document.getElementById('currentActividadesPage');
    const totalPagesEl = document.getElementById('totalActividadesPages');
    const prevPageEl = document.getElementById('prevActividadesPage');
    const nextPageEl = document.getElementById('nextActividadesPage');
    
    if (currentPageEl) currentPageEl.textContent = currentActividadesPage;
    if (totalPagesEl) totalPagesEl.textContent = totalPages;
    if (prevPageEl) prevPageEl.disabled = currentActividadesPage === 1;
    if (nextPageEl) nextPageEl.disabled = currentActividadesPage === totalPages;
}

function changeActividadesPage(direction) {
    const totalPages = Math.ceil(filteredActividades.length / itemsPerActividadesPage);
    currentActividadesPage += direction;
    if (currentActividadesPage < 1) currentActividadesPage = 1;
    if (currentActividadesPage > totalPages) currentActividadesPage = totalPages;
    renderActividades();
}

function setActividadesViewMode(mode) {
    currentActividadesViewMode = mode;
    document.querySelectorAll('#actividades .view-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`#actividades [onclick="setActividadesViewMode('${mode}')"]`).classList.add('active');
    renderActividades();
}

function filterActividadesByCategory(category) {
    currentActividadesFilter = category;
    document.querySelectorAll('#actividades .filter-tab').forEach(tab => tab.classList.remove('active'));
    document.querySelector(`#actividades [onclick="filterActividadesByCategory('${category}')"]`).classList.add('active');

    switch (category) {
        case 'recientes':
            filteredActividades = allActividades.filter(actividad =>
                actividad.fechaRegistro && (new Date() - new Date(actividad.fechaRegistro)) < (30 * 24 * 60 * 60 * 1000) // 30 días
            );
            break;
        case 'pendientes':
            filteredActividades = allActividades.filter(actividad => !actividad.isCompleted);
            break;
        case 'completadas':
            filteredActividades = allActividades.filter(actividad => actividad.isCompleted);
            break;
        default:
            filteredActividades = [...allActividades];
    }

    // Aplicar filtro de programa
    filteredActividades = filterByUserAccess(filteredActividades);
    currentActividadesPage = 1;
    sortActividades();
    renderActividades();
}

function filterActividades() {
    const searchTerm = document.getElementById('actividadesSearch').value.toLowerCase();
    const dificultadFilter = document.getElementById('actividadDificultadFilter').value;
    const tiempoFilter = document.getElementById('actividadTiempoFilter').value;

    filteredActividades = allActividades.filter(actividad => {
        // Filtro de búsqueda
        const matchesSearch = !searchTerm ||
            actividad.titulo.toLowerCase().includes(searchTerm) ||
            (actividad.instrucciones && actividad.instrucciones.toLowerCase().includes(searchTerm)) ||
            (actividad.objetivos && actividad.objetivos.toLowerCase().includes(searchTerm)) ||
            (actividad.materiales && actividad.materiales.toLowerCase().includes(searchTerm));

        // Filtro de dificultad
        const matchesDificultad = dificultadFilter === 'all' || actividad.dificultad === dificultadFilter;

        // Filtro de tiempo
        let matchesTiempo = true;
        if (tiempoFilter !== 'all' && actividad.tiempoEstimado) {
            const tiempo = actividad.tiempoEstimado;
            switch (tiempoFilter) {
                case '30':
                    matchesTiempo = tiempo < 30;
                    break;
                case '60':
                    matchesTiempo = tiempo >= 30 && tiempo <= 60;
                    break;
                case '120':
                    matchesTiempo = tiempo > 60 && tiempo <= 120;
                    break;
                case '240':
                    matchesTiempo = tiempo > 120;
                    break;
            }
        }

        return matchesSearch && matchesDificultad && matchesTiempo;
    });

    // Aplicar filtro de programa
    filteredActividades = filterByUserAccess(filteredActividades);
    currentActividadesPage = 1;
    sortActividades();
    renderActividades();
}

function sortActividades() {
    const sortElement = document.getElementById('actividadOrdenFilter');
    if (!sortElement) return;
    
    const sortBy = sortElement.value;

    filteredActividades.sort((a, b) => {
        switch (sortBy) {
            case 'fecha-desc':
                return new Date(b.fechaRegistro || 0) - new Date(a.fechaRegistro || 0);
            case 'fecha-asc':
                return new Date(a.fechaRegistro || 0) - new Date(b.fechaRegistro || 0);
            case 'titulo-asc':
                return a.titulo.localeCompare(b.titulo);
            case 'titulo-desc':
                return b.titulo.localeCompare(a.titulo);
            case 'tiempo-asc':
                return (a.tiempoEstimado || 0) - (b.tiempoEstimado || 0);
            case 'tiempo-desc':
                return (b.tiempoEstimado || 0) - (a.tiempoEstimado || 0);
            default:
                return 0;
        }
    });

    renderActividades();
}

function toggleActividadCompleted(actividadId) {
    const actividad = allActividades.find(a => a.id === actividadId && !a.esInteractiva);
    if (!actividad || actividad.isSubmitted) return;

    actividad.isCompleted = !actividad.isCompleted;
    actividad.progress = actividad.isCompleted ? 100 : Math.max(actividad.progress, 50);

    // Guardar en localStorage
    localStorage.setItem(actividadStorageKey(actividadId, 'completed'), actividad.isCompleted);
    localStorage.setItem(actividadStorageKey(actividadId, 'progress'), actividad.progress);
    localStorage.setItem(actividadStorageKey(actividadId, 'lastCompleted'), new Date().toISOString());

    updateActividadesStats();
    renderActividades();
    
    // Actualizar dashboard
    updateDashboard();
    
    // Otorgar puntos por completar actividad
    if (actividad.isCompleted) {
        otorgarPuntos('actividad', actividadId);
    }
}

// =================== EVALUACIONES ===================
async function loadEvaluaciones() {
    const container = document.getElementById('evaluacionesList');
    if (!container) return;

    try {
        // Cargar preguntas originales primero
        await cargarPreguntasOriginales();
        
        const snapshot = await getDocs(collection(db, 'evaluaciones'));
        allEvaluaciones = [];
        snapshot.forEach(doc => {
            const evaluacion = { id: doc.id, ...doc.data() };
            // Agregar campos calculados
            evaluacion.isCompleted = false; // Se actualizará con respuestas
            evaluacion.progress = 0;
            allEvaluaciones.push(evaluacion);
        });

        // Cargar estado de respuestas con listener en tiempo real
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (currentUser) {
            const respuestasQuery = query(collection(db, 'respuestasEvaluaciones'), where('estudianteId', '==', currentUser.email));
            const reintentosQuery = query(collection(db, 'reintentosEvaluaciones'), where('estudianteId', '==', currentUser.email), where('usado', '==', false));
            
            // Cargar reintentos permitidos (tanto para evaluaciones como cuestionarios)
            const reintentosSnapshot = await getDocs(reintentosQuery);
            const reintentosPermitidos = {};
            reintentosSnapshot.forEach(doc => {
                const reintento = doc.data();
                // Guardar tanto por evaluacionId como por cuestionarioId
                if (reintento.evaluacionId) {
                    reintentosPermitidos[reintento.evaluacionId] = { id: doc.id, ...reintento, tipo: 'evaluacion' };
                }
                if (reintento.cuestionarioId) {
                    reintentosPermitidos[reintento.cuestionarioId] = { id: doc.id, ...reintento, tipo: 'cuestionario' };
                }
            });
            
            // Actualizar cache global de reintentos
            reintentosCache = Object.values(reintentosPermitidos);
            
            onSnapshot(respuestasQuery, (snapshot) => {
                const respuestasMap = {};
                snapshot.forEach(doc => {
                    const data = doc.data();
                    const clave = `${data.estudianteId}_${data.evaluacionId}`;
                    if (!respuestasMap[clave]) respuestasMap[clave] = [];
                    respuestasMap[clave].push(data);
                });
                allEvaluaciones.forEach(evaluacion => {
                    const clave = `${currentUser.email}_${evaluacion.id}`;
                    const misRespuestas = respuestasMap[clave] || [];
                    evaluacion.intentosRealizados = misRespuestas.length;
                    
                    // Verificar si hay reintento permitido
                    const reintentoPermitido = reintentosPermitidos[evaluacion.id];
                    if (reintentoPermitido) {
                        evaluacion.reintentoPermitido = true;
                        evaluacion.reintentoData = reintentoPermitido;
                        evaluacion.isCompleted = false; // Permitir reintento
                        evaluacion.progress = 0;
                        evaluacion.respuestas = null;
                        evaluacion.calificacionRecalculada = null;
                    } else if (misRespuestas.length > 0) {
                        evaluacion.isCompleted = true;
                        evaluacion.respuestas = misRespuestas;
                        evaluacion.progress = 100;
                        
                        // PRE-CALCULAR la calificación usando el mismo método que admin.html
                        const ultimaRespuesta = misRespuestas[misRespuestas.length - 1];
                        if (ultimaRespuesta.respuestas && evaluacion.preguntas) {
                            evaluacion.calificacionRecalculada = recalcularCalificacion(ultimaRespuesta.respuestas, evaluacion.preguntas);
                        }
                        // Fallback: usar calificación guardada en Firestore si no se pudo recalcular automáticamente
                        if (evaluacion.calificacionRecalculada === null || evaluacion.calificacionRecalculada === undefined) {
                            evaluacion.calificacionRecalculada =
                                ultimaRespuesta.calificacionRecalculada !== null && ultimaRespuesta.calificacionRecalculada !== undefined
                                    ? ultimaRespuesta.calificacionRecalculada
                                    : (ultimaRespuesta.calificacion !== null && ultimaRespuesta.calificacion !== undefined
                                        ? ultimaRespuesta.calificacion
                                        : null);
                        }
                    } else {
                        evaluacion.isCompleted = false;
                        evaluacion.respuestas = null;
                        evaluacion.calificacionRecalculada = null;
                    }
                });
                
                // Convertir reintentosPermitidos al formato esperado por filterByUserAccess
                const reintentosDisponibles = Object.values(reintentosPermitidos).filter(r => !r.usado);
                
                const filtered = filterByUserAccess(allEvaluaciones, reintentosDisponibles);
                filteredEvaluaciones = filtered;
                sortEvaluaciones();
                updateEvaluacionesStats();
                renderEvaluaciones();
                
            }, (error) => {
                console.error('Error listening respuestas evaluaciones:', error);
            });
        }
    } catch (error) {
        console.error('Error al cargar evaluaciones:', error);
        container.innerHTML = '<div class="empty-state"><i class="fas fa-file-alt"></i><h3>Error al cargar evaluaciones</h3><p>Intenta recargar la página</p></div>';
    }
}

// Función para sincronizar datos del usuario desde Firebase
async function sincronizarDatosUsuario() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser || !currentUser.email) return currentUser;
    
    try {
        const usersRef = collection(db, 'users');
        const q = query(usersRef, where('email', '==', currentUser.email));
        const querySnapshot = await getDocs(q);

        if (!querySnapshot.empty) {
            // Puede haber documentos duplicados (mismo email, distinto ID: por email vs por firebaseUID).
            // Elegimos el que tenga MÁS campos completos (sede, horario, programa, nombre).
            let userDoc = querySnapshot.docs[0];
            let userData = userDoc.data();
            console.log('🐞 DOCS para', currentUser.email, ':', querySnapshot.docs.map(d => ({ id: d.id, sede: d.data().sede, horario: d.data().horario, programa: d.data().programa, firebaseUID: d.data().firebaseUID })));

            let mejorDoc = userDoc;
            let mejorScore = scoreUsuario(userData);
            for (const d of querySnapshot.docs) {
                const score = scoreUsuario(d.data());
                if (score > mejorScore) {
                    mejorScore = score;
                    mejorDoc = d;
                }
            }
            if (mejorDoc.id !== userDoc.id) {
                console.log('🔄 Usando documento más completo:', mejorDoc.id);
                userDoc = mejorDoc;
                userData = userDoc.data();
            }

            // Verificar si el estado ha cambiado a graduado o retirado
            const nuevoEstado = userData.status || 'active';
            if (nuevoEstado !== 'cursando' && nuevoEstado !== 'active') {
                console.warn('⛔ Estado del estudiante bloqueado:', nuevoEstado);
                sessionStorage.clear();
                window.location.href = 'login.html';
                return null;
            }
            
            // Actualizar datos en sessionStorage
            const updatedUser = {
                ...currentUser,
                name: userData.name || currentUser.name,
                programa: userData.programa || currentUser.programa,
                sede: userData.sede || currentUser.sede,
                horario: userData.horario || currentUser.horario,
                estadoPagos: userData.estadoPagos || currentUser.estadoPagos,
                status: nuevoEstado
            };
            
            // Solo actualizar si hay cambios
            if (JSON.stringify(updatedUser) !== JSON.stringify(currentUser)) {
                console.log('🔄 Datos de usuario actualizados desde Firebase:', {
                    programa: updatedUser.programa,
                    sede: updatedUser.sede,
                    horario: updatedUser.horario
                });
                sessionStorage.setItem('currentUser', JSON.stringify(updatedUser));
            }
            
            return updatedUser;
        }
    } catch (error) {
        console.error('Error sincronizando datos de usuario:', error);
    }
    
    return currentUser;
}

// Función para actualizar el dashboard
async function updateDashboard() {
    // Primero sincronizar datos desde Firebase
    const currentUser = await sincronizarDatosUsuario();
    
    if (currentUser && currentUser.role === 'student') {
        loadStudentInfo();
        loadDashboardStats();
        loadEvaluaciones();
    }
}

// Funciones del modal
function openModal(type, id, esInteractiva = false) {
    const modal = document.getElementById('detailModal');

    if (type === 'clase') {
        loadClaseDetail(id);
        return; // No mostrar modal para clases
    } else if (type === 'actividad') {
        if (esInteractiva) {
            loadActividadInteractivaDetail(id);
        } else {
            loadActividadDetail(id);
        }
    } else if (type === 'cuestionario') {
        loadCuestionarioDetail(id);
    } else if (type === 'video') {
        loadVideoDetail(id);
    }

    modal.style.display = 'block';
}

function closeModal() {
    detenerAutoguardado(); // BLOQUE 2: Detener autoguardado al cerrar
    const cuerpo = document.getElementById('modalBody');
    // Vaciar el modal detiene el audio de los videos (archivo o incrustados) al cerrarlo
    if (cuerpo && cuerpo.querySelector('video, iframe')) cuerpo.innerHTML = '';
    document.getElementById('detailModal').style.display = 'none';
}

// Cerrar modal al hacer clic fuera
window.onclick = function(event) {
    const modal = document.getElementById('detailModal');
    if (event.target == modal) {
        detenerAutoguardado(); // BLOQUE 2: Detener autoguardado
        modal.style.display = 'none';
    }
}

async function loadClaseDetail(id) {
    try {
        // Mostrar indicador de carga
        const contentElement = document.getElementById('clase-viewer-content');
        if (contentElement) {
            contentElement.innerHTML = '<div class="content-loading" style="text-align: center; padding: 40px;"><i class="fas fa-spinner fa-spin fa-2x"></i><br><br>Cargando contenido...</div>';
        }

        currentClaseId = id; // Guardar el ID de la clase actual
        const docRef = doc(db, 'classes', id);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const clase = docSnap.data();
            const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');

            // Validar que la clase pertenezca al programa del usuario
            if (!currentUser || !clase.programa) {
                showToast('Acceso denegado: clase no disponible para tu programa', 'error');
                return;
            }
            
            const itemPrograma = (clase.programa || '').toString().toLowerCase().trim();
            const userPrograma = (currentUser.programa || '').toString().toLowerCase().trim();
            
            if (!itemPrograma || itemPrograma !== userPrograma) {
                showToast('Acceso denegado: esta clase no pertenece a tu programa', 'error');
                return;
            }

            // Guardar datos completos de la clase para uso de share/print/download
            currentClaseData = { id, ...clase };

            // Cargar datos en la interfaz de clase-viewer
            document.getElementById('clase-viewer-title').textContent = clase.titulo;
            document.getElementById('clase-viewer-programa').textContent = clase.programa;
            document.getElementById('clase-viewer-fecha').textContent = clase.fechaCreacion ? new Date(clase.fechaCreacion).toLocaleDateString('es-ES') : 'N/A';
            document.getElementById('clase-viewer-duracion').textContent = clase.duracion || 'N/A';

            // Actualizar descripción
            document.getElementById('clase-viewer-description').innerHTML = clase.descripcion || 'Sin descripción disponible.';

            // Cargar contenido (desde chunks si es necesario)
            let content = clase.contenido;
            if (clase.hasChunks) {
                content = await loadContentFromChunks(id, clase.chunkVersion);
            }

            // Si aún no hay contenido, mostrar mensaje de error con opción de recarga
            if (!content || content.trim().length === 0) {
                content = `
                    <div style="text-align: center; padding: 40px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; margin: 20px 0;">
                        <i class="fas fa-exclamation-triangle" style="font-size: 48px; color: #dc2626; margin-bottom: 20px;"></i>
                        <h3 style="color: #dc2626; margin-bottom: 10px;">Contenido no disponible</h3>
                        <p style="color: #7f1d1d; margin-bottom: 20px;">
                            El contenido de esta clase no se pudo cargar correctamente.
                        </p>
                        <button onclick="location.reload()" style="background: #dc2626; color: white; border: none; padding: 10px 20px; border-radius: 5px; cursor: pointer;">
                            <i class="fas fa-refresh"></i> Recargar página
                        </button>
                    </div>
                `;
            }

            // Actualizar contenido
            document.getElementById('clase-viewer-content').innerHTML = content;

            localStorage.setItem(`clase-${id}-read`, 'true');
            localStorage.setItem(`clase-${id}-lastRead`, new Date().toISOString());
            const wasCompleted = localStorage.getItem(`clase-${id}-completed`) === 'true';
            if (!wasCompleted) {
                const currentProgress = parseInt(localStorage.getItem(`clase-${id}-progress`) || '0');
                const newProgress = Math.min(currentProgress + 25, 90);
                localStorage.setItem(`clase-${id}-progress`, newProgress);
            }

            // Manejar imágenes rotas en el contenido
            setTimeout(() => {
                const contentElement = document.getElementById('clase-viewer-content');
                const images = contentElement.querySelectorAll('img');
                images.forEach(img => {
                    if (!img.hasAttribute('onerror')) {
                        img.onerror = function() {
                            this.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAwIiBoZWlnaHQ9IjIwMCIgdmlld0JveD0iMCAwIDIwMCAyMDAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIiBmaWxsPSIjZjNmNGY2Ii8+Cjx0ZXh0IHg9IjUwJSIgeT0iNTAlIiBmb250LWZhbWlseT0iQXJpYWwsIHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTQiIGZpbGw9IiM5Y2EzYWYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGR5PSIuM2VtIj5JbWFnZW4gbm8gZGlzcG9uaWJsZTwvdGV4dD4KPC9zdmc+';
                            this.alt = 'Imagen no disponible';
                            this.style.maxWidth = '300px';
                            this.style.height = 'auto';
                            this.style.border = '2px dashed #d1d5db';
                            this.style.borderRadius = '8px';
                            this.style.padding = '20px';
                            this.style.backgroundColor = '#f9fafb';
                        };
                    }
                });
            }, 100);

            // Actualizar progreso
            const progress = localStorage.getItem(`clase-${id}-progress`) || '0';
            document.getElementById('clase-viewer-progress').textContent = progress + '% completado';
            document.getElementById('clase-viewer-progress-bar').style.width = progress + '%';

            // Actualizar estado
            const isCompleted = localStorage.getItem(`clase-${id}-completed`) === 'true';
            document.getElementById('clase-viewer-status').textContent = isCompleted ? 'Completada' : 'En Progreso';

            // Actualizar tiempo (simulado)
            const readTime = Math.floor((parseInt(progress) / 100) * 15); // 15 minutos estimados por clase
            document.getElementById('clase-viewer-time').textContent = readTime + ' min';

            // Actualizar favorito
            const isBookmarked = localStorage.getItem(`clase-${id}-bookmarked`) === 'true';
            document.getElementById('clase-viewer-bookmark').textContent = isBookmarked ? 'Sí' : 'No';
            document.getElementById('bookmark-text').textContent = isBookmarked ? 'Quitar de Favoritos' : 'Agregar a Favoritos';

            // Actualizar botón de completar
            const completeBtn = document.getElementById('clase-viewer-complete-btn');
            completeBtn.classList.toggle('completed', isCompleted);
            completeBtn.innerHTML = `<i class="fas fa-${isCompleted ? 'check-circle' : 'circle'}"></i> ${isCompleted ? 'Clase Completada' : 'Marcar como Completada'}`;
            completeBtn.onclick = () => toggleClaseCompletedFromViewer(id);

            // Mostrar/ocultar sección de tags
            const tagsSection = document.getElementById('clase-tags-section');
            const tagsList = document.getElementById('clase-viewer-tags');
            if (clase.tags) {
                tagsList.innerHTML = clase.tags.split(',').map(tag => `<span class="clase-tag">${tag.trim()}</span>`).join('');
                tagsSection.style.display = 'block';
            } else {
                tagsSection.style.display = 'none';
            }

            // Actualizar navegación
            const currentIndex = filteredClases.findIndex(c => c.id === id);
            document.getElementById('clase-current-number').textContent = currentIndex + 1;
            document.getElementById('clase-total-number').textContent = filteredClases.length;

            // Habilitar/deshabilitar botones de navegación
            const prevBtn = document.getElementById('clase-prev-btn');
            const nextBtn = document.getElementById('clase-next-btn');
            prevBtn.disabled = currentIndex === 0;
            nextBtn.disabled = currentIndex === filteredClases.length - 1;

            prevBtn.onclick = () => currentIndex > 0 ? loadClaseDetail(filteredClases[currentIndex - 1].id) : null;
            nextBtn.onclick = () => currentIndex < filteredClases.length - 1 ? loadClaseDetail(filteredClases[currentIndex + 1].id) : null;

            // Cambiar a la sección de clase-viewer
            // Guardar la sección actual antes de cambiar
            const currentSection = sessionStorage.getItem('activeSection') || 'clases';
            window.history.pushState({page: 'estudiante', section: currentSection, claseId: id}, 'Clases', 'estudiante.html');
            showSectionV2('clase-viewer');
            sessionStorage.setItem('activeSection', 'clase-viewer');
            sessionStorage.setItem('currentClaseId', id);

            // Actualizar el menú de navegación para mostrar "Ver Clase"
            document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
            document.querySelector('.nav-item[data-section="clase-viewer"]').classList.add('active');
            document.querySelector('.nav-item[data-section="clase-viewer"]').style.display = 'block';

            // === BLOQUE 4: AGREGAR BOTÓN DE COMENTARIOS EN VISOR ===
            // Remover botón anterior si existe
            const botAnterior = document.getElementById('btnComentariosFlotante');
            if (botAnterior) botAnterior.remove();
            
            // Crear botón flotante de comentarios
            const btnComentarios = document.createElement('button');
            btnComentarios.id = 'btnComentariosFlotante';
            btnComentarios.innerHTML = '<i class="fas fa-comments"></i> Preguntas (' + (Math.floor(Math.random() * 5)) + ')';
            btnComentarios.style.cssText = `
                position: fixed;
                bottom: 30px;
                right: 30px;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                color: white;
                border: none;
                padding: 14px 20px;
                border-radius: 50px;
                cursor: pointer;
                font-weight: 600;
                box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                z-index: 999;
                transition: transform 0.2s;
            `;
            btnComentarios.onmouseover = () => btnComentarios.style.transform = 'scale(1.05)';
            btnComentarios.onmouseout = () => btnComentarios.style.transform = 'scale(1)';
            btnComentarios.onclick = () => mostrarPanelComentarios(id, clase.titulo);
            
            document.body.appendChild(btnComentarios);
            
            // Recargar la lista de clases para actualizar el estado
            window.loadClases();
        }
    } catch (error) {
        console.error('Error loading clase detail:', error);
        showToast('Error al cargar la clase. Intenta nuevamente.', 'error');
    }
}

// Funciones auxiliares para la interfaz de clases
function navigateClase(currentId, direction) {
    const currentIndex = filteredClases.findIndex(c => c.id === currentId);

    if (currentIndex === -1) return;

    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < filteredClases.length) {
        const newClase = filteredClases[newIndex];
        loadClaseDetail(newClase.id);
    }
}

function getClaseIndex(claseId) {
    return filteredClases.findIndex(c => c.id === claseId);
}

function toggleClaseCompletedFromModal(id) {
    const clase = filteredClases.find(c => c.id === id);
    if (!clase) {
        showToast('Clase no encontrada o no disponible para tu programa', 'error');
        return;
    }

    const isCompleted = localStorage.getItem(`clase-${id}-completed`) === 'true';
    const newCompleted = !isCompleted;

    localStorage.setItem(`clase-${id}-completed`, newCompleted);
    localStorage.setItem(`clase-${id}-progress`, newCompleted ? '100' : '90');
    localStorage.setItem(`clase-${id}-lastRead`, new Date().toISOString());

    // Recargar la vista para actualizar la interfaz premium
    loadClaseDetail(id);

    // Mostrar feedback
    showToast(newCompleted ? '¡Clase completada!' : 'Marcada como en progreso', 'success');
}

function toggleClaseCompletedFromViewer(id) {
    const clase = filteredClases.find(c => c.id === id);
    if (!clase) {
        showToast('Clase no encontrada o no disponible para tu programa', 'error');
        return;
    }

    const isCompleted = localStorage.getItem(`clase-${id}-completed`) === 'true';
    const newCompleted = !isCompleted;

    localStorage.setItem(`clase-${id}-completed`, newCompleted);
    localStorage.setItem(`clase-${id}-progress`, newCompleted ? '100' : '90');
    localStorage.setItem(`clase-${id}-lastRead`, new Date().toISOString());

    // Actualizar elementos específicos de la interfaz clase-viewer
    const progress = newCompleted ? '100' : '90';
    document.getElementById('clase-viewer-progress').textContent = progress + '% completado';
    document.getElementById('clase-viewer-progress-bar').style.width = progress + '%';
    document.getElementById('clase-viewer-status').textContent = newCompleted ? 'Completada' : 'En Progreso';

    // Actualizar botón
    const completeBtn = document.getElementById('clase-viewer-complete-btn');
    completeBtn.classList.toggle('completed', newCompleted);
    completeBtn.innerHTML = `<i class="fas fa-${newCompleted ? 'check-circle' : 'circle'}"></i> ${newCompleted ? 'Clase Completada' : 'Marcar como Completada'}`;

    // Recargar la lista de clases para actualizar el estado
    window.loadClases();

    // Actualizar dashboard
    updateDashboard();
    
    // Otorgar puntos por completar clase
    if (newCompleted) {
        otorgarPuntos('clase', id);
    }

    // Mostrar feedback
    showToast(newCompleted ? '¡Clase completada!' : 'Marcada como en progreso', 'success');
}

function shareClase(id) {
    const clase = (filteredClases && filteredClases.find(c => c.id === id))
        || (currentClaseData && currentClaseData.id === id ? currentClaseData : null);
    if (!clase) {
        showToast('Clase no encontrada o no disponible para tu programa', 'error');
        return;
    }

    const url = window.location.href;
    const shareText = `Mira esta clase: "${clase.titulo}" en la plataforma ECE CHARLOTTE`;

    if (navigator.share) {
        navigator.share({
            title: clase.titulo,
            text: shareText,
            url: url
        });
    } else {
        // Fallback para navegadores que no soportan Web Share API
        const shareUrl = `https://wa.me/?text=${encodeURIComponent(shareText + ' ' + url)}`;
        window.open(shareUrl, '_blank');
    }
}

function printClase(id) {
    const clase = (filteredClases && filteredClases.find(c => c.id === id))
        || (currentClaseData && currentClaseData.id === id ? currentClaseData : null);
    if (!clase) {
        showToast('Clase no encontrada o no disponible para tu programa', 'error');
        return;
    }

    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>${clase.titulo} - ECE CHARLOTTE</title>
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; }
                h1 { color: #3b82f6; }
                .meta { color: #64748b; margin-bottom: 20px; }
                .content { line-height: 1.6; }
            </style>
        </head>
        <body>
            <h1>${clase.titulo}</h1>
            <div class="meta">
                <p><strong>Programa:</strong> ${clase.programa}</p>
                <p><strong>Fecha:</strong> ${clase.fechaCreacion ? new Date(clase.fechaCreacion).toLocaleDateString('es-ES') : 'N/A'}</p>
            </div>
            ${clase.descripcion ? `<h2>Descripción</h2><p>${clase.descripcion}</p>` : ''}
            <div class="content">
                ${clase.contenido || 'Sin contenido'}
            </div>
        </body>
        </html>
    `);
    printWindow.document.close();
    printWindow.print();
}

// Funciones auxiliares para la interfaz premium
function printClaseFromViewer() {
    if (!currentClaseId) {
        showToast('No hay clase cargada', 'error');
        return;
    }
    printClase(currentClaseId);
}

function shareClaseFromViewer() {
    if (!currentClaseId) {
        showToast('No hay clase cargada', 'error');
        return;
    }
    shareClase(currentClaseId);
}

function toggleBookmarkFromViewer() {
    if (!currentClaseId) {
        showToast('No hay clase cargada', 'error');
        return;
    }
    toggleBookmark(currentClaseId);
    
    // Actualizar el texto del botón
    const isBookmarked = localStorage.getItem(`clase-${currentClaseId}-bookmarked`) === 'true';
    const bookmarkText = document.getElementById('bookmark-text');
    if (bookmarkText) {
        bookmarkText.textContent = isBookmarked ? 'En Favoritos' : 'Agregar a Favoritos';
    }
}

async function downloadClaseFromViewer() {
    if (!currentClaseId) {
        showToast('No hay clase cargada', 'error');
        return;
    }
    
    // Obtener la clase actual (asumiendo que está en filteredClases o buscarla)
    const clase = (filteredClases && filteredClases.find(c => c.id === currentClaseId))
        || (currentClaseData && currentClaseData.id === currentClaseId ? currentClaseData : null);
    if (!clase) {
        showToast('Clase no encontrada', 'error');
        return;
    }
    
    // Cargar contenido usando la misma lógica que loadClaseDetail
    let content = clase.contenido;
    if (clase.hasChunks) {
        try {
            content = await loadContentFromChunks(currentClaseId, clase.chunkVersion);
        } catch (error) {
            console.error('Error cargando contenido desde chunks:', error);
            showToast('No se pudo cargar el contenido para descargar. Intenta nuevamente.', 'error');
            return;
        }
    }
    
    // Si aún no hay contenido, usar mensaje por defecto
    if (!content || content.trim().length === 0) {
        content = 'No hay contenido disponible para esta clase.';
    }
    
    // Crear contenido HTML para descargar
    const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
            <title>${clase.titulo} - ECE CHARLOTTE</title>
            <meta charset="UTF-8">
            <style>
                body { font-family: Arial, sans-serif; margin: 20px; line-height: 1.6; }
                h1 { color: #3b82f6; }
                .meta { color: #64748b; margin-bottom: 20px; }
                .content { margin-top: 20px; }
            </style>
        </head>
        <body>
            <h1>${clase.titulo}</h1>
            <div class="meta">
                <p><strong>Programa:</strong> ${clase.programa}</p>
                <p><strong>Fecha:</strong> ${clase.fechaCreacion ? new Date(clase.fechaCreacion).toLocaleDateString('es-ES') : 'N/A'}</p>
                <p><strong>Duración:</strong> ${clase.duracion || 'N/A'}</p>
            </div>
            ${clase.descripcion ? `<h2>Descripción</h2><p>${clase.descripcion}</p>` : ''}
            <div class="content">
                ${content}
            </div>
        </body>
        </html>
    `;
    
    // Crear blob y descargar
    const blob = new Blob([htmlContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clase.titulo.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    showToast('Clase descargada exitosamente', 'success');
}

function showToast(message, type = 'info') {
    // Crear toast temporal
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
        <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
        <span>${message}</span>
    `;

    document.body.appendChild(toast);

    // Animar entrada
    setTimeout(() => toast.classList.add('show'), 100);

    // Remover después de 3 segundos
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => document.body.removeChild(toast), 300);
    }, 3000);
}

// =================== ACTIVIDADES INTERACTIVAS ===================

// Estado de la actividad interactiva actual
let actividadInteractivaActual = null;
let respuestasInteractivas = {}; // { preguntaIdx: respuestaDelEstudiante }
let crucigramasInteractivas = {};

async function loadActividadInteractivaDetail(id, reintentar = false) {
    try {
        const docRef = doc(db, 'actividades_interactivas', id);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) {
            document.getElementById('modalBody').innerHTML = '<p>Actividad no encontrada</p>';
            return;
        }

        const actividad = { id: docSnap.id, ...docSnap.data() };
        actividadInteractivaActual = actividad;
        respuestasInteractivas = {};
        crucigramasInteractivas = {};

        document.getElementById('modalTitle').textContent = actividad.titulo;

        // Verificar si ya tiene resultado guardado
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        if (!currentUser?.email) throw new Error('No se pudo identificar al estudiante.');
        const resultadoSnap = await getDoc(doc(db, 'entregas_interactivas', `${id}-${currentUser.email}`));
        const resultado = resultadoSnap.exists() ? resultadoSnap.data() : null;
        const intentos = resultado ? (resultado.intentosRealizados || 1) : 0;
        const maximos = (actividad.intentosMaximos || 3) + (resultado?.reintentosExtra || 0);
        if (resultado && (!reintentar || intentos >= maximos)) {
            mostrarResultadoInteractivo(actividad, resultado);
            return;
        }

        const preguntasHtml = (actividad.preguntas || []).map((p, i) => renderPreguntaInteractiva(p, i)).join('');

        document.getElementById('modalBody').innerHTML = `
            <div class="actividad-interactiva-wrapper">
                <div class="act-info-banner">
                    <span><i class="fas fa-bolt"></i> Actividad Interactiva</span>
                    <span><i class="fas fa-question-circle"></i> ${actividad.preguntas?.length || 0} preguntas</span>
                    <span><i class="fas fa-trophy"></i> Aprueba con ${actividad.puntuacionMinima || 70}%</span>
                    ${actividad.intentosMaximos ? `<span><i class="fas fa-redo"></i> Hasta ${actividad.intentosMaximos} intentos</span>` : ''}
                </div>
                <p style="color:#475569; margin-bottom:1.5rem;">${actividad.descripcion || ''}</p>
                <div id="preguntasInteractivasContainer">
                    ${preguntasHtml}
                </div>
                <div style="text-align:center; margin-top:2rem;">
                    <button class="btn-modal btn-primary-modal" onclick="calificarActividadInteractiva('${id}')">
                        <i class="fas fa-check-circle"></i> Enviar Respuestas
                    </button>
                </div>
            </div>
        `;

        // Inicializar interactividad para cada pregunta
        actividad.preguntas.forEach((p, i) => initPreguntaInteractiva(p, i));

    } catch (error) {
        console.error('Error loading actividad interactiva:', error);
        document.getElementById('modalBody').innerHTML = '<p>Error al cargar la actividad</p>';
    }
}

// ---- Render por tipo ----
function renderPreguntaInteractiva(p, i) {
    const tipoIcons = {
        quiz: 'fa-list-ul', verdadero_falso: 'fa-check-circle', ordenar: 'fa-sort',
        completar: 'fa-edit', relacionar: 'fa-arrows-alt-h', crucigrama: 'fa-th',
        clasificar: 'fa-layer-group', sopa_letras: 'fa-search', escritura_libre: 'fa-robot'
    };
    const tipoLabels = {
        quiz: 'Selección Múltiple', verdadero_falso: 'Verdadero / Falso', ordenar: 'Ordenar',
        completar: 'Completar', relacionar: 'Relacionar', crucigrama: 'Crucigrama',
        clasificar: 'Clasificar', sopa_letras: 'Sopa de Letras', escritura_libre: 'Escritura Libre'
    };
    const icon = tipoIcons[p.tipo] || 'fa-question';
    const label = tipoLabels[p.tipo] || p.tipo;
    let cuerpo = '';

    switch(p.tipo) {
        case 'quiz':
            cuerpo = `<div class="opt-group" id="opts-${i}">
                ${(p.opciones || []).map((op, j) => `
                    <button class="opt-btn" data-idx="${j}" onclick="seleccionarOpcion(${i}, ${j}, this)">
                        <span class="opt-letra">${String.fromCharCode(65+j)}</span> ${op}
                    </button>`).join('')}
            </div>`;
            break;

        case 'verdadero_falso':
            cuerpo = `<div class="opt-group vf-group" id="opts-${i}">
                <button class="opt-btn vf-btn" data-val="true" onclick="seleccionarVF(${i}, true, this)">
                    <i class="fas fa-check"></i> Verdadero
                </button>
                <button class="opt-btn vf-btn" data-val="false" onclick="seleccionarVF(${i}, false, this)">
                    <i class="fas fa-times"></i> Falso
                </button>
            </div>`;
            break;

        case 'ordenar': {
            const shuffled = [...(p.items || [])].sort(() => Math.random() - 0.5);
            cuerpo = `<div class="ordenar-instruccion"><i class="fas fa-hand-pointer"></i> Haz clic en los elementos en el orden correcto</div>
                <div class="ordenar-container" id="ordenar-${i}">
                    ${shuffled.map((item, j) => `
                        <div class="ordenar-item" data-item="${p.items.indexOf(item)}" onclick="clickOrdenarItem(${i}, this)">
                            <span class="orden-num" id="orden-num-${i}-${j}"></span>
                            ${item}
                        </div>`).join('')}
                </div>`;
            break;
        }

        case 'completar': {
            let texto = p.texto || p.pregunta || '';
            let blanks = 0;
            const textoConInputs = texto.replace(/\[BLANK\]/g, () => {
                const n = blanks++;
                return `<input type="text" class="completar-input" id="blank-${i}-${n}" placeholder="___" oninput="actualizarCompletarRespuesta(${i})">`;
            });
            cuerpo = `<div class="completar-texto">${textoConInputs}</div>`;
            break;
        }

        case 'relacionar': {
            const pares = p.pares || [];
            const derechasShuffled = [...pares].sort(() => Math.random() - 0.5);
            cuerpo = `<div class="relacionar-container" id="relacionar-${i}">
                <div class="relacionar-col">
                    <div class="relacionar-col-title"><i class="fas fa-tag"></i> Términos</div>
                    ${pares.map((par, j) => `
                        <div class="relacionar-item izq" data-idx="${j}" id="rel-izq-${i}-${j}" onclick="seleccionarRelacionarIzq(${i}, ${j}, this)">
                            ${par.izquierda}
                        </div>`).join('')}
                </div>
                <div class="relacionar-lineas" id="rel-svg-${i}"></div>
                <div class="relacionar-col">
                    <div class="relacionar-col-title"><i class="fas fa-align-left"></i> Definiciones</div>
                    ${derechasShuffled.map((par, j) => `
                        <div class="relacionar-item der" data-original="${pares.indexOf(par)}" id="rel-der-${i}-${j}" onclick="seleccionarRelacionarDer(${i}, ${j}, this)">
                            ${par.derecha}
                        </div>`).join('')}
                </div>
            </div>`;
            break;
        }

        case 'crucigrama': {
            cuerpo = renderCrucigramaHTML(p, i);
            break;
        }

        case 'clasificar': {
            const elementos = [...(p.elementos || [])].sort(() => Math.random() - 0.5);
            const categorias = p.categorias || [];
            cuerpo = `<div class="clasificar-wrapper" id="clasificar-${i}">
                <div class="clasificar-banco">
                    <div class="clasificar-banco-title"><i class="fas fa-hand-pointer"></i> Elementos a clasificar</div>
                    <div class="clasificar-banco-items" id="banco-${i}">
                        ${elementos.map((el, j) => `
                            <div class="clasificar-chip" draggable="true" id="chip-${i}-${j}" data-texto="${el.texto}" data-categoria="${el.categoria}"
                                onclick="clickClasificarChip(${i}, this)"
                                ondragstart="dragStartClasificar(event, ${i}, '${el.texto.replace(/'/g, "\\'")}', '${el.categoria.replace(/'/g, "\\'")}')">
                                ${el.texto}
                            </div>`).join('')}
                    </div>
                </div>
                <div class="clasificar-categorias">
                    ${categorias.map(cat => `
                        <div class="clasificar-categoria" id="cat-${i}-${encodeURIComponent(cat)}"
                            role="button" tabindex="0"
                            onclick="clickClasificarCategoria(${i}, '${cat.replace(/'/g, "\\'")}')"
                            onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.click(); }"
                            ondragover="event.preventDefault()"
                            ondrop="dropClasificar(event, ${i}, '${cat.replace(/'/g, "\\'")}')">
                            <div class="clasificar-cat-title">${cat}</div>
                            <div class="clasificar-cat-items" id="catitems-${i}-${encodeURIComponent(cat)}"></div>
                        </div>`).join('')}
                </div>
            </div>`;
            break;
        }

        case 'sopa_letras': {
            cuerpo = renderSopaLetrasHTML(p, i);
            break;
        }

        case 'escritura_libre':
            cuerpo = `<div class="escritura-libre-wrapper">
                <div class="rubrica-box">
                    <strong><i class="fas fa-clipboard-list"></i> Criterios de evaluación:</strong>
                    <p>${p.rubrica}</p>
                    ${p.longitudMinima ? `<small><i class="fas fa-text-width"></i> Mínimo ${p.longitudMinima} palabras</small>` : ''}
                </div>
                <textarea class="escritura-textarea" id="escritura-${i}" rows="6" placeholder="Escribe tu respuesta aquí..." oninput="actualizarEscrituraLibre(${i}, this)"></textarea>
                <div class="escritura-contador" id="contador-${i}">0 palabras</div>
            </div>`;
            break;
    }

    return `
        <div class="pregunta-interactiva" id="preg-${i}" data-tipo="${p.tipo}">
            <div class="preg-header">
                <span class="preg-tipo-badge ${p.tipo}"><i class="fas ${icon}"></i> ${label}</span>
                <span class="preg-num">Pregunta ${i + 1}</span>
            </div>
            <div class="preg-texto">${p.pregunta}</div>
            <div class="preg-cuerpo">${cuerpo}</div>
            <div class="preg-feedback" id="feedback-${i}" style="display:none;"></div>
        </div>
    `;
}

// ---- Inicialización post-render ----
function initPreguntaInteractiva(p, i) {
    if (p.tipo === 'relacionar') {
        window[`_relState_${i}`] = { selIzq: null, conexiones: {} };
    }
    if (p.tipo === 'ordenar') {
        window[`_ordenState_${i}`] = { orden: [], items: p.items };
    }
    if (p.tipo === 'crucigrama') {
        const contenedor = document.querySelector(`#preg-${i} .cw`);
        activarCrucigrama(contenedor, crucigramasInteractivas[i], respuestasInteractivas[i], respuesta => {
            respuestasInteractivas[i] = respuesta;
        });
    }
    if (p.tipo === 'clasificar') {
        window[`_clasifState_${i}`] = {};
    }
    if (p.tipo === 'sopa_letras') {
        initSopaLetras(i, p);
    }
}

// ---- Quiz ----
function seleccionarOpcion(pregIdx, opIdx, btn) {
    document.querySelectorAll(`#opts-${pregIdx} .opt-btn`).forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    respuestasInteractivas[pregIdx] = opIdx;
}

// ---- Verdadero/Falso ----
function seleccionarVF(pregIdx, valor, btn) {
    document.querySelectorAll(`#opts-${pregIdx} .opt-btn`).forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    respuestasInteractivas[pregIdx] = valor;
}

// ---- Ordenar ----
function clickOrdenarItem(pregIdx, el) {
    const state = window[`_ordenState_${pregIdx}`];
    if (!state) return;
    if (el.classList.contains('ordenado')) {
        // Remover del orden
        const idx = parseInt(el.dataset.item);
        state.orden = state.orden.filter(x => x !== idx);
        el.classList.remove('ordenado');
        el.querySelector('.orden-num') && (el.querySelector('.orden-num').textContent = '');
        // Renumerar
        state.orden.forEach((itemIdx, pos) => {
            const allItems = document.querySelectorAll(`#ordenar-${pregIdx} .ordenar-item`);
            allItems.forEach(it => {
                if (parseInt(it.dataset.item) === itemIdx) {
                    const numEl = it.querySelector('.orden-num');
                    if (numEl) numEl.textContent = pos + 1;
                }
            });
        });
    } else {
        state.orden.push(parseInt(el.dataset.item));
        el.classList.add('ordenado');
        const numEl = el.querySelector('.orden-num');
        if (numEl) numEl.textContent = state.orden.length;
    }
    respuestasInteractivas[pregIdx] = [...state.orden];
}

// ---- Completar ----
function actualizarCompletarRespuesta(pregIdx) {
    const inputs = document.querySelectorAll(`[id^="blank-${pregIdx}-"]`);
    respuestasInteractivas[pregIdx] = Array.from(inputs).map(inp => inp.value.trim());
}

// ---- Relacionar ----
const coloresRelacionar = [
    ['#dc2626', '#fef2f2'], ['#2563eb', '#eff6ff'], ['#15803d', '#f0fdf4'],
    ['#c2410c', '#fff7ed'], ['#7e22ce', '#faf5ff'], ['#0e7490', '#ecfeff'],
    ['#be185d', '#fdf2f8'], ['#4d7c0f', '#f7fee7']
];

function pintarRelacionarItem(elemento, indice) {
    let marcador = elemento.querySelector('.relacionar-marcador');
    if (indice === null || indice === undefined) {
        elemento.style.background = '';
        elemento.style.borderColor = '';
        elemento.style.color = '';
        if (marcador) marcador.remove();
        return;
    }
    const [color, fondo] = coloresRelacionar[indice % coloresRelacionar.length];
    elemento.style.background = fondo;
    elemento.style.borderColor = color;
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

function actualizarColoresRelacionar(pregIdx, state) {
    document.querySelectorAll(`#relacionar-${pregIdx} .izq`).forEach(elemento => {
        const indice = Number(elemento.dataset.idx);
        const activo = state.selIzq === indice || Object.prototype.hasOwnProperty.call(state.conexiones, indice);
        pintarRelacionarItem(elemento, activo ? state.colores[indice] : null);
    });
    document.querySelectorAll(`#relacionar-${pregIdx} .der`).forEach(elemento => {
        const original = Number(elemento.dataset.original);
        const entrada = Object.entries(state.conexiones).find(([, valor]) => valor === original);
        pintarRelacionarItem(elemento, entrada ? state.colores[entrada[0]] : null);
    });
}

function seleccionarRelacionarIzq(pregIdx, idx, el) {
    const state = window[`_relState_${pregIdx}`];
    if (!state) return;
    state.colores = state.colores || {};
    if (state.selIzq !== null && state.selIzq !== undefined && !Object.prototype.hasOwnProperty.call(state.conexiones, state.selIzq)) {
        delete state.colores[state.selIzq];
    }
    if (state.colores[idx] === undefined) {
        let color = 0;
        while (Object.values(state.colores).includes(color)) color++;
        state.colores[idx] = color;
    }
    state.selIzq = idx;
    actualizarColoresRelacionar(pregIdx, state);
}

function seleccionarRelacionarDer(pregIdx, j, el) {
    const state = window[`_relState_${pregIdx}`];
    if (!state || state.selIzq === null) return;
    const originalIdx = parseInt(el.dataset.original);
    Object.keys(state.conexiones).forEach(indice => {
        if (state.conexiones[indice] === originalIdx && Number(indice) !== state.selIzq) {
            delete state.conexiones[indice];
            delete state.colores[indice];
        }
    });
    state.conexiones[state.selIzq] = originalIdx;
    state.selIzq = null;
    actualizarColoresRelacionar(pregIdx, state);
    respuestasInteractivas[pregIdx] = { ...state.conexiones };
}

// ---- Crucigrama ----
function renderCrucigramaHTML(p, i) {
    const resultado = renderizarCrucigrama(p, `actividad-${i}`);
    crucigramasInteractivas[i] = resultado.diseno;
    return resultado.html;
}

// ---- Clasificar ----
function dragStartClasificar(event, pregIdx, texto, categoria) {
    event.dataTransfer.setData('text/plain', JSON.stringify({ pregIdx, texto, categoria }));
}

function dropClasificar(event, pregIdx, categoriaDestino) {
    event.preventDefault();
    const data = JSON.parse(event.dataTransfer.getData('text/plain'));
    if (data.pregIdx !== pregIdx) return;
    moverChipACategoria(pregIdx, data.texto, data.categoria, categoriaDestino);
}

function clickClasificarChip(pregIdx, el) {
    const state = window[`_clasifState_${pregIdx}`];
    if (!state) return;
    // Seleccionar categoría activa si hay una marcada
    const catActiva = document.querySelector(`#clasificar-${pregIdx} .clasificar-categoria.activa`);
    if (catActiva) {
        const catName = decodeURIComponent(catActiva.id.replace(`cat-${pregIdx}-`, ''));
        moverChipACategoria(pregIdx, el.dataset.texto, el.dataset.categoria, catName);
    } else {
        // Destacar el chip seleccionado
        document.querySelectorAll(`#clasificar-${pregIdx} .clasificar-chip`).forEach(c => c.classList.remove('selected'));
        el.classList.add('selected');
    }
}

function clickClasificarCategoria(pregIdx, categoriaDestino) {
    const contenedor = document.getElementById(`clasificar-${pregIdx}`);
    if (!contenedor) return;
    const seleccionado = contenedor.querySelector('.clasificar-chip.selected');
    if (seleccionado) {
        moverChipACategoria(pregIdx, seleccionado.dataset.texto, seleccionado.dataset.categoria, categoriaDestino);
        return;
    }
    contenedor.querySelectorAll('.clasificar-categoria').forEach(categoria => categoria.classList.remove('activa'));
    const destino = [...contenedor.querySelectorAll('.clasificar-categoria')]
        .find(categoria => categoria.id === `cat-${pregIdx}-${encodeURIComponent(categoriaDestino)}`);
    destino?.classList.add('activa');
}

function moverChipACategoria(pregIdx, texto, categoriaOriginal, categoriaDestino) {
    const state = window[`_clasifState_${pregIdx}`];
    if (!state) return;
    state[texto] = categoriaDestino;
    // Mover visualmente
    const encDest = encodeURIComponent(categoriaDestino);
    const catItems = document.getElementById(`catitems-${pregIdx}-${encDest}`);
    // Primero quitar de cualquier contenedor
    document.querySelectorAll(`#clasificar-${pregIdx} .clasificar-chip`).forEach(chip => {
        if (chip.dataset.texto === texto) {
            chip.remove();
        }
    });
    if (catItems) {
        const newChip = document.createElement('div');
        newChip.className = 'clasificar-chip en-categoria';
        newChip.draggable = true;
        newChip.dataset.texto = texto;
        newChip.dataset.categoria = categoriaOriginal;
        newChip.setAttribute('ondragstart', `dragStartClasificar(event, ${pregIdx}, '${texto.replace(/'/g, "\\'")}', '${categoriaOriginal.replace(/'/g, "\\'")}')`)
        newChip.setAttribute('onclick', `clickClasificarChip(${pregIdx}, this)`);
        newChip.textContent = texto;
        catItems.appendChild(newChip);
    }
    respuestasInteractivas[pregIdx] = { ...state };
}

// ---- Sopa de letras ----
function renderSopaLetrasHTML(p, i) {
    const datos = generarSopa(p.palabras);
    const { tam, grid: gridData, palabras } = datos;
    const pistas = {};
    (p.palabras || []).forEach((palabra, indice) => {
        const normalizada = normalizarPalabraSopa(palabra);
        if (p.pistas?.[indice]) pistas[normalizada] = p.pistas[indice];
    });

    let gridHtml = `<div class="sopa-grid" id="sopa-${i}" style="--tam:${tam};">`;
    gridData.forEach((fila, f) => {
        fila.forEach((letra, c) => {
            gridHtml += `<div class="sopa-cell" id="sc-${i}-${f}-${c}" data-letra="${letra}" data-fila="${f}" data-col="${c}"
                onclick="clickSopaCell(${i}, ${f}, ${c}, this)">${letra}</div>`;
        });
    });
    gridHtml += `</div>`;

    const pistasHtml = palabras.map((pal, j) => `
        <div class="sopa-pista" id="pista-${i}-${j}">
            <span class="pista-palabra" id="ppal-${i}-${j}">${'_ '.repeat(pal.length).trim()}</span>
            <span class="pista-hint">${pistas[pal] || pal}</span>
        </div>`).join('');

    window[`_sopaState_${i}`] = { palabras, grid: gridData, encontradas: new Set(), seleccion: [], selActiva: null, tam, pistas };

    return `<div class="sopa-wrapper">
        ${gridHtml}
        <div class="sopa-pistas-lista"><strong><i class="fas fa-list"></i> Palabras a encontrar:</strong>
            ${pistasHtml}
        </div>
    </div>`;
}

function initSopaLetras(i, p) {}

function clickSopaCell(i, fila, col, el) {
    const state = window[`_sopaState_${i}`];
    if (!state) return;

    if (state.selActiva === null) {
        // Primera celda seleccionada
        state.selActiva = { fila, col };
        el.classList.add('sopa-sel');
        state.seleccion = [{ fila, col, el }];
    } else {
        // Segunda celda: determine dirección y marcar todas las celdas intermedias
        const linea = lineaSopa(state.grid, state.selActiva, { fila, col });
        if (!linea) {
            // Mismo cell, cancelar
            state.selActiva = null;
            state.seleccion.forEach(s => s.el.classList.remove('sopa-sel'));
            state.seleccion = [];
            return;
        }
        state.seleccion.forEach(s => s.el.classList.remove('sopa-sel'));
        state.seleccion = [];
        linea.celdas.forEach(({ fila: nf, col: nc }) => {
            const cellEl = document.getElementById(`sc-${i}-${nf}-${nc}`);
            if (cellEl) {
                state.seleccion.push({ fila: nf, col: nc, el: cellEl });
                cellEl.classList.add('sopa-sel');
            }
        });
        // Verificar si la palabra es correcta
        const palabraEncontrada = palabraSeleccionada(linea.texto, state.palabras);
        const idxEncontrado = state.palabras.indexOf(palabraEncontrada);
        if (palabraEncontrada && !state.encontradas.has(palabraEncontrada)) {
            state.encontradas.add(palabraEncontrada);
            state.seleccion.forEach(s => {
                s.el.classList.remove('sopa-sel');
                s.el.classList.add('sopa-encontrada');
            });
            // Marcar la pista
            const pistaEl = document.getElementById(`pista-${i}-${idxEncontrado}`);
            const ppalEl = document.getElementById(`ppal-${i}-${idxEncontrado}`);
            if (pistaEl) pistaEl.classList.add('encontrada');
            if (ppalEl) ppalEl.textContent = palabraEncontrada;
            respuestasInteractivas[i] = [...state.encontradas];
        } else {
            // Selección incorrecta, limpiar
            state.seleccion.forEach(s => s.el.classList.remove('sopa-sel'));
        }
        state.selActiva = null;
        state.seleccion = [];
    }
}

// ---- Escritura Libre ----
function actualizarEscrituraLibre(pregIdx, textareaEl) {
    const palabras = textareaEl.value.trim().split(/\s+/).filter(Boolean).length;
    const contadorEl = document.getElementById(`contador-${pregIdx}`);
    if (contadorEl) contadorEl.textContent = `${palabras} palabra${palabras !== 1 ? 's' : ''}`;
    respuestasInteractivas[pregIdx] = textareaEl.value.trim();
}

// =================== CALIFICACIÓN ===================

async function calificarActividadInteractiva(actividadId) {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser || !currentUser.email) {
        alert('No se pudo identificar al estudiante. Inicia sesión nuevamente.');
        return;
    }
    const actividad = actividadInteractivaActual;
    if (!actividad) {
        alert('No se pudo cargar la actividad para calificarla.');
        return;
    }

    const preguntas = actividad.preguntas;
    const tiposCalificables = new Set(['quiz', 'verdadero_falso', 'ordenar', 'completar', 'relacionar', 'crucigrama', 'clasificar', 'sopa_letras', 'escritura_libre', 'open']);
    if (!Array.isArray(preguntas) || !preguntas.length || preguntas.some(pregunta => !pregunta || !tiposCalificables.has(pregunta.tipo))) {
        console.error('La actividad contiene un tipo de pregunta que no se puede calificar.');
        alert('No se puede calificar la actividad porque contiene una pregunta que necesita revisión del docente.');
        return;
    }
    if (preguntas.some((pregunta, indice) => pregunta.tipo === 'crucigrama' && !crucigramasInteractivas[indice])) {
        alert('No se puede enviar la actividad porque hay un crucigrama que necesita revisión del docente.');
        return;
    }
    let totalPuntos = 0;
    let obtenidos = 0;
    const detalles = [];
    let requiereRevision = false;
    let evaluacionPendiente = false;

    for (let i = 0; i < preguntas.length; i++) {
        const p = preguntas[i];
        const resp = respuestasInteractivas[i];
        let correcto = false;
        let puntosPreg = 0;
        let feedbackTexto = '';

        switch(p.tipo) {
            case 'quiz':
                if (resp === undefined) { feedbackTexto = 'Sin respuesta'; break; }
                correcto = resp === p.respuestaCorrecta;
                puntosPreg = correcto ? 1 : 0;
                feedbackTexto = correcto ? '¡Correcto!' : `Incorrecto. La respuesta correcta es: ${p.opciones[p.respuestaCorrecta]}`;
                break;

            case 'verdadero_falso':
                if (resp === undefined) { feedbackTexto = 'Sin respuesta'; break; }
                correcto = resp === p.respuestaCorrecta;
                puntosPreg = correcto ? 1 : 0;
                feedbackTexto = correcto ? '¡Correcto!' : `Incorrecto. La respuesta correcta es: ${p.respuestaCorrecta ? 'Verdadero' : 'Falso'}`;
                break;

            case 'ordenar': {
                if (!resp || !Array.isArray(resp)) { feedbackTexto = 'Sin respuesta'; break; }
                const correcto2 = p.ordenCorrecto || p.items.map((_, idx) => idx);
                correcto = resp.length === correcto2.length && resp.every((v, idx) => v === correcto2[idx]);
                puntosPreg = correcto ? 1 : 0;
                feedbackTexto = correcto ? '¡Correcto!' : `El orden correcto era: ${correcto2.map(idx => p.items[idx]).join(' → ')}`;
                break;
            }

            case 'completar': {
                if (!resp || !Array.isArray(resp)) { feedbackTexto = 'Sin respuesta'; break; }
                const correctas = p.respuestas || [];
                const aciertos = correctas.filter((respuesta, idx) => respuesta.trim() && (resp[idx] || '').toLowerCase().trim() === respuesta.toLowerCase().trim()).length;
                correcto = correctas.length > 0 && aciertos === correctas.length;
                puntosPreg = correctas.length > 0 ? aciertos / correctas.length : 0;
                feedbackTexto = correcto ? '¡Perfecto!' : `Aciertos: ${aciertos}/${correctas.length}. Respuestas correctas: ${correctas.join(', ')}`;
                break;
            }

            case 'relacionar': {
                if (!resp) { feedbackTexto = 'Sin respuesta'; break; }
                const pares = p.pares || [];
                let match = 0;
                for (let j = 0; j < pares.length; j++) {
                    if (resp[j] === j) match++;
                }
                correcto = match === pares.length;
                puntosPreg = pares.length > 0 ? match / pares.length : 0;
                feedbackTexto = correcto ? '¡Excelente!' : `Pares correctos: ${match}/${pares.length}`;
                break;
            }

            case 'crucigrama': {
                if (!resp) { puntosPreg = 0; feedbackTexto = 'Sin respuesta'; break; }
                const cells = Object.values(resp);
                const total2 = cells.length;
                const correctas2 = cells.filter(c => c.valor === c.correcta).length;
                correcto = correctas2 === total2 && total2 > 0;
                puntosPreg = total2 > 0 ? correctas2 / total2 : 0;
                feedbackTexto = correcto ? '¡Perfecto!' : `Letras correctas: ${correctas2}/${total2}`;
                break;
            }

            case 'clasificar': {
                if (!resp) { feedbackTexto = 'Sin respuesta'; break; }
                const elementos = p.elementos || [];
                const correctas3 = elementos.filter(el => resp[el.texto] === el.categoria).length;
                correcto = correctas3 === elementos.length;
                puntosPreg = elementos.length > 0 ? correctas3 / elementos.length : 0;
                feedbackTexto = correcto ? '¡Excelente!' : `Clasificados correctamente: ${correctas3}/${elementos.length}`;
                break;
            }

            case 'sopa_letras': {
                const state = window[`_sopaState_${i}`];
                const encontradas = state?.encontradas?.size || 0;
                const totalPal = state?.palabras?.length || 1;
                if (!encontradas) { feedbackTexto = 'Sin respuesta'; break; }
                correcto = encontradas === totalPal;
                puntosPreg = encontradas / totalPal;
                feedbackTexto = correcto ? '¡Encontraste todas!' : `Palabras encontradas: ${encontradas}/${totalPal}`;
                break;
            }

            case 'escritura_libre': {
                if (!resp || !resp.trim()) { feedbackTexto = 'Sin respuesta'; break; }
                const evaluacion = CharlotteCalificaciones.calificarRubrica(resp, p.criteriosCalificacion);
                if (!evaluacion) {
                    requiereRevision = true;
                    evaluacionPendiente = true;
                    puntosPreg = null;
                    feedbackTexto = 'Pendiente de revisión docente';
                    break;
                }
                puntosPreg = evaluacion.nota / 100;
                requiereRevision = true;
                correcto = puntosPreg >= 0.7;
                feedbackTexto = `Rúbrica: ${evaluacion.nota}%`;
                break;
            }

            case 'open': {
                if (!resp || !resp.trim()) {
                    correcto = false;
                    puntosPreg = 0;
                    feedbackTexto = 'Sin respuesta';
                } else {
                    requiereRevision = true;
                    evaluacionPendiente = true;
                    puntosPreg = null;
                    feedbackTexto = 'Pendiente de revisión docente';
                }
                break;
            }
        }

        totalPuntos += 1; // Cada pregunta vale 1 punto base
        obtenidos += typeof puntosPreg === 'number' ? Math.min(puntosPreg, 1) : (correcto ? 1 : 0);

        detalles.push({ correcto, puntos: puntosPreg, feedback: feedbackTexto, explicacion: p.explicacion || '', respuesta: resp === undefined ? '' : JSON.stringify(resp) });

        // Mostrar feedback visual en la pregunta
        const feedbackEl = document.getElementById(`feedback-${i}`);
        if (feedbackEl) {
            feedbackEl.style.display = 'block';
            feedbackEl.className = `preg-feedback ${correcto ? 'feedback-correcto' : 'feedback-incorrecto'}`;
            feedbackEl.innerHTML = `
                <i class="fas ${correcto ? 'fa-check-circle' : 'fa-times-circle'}"></i>
                ${feedbackTexto}
                ${p.explicacion ? `<div class="explicacion-feedback"><i class="fas fa-lightbulb"></i> ${p.explicacion}</div>` : ''}
            `;
        }
    }

    const puntaje = evaluacionPendiente ? null : (totalPuntos > 0 ? Math.round((obtenidos / totalPuntos) * 100) : 0);
    const fecha = new Date().toISOString();
    let resultado;
    try {
        const ref = doc(db, 'entregas_interactivas', `${actividadId}-${currentUser.email}`);
        resultado = await runTransaction(db, async transaction => {
            const snap = await transaction.get(ref);
            const anterior = snap.exists() ? snap.data() : null;
            const intentosRealizados = anterior ? (anterior.intentosRealizados || 1) : 0;
            const maximos = (actividad.intentosMaximos || 3) + (anterior?.reintentosExtra || 0);
            if (intentosRealizados >= maximos) throw new Error('No quedan intentos disponibles.');
            const mejorAnterior = anterior?.puntaje ?? (anterior && !anterior.revisadaPorDocente ? CharlotteCalificaciones.actividadNota(anterior) : null);
            const reemplazaRevision = anterior?.revisadaPorDocente === true && puntaje !== null;
            const esMejor = puntaje !== null && (reemplazaRevision || mejorAnterior === null || puntaje > mejorAnterior);
            const mejor = esMejor ? puntaje : mejorAnterior;
            const notaFinal = anterior?.revisadaPorDocente && !reemplazaRevision ? anterior.nota : mejor;
            const intento = {
                puntaje, fecha, detalles, requiereRevision,
                ...(reemplazaRevision ? { revisionAnterior: {
                    nota: anterior.nota ?? null, comentario: anterior.comentario || '',
                    fechaCalificacion: anterior.fechaCalificacion ?? null
                } } : {})
            };
            const historialAnterior = [...(anterior?.historialIntentos || [])];
            if (anterior && !historialAnterior.length) {
                historialAnterior.push({
                    puntaje: anterior.puntaje ?? null, fecha: anterior.fecha || '',
                    detalles: anterior.detalles || [], requiereRevision: anterior.requiereRevision === true
                });
            }
            const nuevo = {
                ...anterior,
                actividadId, estudianteId: currentUser.email, nombre: currentUser.name || '',
                programa: currentUser.programa || '', puntaje: mejor,
                ...(puntaje !== null && !anterior?.revisadaPorDocente ? { nota: null, calificacion: null } : {}),
                ...(reemplazaRevision ? {
                    nota: null, calificacion: null, comentario: '', fechaCalificacion: null,
                    revisadaPorDocente: false, reemplazaRevisionAnterior: true
                } : {}),
                aprobado: notaFinal !== null && notaFinal !== undefined && notaFinal >= (actividad.puntuacionMinima ?? 70),
                fecha, fechaActualizacion: fecha, detalles: esMejor || !anterior ? detalles : (anterior.detalles || []),
                intentosRealizados: intentosRealizados + 1,
                historialIntentos: [...historialAnterior, intento],
                requiereRevision
            };
            transaction.set(ref, nuevo);
            return nuevo;
        });
    } catch(e) {
        console.error('No se pudo guardar resultado en Firestore:', e);
        alert('No se pudo guardar la calificación: ' + e.message);
        return;
    }

    // Mostrar resultado en el modal
    mostrarResultadoInteractivo(actividad, resultado);

    // Actualizar contadores después de completar actividad interactiva
    if (currentUser) {
        const actividadEnLista = allActividades.find(a => a.id === actividadId && a.esInteractiva);
        if (actividadEnLista) {
            actividadEnLista.isCompleted = resultado.aprobado;
            actividadEnLista.isSubmitted = true;
            actividadEnLista.entrega = resultado;
        }
        updateActividadesStats();
        updateDashboard();
    }
}

async function evaluarEscrituraLibreConIA(pregunta, respuestaEstudiante, pregIdx) {
    if (!respuestaEstudiante || respuestaEstudiante.trim().length < 10) return 0;
    try {
        let apiKey = '';
        try {
            const configDoc = await getDoc(doc(db, 'config', 'openrouter'));
            if (configDoc.exists()) apiKey = configDoc.data()?.apiKey || '';
        } catch(e) {}
        if (!apiKey) return 0.5; // Sin clave: puntaje medio por defecto

        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': window.location.origin,
                'X-Title': 'Charlotte Educational Platform'
            },
            body: JSON.stringify({
                model: 'google/gemini-2.0-flash-001',
                messages: [{
                    role: 'user',
                    content: `Eres un evaluador educativo. Evalúa la siguiente respuesta del estudiante.

PREGUNTA: ${pregunta.pregunta}
RÚBRICA DE EVALUACIÓN: ${pregunta.rubrica}

RESPUESTA DEL ESTUDIANTE:
${respuestaEstudiante}

Responde SOLO con un número decimal entre 0 y 1 representando el puntaje (ej: 0.85). Sin explicaciones.`
                }],
                max_tokens: 10,
                temperature: 0.1
            })
        });
        if (!response.ok) return 0.5;
        const data = await response.json();
        const texto = data.choices?.[0]?.message?.content?.trim() || '0.5';
        const num = parseFloat(texto);
        return isNaN(num) ? 0.5 : Math.min(1, Math.max(0, num));
    } catch(e) {
        console.warn('Error evaluando escritura libre:', e);
        return 0.5;
    }
}

function mostrarResultadoInteractivo(actividad, resultado) {
    const { fecha, detalles } = resultado;
    const puntaje = CharlotteCalificaciones.actividadNota(resultado);
    const aprobado = puntaje !== null && puntaje >= (actividad.puntuacionMinima ?? 70);
    const intentos = resultado.intentosRealizados || 1;
    const intentosMaximos = (actividad.intentosMaximos || 3) + (resultado.reintentosExtra || 0);
    document.getElementById('modalTitle').textContent = aprobado ? '¡Actividad Completada!' : 'Resultado de la Actividad';
    document.getElementById('modalBody').innerHTML = `
        <div class="resultado-interactivo">
            <div class="resultado-circulo ${aprobado ? 'aprobado' : 'reprobado'}">
                <div class="resultado-pct">${puntaje === null ? '—' : puntaje + '%'}</div>
                <div class="resultado-label">${puntaje === null ? 'Pendiente de revisión' : aprobado ? '¡Aprobado!' : 'No aprobado'}</div>
            </div>
            <div class="resultado-info">
                <p><i class="fas fa-calendar"></i> Completado: ${new Date(fecha).toLocaleDateString('es-ES', {hour:'2-digit',minute:'2-digit'})}</p>
                <p><i class="fas fa-trophy"></i> Mínimo para aprobar: ${actividad.puntuacionMinima || 70}%</p>
                <p>Intentos: ${intentos}/${intentosMaximos}. Se conserva la mejor nota automática; una revisión docente prevalece.</p>
                ${resultado.requiereRevision ? '<p>La última respuesta está pendiente de revisión docente.</p>' : ''}
            </div>
            ${intentos < intentosMaximos ? `
                <button class="btn-modal btn-primary-modal" onclick="reiniciarActividadInteractiva('${actividad.id}')">
                    <i class="fas fa-redo"></i> Intentar de nuevo
                </button>
            ` : ''}
            <div class="resultado-detalles">
                <h4><i class="fas fa-list-check"></i> Detalle por pregunta</h4>
                ${(detalles || []).map((d, idx) => `
                    <div class="detalle-item ${d.correcto ? 'correcto' : 'incorrecto'}">
                        <span class="detalle-num">${idx + 1}</span>
                        <span><i class="fas ${d.correcto ? 'fa-check' : 'fa-times'}"></i> ${d.feedback}</span>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
}

function reiniciarActividadInteractiva(actividadId) {
    loadActividadInteractivaDetail(actividadId, true);
}

// =================== FIN ACTIVIDADES INTERACTIVAS ===================

// =================== BLOQUE 6: BÚSQUEDA MEJORADA Y FILTROS AVANZADOS ===================

/**
 * Función global de búsqueda mejorada
 * Búsqueda simultánea en clases, actividades, videos, cuestionarios y materiales
 */
async function busquedaGlobal(termino) {
    if (!termino || termino.trim().length < 2) {
        mostrarResultadosBusqueda([]);
        return;
    }

    const searchTerm = termino.toLowerCase().trim();
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) {
        showToast('Por favor inicia sesión para buscar', 'error');
        return;
    }

    // Recolectar resultados de todas las secciones
    const resultados = {
        clases: [],
        actividades: [],
        videos: [],
        cuestionarios: [],
        materiales: []
    };

    // 📚 Búsqueda en CLASES
    if (filteredClases && filteredClases.length > 0) {
        resultados.clases = filteredClases.filter(clase =>
            clase.titulo?.toLowerCase().includes(searchTerm) ||
            clase.descripcion?.toLowerCase().includes(searchTerm) ||
            clase.tags?.toLowerCase().includes(searchTerm) ||
            clase.contenido?.toLowerCase().includes(searchTerm)
        ).slice(0, 5); // Limitar a 5
    }

    // 📝 Búsqueda en ACTIVIDADES
    if (filteredActividades && filteredActividades.length > 0) {
        resultados.actividades = filteredActividades.filter(act =>
            act.titulo?.toLowerCase().includes(searchTerm) ||
            act.descripcion?.toLowerCase().includes(searchTerm) ||
            act.instrucciones?.toLowerCase().includes(searchTerm) ||
            act.objetivos?.toLowerCase().includes(searchTerm)
        ).slice(0, 5);
    }

    // 🎥 Búsqueda en VIDEOS
    if (filteredVideos && filteredVideos.length > 0) {
        resultados.videos = filteredVideos.filter(video =>
            video.titulo?.toLowerCase().includes(searchTerm) ||
            video.descripcion?.toLowerCase().includes(searchTerm) ||
            video.tags?.toLowerCase().includes(searchTerm)
        ).slice(0, 5);
    }

    // ❓ Búsqueda en CUESTIONARIOS
    if (filteredCuestionarios && filteredCuestionarios.length > 0) {
        resultados.cuestionarios = filteredCuestionarios.filter(cues =>
            cues.titulo?.toLowerCase().includes(searchTerm) ||
            cues.descripcion?.toLowerCase().includes(searchTerm)
        ).slice(0, 5);
    }

    // 📄 Búsqueda en MATERIALES
    if (filteredMateriales && filteredMateriales.length > 0) {
        resultados.materiales = filteredMateriales.filter(mat =>
            mat.titulo?.toLowerCase().includes(searchTerm) ||
            mat.descripcion?.toLowerCase().includes(searchTerm)
        ).slice(0, 5);
    }

    mostrarResultadosBusqueda(resultados);
}

/**
 * Mostrar resultados de búsqueda en modal
 */
function mostrarResultadosBusqueda(resultados) {
    const totalResultados = 
        (resultados.clases?.length || 0) +
        (resultados.actividades?.length || 0) +
        (resultados.videos?.length || 0) +
        (resultados.cuestionarios?.length || 0) +
        (resultados.materiales?.length || 0);

    let html = `<div class="resultados-busqueda">
        <div class="busqueda-header">
            <h3><i class="fas fa-search"></i> Resultados: ${totalResultados} encontrado${totalResultados !== 1 ? 's' : ''}</h3>
        </div>`;

    // CLASES
    if (resultados.clases?.length > 0) {
        html += `<div class="resultados-seccion">
            <h4><i class="fas fa-book-open"></i> Clases (${resultados.clases.length})</h4>
            <div class="resultados-lista">
                ${resultados.clases.map(c => `
                    <div class="resultado-item" onclick="openModal('clase', '${c.id}'); closeModal();">
                        <div class="resultado-titulo">${c.titulo}</div>
                        <div class="resultado-meta">
                            <span><i class="fas fa-calendar"></i> ${c.fechaCreacion ? new Date(c.fechaCreacion).toLocaleDateString() : ''}</span>
                            ${c.dificultad ? `<span class="difficulty ${c.dificultad}">${c.dificultad}</span>` : ''}
                        </div>
                        <div class="resultado-descripcion">${(c.descripcion || '').substring(0, 100)}...</div>
                    </div>
                `).join('')}
            </div>
        </div>`;
    }

    // ACTIVIDADES
    if (resultados.actividades?.length > 0) {
        html += `<div class="resultados-seccion">
            <h4><i class="fas fa-tasks"></i> Actividades (${resultados.actividades.length})</h4>
            <div class="resultados-lista">
                ${resultados.actividades.map(a => `
                    <div class="resultado-item" onclick="openModal('actividad', '${a.id}', ${!!a.esInteractiva}); closeModal();">
                        <div class="resultado-titulo">${a.esInteractiva ? '<i class="fas fa-bolt"></i>' : ''} ${a.titulo}</div>
                        <div class="resultado-meta">
                            <span><i class="fas fa-calendar"></i> ${a.fechaRegistro ? new Date(a.fechaRegistro).toLocaleDateString() : ''}</span>
                            ${a.dificultad ? `<span class="difficulty ${a.dificultad}">${a.dificultad}</span>` : ''}
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>`;
    }

    // VIDEOS
    if (resultados.videos?.length > 0) {
        html += `<div class="resultados-seccion">
            <h4><i class="fas fa-play-circle"></i> Videos (${resultados.videos.length})</h4>
            <div class="resultados-lista">
                ${resultados.videos.map(v => `
                    <div class="resultado-item" onclick="openModal('video', '${v.id}'); closeModal();">
                        <div class="resultado-titulo">${v.titulo}</div>
                        <div class="resultado-meta">
                            <span><i class="fas fa-clock"></i> ${v.duracion || 'N/A'}</span>
                            <span><i class="fas fa-calendar"></i> ${v.fechaCreacion ? new Date(v.fechaCreacion).toLocaleDateString() : ''}</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>`;
    }

    // CUESTIONARIOS
    if (resultados.cuestionarios?.length > 0) {
        html += `<div class="resultados-seccion">
            <h4><i class="fas fa-question-circle"></i> Cuestionarios (${resultados.cuestionarios.length})</h4>
            <div class="resultados-lista">
                ${resultados.cuestionarios.map(q => `
                    <div class="resultado-item" onclick="verificarPagosYAcceder('${q.id}', 'cuestionario'); closeModal();">
                        <div class="resultado-titulo">${q.titulo}</div>
                        <div class="resultado-meta">
                            <span><i class="fas fa-question-circle"></i> ${q.preguntas?.length || 0} preguntas</span>
                            <span><i class="fas fa-calendar"></i> ${q.fechaRegistro ? new Date(q.fechaRegistro).toLocaleDateString() : ''}</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>`;
    }

    // MATERIALES
    if (resultados.materiales?.length > 0) {
        html += `<div class="resultados-seccion">
            <h4><i class="fas fa-folder"></i> Materiales (${resultados.materiales.length})</h4>
            <div class="resultados-lista">
                ${resultados.materiales.map(m => `
                    <div class="resultado-item">
                        <div class="resultado-titulo">${m.titulo}</div>
                        <div class="resultado-meta">
                            <span><i class="fas fa-file"></i> ${m.tipo || 'Archivo'}</span>
                            <span><i class="fas fa-calendar"></i> ${m.fecha ? new Date(m.fecha).toLocaleDateString() : ''}</span>
                        </div>
                        ${m.url ? `<a href="${m.url}" target="_blank" class="btn-small"><i class="fas fa-download"></i> Descargar</a>` : ''}
                    </div>
                `).join('')}
            </div>
        </div>`;
    }

    if (totalResultados === 0) {
        html += `<div class="empty-search"><i class="fas fa-search"></i><p>No se encontraron resultados</p></div>`;
    }

    html += `</div>`;

    // Mostrar en modal o contenedor
    const container = document.getElementById('modalBody');
    if (container) {
        container.innerHTML = html;
        document.getElementById('modalTitle').textContent = '🔍 Resultados de Búsqueda';
    }
}

/**
 * Filtros avanzados por dificultad
 */
function aplicarFiltrosAvanzados(tipo, opciones = {}) {
    const { dificultad, estado, modulo, tipo_contenido } = opciones;

    switch(tipo) {
        case 'clases':
            if (dificultad) {
                filteredClases = filteredClases.filter(c => c.dificultad === dificultad);
            }
            if (estado) {
                filteredClases = filteredClases.filter(c => c.estado === estado);
            }
            renderClases();
            break;

        case 'actividades':
            if (dificultad) {
                filteredActividades = filteredActividades.filter(a => a.dificultad === dificultad);
            }
            if (estado === 'completadas') {
                filteredActividades = filteredActividades.filter(a => a.isCompleted);
            } else if (estado === 'pendientes') {
                filteredActividades = filteredActividades.filter(a => !a.isCompleted);
            }
            renderActividades();
            break;

        case 'videos':
            if (tipo_contenido) {
                filteredVideos = filteredVideos.filter(v => v.tipo === tipo_contenido);
            }
            renderVideos();
            break;

        case 'cuestionarios':
            if (estado === 'respondidos') {
                filteredCuestionarios = filteredCuestionarios.filter(c => c.intentosRealizados > 0);
            } else if (estado === 'pendientes') {
                filteredCuestionarios = filteredCuestionarios.filter(c => c.intentosRealizados === 0);
            }
            renderCuestionarios();
            break;

        case 'materiales':
            if (tipo_contenido) {
                filteredMateriales = filteredMateriales.filter(m => m.tipo === tipo_contenido);
            }
            renderMateriales();
            break;
    }
}

/**
 * Búsqueda por dificultad
 */
function filtrarPorDificultad(tipo, dificultad) {
    showToast(`Filtrando ${tipo} por dificultad: ${dificultad}`, 'info');
    aplicarFiltrosAvanzados(tipo, { dificultad });
}

/**
 * Búsqueda por estado
 */
function filtrarPorEstado(tipo, estado) {
    showToast(`Filtrando ${tipo} por estado: ${estado}`, 'info');
    aplicarFiltrosAvanzados(tipo, { estado });
}

/**
 * Búsqueda por tipo de contenido
 */
function filtrarPorTipo(tipo, tipoContenido) {
    showToast(`Filtrando ${tipo} por tipo: ${tipoContenido}`, 'info');
    aplicarFiltrosAvanzados(tipo, { tipo_contenido: tipoContenido });
}

/**
 * Búsqueda combinada: texto + filtros
 */
async function busquedaAvanzada(termino, tipo, filtros = {}) {
    const searchTerm = termino?.toLowerCase().trim() || '';
    
    switch(tipo) {
        case 'clases':
            if (searchTerm) {
                filteredClases = allClases.filter(c =>
                    c.titulo?.toLowerCase().includes(searchTerm) ||
                    c.descripcion?.toLowerCase().includes(searchTerm)
                );
            }
            aplicarFiltrosAvanzados('clases', filtros);
            break;

        case 'actividades':
            if (searchTerm) {
                filteredActividades = allActividades.filter(a =>
                    a.titulo?.toLowerCase().includes(searchTerm) ||
                    a.descripcion?.toLowerCase().includes(searchTerm)
                );
            }
            aplicarFiltrosAvanzados('actividades', filtros);
            break;

        case 'videos':
            if (searchTerm) {
                filteredVideos = allVideos.filter(v =>
                    v.titulo?.toLowerCase().includes(searchTerm) ||
                    v.descripcion?.toLowerCase().includes(searchTerm)
                );
            }
            aplicarFiltrosAvanzados('videos', filtros);
            break;

        case 'cuestionarios':
            if (searchTerm) {
                filteredCuestionarios = allCuestionarios.filter(c =>
                    c.titulo?.toLowerCase().includes(searchTerm) ||
                    c.descripcion?.toLowerCase().includes(searchTerm)
                );
            }
            aplicarFiltrosAvanzados('cuestionarios', filtros);
            break;

        case 'materiales':
            if (searchTerm) {
                filteredMateriales = allMateriales.filter(m =>
                    m.titulo?.toLowerCase().includes(searchTerm) ||
                    m.descripcion?.toLowerCase().includes(searchTerm)
                );
            }
            aplicarFiltrosAvanzados('materiales', filtros);
            break;
    }
}

/**
 * Exponer funciones globalmente
 */
window.busquedaGlobal = busquedaGlobal;
window.mostrarResultadosBusqueda = mostrarResultadosBusqueda;
window.busquedaAvanzada = busquedaAvanzada;
window.filtrarPorDificultad = filtrarPorDificultad;
window.filtrarPorEstado = filtrarPorEstado;
window.filtrarPorTipo = filtrarPorTipo;
window.aplicarFiltrosAvanzados = aplicarFiltrosAvanzados;

// =================== FIN BLOQUE 6: BÚSQUEDA MEJORADA ===================

// =================== BLOQUE 7: PREVIEW ADMIN - SPLIT VIEW EDITOR/PREVIEW ===================

/**
 * Sistema de preview en vivo para administrador
 * Sincroniza editor CKEditor con vista previa en tiempo real
 */

// Estado global del preview
let previewState = {
    editorInstance: null,
    previewContainer: null,
    isEnabled: false,
    autoUpdateInterval: null
};

/**
 * Inicializar split view con editor y preview
 */
function initializeSplitViewPreview(editorContainerId, previewContainerId) {
    const editorContainer = document.getElementById(editorContainerId);
    const previewContainer = document.getElementById(previewContainerId);

    if (!editorContainer || !previewContainer) {
        console.error('❌ Contenedores no encontrados para split view');
        return false;
    }

    // Aplicar estilos de split view
    const parentContainer = editorContainer.parentElement;
    if (parentContainer) {
        parentContainer.style.display = 'grid';
        parentContainer.style.gridTemplateColumns = '1fr 1fr';
        parentContainer.style.gap = '1.5rem';
        parentContainer.style.marginBottom = '2rem';
    }

    editorContainer.style.flex = '1';
    previewContainer.style.flex = '1';
    previewContainer.style.border = '2px solid #e2e8f0';
    previewContainer.style.borderRadius = '8px';
    previewContainer.style.padding = '1.5rem';
    previewContainer.style.backgroundColor = '#ffffff';
    previewContainer.style.maxHeight = '600px';
    previewContainer.style.overflowY = 'auto';
    previewContainer.style.boxShadow = '0 4px 6px rgba(0,0,0,0.07)';

    previewState.previewContainer = previewContainer;
    previewState.isEnabled = true;

    console.log('✅ Split view preview inicializado');
    return true;
}

/**
 * Actualizar preview cuando cambia el editor
 * Se llama desde los listeners de CKEditor
 */
function actualizarPreviewFromEditor(editorData, previewContainerId) {
    const previewContainer = document.getElementById(previewContainerId);
    if (!previewContainer) return;

    // Sanitizar HTML para security
    const sanitized = sanitizeHTML(editorData);
    
    previewContainer.innerHTML = sanitized;
    console.log('🔄 Preview actualizado con contenido en vivo');
}

/**
 * Sanitizar HTML para evitar XSS
 */
function sanitizeHTML(html) {
    const tempDiv = document.createElement('div');
    tempDiv.textContent = html;
    let sanitized = tempDiv.innerHTML;

    // Permitir tags necesarios
    const allowedTags = ['p', 'br', 'strong', 'em', 'u', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'img', 'a', 'blockquote', 'pre', 'code'];
    const tempDiv2 = document.createElement('div');
    tempDiv2.innerHTML = html;

    // Remover scripts
    const scripts = tempDiv2.querySelectorAll('script, style, iframe');
    scripts.forEach(s => s.remove());

    // Validar atributos en links
    const links = tempDiv2.querySelectorAll('a');
    links.forEach(link => {
        const href = link.getAttribute('href');
        if (href && (href.startsWith('javascript:') || href.startsWith('data:'))) {
            link.removeAttribute('href');
        }
    });

    // Validar atributos en imágenes
    const images = tempDiv2.querySelectorAll('img');
    images.forEach(img => {
        const src = img.getAttribute('src');
        if (src && (src.startsWith('javascript:') || src.startsWith('data:script'))) {
            img.removeAttribute('src');
        }
        // Límite de tamaño de imagen
        img.style.maxWidth = '100%';
        img.style.height = 'auto';
    });

    return tempDiv2.innerHTML;
}

/**
 * Crear preview container HTML
 */
function crearPreviewContainer(previewId) {
    const previewHtml = `
        <div id="${previewId}" class="preview-content-area">
            <div style="text-align: center; padding: 2rem; color: #a0aec0;">
                <i class="fas fa-eye" style="font-size: 2rem; margin-bottom: 1rem; display: block;"></i>
                <p><strong>Preview en vivo</strong></p>
                <small>Los cambios aparecerán aquí automáticamente...</small>
            </div>
        </div>
    `;
    return previewHtml;
}

/**
 * Toggler para mostrar/ocultar preview (responsive)
 */
function togglePreviewPanel(shouldShow = true) {
    if (!previewState.previewContainer) return;
    
    previewState.previewContainer.style.display = shouldShow ? 'block' : 'none';
    console.log(`👁️ Preview panel ${shouldShow ? 'mostrado' : 'ocultado'}`);
}

/**
 * Exportar preview como HTML descargable
 */
function exportPreviewAsHTML(titulo = 'preview') {
    if (!previewState.previewContainer) {
        showToast('No hay preview para exportar', 'error');
        return;
    }

    const contenido = previewState.previewContainer.innerHTML;
    const htmlCompleto = `
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${titulo}</title>
    <style>
        body { 
            font-family: 'Inter', -apple-system, 'Segoe UI', sans-serif;
            line-height: 1.6;
            max-width: 900px;
            margin: 0 auto;
            padding: 20px;
            background: #f8fafc;
            color: #0f2138;
        }
        .preview-content-area {
            background: white;
            padding: 2rem;
            border-radius: 8px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.07);
        }
        img { max-width: 100%; height: auto; }
        code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; }
        blockquote { border-left: 4px solid #667eea; padding-left: 1rem; margin-left: 0; }
    </style>
</head>
<body>
    <div class="preview-content-area">
        ${contenido}
    </div>
</body>
</html>
    `;

    const blob = new Blob([htmlCompleto], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${titulo.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Preview exportado como HTML', 'success');
}

/**
 * Copiar preview al portapapeles
 */
function copyPreviewToClipboard() {
    if (!previewState.previewContainer) {
        showToast('No hay contenido para copiar', 'error');
        return;
    }

    const contenido = previewState.previewContainer.innerHTML;
    navigator.clipboard.writeText(contenido).then(() => {
        showToast('Preview copiado al portapapeles', 'success');
    }).catch(() => {
        showToast('No se pudo copiar al portapapeles', 'error');
    });
}

/**
 * Obtener HTML del preview
 */
function getPreviewHTML() {
    if (!previewState.previewContainer) return '';
    return previewState.previewContainer.innerHTML;
}

/**
 * Establecer contenido del preview manualmente
 */
function setPreviewContent(html) {
    if (!previewState.previewContainer) return;
    
    previewState.previewContainer.innerHTML = sanitizeHTML(html);
    console.log('✏️ Contenido del preview actualizado manualmente');
}

/**
 * Limpiar preview
 */
function clearPreview() {
    if (previewState.previewContainer) {
        previewState.previewContainer.innerHTML = `
            <div style="text-align: center; padding: 2rem; color: #a0aec0;">
                <i class="fas fa-empty-set" style="font-size: 2rem;"></i>
                <p>Sin contenido</p>
            </div>
        `;
    }
}

/**
 * Auto-actualizar preview cada X ms (para performance)
 */
function startAutoPreviewUpdate(delayMs = 500) {
    if (previewState.autoUpdateInterval) {
        clearInterval(previewState.autoUpdateInterval);
    }

    previewState.autoUpdateInterval = setInterval(() => {
        // Este intervalo se usará para debounce en editores
        // Evita actualizar preview en cada keystroke
    }, delayMs);

    console.log(`⏱️ Auto-update iniciado cada ${delayMs}ms`);
}

/**
 * Detener auto-actualización
 */
function stopAutoPreviewUpdate() {
    if (previewState.autoUpdateInterval) {
        clearInterval(previewState.autoUpdateInterval);
        previewState.autoUpdateInterval = null;
        console.log('⏹️ Auto-update detenido');
    }
}

/**
 * Integración con CKEditor: agregar listener a editor
 */
function connectCKEditorToPreview(editor, previewContainerId) {
    if (!editor) {
        console.warn('⚠️ Editor no disponible');
        return;
    }

    // Listener en tiempo real
    editor.model.document.on('change:data', () => {
        const editorData = editor.getData();
        actualizarPreviewFromEditor(editorData, previewContainerId);
    });

    console.log('🔗 CKEditor conectado al preview');
}

/**
 * Exponer funciones globalmente
 */
window.initializeSplitViewPreview = initializeSplitViewPreview;
window.actualizarPreviewFromEditor = actualizarPreviewFromEditor;
window.sanitizeHTML = sanitizeHTML;
window.togglePreviewPanel = togglePreviewPanel;
window.exportPreviewAsHTML = exportPreviewAsHTML;
window.copyPreviewToClipboard = copyPreviewToClipboard;
window.getPreviewHTML = getPreviewHTML;
window.setPreviewContent = setPreviewContent;
window.clearPreview = clearPreview;
window.startAutoPreviewUpdate = startAutoPreviewUpdate;
window.stopAutoPreviewUpdate = stopAutoPreviewUpdate;
window.connectCKEditorToPreview = connectCKEditorToPreview;
window.crearPreviewContainer = crearPreviewContainer;

// =================== FIN BLOQUE 7: PREVIEW ADMIN ===================

// =================== BLOQUE 8: ANALYTICS + EXTRAS (DASHBOARD DE MÉTRICAS) ===================

/**
 * Sistema de Analytics para estudiantes y administradores
 * Incluye: tiempo de lectura, estadísticas de uso, PDF export, bookmarks
 */

// Estado global de analytics
let analyticsState = {
    clasesVistas: 0,
    actividadesCompletadas: 0,
    tiempoTotalEstudio: 0,
    ultimaActividad: null,
    bookmarks: []
};

/**
 * Calcular tiempo de lectura en minutos
 * Fórmula: palabras ÷ 200 palabras por minuto (promedio)
 */
function calcularTiempoLectura(texto) {
    if (!texto) return 0;
    
    // Remover HTML tags
    const textoLimpio = texto.replace(/<[^>]*>/g, '');
    
    // Contar palabras
    const palabras = textoLimpio.trim().split(/\s+/).length;
    
    // Calcular minutos (200 palabras por minuto es el promedio)
    const minutos = Math.ceil(palabras / 200);
    
    return Math.max(1, minutos); // Mínimo 1 minuto
}

/**
 * Mostrar tiempo de lectura estimado
 */
function mostrarTiempoLectura(contenido, elementId) {
    const minutos = calcularTiempoLectura(contenido);
    const elemento = document.getElementById(elementId);
    
    if (elemento) {
        elemento.innerHTML = `
            <div style="display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 1rem; background: #f0f9ff; border-left: 4px solid #3b82f6; border-radius: 6px; color: #1e40af; font-weight: 600;">
                <i class="fas fa-hourglass-half"></i>
                <span>Tiempo de lectura: ~${minutos} min</span>
            </div>
        `;
    }
    
    return minutos;
}

/**
 * Exportar contenido a PDF
 */
async function exportarAPDF(titulo, contenido, nombreArchivo = 'documento') {
    try {
        // Cargar html2pdf si no está disponible
        if (typeof html2pdf === 'undefined') {
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
            document.head.appendChild(script);
            
            // Esperar a que se cargue
            await new Promise(resolve => {
                script.onload = resolve;
            });
        }

        // Crear elemento HTML para PDF
        const element = document.createElement('div');
        element.innerHTML = `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
                <h1 style="color: #1e3a8a; border-bottom: 3px solid #667eea; padding-bottom: 10px;">${titulo}</h1>
                <div style="margin-top: 20px; line-height: 1.6;">
                    ${contenido}
                </div>
                <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #ddd; color: #999; font-size: 12px;">
                    <p>Generado desde Charlotte - Plataforma Educativa</p>
                    <p>Fecha: ${new Date().toLocaleString('es-ES')}</p>
                </div>
            </div>
        `;

        // Configurar opciones de PDF
        const opt = {
            margin: 10,
            filename: `${nombreArchivo}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2 },
            jsPDF: { orientation: 'portrait', unit: 'mm', format: 'a4' }
        };

        // Generar PDF
        html2pdf().set(opt).from(element).save();
        
        showToast('PDF exportado exitosamente', 'success');
        console.log('📄 PDF exportado:', nombreArchivo);
        
    } catch (error) {
        console.error('Error exportando PDF:', error);
        showToast('Error al exportar PDF', 'error');
    }
}

/**
 * Sistema de Bookmarks/Favoritos
 */
function toggleBookmark(itemId, itemType = 'clase') {
    const isBookmarked = localStorage.getItem(`bookmark-${itemType}-${itemId}`) === 'true';
    
    if (isBookmarked) {
        localStorage.removeItem(`bookmark-${itemType}-${itemId}`);
        analyticsState.bookmarks = analyticsState.bookmarks.filter(b => b.id !== itemId);
        showToast('Removido de favoritos', 'info');
    } else {
        localStorage.setItem(`bookmark-${itemType}-${itemId}`, 'true');
        analyticsState.bookmarks.push({ id: itemId, type: itemType, fecha: new Date().toISOString() });
        showToast('Agregado a favoritos', 'success');
    }
    
    // Guardar bookmarks en Firestore
    guardarBookmarksEnFirestore();
}

/**
 * Obtener todos los bookmarks
 */
function obtenerBookmarks() {
    const bookmarks = [];
    const keys = Object.keys(localStorage);
    
    keys.forEach(key => {
        if (key.startsWith('bookmark-')) {
            const [, type, id] = key.split('-');
            bookmarks.push({ id, type, key });
        }
    });
    
    return bookmarks;
}

/**
 * Mostrar panel de bookmarks
 */
function mostrarPanelBookmarks() {
    const bookmarks = obtenerBookmarks();
    
    const panel = `
        <div class="panel-flotante" style="position: fixed; top: 80px; right: 20px; background: white; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.2); max-width: 400px; max-height: 500px; overflow: hidden; z-index: 9998; border: 1px solid #e2e8f0; display: flex; flex-direction: column;">
            <div style="padding: 16px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0;">
                <span style="font-weight: 600; color: #333;"><i class="fas fa-bookmark"></i> Favoritos (${bookmarks.length})</span>
                <button onclick="this.closest('.panel-flotante').remove()" style="background: none; border: none; font-size: 18px; cursor: pointer;">×</button>
            </div>
            <div style="flex: 1; overflow-y: auto; padding: 16px;">
                ${bookmarks.length === 0 ? 
                    '<div style="padding: 20px; text-align: center; color: #999;">No tienes favoritos aún</div>' :
                    bookmarks.map(b => `
                        <div style="padding: 12px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 8px; background: #f8fafc;">
                            <div style="display: flex; justify-content: space-between; align-items: center;">
                                <span style="font-weight: 600; color: #333; font-size: 14px;">${b.type}</span>
                                <button onclick="toggleBookmark('${b.id}', '${b.type}')" style="background: #ef4444; color: white; border: none; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 12px;">
                                    <i class="fas fa-trash"></i>
                                </button>
                            </div>
                            <small style="color: #64748b;">ID: ${b.id}</small>
                        </div>
                    `).join('')
                }
            </div>
        </div>
    `;
    
    let existing = document.querySelector('[style*="position: fixed"][style*="right: 20px"]');
    if (existing && existing !== document.body) existing.remove();
    
    const container = document.createElement('div');
    container.innerHTML = panel;
    document.body.appendChild(container.firstElementChild);
}

/**
 * Guardar bookmarks en Firestore
 */
async function guardarBookmarksEnFirestore() {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return;
        
        const bookmarks = obtenerBookmarks();
        const bookmarksRef = doc(db, 'usuarios', currentUser.id, 'preferencias', 'bookmarks');
        
        await setDoc(bookmarksRef, {
            bookmarks: bookmarks,
            fechaActualizacion: new Date().toISOString()
        }, { merge: true });
        
        console.log('✅ Bookmarks guardados en Firestore');
    } catch (error) {
        console.warn('⚠️ No se pudieron guardar bookmarks en Firestore:', error);
    }
}

/**
 * Dashboard de Analytics para estudiantes
 */
function mostrarDashboardAnalytics() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
    
    // Calcular estadísticas
    const clasesCompletadas = Object.keys(localStorage)
        .filter(k => k.startsWith('clase-') && k.endsWith('-completed'))
        .length;
    
    const actividadesCompletadas = Object.keys(localStorage)
        .filter(k => k.startsWith('actividad-') && k.endsWith('-completed'))
        .length;
    
    const videosVistos = Object.keys(localStorage)
        .filter(k => k.startsWith('video-') && k.endsWith('-watched'))
        .length;
    
    const bookmarks = obtenerBookmarks().length;

    const dashboard = `
        <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 2rem; border-radius: 12px; margin-bottom: 2rem;">
            <h2 style="margin: 0 0 1rem 0; display: flex; align-items: center; gap: 0.5rem;">
                <i class="fas fa-chart-line"></i> Mi Progreso
            </h2>
            
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin-top: 1.5rem;">
                <div style="background: rgba(255,255,255,0.2); padding: 1rem; border-radius: 8px; text-align: center;">
                    <div style="font-size: 2rem; font-weight: 700;">${clasesCompletadas}</div>
                    <div style="font-size: 0.9rem; opacity: 0.9;">Clases Completadas</div>
                </div>
                
                <div style="background: rgba(255,255,255,0.2); padding: 1rem; border-radius: 8px; text-align: center;">
                    <div style="font-size: 2rem; font-weight: 700;">${actividadesCompletadas}</div>
                    <div style="font-size: 0.9rem; opacity: 0.9;">Actividades Completadas</div>
                </div>
                
                <div style="background: rgba(255,255,255,0.2); padding: 1rem; border-radius: 8px; text-align: center;">
                    <div style="font-size: 2rem; font-weight: 700;">${videosVistos}</div>
                    <div style="font-size: 0.9rem; opacity: 0.9;">Videos Vistos</div>
                </div>
                
                <div style="background: rgba(255,255,255,0.2); padding: 1rem; border-radius: 8px; text-align: center;">
                    <div style="font-size: 2rem; font-weight: 700;">${bookmarks}</div>
                    <div style="font-size: 0.9rem; opacity: 0.9;">Favoritos</div>
                </div>
            </div>
        </div>
    `;
    
    return dashboard;
}

/**
 * Calcular porcentaje de progreso general
 */
function calcularProgresoGeneral() {
    const clasesCompletadas = Object.keys(localStorage)
        .filter(k => k.startsWith('clase-') && k.endsWith('-completed'))
        .length;
    
    const actividadesCompletadas = Object.keys(localStorage)
        .filter(k => k.startsWith('actividad-') && k.endsWith('-completed'))
        .length;
    
    const videosVistos = Object.keys(localStorage)
        .filter(k => k.startsWith('video-') && k.endsWith('-watched'))
        .length;
    
    const totalItems = (clasesCompletadas + actividadesCompletadas + videosVistos) || 1;
    const completados = clasesCompletadas + actividadesCompletadas + videosVistos;
    
    return Math.round((completados / Math.max(totalItems, 1)) * 100);
}

/**
 * Registrar actividad del usuario
 */
function registrarActividad(tipo, datos) {
    try {
        const now = new Date();
        const actividad = {
            tipo: tipo,
            datos: datos,
            timestamp: Date.now(),
            fecha: now.toISOString()
        };
        
        // Guardar en localStorage
        const actividades = JSON.parse(localStorage.getItem('actividades_usuario') || '[]');
        actividades.push(actividad);
        
        // Mantener solo últimas 100 actividades
        if (actividades.length > 100) {
            actividades.shift();
        }
        
        localStorage.setItem('actividades_usuario', JSON.stringify(actividades));
        
        // Marcar logro Búho Nocturno si la actividad es después de las 10 PM
        if (now.getHours() >= 22) {
            localStorage.setItem('nightOwlUnlocked', 'true');
        }
        
        // Guardar en Firestore si es posible
        guardarActividadEnFirestore(actividad);
        
        console.log(`📊 Actividad registrada: ${tipo}`);
    } catch (error) {
        console.warn('⚠️ Error registrando actividad:', error);
    }
}

/**
 * Guardar actividad en Firestore
 */
async function guardarActividadEnFirestore(actividad) {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return;
        
        const actividadesRef = collection(db, 'usuarios', currentUser.id, 'actividades');
        await addDoc(actividadesRef, actividad);
        
    } catch (error) {
        console.warn('⚠️ No se pudo guardar actividad en Firestore:', error);
    }
}

/**
 * Obtener estadísticas de uso
 */
function obtenerEstadisticasUso() {
    const actividades = JSON.parse(localStorage.getItem('actividades_usuario') || '[]');
    
    const estadisticas = {
        totalActividades: actividades.length,
        ultimaActividad: actividades[actividades.length - 1]?.fecha || null,
        actividadesPorTipo: {},
        actividadesUltimas24h: 0
    };
    
    const hace24h = Date.now() - (24 * 60 * 60 * 1000);
    
    actividades.forEach(act => {
        // Contar por tipo
        estadisticas.actividadesPorTipo[act.tipo] = (estadisticas.actividadesPorTipo[act.tipo] || 0) + 1;
        
        // Contar últimas 24h
        if (act.timestamp > hace24h) {
            estadisticas.actividadesUltimas24h++;
        }
    });
    
    return estadisticas;
}

/**
 * Exponer funciones globalmente
 */
window.calcularTiempoLectura = calcularTiempoLectura;
window.mostrarTiempoLectura = mostrarTiempoLectura;
window.exportarAPDF = exportarAPDF;
window.toggleBookmark = toggleBookmark;
window.obtenerBookmarks = obtenerBookmarks;
window.mostrarPanelBookmarks = mostrarPanelBookmarks;
window.mostrarDashboardAnalytics = mostrarDashboardAnalytics;
window.calcularProgresoGeneral = calcularProgresoGeneral;
window.registrarActividad = registrarActividad;
window.obtenerEstadisticasUso = obtenerEstadisticasUso;

// =================== FIN BLOQUE 8: ANALYTICS + EXTRAS ===================

async function loadActividadDetail(id) {
    try {
        const docRef = doc(db, 'activities', id);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const actividad = { ...docSnap.data(), entrega: allActividades.find(item => item.id === id && !item.esInteractiva)?.entrega };
            document.getElementById('modalTitle').textContent = `Entregar: ${actividad.titulo}`;
            document.getElementById('modalBody').innerHTML = `
                <div class="actividad-detail">
                    <div class="actividad-info">
                        <div class="info-section">
                            <h3><i class="fas fa-info-circle"></i> Información de la Actividad</h3>
                            <div class="info-grid">
                                <div class="info-item">
                                    <span class="info-label">Programa:</span>
                                    <span class="info-value">${actividad.programa}</span>
                                </div>
                                <div class="info-item">
                                    <span class="info-label">Fecha de publicación:</span>
                                    <span class="info-value">${actividad.fechaRegistro ? new Date(actividad.fechaRegistro).toLocaleDateString('es-ES') : 'N/A'}</span>
                                </div>
                                <div class="info-item">
                                    <span class="info-label">Fecha límite:</span>
                                    <span class="info-value">${actividad.fechaLimite ? new Date(actividad.fechaLimite).toLocaleDateString('es-ES') : 'Sin límite'}</span>
                                </div>
                                <div class="info-item">
                                    <span class="info-label">Estado:</span>
                                    <span class="info-value status-${new Date() > new Date(actividad.fechaLimite) ? 'vencida' : 'activa'}">
                                        ${new Date() > new Date(actividad.fechaLimite) ? 'Vencida' : 'Activa'}
                                    </span>
                                </div>
                            </div>
                        </div>
                        
                        <div class="info-section">
                            <h3><i class="fas fa-clipboard-list"></i> Instrucciones</h3>
                            <div class="instrucciones-content">
                                ${actividad.instrucciones || 'No hay instrucciones específicas.'}
                            </div>
                            ${actividad.archivoUrl ? '<div class="archivo-adjunto"><i class="fas fa-paperclip"></i><a href="' + actividad.archivoUrl + '" target="_blank" class="archivo-link">Descargar archivo adjunto</a></div>' : ''}
                            ${actividad.adjuntoDrive ? '<div id="actividadArchivoDrive" class="archivo-adjunto"></div>' : ''}
                        </div>
                    </div>
                    
                    <div class="entrega-section">
                        <h3><i class="fas fa-edit"></i> Tu Entrega</h3>
                        <div class="editor-container">
                            <textarea id="entregaEditor" placeholder="Escribe tu entrega aquí..."></textarea>
                        </div>
                        <div class="archivo-adjunto" style="margin-top:16px;">
                            <label for="entregaArchivo">Adjuntar respuesta (opcional)</label>
                            <input type="file" id="entregaArchivo" ${actividad.entrega?.calificada && !actividad.entrega.reintentoPermitido ? 'disabled' : ''}>
                            <p>Un archivo de hasta 25 MB. Puedes enviar texto, un archivo o ambos. Sin un archivo nuevo, se conserva el adjunto anterior.</p>
                            <p>Para subir archivos necesitas verificar tu correo de Charlotte. <button type="button" onclick="verificarCorreoTareas()">Verificar mi correo</button></p>
                            <p id="entregaArchivoProgreso" role="status" aria-live="polite"></p>
                        </div>
                        <div class="entrega-actions">
                            <button class="btn-modal btn-secondary" onclick="guardarBorrador('${id}')">
                                <i class="fas fa-save"></i> Guardar Borrador
                            </button>
                            ${!actividad.entrega || !actividad.entrega.calificada || actividad.entrega.reintentoPermitido ? '<button id="enviarEntregaBtn" class="btn-modal btn-primary-modal" onclick="submitEntrega(\'' + id + '\')"><i class="fas fa-paper-plane"></i> Entregar Actividad</button>' : '<div class="entrega-calificada-msg"><i class="fas fa-check-circle"></i> Esta actividad ya ha sido calificada y no se puede modificar.</div>'}
                        </div>
                        <div class="entrega-info">
                            <small><i class="fas fa-info-circle"></i> El texto se guarda automáticamente cada 10 segundos. El archivo solo se envía al pulsar Entregar Actividad.</small>
                            <small id="autoguardado-indicator" style="display: block; margin-top: 5px; color: #666; font-weight: 500;">⏳ Preparando autoguardado...</small>
                        </div>
                    </div>

                    ${actividad.entrega ? '<div class="entrega-section"><h3><i class="fas fa-paper-plane"></i> Entrega Enviada</h3><div class="entrega-enviada"><div class="entrega-meta"><span><i class="fas fa-calendar"></i> Enviada: ' + new Date(actividad.entrega.fechaEntrega).toLocaleDateString('es-ES') + '</span><span class="entrega-status ' + (actividad.entrega.calificada && !actividad.entrega.requiereRevision ? 'status-calificada' : 'status-pendiente') + '">' + (actividad.entrega.requiereRevision ? 'Pendiente de revisión' : (actividad.entrega.calificada ? 'Calificada' : 'Pendiente de calificación')) + '</span></div><div class="entrega-contenido">' + actividad.entrega.entrega + '</div>' + (actividad.entrega.calificada ? '<div class="calificacion-section"><h4><i class="fas fa-star"></i> Calificación</h4><div class="calificacion-info"><div class="nota"><span class="nota-label">Nota:</span><span class="nota-value">' + (CharlotteCalificaciones.actividadNota(actividad.entrega) ?? 'Pendiente') + (actividad.entrega.requiereRevision && !actividad.entrega.revisadaPorDocente ? ' (provisional)' : '') + '</span></div>' + (actividad.entrega.comentario ? '<div class="comentario"><span class="comentario-label">Comentario del profesor:</span><div class="comentario-text">' + actividad.entrega.comentario + '</div></div>' : '<div class="comentario"><span class="comentario-label">Comentario del profesor:</span><div class="comentario-text">No hay comentario</div></div>') + '</div></div>' : '') + '</div></div>' : ''}
                </div>
            `;
            if (actividad.adjuntoDrive) {
                window.CharlotteTareas.render(document.getElementById('actividadArchivoDrive'), { kind: 'tarea', activityId: id });
            }
            if (actividad.entrega?.adjuntoDrive) {
                const container = document.createElement('div');
                document.querySelector('#modalBody .entrega-enviada').appendChild(container);
                window.CharlotteTareas.render(container, { kind: 'entrega', submissionId: `${id}-${JSON.parse(sessionStorage.getItem('currentUser')).email}` });
            }
            
            // Clase para subir imágenes como base64 (con compresión)
            class Base64UploadAdapter {
                constructor(loader) {
                    this.loader = loader;
                }

                async upload() {
                    return this.loader.file
                        .then(file => new Promise(async (resolve, reject) => {
                            // Verificar tamaño del archivo (máximo 5MB antes de compresión)
                            if (file.size > 5 * 1024 * 1024) {
                                reject(new Error('La imagen es demasiado grande. Máximo 5MB.'));
                                return;
                            }
                            
                            // Comprimir imagen antes de convertir a base64
                            const compressedFile = await this.compressImage(file);
                            
                            const reader = new FileReader();
                            reader.onload = () => {
                                resolve({
                                    default: reader.result
                                });
                            };
                            reader.onerror = () => {
                                reject(reader.error);
                            };
                            reader.readAsDataURL(compressedFile);
                        }));
                }

                async compressImage(file) {
                    return new Promise((resolve) => {
                        const canvas = document.createElement('canvas');
                        const ctx = canvas.getContext('2d');
                        const img = new Image();
                        
                        img.onload = () => {
                            // Calcular nuevas dimensiones (máximo 800px de ancho/alto)
                            const maxSize = 800;
                            let { width, height } = img;
                            
                            if (width > height) {
                                if (width > maxSize) {
                                    height = (height * maxSize) / width;
                                    width = maxSize;
                                }
                            } else {
                                if (height > maxSize) {
                                    width = (width * maxSize) / height;
                                    height = maxSize;
                                }
                            }
                            
                            canvas.width = width;
                            canvas.height = height;
                            
                            // Dibujar imagen comprimida
                            ctx.drawImage(img, 0, 0, width, height);
                            
                            // Convertir a blob con calidad reducida
                            canvas.toBlob(resolve, 'image/jpeg', 0.8);
                        };
                        
                        img.src = URL.createObjectURL(file);
                    });
                }

                abort() {
                    // No se puede abortar la lectura de FileReader
                }
            }

            function Base64UploadAdapterPlugin(editor) {
                editor.plugins.get('FileRepository').createUploadAdapter = (loader) => {
                    return new Base64UploadAdapter(loader);
                };
            }
            
            // Inicializar CKEditor (igual que admin)
            setTimeout(() => {
                if (document.getElementById('entregaEditor')) {
                    ClassicEditor
                        .create(document.querySelector('#entregaEditor'), {
                            toolbar: ['heading', '|', 'bold', 'italic', '|', 'bulletedList', 'numberedList', 'outdent', 'indent', '|', 'link', 'imageUpload', 'blockQuote', 'insertTable', 'mediaEmbed', 'undo', 'redo'],
                            extraPlugins: [Base64UploadAdapterPlugin]
                        })
                        .then(async editor => {
                            entregaEditor = editor;
                            
                            // === BLOQUE 2: AUTOGUARDADO FIRESTORE ===
                            console.log(`📝 Inicializando editor para actividad ${id}`);
                            
                            // VALIDAR PREREQUISITOS
                            const prereqsCumplidos = await validarPrerrequisitos(id);
                            if (!prereqsCumplidos) {
                                console.warn(`❌ Prerequisitos no cumplidos para actividad ${id}`);
                                // Bloquear editor si faltan prerrequisitos
                                editor.isReadOnly = true;
                                const indicador = document.getElementById('autoguardado-indicator');
                                if (indicador) {
                                    indicador.innerHTML = '<span style="color: #ef4444;">❌ <strong>Debes completar las clases prerequisito antes de esta actividad</strong></span>';
                                }
                            }
                            
                            // RECUPERAR BORRADOR
                            const borrador = await recuperarBorrador(id);
                            if (borrador) {
                                if (editor.getData().trim()) {
                                    alert('Hay un borrador guardado, pero no se cargó porque ya empezaste a escribir. Guarda tu texto antes de volver a abrir la actividad.');
                                } else {
                                    console.log(`✅ Cargando borrador guardado previamente`);
                                    editor.setData(borrador);
                                }
                            }
                            
                            // INICIAR AUTOGUARDADO CADA 10 SEGUNDOS
                            iniciarAutoguardado(id);
                            
                            // Guardar manualmente cuando el usuario abandone el editor
                            editor.editing.view.document.on('change:data', () => {
                                // Actualizar indicador cada que escribe
                                const indicador = document.getElementById('autoguardado-indicator');
                                if (indicador && ultimoGuardado && (Date.now() - ultimoGuardado > 5000)) {
                                    indicador.textContent = '⏳ Último guardado hace ' + Math.round((Date.now() - ultimoGuardado) / 1000) + ' segundos';
                                    indicador.style.color = '#666';
                                }
                            });
                        })
                        .catch(error => {
                            console.error('Error inicializando editor:', error);
                        });
                }
            }, 100);
        }
    } catch (error) {
        console.error('Error loading actividad detail:', error);
        document.getElementById('modalBody').innerHTML = '<p>Error al cargar la actividad</p>';
    }
}

async function loadCuestionarioDetail(id) {
    try {
        const docRef = doc(db, 'cuestionarios', id);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const cuestionario = docSnap.data();
            document.getElementById('modalTitle').textContent = cuestionario.titulo;

            const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
            const respuestas = JSON.parse(localStorage.getItem('respuestasCuestionarios') || '{}');
            const misClave = `${currentUser.email}_${id}`;
            const misIntentos = respuestas[misClave] || [];
            const intentosRestantes = (cuestionario.intentos || 1) - misIntentos.length;
            const fechaLimite = cuestionario.fechaLimite ? new Date(cuestionario.fechaLimite) : null;
            const vencido = fechaLimite && new Date() > fechaLimite;
            const puedeResponder = !vencido && intentosRestantes > 0;

            let modalBody = `
                <p><strong>Descripción:</strong> ${cuestionario.descripcion || 'Sin descripción'}</p>
                <p><strong>Tiempo disponible:</strong> ${cuestionario.tiempoDisponible || 0} minutos</p>
                <p><strong>Intentos restantes:</strong> ${intentosRestantes}</p>
                ${fechaLimite ? '<p><strong>Fecha límite:</strong> ' + fechaLimite.toLocaleString('es-ES') + '</p>' : ''}
            `;

            if (misIntentos.length > 0) {
                modalBody += `
                    <div class="entrega-section">
                        <h3><i class="fas fa-check-circle"></i> Respuestas Enviadas</h3>
                        <p>Has enviado ${misIntentos.length} intento(s). Último: ${misIntentos[misIntentos.length - 1].fecha || 'N/A'}</p>
                        ${misIntentos[misIntentos.length - 1].calificada ? `
                            <div class="clase-calificacion">
                                <div class="calificacion-badge">
                                    <i class="fas fa-star"></i> Calificación: ${misIntentos[misIntentos.length - 1].calificacion || 'Pendiente'}
                                    ${misIntentos[misIntentos.length - 1].comentario ? `<br><small>Comentario: ${misIntentos[misIntentos.length - 1].comentario}</small>` : ''}
                                </div>
                            </div>
                        ` : '<p>Calificación pendiente.</p>'}
                    </div>
                `;
            }

            if (puedeResponder) {
                const preguntasHtml = cuestionario.preguntas.map((pregunta, index) => {
                    if (pregunta.tipo === 'multiple') {
                        const opciones = pregunta.opciones.map((op, i) => `
                            <label style="display: block; margin: 5px 0;">
                                <input type="radio" name="pregunta${index}" value="${i}"> ${op}
                            </label>
                        `).join('');
                        return `
                            <div style="margin-bottom: 20px;">
                                <p><strong>${index + 1}. ${pregunta.texto}</strong></p>
                                ${opciones}
                            </div>
                        `;
                    } else {
                        return `
                            <div style="margin-bottom: 20px;">
                                <p><strong>${index + 1}. ${pregunta.texto}</strong></p>
                                <textarea name="pregunta${index}" rows="3" style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 8px;"></textarea>
                            </div>
                        `;
                    }
                }).join('');

                modalBody += `
                    <div class="entrega-section">
                        <h3><i class="fas fa-edit"></i> Responder Cuestionario</h3>
                        <form id="cuestionarioForm">
                            ${preguntasHtml}
                            <button type="button" class="btn-modal btn-primary-modal" onclick="submitCuestionario('${id}')">Enviar Respuestas</button>
                        </form>
                    </div>
                `;
            } else {
                modalBody += '<p>No puedes responder este cuestionario (sin intentos restantes o vencido).</p>';
            }

            document.getElementById('modalBody').innerHTML = modalBody;
        }
    } catch (error) {
        console.error('Error loading cuestionario detail:', error);
        document.getElementById('modalBody').innerHTML = '<p>Error al cargar el cuestionario</p>';
    }
}

async function loadVideoDetail(id) {
    try {
        const docRef = doc(db, 'content', id);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            const video = docSnap.data();
            document.getElementById('modalTitle').textContent = video.titulo;
            
            // Detectar el tipo de enlace (YouTube, Vimeo, Drive o archivo) y armar el reproductor
            const videoUrl = video.url || video.videoUrl || '';
            const info = window.CharlotteVideo.analizar(videoUrl, video.originalSize);
            console.log('🔍 Detectando video:', { url: videoUrl, tipo: info.tipo, fuentes: info.fuentes });

            const videoPlayerHTML = window.CharlotteVideo.construirHtml(videoUrl, { id, titulo: video.titulo, tamano: video.originalSize });
            const escHtml = (texto) => String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

            document.getElementById('modalBody').innerHTML = `
                <p><strong>Descripción:</strong> ${escHtml(video.descripcion || 'Sin descripción')}</p>
                <p><strong>Programa:</strong> ${escHtml(video.programa)}</p>
                <p><strong>Duración:</strong> ${video.duracion ? escHtml(video.duracion) + ' min' : 'N/A'}</p>
                <p><strong>Fecha:</strong> ${video.fechaCreacion || video.fechaSubida ? new Date(video.fechaCreacion || video.fechaSubida).toLocaleDateString('es-ES') : 'N/A'}</p>
                <div style="margin-top: 20px;">
                    ${videoPlayerHTML}
                </div>
            `;

            const videoElement = window.CharlotteVideo.activar(document.getElementById('modalBody'), videoUrl, {
                id,
                tamano: video.originalSize,
                alError: (error, fuente) => console.warn('❌ No se pudo cargar el video desde', fuente, error && error.code)
            });

            // Guardar progreso del video al reproducir
            if (videoElement) {
                videoElement.addEventListener('play', () => {
                    localStorage.setItem(`video-${id}-progress`, '25');
                    console.log('▶️ Video reproduciendo:', video.titulo);
                    updateVideosStats();
                });
                videoElement.addEventListener('pause', () => {
                    const progress = Math.round((videoElement.currentTime / videoElement.duration) * 100);
                    localStorage.setItem(`video-${id}-progress`, progress);
                    console.log('⏸️ Pausado en', Math.round(videoElement.currentTime) + 's / ' + Math.round(videoElement.duration) + 's');
                });
                videoElement.addEventListener('ended', () => {
                    localStorage.setItem(`video-${id}-watched`, 'true');
                    localStorage.setItem(`video-${id}-progress`, '100');
                    console.log('✅ Video completado');
                    updateVideosStats();
                    otorgarPuntos('video', id);
                });
                
                // Restaurar posición si fue pausado
                const savedProgress = localStorage.getItem(`video-${id}-progress`);
                if (savedProgress && parseInt(savedProgress) > 0 && parseInt(savedProgress) < 100) {
                    videoElement.addEventListener('loadedmetadata', () => {
                        const seconds = (parseInt(savedProgress) / 100) * videoElement.duration;
                        if (Number.isFinite(seconds)) videoElement.currentTime = seconds;
                        console.log('⏩ Reanudando desde minuto', Math.round(videoElement.currentTime / 60));
                    }, { once: true });
                }
            }
        }
    } catch (error) {
        console.error('Error loading video detail:', error);
        document.getElementById('modalBody').innerHTML = '<p>Error al cargar el video</p>';
    }
}

async function submitEntrega(actividadId) {
    if (!entregaEditor) {
        alert('Editor no inicializado');
        return;
    }
    const entrega = entregaEditor.getData().trim();
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    const archivo = document.getElementById('entregaArchivo')?.files[0];
    const boton = document.getElementById('enviarEntregaBtn');
    const progreso = document.getElementById('entregaArchivoProgreso');
    if (archivo && (!archivo.size || archivo.size > 25 * 1024 * 1024)) return alert('Selecciona un archivo de hasta 25 MB.');
    let adjunto = null;
    let guardada = false;
    if (boton) {
        if (boton.disabled) return;
        boton.disabled = true;
    }
    try {
        if (!currentUser?.email) throw new Error('Inicia sesión antes de enviar tu entrega.');
        // Obtener información de la actividad
        const actividadDoc = await getDoc(doc(db, 'activities', actividadId));
        if (!actividadDoc.exists()) throw new Error('La actividad ya no existe.');
        const actividadData = actividadDoc.data();

        // Usar ID compuesto para asegurar unicidad por actividad y estudiante
        const entregaId = `${actividadId}-${currentUser.email}`;
        const entregaRef = doc(db, 'entregas', entregaId);
        const entregaAnterior = await getDoc(entregaRef);
        const anterior = entregaAnterior.exists() ? entregaAnterior.data() : null;
        if (!entrega && !archivo && !anterior?.adjuntoDrive) throw new Error('Escribe tu respuesta o adjunta un archivo.');
        if (anterior?.calificada && !anterior.reintentoPermitido) throw new Error('Esta entrega ya está calificada y no tiene un reintento autorizado.');
        if (archivo) {
            adjunto = await window.CharlotteTareas.upload(archivo, { kind: 'entrega', activityId: actividadId },
                message => { if (progreso) progreso.textContent = message; });
        }
        
        const contenido = document.createElement('div');
        contenido.innerHTML = entrega;
        const contieneImagen = !!contenido.querySelector('img, video, audio, iframe, object, embed');
        const evaluacionTexto = contieneImagen ? null : CharlotteCalificaciones.calificarRubrica(contenido.textContent || '', actividadData.rubricaAutomatica);

        const entregaGuardada = await runTransaction(db, async transaction => {
            const snap = await transaction.get(entregaRef);
            const anterior = snap.exists() ? snap.data() : null;
            if (anterior?.calificada && !anterior.reintentoPermitido) throw new Error('Esta entrega ya ha sido calificada y no tiene un reintento autorizado.');
            const archivoAdjunto = adjunto || anterior?.adjuntoDrive || null;
            const evaluacion = archivoAdjunto ? null : evaluacionTexto;
            const notaAnterior = anterior?.calificacionAutomatica ?? null;
            const revisadaAnterior = anterior?.revisadaPorDocente === true || (!!anterior?.calificada && anterior?.calificacionAutomatica == null && CharlotteCalificaciones.actividadNota(anterior) !== null);
            const reemplazaRevision = revisadaAnterior && evaluacion !== null;
            const mejor = evaluacion === null ? notaAnterior : (reemplazaRevision || notaAnterior === null ? evaluacion.nota : Math.max(notaAnterior, evaluacion.nota));
            const revisada = revisadaAnterior && !reemplazaRevision;
            const historial = anterior ? [...(anterior.historialIntentos || []), {
                entrega: anterior.entrega || '', fechaEntrega: anterior.fechaEntrega || '',
                nota: anterior.nota ?? null, calificacion: anterior.calificacion ?? null,
                fechaCalificacion: anterior.fechaCalificacion ?? null,
                revisadaPorDocente: revisadaAnterior, comentario: anterior.comentario || '',
                ...(anterior.adjuntoDrive ? { adjuntoDrive: anterior.adjuntoDrive } : {})
            }] : [];
            const fechaEntrega = new Date().toISOString();
            const datos = {
                ...anterior,
                actividadId, estudianteId: currentUser.email, nombre: currentUser.name || '',
                estudianteUid: window.auth?.currentUser?.uid || anterior?.estudianteUid || null,
                ...(archivoAdjunto ? { adjuntoDrive: archivoAdjunto } : {}),
                programa: currentUser.programa || '', entrega, fechaEntrega, fechaActualizacion: fechaEntrega,
                calificada: revisada || mejor !== null,
                nota: revisada ? CharlotteCalificaciones.actividadNota(anterior) : mejor,
                calificacionAutomatica: mejor,
                ...(reemplazaRevision ? { calificacion: null, comentario: '', fechaCalificacion: null, reemplazaRevisionAnterior: true } : {}),
                criteriosEvaluados: evaluacion?.detalles ?? [],
                revisadaPorDocente: revisada,
                requiereRevision: true, reintentoPermitido: false, historialIntentos: historial,
                actividadTitulo: actividadData.titulo || 'Sin título',
                actividadDescripcion: actividadData.instrucciones || 'Sin descripción',
                tipo: actividadData.tipo || 'General', modulo: actividadData.modulo || null,
                dificultad: actividadData.dificultad || null, tiempoEstimado: actividadData.tiempoEstimado || null
            };
            transaction.set(entregaRef, datos);
            return datos;
        });
        guardada = true;
        let confirmacionPendiente = false;
        if (adjunto) {
            try { await window.CharlotteTareas.confirm(adjunto.id); }
            catch (error) {
                console.error('Entrega guardada; confirmación del archivo pendiente:', error);
                confirmacionPendiente = true;
            }
        }
        
        // === BLOQUE 2: LIMPIAR AUTOGUARDADO ===
        let borradorPendiente = false;
        try {
            detenerAutoguardado();
            await limpiarBorrador(actividadId);
        } catch (error) {
            console.error('Entrega guardada; no se pudo limpiar el borrador:', error);
            borradorPendiente = true;
        }
        
        const notaGuardada = CharlotteCalificaciones.actividadNota(entregaGuardada);
        alert((notaGuardada !== null ? `Entrega enviada. Nota vigente: ${notaGuardada}/100${entregaGuardada.revisadaPorDocente ? ' (revisada por docente)' : ' (provisional)'}. La nueva entrega está pendiente de revisión.` :
            'Entrega enviada. La calificación está pendiente de revisión docente.') +
            (confirmacionPendiente ? ' El archivo está guardado, pero falta confirmar su registro; informa a administración.' : '') +
            (borradorPendiente ? ' La entrega está guardada; no se pudo limpiar el borrador anterior.' : ''));
        closeModal();
        // Recargar actividades para actualizar estado
        window.loadActividades();
    } catch (error) {
        console.error('Error submitting entrega:', error);
        let mensaje = (guardada ? 'La entrega ya está guardada, pero falló una actualización posterior: ' : 'Error al enviar la entrega: ') + error.message;
        if (adjunto && !guardada) {
            try { await window.CharlotteTareas.discard(adjunto.id); }
            catch (cleanupError) {
                console.error('No se pudo retirar el adjunto pendiente:', cleanupError);
                mensaje += ' No se pudo retirar el archivo pendiente; informa a administración.';
            }
        }
        if (progreso) progreso.textContent = mensaje;
        alert(mensaje);
    } finally {
        if (boton) boton.disabled = false;
    }
}

async function submitCuestionario(cuestionarioId) {
    const form = document.getElementById('cuestionarioForm');
    const formData = new FormData(form);
    const respuestas = [];
    for (let [key, value] of formData.entries()) {
        const index = parseInt(key.replace('pregunta', ''));
        respuestas[index] = value;
    }
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    try {
        if (!currentUser || !currentUser.email) {
            alert('No estás autenticado. Por favor inicia sesión e intenta nuevamente.');
            return;
        }

        await addDoc(collection(db, 'respuestasCuestionarios'), {
            cuestionarioId,
            estudianteId: currentUser.email,
            respuestas,
            fechaRespuesta: new Date().toISOString()
        });
        alert('Respuestas enviadas exitosamente');
        closeModal();
        loadCuestionarios(); // Recargar para actualizar estado
    } catch (error) {
        console.error('Error submitting cuestionario:', error);
        alert('Error al enviar las respuestas. ' + (error && error.message ? error.message : 'Intenta de nuevo.'));
    }
}

// =================== UTILIDADES PARA VALIDACIÓN DE URLs ===================
async function validateAndFixMaterialUrls() {
    try {

        const materialesQuery = query(collection(db, 'materials'));
        const materialesSnapshot = await getDocs(materialesQuery);

        let fixedCount = 0;
        let invalidCount = 0;

        for (const doc of materialesSnapshot.docs) {
            const material = doc.data();
            const materialId = doc.id;

            if (material.url) {
                const isValid = isValidUrl(material.url);

                if (!isValid) {

                    // Intentar corregir URLs comunes
                    let fixedUrl = material.url.trim();

                    // Agregar protocolo si falta
                    if (!fixedUrl.startsWith('http://') && !fixedUrl.startsWith('https://') && !fixedUrl.startsWith('//')) {
                        // Si parece una URL de Google Drive
                        if (fixedUrl.includes('drive.google.com') || fixedUrl.includes('docs.google.com')) {
                            fixedUrl = 'https://' + fixedUrl;
                        } else {
                            invalidCount++;
                            continue;
                        }
                    }

                    // Verificar si la URL corregida es válida
                    if (isValidUrl(fixedUrl)) {

                        await updateDoc(doc.ref, {
                            url: fixedUrl,
                            urlFixed: true,
                            urlFixedDate: new Date().toISOString()
                        });

                        fixedCount++;
                    } else {
                        invalidCount++;
                    }
                }
            } else {
                invalidCount++;
            }
        }

        if (fixedCount > 0) {
            alert(`Se corrigieron ${fixedCount} URLs automáticamente. ${invalidCount} URLs necesitan revisión manual.`);
        } else if (invalidCount > 0) {
            alert(`${invalidCount} materiales tienen URLs inválidas o faltantes. Revisa la consola para más detalles.`);
        } else {
            alert('¡Todas las URLs de materiales son válidas!');
        }

    } catch (error) {
        console.error('Error validating material URLs:', error);
        alert('Error al validar URLs: ' + error.message);
    }
}

// Función para ejecutar desde consola: validateAndFixMaterialUrls()

// Exponer funciones globales
window.openModal = openModal;
window.closeModal = closeModal;
window.submitEntrega = submitEntrega;
window.verificarCorreoTareas = async function () {
    try {
        const user = getAuth().currentUser;
        if (!user) throw new Error('Inicia sesión antes de verificar tu correo.');
        await reload(user);
        await user.getIdToken(true);
        if (user.emailVerified) {
            alert('Tu correo ya está verificado. Puedes adjuntar tu archivo.');
        } else {
            await sendEmailVerification(user);
            alert('Enviamos un enlace de verificación a tu correo. Ábrelo y vuelve a pulsar Verificar mi correo antes de subir el archivo.');
        }
    } catch (error) {
        console.error('No se pudo verificar el correo para tareas:', error);
        alert('No se pudo verificar el correo: ' + error.message);
    }
};
window.submitCuestionario = submitCuestionario;
window.setViewMode = setViewMode;
window.filterByCategory = filterByCategory;
window.changePage = changePage;
window.toggleClaseCompleted = toggleClaseCompleted;
window.setVideosViewMode = setVideosViewMode;
window.filterVideosByCategory = filterVideosByCategory;
window.changeVideosPage = changeVideosPage;
window.toggleVideoWatched = toggleVideoWatched;
window.setActividadesViewMode = setActividadesViewMode;
window.filterActividadesByCategory = filterActividadesByCategory;
window.changeActividadesPage = changeActividadesPage;
window.toggleActividadCompleted = toggleActividadCompleted;
window.guardarBorrador = guardarBorrador;
window.filterMaterialesByCategory = filterMaterialesByCategory;
window.filterMateriales = filterMateriales;
window.abrirMaterial = abrirMaterial;
window.markAsDownloaded = markAsDownloaded;
window.isValidUrl = isValidUrl;

// ============================================
// BLOQUE 2: AUTOGUARDADO EN FIRESTORE + VALIDACIÓN PRERREQUISITOS
// ============================================

// Estado global para autoguardado
let autoguardadoInterval = null;
let ultimoGuardado = null;
let actividadEnEdicion = null;
let guardadoBorradorEnCurso = Promise.resolve();

async function iniciarAutoguardado(actividadId) {
    actividadEnEdicion = actividadId;
    ultimoGuardado = Date.now();
    
    // Limpiar intervalo anterior si existe
    if (autoguardadoInterval) clearInterval(autoguardadoInterval);
    
    // Autoguardar cada 10 segundos
    autoguardadoInterval = setInterval(() => {
        guardarBorrador(actividadId, true); // true = es autoguardado
    }, 10000);
    
    console.log(`✅ Autoguardado iniciado para actividad: ${actividadId}`);
}

function detenerAutoguardado() {
    if (autoguardadoInterval) {
        clearInterval(autoguardadoInterval);
        autoguardadoInterval = null;
    }
    console.log(`⏹️ Autoguardado detenido`);
}

function guardarBorrador(actividadId, esAutoguardado = false) {
    if (!entregaEditor) {
        console.warn('Editor no inicializado');
        if (!esAutoguardado) alert('No se pudo guardar el borrador: el editor no está disponible.');
        return Promise.resolve();
    }
    
    const content = entregaEditor.getData();
    if (!content.trim()) return Promise.resolve();

    guardadoBorradorEnCurso = guardadoBorradorEnCurso.then(async () => {
        const indicador = document.getElementById('autoguardado-indicator');
        try {
            const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
            if (!currentUser.email) throw new Error('No se identificó la cuenta del estudiante.');
            const fechaGuardado = new Date().toISOString();
            const borrador = { contenido: content, actividadId, usuarioEmail: currentUser.email, fechaGuardado, esAutoguardado };
            let respaldoLocal = false;
            try {
                localStorage.setItem(actividadStorageKey(actividadId, 'borrador'), JSON.stringify(borrador));
                respaldoLocal = true;
            } catch (error) {
                console.warn('No se pudo guardar respaldo local del borrador:', error);
            }
            if (indicador) {
                indicador.textContent = '💾 Guardando...';
                indicador.style.color = '#f59e0b';
            }
            try {
                const usuarioFirebase = auth.currentUser;
                if (!usuarioFirebase?.uid || (usuarioFirebase.email || '').toLowerCase() !== currentUser.email.toLowerCase()) {
                    throw new Error('La sesión de Firebase no coincide con la cuenta del estudiante.');
                }
                const borradorRef = doc(db, 'borradores', usuarioFirebase.uid, 'actividades', actividadId);
                await setDoc(borradorRef, { ...borrador, usuarioID: usuarioFirebase.uid }, { merge: true });
                ultimoGuardado = Date.now();
                if (indicador) {
                    indicador.textContent = '✅ Guardado hace unos segundos';
                    indicador.style.color = '#10b981';
                }
                if (!esAutoguardado) setTimeout(() => { if (indicador) indicador.textContent = ''; }, 3000);
            } catch (error) {
                console.error('Error al guardar borrador en Firestore:', error);
                if (!respaldoLocal) throw error;
                ultimoGuardado = Date.now();
                if (indicador) {
                    indicador.textContent = '⚠️ Guardado solo en este dispositivo; revisa tu conexión.';
                    indicador.style.color = '#b45309';
                }
                if (!esAutoguardado) alert('El borrador se guardó solo en este dispositivo. Revisa tu conexión.');
            }
        } catch (error) {
            console.error('No se pudo guardar el borrador:', error);
            if (indicador) {
                indicador.textContent = '❌ No se pudo guardar el borrador';
                indicador.style.color = '#ef4444';
            }
            if (!esAutoguardado) alert('No se pudo guardar el borrador: ' + error.message);
        }
    });
    return guardadoBorradorEnCurso;
}

async function recuperarBorrador(actividadId) {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
    if (!currentUser.email) {
        alert('No se pudo recuperar el borrador: no se identificó la cuenta del estudiante.');
        return null;
    }
    let local = null;
    try {
        const contenido = localStorage.getItem(actividadStorageKey(actividadId, 'borrador'));
        if (contenido) local = JSON.parse(contenido);
    } catch (error) {
        console.error('Error leyendo el respaldo local del borrador:', error);
        alert('No se pudo leer el respaldo local del borrador.');
    }
    try {
        const usuarioFirebase = auth.currentUser;
        if (!usuarioFirebase?.uid || (usuarioFirebase.email || '').toLowerCase() !== currentUser.email.toLowerCase()) {
            throw new Error('La sesión de Firebase no coincide con la cuenta del estudiante.');
        }
        const borradorRef = doc(db, 'borradores', usuarioFirebase.uid, 'actividades', actividadId);
        const borradorSnap = await getDoc(borradorRef);
        if (borradorSnap.exists()) {
            const borrador = borradorSnap.data();
            if (!local || (Date.parse(borrador.fechaGuardado) || 0) >= (Date.parse(local.fechaGuardado) || 0)) return borrador.contenido;
        }
    } catch (error) {
        console.error('Error al recuperar borrador de Firestore:', error);
        alert(local ? 'Se recuperó el respaldo local; no se pudo consultar el borrador en la nube.' : 'No se pudo consultar el borrador en la nube. Revisa tu conexión antes de continuar.');
    }
    return local?.contenido || null;
}

async function validarPrerrequisitos(actividadId) {
    try {
        // Obtener la actividad para ver qué clase requiere
        const docRef = doc(db, 'activities', actividadId);
        const docSnap = await getDoc(docRef);
        
        if (!docSnap.exists()) return true;
        
        const actividad = docSnap.data();
        
        // Si la actividad tiene una clase asociada, validar ese prerequisito
        if (actividad.claseId) {
            const claseCompletada = localStorage.getItem(`clase-${actividad.claseId}-completed`) === 'true';
            
            if (!claseCompletada) {
                console.warn(`⚠️ Prerequisito no cumplido: Debes completar la clase antes`);
                return false;
            }
        }
        
        return true;
    } catch (error) {
        console.error('Error validando prerequisitos:', error);
        return true; // Por la duda, permitir
    }
}

async function limpiarBorrador(actividadId) {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        await guardadoBorradorEnCurso;
        if (!currentUser.email) throw new Error('No se identificó la cuenta del estudiante.');
        const usuarioFirebase = auth.currentUser;
        if (!usuarioFirebase?.uid || (usuarioFirebase.email || '').toLowerCase() !== currentUser.email.toLowerCase()) {
            throw new Error('La sesión de Firebase no coincide con la cuenta del estudiante.');
        }
        const borradorRef = doc(db, 'borradores', usuarioFirebase.uid, 'actividades', actividadId);
        await deleteDoc(borradorRef);
        localStorage.removeItem(actividadStorageKey(actividadId, 'borrador'));
        
        console.log(`🗑️ Borrador eliminado`);
    } catch (error) {
        console.error('Error limpiando borrador:', error);
        alert('La entrega se guardó, pero no se pudo limpiar el borrador: ' + error.message);
    }
}

window.iniciarAutoguardado = iniciarAutoguardado;
window.detenerAutoguardado = detenerAutoguardado;
window.recuperarBorrador = recuperarBorrador;
window.validarPrerrequisitos = validarPrerrequisitos;
window.limpiarBorrador = limpiarBorrador;

// ============================================
// BLOQUE 3: SISTEMA DE NOTIFICACIONES
// ============================================

async function crearNotificacion(tipo, datos) {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return;
        
        const notification = {
            usuarioID: currentUser.id,
            usuarioEmail: currentUser.email,
            programa: currentUser.programa,
            tipo: tipo, // 'clase_nueva', 'actividad_nueva', 'calificacion', 'cambio_clase'
            titulo: datos.titulo,
            mensaje: datos.mensaje,
            icon: datos.icon || '📢',
            enlace: datos.enlace || null,
            enlaceID: datos.enlaceID || null,
            leida: false,
            fechaCreacion: new Date().toISOString(),
            timestamp: Date.now()
        };
        
        // Guardar en Firestore: notificaciones/{usuarioID}/{notificacionID}
        const notifRef = collection(db, 'notificaciones', currentUser.id, 'items');
        await addDoc(notifRef, notification);
        
        console.log(`📢 Notificación creada: ${tipo} - ${datos.titulo}`);
        
        // Mostrar toast en tiempo real si el estudiante está activo
        mostrarToastNotificacion(datos.titulo, datos.mensaje, datos.icon);
        
    } catch (error) {
        console.error('Error creando notificación:', error);
    }
}

function mostrarToastNotificacion(titulo, mensaje, icon = '📢') {
    const toast = document.createElement('div');
    toast.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
        padding: 16px 24px;
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.3);
        z-index: 10000;
        display: flex;
        gap: 12px;
        align-items: center;
        max-width: 350px;
        animation: slideIn 0.3s ease-out;
    `;
    
    toast.innerHTML = `
        <span style="font-size: 24px;">${icon}</span>
        <div>
            <strong style="display: block; margin-bottom: 4px;">${titulo}</strong>
            <small>${mensaje}</small>
        </div>
    `;
    
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.style.animation = 'slideOut 0.3s ease-in';
        setTimeout(() => toast.remove(), 300);
    }, 5000);
}

async function cargarNotificaciones() {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return [];
        
        const notifRef = collection(db, 'notificaciones', currentUser.id, 'items');
        const q = query(notifRef, orderBy('timestamp', 'desc'), limit(20));
        const snap = await getDocs(q);
        
        const notificaciones = [];
        snap.forEach(doc => {
            notificaciones.push({ id: doc.id, ...doc.data() });
        });
        
        return notificaciones;
    } catch (error) {
        console.error('Error cargando notificaciones:', error);
        return [];
    }
}

async function marcarNotificacionLeida(notificacionID) {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return;
        
        const notifRef = doc(db, 'notificaciones', currentUser.id, 'items', notificacionID);
        await updateDoc(notifRef, { leida: true });
    } catch (error) {
        console.error('Error marcando notificación:', error);
    }
}

async function contarNotificacionesNoLeidas() {
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return 0;
        
        const notifRef = collection(db, 'notificaciones', currentUser.id, 'items');
        const q = query(notifRef, where('leida', '==', false));
        const snap = await getDocs(q);
        
        return snap.size;
    } catch (error) {
        return 0;
    }
}

function mostrarPanelNotificaciones() {
    cargarNotificaciones().then(notificaciones => {
        const panel = `
            <div class="panel-flotante" style="position: fixed; top: 60px; right: 20px; background: white; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.2); max-width: 400px; max-height: 500px; overflow-y: auto; z-index: 9999; border: 1px solid #e2e8f0;">
                <div style="padding: 16px; border-bottom: 1px solid #e2e8f0; font-weight: 600; display: flex; justify-content: space-between; align-items: center;">
                    <span>🔔 Notificaciones (${notificaciones.length})</span>
                    <button onclick="this.closest('.panel-flotante').remove()" style="background: none; border: none; font-size: 18px; cursor: pointer;">×</button>
                </div>
                <div>
                    ${notificaciones.length === 0 ? 
                        '<div style="padding: 20px; text-align: center; color: #999;">No tienes notificaciones</div>' :
                        notificaciones.map(n => `
                            <div style="padding: 12px 16px; border-bottom: 1px solid #f0f0f0; cursor: pointer; background: ${!n.leida ? '#f8f9ff' : 'white'}; transition: background 0.2s;" onclick="marcarNotificacionLeida('${n.id}')">
                                <div style="display: flex; gap: 8px;">
                                    <span style="font-size: 18px;">${n.icon}</span>
                                    <div style="flex: 1;">
                                        <strong style="display: block; font-size: 13px; color: #333;">${n.titulo}</strong>
                                        <small style="color: #666; display: block; margin: 4px 0;">${n.mensaje}</small>
                                        <small style="color: #999; font-size: 11px;">${new Date(n.fechaCreacion).toLocaleString()}</small>
                                    </div>
                                </div>
                            </div>
                        `).join('')
                    }
                </div>
            </div>
        `;
        
        let existing = document.querySelector('[style*="position: fixed"][style*="right: 20px"]');
        if (existing && existing !== document.body) existing.remove();
        
        const container = document.createElement('div');
        container.innerHTML = panel;
        document.body.appendChild(container.firstElementChild);
    });
}

window.crearNotificacion = crearNotificacion;
window.cargarNotificaciones = cargarNotificaciones;
window.mostrarPanelNotificaciones = mostrarPanelNotificaciones;
window.marcarNotificacionLeida = marcarNotificacionLeida;
window.contarNotificacionesNoLeidas = contarNotificacionesNoLeidas;

// ============================================
// BLOQUE 4: SISTEMA DE COMENTARIOS EN CLASES
// ============================================

async function agregarComentario(claseId, texto) {
    if (!texto.trim()) return alert('Escribe un comentario');
    
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        if (!currentUser.id) return;
        
        const comentario = {
            claseId: claseId,
            usuarioID: currentUser.id,
            usuarioEmail: currentUser.email,
            usuarioNombre: currentUser.name,
            texto: texto.trim(),
            fechaCreacion: new Date().toISOString(),
            timestamp: Date.now(),
            respuestas: [],
            likes: 0
        };
        
        // Guardar en Firestore: comentarios_clases/{claseId}/{comentarioId}
        const comentariosRef = collection(db, 'comentarios_clases', claseId, 'items');
        await addDoc(comentariosRef, comentario);
        
        console.log(`💬 Comentario agregado a clase ${claseId}`);
        
        // Notificar a admin
        await crearNotificacion('pregunta_clase', {
            titulo: `Nueva pregunta en clase`,
            mensaje: `${currentUser.name} preguntó: "${texto.substring(0, 50)}..."`,
            icon: '💬',
            enlace: 'clases',
            enlaceID: claseId
        });
        
        return true;
    } catch (error) {
        console.error('Error agregando comentario:', error);
        return false;
    }
}

async function cargarComentarios(claseId) {
    try {
        const comentariosRef = collection(db, 'comentarios_clases', claseId, 'items');
        const q = query(comentariosRef, orderBy('timestamp', 'desc'));
        const snap = await getDocs(q);
        
        const comentarios = [];
        snap.forEach(doc => {
            comentarios.push({ id: doc.id, ...doc.data() });
        });
        
        return comentarios;
    } catch (error) {
        console.error('Error cargando comentarios:', error);
        return [];
    }
}

async function responderComentario(claseId, comentarioId, respuesta) {
    if (!respuesta.trim()) return false;
    
    try {
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || '{}');
        
        const comentarioRef = doc(db, 'comentarios_clases', claseId, 'items', comentarioId);
        const comentarioSnap = await getDoc(comentarioRef);
        
        if (!comentarioSnap.exists()) return false;
        
        const respuestasArray = comentarioSnap.data().respuestas || [];
        respuestasArray.push({
            usuarioEmail: currentUser.email,
            usuarioNombre: currentUser.name,
            texto: respuesta.trim(),
            fechaCreacion: new Date().toISOString(),
            esAdmin: currentUser.rol === 'admin'
        });
        
        await updateDoc(comentarioRef, {
            respuestas: respuestasArray
        });
        
        console.log(`✅ Respuesta agregada al comentario`);
        return true;
    } catch (error) {
        console.error('Error respondiendo comentario:', error);
        return false;
    }
}

function mostrarPanelComentarios(claseId, claseTitulo) {
    cargarComentarios(claseId).then(comentarios => {
        const panel = `
            <div class="panel-flotante" style="position: fixed; top: 80px; right: 20px; background: white; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.2); max-width: 450px; max-height: 600px; overflow: hidden; z-index: 9998; border: 1px solid #e2e8f0; display: flex; flex-direction: column;">
                <div style="padding: 16px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0;">
                    <span style="font-weight: 600; color: #333;">💬 Preguntas (${comentarios.length})</span>
                    <button onclick="this.closest('.panel-flotante').remove()" style="background: none; border: none; font-size: 18px; cursor: pointer;">×</button>
                </div>
                <div style="flex: 1; overflow-y: auto; padding: 16px;">
                    <div style="margin-bottom: 12px;">
                        <textarea id="comentarioTexto" placeholder="¿Tienes una pregunta? Escribe aquí..." style="width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 6px; font-family: inherit; font-size: 14px; resize: vertical; height: 60px;"></textarea>
                        <button onclick="enviarComentario('${claseId}')" style="margin-top: 8px; width: 100%; padding: 10px; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 500; transition: background 0.2s;" onmouseover="this.style.background='#2563eb'" onmouseout="this.style.background='#3b82f6'">Enviar Pregunta</button>
                    </div>
                    ${comentarios.length === 0 ? 
                        '<div style="padding: 20px; text-align: center; color: #999; font-size: 14;">No hay preguntas aún. ¡Sé el primero!</div>' :
                        comentarios.map(c => `
                            <div style="padding: 12px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 12px; background: ${c.usuarioEmail === 'admin@example.com' ? '#f0f9ff' : 'white'};">
                                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                    <strong style="color: #333; font-size: 13px;">${c.usuarioNombre}</strong>
                                    <small style="color: #999; font-size: 11px;">${new Date(c.fechaCreacion).toLocaleString()}</small>
                                </div>
                                <p style="margin: 0 0 10px 0; color: #555; font-size: 13px; line-height: 1.4;">${c.texto}</p>
                                ${c.respuestas && c.respuestas.length > 0 ? `
                                    <div style="background: #f9fafb; padding: 8px; border-left: 3px solid #10b981; margin: 8px 0; border-radius: 4px;">
                                        ${c.respuestas.map(r => `
                                            <div style="margin-bottom: 6px;">
                                                <strong style="color: #10b981; font-size: 12px;">${r.usuarioNombre}${r.esAdmin ? ' (Admin)' : ''}</strong>
                                                <p style="margin: 4px 0 0 0; color: #555; font-size: 12px;">${r.texto}</p>
                                            </div>
                                        `).join('')}
                                    </div>
                                ` : '<small style="color: #999; font-size: 11px; display: block; margin-top: 6px;">Sin respuesta aún</small>'}
                            </div>
                        `).join('')
                    }
                </div>
            </div>
        `;
        
        let existing = document.getElementById('comentariosPanel');
        if (existing) existing.remove();
        
        const container = document.createElement('div');
        container.id = 'comentariosPanel';
        container.innerHTML = panel;
        document.body.appendChild(container.firstElementChild);
    });
}

function enviarComentario(claseId) {
    const texto = document.getElementById('comentarioTexto').value;
    if (agregarComentario(claseId, texto)) {
        document.getElementById('comentarioTexto').value = '';
        setTimeout(() => mostrarPanelComentarios(claseId), 500);
        
        // Notificación de éxito
        const notif = document.createElement('div');
        notif.style.cssText = 'position: fixed; top: 20px; left: 20px; background: #10b981; color: white; padding: 10px 16px; border-radius: 6px; z-index: 10001; animation: slideIn 0.3s ease-out;';
        notif.textContent = '✅ Pregunta enviada';
        document.body.appendChild(notif);
        setTimeout(() => notif.remove(), 2000);
    }
}

window.agregarComentario = agregarComentario;
window.cargarComentarios = cargarComentarios;
window.responderComentario = responderComentario;
window.mostrarPanelComentarios = mostrarPanelComentarios;
window.enviarComentario = enviarComentario;

// ============================================
// BLOQUE 5: HISTORIAL Y AUDITORÍA DE CAMBIOS
// ============================================

async function mostrarHistorialClase(claseId) {
    try {
        const claseRef = doc(db, 'classes', claseId);
        const claseSnap = await getDoc(claseRef);
        
        if (!claseSnap.exists()) return;
        
        const clase = claseSnap.data();
        const historial = clase.historialCambios || [];
        
        const panel = `
            <div class="panel-flotante" style="position: fixed; top: 80px; left: 50%; transform: translateX(-50%); background: white; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.2); max-width: 600px; max-height: 500px; overflow: hidden; border: 1px solid #e2e8f0; z-index: 10000;">
                <div style="padding: 16px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-weight: 600; color: #333;">📋 Historial de Cambios</span>
                    <button onclick="this.closest('.panel-flotante').remove()" style="background: none; border: none; font-size: 18px; cursor: pointer;">×</button>
                </div>
                <div style="overflow-y: auto; max-height: 400px; padding: 16px;">
                    ${historial.length === 0 ? 
                        '<div style="padding: 20px; text-align: center; color: #999;">Sin cambios registrados</div>' :
                        historial.slice().reverse().map((cambio, idx) => `
                            <div style="padding: 12px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 8px; background: ${idx === 0 ? '#f0f9ff' : 'white'};">
                                <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
                                    <strong style="color: #333; font-size: 13px;">${cambio.usuario || 'Sistema'}</strong>
                                    <small style="color: #999;">${new Date(cambio.fecha).toLocaleString()}</small>
                                </div>
                                <small style="color: #666; display: block;">${cambio.cambios}</small>
                                <small style="color: #999; font-size: 11px;">Estado: ${cambio.estadoAnterior || 'N/A'} → ${cambio.estadoNuevo || 'N/A'}</small>
                            </div>
                        `).join('')
                    }
                </div>
            </div>
        `;
        
        const container = document.createElement('div');
        container.innerHTML = panel;
        document.body.appendChild(container.firstElementChild);
        
        console.log(`📋 Historial mostrado: ${historial.length} cambios`);
    } catch (error) {
        console.error('Error mostrando historial:', error);
    }
}

window.mostrarHistorialClase = mostrarHistorialClase;

// Agregar animaciones al documento
const styleSheet = document.createElement("style");
styleSheet.textContent = `
    @keyframes slideIn {
        from {
            transform: translateX(400px);
            opacity: 0;
        }
        to {
            transform: translateX(0);
            opacity: 1;
        }
    }
    @keyframes slideOut {
        from {
            transform: translateX(0);
            opacity: 1;
        }
        to {
            transform: translateX(400px);
            opacity: 0;
        }
    }
`;
document.head.appendChild(styleSheet);

window.validateAndFixMaterialUrls = validateAndFixMaterialUrls;
window.navigateClase = navigateClase;
window.getClaseIndex = getClaseIndex;
window.toggleClaseCompletedFromModal = toggleClaseCompletedFromModal;
window.toggleClaseCompletedFromViewer = toggleClaseCompletedFromViewer;
window.shareClase = shareClase;
window.printClase = printClase;

// Actividades interactivas
window.calificarActividadInteractiva = calificarActividadInteractiva;
window.reiniciarActividadInteractiva = reiniciarActividadInteractiva;
window.seleccionarOpcion = seleccionarOpcion;
window.seleccionarVF = seleccionarVF;
window.clickOrdenarItem = clickOrdenarItem;
window.actualizarCompletarRespuesta = actualizarCompletarRespuesta;
window.seleccionarRelacionarIzq = seleccionarRelacionarIzq;
window.seleccionarRelacionarDer = seleccionarRelacionarDer;
window.dragStartClasificar = dragStartClasificar;
window.dropClasificar = dropClasificar;
window.clickClasificarChip = clickClasificarChip;
window.clickClasificarCategoria = clickClasificarCategoria;
window.clickSopaCell = clickSopaCell;
window.actualizarEscrituraLibre = actualizarEscrituraLibre;

// =================== FUNCIONES CALIFICACIONES ===================

// Función para actualizar el score total de un módulo
function actualizarScoreModulo(moduloNum, totalCalculado) {
    const moduloId = `modulo${moduloNum}`;
    const actividadesEl = document.getElementById(`${moduloId}Actividades`);
    const evaluacionesEl = document.getElementById(`${moduloId}Evaluaciones`);
    const practicaEl = document.getElementById(`${moduloId}Practica`);
    const feriaEl = document.getElementById(`${moduloId}Feria`);
    const scoreEl = document.getElementById(`${moduloId}ScoreMain`);
    const progressEl = document.getElementById(`${moduloId}ProgressFill`);
    const percentEl = document.getElementById(`${moduloId}ProgressPercent`);

    const actividades = parseFloat(actividadesEl?.textContent || '0') || 0;
    const evaluaciones = parseFloat(evaluacionesEl?.textContent || '0') || 0;
    const practica = parseFloat(practicaEl?.textContent || '0') || 0;
    const feria = parseFloat(feriaEl?.textContent || '0') || 0;

    const total = totalCalculado ?? (practica + evaluaciones + feria + actividades);
    const maxScore = 10.0;
    const percentage = Math.min((total / maxScore) * 100, 100);

    if (scoreEl) {
        scoreEl.textContent = total.toFixed(1);
        scoreEl.dataset.score = total;
    }
    if (progressEl) progressEl.style.width = `${percentage}%`;
    if (percentEl) percentEl.textContent = `${Math.round(percentage)}%`;

    // Actualizar clase de color según el rendimiento
    if (progressEl) {
        progressEl.className = 'new-progress-fill';
        if (percentage >= 80) {
            progressEl.classList.add('excellent');
        } else if (percentage >= 60) {
            progressEl.classList.add('good');
        } else if (percentage >= 40) {
            progressEl.classList.add('average');
        } else {
            progressEl.classList.add('needs-improvement');
        }
    }

    // Actualizar color del valor de calificación
    if (scoreEl) {
        scoreEl.className = 'new-final-grade';
        if (total >= 8) {
            scoreEl.classList.add('excellent');
        } else if (total >= 6) {
            scoreEl.classList.add('good');
        } else if (total >= 4) {
            scoreEl.classList.add('average');
        } else {
            scoreEl.classList.add('needs-improvement');
        }
    }
}

// Función para actualizar el total final
function actualizarTotalFinal() {
    let totalFinal = 0;
    let modulosConDatos = 0;

    for (let i = 1; i <= 4; i++) {
        const scoreEl = document.getElementById(`modulo${i}ScoreMain`);
        const score = parseFloat(scoreEl?.dataset.score || scoreEl?.textContent || '0') || 0;
        totalFinal += score;
        if (score > 0) modulosConDatos++;
    }

    const promedioFinal = totalFinal / 4;

    // Si no hay calificaciones, mostrar mensaje alternativo SOLO si no hay interfaz nueva renderizada
    const container = document.getElementById('gradesContainer');
    if (modulosConDatos === 0 && container && !container.querySelector('.grades-section')) {
        const noGradesHtml = `
            <div class="grades-section">
                <div class="grades-header">
                    <h2><i class="fas fa-chart-line"></i> Mis Calificaciones</h2>
                    <p>Programa de ${JSON.parse(sessionStorage.getItem('currentUser') || 'null')?.programa || 'Estudios'}</p>
                </div>
                <div class="no-grades">
                    <i class="fas fa-graduation-cap"></i>
                    <h3>Aún no tienes calificaciones</h3>
                    <p>Completa evaluaciones y actividades para ver tus calificaciones aquí.</p>
                </div>
            </div>
        `;
        container.innerHTML = noGradesHtml;
        return;
    }

    const totalScoreEl = document.getElementById('totalScore');
    const totalPonderadoEl = document.getElementById('totalPonderado');

    if (totalScoreEl) totalScoreEl.textContent = promedioFinal.toFixed(1);
    if (totalPonderadoEl) totalPonderadoEl.textContent = promedioFinal.toFixed(1);
}

function obtenerNombresModulosCalificaciones(programaTexto) {
    const programa = (programaTexto || '').toLowerCase();
    if (programa.includes('panaderia') || programa.includes('panadería')) {
        return { modulo1: 'Panadería', modulo2: 'Galletaría', modulo3: 'Pastelería', modulo4: 'Repostería' };
    }
    if (programa.includes('belleza')) {
        return { modulo1: 'Diseño de Mirada', modulo2: 'Maquillaje', modulo3: 'Estilismo', modulo4: 'Nails Designer' };
    }
    return { modulo1: 'Módulo 1', modulo2: 'Módulo 2', modulo3: 'Módulo 3', modulo4: 'Módulo 4' };
}

function verDetalleModuloCalificaciones(moduloId) {
    const datos = window.resumenesCalificaciones?.[moduloId];
    if (!datos) return;
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:10000; display:flex; align-items:center; justify-content:center; padding:1rem;';
    overlay.innerHTML = `
        <div role="dialog" aria-modal="true" style="background:white; border-radius:14px; width:min(92vw, 560px); max-height:85vh; overflow-y:auto; padding:1.4rem;">
            <div style="display:flex; justify-content:flex-end;"><button type="button" aria-label="Cerrar" style="border:none; background:none; font-size:1.5rem; cursor:pointer;">&times;</button></div>
            ${CharlotteCalificaciones.detalleHtml(datos.resumen, datos.nombre)}
        </div>`;
    overlay.addEventListener('click', event => {
        if (event.target === overlay || event.target.closest('button[aria-label="Cerrar"]')) overlay.remove();
    });
    document.body.appendChild(overlay);
}
window.verDetalleModuloCalificaciones = verDetalleModuloCalificaciones;

// Función para renderizar módulos dinámicamente según el programa
function renderModulosCalificaciones() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) return;

    const programa = (currentUser.programa || '').toLowerCase();
    let modulos = [];
    let programaIcon = 'fas fa-graduation-cap';
    let programaColor = '#3b82f6';

    if (programa.includes('panaderia') || programa.includes('panadería')) {
        modulos = [
            { id: 'modulo1', nombre: 'Panadería', icon: 'fas fa-bread-slice', color: '#f59e0b', descripcion: 'Técnicas básicas de panadería' },
            { id: 'modulo2', nombre: 'Galletaría', icon: 'fas fa-cookie-bite', color: '#ef4444', descripcion: 'Elaboración de galletas y pastas' },
            { id: 'modulo3', nombre: 'Pastelería', icon: 'fas fa-birthday-cake', color: '#ec4899', descripcion: 'Arte de la pastelería fina' },
            { id: 'modulo4', nombre: 'Repostería', icon: 'fas fa-utensils', color: '#8b5cf6', descripcion: 'Técnicas avanzadas de repostería' }
        ];
        programaIcon = 'fas fa-utensils';
        programaColor = '#f59e0b';
    } else if (programa.includes('belleza')) {
        modulos = [
            { id: 'modulo1', nombre: 'Diseño de Mirada', icon: 'fas fa-eye', color: '#06b6d4', descripcion: 'Técnicas de maquillaje de ojos' },
            { id: 'modulo2', nombre: 'Maquillaje', icon: 'fas fa-palette', color: '#ec4899', descripcion: 'Maquillaje completo profesional' },
            { id: 'modulo3', nombre: 'Estilismo', icon: 'fas fa-cut', color: '#10b981', descripcion: 'Corte y peinado profesional' },
            { id: 'modulo4', nombre: 'Nails Designer', icon: 'fas fa-hand-sparkles', color: '#f59e0b', descripcion: 'Diseño y decoración de uñas' }
        ];
        programaIcon = 'fas fa-spa';
        programaColor = '#ec4899';
    } else {
        // Default para otros programas
        modulos = [
            { id: 'modulo1', nombre: 'Módulo 1', icon: 'fas fa-book', color: '#3b82f6', descripcion: 'Contenido del módulo 1' },
            { id: 'modulo2', nombre: 'Módulo 2', icon: 'fas fa-book', color: '#3b82f6', descripcion: 'Contenido del módulo 2' },
            { id: 'modulo3', nombre: 'Módulo 3', icon: 'fas fa-book', color: '#3b82f6', descripcion: 'Contenido del módulo 3' },
            { id: 'modulo4', nombre: 'Módulo 4', icon: 'fas fa-book', color: '#3b82f6', descripcion: 'Contenido del módulo 4' }
        ];
        programaIcon = 'fas fa-graduation-cap';
        programaColor = '#3b82f6';
    }

    const container = document.getElementById('gradesContainer');
    if (!container) {
        console.error('Contenedor gradesContainer no encontrado');
        return;
    }

    // Limpiar el contenedor antes de renderizar
    container.innerHTML = '';

    let html = `
        <div class="grades-section">
            <div class="grades-header">
                <h2><i class="${programaIcon}"></i> Mis Calificaciones</h2>
                <p>Programa de ${programa.includes('panaderia') || programa.includes('panadería') ? 'Panadería' : programa.includes('belleza') ? 'Belleza' : 'Estudios'}</p>
                <p>Promedio final de los 4 módulos: <strong id="totalScore">0.0</strong>/10</p>
                <p id="asistenciaResumenCalif" style="color:#475569; font-size:0.9rem;"></p>
                <p style="color:#475569; font-size:0.85rem;">Tus notas se calculan automáticamente con tus actividades, clases interactivas, foros, evaluaciones y las notas de tu docente. El administrador puede ajustar una nota manualmente.</p>
            </div>

            <div class="grades-grid">
    `;

    // Renderizar tarjetas de módulos con nueva estructura
    modulos.forEach((modulo, index) => {
        const gradeClass = 'average'; // Esto se actualizará dinámicamente
        html += `
            <div class="new-grade-card" style="animation-delay: ${index * 0.1}s">
                <div class="new-grade-card-header">
                    <div class="new-grade-card-icon" style="background: linear-gradient(135deg, ${modulo.color}, ${modulo.color}dd);">
                        <i class="${modulo.icon}"></i>
                    </div>
                    <h3 class="new-grade-card-title">${modulo.nombre}</h3>
                </div>

                <div class="new-grade-card-content">
                    <div class="new-grade-item">
                        <span class="new-grade-label">Actividades <span id="${modulo.id}FuenteActividades"></span></span>
                        <span class="new-grade-value" id="${modulo.id}Actividades">0.0</span>
                    </div>
                    <div class="new-grade-item">
                        <span class="new-grade-label">Evaluaciones <span id="${modulo.id}FuenteEvaluaciones"></span></span>
                        <span class="new-grade-value" id="${modulo.id}Evaluaciones">0.0</span>
                    </div>
                    <div class="new-grade-item">
                        <span class="new-grade-label">Práctica <span id="${modulo.id}FuentePractica"></span></span>
                        <span class="new-grade-value" id="${modulo.id}Practica">0.0</span>
                    </div>
                    <div class="new-grade-item">
                        <span class="new-grade-label">Feria <span id="${modulo.id}FuenteFeria"></span></span>
                        <span class="new-grade-value" id="${modulo.id}Feria">0.0</span>
                    </div>
                </div>

                <div class="new-grade-card-footer">
                    <div class="new-final-grade" id="${modulo.id}ScoreMain">0.0</div>
                    <div class="new-grade-percentage" id="${modulo.id}ProgressPercent">0%</div>
                    <div class="new-progress-bar">
                        <div class="new-progress-fill ${gradeClass}" id="${modulo.id}ProgressFill"></div>
                    </div>
                    <button type="button" onclick="verDetalleModuloCalificaciones('${modulo.id}')" style="margin-top:0.8rem; width:100%; padding:0.5rem; border:1px solid #cbd5e1; border-radius:8px; background:white; cursor:pointer; font-weight:600;">Ver detalle</button>
                </div>
            </div>
        `;
    });

    html += `
            </div>
        </div>
    `;

    container.innerHTML = html;

    // Agregar animación de entrada
    setTimeout(() => {
        document.querySelectorAll('.new-grade-card').forEach(card => {
            card.classList.add('animate-in');
        });
    }, 100);
}

async function loadCalificaciones() {
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser || !currentUser.email) return;
    renderModulosCalificaciones();
    try {
        const avisos = [];
        const opcional = async (nombre, consulta) => {
            try {
                return (await consulta).docs.map(item => ({ ...item.data(), id: item.id }));
            } catch (error) {
                console.error(`No se pudo cargar ${nombre}:`, error);
                avisos.push(nombre);
                return [];
            }
        };
        const porEstudiante = (coleccion, campo, valores) => Promise.all(
            [...new Set(valores.filter(Boolean))].map(valor => getDocs(query(collection(db, coleccion), where(campo, '==', valor))))
        ).then(resultados => ({ docs: resultados.flatMap(resultado => resultado.docs) }));
        const [modulos, entregas, entregasIA, actividades, actividadesIA, resultados, respuestas, catalogo, configuracion,
            clases, progresoClases, foros, respuestasForos, notasDocente, asistencias] = await Promise.all([
            Promise.all([...new Set([currentUser.email, currentUser.email.trim().toLowerCase(), currentUser.uid, currentUser.userId].filter(Boolean))]
                .map(id => getDocs(query(collection(db, 'calificaciones_modulos'), where('estudianteId', '==', id))))),
            getDocs(query(collection(db, 'entregas'), where('estudianteId', '==', currentUser.email))),
            getDocs(query(collection(db, 'entregas_interactivas'), where('estudianteId', '==', currentUser.email))),
            getDocs(collection(db, 'activities')),
            getDocs(collection(db, 'actividades_interactivas')),
            getDocs(query(collection(db, 'resultados_evaluaciones'), where('estudianteId', '==', currentUser.email))),
            getDocs(query(collection(db, 'respuestasEvaluaciones'), where('estudianteId', '==', currentUser.email))),
            getDocs(collection(db, 'evaluaciones')),
            getDoc(doc(db, 'ponderaciones_calificaciones', CharlotteCalificaciones.programaKey(currentUser.programa))),
            opcional('las clases interactivas', getDocs(query(collection(db, 'clasesInteractivas'), where('visible', '==', true)))),
            opcional('el progreso de clases interactivas', getDocs(query(collection(db, 'clasesInteractivasProgreso'), where('estudianteId', '==', currentUser.email)))),
            opcional('los foros', getDocs(query(collection(db, 'foros'), where('status', '==', 'approved')))),
            opcional('tu participación en foros', currentUser.id ? getDocs(query(collection(db, 'respuestasForos'), where('autorId', '==', currentUser.id))) : { docs: [] }),
            opcional('las notas de tu docente', porEstudiante('teacher_grades', 'studentEmail', [currentUser.email])),
            opcional('tu asistencia', getDocs(query(collection(db, 'asistencias'), where('estudianteEmail', '==', currentUser.email))))
        ]);
        const configs = configuracion.exists() ? configuracion.data().modulos || {} : {};
        const grades = {};
        const gradeIds = new Set();
        modulos.forEach(snapshot => snapshot.forEach(item => {
            if (gradeIds.has(item.id)) return;
            gradeIds.add(item.id);
            const data = { ...item.data(), idCalificacion: item.id };
            const key = CharlotteCalificaciones.moduloKey(data.modulo);
            if (key) {
                if (!grades[key]) grades[key] = [];
                grades[key].push(data);
            }
        }));
        Object.keys(grades).forEach(key => { grades[key] = CharlotteCalificaciones.combinarCalificaciones(grades[key]); });
        const activityList = [
            ...actividades.docs.map(item => ({ ...item.data(), id: item.id, tipoCalificacion: 'manual' })),
            ...actividadesIA.docs.map(item => ({ ...item.data(), id: item.id, tipoCalificacion: 'interactiva' })),
            ...clases.map(item => ({ ...item, tipoCalificacion: 'clase' })),
            ...foros.map(item => ({ ...item, tipoCalificacion: 'foro' }))
        ];
        const submissions = [
            ...entregas.docs.map(item => ({ ...item.data(), tipoCalificacion: 'manual' })),
            ...entregasIA.docs.map(item => ({ ...item.data(), tipoCalificacion: 'interactiva' }))
        ];
        const evaluations = CharlotteCalificaciones.prepararEvaluaciones(
            [...resultados.docs, ...respuestas.docs].map(item => ({ ...item.data(), id: item.id })),
            catalogo.docs.map(item => ({ ...item.data(), id: item.id }))
        );
        const nombresModulo = obtenerNombresModulosCalificaciones(currentUser.programa);
        const resumenes = {};
        window.resumenesCalificaciones = {};
        for (let i = 1; i <= 4; i++) {
            const key = `modulo${i}`;
            const summary = CharlotteCalificaciones.resumenModulo({
                estudiante: currentUser, modulo: key, config: configs[key], calificacion: grades[key],
                actividades: activityList, entregas: submissions, evaluaciones: evaluations,
                progresoClases, respuestasForos, notasDocente
            });
            resumenes[key] = summary;
            window.resumenesCalificaciones[key] = { resumen: summary, nombre: nombresModulo[key] };
            for (const [component, suffix] of Object.entries({ actividades: 'Actividades', evaluaciones: 'Evaluaciones', practica: 'Practica', feria: 'Feria' })) {
                const element = document.getElementById(`${key}${suffix}`);
                if (element) element.textContent = summary[component].toFixed(1);
                const fuente = document.getElementById(`${key}Fuente${suffix}`);
                if (fuente) fuente.innerHTML = CharlotteCalificaciones.etiquetaFuenteHtml(summary.fuentes[component]);
            }
            actualizarScoreModulo(i, summary.total);
        }
        actualizarTotalFinal();
        const asistencia = CharlotteCalificaciones.resumenAsistencia(asistencias);
        const asistenciaEl = document.getElementById('asistenciaResumenCalif');
        if (asistenciaEl) {
            asistenciaEl.textContent = asistencia.porcentaje === null
                ? 'Asistencia: aún no hay registros (no afecta tu nota).'
                : `Asistencia: ${asistencia.porcentaje}% (${asistencia.presentes} presente(s), ${asistencia.ausentes} ausente(s), ${asistencia.justificadas} justificada(s)). Es informativa y no suma a tu nota.`;
        }
        const avisosEl = [];
        if (avisos.length) avisosEl.push(`No se pudo cargar ${avisos.join(', ')}; tus notas pueden estar incompletas. Recarga la página o contacta al administrador.`);
        if (evaluations.some(item => item.calificada !== false && (item.calificacionRecalculada ?? item.calificacion ?? item.notaFinal ?? item.nota) != null && !CharlotteCalificaciones.moduloKey(item.modulo))) {
            avisosEl.push('Hay evaluaciones calificadas sin módulo asignado. Solicita al administrador que las revise.');
        }
        avisosEl.forEach(texto => {
            const notice = document.createElement('p');
            notice.textContent = texto;
            notice.style.color = '#b45309';
            document.getElementById('gradesContainer').appendChild(notice);
        });
        await loadIndividualActivities(currentUser.email, activityList);
    } catch (error) {
        console.error('Error cargando calificaciones:', error);
        document.getElementById('gradesContainer').innerHTML = '<p style="color:#b91c1c;">No se pudieron cargar las calificaciones. Intenta nuevamente o contacta al administrador.</p>';
    }
}

async function loadIndividualActivities(email, catalogo = []) {
    try {
        // Obtener todas las entregas del estudiante (manuales e interactivas)
        const [entregasSnapshot, entregasIASnapshot] = await Promise.all([
            getDocs(query(collection(db, 'entregas'), where('estudianteId', '==', email))),
            getDocs(query(collection(db, 'entregas_interactivas'), where('estudianteId', '==', email)))
        ]);

        // Filtrar entregas calificadas en el cliente
        const entregasCalificadas = [];
        
        entregasSnapshot.forEach(doc => {
            const data = doc.data();
            const nota = CharlotteCalificaciones.actividadNota(data);
            if (data.calificada && nota !== null) {
                entregasCalificadas.push({ ...data, nota, tipo: 'manual' });
            }
        });
        
        entregasIASnapshot.forEach(doc => {
            const data = doc.data();
            const nota = CharlotteCalificaciones.actividadNota(data);
            if (nota !== null) {
                entregasCalificadas.push({ 
                    ...data, 
                    tipo: 'interactiva',
                    calificada: true,
                    nota,
                    fechaCalificacion: data.fecha
                });
            }
        });

        const container = document.getElementById('actividadesIndividuales');
        if (!container) return;

        if (entregasCalificadas.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #666; padding: 2rem;">No tienes actividades calificadas aún.</p>';
            return;
        }

        let html = `
            <div style="background: white; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 4px rgba(0,0,0,0.1); margin-top: 2rem;">
                <div style="background: #f8f9fa; padding: 1rem; border-bottom: 1px solid #e2e8f0;">
                    <h4 style="margin: 0; color: #1e3a8a;"><i class="fas fa-tasks"></i> Mis Calificaciones de Actividades</h4>
                </div>
                <div style="overflow-x: auto;">
                    <table style="width: 100%; border-collapse: collapse;">
                        <thead style="background: #f8f9fa;">
                            <tr>
                                <th style="padding: 1rem; text-align: left; border-bottom: 2px solid #e2e8f0; font-weight: 600; color: #1e3a8a;">Actividad</th>
                                <th style="padding: 1rem; text-align: center; border-bottom: 2px solid #e2e8f0; font-weight: 600; color: #1e3a8a;">Tipo</th>
                                <th style="padding: 1rem; text-align: center; border-bottom: 2px solid #e2e8f0; font-weight: 600; color: #1e3a8a;">Nota (0-100)</th>
                                <th style="padding: 1rem; text-align: left; border-bottom: 2px solid #e2e8f0; font-weight: 600; color: #1e3a8a;">Comentario</th>
                                <th style="padding: 1rem; text-align: center; border-bottom: 2px solid #e2e8f0; font-weight: 600; color: #1e3a8a;">Fecha</th>
                            </tr>
                        </thead>
                        <tbody>
        `;

        entregasCalificadas.forEach(entrega => {
            const actividad = catalogo.find(item => item.id === (entrega.actividadId || entrega.actividad) && item.tipoCalificacion === entrega.tipo);
            const tipoIcon = entrega.tipo === 'interactiva' ? '🤖 IA' : '📝 Manual';
            const tipoColor = entrega.tipo === 'interactiva' ? '#8b5cf6' : '#6366f1';
            
            html += `
                            <tr>
                                <td style="padding: 0.75rem; border-bottom: 1px solid #e2e8f0;">
                                    <strong>${entrega.actividadTitulo || entrega.titulo || actividad?.titulo || 'Actividad'}</strong>
                                </td>
                                <td style="padding: 0.75rem; text-align: center; border-bottom: 1px solid #e2e8f0;">
                                    <span style="background: ${tipoColor}; color: white; padding: 4px 12px; border-radius: 20px; font-size: 0.75rem; font-weight: 600;">
                                        ${tipoIcon}
                                    </span>
                                </td>
                                <td style="padding: 0.75rem; text-align: center; border-bottom: 1px solid #e2e8f0;">
                                    <strong style="color: ${entrega.nota >= 70 ? '#10b981' : '#ef4444'};">
                                        ${entrega.nota}/100
                                    </strong>
                                    ${entrega.requiereRevision ? '<br><small>Pendiente de revisión docente</small>' : ''}
                                </td>
                                <td style="padding: 0.75rem; border-bottom: 1px solid #e2e8f0;">${entrega.comentario || entrega.detalles ? 'Ver detalles' : '-'}</td>
                                <td style="padding: 0.75rem; text-align: center; border-bottom: 1px solid #e2e8f0;">${entrega.fechaCalificacion ? new Date(entrega.fechaCalificacion).toLocaleDateString() : (entrega.fecha ? new Date(entrega.fecha).toLocaleDateString() : '-')}</td>
                            </tr>
            `;
        });

        html += `
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        container.innerHTML = html;
    } catch (error) {
        console.error('Error cargando actividades individuales:', error);
        const container = document.getElementById('actividadesIndividuales');
        if (container) {
            container.innerHTML = '<p style="text-align: center; color: #dc3545; padding: 2rem;">Error al cargar actividades</p>';
        }
    }
}

async function loadActividadesGrades(email) {
    try {
        const [entregasSnapshot, entregasIASnapshot] = await Promise.all([
            getDocs(query(collection(db, 'entregas'), where('estudianteId', '==', email))),
            getDocs(query(collection(db, 'entregas_interactivas'), where('estudianteId', '==', email)))
        ]);
        
        const actividadesGrades = [];
        let totalScore = 0;
        let gradedCount = 0;
        
        entregasSnapshot.forEach(doc => {
            const entrega = doc.data();
            if (entrega.tipo === 'actividad' && entrega.calificada) {
                actividadesGrades.push({
                    titulo: entrega.titulo || 'Actividad',
                    nota: entrega.nota || 0,
                    comentario: entrega.comentario || '',
                    fecha: entrega.fechaCalificacion || entrega.fecha,
                    tipo: 'manual'
                });
                totalScore += parseFloat(entrega.nota || 0);
                gradedCount++;
            }
        });
        
        entregasIASnapshot.forEach(doc => {
            const entrega = doc.data();
            if (entrega.puntaje !== undefined && entrega.puntaje !== null) {
                actividadesGrades.push({
                    titulo: entrega.titulo || 'Actividad Interactiva',
                    nota: entrega.puntaje || 0,
                    comentario: entrega.aprobado ? 'Aprobado' : 'No aprobado',
                    fecha: entrega.fecha,
                    tipo: 'interactiva'
                });
                totalScore += parseFloat(entrega.puntaje || 0);
                gradedCount++;
            }
        });
        
        // Mostrar calificaciones de actividades
        const container = document.getElementById('actividadesGradesList');
        if (container) {
            if (actividadesGrades.length === 0) {
                container.innerHTML = '<p style="color: #6b7280; font-style: italic;">No hay actividades calificadas aún</p>';
            } else {
                container.innerHTML = actividadesGrades.map(grade => `
                    <div class="grade-item">
                        <span class="grade-label">
                            ${grade.titulo}
                            ${grade.tipo === 'interactiva' ? '<span style="background: #8b5cf6; color: white; padding: 2px 8px; border-radius: 12px; font-size: 0.7rem; margin-left: 8px;">IA</span>' : ''}
                        </span>
                        <span class="grade-value" style="color: ${grade.nota >= 70 ? '#10b981' : '#ef4444'}; font-weight: 700;">
                            ${grade.nota}/100
                        </span>
                        ${grade.comentario ? `
                        <div class="grade-comment">
                            <p>${grade.comentario}</p>
                        </div>
                        ` : ''}
                    </div>
                `).join('');
            }
        }
        
        // Calcular promedio de actividades
        const avgScore = gradedCount > 0 ? (totalScore / gradedCount).toFixed(1) : '0.0';
        const totalElement = document.getElementById('actividadesTotalScore');
        if (totalElement) totalElement.textContent = avgScore;
        
        return { totalScore: parseFloat(avgScore), count: gradedCount };
        
    } catch (error) {
        console.error('Error cargando calificaciones de actividades:', error);
        return { totalScore: 0, count: 0 };
    }
}

async function loadEvaluacionesGrades(email) {
    try {
        const resultadosQuery = query(collection(db, 'resultados_evaluaciones'), where('estudianteId', '==', email));
        const resultadosSnapshot = await getDocs(resultadosQuery);
        
        const evaluacionesGrades = [];
        let totalScore = 0;
        let gradedCount = 0;
        
        resultadosSnapshot.forEach(doc => {
            const resultado = doc.data();
            if (resultado.calificada) {
                evaluacionesGrades.push({
                    titulo: resultado.titulo || 'Evaluación',
                    nota: resultado.nota || 0,
                    comentario: resultado.comentario || '',
                    fecha: resultado.fechaCalificacion || resultado.fecha
                });
                totalScore += parseFloat(resultado.nota || 0);
                gradedCount++;
            }
        });
        
        // Mostrar calificaciones de evaluaciones
        const container = document.getElementById('evaluacionesGradesList');
        if (container) {
            if (evaluacionesGrades.length === 0) {
                container.innerHTML = '<p style="color: #6b7280; font-style: italic;">No hay evaluaciones calificadas aún</p>';
            } else {
                container.innerHTML = evaluacionesGrades.map(grade => `
                    <div class="grade-item">
                        <span class="grade-label">${grade.titulo}</span>
                        <span class="grade-value">${grade.nota}/10</span>
                    </div>
                    ${grade.comentario ? `
                    <div class="grade-comment">
                        <h4>Comentarios</h4>
                        <p>${grade.comentario}</p>
                    </div>
                    ` : ''}
                `).join('');
            }
        }
        
        // Calcular promedio de evaluaciones
        const avgScore = gradedCount > 0 ? (totalScore / gradedCount).toFixed(1) : '0.0';
        const totalElement = document.getElementById('evaluacionesTotalScore');
        if (totalElement) totalElement.textContent = avgScore;
        
        return { totalScore: parseFloat(avgScore), count: gradedCount };
        
    } catch (error) {
        console.error('Error cargando calificaciones de evaluaciones:', error);
        return { totalScore: 0, count: 0 };
    }
}

async function loadPracticaGrade(email) {
    try {
        const practicaQuery = query(collection(db, 'calificaciones_practicas'), where('estudianteId', '==', email));
        const practicaSnapshot = await getDocs(practicaQuery);
        
        if (!practicaSnapshot.empty) {
            const practica = practicaSnapshot.docs[0].data();
            
            const scoreElement = document.getElementById('practicaScore');
            const statusElement = document.getElementById('practicaStatus');
            const commentElement = document.getElementById('practicaComment');
            const commentTextElement = document.getElementById('practicaCommentText');
            
            if (practica.calificada) {
                if (scoreElement) scoreElement.textContent = (practica.nota || 0).toFixed(1);
                if (statusElement) {
                    statusElement.textContent = 'Calificada';
                    statusElement.className = 'grade-status graded';
                }
                if (practica.comentario && commentTextElement) {
                    commentTextElement.textContent = practica.comentario;
                    if (commentElement) commentElement.style.display = 'block';
                }
                return { score: parseFloat(practica.nota || 0), calificada: true };
            } else {
                if (scoreElement) scoreElement.textContent = '0.0';
                if (statusElement) {
                    statusElement.textContent = 'Pendiente';
                    statusElement.className = 'grade-status pending';
                }
                return { score: 0, calificada: false };
            }
        } else {
            // No hay evaluación práctica registrada
            return { score: 0, calificada: false };
        }
        
    } catch (error) {
        console.error('Error cargando calificación práctica:', error);
        return { score: 0, calificada: false };
    }
}

function calculateTotalGrade() {
    const actividadesScore = parseFloat(document.getElementById('actividadesTotalScore').textContent || '0');
    const evaluacionesScore = parseFloat(document.getElementById('evaluacionesTotalScore').textContent || '0');
    const practicaScore = parseFloat(document.getElementById('practicaScore').textContent || '0');
    const feriaScore = parseFloat(document.getElementById('feriaScore').textContent || '0');
    
    const actividadesPonderado = actividadesScore * 0.5;
    const evaluacionesPonderado = evaluacionesScore * 2.0;
    const practicaPonderado = practicaScore;
    const feriaPonderado = feriaScore;
    
    const totalPonderado = ((practicaPonderado + evaluacionesPonderado + feriaPonderado) < 9 ? (practicaPonderado + evaluacionesPonderado + feriaPonderado + actividadesPonderado) : (practicaPonderado + evaluacionesPonderado + feriaPonderado));
    const totalScore = totalPonderado;
    
    const totalEl = document.getElementById('totalFinalScore');
    if (totalEl) totalEl.textContent = totalScore.toFixed(1);
    document.getElementById('totalPonderado').textContent = totalPonderado.toFixed(1);
    document.getElementById('totalScore').textContent = totalScore.toFixed(1);
}

// =================== FUNCIONES RECURSOS PREMIUM ===================
let recursosData = { fotos: [], recursos: [], contactos: [] };
let filteredRecursos = [];
let currentRecursosCategory = 'all';

async function loadRecursos() {
    try {
        // Cargar datos de las colecciones
        const [fotosSnap, recursosSnap, contactosSnap] = await Promise.all([
            getDocs(collection(db, 'fotos')),
            getDocs(collection(db, 'recursos')),
            getDocs(collection(db, 'contactos'))
        ]);

        recursosData.fotos = fotosSnap.docs.map(doc => ({ id: doc.id, ...doc.data(), tipo: 'foto' }));
        recursosData.recursos = recursosSnap.docs.map(doc => ({ id: doc.id, ...doc.data(), tipo: 'recurso' }));
        recursosData.contactos = contactosSnap.docs.map(doc => ({ id: doc.id, ...doc.data(), tipo: 'contacto' }));

        // Filtrar por programa
        recursosData.fotos = filterByUserAccess(recursosData.fotos);
        recursosData.recursos = filterByUserAccess(recursosData.recursos);
        recursosData.contactos = filterByUserAccess(recursosData.contactos);

        // Inicializar datos filtrados
        filteredRecursos = [...recursosData.fotos, ...recursosData.recursos, ...recursosData.contactos];

        // Actualizar contador en dashboard
        document.getElementById('totalRecursos').textContent = filteredRecursos.length;

        // Renderizar
        renderRecursos();

    } catch (error) {
        console.error('Error cargando recursos:', error);
        document.getElementById('recursosList').innerHTML = `
            <div class="empty-state">
                <i class="fas fa-exclamation-triangle empty-icon"></i>
                <h3>Error al cargar recursos</h3>
                <p>Por favor, intenta recargar la página.</p>
            </div>
        `;
    }
}

function switchRecursoTab(tabName) {
    // Actualizar pestañas activas
    document.querySelectorAll('.recurso-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    event.target.classList.add('active');

    // Renderizar contenido
    renderRecursos(tabName);
}

function renderRecursos() {
    const container = document.getElementById('recursosList');
    if (!container) return;

    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    if (!currentUser) {
        container.innerHTML = '<div class="empty-state"><i class="fas fa-user-times"></i><h3>Acceso requerido</h3><p>Inicia sesión para ver los recursos disponibles.</p></div>';
        return;
    }

    const ahora = new Date();
    container.className = `clases-container grid-view`;

    let items = [];
    if (currentRecursosCategory === 'all') {
        items = filteredRecursos;
    } else if (currentRecursosCategory === 'recientes') {
        items = filteredRecursos.filter(item => item.fecha && (new Date() - new Date(item.fecha)) < (7 * 24 * 60 * 60 * 1000));
    } else if (currentRecursosCategory === 'pdf') {
        items = filteredRecursos.filter(item => item.tipo === 'recurso');
    } else if (currentRecursosCategory === 'video') {
        items = filteredRecursos.filter(item => item.tipo === 'foto');
    } else if (currentRecursosCategory === 'documento') {
        items = filteredRecursos.filter(item => item.tipo === 'contacto');
    }

    if (items.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-star empty-icon"></i>
                <h3>No hay recursos disponibles</h3>
                <p>Los recursos se publicarán próximamente.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = items.map(item => {
        const fecha = item.fecha ? new Date(item.fecha).toLocaleDateString('es-ES') : 'Sin fecha';
        const tipoIcon = item.tipo === 'foto' ? '📸' : item.tipo === 'recurso' ? '📄' : '👤';
        const isNew = item.fecha && (new Date() - new Date(item.fecha)) < (7 * 24 * 60 * 60 * 1000); // 7 días

        let actions = '';
        if (item.tipo === 'foto') {
            actions = `<button class="btn-icon btn-view" onclick="openImageModal('${item.url || item.imagen}', '${item.titulo || 'Foto'}')" title="Ver imagen"><i class="fas fa-eye"></i></button>`;
        } else if (item.tipo === 'recurso') {
            actions = `<a href="${item.url}" target="_blank" class="btn-icon btn-download" title="Descargar"><i class="fas fa-download"></i></a>`;
        } else if (item.tipo === 'contacto') {
            actions = `<button class="btn-icon btn-contact" onclick="openContactModal('${item.nombre}', '${item.email}', '${item.telefono}', '${item.rol}')" title="Contactar"><i class="fas fa-envelope"></i></button>`;
        }
hola

        return `
        <div class="clase-card grid-view ${isNew ? 'new' : ''}" data-id="${item.id}">
            <div class="clase-header">
                <div class="clase-title">
                    ${tipoIcon} ${item.titulo || item.nombre || 'Sin título'}
                </div>
                <div class="clase-meta">
                    <div class="meta-item"><i class="fas fa-calendar"></i> ${fecha}</div>
                    <div class="meta-item"><i class="fas fa-tag"></i> ${item.programa || 'General'}</div>
                </div>
            </div>
            <div class="clase-content">
                <div class="clase-description">
                    ${item.descripcion || item.rol || 'Sin descripción'}
                </div>
                <div class="clase-actions">
                    ${actions}
                </div>
            </div>
        </div>
        `;
    }).join('');
}

window.renderRecursos = renderRecursos;

function renderGaleria(container) {
    if (filteredRecursosData.fotos.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-images empty-icon"></i>
                <h3>No hay trabajos disponibles</h3>
                <p>Los trabajos de estudiantes se publicarán próximamente.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="galeria-grid">
            ${filteredRecursosData.fotos.map(foto => `
                <div class="galeria-item">
                    <img src="${foto.url || foto.imagen}" alt="${foto.titulo || 'Trabajo estudiante'}" 
                         class="galeria-image" onclick="openImageModal('${foto.url || foto.imagen}', '${foto.titulo || 'Trabajo estudiante'}')">
                    <div class="galeria-info">
                        <h3 class="galeria-title">${foto.titulo || 'Trabajo sin título'}</h3>
                        <p class="galeria-description">${foto.descripcion || 'Trabajo realizado por un estudiante del programa.'}</p>
                    </div>
                </div>
            `).join('')}
        </div>
    `;
}

function renderRecursosList(container) {
    if (filteredRecursosData.recursos.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-tools empty-icon"></i>
                <h3>No hay recursos disponibles</h3>
                <p>Los recursos útiles se publicarán próximamente.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="recursos-list">
            ${filteredRecursosData.recursos.map(recurso => `
                <div class="recurso-card">
                    <div class="recurso-header">
                        <div class="recurso-icon">
                            <i class="fas fa-${recurso.icono || 'link'}"></i>
                        </div>
                        <h3 class="recurso-title">${recurso.titulo || 'Recurso sin título'}</h3>
                    </div>
                    <p class="recurso-description">${recurso.descripcion || 'Descripción no disponible.'}</p>
                    <a href="${recurso.url}" target="_blank" class="recurso-link">
                        <i class="fas fa-external-link-alt"></i>
                        Acceder al recurso
                    </a>
                </div>
            `).join('')}
        </div>
    `;
}

function renderContactos(container) {
    if (filteredRecursosData.contactos.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-address-book empty-icon"></i>
                <h3>No hay contactos disponibles</h3>
                <p>Los contactos profesionales se publicarán próximamente.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="contactos-grid">
            ${filteredRecursosData.contactos.map(contacto => `
                <div class="contacto-card">
                    <div class="contacto-avatar">
                        ${contacto.nombre ? contacto.nombre.charAt(0).toUpperCase() : 'C'}
                    </div>
                    <h3 class="contacto-name">${contacto.nombre || 'Contacto sin nombre'}</h3>
                    <p class="contacto-role">${contacto.rol || 'Profesional'}</p>
                    <div class="contacto-info">
                        ${contacto.email ? `<div class="contacto-item"><i class="fas fa-envelope"></i> ${contacto.email}</div>` : ''}
                        ${contacto.telefono ? `<div class="contacto-item"><i class="fas fa-phone"></i> ${contacto.telefono}</div>` : ''}
                        ${contacto.especialidad ? `<div class="contacto-item"><i class="fas fa-star"></i> ${contacto.especialidad}</div>` : ''}
                    </div>
                    <div class="contacto-actions">
                        ${contacto.email ? `<a href="mailto:${contacto.email}" class="contacto-btn primary"><i class="fas fa-envelope"></i> Email</a>` : ''}
                        ${contacto.telefono ? `<a href="tel:${contacto.telefono}" class="contacto-btn secondary"><i class="fas fa-phone"></i> Llamar</a>` : ''}
                    </div>
                </div>
            `).join('')}
        </div>
    `;
}

function renderPrograma(container) {
    container.innerHTML = `
        <div class="programa-content">
            <div class="programa-header">
                <h2 class="programa-title">Sobre el Programa Charlotte</h2>
                <p class="programa-description">
                    El Programa Charlotte es una formación integral en panadería y pastelería profesional, 
                    diseñada para transformar tu pasión por la repostería en una carrera exitosa. 
                    Nuestros estudiantes aprenden técnicas tradicionales y modernas, desarrollando 
                    habilidades culinarias excepcionales y conocimientos empresariales.
                </p>
            </div>

            <div class="programa-features">
                <div class="feature-card">
                    <div class="feature-icon">
                        <i class="fas fa-graduation-cap"></i>
                    </div>
                    <h3 class="feature-title">Formación Profesional</h3>
                    <p class="feature-description">
                        Aprende de los mejores chefs profesionales con años de experiencia 
                        en la industria de la panadería y pastelería.
                    </p>
                </div>

                <div class="feature-card">
                    <div class="feature-icon">
                        <i class="fas fa-tools"></i>
                    </div>
                    <h3 class="feature-title">Técnicas Avanzadas</h3>
                    <p class="feature-description">
                        Domina técnicas tradicionales y modernas, desde panes artesanales 
                        hasta pasteles elaborados y decoración profesional.
                    </p>
                </div>

                <div class="feature-card">
                    <div class="feature-icon">
                        <i class="fas fa-users"></i>
                    </div>
                    <h3 class="feature-title">Comunidad Profesional</h3>
                    <p class="feature-description">
                        Únete a una red de profesionales apasionados por la repostería, 
                        donde podrás compartir conocimientos y experiencias.
                    </p>
                </div>

                <div class="feature-card">
                    <div class="feature-icon">
                        <i class="fas fa-briefcase"></i>
                    </div>
                    <h3 class="feature-title">Oportunidades Laborales</h3>
                    <p class="feature-description">
                        Accede a oportunidades laborales en pastelerías, hoteles, 
                        restaurantes y emprendimientos propios.
                    </p>
                </div>
            </div>
        </div>
    `;
}

function filterRecursosByCategory(category) {
    currentRecursosCategory = category;
    document.querySelectorAll('.filter-tab').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`.filter-tab[onclick*="filterRecursosByCategory('${category}')"]`).classList.add('active');
    renderRecursos();
}

window.filterRecursosByCategory = filterRecursosByCategory;

function filterRecursos() {
    const searchTerm = document.getElementById('recursosSearch').value.toLowerCase();

    if (!searchTerm) {
        filteredRecursos = [...recursosData.fotos, ...recursosData.recursos, ...recursosData.contactos];
    } else {
        filteredRecursos = [...recursosData.fotos, ...recursosData.recursos, ...recursosData.contactos].filter(item =>
            (item.titulo || item.nombre || '').toLowerCase().includes(searchTerm) ||
            (item.descripcion || item.rol || '').toLowerCase().includes(searchTerm)
        );
    }

    renderRecursos();
}

window.filterRecursos = filterRecursos;

function openContactModal(nombre, email, telefono, rol) {
    const modal = document.getElementById('detailModal');
    const modalBody = document.getElementById('modalBody');
    document.getElementById('modalTitle').textContent = `Contactar a ${nombre}`;

    modalBody.innerHTML = `
        <div class="contact-info">
            <p><strong>Nombre:</strong> ${nombre}</p>
            <p><strong>Rol:</strong> ${rol}</p>
            ${email ? `<p><strong>Email:</strong> <a href="mailto:${email}">${email}</a></p>` : ''}
            ${telefono ? `<p><strong>Teléfono:</strong> <a href="tel:${telefono}">${telefono}</a></p>` : ''}
        </div>
    `;

    modal.style.display = 'block';
}

window.openContactModal = openContactModal;

function openImageModal(imageUrl, title) {
    // Crear modal para imagen ampliada
    const modal = document.createElement('div');
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.9);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
        cursor: pointer;
    `;
    
    modal.innerHTML = `
        <div style="max-width: 90%; max-height: 90%; position: relative;">
            <img src="${imageUrl}" alt="${title}" style="max-width: 100%; max-height: 100%; object-fit: contain;">
            <button onclick="this.parentElement.parentElement.remove()" 
                    style="position: absolute; top: -40px; right: 0; background: none; border: none; color: white; font-size: 2rem; cursor: pointer;">
                <i class="fas fa-times"></i>
            </button>
        </div>
    `;
    
    modal.onclick = () => modal.remove();
    document.body.appendChild(modal);
}

        // =================== FUNCIONES PARA GAMIFICACIÓN ===================
        
        // Función para calcular nivel basado en puntos
        function calculateLevel(points) {
            // Cada nivel requiere más XP: nivel 1 = 100 XP, nivel 2 = 200 XP, etc.
            let level = 1;
            let totalXPNeeded = 0;
            let xpForNextLevel = 100;
            
            while (points >= totalXPNeeded + xpForNextLevel) {
                totalXPNeeded += xpForNextLevel;
                level++;
                xpForNextLevel = level * 100; // Incremento progresivo
            }
            
            const currentXP = points - totalXPNeeded;
            const progress = Math.round((currentXP / xpForNextLevel) * 100);
            
            return { level, currentXP, xpForNextLevel, progress };
        }
        
        function getLoginStreak() {
            const streak = parseInt(localStorage.getItem('loginStreak') || '0');
            const lastLogin = localStorage.getItem('lastLoginDate');
            const today = new Date().toDateString();
            const yesterday = new Date(Date.now() - 86400000).toDateString();
            
            if (lastLogin === today) return streak;
            if (lastLogin === yesterday) return streak;
            return 0;
        }
        
        function updateLoginStreak() {
            const today = new Date().toDateString();
            const lastLogin = localStorage.getItem('lastLoginDate');
            let streak = parseInt(localStorage.getItem('loginStreak') || '0');
            
            if (lastLogin === today) return streak;
            
            const yesterday = new Date(Date.now() - 86400000).toDateString();
            if (lastLogin === yesterday) {
                streak++;
            } else {
                streak = 1;
            }
            
            localStorage.setItem('lastLoginDate', today);
            localStorage.setItem('loginStreak', streak.toString());
            return streak;
        }
        
        async function otorgarPuntos(tipo, id) {
            try {
                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                if (!currentUser || !currentUser.id) return;
                
                // Verificar si ya otorgó puntos por este item
                const key = `puntos_otorgados_${tipo}_${id}`;
                if (localStorage.getItem(key) === 'true') return;
                
                const configSnapshot = await getDoc(doc(db, 'configuracion', 'gamificacion'));
                let puntos = 0;
                const config = configSnapshot.exists() ? configSnapshot.data() : {};
                
                switch (tipo) {
                    case 'clase': puntos = config.puntosClase || 2; break;
                    case 'video': puntos = config.puntosVideo || 3; break;
                    case 'actividad': puntos = config.puntosActividad || 5; break;
                    case 'cuestionario': puntos = config.puntosCuestionario || 25; break;
                    case 'evaluacion': puntos = config.puntosEvaluacion || 50; break;
                    default: return;
                }
                
                if (puntos <= 0) return;
                
                const userRef = doc(db, 'users', currentUser.id);
                await runTransaction(db, async (transaction) => {
                    const userDoc = await transaction.get(userRef);
                    const currentPuntos = userDoc.exists() ? (userDoc.data().puntos || 0) : 0;
                    
                    if (userDoc.exists()) {
                        transaction.update(userRef, { puntos: currentPuntos + puntos });
                    } else {
                        transaction.set(userRef, {
                            email: currentUser.email,
                            name: currentUser.name || currentUser.email,
                            programa: currentUser.programa || 'Sin programa',
                            puntos: puntos,
                            fechaCreacion: new Date()
                        });
                    }
                });
                
                localStorage.setItem(key, 'true');
                console.log(`✅ Otorgados ${puntos} puntos por ${tipo}: ${id}`);
            } catch (error) {
                console.error('Error otorgando puntos:', error);
            }
        }
        
        async function loadGamificacionStats() {
            try {
                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                if (!currentUser || !currentUser.id) {
                    return;
                }

                if (!db) {
                    throw new Error('Firebase db not initialized');
                }

                const userRef = doc(db, 'users', currentUser.id);
                let userDoc = await getDoc(userRef);
                
                if (!userDoc.exists()) {
                    // Intentar buscar por email como fallback para migrar datos
                    const q = query(collection(db, 'users'), where('email', '==', currentUser.email));
                    const querySnapshot = await getDocs(q);
                    
                    if (!querySnapshot.empty) {
                        const userDocByEmail = querySnapshot.docs[0];
                        const userData = userDocByEmail.data();
                        
                        // Crear documento con ID correcto y migrar puntos
                        await setDoc(userRef, {
                            email: currentUser.email,
                            name: userData.name || currentUser.name,
                            programa: userData.programa || currentUser.programa,
                            puntos: userData.puntos || 0,
                            fechaCreacion: new Date()
                        });
                        console.log('✅ Usuario migrado de email a ID:', currentUser.id);
                    } else {
                        // Crear documento de usuario nuevo
                        await setDoc(userRef, {
                            email: currentUser.email,
                            name: currentUser.name || currentUser.email,
                            programa: currentUser.programa || 'Sin programa',
                            puntos: 0,
                            fechaCreacion: new Date()
                        });
                        console.log('✅ Documento de usuario creado:', currentUser.id);
                    }
                    
                    userDoc = await getDoc(userRef);
                } else {
                    // El documento existe, pero verificar si hay otro documento por email con puntos
                    const q = query(collection(db, 'users'), where('email', '==', currentUser.email));
                    const querySnapshot = await getDocs(q);
                    const emailDoc = querySnapshot.docs.find(d => d.id !== currentUser.id);
                    
                    if (emailDoc) {
                        const puntosEnEmailDoc = emailDoc.data().puntos || 0;
                        const puntosEnIdDoc = userDoc.data().puntos || 0;
                        
                        if (puntosEnEmailDoc > 0 && puntosEnEmailDoc !== puntosEnIdDoc) {
                            console.log(`🔄 Migrando puntos: emailDoc=${puntosEnEmailDoc}, idDoc=${puntosEnIdDoc}`);
                            await updateDoc(userRef, { puntos: puntosEnEmailDoc });
                            console.log('✅ Puntos migrados al documento correcto');
                        }
                    }
                }
                
                const userData = userDoc.data() || {};
                const misPuntos = userData.puntos || 0;
                
                // Actualizar nombre y programa del jugador
                const playerNameEl = document.getElementById('playerName');
                const playerProgramEl = document.getElementById('playerProgram');
                const playerHorarioEl = document.getElementById('playerHorario');
                const playerLevelEl = document.getElementById('playerLevel');
                const levelProgressEl = document.getElementById('levelProgress');
                const progressBarFillEl = document.getElementById('progressBarFill');
                const progressBarTextEl = document.getElementById('progressBarText');
                const misPuntosEl = document.getElementById('misPuntos');
                const miRankingEl = document.getElementById('miRanking');
                const cuestionariosCompletadosEl = document.getElementById('cuestionariosCompletados');
                
                if (playerNameEl) playerNameEl.textContent = userData.name || currentUser.email;
                if (playerProgramEl) playerProgramEl.textContent = userData.programa || 'Sin programa';
                if (playerHorarioEl) playerHorarioEl.textContent = userData.horario || 'Sin horario';
                
                // Calcular nivel y experiencia
                const { level, currentXP, xpForNextLevel, progress } = calculateLevel(misPuntos);
                if (playerLevelEl) playerLevelEl.textContent = level;
                if (levelProgressEl) levelProgressEl.textContent = `${currentXP}/${xpForNextLevel} XP`;
                if (progressBarFillEl) progressBarFillEl.style.width = `${progress}%`;
                if (progressBarTextEl) progressBarTextEl.textContent = `${progress}%`;
                
                // Actualizar puntos
                if (misPuntosEl) misPuntosEl.textContent = misPuntos.toLocaleString();

                // Contar cuestionarios completados
                const resultadosQuery = query(collection(db, 'respuestasCuestionarios'), where('estudianteId', '==', currentUser.email));
                const resultadosSnapshot = await getDocs(resultadosQuery);
                if (cuestionariosCompletadosEl) cuestionariosCompletadosEl.textContent = resultadosSnapshot.size;

                // Calcular ranking
                const allUsersSnapshot = await getDocs(collection(db, 'users'));
                const usersWithPoints = allUsersSnapshot.docs
                    .map(doc => ({ id: doc.id, ...doc.data() }))
                    .filter(u => (u.puntos || 0) > 0)
                    .sort((a, b) => (b.puntos || 0) - (a.puntos || 0));
                
                const miRanking = usersWithPoints.findIndex(u => u.id === currentUser.id) + 1;
                if (miRankingEl) miRankingEl.textContent = miRanking > 0 ? `#${miRanking}` : '-';

                // Cargar leaderboard personal (top 10)
                loadLeaderboardPersonal();
                
                // Cargar logros
                loadMisLogros();
                
            } catch (error) {
                console.error('Error loading gamification stats:', error);
                showToast('Error al cargar gamificación. Reintentando...', 'error');
                
                // Reintentar después de 3 segundos
                setTimeout(() => {
                    loadGamificacionStats();
                }, 3000);
            }
        }

        async function loadLeaderboardPersonal() {
            try {
                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                const allUsersSnapshot = await getDocs(collection(db, 'users'));
                const usersByEmail = {};
                
                allUsersSnapshot.docs.forEach(d => {
                    const data = d.data();
                    const email = data.email;
                    if (!email) return;
                    
                    if (!usersByEmail[email] || (data.puntos || 0) > (usersByEmail[email].puntos || 0)) {
                        usersByEmail[email] = { id: d.id, ...data };
                    }
                });
                
                const allUsers = Object.values(usersByEmail);
                const topUsers = allUsers
                    .filter(user => (user.puntos || 0) > 0)
                    .sort((a, b) => (b.puntos || 0) - (a.puntos || 0))
                    .slice(0, 10);
                
                const container = document.getElementById('leaderboardPersonal');
                
                if (topUsers.length === 0) {
                    container.innerHTML = `
                        <div style="text-align: center; padding: 3rem; color: #94a3b8;">
                            <i class="fas fa-trophy" style="font-size: 3rem; margin-bottom: 1rem; opacity: 0.3;"></i>
                            <p style="font-size: 1.1rem; margin: 0;">No hay clasificaciones disponibles aún</p>
                            <small>¡Sé el primero en ganar puntos!</small>
                        </div>
                    `;
                    return;
                }
                
                container.innerHTML = topUsers.map((userData, index) => {
                    const position = index + 1;
                    const isCurrentUser = userData.id === currentUser.id;
                    const isTop3 = position <= 3;
                    
                    const medal = position === 1 ? '🥇' : position === 2 ? '🥈' : position === 3 ? '🥉' : position;
                    const { level } = calculateLevel(userData.puntos || 0);
                    const initials = (userData.name || userData.email || '?').substring(0, 2).toUpperCase();
                    
                    return `
                        <div style="
                            display: flex; 
                            align-items: center; 
                            gap: 1rem; 
                            padding: 1rem; 
                            margin: 0.5rem 0; 
                            background: ${isCurrentUser ? '#fef3c7' : 'white'};
                            border: 1px solid ${isCurrentUser ? '#f59e0b' : '#e2e8f0'};
                            border-radius: 8px;
                            transition: all 0.3s;
                        " onmouseover="this.style.transform='translateX(4px)'; this.style.boxShadow='0 4px 12px rgba(0,0,0,0.1)';" onmouseout="this.style.transform='translateX(0)'; this.style.boxShadow='none';">
                            <div style="font-size: 1.5rem; min-width: 40px; text-align: center; font-weight: bold;">
                                ${medal}
                            </div>
                            <div style="
                                width: 45px; 
                                height: 45px; 
                                background: linear-gradient(135deg, #3b82f6, #1e3a8a); 
                                border-radius: 8px; 
                                display: flex; 
                                align-items: center; 
                                justify-content: center; 
                                color: white; 
                                font-weight: 700; 
                                font-size: 1.1rem;
                            ">
                                ${initials}
                            </div>
                            <div style="flex: 1;">
                                <strong style="color: #0a1628;">
                                    ${userData.name || userData.email}
                                    ${isCurrentUser ? '<span style="color: #f59e0b;"> (Tú)</span>' : ''}
                                </strong>
                                <div style="color: #64748b; font-size: 0.85rem; margin-top: 0.25rem;">
                                    <i class="fas fa-graduation-cap"></i> ${userData.programa || 'Sin programa'} • 
                                    <i class="fas fa-star"></i> Nivel ${level}
                                </div>
                            </div>
                            <div style="font-size: 1.3rem; font-weight: bold; color: #f59e0b;">
                                ${(userData.puntos || 0).toLocaleString()}
                            </div>
                        </div>
                    `;
                }).join('');
            } catch (error) {
                console.error('Error loading leaderboard:', error);
                document.getElementById('leaderboardPersonal').innerHTML = `
                    <div style="text-align: center; padding: 2rem; color: #ef4444;">
                        <i class="fas fa-exclamation-triangle" style="font-size: 2rem; margin-bottom: 1rem;"></i>
                        <p>Error al cargar la clasificación</p>
                    </div>
                `;
            }
        }
        
        function filterLeaderboard(filter) {
            // Actualizar botones activos
            document.querySelectorAll('.filter-btn').forEach(btn => {
                btn.classList.remove('active');
            });
            event.target.classList.add('active');
            
            // TODO: Implementar filtro por programa
            if (filter === 'program') {
                // Filtrar por programa del usuario actual
            }
            // Por ahora, volver a cargar todos
            loadLeaderboardPersonal();
        }
        
        window.filterLeaderboard = filterLeaderboard;

        async function loadMisLogros() {
            try {
                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                if (!currentUser || !currentUser.id) return;
                
                const container = document.getElementById('misLogros');
                
                // Contar cuestionarios completados
                const resultadosQuery = query(collection(db, 'respuestasCuestionarios'), where('estudianteId', '==', currentUser.email));
                const resultadosSnapshot = await getDocs(resultadosQuery);
                const cuestionariosCompletados = resultadosSnapshot.size;
                
                // Contar evaluaciones completadas
                const evaluacionesQuery = query(collection(db, 'respuestasEvaluaciones'), where('estudianteId', '==', currentUser.email));
                const evaluacionesSnapshot = await getDocs(evaluacionesQuery);
                const evaluacionesCompletadas = evaluacionesSnapshot.size;
                
                // Contar clases completadas desde localStorage
                let clasesCompletadas = 0;
                for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('clase-') && key.endsWith('-completed') && localStorage.getItem(key) === 'true') {
                        clasesCompletadas++;
                    }
                }
                
                // Contar videos vistos desde localStorage
                let videosVistos = 0;
                for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('video-') && key.endsWith('-watched') && localStorage.getItem(key) === 'true') {
                        videosVistos++;
                    }
                }
                
                // Contar actividades completadas desde localStorage
                let actividadesCompletadas = 0;
                for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('actividad-') && key.endsWith('-completed') && localStorage.getItem(key) === 'true') {
                        actividadesCompletadas++;
                    }
                }
                
                // Obtener puntos del usuario
                const userDoc = await getDoc(doc(db, 'users', currentUser.id));
                const puntos = userDoc.data()?.puntos || 0;
                const { level } = calculateLevel(puntos);
                
                // Calcular logros especiales
                const today = new Date().toDateString();
                const lastLogin = localStorage.getItem('lastLoginDate');
                const loginHour = parseInt(localStorage.getItem('lastLoginHour') || '23');
                const earlyBird = lastLogin === today && loginHour < 8;
                
                const nightOwl = localStorage.getItem('nightOwlUnlocked') === 'true';
                
                const streak = getLoginStreak();
                const weekStreak = streak >= 7;
                
                // Sistema completo de logros
                const allAchievements = [
                    {
                        id: 'first_quiz',
                        titulo: '🎯 Primer Paso',
                        descripcion: 'Completaste tu primer cuestionario',
                        icono: 'fas fa-file-alt',
                        color: '#3b82f6',
                        gradient: 'linear-gradient(135deg, #3b82f6, #1e40af)',
                        unlocked: cuestionariosCompletados >= 1,
                        requirement: 'Completa 1 cuestionario'
                    },
                    {
                        id: 'active_student',
                        titulo: '📚 Estudiante Activo',
                        descripcion: 'Completaste 5 cuestionarios',
                        icono: 'fas fa-graduation-cap',
                        color: '#10b981',
                        gradient: 'linear-gradient(135deg, #10b981, #059669)',
                        unlocked: cuestionariosCompletados >= 5,
                        requirement: 'Completa 5 cuestionarios'
                    },
                    {
                        id: 'expert',
                        titulo: '⭐ Experto',
                        descripcion: 'Completaste 10 cuestionarios',
                        icono: 'fas fa-star',
                        color: '#f59e0b',
                        gradient: 'linear-gradient(135deg, #f59e0b, #d97706)',
                        unlocked: cuestionariosCompletados >= 10,
                        requirement: 'Completa 10 cuestionarios'
                    },
                    {
                        id: 'master',
                        titulo: '👑 Maestro',
                        descripcion: 'Completaste 20 cuestionarios',
                        icono: 'fas fa-crown',
                        color: '#8b5cf6',
                        gradient: 'linear-gradient(135deg, #8b5cf6, #6366f1)',
                        unlocked: cuestionariosCompletados >= 20,
                        requirement: 'Completa 20 cuestionarios'
                    },
                    {
                        id: 'first_class',
                        titulo: '📖 Primera Clase',
                        descripcion: 'Completaste tu primera clase',
                        icono: 'fas fa-book',
                        color: '#3b82f6',
                        gradient: 'linear-gradient(135deg, #3b82f6, #1e40af)',
                        unlocked: clasesCompletadas >= 1,
                        requirement: 'Completa 1 clase'
                    },
                    {
                        id: 'class_enthusiast',
                        titulo: '🎓 Entusiasta de Clases',
                        descripcion: 'Completaste 5 clases',
                        icono: 'fas fa-book-open',
                        color: '#10b981',
                        gradient: 'linear-gradient(135deg, #10b981, #059669)',
                        unlocked: clasesCompletadas >= 5,
                        requirement: 'Completa 5 clases'
                    },
                    {
                        id: 'first_video',
                        titulo: '🎬 Primer Video',
                        descripcion: 'Viste tu primer video',
                        icono: 'fas fa-play-circle',
                        color: '#f59e0b',
                        gradient: 'linear-gradient(135deg, #f59e0b, #d97706)',
                        unlocked: videosVistos >= 1,
                        requirement: 'Ve 1 video'
                    },
                    {
                        id: 'video_master',
                        titulo: '📺 Cinéfilo',
                        descripcion: 'Viste 10 videos',
                        icono: 'fas fa-video',
                        color: '#ec4899',
                        gradient: 'linear-gradient(135deg, #ec4899, #db2777)',
                        unlocked: videosVistos >= 10,
                        requirement: 'Ve 10 videos'
                    },
                    {
                        id: 'first_activity',
                        titulo: '✏️ Primera Actividad',
                        descripcion: 'Completaste tu primera actividad',
                        icono: 'fas fa-pencil-alt',
                        color: '#8b5cf6',
                        gradient: 'linear-gradient(135deg, #8b5cf6, #6366f1)',
                        unlocked: actividadesCompletadas >= 1,
                        requirement: 'Completa 1 actividad'
                    },
                    {
                        id: 'activity_expert',
                        titulo: '📝 Experto en Actividades',
                        descripcion: 'Completaste 5 actividades',
                        icono: 'fas fa-tasks',
                        color: '#06b6d4',
                        gradient: 'linear-gradient(135deg, #06b6d4, #0891b2)',
                        unlocked: actividadesCompletadas >= 5,
                        requirement: 'Completa 5 actividades'
                    },
                    {
                        id: 'first_evaluation',
                        titulo: '📋 Primera Evaluación',
                        descripcion: 'Completaste tu primera evaluación',
                        icono: 'fas fa-clipboard-check',
                        color: '#ef4444',
                        gradient: 'linear-gradient(135deg, #ef4444, #dc2626)',
                        unlocked: evaluacionesCompletadas >= 1,
                        requirement: 'Completa 1 evaluación'
                    },
                    {
                        id: 'evaluation_master',
                        titulo: '🏆 Maestro en Evaluaciones',
                        descripcion: 'Completaste 3 evaluaciones',
                        icono: 'fas fa-award',
                        color: '#f97316',
                        gradient: 'linear-gradient(135deg, #f97316, #ea580c)',
                        unlocked: evaluacionesCompletadas >= 3,
                        requirement: 'Completa 3 evaluaciones'
                    },
                    {
                        id: 'centurion',
                        titulo: '💯 Centurión',
                        descripcion: 'Alcanzaste 100 puntos',
                        icono: 'fas fa-trophy',
                        color: '#dc2626',
                        gradient: 'linear-gradient(135deg, #dc2626, #b91c1c)',
                        unlocked: puntos >= 100,
                        requirement: 'Alcanza 100 puntos'
                    },
                    {
                        id: 'half_thousand',
                        titulo: '🔥 Imparable',
                        descripcion: 'Alcanzaste 500 puntos',
                        icono: 'fas fa-fire',
                        color: '#f97316',
                        gradient: 'linear-gradient(135deg, #f97316, #ea580c)',
                        unlocked: puntos >= 500,
                        requirement: 'Alcanza 500 puntos'
                    },
                    {
                        id: 'thousand',
                        titulo: '💎 Leyenda',
                        descripcion: 'Alcanzaste 1000 puntos',
                        icono: 'fas fa-gem',
                        color: '#06b6d4',
                        gradient: 'linear-gradient(135deg, #06b6d4, #0891b2)',
                        unlocked: puntos >= 1000,
                        requirement: 'Alcanza 1000 puntos'
                    },
                    {
                        id: 'level_5',
                        titulo: '🚀 Nivel 5',
                        descripcion: 'Alcanzaste el nivel 5',
                        icono: 'fas fa-rocket',
                        color: '#ec4899',
                        gradient: 'linear-gradient(135deg, #ec4899, #db2777)',
                        unlocked: level >= 5,
                        requirement: 'Alcanza el nivel 5'
                    },
                    {
                        id: 'level_10',
                        titulo: '⚡ Nivel 10',
                        descripcion: 'Alcanzaste el nivel 10',
                        icono: 'fas fa-bolt',
                        color: '#eab308',
                        gradient: 'linear-gradient(135deg, #eab308, #ca8a04)',
                        unlocked: level >= 10,
                        requirement: 'Alcanza el nivel 10'
                    },
                    {
                        id: 'early_bird',
                        titulo: '🌅 Madrugador',
                        descripcion: 'Iniciaste sesión antes de las 8 AM',
                        icono: 'fas fa-sun',
                        color: '#fbbf24',
                        gradient: 'linear-gradient(135deg, #fbbf24, #f59e0b)',
                        unlocked: earlyBird,
                        requirement: 'Inicia sesión antes de las 8 AM'
                    },
                    {
                        id: 'night_owl',
                        titulo: '🦉 Búho Nocturno',
                        descripcion: 'Estudiaste después de las 10 PM',
                        icono: 'fas fa-moon',
                        color: '#6366f1',
                        gradient: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                        unlocked: nightOwl,
                        requirement: 'Estudia después de las 10 PM'
                    },
                    {
                        id: 'week_streak',
                        titulo: '📅 Racha Semanal',
                        descripcion: 'Accediste 7 días seguidos',
                        icono: 'fas fa-calendar-check',
                        color: '#14b8a6',
                        gradient: 'linear-gradient(135deg, #14b8a6, #0d9488)',
                        unlocked: weekStreak,
                        requirement: 'Accede 7 días consecutivos'
                    }
                ];
                
                const unlockedCount = allAchievements.filter(a => a.unlocked).length;
                document.getElementById('logrosDesbloqueados').textContent = unlockedCount;
                document.getElementById('achievementCount').textContent = unlockedCount;
                document.getElementById('achievementTotal').textContent = allAchievements.length;
                
                container.innerHTML = allAchievements.map(logro => `
                    <div class="content-card ${logro.unlocked ? '' : ''}" 
                         style="opacity: ${logro.unlocked ? '1' : '0.5'}; ${logro.unlocked ? '' : 'filter: grayscale(80%);'} border-top-color: ${logro.color};">
                        <div style="text-align: center; font-size: 3rem; margin-bottom: 1rem; color: ${logro.color};">
                            ${logro.titulo.split(' ')[0]}
                        </div>
                        <h4 style="text-align: center; margin-bottom: 0.5rem;">${logro.titulo.substring(2)}</h4>
                        <p style="text-align: center; margin: 0 0 1rem 0;">${logro.descripcion}</p>
                        <div style="text-align: center; padding-top: 1rem; border-top: 1px solid #e2e8f0; font-size: 0.85rem; color: ${logro.unlocked ? '#10b981' : '#94a3b8'};">
                            ${logro.unlocked ? 
                                '<i class="fas fa-check-circle"></i> Desbloqueado' : 
                                `<i class="fas fa-lock"></i> ${logro.requirement}`
                            }
                        </div>
                    </div>
                `).join('');
                
            } catch (error) {
                console.error('Error loading achievements:', error);
                document.getElementById('misLogros').innerHTML = `
                    <div style="grid-column: 1 / -1; text-align: center; padding: 2rem; color: #ef4444;">
                        <i class="fas fa-exclamation-triangle" style="font-size: 2rem; margin-bottom: 1rem;"></i>
                        <p>Error al cargar logros</p>
                    </div>
                `;
            }
        }

        // Inicializar nuevas funciones
        // Attach event listeners for quick-links immediately since script is at end
        const quickLinks = document.querySelectorAll('.quick-link[data-action]');
        if (quickLinks.length === 0) {
            console.warn('No quick-links found. Make sure the HTML has elements with class quick-link and data-action.');
        } else {
            quickLinks.forEach(link => {
                link.addEventListener('click', function() {
                    const action = this.getAttribute('data-action');
                    switch(action) {
                        case 'print':
                            printClaseFromViewer();
                            break;
                        case 'share':
                            shareClaseFromViewer();
                            break;
                        case 'bookmark':
                            toggleBookmarkFromViewer();
                            break;
                        case 'download':
                            downloadClaseFromViewer();
                            break;
                        default:
                            console.warn('Unknown action:', action);
                    }
                });
            });
        }

        loadDashboardStats();
        // loadEntregas(); // TODO: Implementar carga de entregas

        // Exponer funciones globales
        window.loadGamificacionStats = loadGamificacionStats;
        window.loadLeaderboardPersonal = loadLeaderboardPersonal;
        
        // Función para verificar pagos antes de acceder a cuestionarios/evaluaciones
        async function verificarPagosYAcceder(id, tipo) {
            console.log('🔍 verificarPagosYAcceder called with:', { id, tipo });
            try {
                const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
                if (!currentUser) {
                    alert('Usuario no autenticado');
                    return;
                }

                // PRIMERO: Verificar si hay reintento concedido (caso especial) usando cache global
                let reintentosDisponibles = getReintentosFromCache();
                
                // Si la cache está vacía, intentar obtener reintentos directamente
                if (reintentosDisponibles.length === 0) {
                    console.log('📝 Cache vacía, obteniendo reintentos directamente...');
                    reintentosDisponibles = await getReintentosDisponibles(currentUser.email);
                }
                
                const reintentoValido = reintentosDisponibles.find(reintento => {
                    const esParaEsteItem = reintento.evaluacionId === id || reintento.cuestionarioId === id;
                    if (!esParaEsteItem) return false;
                    
                    // Verificar si el reintento tiene fecha de expiración
                    if (reintento.fechaExpiracion) {
                        const ahora = new Date();
                        const fechaExpiracion = new Date(reintento.fechaExpiracion);
                        if (ahora > fechaExpiracion) {
                            console.log('⏰ Reintento expirado:', reintento.fechaExpiracion);
                            return false;
                        }
                    }
                    
                    // Verificar si tiene días de validez desde la creación
                    if (reintento.diasValidez && reintento.fechaCreacion) {
                        const fechaCreacion = new Date(reintento.fechaCreacion);
                        const ahora = new Date();
                        const diasTranscurridos = Math.floor((ahora - fechaCreacion) / (1000 * 60 * 60 * 24));
                        if (diasTranscurridos > reintento.diasValidez) {
                            console.log('⏰ Reintento expirado por días de validez:', reintento.diasValidez, 'días transcurridos:', diasTranscurridos);
                            return false;
                        }
                    }
                    
                    return true;
                });
                
                if (reintentoValido) {
                    console.log('🎯 Reintento válido encontrado! Acceso concedido por caso especial');
                    const url = tipo === 'cuestionario' 
                        ? `responder-cuestionario.html?id=${id}` 
                        : `responder-evaluacion.html?id=${id}`;
                    window.location.href = url;
                    return; // Salir aquí, no verificar restricciones normales
                }

                // SEGUNDO: Verificar si es intento inicial o reintento
                const collectionName = tipo === 'cuestionario' ? 'respuestasCuestionarios' : 'respuestasEvaluaciones';
                const respuestasQuery = query(collection(db, collectionName), 
                    where('estudianteId', '==', currentUser.email),
                    where(tipo === 'cuestionario' ? 'cuestionarioId' : 'evaluacionId', '==', id)
                );
                const respuestasSnapshot = await getDocs(respuestasQuery);
                console.log(`📊 Verificando respuestas previas para ${tipo} ${id}:`, respuestasSnapshot.size, 'respuestas encontradas');
                
                if (respuestasSnapshot.empty) {
                    // Es un intento inicial - permitir acceso sin restricciones
                    console.log('📝 Intento inicial - acceso permitido');
                    const url = tipo === 'cuestionario' 
                        ? `responder-cuestionario.html?id=${id}` 
                        : `responder-evaluacion.html?id=${id}`;
                    window.location.href = url;
                    return;
                } else {
                    // Ya tiene respuestas - verificar pagos para reintento
                    console.log('🔄 Reintento detectado - verificando pagos');
                    // Obtener documento de usuario directamente (clave por ID)
                    let userData = {};
                    try {
                        const userRef = doc(db, 'users', currentUser.id);
                        const userSnap = await getDoc(userRef);
                        if (userSnap && userSnap.exists()) {
                            userData = userSnap.data();
                        } else {
                            console.warn('Usuario no encontrado en colección users:', currentUser.id);
                            userData = {};
                        }
                    } catch (userErr) {
                        console.error('Error obteniendo documento de usuario:', userErr);
                        userData = {};
                    }
                    const estadoPagos = userData.estadoPagos || 'pagos_al_dia';

                    if (estadoPagos === 'pagos_pendientes') {
                    // Mostrar modal de advertencia
                    const modalHtml = `
                        <div id="pagosPendientesModal" class="modal-overlay" style="display: flex; align-items: center; justify-content: center; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.7); z-index: 10000;">
                            <div class="modal-content" style="background: white; border-radius: 12px; max-width: 500px; width: 90%; max-height: 80vh; overflow-y: auto; box-shadow: 0 20px 60px rgba(0,0,0,0.3);">
                                <div style="padding: 2rem; text-align: center;">
                                    <div style="color: #ef4444; font-size: 3rem; margin-bottom: 1rem;">
                                        <i class="fas fa-exclamation-triangle"></i>
                                    </div>
                                    <h2 style="color: #1e3a8a; margin-bottom: 1rem;">Acceso Restringido</h2>
                                    <p style="color: #64748b; margin-bottom: 2rem; line-height: 1.6;">
                                        Tienes valores pendientes por cancelar. No puedes acceder a cuestionarios ni evaluaciones hasta que regularices tu situación financiera.
                                    </p>
                                    <p style="color: #374151; font-weight: 600; margin-bottom: 2rem;">
                                        Por favor, contacta a tu docente para resolver esta situación.
                                    </p>
                                    <button onclick="document.getElementById('pagosPendientesModal').remove()"
                                            style="background: #3b82f6; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; cursor: pointer;">
                                        Entendido
                                    </button>
                                </div>
                            </div>
                        </div>
                    `;
                    document.body.insertAdjacentHTML('beforeend', modalHtml);
                    return;
                }

                // Verificar que la actividad existe en la colección correcta
                let actualTipo = tipo;
                try {
                    const collectionName = tipo === 'evaluacion' ? 'evaluaciones' : 'cuestionarios';
                    const docSnap = await getDoc(doc(db, collectionName, id));
                    if (!docSnap.exists()) {
                        console.error('Documento no encontrado en', collectionName, ':', id);
                        alert('Actividad no encontrada');
                        return;
                    }
                    console.log('Actividad encontrada en', collectionName);
                } catch (error) {
                    console.error('Error verificando existencia de la actividad:', error);
                    alert('Error al verificar la actividad');
                    return;
                }

                // Si los pagos están al día, proceder con el acceso normal
                const url = tipo === 'cuestionario' 
                    ? `responder-cuestionario.html?id=${id}` 
                    : `responder-evaluacion.html?id=${id}`;
                console.log('Tipo recibido:', tipo, 'URL generada:', url);
                window.location.href = url;
            }
        } catch (error) {
            console.error('Error verificando pagos:', error);
            alert('Error al verificar estado de pagos. Inténtalo de nuevo.');
        }
    }

    // Exponer funciones globales
    window.loadMisLogros = loadMisLogros;
    window.printClaseFromViewer = printClaseFromViewer;
    window.shareClaseFromViewer = shareClaseFromViewer;
    window.toggleBookmarkFromViewer = toggleBookmarkFromViewer;
    window.downloadClaseFromViewer = downloadClaseFromViewer;
    window.verificarPagosYAcceder = verificarPagosYAcceder;
    window.hashString = hashString;
    window.seededRandom = seededRandom;
    window.fisherYatesShuffle = fisherYatesShuffle;
    window.generarPreguntasAleatoriasParaEstudiante = generarPreguntasAleatoriasParaEstudiante;
}

catch (error) {
    console.error('Error initializing Firebase:', error);
}
