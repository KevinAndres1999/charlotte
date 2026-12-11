import { doc, getDoc, setDoc } from 'https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js';
import { renderCopilot, accionesCopiloto, tonosCopiloto, resumenPlan, siguientesAcciones } from './asistente-proyecto.js';
import { seccionesPlan, renderEstudioPlan, construirDocumentoPlan, huellaTexto, nombreArchivoPlan } from './plan-profesional.js';

export const etapas = [
    { titulo: 'Identidad', descripcion: 'Dale forma a tu idea', icono: 'fa-lightbulb', campos: [
        ['nombre_negocio', 'Nombre del negocio', '¿Cómo se llamará tu negocio?', 'Elige un nombre fácil de recordar.'],
        ['eslogan', 'Eslogan', '¿Qué frase representa tu negocio?', 'Una frase breve puede comunicar lo que te hace especial.'],
        ['descripcion', 'Descripción', '¿Qué ofrecerás y qué hace especial a tu negocio?', 'Describe lo que haces, para quién y cómo lo haces.'],
        ['mision', 'Misión', '¿Cuál es el propósito de tu negocio?', 'Piensa en lo que ofreces hoy y a quién ayudas.'],
        ['vision', 'Visión', '¿Cómo imaginas tu negocio en dos años?', 'Describe una meta realista para el futuro.'],
        ['valores', 'Valores del negocio', '¿Qué valores guiarán tu negocio?', 'Escribe 3 o 4 valores y, junto a cada uno, cómo se notará en tu día a día. Ej.: Frescura: horneamos cada mañana.']
    ] },
    { titulo: 'Mercado', descripcion: 'Conoce a tus clientes', icono: 'fa-users', campos: [
        ['cliente_ideal', 'Cliente ideal', '¿Quiénes serían tus clientes?', 'Considera sus necesidades, hábitos y ubicación.'],
        ['competencia', 'Competencia', '¿Qué negocios similares conoces?', 'Compara sus fortalezas y oportunidades.'],
        ['propuesta_valor', 'Propuesta de valor', '¿Por qué te elegirían a ti?', 'Explica el beneficio que te diferencia.'],
        ['fortalezas', 'Fortalezas (FODA)', '¿Qué haces mejor que otros negocios parecidos?', 'Piensa en lo que ya tienes a favor: tu experiencia, tu receta o técnica, tu ubicación y tu trato al cliente.'],
        ['oportunidades', 'Oportunidades (FODA)', '¿Qué situaciones de tu entorno podrías aprovechar?', 'Mira hacia afuera: zonas sin este servicio, fechas de mucha venta, clientes que piden algo que nadie ofrece, las redes sociales.'],
        ['debilidades', 'Debilidades (FODA)', '¿Qué te falta o qué podrías mejorar hoy?', 'Reconocer lo que te falta es el primer paso para resolverlo: poco capital, falta de experiencia en ventas, un solo horno…'],
        ['amenazas', 'Amenazas (FODA)', '¿Qué riesgos del entorno podrían afectar tu negocio?', 'Piensa en lo que no controlas: alza de precios de los insumos, nuevos competidores, cambios en el bolsillo de tus clientes.']
    ] },
    { titulo: 'Operaciones', descripcion: 'Organiza tu trabajo', icono: 'fa-list-check', campos: [
        ['servicios_principales', 'Productos o servicios', '¿Qué ofrecerás?', 'Haz una lista de tus productos o servicios principales.'],
        ['proceso_estrella', 'Proceso principal', '¿Cómo elaboras o prestas tu producto o servicio principal?', 'Describe los pasos en orden.'],
        ['recursos_necesarios', 'Recursos necesarios', '¿Qué equipos, materiales y personas necesitas?', 'Incluye lo necesario para comenzar.']
    ] },
    { titulo: 'Marketing', descripcion: 'Conecta con tus clientes', icono: 'fa-bullhorn', campos: [
        ['canales_venta', 'Canales de venta', '¿Dónde y cómo venderás?', 'Puedes combinar un local, redes sociales y pedidos.'],
        ['estrategia_redes', 'Redes sociales', '¿Cómo darás a conocer tu negocio?', 'Piensa en contenido, frecuencia y público.'],
        ['contenido_semana', 'Contenido de la primera semana', '¿Qué publicarás en tus redes durante tu primera semana?', 'Escribe una idea por día. Ej.: Lunes: video del horneado; miércoles: promoción del día; viernes: testimonio de un cliente.'],
        ['campaña_lanzamiento', 'Lanzamiento', '¿Cómo atraerás a tus primeros clientes?', 'Considera promociones, alianzas y recomendaciones.']
    ] },
    { titulo: 'Finanzas', descripcion: 'Organiza tu inversión y estima tus costos', icono: 'fa-chart-line', campos: [
        ['inversion_inicial', 'Inversión inicial', '¿Qué necesitas comprar para empezar y cuánto cuesta?', 'Anota cada gasto con su monto aproximado.']
    ] }
];

const escapar = valor => String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const copiar = valor => JSON.parse(JSON.stringify(valor));
const finanzasVacias = () => ({ inversiones: [], precio: '', costo: '', fijos: '', gastosFijos: [], tienePrestamo: false, cuotaPrestamo: '' });
const dinero = centavos => `$${(centavos / 100).toFixed(2)}`;
const categoriasInversion = [
    { clave: 'equipos', titulo: 'Inversión en equipos', ejemplo: 'Hornos, herramientas o mobiliario.' },
    { clave: 'materia_prima', titulo: 'Inversión en materia prima', ejemplo: 'Ingredientes, materiales e insumos iniciales.' },
    { clave: 'marketing', titulo: 'Inversión en marketing', ejemplo: 'Publicidad, diseño o materiales de promoción.' }
];
const categoriaDe = item => categoriasInversion.some(categoria => categoria.clave === item.categoria) ? item.categoria : 'sin_clasificar';

function centavos(valor) {
    const texto = String(valor ?? '').trim().replace(',', '.');
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(texto)) return null;
    const [entero, decimal = ''] = texto.split('.');
    return Number(entero) * 100 + Number(decimal.padEnd(2, '0'));
}

export function calcularFinanzas(finanzas) {
    const inversiones = finanzas.inversiones || [];
    let total = 0;
    let incompletas = false;
    const categorias = Object.fromEntries([...categoriasInversion.map(c => c.clave), 'sin_clasificar']
        .map(clave => [clave, { total: 0, incompletas: false, elementos: 0 }]));
    inversiones.forEach(item => {
        if (!item.nombre.trim() && !item.cantidad.trim() && !item.costo.trim()) return;
        const categoria = categorias[categoriaDe(item)];
        categoria.elementos++;
        const cantidad = /^\d{1,5}$/.test(item.cantidad.trim()) ? Number(item.cantidad) : 0;
        const costo = centavos(item.costo);
        if (!item.nombre.trim() || !cantidad || costo === null) {
            incompletas = true;
            categoria.incompletas = true;
        } else {
            const monto = cantidad * costo;
            total += monto;
            categoria.total += monto;
        }
    });
    const precio = centavos(finanzas.precio);
    const costo = centavos(finanzas.costo);
    const gastos = finanzas.gastosFijos || [];
    const valorAnterior = String(finanzas.fijos || '').trim();
    let fijos = 0;
    let gastosValidos = gastos.length > 0 || valorAnterior !== '';
    if (valorAnterior) {
        const anterior = centavos(valorAnterior);
        if (anterior === null) gastosValidos = false;
        else fijos += anterior;
    }
    gastos.forEach(gasto => {
        const monto = centavos(gasto.monto);
        if (!gasto.nombre.trim() || monto === null) gastosValidos = false;
        else fijos += monto;
    });
    const cuota = finanzas.tienePrestamo ? centavos(finanzas.cuotaPrestamo) : 0;
    if (cuota === null) gastosValidos = false;
    else fijos += cuota;
    if (!gastosValidos) fijos = null;
    const contribucion = precio === null || costo === null ? null : precio - costo;
    const equilibrio = contribucion > 0 && fijos !== null ? Math.ceil(fijos / contribucion) : null;
    return { total, incompletas, categorias, precio, costo, fijos, cuota, contribucion, equilibrio };
}

function subtotalCategoria(categoria) {
    if (categoria.incompletas) return 'Subtotal pendiente: faltan datos o hay valores inválidos.';
    return `Subtotal: ${dinero(categoria.total)}`;
}

function resumenFinanzas(finanzas) {
    const r = calcularFinanzas(finanzas);
    const lineas = [];
    if (finanzas.inversiones.length) {
        const grupos = [...categoriasInversion, { clave: 'sin_clasificar', titulo: 'Inversión sin clasificar' }];
        grupos.forEach(grupo => {
            const categoria = r.categorias[grupo.clave];
            if (!categoria.elementos && grupo.clave === 'sin_clasificar') return;
            lineas.push(`${grupo.titulo}: ${subtotalCategoria(categoria)}`);
            finanzas.inversiones.filter(item => categoriaDe(item) === grupo.clave).forEach(item => {
                if (item.nombre.trim() || item.cantidad.trim() || item.costo.trim()) {
                    lineas.push(`  ${item.nombre.trim() || 'Sin nombre'}: cantidad ${item.cantidad || 'pendiente'}, costo unitario ${item.costo || 'pendiente'}`);
                }
            });
        });
        if (Object.values(r.categorias).some(categoria => categoria.elementos)) {
            lineas.push(r.incompletas ? 'Inversión: faltan datos o hay valores inválidos.' : `Inversión total: ${dinero(r.total)}`);
        }
    }
    const gastos = finanzas.gastosFijos || [];
    if (gastos.length || finanzas.fijos || finanzas.tienePrestamo) {
        lineas.push('Gastos fijos mensuales:');
        if (finanzas.fijos) lineas.push(`  Total anterior sin desglosar: ${centavos(finanzas.fijos) === null ? 'inválido' : dinero(centavos(finanzas.fijos))}`);
        gastos.forEach(gasto => lineas.push(`  ${gasto.nombre.trim() || 'Sin nombre'}: ${centavos(gasto.monto) === null ? 'pendiente o inválido' : dinero(centavos(gasto.monto))}`));
        if (finanzas.tienePrestamo) lineas.push(`  Cuota mensual del préstamo: ${r.cuota === null ? 'pendiente o inválida' : dinero(r.cuota)}`);
        lineas.push(`Total mensual para cubrir: ${r.fijos === null ? 'pendiente: registra o corrige los gastos y la cuota.' : dinero(r.fijos)}`);
    }
    if (finanzas.precio || finanzas.costo || gastos.length || finanzas.fijos || finanzas.tienePrestamo) {
        lineas.push(`Precio por unidad: ${r.precio === null ? 'pendiente o inválido' : dinero(r.precio)}; costo variable por unidad: ${r.costo === null ? 'pendiente o inválido' : dinero(r.costo)}.`);
        if (r.contribucion !== null) lineas.push(`Contribución por unidad: ${dinero(r.contribucion)}.`);
        if (r.equilibrio !== null) lineas.push(`Punto de equilibrio estimado: ${r.equilibrio} unidades al mes.`);
        else if (r.contribucion !== null && r.contribucion <= 0) lineas.push('El precio debe superar el costo variable para alcanzar el equilibrio.');
        else if (r.fijos === null) lineas.push('Punto de equilibrio pendiente: registra o corrige los gastos mensuales y la cuota si corresponde.');
    }
    return lineas.join('\n');
}

export function progreso(datos) {
    const total = etapas.reduce((suma, etapa) => suma + etapa.campos.length, 0);
    const completados = etapas.reduce((suma, etapa, indice) => suma + etapa.campos.filter(([clave]) => String(datos[indice + 1]?.[clave]?.answer || '').trim()).length, 0);
    return { total, completados, porcentaje: Math.round(completados / total * 100) };
}

export function orientacionEtapa(datos, indice) {
    const etapa = etapas[indice];
    const pendiente = etapa.campos.find(([clave]) => !String(datos[indice + 1]?.[clave]?.answer || '').trim());
    if (pendiente) return `Puedes continuar con ${pendiente[1]}: ${pendiente[3]}`;
    return 'Ya escribiste todas las respuestas de esta etapa. Revísalas y guarda tus cambios cuando estés listo.';
}

export function orientacionFinanzas(finanzas) {
    const sugerencias = [];
    const inversiones = finanzas.inversiones || [];
    const gastos = finanzas.gastosFijos || [];
    const calculo = calcularFinanzas(finanzas);
    if (!inversiones.length) {
        sugerencias.push('Si necesitas inversión inicial, agrega equipos, materia prima o marketing en sus categorías.');
    } else {
        if (inversiones.some(item => !item.nombre.trim() || !/^\d{1,5}$/.test(item.cantidad.trim()) || Number(item.cantidad) === 0 || centavos(item.costo) === null)) {
            sugerencias.push('Completa o elimina los elementos de inversión que tengan datos incompletos o inválidos.');
        }
        if (inversiones.some(item => categoriaDe(item) === 'sin_clasificar')) {
            sugerencias.push('Asigna una categoría a los elementos de inversión anteriores sin clasificar.');
        }
    }
    if (!gastos.length && !String(finanzas.fijos || '').trim()) {
        sugerencias.push('Registra tus gastos fijos mensuales; si no tienes, agrega un gasto con monto 0.');
    } else if (gastos.some(item => !item.nombre.trim() || centavos(item.monto) === null) ||
        (String(finanzas.fijos || '').trim() && centavos(finanzas.fijos) === null)) {
        sugerencias.push('Completa o corrige el nombre y el monto de tus gastos fijos mensuales.');
    }
    if (finanzas.tienePrestamo && calculo.cuota === null) {
        sugerencias.push('Ingresa una cuota mensual válida para incluir el préstamo en el cálculo.');
    }
    if (calculo.precio === null || calculo.costo === null) {
        sugerencias.push('Ingresa un precio de venta y un costo variable válidos por unidad.');
    } else if (calculo.contribucion <= 0) {
        sugerencias.push('Revisa el precio y el costo: el precio debe superar el costo variable para cubrir los gastos fijos.');
    }
    if (!sugerencias.length) {
        sugerencias.push('Revisa que las cifras y los gastos incluidos reflejen tu negocio; el cálculo es una estimación.');
    }
    return sugerencias;
}

export function textoPlan(datos, finanzas, cambiosSinGuardar) {
    const lineas = [
        'MI PLAN DE EMPRENDIMIENTO - CHARLOTTE',
        cambiosSinGuardar
            ? 'Esta copia incluye cambios que aún no se han guardado en la nube.'
            : 'Copia de las respuestas disponibles al momento de la descarga.',
        ''
    ];
    etapas.forEach((etapa, indice) => {
        lineas.push(`${indice + 1}. ${etapa.titulo.toUpperCase()}`);
        etapa.campos.forEach(([clave, titulo]) => {
            const respuesta = datos[indice + 1]?.[clave]?.answer;
            lineas.push(`${titulo}:`, typeof respuesta === 'string' && respuesta.trim() ? respuesta : 'Pendiente', '');
        });
        if (indice === 4) {
            const resumen = resumenFinanzas(finanzas);
            if (resumen) {
                lineas.push('Estimación financiera:', resumen, '',
                    'El equilibrio es una estimación para un solo producto o servicio, sin impuestos ni costos no incluidos. No suma la inversión inicial a los gastos mensuales; la cuota del préstamo se ingresa manualmente.', '');
            }
        }
    });
    return lineas.join('\r\n');
}

export function init(db, auth, observarAutenticacion, actualizarUsuario, enviarVerificacion) {
    const root = document.getElementById('estudioProyecto');
    let datos = {};
    let guardados = {};
    let etapaActual = 0;
    let preguntaActual = 0;
    let cargado = false;
    let cargando = false;
    let guardando = false;
    let borradorGuardado = false;
    let usuario;
    let claveBorrador;
    let borradorPendiente = null;
    let necesitaVerificacion = false;
    let estado = 'Cargando tu proyecto...';
    let error = '';
    let uidProyecto = null;
    let accesoBloqueado = false;
    let versionAutenticacion = 0;
    let identidadObservada;
    let comentarioRevision = '';
    let estadoComentario = 'Consulta aquí los comentarios de tu revisión.';
    let cargandoComentario = false;
    const puntajes = {};
    let chat = [];
    let claveChat;
    let copilotoAbierto = false;
    let pensandoIA = null;
    let tonoIA = 'sencillo';
    let mensajeChat = '';
    let escuchando = false;
    let reconocimiento = null;
    let vistaPlanAbierta = false;
    let planAbierto = false;
    let generandoPlan = false;
    let cancelarPlan = false;
    const planIA = { secciones: {}, estado: {}, generadoEn: '', huella: '', guardado: '', error: '', editando: null, textoEdicion: '' };

    function emailSesion() {
        try {
            const sesion = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
            return typeof sesion?.email === 'string' ? sesion.email.trim().toLowerCase() : '';
        } catch (e) {
            console.error('No se pudo leer la sesión del portal:', e);
            return '';
        }
    }

    function bloquearAcceso() {
        accesoBloqueado = true;
        const aviso = borradorGuardado
            ? 'El borrador permanece en este dispositivo.'
            : 'Si tenías cambios sin guardar, mantenemos esta página abierta para intentar recuperarlos.';
        root.innerHTML = `<div class="estudio-notice" role="alert"><p>La sesión cambió. Para proteger tu proyecto, vuelve a iniciar sesión con la misma cuenta y selecciona Reintentar. ${aviso}</p><button type="button" class="estudio-btn estudio-btn-primary" data-accion="reintentar">Reintentar</button></div>`;
    }

    async function cargarComentario() {
        if (cargandoComentario || accesoBloqueado) return;
        cargandoComentario = true;
        estadoComentario = 'Cargando comentarios...';
        render();
        const version = versionAutenticacion;
        try {
            await autenticarProyecto();
            if (version !== versionAutenticacion || accesoBloqueado ||
                emailSesion() !== usuario.email.trim().toLowerCase()) {
                bloquearAcceso();
                return;
            }
            const resultado = await getDoc(doc(db, 'project_feedback', usuario.email));
            if (version !== versionAutenticacion || accesoBloqueado ||
                emailSesion() !== usuario.email.trim().toLowerCase()) {
                bloquearAcceso();
                return;
            }
            const comentario = resultado.exists() ? resultado.data().feedback : '';
            if (comentario && typeof comentario !== 'string') throw new Error('Comentario con formato inválido.');
            comentarioRevision = comentario || '';
            estadoComentario = comentarioRevision ? '' : 'Todavía no hay comentarios de revisión.';
        } catch (e) {
            console.error('No se pudieron cargar los comentarios de revisión:', e);
            if (e.code === 'proyecto/email-no-verificado' || e.message?.startsWith('Tu sesión de Firebase') ||
                e.message?.startsWith('La cuenta de Firebase')) {
                bloquearAcceso();
                return;
            }
            comentarioRevision = '';
            estadoComentario = 'No se pudieron cargar los comentarios. Comprueba tu conexión e inténtalo nuevamente.';
        } finally {
            cargandoComentario = false;
            render();
        }
    }

    observarAutenticacion(auth, firebaseUser => {
        const identidad = firebaseUser ? `${firebaseUser.uid}|${firebaseUser.email}|${firebaseUser.emailVerified}` : '';
        if (identidadObservada !== undefined && identidadObservada !== identidad) versionAutenticacion++;
        identidadObservada = identidad;
        if (uidProyecto && (!firebaseUser || firebaseUser.uid !== uidProyecto ||
            !firebaseUser.emailVerified || firebaseUser.email?.trim().toLowerCase() !== usuario.email.trim().toLowerCase() ||
            emailSesion() !== usuario.email.trim().toLowerCase())) {
            bloquearAcceso();
        }
    }, e => {
        console.error('No se pudo observar la sesión de Firebase:', e);
        versionAutenticacion++;
        if (uidProyecto) bloquearAcceso();
    });

    function usuarioAutenticado() {
        return new Promise((resolve, reject) => {
            const cancelar = observarAutenticacion(auth, firebaseUser => {
                cancelar();
                if (!firebaseUser?.email || !firebaseUser.uid) {
                    reject(new Error('Tu sesión de Firebase no está activa. Cierra sesión e inicia sesión de nuevo para acceder a tu proyecto.'));
                } else if (firebaseUser.email.trim().toLowerCase() !== usuario.email.trim().toLowerCase() ||
                    emailSesion() !== usuario.email.trim().toLowerCase() ||
                    (uidProyecto && firebaseUser.uid !== uidProyecto)) {
                    reject(new Error('La cuenta de Firebase no coincide con la sesión del portal. Cierra sesión e inicia sesión de nuevo.'));
                } else {
                    resolve(firebaseUser);
                }
            }, reject);
        });
    }

    async function autenticarProyecto() {
        const firebaseUser = await usuarioAutenticado();
        if (!firebaseUser.emailVerified) {
            await actualizarUsuario(firebaseUser);
            if (!firebaseUser.emailVerified) {
                const error = new Error('Verifica tu correo antes de acceder a tu proyecto. Envía el enlace, confirma tu correo y vuelve a intentarlo.');
                error.code = 'proyecto/email-no-verificado';
                throw error;
            }
            await firebaseUser.getIdToken(true);
        }
        return firebaseUser;
    }

    async function solicitarVerificacion(boton) {
        boton.disabled = true;
        try {
            const firebaseUser = await usuarioAutenticado();
            await enviarVerificacion(firebaseUser);
            const mensaje = 'Enviamos un enlace de verificación a tu correo. Revisa también la carpeta de correo no deseado; después vuelve y selecciona Reintentar.';
            const estadoVerificacion = root.querySelector('[data-verificacion-estado]');
            if (estadoVerificacion) estadoVerificacion.textContent = mensaje;
            else {
                estado = mensaje;
                error = '';
                actualizarEstado();
            }
        } catch (e) {
            console.error('No se pudo enviar la verificación de correo:', e);
            const mensaje = 'No se pudo enviar el enlace de verificación. Comprueba tu conexión e inténtalo nuevamente.';
            const estadoVerificacion = root.querySelector('[data-verificacion-estado]');
            if (estadoVerificacion) estadoVerificacion.textContent = mensaje;
            else {
                error = mensaje;
                actualizarEstado();
            }
        } finally {
            boton.disabled = false;
        }
    }

    function finanzasActuales() {
        return datos[5]?.plan_financiero?.valores || finanzasVacias();
    }

    function cambiosPendientes() {
        return etapas.some((etapa, indice) => etapa.campos.some(([clave]) =>
            (datos[indice + 1]?.[clave]?.answer || '') !== (guardados[indice + 1]?.[clave]?.answer || ''))) ||
            JSON.stringify(finanzasActuales()) !== JSON.stringify(guardados[5]?.plan_financiero?.valores || finanzasVacias());
    }

    function actualizarOrientacion() {
        const etapa = root.querySelector('[data-orientacion-etapa]');
        if (etapa) etapa.textContent = orientacionEtapa(datos, etapaActual);
        const finanzas = root.querySelector('[data-orientacion-finanzas]');
        if (finanzas) finanzas.innerHTML = orientacionFinanzas(finanzasActuales()).map(texto => `<li>${escapar(texto)}</li>`).join('');
    }

    function renderFinanzas() {
        const finanzas = finanzasActuales();
        const deshabilitado = borradorPendiente ? 'disabled' : '';
        const calculo = calcularFinanzas(finanzas);
        const gastos = finanzas.gastosFijos || [];
        const grupos = [...categoriasInversion];
        if (finanzas.inversiones.some(item => categoriaDe(item) === 'sin_clasificar')) {
            grupos.push({ clave: 'sin_clasificar', titulo: 'Elementos anteriores sin clasificar', ejemplo: 'Selecciona la categoría de cada elemento anterior.' });
        }
        const inversiones = grupos.map(grupo => {
            const elementos = finanzas.inversiones.map((item, indice) => {
                if (categoriaDe(item) !== grupo.clave) return '';
                return `<div class="estudio-inversion">
                    <label>Elemento ${indice + 1}<input data-finanza="nombre" data-indice="${indice}" value="${escapar(item.nombre)}" ${deshabilitado}></label>
                    <label>Cantidad<input data-finanza="cantidad" data-indice="${indice}" inputmode="numeric" value="${escapar(item.cantidad)}" ${deshabilitado}></label>
                    <label>Costo por unidad ($)<input data-finanza="costo" data-indice="${indice}" inputmode="decimal" value="${escapar(item.costo)}" ${deshabilitado}></label>
                    <label>Categoría del elemento ${indice + 1}<select data-categoria-indice="${indice}" ${deshabilitado}>
                    ${grupo.clave === 'sin_clasificar' ? '<option value="" selected>Sin clasificar</option>' : ''}
                    ${categoriasInversion.map(categoria => `<option value="${categoria.clave}" ${grupo.clave === categoria.clave ? 'selected' : ''}>${categoria.titulo}</option>`).join('')}</select></label>
                    <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="quitar-inversion" data-indice="${indice}" ${deshabilitado}>Quitar elemento ${indice + 1}</button></div>`;
            }).join('');
            return `<section class="estudio-inversion-grupo"><h5>${escapar(grupo.titulo)}</h5><p>${escapar(grupo.ejemplo)}</p>
                ${elementos}<p class="estudio-subtotal" data-subtotal="${grupo.clave}">${escapar(subtotalCategoria(calculo.categorias[grupo.clave]))}</p>
                ${grupo.clave !== 'sin_clasificar' ? `<button type="button" class="estudio-btn estudio-btn-secondary" data-accion="agregar-inversion" data-categoria="${grupo.clave}" ${deshabilitado || finanzas.inversiones.length >= 50 ? 'disabled' : ''}>Agregar a ${escapar(grupo.titulo.toLowerCase())}</button>` : ''}</section>`;
        }).join('');
        return `<section class="estudio-finanzas"><h4>Inversión inicial detallada</h4>
            <p>Registra hasta 50 elementos entre las tres categorías. Usa cantidades enteras de hasta 5 dígitos y montos de hasta 7 dígitos con dos decimales. La descripción anterior es informativa y no se suma automáticamente.</p>
            ${inversiones}
            <div class="estudio-orientacion"><h4>Qué revisar en tus finanzas</h4><ul data-orientacion-finanzas>${orientacionFinanzas(finanzas).map(texto => `<li>${escapar(texto)}</li>`).join('')}</ul></div>
            <h4>Gastos fijos mensuales</h4>
            <p>Agrega arriendo, servicios básicos, sueldos y otros gastos mensuales. Si no tienes gastos, registra uno con monto 0. No incluyas aquí la cuota del préstamo para evitar contarla dos veces.</p>
            ${finanzas.fijos ? `<div class="estudio-inversion-grupo"><label>Total anterior sin desglosar ($)<input data-finanza="fijos" inputmode="decimal" value="${escapar(finanzas.fijos)}" ${deshabilitado}></label><p>Este importe se suma a la lista. Si lo desglosas, borra este valor para no duplicarlo.</p></div>` : ''}
            ${gastos.map((gasto, indice) => `<div class="estudio-inversion">
                <label>Gasto fijo ${indice + 1}<input data-gasto="nombre" data-indice="${indice}" value="${escapar(gasto.nombre)}" placeholder="Ej. arriendo" ${deshabilitado}></label>
                <label>Monto mensual ($)<input data-gasto="monto" data-indice="${indice}" inputmode="decimal" value="${escapar(gasto.monto)}" ${deshabilitado}></label>
                <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="quitar-gasto" data-indice="${indice}" ${deshabilitado}>Quitar gasto ${indice + 1}</button></div>`).join('')}
            <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="agregar-gasto" ${deshabilitado || gastos.length >= 50 ? 'disabled' : ''}>Agregar gasto fijo</button>
            <div class="estudio-prestamo"><label class="estudio-prestamo-opcion"><input type="checkbox" data-prestamo ${finanzas.tienePrestamo ? 'checked' : ''} ${deshabilitado}> Mi negocio tiene un préstamo con cuota mensual</label>
            ${finanzas.tienePrestamo ? `<label>Cuota mensual del préstamo ($)<input data-finanza="cuotaPrestamo" inputmode="decimal" value="${escapar(finanzas.cuotaPrestamo || '')}" ${deshabilitado}></label><p>Ingresa la cuota que te indicó la entidad financiera. No calculamos intereses ni el préstamo.</p>` : ''}</div>
            <h4>Equilibrio mensual estimado</h4><p>Para un solo producto o servicio: ingresa el precio y costo variable por unidad. Dividimos el total mensual, incluida la cuota si corresponde, entre la contribución por unidad y redondeamos hacia arriba.</p>
            <div class="estudio-finanzas-grid">${[['precio', 'Precio de venta por unidad ($)'], ['costo', 'Costo variable por unidad ($)']].map(([clave, titulo]) =>
                `<label>${titulo}<input data-finanza="${clave}" inputmode="decimal" value="${escapar(finanzas[clave])}" ${deshabilitado}></label>`).join('')}</div>
            <p class="estudio-finanzas-resultado" data-finanzas-resultado>${escapar(resumenFinanzas(finanzas) || 'Agrega datos para ver la estimación.').replace(/\n/g, '<br>')}</p>
            <p>Es una estimación para un solo producto, sin impuestos ni otros costos no incluidos. No suma la inversión inicial a los costos mensuales. Estos datos complementarios no modifican el progreso de las 15 respuestas.</p></section>`;
    }

    function guardarBorrador() {
        try {
            localStorage.setItem(claveBorrador, JSON.stringify({ datos, fecha: new Date().toISOString() }));
            borradorGuardado = true;
        } catch (e) {
            borradorGuardado = false;
            console.error('No se pudo guardar el borrador local:', e);
            error = 'No se pudo guardar el borrador en este dispositivo. Guarda los cambios antes de salir.';
        }
    }

    function actualizarEstado() {
        const estadoEl = root.querySelector('[data-estado]');
        if (estadoEl) estadoEl.textContent = error || estado;
    }

    function primerNombre() {
        const nombreCompleto = String(usuario?.displayName || usuario?.name || '').trim();
        return nombreCompleto.split(/\s+/)[0].slice(0, 30);
    }

    function vistaCopilot() {
        const [, titulo] = etapas[etapaActual].campos[preguntaActual];
        return {
            abierto: copilotoAbierto, mensajes: chat, pensando: pensandoIA, tono: tonoIA, borrador: mensajeChat,
            contexto: { etapa: etapas[etapaActual].titulo, titulo },
            mostrarFinanzas: etapaActual === 4,
            puedeDictar: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
            escuchando, deshabilitado: Boolean(borradorPendiente), nombre: primerNombre()
        };
    }

    function ajustarChat(enfocar) {
        const registro = root.querySelector('[data-chat]');
        if (registro) {
            const mensajes = registro.querySelectorAll?.('.copilot-msg');
            const ultimo = mensajes?.[mensajes.length - 1];
            const larga = ultimo?.classList?.contains('copilot-msg-ia') && ultimo.offsetHeight > registro.clientHeight * 0.6;
            registro.scrollTop = larga ? Math.max(0, ultimo.offsetTop - 8) : registro.scrollHeight;
        }
        if (enfocar) root.querySelector('[data-chat-input]')?.focus?.();
    }

    // Actualiza solo el panel de Charlotte para no interrumpir lo que el estudiante escribe en su respuesta.
    function actualizarCopiloto() {
        const panel = root.querySelector('[data-copilot]');
        if (!panel?.isConnected) {
            render();
            return;
        }
        const reenfocar = Boolean(document.activeElement?.matches?.('[data-chat-input]'));
        panel.outerHTML = renderCopilot(vistaCopilot());
        ajustarChat(reenfocar);
    }

    function guardarChat() {
        if (!claveChat) return;
        try {
            if (chat.length) localStorage.setItem(claveChat, JSON.stringify(chat.slice(-30)));
            else localStorage.removeItem(claveChat);
        } catch (e) {
            console.error('No se pudo guardar la conversación en este dispositivo:', e);
        }
    }

    const listaTextos = (valor, cantidad, maximo) => (Array.isArray(valor) ? valor : [])
        .filter(item => typeof item === 'string' && item.trim()).map(item => item.slice(0, maximo)).slice(0, cantidad);

    function sanearMensaje(origen) {
        if (!origen || typeof origen !== 'object') return null;
        const rol = origen.rol === 'user' ? 'user' : 'ia';
        const mensaje = { rol, texto: typeof origen.texto === 'string' ? origen.texto.slice(0, 1600) : '' };
        if (rol === 'ia') {
            Object.assign(mensaje, {
                mejoras: listaTextos(origen.mejoras, 3, 600), preguntas: listaTextos(origen.preguntas, 3, 300),
                siguientes: (Array.isArray(origen.siguientes) ? origen.siguientes : [])
                    .filter(id => accionesCopiloto.some(accion => accion.id === id)).slice(0, 3),
                error: origen.error === true, evaluacion: null
            });
            const e = origen.evaluacion;
            if (e && Number.isInteger(e.puntaje) && e.puntaje >= 1 && e.puntaje <= 5) {
                mensaje.evaluacion = { puntaje: e.puntaje, fortalezas: listaTextos(e.fortalezas, 4, 220), mejorar: listaTextos(e.mejorar, 4, 220),
                    siguiente: typeof e.siguiente === 'string' ? e.siguiente.slice(0, 300) : '' };
            }
            const ref = origen.ref;
            if (ref && Number.isInteger(ref.etapa) && etapas[ref.etapa]?.campos.some(([clave]) => clave === ref.clave)) {
                mensaje.ref = { etapa: ref.etapa, clave: ref.clave };
            }
        }
        return mensaje.texto || mensaje.mejoras?.length || mensaje.preguntas?.length || mensaje.evaluacion ? mensaje : null;
    }

    function cargarChat() {
        try {
            const guardado = JSON.parse(localStorage.getItem(claveChat) || '[]');
            return Array.isArray(guardado) ? guardado.slice(-30).map(sanearMensaje).filter(Boolean) : [];
        } catch (e) {
            console.error('No se pudo leer la conversación guardada:', e);
            return [];
        }
    }

    function contextoSiguientes() {
        const [clave] = etapas[etapaActual].campos[preguntaActual];
        return {
            tieneRespuesta: Boolean(String(datos[etapaActual + 1]?.[clave]?.answer || '').trim()),
            etapaConRespuestas: resumenPlan(datos, etapas, etapaActual).some(item => item.respuesta),
            planConRespuestas: resumenPlan(datos, etapas).some(item => item.respuesta),
            enFinanzas: etapaActual === 4
        };
    }

    function respuestaLocal(texto, siguientes = []) {
        chat.push({ rol: 'ia', texto, mejoras: [], preguntas: [], siguientes, evaluacion: null });
        guardarChat();
        actualizarCopiloto();
    }

    async function consultarCopiloto(accion, mensajeUsuario = '') {
        if (pensandoIA || accesoBloqueado || borradorPendiente) return;
        const etapa = etapas[etapaActual];
        const [clave, titulo, pregunta] = etapa.campos[preguntaActual];
        const respuesta = String(datos[etapaActual + 1]?.[clave]?.answer || '').trim();
        const plan = resumenPlan(datos, etapas, accion === 'revisar_etapa' ? etapaActual : undefined);
        const finanzas = resumenFinanzas(finanzasActuales());
        chat.push({ rol: 'user', texto: mensajeUsuario || accionesCopiloto.find(item => item.id === accion)?.titulo || '' });
        if (accion === 'mejorar' && !respuesta) {
            respuestaLocal('Primero escribe una idea en esta pregunta, aunque sea corta, y la mejoramos juntos. Si no sabes cómo empezar, puedo darte ideas o hacerte preguntas.', ['ideas', 'preguntas']);
            return;
        }
        if ((accion === 'revisar_etapa' || accion === 'revisar_plan') && !plan.some(item => item.respuesta)) {
            respuestaLocal('Todavía no hay respuestas para revisar. Responde al menos una pregunta y vuelvo a ayudarte.', ['ideas']);
            return;
        }
        if (accion === 'finanzas' && !finanzas) {
            respuestaLocal('Aún no hay datos financieros. Agrega tu inversión, gastos fijos y precio más abajo en esta etapa y te explico qué significan.', ['ideas']);
            return;
        }
        pensandoIA = accion;
        actualizarCopiloto();
        const version = versionAutenticacion;
        try {
            const firebaseUser = await autenticarProyecto();
            const token = await firebaseUser.getIdToken();
            const historial = chat.slice(0, -1).filter(item => !item.error && item.texto).slice(-6)
                .map(item => ({ rol: item.rol === 'user' ? 'user' : 'ia', texto: item.texto }));
            const respuestaHttp = await fetch('/.netlify/functions/proyecto-guia', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    accion, tono: tonoIA, etapa: etapa.titulo, campo: titulo, pregunta, respuesta, mensaje: mensajeUsuario,
                    nombreNegocio: datos[1]?.nombre_negocio?.answer || '', programa: usuario.programa || usuario.program || '',
                    plan, finanzas, historial
                })
            });
            const resultado = await respuestaHttp.json().catch(() => ({}));
            if (version !== versionAutenticacion || accesoBloqueado || emailSesion() !== usuario.email.trim().toLowerCase()) {
                bloquearAcceso();
                return;
            }
            if (!respuestaHttp.ok || !resultado.ok) throw new Error(resultado.error || 'No se pudo obtener ayuda en este momento.');
            const mensaje = sanearMensaje({ ...resultado, rol: 'ia', texto: resultado.mensaje, ref: { etapa: etapaActual, clave }, siguientes: siguientesAcciones(accion, contextoSiguientes()) });
            if (!mensaje) throw new Error('No se pudo obtener ayuda en este momento.');
            chat.push(mensaje);
            if (accion === 'revisar_etapa' && mensaje.evaluacion) puntajes[etapaActual] = mensaje.evaluacion.puntaje;
        } catch (e) {
            console.error('No se pudo obtener ayuda de Charlotte:', e);
            if (e.code === 'proyecto/email-no-verificado' || e.message?.startsWith('Tu sesión de Firebase') ||
                e.message?.startsWith('La cuenta de Firebase')) {
                bloquearAcceso();
                return;
            }
            const claro = typeof e.message === 'string' && e.message.length < 160 && /[a-záéíóú]/i.test(e.message) && !/fetch|network|token|json/i.test(e.message);
            chat.push({ rol: 'ia', error: true, texto: claro ? e.message : 'No se pudo obtener ayuda en este momento. Puedes continuar y volver a intentarlo.',
                mejoras: [], preguntas: [], siguientes: [], evaluacion: null });
        } finally {
            pensandoIA = null;
        }
        guardarChat();
        if (accesoBloqueado) return;
        if (accion === 'revisar_etapa') render();
        else actualizarCopiloto();
    }

    function enviarChat() {
        const texto = mensajeChat.trim();
        if (!texto || pensandoIA) return;
        mensajeChat = '';
        consultarCopiloto('chat', texto);
    }

    function dictar() {
        const Reconocimiento = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Reconocimiento) return;
        if (escuchando) {
            reconocimiento?.stop();
            return;
        }
        reconocimiento = new Reconocimiento();
        reconocimiento.lang = 'es-419';
        reconocimiento.interimResults = false;
        reconocimiento.onresult = evento => {
            const dicho = evento.results?.[0]?.[0]?.transcript;
            if (typeof dicho === 'string') mensajeChat = `${mensajeChat} ${dicho}`.trim().slice(0, 600);
        };
        reconocimiento.onend = reconocimiento.onerror = () => {
            escuchando = false;
            actualizarCopiloto();
        };
        escuchando = true;
        try { reconocimiento.start(); } catch (e) {
            console.error('No se pudo iniciar el dictado:', e);
            escuchando = false;
        }
        actualizarCopiloto();
    }

    function nombreNegocioPlan() {
        return String(datos[1]?.nombre_negocio?.answer || '').trim();
    }

    // Cifras exactas calculadas en el navegador; la IA solo las interpreta.
    function datosFinancierosPlan() {
        const f = finanzasActuales();
        const r = calcularFinanzas(f);
        const vacio = item => !item.nombre.trim() && !item.cantidad.trim() && !item.costo.trim();
        const hayInversion = f.inversiones.some(item => !vacio(item));
        const gastos = (f.gastosFijos || []).filter(gasto => gasto.nombre.trim() || gasto.monto.trim());
        const anterior = String(f.fijos || '').trim();
        const grupos = [...categoriasInversion, { clave: 'sin_clasificar', titulo: 'Inversión sin clasificar' }];
        return {
            hayDatos: hayInversion || gastos.length > 0 || Boolean(anterior) || f.tienePrestamo || Boolean(f.precio) || Boolean(f.costo),
            categorias: grupos.map(grupo => ({
                titulo: grupo.titulo,
                subtotal: r.categorias[grupo.clave].incompletas ? null : dinero(r.categorias[grupo.clave].total),
                items: f.inversiones.filter(item => !vacio(item) && categoriaDe(item) === grupo.clave).map(item => {
                    const cantidad = /^\d{1,5}$/.test(item.cantidad.trim()) ? Number(item.cantidad) : 0;
                    const costo = centavos(item.costo);
                    return { nombre: item.nombre.trim(), cantidad: item.cantidad.trim() || '—', costo: costo === null ? 'Pendiente' : dinero(costo),
                        subtotal: cantidad && costo !== null ? dinero(cantidad * costo) : 'Pendiente' };
                })
            })),
            total: hayInversion && !r.incompletas ? dinero(r.total) : null,
            gastos: gastos.map(gasto => ({ nombre: gasto.nombre.trim(), monto: centavos(gasto.monto) === null ? 'Pendiente' : dinero(centavos(gasto.monto)) })),
            gastoAnterior: anterior ? (centavos(anterior) === null ? 'Inválido' : dinero(centavos(anterior))) : '',
            cuota: f.tienePrestamo && r.cuota !== null ? dinero(r.cuota) : '',
            fijos: r.fijos === null ? null : dinero(r.fijos),
            margen: r.contribucion === null ? null : dinero(r.contribucion),
            equilibrio: r.equilibrio === null ? null : `${r.equilibrio} unidades al mes`
        };
    }

    function huellaActual() {
        return huellaTexto(JSON.stringify([resumenPlan(datos, etapas), resumenFinanzas(finanzasActuales())]));
    }

    const planCompleto = () => seccionesPlan.every(seccion => planIA.secciones[seccion.id]);

    function documentoPlan(paraWord) {
        return construirDocumentoPlan({
            negocio: nombreNegocioPlan(), eslogan: String(datos[1]?.eslogan?.answer || '').trim(),
            estudiante: usuario?.displayName || usuario?.name || '', programa: usuario?.programa || '',
            fecha: new Date().toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' }),
            secciones: planIA.secciones, finanzas: datosFinancierosPlan(), paraWord
        });
    }

    function vistaPlan() {
        const listos = seccionesPlan.filter(seccion => planIA.secciones[seccion.id]).length;
        return {
            generando: generandoPlan, estados: planIA.estado, secciones: planIA.secciones, listos, error: planIA.error,
            obsoleto: Boolean(planIA.huella) && planIA.huella !== huellaActual(), guardado: planIA.guardado,
            editando: planIA.editando, textoEdicion: planIA.textoEdicion, negocio: nombreNegocioPlan(),
            documento: listos && !planIA.editando ? documentoPlan(false) : ''
        };
    }

    function bloquearScrollPagina(bloquear) {
        if (document.body?.style) document.body.style.overflow = bloquear ? 'hidden' : '';
    }

    function actualizarPlan() {
        if (!planAbierto) return;
        const panel = root.querySelector('[data-plan-studio]');
        if (!panel?.isConnected) {
            render();
            return;
        }
        panel.outerHTML = renderEstudioPlan(vistaPlan());
    }

    function tarjetaPlan() {
        const hay = seccionesPlan.some(seccion => planIA.secciones[seccion.id]);
        const completo = planCompleto();
        const obsoleto = completo && planIA.huella && planIA.huella !== huellaActual();
        const detalle = completo
            ? `Plan elaborado${planIA.generadoEn ? ` el ${new Date(planIA.generadoEn).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}` : ''}${obsoleto ? '. Tus respuestas cambiaron: conviene actualizarlo.' : '.'}`
            : 'Se enviarán tus respuestas y cifras a IA (OpenRouter) para redactarlo. Tarda cerca de un minuto.';
        return `<div class="plan-tarjeta"><div><strong><i class="fas fa-wand-magic-sparkles" aria-hidden="true"></i> Plan de negocio profesional con Charlotte</strong>
            <p>Convierte tus respuestas en un documento completo: portada, resumen ejecutivo, mercado, operaciones, marketing, finanzas con tablas y plan de acción de 90 días. Listo para imprimir (PDF) o abrir en Word.</p><small>${escapar(detalle)}</small></div>
            <button type="button" class="estudio-btn estudio-btn-primary" data-accion="plan-abrir">${completo ? 'Abrir mi plan' : hay ? 'Continuar mi plan' : 'Elaborar mi plan'}</button></div>`;
    }

    function restaurarPlan(guardado) {
        if (!guardado || typeof guardado !== 'object' || !guardado.secciones || typeof guardado.secciones !== 'object') return;
        planIA.secciones = {};
        planIA.estado = {};
        for (const seccion of seccionesPlan) {
            const texto = guardado.secciones[seccion.id];
            if (typeof texto === 'string' && texto.trim()) {
                planIA.secciones[seccion.id] = texto.slice(0, 6000);
                planIA.estado[seccion.id] = 'listo';
            }
        }
        planIA.generadoEn = typeof guardado.generadoEn === 'string' ? guardado.generadoEn.slice(0, 40) : '';
        planIA.huella = typeof guardado.huella === 'string' ? guardado.huella.slice(0, 20) : '';
        planIA.guardado = 'guardado';
    }

    async function guardarPlan() {
        if (!planCompleto()) return;
        const version = versionAutenticacion;
        planIA.guardado = 'guardando';
        actualizarPlan();
        try {
            await autenticarProyecto();
            if (version !== versionAutenticacion || accesoBloqueado) return;
            await setDoc(doc(db, 'projects', usuario.email), {
                plan_ia: { version: 1, generadoEn: planIA.generadoEn, huella: planIA.huella, secciones: { ...planIA.secciones } }
            }, { merge: true });
            planIA.guardado = 'guardado';
        } catch (e) {
            console.error('No se pudo guardar el plan en el proyecto:', e);
            planIA.guardado = 'error';
        }
        actualizarPlan();
    }

    async function pedirSeccionPlan(id, token, version) {
        const respuesta = await fetch('/.netlify/functions/proyecto-guia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
                accion: 'plan_seccion', seccion: id, tono: 'profesional', programa: usuario.programa || usuario.program || '',
                nombreNegocio: nombreNegocioPlan(), plan: resumenPlan(datos, etapas), finanzas: resumenFinanzas(finanzasActuales())
            })
        });
        const resultado = await respuesta.json().catch(() => ({}));
        if (version !== versionAutenticacion || accesoBloqueado || emailSesion() !== usuario.email.trim().toLowerCase()) {
            throw Object.assign(new Error('La sesión cambió.'), { sesion: true, fatal: true });
        }
        if (!respuesta.ok || !resultado.ok || typeof resultado.mensaje !== 'string' || !resultado.mensaje.trim()) {
            throw Object.assign(new Error(resultado.error || 'No se pudo elaborar este capítulo.'), { fatal: [400, 401, 403, 429, 503].includes(respuesta.status) });
        }
        return resultado.mensaje.slice(0, 6000);
    }

    async function generarPlan(ids) {
        if (generandoPlan || accesoBloqueado || borradorPendiente) return;
        if (resumenPlan(datos, etapas).filter(item => item.respuesta).length < 3) {
            planIA.error = 'Responde al menos tres preguntas de tu proyecto para que Charlotte pueda elaborar el plan.';
            actualizarPlan();
            return;
        }
        generandoPlan = true;
        cancelarPlan = false;
        planIA.error = '';
        planIA.editando = null;
        ids.forEach(id => { planIA.estado[id] = 'pendiente'; });
        actualizarPlan();
        const version = versionAutenticacion;
        let sesionCambiada = false;
        try {
            const firebaseUser = await autenticarProyecto();
            const token = await firebaseUser.getIdToken();
            const cola = [...ids];
            let detener = false;
            const trabajador = async () => {
                while (cola.length && !detener && !cancelarPlan) {
                    const id = cola.shift();
                    planIA.estado[id] = 'escribiendo';
                    actualizarPlan();
                    for (let intento = 0; intento < 2 && planIA.estado[id] === 'escribiendo'; intento++) {
                        try {
                            planIA.secciones[id] = await pedirSeccionPlan(id, token, version);
                            planIA.estado[id] = 'listo';
                        } catch (e) {
                            console.error(`No se pudo elaborar el capítulo ${id}:`, e);
                            if (e.sesion) { sesionCambiada = true; detener = true; planIA.estado[id] = 'error'; } else if (e.fatal) {
                                detener = true;
                                planIA.error = e.message;
                                planIA.estado[id] = 'error';
                            } else if (intento === 1) {
                                planIA.estado[id] = 'error';
                            }
                        }
                    }
                    actualizarPlan();
                }
            };
            await Promise.all([trabajador(), trabajador(), trabajador()]);
        } catch (e) {
            console.error('No se pudo iniciar la elaboración del plan:', e);
            if (e.code === 'proyecto/email-no-verificado' || e.message?.startsWith('Tu sesión de Firebase') || e.message?.startsWith('La cuenta de Firebase')) sesionCambiada = true;
            else planIA.error = 'No se pudo iniciar la elaboración del plan. Inténtalo nuevamente.';
        } finally {
            generandoPlan = false;
            ids.forEach(id => { if (planIA.estado[id] === 'pendiente' || planIA.estado[id] === 'escribiendo') planIA.estado[id] = planIA.secciones[id] ? 'listo' : 'pendiente'; });
        }
        if (sesionCambiada) {
            bloquearAcceso();
            return;
        }
        if (!planIA.error && ids.some(id => planIA.estado[id] === 'error')) planIA.error = 'Algunos capítulos no se pudieron elaborar. Pulsa «Completar capítulos pendientes» para reintentarlo.';
        if (planCompleto() && ids.every(id => planIA.estado[id] === 'listo')) {
            planIA.generadoEn = new Date().toISOString();
            planIA.huella = huellaActual();
            await guardarPlan();
        }
        actualizarPlan();
    }

    function imprimirPlan() {
        if (!planCompleto()) return;
        const marco = document.createElement('iframe');
        if (marco.style) marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
        marco.setAttribute?.('aria-hidden', 'true');
        marco.srcdoc = documentoPlan(false);
        marco.onload = () => {
            try {
                marco.contentWindow.focus();
                marco.contentWindow.print();
            } catch (e) {
                console.error('No se pudo abrir la impresión:', e);
                planIA.error = 'No se pudo abrir la impresión. Prueba con «Word» o desde otro navegador.';
                actualizarPlan();
            }
            setTimeout(() => marco.remove(), 120000);
        };
        document.body.appendChild(marco);
    }

    function descargarWord() {
        if (!planCompleto()) return;
        let url;
        let enlace;
        try {
            url = URL.createObjectURL(new Blob(['\ufeff', documentoPlan(true)], { type: 'application/msword;charset=utf-8' }));
            enlace = document.createElement('a');
            enlace.href = url;
            enlace.download = `${nombreArchivoPlan(nombreNegocioPlan())}.doc`;
            document.body.appendChild(enlace);
            enlace.click();
        } catch (e) {
            console.error('No se pudo preparar el documento de Word:', e);
            planIA.error = 'No se pudo preparar la descarga. Inténtalo nuevamente.';
            actualizarPlan();
        } finally {
            if (enlace) enlace.remove();
            if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
    }

    function primeraPreguntaPendiente(indice) {
        const pendiente = etapas[indice].campos.findIndex(([clave]) =>
            !String(datos[indice + 1]?.[clave]?.answer || '').trim());
        return pendiente < 0 ? 0 : pendiente;
    }

    function render() {
        if (accesoBloqueado) {
            bloquearAcceso();
            return;
        }
        const avance = progreso(datos);
        const etapa = etapas[etapaActual];
        const nombre = datos[1]?.nombre_negocio?.answer?.trim() || 'Tu idea tiene un gran futuro';
        const campos = etapa.campos.map(([clave, titulo, pregunta, ayuda], indice) => {
            const valor = datos[etapaActual + 1]?.[clave]?.answer || '';
            return `<div class="estudio-campo" ${indice !== preguntaActual ? 'hidden' : ''}>
                <div class="estudio-guia"><span class="estudio-guia-avatar" aria-hidden="true"><i class="fas fa-wand-magic-sparkles"></i></span>
                <div><span class="estudio-guia-nombre">CHARLOTTE · TU GUÍA</span><h4>${escapar(pregunta)}</h4><p>${escapar(ayuda)}</p></div></div>
                <label for="estudio-${clave}">Tu respuesta · ${escapar(titulo)}</label>
                <textarea id="estudio-${clave}" data-campo="${escapar(clave)}" rows="4" placeholder="Escribe tu idea con tus propias palabras..." ${borradorPendiente ? 'disabled' : ''}>${escapar(valor)}</textarea>
                <p class="estudio-guia-nota">No tiene que ser perfecta. Puedes volver y mejorarla cuando quieras. ¿Atascado? Pídele ayuda a Charlotte en el panel.</p></div>`;
        }).join('');
        root.innerHTML = `<div class="estudio">
            <header class="estudio-hero"><div><span class="estudio-eyebrow">TU ESTUDIO DE EMPRENDIMIENTO</span>
                <h2>${escapar(nombre)}</h2><p>Construye tu plan de negocio paso a paso, con Charlotte como copiloto.</p>
                <div class="estudio-hero-actions"><button type="button" class="estudio-btn estudio-btn-light" data-accion="continuar">Continuar mi proyecto</button>
                <button type="button" class="estudio-btn estudio-btn-outline" data-accion="vista">Ver mi plan</button></div></div>
                <div class="estudio-progress"><span>Progreso de esta fase</span><strong>${avance.porcentaje}%</strong>
                <div class="estudio-progress-bar"><span style="width:${avance.porcentaje}%"></span></div>
                <small>${avance.completados} de ${avance.total} respuestas completadas</small></div></header>
            <div class="estudio-status" role="status" data-estado>${escapar(error || estado)}</div>
            <details class="estudio-notice estudio-comentarios" ${cargandoComentario || comentarioRevision || estadoComentario !== 'Consulta aquí los comentarios de tu revisión.' ? 'open' : ''}><summary>Comentarios de revisión</summary>
                <p role="status">${escapar(estadoComentario)}</p>
                ${comentarioRevision ? `<p style="white-space:pre-wrap">${escapar(comentarioRevision)}</p>` : ''}
                <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="cargar-comentario" ${cargandoComentario ? 'disabled' : ''}>${cargandoComentario ? 'Cargando...' : 'Consultar comentarios'}</button>
            </details>
            ${necesitaVerificacion ? '<div class="estudio-notice"><button type="button" class="estudio-btn estudio-btn-secondary" data-accion="enviar-verificacion">Enviar enlace de verificación</button><p data-verificacion-estado role="status"></p></div>' : ''}
            <p class="estudio-privacidad">Los borradores sin guardar se almacenan en este dispositivo y la descarga crea un archivo local. Evita usar dispositivos compartidos para información sensible.</p>
            ${borradorPendiente ? '<div class="estudio-notice"><p>Hay un borrador sin guardar en este dispositivo. Revisa las respuestas recuperadas antes de guardar: podrían reemplazar cambios realizados en otro dispositivo.</p><button type="button" class="estudio-btn estudio-btn-primary" data-accion="recuperar">Recuperar borrador</button> <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="descartar">Descartar borrador</button></div>' : ''}
            <div class="estudio-layout estudio-layout-copiloto"><aside class="estudio-sidebar"><h3>Tu ruta</h3><p>Explora tus etapas a tu ritmo.</p>
            ${etapas.map((item, indice) => {
                const completos = item.campos.filter(([clave]) => String(datos[indice + 1]?.[clave]?.answer || '').trim()).length;
                return `<button type="button" class="estudio-stage ${indice === etapaActual ? 'is-active' : ''}" data-etapa="${indice}" ${indice === etapaActual ? 'aria-current="step"' : ''}>
                    <span class="estudio-stage-icon"><i class="fas ${item.icono}" aria-hidden="true"></i></span><span><strong>${escapar(item.titulo)}</strong><small>${completos}/${item.campos.length} respuestas</small>${puntajes[indice] ? `<em class="estudio-stage-puntaje">Revisión de Charlotte: ${puntajes[indice]}/5</em>` : ''}</span></button>`;
            }).join('')}</aside>
            <div class="estudio-content"><div class="estudio-content-header"><div><span class="estudio-eyebrow">ETAPA ${etapaActual + 1} DE ${etapas.length}</span>
                <h3>${escapar(etapa.titulo)}</h3><p>${escapar(etapa.descripcion)}. Vamos paso a paso.</p></div>
                <span class="estudio-paso">Pregunta ${preguntaActual + 1} de ${etapa.campos.length}</span></div>
                <div class="estudio-preguntas" aria-label="Preguntas de la etapa">${etapa.campos.map(([clave, titulo], indice) =>
                    `<button type="button" class="estudio-pregunta ${indice === preguntaActual ? 'is-active' : ''}" data-pregunta="${indice}" ${indice === preguntaActual ? 'aria-current="step"' : ''}><span>${indice + 1}</span> ${escapar(titulo)}</button>`).join('')}</div>
                <div class="estudio-orientacion estudio-siguiente"><strong>Tu siguiente paso</strong><p data-orientacion-etapa>${escapar(orientacionEtapa(datos, etapaActual))}</p><small>Sugerencia automática según tu avance. Para ayuda personalizada usa «Pedir ayuda a Charlotte».</small></div>
                ${campos}
                <div class="estudio-actions estudio-pregunta-actions">
                ${preguntaActual > 0 ? '<button type="button" class="estudio-btn estudio-btn-secondary" data-accion="pregunta-anterior">← Anterior</button>' : ''}
                ${preguntaActual < etapa.campos.length - 1 ? '<button type="button" class="estudio-btn estudio-btn-primary" data-accion="pregunta-siguiente">Continuar <span aria-hidden="true">→</span></button>' : etapaActual < etapas.length - 1 ? '<button type="button" class="estudio-btn estudio-btn-primary" data-accion="siguiente">Ir a la siguiente etapa <span aria-hidden="true">→</span></button>' : ''}
                <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="guardar" ${guardando ? 'disabled' : ''}>${guardando ? 'Guardando...' : 'Guardar cambios'}</button></div>
                ${etapaActual === 4 ? renderFinanzas() : ''}
                </div>
                ${renderCopilot(vistaCopilot())}</div>
            ${copilotoAbierto ? '<button type="button" class="estudio-scrim" data-accion="cerrar-copilot" aria-label="Cerrar a Charlotte"></button>' : ''}
            <button type="button" class="estudio-fab" data-accion="abrir-copilot" aria-label="Abrir a Charlotte, tu copiloto"><i class="fas fa-wand-magic-sparkles" aria-hidden="true"></i><span>Charlotte</span></button>
            <section class="estudio-plan" data-plan ${vistaPlanAbierta ? '' : 'hidden'}><div class="estudio-plan-heading"><div><span class="estudio-eyebrow">TU TRABAJO HASTA AHORA</span><h3>Vista previa de tu plan</h3></div>
                <div class="estudio-plan-actions"><button type="button" class="estudio-btn estudio-btn-primary" data-accion="descargar-plan">Descargar plan (.txt)</button>
                <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="cerrar-vista">Cerrar vista</button></div></div>
                ${tarjetaPlan()}
                <p>La descarga incluye tus respuestas actuales, incluso los cambios que aún no hayas guardado en la nube.</p>
                ${etapas.map((item, indice) => `<section><h4>${indice + 1}. ${escapar(item.titulo)}</h4>${item.campos.map(([clave, titulo]) => `<div><strong>${escapar(titulo)}</strong><p>${escapar(datos[indice + 1]?.[clave]?.answer || 'Pendiente').replace(/\n/g, '<br>')}</p></div>`).join('')}${indice === 4 && resumenFinanzas(finanzasActuales()) ? `<div><strong>Estimación financiera</strong><p>${escapar(resumenFinanzas(finanzasActuales())).replace(/\n/g, '<br>')}</p></div>` : ''}</section>`).join('')}
            </section>${planAbierto ? renderEstudioPlan(vistaPlan()) : ''}</div>`;
        ajustarChat(false);
    }

    async function cargar() {
        if (cargando) return;
        cargando = true;
        try {
            if (!cargado && !uidProyecto) usuario = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
            if (typeof usuario?.email !== 'string' || !usuario.email.trim()) throw new Error('Inicia sesión para acceder a tu proyecto.');
            if (cargado) bloquearAcceso();
            const versionInicio = versionAutenticacion;
            const firebaseUser = await autenticarProyecto();
            if (versionInicio !== versionAutenticacion) {
                bloquearAcceso();
                return;
            }
            if (!uidProyecto) uidProyecto = firebaseUser.uid;
            const versionCarga = versionAutenticacion;
            accesoBloqueado = false;
            if (cargado) {
                render();
                return;
            }
            necesitaVerificacion = false;
            claveBorrador = `estudio-proyecto-borrador:${usuario.email.toLowerCase()}`;
            claveChat = `estudio-proyecto-chat:${usuario.email.toLowerCase()}`;
            chat = cargarChat();
            const resultado = await getDoc(doc(db, 'projects', usuario.email));
            if (versionCarga !== versionAutenticacion || accesoBloqueado ||
                emailSesion() !== usuario.email.trim().toLowerCase()) {
                bloquearAcceso();
                return;
            }
            const remoto = resultado.exists() ? resultado.data() : {};
            restaurarPlan(remoto.plan_ia);
            datos = {};
            for (let indice = 1; indice <= etapas.length; indice++) {
                datos[indice] = copiar(remoto[`module_${indice}`] || remoto.data?.[indice] || {});
            }
            guardados = copiar(datos);
            const borrador = localStorage.getItem(claveBorrador);
            if (borrador) {
                try {
                    const contenido = JSON.parse(borrador);
                    if (contenido?.datos && typeof contenido.datos === 'object') borradorPendiente = contenido.datos;
                    else throw new Error('Formato de borrador inválido');
                } catch (e) {
                    console.error('No se pudo leer el borrador local:', e);
                    error = 'No se pudo leer el borrador local. La versión guardada sigue disponible.';
                }
                borradorGuardado = !!borradorPendiente;
            }
            cargado = true;
            estado = resultado.exists() ? 'Proyecto cargado desde la nube.' : 'Tu proyecto está listo para empezar.';
            render();
        } catch (e) {
            console.error('No se pudo cargar el proyecto:', e);
            if (cargado || accesoBloqueado) {
                bloquearAcceso();
                return;
            }
            if (e.code === 'proyecto/email-no-verificado') {
                root.innerHTML = `<div class="estudio-notice" role="alert"><p>${escapar(e.message)}</p>
                    <p data-verificacion-estado role="status"></p>
                    <button type="button" class="estudio-btn estudio-btn-primary" data-accion="enviar-verificacion">Enviar enlace de verificación</button>
                    <button type="button" class="estudio-btn estudio-btn-secondary" data-accion="reintentar">Reintentar</button></div>`;
                return;
            }
            const mensaje = e.code === 'permission-denied'
                ? 'Tu correo está verificado, pero no se pudo autorizar tu matrícula de proyecto. Solicita a administración revisar el registro de tu cuenta; no se perdieron tus borradores.'
                : e.message?.startsWith('Tu sesión de Firebase') || e.message?.startsWith('La cuenta de Firebase') || e.message?.startsWith('Inicia sesión')
                ? e.message : 'No se pudo cargar tu proyecto. Comprueba tu conexión e inténtalo de nuevo.';
            root.innerHTML = `<div class="estudio-notice" role="alert"><p>${escapar(mensaje)}</p><button type="button" class="estudio-btn estudio-btn-primary" data-accion="reintentar">Reintentar</button></div>`;
        } finally {
            cargando = false;
        }
    }

    async function guardar() {
        if (guardando || borradorPendiente || accesoBloqueado) return;
        const cambios = {};
        etapas.forEach((etapa, indice) => {
            const modulo = {};
            etapa.campos.forEach(([clave]) => {
                const respuesta = datos[indice + 1]?.[clave]?.answer || '';
                if (respuesta !== (guardados[indice + 1]?.[clave]?.answer || '')) {
                    modulo[clave] = { ...(datos[indice + 1]?.[clave] || {}), answer: respuesta, approved: !!respuesta.trim(), timestamp: new Date().toISOString() };
                }
            });
            if (Object.keys(modulo).length) cambios[`module_${indice + 1}`] = modulo;
        });
        if (JSON.stringify(finanzasActuales()) !== JSON.stringify(guardados[5]?.plan_financiero?.valores || finanzasVacias())) {
            cambios.module_5 ||= {};
            cambios.module_5.plan_financiero = {
                answer: resumenFinanzas(finanzasActuales()),
                valores: copiar(finanzasActuales()),
                approved: false,
                timestamp: new Date().toISOString()
            };
        }
        if (!Object.keys(cambios).length) {
            try { localStorage.removeItem(claveBorrador); } catch (e) { console.error('No se pudo eliminar el borrador:', e); }
            error = '';
            estado = 'No hay cambios pendientes.';
            actualizarEstado();
            return;
        }
        guardando = true;
        estado = 'Guardando cambios en la nube...';
        error = '';
        render();
        try {
            const versionInicio = versionAutenticacion;
            await autenticarProyecto();
            if (accesoBloqueado || versionInicio !== versionAutenticacion ||
                emailSesion() !== usuario.email.trim().toLowerCase()) {
                bloquearAcceso();
                return;
            }
            necesitaVerificacion = false;
            await setDoc(doc(db, 'projects', usuario.email), {
                ...cambios, userId: usuario.email, userEmail: usuario.email,
                userName: usuario.name || usuario.email, program: usuario.programa || '',
                lastUpdated: new Date().toISOString()
            }, { merge: true });
            Object.entries(cambios).forEach(([modulo, campos]) => {
                const indice = Number(modulo.slice(7));
                Object.assign(guardados[indice], copiar(campos));
            });
            const hayCambios = cambiosPendientes();
            if (hayCambios) {
                guardarBorrador();
                estado = 'Cambios guardados; hay nuevas ediciones pendientes.';
            } else {
                try { localStorage.removeItem(claveBorrador); } catch (e) { console.error('No se pudo eliminar el borrador:', e); }
                estado = 'Cambios guardados en la nube.';
            }
        } catch (e) {
            console.error('No se pudo guardar el proyecto:', e);
            const identidad = e.code === 'proyecto/email-no-verificado' || e.message?.startsWith('Tu sesión de Firebase') || e.message?.startsWith('La cuenta de Firebase');
            if (identidad) {
                bloquearAcceso();
                return;
            }
            necesitaVerificacion = e.code === 'proyecto/email-no-verificado';
            error = identidad
                ? `${e.message} ${borradorGuardado ? 'Tu borrador permanece en este dispositivo.' : 'El borrador no pudo guardarse en este dispositivo; no cierres esta página.'}`
                : borradorGuardado
                    ? 'No se pudo guardar en la nube. Tu borrador permanece en este dispositivo; vuelve a intentarlo.'
                    : 'No se pudo guardar ni en la nube ni en este dispositivo. No cierres esta página y vuelve a intentarlo.';
        } finally {
            guardando = false;
            render();
        }
    }

    root.addEventListener('input', evento => {
        if (accesoBloqueado) return;
        const gasto = evento.target.closest('[data-gasto]');
        if (gasto && !borradorPendiente) {
            const valores = copiar(finanzasActuales());
            const item = valores.gastosFijos?.[Number(gasto.dataset.indice)];
            if (!item) return;
            item[gasto.dataset.gasto] = gasto.value;
            datos[5] ||= {};
            datos[5].plan_financiero = { ...datos[5].plan_financiero, valores };
            estado = 'Cambios sin guardar en la nube.';
            error = '';
            guardarBorrador();
            actualizarEstado();
            root.querySelector('[data-finanzas-resultado]').textContent = resumenFinanzas(valores);
            actualizarOrientacion();
            return;
        }
        const financiero = evento.target.closest('[data-finanza]');
        if (financiero && !borradorPendiente) {
            const valores = copiar(finanzasActuales());
            const clave = financiero.dataset.finanza;
            if (financiero.dataset.indice !== undefined) valores.inversiones[Number(financiero.dataset.indice)][clave] = financiero.value;
            else valores[clave] = financiero.value;
            datos[5] ||= {};
            datos[5].plan_financiero = { ...datos[5].plan_financiero, valores };
            estado = 'Cambios sin guardar en la nube.';
            error = '';
            guardarBorrador();
            actualizarEstado();
            root.querySelector('[data-finanzas-resultado]').textContent = resumenFinanzas(valores) || 'Agrega datos para ver la estimación.';
            const calculo = calcularFinanzas(valores);
            Object.keys(calculo.categorias).forEach(clave => {
                const subtotal = root.querySelector(`[data-subtotal="${clave}"]`);
                if (subtotal) subtotal.textContent = subtotalCategoria(calculo.categorias[clave]);
            });
            actualizarOrientacion();
            return;
        }
        const textoPlan = evento.target.closest('[data-plan-texto]');
        if (textoPlan) {
            planIA.textoEdicion = textoPlan.value.slice(0, 6000);
            return;
        }
        const entradaChat = evento.target.closest('[data-chat-input]');
        if (entradaChat) {
            mensajeChat = entradaChat.value.slice(0, 600);
            if (entradaChat.style) {
                entradaChat.style.height = 'auto';
                entradaChat.style.height = `${Math.min(entradaChat.scrollHeight, 120)}px`;
            }
            return;
        }
        const campo = evento.target.closest('[data-campo]');
        if (!campo || borradorPendiente) return;
        datos[etapaActual + 1] ||= {};
        datos[etapaActual + 1][campo.dataset.campo] = { ...datos[etapaActual + 1][campo.dataset.campo], answer: campo.value };
        estado = 'Cambios sin guardar en la nube.';
        error = '';
        guardarBorrador();
        actualizarEstado();
        const avance = progreso(datos);
        root.querySelector('.estudio-progress strong').textContent = `${avance.porcentaje}%`;
        root.querySelector('.estudio-progress-bar span').style.width = `${avance.porcentaje}%`;
        root.querySelector('.estudio-progress small').textContent = `${avance.completados} de ${avance.total} respuestas completadas`;
        root.querySelector(`[data-etapa="${etapaActual}"] small`).textContent =
            `${etapas[etapaActual].campos.filter(([clave]) => String(datos[etapaActual + 1]?.[clave]?.answer || '').trim()).length}/${etapas[etapaActual].campos.length} respuestas`;
        actualizarOrientacion();
    });

    root.addEventListener('keydown', evento => {
        if (accesoBloqueado || evento.key !== 'Enter' || evento.shiftKey || evento.isComposing) return;
        if (!evento.target.closest?.('[data-chat-input]')) return;
        evento.preventDefault();
        enviarChat();
    });

    // Escape se escucha en todo el documento porque el foco se pierde cada vez que se actualiza el panel.
    document.addEventListener?.('keydown', evento => {
        if (evento.key !== 'Escape' || !planAbierto || planIA.editando || accesoBloqueado) return;
        planAbierto = false;
        cancelarPlan = true;
        bloquearScrollPagina(false);
        render();
    });

    root.addEventListener('change', evento => {
        if (accesoBloqueado) return;
        const tono = evento.target.closest('[data-tono]');
        if (tono) {
            if (tonosCopiloto.some(([valor]) => valor === tono.value)) tonoIA = tono.value;
            return;
        }
        const prestamo = evento.target.closest('[data-prestamo]');
        if (prestamo && !borradorPendiente) {
            const valores = copiar(finanzasActuales());
            valores.tienePrestamo = prestamo.checked;
            datos[5] ||= {};
            datos[5].plan_financiero = { ...datos[5].plan_financiero, valores };
            estado = 'Cambios sin guardar en la nube.';
            error = '';
            guardarBorrador();
            render();
            return;
        }
        const selector = evento.target.closest('[data-categoria-indice]');
        if (!selector || borradorPendiente || !categoriasInversion.some(categoria => categoria.clave === selector.value)) return;
        const valores = copiar(finanzasActuales());
        const item = valores.inversiones[Number(selector.dataset.categoriaIndice)];
        if (!item) return;
        item.categoria = selector.value;
        datos[5] ||= {};
        datos[5].plan_financiero = { ...datos[5].plan_financiero, valores };
        estado = 'Cambios sin guardar en la nube.';
        error = '';
        guardarBorrador();
        render();
    });

    root.addEventListener('click', evento => {
        const boton = evento.target.closest('button');
        if (!boton) return;
        if (boton.dataset.accion === 'reintentar') { cargar(); return; }
        if (accesoBloqueado) return;
        if (boton.dataset.accion === 'cargar-comentario') { cargarComentario(); return; }
        if (boton.dataset.accion === 'enviar-verificacion') { solicitarVerificacion(boton); return; }
        if (boton.dataset.accion === 'abrir-copilot' || boton.dataset.accion === 'cerrar-copilot') {
            copilotoAbierto = boton.dataset.accion === 'abrir-copilot';
            render();
            return;
        }
        if (boton.dataset.accion === 'plan-abrir' || boton.dataset.accion === 'plan-cerrar') {
            planAbierto = boton.dataset.accion === 'plan-abrir';
            if (!planAbierto) {
                cancelarPlan = true;
                planIA.editando = null;
            }
            bloquearScrollPagina(planAbierto);
            render();
            if (planAbierto) root.querySelector('.plan-cerrar')?.focus?.();
            return;
        }
        if (boton.dataset.accion === 'recuperar') {
            datos = copiar(borradorPendiente);
            borradorPendiente = null;
            estado = 'Borrador recuperado. Guarda los cambios para sincronizarlos.';
            render();
        } else if (boton.dataset.accion === 'descartar') {
            try { localStorage.removeItem(claveBorrador); } catch (e) {
                console.error('No se pudo descartar el borrador:', e);
                error = 'No se pudo descartar el borrador de este dispositivo.';
                actualizarEstado();
                return;
            }
            borradorPendiente = null;
            estado = 'Se conserva la versión guardada en la nube.';
            render();
        } else if (borradorPendiente) {
            error = 'Primero recupera o descarta el borrador pendiente.';
            actualizarEstado();
        } else if (boton.dataset.accion === 'agregar-gasto' || boton.dataset.accion === 'quitar-gasto') {
            const valores = copiar(finanzasActuales());
            valores.gastosFijos ||= [];
            if (boton.dataset.accion === 'agregar-gasto') {
                if (valores.gastosFijos.length >= 50) return;
                valores.gastosFijos.push({ nombre: '', monto: '' });
            } else {
                valores.gastosFijos.splice(Number(boton.dataset.indice), 1);
            }
            datos[5] ||= {};
            datos[5].plan_financiero = { ...datos[5].plan_financiero, valores };
            estado = 'Cambios sin guardar en la nube.';
            error = '';
            guardarBorrador();
            render();
        } else if (boton.dataset.accion === 'agregar-inversion' || boton.dataset.accion === 'quitar-inversion') {
            const valores = copiar(finanzasActuales());
            if (boton.dataset.accion === 'agregar-inversion') {
                if (valores.inversiones.length >= 50 || !categoriasInversion.some(categoria => categoria.clave === boton.dataset.categoria)) return;
                valores.inversiones.push({ categoria: boton.dataset.categoria, nombre: '', cantidad: '', costo: '' });
            } else {
                valores.inversiones.splice(Number(boton.dataset.indice), 1);
            }
            datos[5] ||= {};
            datos[5].plan_financiero = { ...datos[5].plan_financiero, valores };
            estado = 'Cambios sin guardar en la nube.';
            error = '';
            guardarBorrador();
            render();
        } else if (boton.dataset.accion === 'plan-generar') {
            const pendientes = seccionesPlan.filter(seccion => !planIA.secciones[seccion.id]).map(seccion => seccion.id);
            generarPlan(pendientes.length ? pendientes : seccionesPlan.map(seccion => seccion.id));
        } else if (boton.dataset.accion === 'plan-regenerar') {
            if (seccionesPlan.some(seccion => seccion.id === boton.dataset.seccion)) generarPlan([boton.dataset.seccion]);
        } else if (boton.dataset.accion === 'plan-regenerar-todo') {
            const seguro = typeof window.confirm !== 'function' ||
                window.confirm('Se volverán a redactar todos los capítulos y se reemplazarán las ediciones que hayas hecho. ¿Continuar?');
            if (seguro) generarPlan(seccionesPlan.map(seccion => seccion.id));
        } else if (boton.dataset.accion === 'plan-editar') {
            if (generandoPlan || !planIA.secciones[boton.dataset.seccion]) return;
            planIA.editando = boton.dataset.seccion;
            planIA.textoEdicion = planIA.secciones[boton.dataset.seccion];
            actualizarPlan();
        } else if (boton.dataset.accion === 'plan-cancelar-edicion') {
            planIA.editando = null;
            actualizarPlan();
        } else if (boton.dataset.accion === 'plan-guardar-edicion') {
            const texto = planIA.textoEdicion.trim();
            if (!planIA.editando || texto.length < 20) {
                planIA.error = 'El capítulo no puede quedar vacío; escribe al menos unas líneas.';
                actualizarPlan();
                return;
            }
            planIA.secciones[planIA.editando] = texto.slice(0, 6000);
            planIA.editando = null;
            planIA.error = '';
            planIA.generadoEn = new Date().toISOString();
            planIA.huella = huellaActual();
            actualizarPlan();
            guardarPlan();
        } else if (boton.dataset.accion === 'plan-imprimir') {
            imprimirPlan();
        } else if (boton.dataset.accion === 'plan-word') {
            descargarWord();
        } else if (boton.dataset.accion === 'ia') {
            if (accionesCopiloto.some(item => item.id === boton.dataset.ia)) consultarCopiloto(boton.dataset.ia);
        } else if (boton.dataset.accion === 'enviar-chat') {
            enviarChat();
        } else if (boton.dataset.accion === 'dictar') {
            dictar();
        } else if (boton.dataset.accion === 'limpiar-chat') {
            if (pensandoIA) return;
            chat = [];
            guardarChat();
            actualizarCopiloto();
        } else if (boton.dataset.accion === 'usar-mejora') {
            const origen = chat[Number(boton.dataset.mensaje)];
            const mejora = origen?.mejoras?.[Number(boton.dataset.mejora)];
            const campoIndice = origen?.ref ? etapas[origen.ref.etapa]?.campos.findIndex(([clave]) => clave === origen.ref.clave) : -1;
            if (typeof mejora !== 'string' || !origen?.ref || campoIndice < 0) return;
            const { etapa: etapaDestino, clave } = origen.ref;
            datos[etapaDestino + 1] ||= {};
            datos[etapaDestino + 1][clave] = { ...datos[etapaDestino + 1][clave], answer: mejora };
            etapaActual = etapaDestino;
            preguntaActual = campoIndice;
            copilotoAbierto = false;
            estado = 'Usaste una versión sugerida. Revísala y guarda los cambios.';
            error = '';
            guardarBorrador();
            render();
        } else if (boton.dataset.etapa !== undefined) {
            const indice = Number(boton.dataset.etapa);
            if (!Number.isInteger(indice) || indice < 0 || indice >= etapas.length) return;
            etapaActual = indice;
            preguntaActual = primeraPreguntaPendiente(etapaActual);
            render();
        } else if (boton.dataset.pregunta !== undefined) {
            const indice = Number(boton.dataset.pregunta);
            if (!Number.isInteger(indice) || indice < 0 || indice >= etapas[etapaActual].campos.length) return;
            preguntaActual = indice;
            render();
        } else if (boton.dataset.accion === 'pregunta-anterior' || boton.dataset.accion === 'pregunta-siguiente') {
            preguntaActual = Math.max(0, Math.min(etapas[etapaActual].campos.length - 1,
                preguntaActual + (boton.dataset.accion === 'pregunta-siguiente' ? 1 : -1)));
            render();
        } else if (boton.dataset.accion === 'siguiente') {
            etapaActual = Math.min(etapaActual + 1, etapas.length - 1);
            preguntaActual = primeraPreguntaPendiente(etapaActual);
            render();
        } else if (boton.dataset.accion === 'continuar') {
            const pendiente = etapas.findIndex((etapa, indice) => etapa.campos.some(([clave]) => !String(datos[indice + 1]?.[clave]?.answer || '').trim()));
            etapaActual = pendiente < 0 ? 0 : pendiente;
            preguntaActual = primeraPreguntaPendiente(etapaActual);
            render();
            root.querySelector('.estudio-content').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (boton.dataset.accion === 'guardar') {
            guardar();
        } else if (boton.dataset.accion === 'vista') {
            vistaPlanAbierta = true;
            render();
            const plan = root.querySelector('[data-plan]');
            plan.hidden = false;
            plan.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (boton.dataset.accion === 'descargar-plan') {
            let url;
            let enlace;
            try {
                const contenido = textoPlan(datos, finanzasActuales(), cambiosPendientes());
                url = URL.createObjectURL(new Blob(['\ufeff', contenido], { type: 'text/plain;charset=utf-8' }));
                enlace = document.createElement('a');
                enlace.href = url;
                enlace.download = 'mi-plan-de-emprendimiento.txt';
                document.body.appendChild(enlace);
                enlace.click();
            } catch (e) {
                console.error('No se pudo descargar el plan:', e);
                error = 'No se pudo preparar la descarga. Vuelve a intentarlo.';
                actualizarEstado();
            } finally {
                if (enlace) enlace.remove();
                if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
            }
        } else if (boton.dataset.accion === 'cerrar-vista') {
            vistaPlanAbierta = false;
            root.querySelector('[data-plan]').hidden = true;
        }
    });

    window.initProjectWizard = cargar;
}
