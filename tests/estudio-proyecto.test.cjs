const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const leerModulo = nombre => fs.readFileSync(path.join(__dirname, '..', 'js', 'estudiante', 'modules', nombre), 'utf8');
const source = (leerModulo('estudio-proyecto.js') + '\n' + leerModulo('asistente-proyecto.js') + '\n' + leerModulo('plan-profesional.js'))
    .replace(/^import .*;\s*$/gm, '')
    .replaceAll('export ', '');

function harness({ remoto = {}, comentario, fallaComentario = false, esperarComentario, borrador, falla = false, fallaLocal = false, fallaCarga = false, fallaDescarga = false, esperarGuardado, esperarCarga, esperarActualizacion, firebaseEmail = 'estudiante@example.test', emailVerificado = true, fallaVerificacion = false, verificaAlActualizar = false, ia } = {}) {
    const listeners = {};
    const elements = new Map();
    const root = {
        innerHTML: '',
        addEventListener: (type, fn) => { listeners[type] = fn; },
        querySelector: selector => {
            if (!elements.has(selector)) elements.set(selector, { textContent: '', style: {}, hidden: true, scrollIntoView() {} });
            return elements.get(selector);
        }
    };
    const store = new Map();
    if (borrador) store.set('estudio-proyecto-borrador:estudiante@example.test', JSON.stringify({ datos: borrador }));
    const writes = [];
    const reads = [];
    const auth = { uid: 'student-uid', email: firebaseEmail, emailVerified: emailVerificado, tokenRefreshes: 0 };
    auth.getIdToken = async () => { auth.tokenRefreshes++; };
    const authListeners = new Set();
    let sessionEmail = 'estudiante@example.test';
    let envios = 0;
    const downloads = [];
    const context = {
        document: {
            getElementById: () => root,
            createElement: () => ({
                click() { downloads[downloads.length - 1].filename = this.download; },
                remove() {}
            }),
            body: { appendChild() {} }
        },
        window: {},
        Blob,
        URL: {
            createObjectURL(blob) {
                if (fallaDescarga) throw new Error('Descarga no disponible');
                downloads.push({ blob });
                return 'blob:prueba';
            },
            revokeObjectURL() {}
        },
        sessionStorage: { getItem: () => JSON.stringify({ email: sessionEmail, name: 'Estudiante' }) },
        localStorage: {
            getItem: key => store.get(key) || null,
            setItem: (key, value) => {
                if (fallaLocal) throw new Error('Almacenamiento no disponible');
                store.set(key, value);
            },
            removeItem: key => store.delete(key)
        },
        doc: (_db, collection, id) => ({ collection, id }),
        getDoc: async ref => {
            reads.push(ref);
            if (ref.collection === 'project_feedback') {
                if (esperarComentario) await esperarComentario;
                if (fallaComentario) throw new Error('Error de lectura de comentarios');
                return { exists: () => comentario !== undefined, data: () => ({ feedback: comentario }) };
            }
            if (fallaCarga) throw new Error('Error de lectura');
            if (esperarCarga) await esperarCarga;
            return { exists: () => Object.keys(remoto).length > 0, data: () => remoto };
        },
        setDoc: async (ref, data, options) => {
            if (falla) throw new Error('Error simulado');
            if (esperarGuardado) await esperarGuardado;
            writes.push({ ref, data, options });
        },
        console: { error() {} },
        fetch: ia,
        setTimeout: () => 0
    };
    vm.runInNewContext(source + '\nthis.testModule = { init, progreso, etapas, calcularFinanzas, orientacionEtapa, orientacionFinanzas, siguientesAcciones, formatearTexto, markdownAHtml, construirDocumentoPlan, seccionesPlan, nombreArchivoPlan, huellaTexto };', context);
    context.testModule.init({}, auth, (currentAuth, next) => {
        authListeners.add(next);
        setImmediate(() => { if (authListeners.has(next)) next(currentAuth.email ? currentAuth : null); });
        return () => authListeners.delete(next);
    }, async user => {
        if (esperarActualizacion) await esperarActualizacion;
        if (verificaAlActualizar) user.emailVerified = true;
    }, async () => {
        if (fallaVerificacion) throw new Error('Error enviando enlace');
        envios++;
    });
    return {
        root, writes, reads, store, context, downloads, auth,
        envios: () => envios,
        cambiarAuth: changes => {
            Object.assign(auth, changes);
            for (const listener of [...authListeners]) listener(auth.email ? auth : null);
        },
        cambiarSesion: email => { sessionEmail = email; },
        load: () => context.window.initProjectWizard(),
        input: (campo, value) => listeners.input({ target: { closest: selector => selector === '[data-campo]' ? { dataset: { campo }, value } : null } }),
        inputChat: value => listeners.input({ target: { closest: selector => selector === '[data-chat-input]' ? { value } : null } }),
        inputPlan: value => listeners.input({ target: { closest: selector => selector === '[data-plan-texto]' ? { value } : null } }),
        tono: value => listeners.change({ target: { closest: selector => selector === '[data-tono]' ? { value } : null } }),
        tecla: (key, shiftKey = false) => {
            let prevenido = false;
            listeners.keydown({ key, shiftKey, target: { closest: selector => selector === '[data-chat-input]' ? {} : null }, preventDefault() { prevenido = true; } });
            return prevenido;
        },
        inputFinanza: (finanza, value, indice) => listeners.input({ target: { closest: selector => selector === '[data-finanza]' ? { dataset: { finanza, indice }, value } : null } }),
        inputGasto: (indice, gasto, value) => listeners.input({ target: { closest: selector => selector === '[data-gasto]' ? { dataset: { gasto, indice: String(indice) }, value } : null } }),
        prestamo: checked => listeners.change({ target: { closest: selector => selector === '[data-prestamo]' ? { checked } : null } }),
        categoria: (indice, value) => listeners.change({ target: { closest: selector => selector === '[data-categoria-indice]' ? { dataset: { categoriaIndice: String(indice) }, value } : null } }),
        click: async dataset => {
            listeners.click({ target: { closest: () => ({ dataset }) } });
            await new Promise(resolve => setImmediate(resolve));
        }
    };
}

test('carga proyectos existentes sin modificar sus campos', async () => {
    const h = harness({ remoto: { module_1: { nombre_negocio: { answer: 'Panadería Aurora', approved: true }, otro: { answer: 'Conservar' } } } });
    await h.load();
    assert.match(h.root.innerHTML, /Panadería Aurora/);
    assert.match(h.root.innerHTML, /1 de 21 respuestas/);
    assert.equal(h.writes.length, 0);
});

test('guía una pregunta a la vez y conserva las respuestas al navegar', async () => {
    const h = harness();
    await h.load();
    assert.match(h.root.innerHTML, /Pregunta 1 de 6/);
    assert.match(h.root.innerHTML, /<div class="estudio-campo" hidden>[\s\S]*?estudio-eslogan/);
    h.input('nombre_negocio', 'Panadería Aurora');
    await h.click({ accion: 'pregunta-siguiente' });
    assert.match(h.root.innerHTML, /Pregunta 2 de 6/);
    assert.match(h.root.innerHTML, /<div class="estudio-campo" >[\s\S]*?estudio-eslogan/);
    await h.click({ pregunta: '0' });
    assert.match(h.root.innerHTML, /Pregunta 1 de 6/);
    assert.match(h.root.innerHTML, /Panadería Aurora/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_1.nombre_negocio.answer, 'Panadería Aurora');
});

test('el copiloto envía la sesión, el plan y el tono, y permite aplicar una versión mejorada', async () => {
    const llamadas = [];
    const h = harness({ ia: async (url, opciones) => {
        llamadas.push({ url, opciones });
        return { ok: true, json: async () => ({ ok: true, mensaje: 'Buen inicio <b>claro</b>', mejoras: ['Aurora Pan Artesanal', 'Dulce Aurora'], preguntas: [], seguimientos: ['Hazme preguntas', 'Qué es una misión'], evaluacion: null }) };
    } });
    await h.load();
    assert.match(h.root.innerHTML, /Soy Charlotte/);
    assert.match(h.root.innerHTML, /Mejora mi respuesta/);
    assert.doesNotMatch(h.root.innerHTML, /Explicar mis finanzas/);
    h.input('nombre_negocio', 'Aurora');
    h.tono('profesional');
    await h.click({ accion: 'ia', ia: 'mejorar' });
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].url, '/.netlify/functions/proyecto-guia');
    assert.equal(llamadas[0].opciones.headers.Authorization, 'Bearer undefined');
    const enviado = JSON.parse(llamadas[0].opciones.body);
    assert.equal(enviado.accion, 'mejorar');
    assert.equal(enviado.tono, 'profesional');
    assert.equal(enviado.respuesta, 'Aurora');
    assert.equal(enviado.campo, 'Nombre del negocio');
    assert.equal(enviado.plan.length, 21);
    assert.equal(enviado.plan[0].respuesta, 'Aurora');
    assert.doesNotMatch(llamadas[0].opciones.body, /sk-or|apiKey/);
    assert.match(h.root.innerHTML, /Buen inicio &lt;b&gt;claro&lt;\/b&gt;/);
    assert.match(h.root.innerHTML, /Usar esta versión/);
    assert.match(h.root.innerHTML, /OpenRouter/);
    await h.click({ accion: 'usar-mejora', mensaje: '1', mejora: '1' });
    assert.match(h.root.innerHTML, />Dulce Aurora<\/textarea>/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_1.nombre_negocio.answer, 'Dulce Aurora');
    await h.click({ accion: 'usar-mejora', mensaje: '1', mejora: '9' });
    await h.click({ accion: 'usar-mejora', mensaje: '40', mejora: '0' });
    assert.equal(h.writes.length, 1);
    assert.match(h.root.innerHTML, /data-ia="preguntas"/);
    assert.doesNotMatch(h.root.innerHTML, /Qué es una misión/);
    await h.click({ accion: 'ia', ia: 'preguntas' });
    assert.equal(JSON.parse(llamadas[1].opciones.body).accion, 'preguntas');
    h.inputChat('Qué es una misión');
    await h.click({ accion: 'enviar-chat' });
    const libre = JSON.parse(llamadas[2].opciones.body);
    assert.equal(libre.accion, 'chat');
    assert.equal(libre.mensaje, 'Qué es una misión');
    assert.equal(libre.historial.length, 4);
});

test('las sugerencias de qué sigue son acciones válidas que dependen de lo que ya escribió', async () => {
    const { siguientesAcciones, formatearTexto } = harness().context.testModule;
    const vacio = { tieneRespuesta: false, etapaConRespuestas: false, planConRespuestas: false, enFinanzas: false };
    assert.deepEqual(Array.from(siguientesAcciones('ejemplo', vacio)), ['ideas', 'preguntas']);
    assert.deepEqual(Array.from(siguientesAcciones('ideas', vacio)), ['preguntas', 'ejemplo']);
    for (const accion of ['ideas', 'mejorar', 'preguntas', 'ejemplo', 'revisar_etapa', 'revisar_plan', 'finanzas', 'chat']) {
        const sugerencias = siguientesAcciones(accion, vacio);
        assert.equal(sugerencias.some(id => ['mejorar', 'revisar_etapa', 'revisar_plan', 'finanzas'].includes(id)), false, accion);
        assert.equal(sugerencias.includes(accion), false);
    }
    const lleno = { tieneRespuesta: true, etapaConRespuestas: true, planConRespuestas: true, enFinanzas: true };
    assert.deepEqual(Array.from(siguientesAcciones('ejemplo', lleno)), ['mejorar', 'preguntas']);
    assert.deepEqual(Array.from(siguientesAcciones('mejorar', lleno)), ['preguntas', 'revisar_etapa']);
    assert.deepEqual(Array.from(siguientesAcciones('finanzas', lleno)), ['revisar_etapa']);
    assert.equal(formatearTexto('**¡Para tu negocio: **"Frase"**'), '<p>¡Para tu negocio: &quot;Frase&quot;</p>');
});

test('después de un ejemplo sin respuesta no ofrece revisar ni mejorar lo que aún no existe', async () => {
    const h = harness({ ia: async () => ({ ok: true, json: async () => ({ ok: true, mensaje: 'Un ejemplo.', seguimientos: ['Revisar tu propuesta de valor', 'Definir propuesta de valor'] }) }) });
    await h.load();
    await h.click({ accion: 'ia', ia: 'ejemplo' });
    assert.match(h.root.innerHTML, /data-ia="ideas"/);
    assert.match(h.root.innerHTML, /data-ia="preguntas"/);
    assert.doesNotMatch(h.root.innerHTML, /data-ia="mejorar"[^>]*class="copilot-chip"|copilot-chip" data-accion="ia" data-ia="(mejorar|revisar_etapa|revisar_plan)"/);
    assert.doesNotMatch(h.root.innerHTML, /Revisar tu propuesta de valor|Definir propuesta de valor/);
});

test('responde sin llamar a la IA cuando falta información y guía al estudiante', async () => {
    let llamadas = 0;
    const h = harness({ ia: async () => { llamadas++; return { ok: true, json: async () => ({ ok: true, mensaje: 'x' }) }; } });
    await h.load();
    await h.click({ accion: 'ia', ia: 'mejorar' });
    assert.match(h.root.innerHTML, /Primero escribe una idea/);
    await h.click({ accion: 'ia', ia: 'revisar_etapa' });
    assert.match(h.root.innerHTML, /Todavía no hay respuestas para revisar/);
    await h.click({ accion: 'ia', ia: 'ideas' });
    assert.equal(llamadas, 1);
    assert.equal(h.store.has('estudio-proyecto-chat:estudiante@example.test'), true);
});

test('el chat libre envía con Enter, conserva el historial y se puede borrar', async () => {
    const cuerpos = [];
    const h = harness({ ia: async (_url, opciones) => {
        cuerpos.push(JSON.parse(opciones.body));
        return { ok: true, json: async () => ({ ok: true, mensaje: `Respuesta ${cuerpos.length}`, seguimientos: [] }) };
    } });
    await h.load();
    h.tecla('Enter');
    assert.equal(cuerpos.length, 0);
    h.inputChat('¿Qué es un cliente ideal?');
    assert.equal(h.tecla('Enter', true), false);
    assert.equal(cuerpos.length, 0);
    assert.equal(h.tecla('Enter'), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(cuerpos[0].accion, 'chat');
    assert.equal(cuerpos[0].mensaje, '¿Qué es un cliente ideal?');
    assert.match(h.root.innerHTML, /Respuesta 1/);
    assert.match(h.root.innerHTML, /¿Qué es un cliente ideal\?/);
    h.inputChat('Y la competencia?');
    await h.click({ accion: 'enviar-chat' });
    assert.deepEqual(cuerpos[1].historial.map(item => item.rol), ['user', 'ia']);
    await h.click({ accion: 'limpiar-chat' });
    assert.match(h.root.innerHTML, /Soy Charlotte/);
    assert.equal(h.store.has('estudio-proyecto-chat:estudiante@example.test'), false);
});

test('la revisión de etapa muestra puntaje saneado y lo recuerda en la ruta', async () => {
    const h = harness({ ia: async () => ({ ok: true, json: async () => ({ ok: true, mensaje: 'Vas bien.', evaluacion: { puntaje: 4, fortalezas: ['Claro', 7], mejorar: ['Más detalle'], siguiente: 'Define tu cliente' } }) }) });
    await h.load();
    h.input('nombre_negocio', 'Aurora');
    await h.click({ accion: 'ia', ia: 'revisar_etapa' });
    assert.match(h.root.innerHTML, /Revisión de Charlotte<\/span>/);
    assert.match(h.root.innerHTML, /aria-label="Puntaje 4 de 5"/);
    assert.match(h.root.innerHTML, /Define tu cliente/);
    assert.match(h.root.innerHTML, /Revisión de Charlotte: 4\/5/);
    assert.doesNotMatch(h.root.innerHTML, /<li>7<\/li>/);
});

test('muestra la explicación de finanzas solo en esa etapa y restaura la conversación guardada', async () => {
    const cuerpos = [];
    const h = harness({ ia: async (_url, opciones) => { cuerpos.push(JSON.parse(opciones.body)); return { ok: true, json: async () => ({ ok: true, mensaje: 'Tu equilibrio significa cuántas ventas necesitas.' }) }; } });
    await h.load();
    await h.click({ etapa: '4' });
    assert.match(h.root.innerHTML, /Explicar mis finanzas/);
    await h.click({ accion: 'ia', ia: 'finanzas' });
    assert.match(h.root.innerHTML, /Aún no hay datos financieros/);
    h.inputFinanza('precio', '5');
    h.inputFinanza('costo', '2');
    await h.click({ accion: 'ia', ia: 'finanzas' });
    assert.match(cuerpos[0].finanzas, /Punto de equilibrio|Precio|equilibrio/i);
    assert.match(h.root.innerHTML, /cuántas ventas necesitas/);
    const restaurado = harness({ remoto: {}, borrador: undefined });
    for (const [clave, valor] of h.store) restaurado.store.set(clave, valor);
    await restaurado.load();
    assert.match(restaurado.root.innerHTML, /cuántas ventas necesitas/);
    restaurado.store.set('estudio-proyecto-chat:estudiante@example.test', '{"no":"es lista"}');
    const corrupto = harness();
    corrupto.store.set('estudio-proyecto-chat:estudiante@example.test', JSON.stringify([{ rol: 'ia', texto: '<img src=x onerror=alert(1)>', mejoras: [1, 'ok'], evaluacion: { puntaje: 99 } }, 5, null]));
    await corrupto.load();
    assert.match(corrupto.root.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(corrupto.root.innerHTML, /<img/);
    assert.doesNotMatch(corrupto.root.innerHTML, /Puntaje 99/);
});

test('muestra errores claros sin detalles técnicos y permite reintentar', async () => {
    let intento = 0;
    const h = harness({ ia: async () => {
        intento++;
        if (intento === 1) return { ok: false, json: async () => ({ error: 'Alcanzaste el límite de ayudas por hora.' }) };
        if (intento === 2) throw new TypeError('NetworkError when attempting to fetch resource');
        return { ok: true, json: async () => ({ ok: true, mensaje: 'Ahora sí.' }) };
    } });
    await h.load();
    await h.click({ accion: 'ia', ia: 'ideas' });
    assert.match(h.root.innerHTML, /Alcanzaste el límite de ayudas por hora/);
    await h.click({ accion: 'ia', ia: 'ideas' });
    assert.match(h.root.innerHTML, /No se pudo obtener ayuda en este momento/);
    assert.doesNotMatch(h.root.innerHTML, /NetworkError/);
    await h.click({ accion: 'ia', ia: 'ideas' });
    assert.match(h.root.innerHTML, /Ahora sí/);
});

test('no entrega la respuesta de la IA si cambia la cuenta mientras responde', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ ia: async () => { await espera; return { ok: true, json: async () => ({ ok: true, mensaje: 'Respuesta privada' }) }; } });
    await h.load();
    h.input('nombre_negocio', 'Idea');
    const pendiente = h.click({ accion: 'ia', ia: 'ideas' });
    await new Promise(resolve => setImmediate(resolve));
    assert.match(h.root.innerHTML, /Buscando ideas para ti/);
    h.cambiarSesion('otra@example.test');
    resolver();
    await pendiente;
    await new Promise(resolve => setImmediate(resolve));
    assert.doesNotMatch(h.root.innerHTML, /Respuesta privada/);
    assert.match(h.root.innerHTML, /La sesión cambió/);
});

test('el panel de Charlotte se abre y se cierra y rechaza acciones o tonos desconocidos', async () => {
    const cuerpos = [];
    const h = harness({ ia: async (_url, opciones) => { cuerpos.push(JSON.parse(opciones.body)); return { ok: true, json: async () => ({ ok: true, mensaje: 'Listo' }) }; } });
    await h.load();
    assert.doesNotMatch(h.root.innerHTML, /estudio-copilot is-open/);
    await h.click({ accion: 'abrir-copilot' });
    assert.match(h.root.innerHTML, /estudio-copilot is-open/);
    assert.match(h.root.innerHTML, /estudio-scrim/);
    await h.click({ accion: 'cerrar-copilot' });
    assert.doesNotMatch(h.root.innerHTML, /estudio-copilot is-open/);
    await h.click({ accion: 'ia', ia: 'borrar_todo' });
    h.tono('malicioso');
    h.input('nombre_negocio', 'Aurora');
    await h.click({ accion: 'ia', ia: 'mejorar' });
    assert.equal(cuerpos.length, 1);
    assert.equal(cuerpos[0].tono, 'sencillo');
});

test('el markdown de la IA se convierte en HTML escapando todo el contenido', () => {
    const { markdownAHtml } = harness().context.testModule;
    const html = markdownAHtml('## Título <img src=x onerror=alert(1)>\nPárrafo con **negrita** y <script>alert(1)</script>.\n\n- Uno **sin cerrar\n- Dos\n\n1. Primero\n2. Segundo\n\n| Aspecto | Valor |\n|---|---|\n| Precio | <b>$5</b> |\n---\nTexto final');
    assert.doesNotMatch(html, /<script|<img|<b>/);
    assert.match(html, /<h3>Título &lt;img src=x onerror=alert\(1\)&gt;<\/h3>/);
    assert.match(html, /<strong>negrita<\/strong>/);
    assert.match(html, /<ul><li>Uno sin cerrar<\/li><li>Dos<\/li><\/ul>/);
    assert.match(html, /<ol><li>Primero<\/li><li>Segundo<\/li><\/ol>/);
    assert.match(html, /<table class="tabla"><thead><tr><th>Aspecto<\/th><th>Valor<\/th><\/tr><\/thead><tbody><tr><td>Precio<\/td><td>&lt;b&gt;\$5&lt;\/b&gt;<\/td><\/tr><\/tbody><\/table>/);
    assert.match(html, /<p>Texto final<\/p>/);
    assert.equal(markdownAHtml('| solo una línea |\ntexto'), '<p>| solo una línea |</p><p>texto</p>');
});

test('el documento del plan tiene portada, contenido numerado, tablas financieras exactas y no ejecuta HTML', () => {
    const { construirDocumentoPlan, seccionesPlan, nombreArchivoPlan, huellaTexto } = harness().context.testModule;
    const secciones = Object.fromEntries(seccionesPlan.map(s => [s.id, `### Subtítulo de ${s.id}\nContenido de ${s.id}.`]));
    secciones.resumen = '### Resumen\nTexto <script>alert(1)</script>';
    const finanzas = { hayDatos: true, categorias: [{ titulo: 'Inversión en equipos', subtotal: '$300.00', items: [{ nombre: 'Horno <b>', cantidad: '1', costo: '$300.00', subtotal: '$300.00' }] }, { titulo: 'Inversión en marketing', subtotal: null, items: [] }],
        total: '$300.00', gastos: [{ nombre: 'Arriendo', monto: '$100.00' }], gastoAnterior: '', cuota: '$20.00', fijos: '$120.00', margen: '$3.00', equilibrio: '40 unidades al mes' };
    const html = construirDocumentoPlan({ negocio: 'Aurora & Co', eslogan: 'Pan con alma', estudiante: 'María', programa: 'Panadería', fecha: '23 de noviembre de 2026', secciones, finanzas });
    assert.match(html, /<h1>Aurora &amp; Co<\/h1>/);
    assert.match(html, /«Pan con alma»/);
    assert.match(html, /<li>Resumen ejecutivo<\/li><li>Identidad del negocio<\/li><li>Análisis de mercado<\/li><li>Operaciones y procesos<\/li><li>Estrategia de marketing<\/li><li>Plan financiero<\/li><li>Conclusiones y plan de acción<\/li>/);
    assert.match(html, /<h2 class="capitulo">6\. Plan financiero<\/h2>/);
    assert.match(html, /Horno &lt;b&gt;/);
    assert.match(html, /<td class="kpi"><span>Punto de equilibrio<\/span><strong>40 unidades al mes<\/strong>/);
    assert.match(html, /Total mensual a cubrir<\/td><td>\$120\.00/);
    assert.match(html, /Contenido de finanzas/);
    assert.doesNotMatch(html, /<script/);
    assert.doesNotMatch(html, /Inversión en marketing/);
    assert.match(construirDocumentoPlan({ negocio: '', secciones: {}, finanzas: { hayDatos: false }, fecha: 'hoy' }), /Aún no se registraron datos financieros[\s\S]*Este apartado aún no se ha elaborado/);
    assert.match(construirDocumentoPlan({ negocio: 'X', secciones: {}, finanzas: { hayDatos: false }, fecha: 'hoy', paraWord: true }), /xmlns:w="urn:schemas-microsoft-com:office:word"/);
    assert.equal(nombreArchivoPlan('Panadería "Aurora" #1'), 'plan-de-negocio-panaderia-aurora-1');
    assert.equal(nombreArchivoPlan(''), 'plan-de-negocio');
    assert.notEqual(huellaTexto('a'), huellaTexto('b'));
    assert.equal(huellaTexto('igual'), huellaTexto('igual'));
});

const respuestasBase = { module_1: { nombre_negocio: { answer: 'Aurora' }, eslogan: { answer: 'Pan con alma' }, mision: { answer: 'Vender pan fresco' } }, module_2: { cliente_ideal: { answer: 'Familias del barrio' } } };
const esperar = async (condicion, intentos = 400) => {
    for (let i = 0; i < intentos; i++) {
        if (condicion()) return;
        await new Promise(resolve => setImmediate(resolve));
    }
    throw new Error('Tiempo de espera agotado en la prueba');
};

test('elabora el plan por capítulos en paralelo, lo guarda en el proyecto y permite exportarlo', async () => {
    const solicitudes = [];
    let simultaneas = 0;
    let maximo = 0;
    const h = harness({ remoto: respuestasBase, ia: async (_url, opciones) => {
        const cuerpo = JSON.parse(opciones.body);
        solicitudes.push(cuerpo);
        simultaneas++;
        maximo = Math.max(maximo, simultaneas);
        await new Promise(resolve => setImmediate(resolve));
        await new Promise(resolve => setImmediate(resolve));
        simultaneas--;
        return { ok: true, json: async () => ({ ok: true, mensaje: `### Capítulo ${cuerpo.seccion}\nTexto de ${cuerpo.seccion} <b>peligroso</b>.` }) };
    } });
    await h.load();
    assert.match(h.root.innerHTML, /Plan de negocio profesional con Charlotte/);
    assert.match(h.root.innerHTML, /Elaborar mi plan/);
    await h.click({ accion: 'plan-abrir' });
    assert.match(h.root.innerHTML, /Tu plan aparecerá aquí/);
    assert.equal(solicitudes.length, 0);
    await h.click({ accion: 'plan-generar' });
    await esperar(() => solicitudes.length === 10 && h.writes.length === 1 && /Tu plan está listo/.test(h.root.innerHTML));
    assert.equal(solicitudes.length, 10);
    assert.ok(maximo <= 3 && maximo >= 2, `simultáneas: ${maximo}`);
    assert.deepEqual([...new Set(solicitudes.map(s => s.seccion))].length, 10);
    assert.equal(solicitudes[0].accion, 'plan_seccion');
    assert.equal(solicitudes[0].plan.length, 21);
    assert.equal(solicitudes[0].nombreNegocio, 'Aurora');
    assert.doesNotMatch(JSON.stringify(solicitudes[0]), /sk-or|apiKey/);
    const guardado = h.writes[0];
    assert.equal(guardado.ref.collection, 'projects');
    assert.equal(guardado.options.merge, true);
    assert.equal(Object.keys(guardado.data.plan_ia.secciones).length, 10);
    assert.equal(guardado.data.plan_ia.version, 1);
    assert.ok(guardado.data.plan_ia.huella);
    assert.deepEqual(Object.keys(guardado.data), ['plan_ia']);
    assert.match(h.root.innerHTML, /<iframe class="plan-marco"[^>]*srcdoc="/);
    assert.doesNotMatch(h.root.innerHTML, /<b>peligroso<\/b>/);
    assert.match(h.root.innerHTML, /Plan guardado en tu proyecto/);
    await h.click({ accion: 'plan-word' });
    assert.equal(h.downloads.length, 1);
    assert.equal(h.downloads[0].filename, 'plan-de-negocio-aurora.doc');
    const word = await h.downloads[0].blob.text();
    assert.match(word, /xmlns:w="urn:schemas-microsoft-com:office:word"/);
    assert.match(word, /Capítulo resumen/);
});

test('un error de límite detiene la elaboración y permite completar solo los capítulos pendientes', async () => {
    let llamadas = 0;
    const secciones = [];
    const h = harness({ remoto: respuestasBase, ia: async (_url, opciones) => {
        const cuerpo = JSON.parse(opciones.body);
        llamadas++;
        if (llamadas > 4 && llamadas <= 6) return { ok: false, status: 429, json: async () => ({ error: 'Alcanzaste el límite de elaboraciones del plan por hora. Intenta más tarde.' }) };
        secciones.push(cuerpo.seccion);
        return { ok: true, json: async () => ({ ok: true, mensaje: `### ${cuerpo.seccion}\nContenido de ${cuerpo.seccion}.` }) };
    } });
    await h.load();
    await h.click({ accion: 'plan-abrir' });
    await h.click({ accion: 'plan-generar' });
    await esperar(() => /límite de elaboraciones del plan/.test(h.root.innerHTML) && !/Charlotte está elaborando/.test(h.root.innerHTML));
    assert.equal(h.writes.length, 0);
    assert.match(h.root.innerHTML, /Completar capítulos pendientes/);
    const listos = new Set(secciones);
    assert.ok(listos.size >= 3 && listos.size < 10);
    llamadas = 100;
    secciones.length = 0;
    await h.click({ accion: 'plan-generar' });
    await esperar(() => h.writes.length === 1);
    assert.equal(secciones.some(id => listos.has(id)), false);
    assert.equal(new Set([...secciones, ...listos]).size, 10);
    assert.equal(Object.keys(h.writes[0].data.plan_ia.secciones).length, 10);
});

test('reintenta un capítulo con fallo pasajero y marca el error si persiste', async () => {
    const intentos = {};
    const h = harness({ remoto: respuestasBase, ia: async (_url, opciones) => {
        const { seccion } = JSON.parse(opciones.body);
        intentos[seccion] = (intentos[seccion] || 0) + 1;
        if (seccion === 'resumen' && intentos[seccion] === 1) return { ok: false, status: 502, json: async () => ({ error: 'fallo interno' }) };
        if (seccion === 'finanzas') return { ok: false, status: 502, json: async () => ({ error: 'fallo interno' }) };
        return { ok: true, json: async () => ({ ok: true, mensaje: `### ${seccion}\nTexto.` }) };
    } });
    await h.load();
    await h.click({ accion: 'plan-abrir' });
    await h.click({ accion: 'plan-generar' });
    await esperar(() => /Algunos capítulos no se pudieron elaborar/.test(h.root.innerHTML));
    assert.equal(intentos.resumen, 2);
    assert.equal(intentos.finanzas, 2);
    assert.equal(h.writes.length, 0);
    assert.doesNotMatch(h.root.innerHTML, /fallo interno/);
    assert.match(h.root.innerHTML, /is-error/);
});

test('no elabora el plan con menos de tres respuestas ni sin cerrar el borrador pendiente', async () => {
    let llamadas = 0;
    const h = harness({ remoto: { module_1: { nombre_negocio: { answer: 'Aurora' } } }, ia: async () => { llamadas++; return { ok: true, json: async () => ({ ok: true, mensaje: 'x' }) }; } });
    await h.load();
    await h.click({ accion: 'plan-abrir' });
    await h.click({ accion: 'plan-generar' });
    assert.match(h.root.innerHTML, /Responde al menos tres preguntas/);
    assert.equal(llamadas, 0);
    const conBorrador = harness({ remoto: respuestasBase, borrador: respuestasBase, ia: async () => { llamadas++; return { ok: true, json: async () => ({ ok: true, mensaje: 'x' }) }; } });
    await conBorrador.load();
    await conBorrador.click({ accion: 'plan-generar' });
    assert.equal(llamadas, 0);
});

test('restaura el plan guardado, avisa si cambiaron las respuestas y permite editar un capítulo', async () => {
    const h0 = harness({ remoto: respuestasBase, ia: async (_url, opciones) => ({ ok: true, json: async () => ({ ok: true, mensaje: `### ${JSON.parse(opciones.body).seccion}\nTexto original.` }) }) });
    await h0.load();
    await h0.click({ accion: 'plan-abrir' });
    await h0.click({ accion: 'plan-generar' });
    await esperar(() => h0.writes.length === 1);
    const planGuardado = h0.writes[0].data.plan_ia;
    const h = harness({ remoto: { ...respuestasBase, plan_ia: planGuardado } });
    await h.load();
    assert.match(h.root.innerHTML, /Abrir mi plan/);
    assert.match(h.root.innerHTML, /Plan elaborado/);
    assert.doesNotMatch(h.root.innerHTML, /conviene actualizarlo/);
    h.input('mision', 'Una misión totalmente distinta');
    await h.click({ accion: 'vista' });
    assert.match(h.root.innerHTML, /Tus respuestas cambiaron: conviene actualizarlo/);
    await h.click({ accion: 'plan-abrir' });
    assert.match(h.root.innerHTML, /Tu plan está listo/);
    assert.match(h.root.innerHTML, /Tus respuestas cambiaron desde que se elaboró este plan/);
    await h.click({ accion: 'plan-editar', seccion: 'operaciones' });
    assert.match(h.root.innerHTML, /Editando: Operaciones y procesos/);
    assert.match(h.root.innerHTML, /Texto original\./);
    h.inputPlan('corto');
    await h.click({ accion: 'plan-guardar-edicion' });
    assert.match(h.root.innerHTML, /no puede quedar vacío/);
    h.inputPlan('### Operaciones revisadas\nProceso ajustado por la estudiante con sus propias palabras.');
    await h.click({ accion: 'plan-guardar-edicion' });
    await esperar(() => h.writes.length === 1);
    assert.match(h.writes[0].data.plan_ia.secciones.operaciones, /ajustado por la estudiante/);
    assert.equal(h.writes[0].data.plan_ia.huella !== planGuardado.huella, true);
    assert.doesNotMatch(h.root.innerHTML, /Editando:/);
    await h.click({ accion: 'plan-editar', seccion: 'operaciones' });
    await h.click({ accion: 'plan-cancelar-edicion' });
    assert.doesNotMatch(h.root.innerHTML, /Editando:/);
    const parcial = harness({ remoto: { ...respuestasBase, plan_ia: { ...planGuardado, secciones: { ...planGuardado.secciones, inventada: 'x', resumen: 5 } } } });
    await parcial.load();
    assert.match(parcial.root.innerHTML, /Continuar mi plan/);
    await parcial.click({ accion: 'plan-abrir' });
    assert.match(parcial.root.innerHTML, /9 de 10 capítulos/);
    assert.doesNotMatch(parcial.root.innerHTML, /inventada/);
});

test('cerrar el estudio del plan detiene los capítulos que aún no empezaron', async () => {
    let llamadas = 0;
    let liberar;
    const espera = new Promise(resolve => { liberar = resolve; });
    const h = harness({ remoto: respuestasBase, ia: async (_url, opciones) => {
        llamadas++;
        await espera;
        return { ok: true, json: async () => ({ ok: true, mensaje: `### ${JSON.parse(opciones.body).seccion}\nTexto.` }) };
    } });
    await h.load();
    await h.click({ accion: 'plan-abrir' });
    await h.click({ accion: 'plan-generar' });
    await esperar(() => llamadas === 3);
    await h.click({ accion: 'plan-cerrar' });
    liberar();
    await esperar(() => !/Charlotte está elaborando/.test(h.root.innerHTML) && llamadas >= 3);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(llamadas, 3);
    assert.equal(h.writes.length, 0);
});

test('continuar vuelve a la primera pregunta pendiente de la etapa', async () => {

    const h = harness({ remoto: { module_1: { nombre_negocio: { answer: 'Aurora' } } } });
    await h.load();
    await h.click({ accion: 'continuar' });
    assert.match(h.root.innerHTML, /Pregunta 2 de 6/);
    await h.click({ pregunta: '500' });
    assert.match(h.root.innerHTML, /Pregunta 2 de 6/);
});

test('guarda solamente respuestas editadas y conserva datos de otras etapas', async () => {
    const h = harness({ remoto: { module_1: { nombre_negocio: { answer: 'Anterior', approved: true } }, module_5: { prod_0_costo: { answer: '10' } } } });
    await h.load();
    h.input('nombre_negocio', 'Nueva idea');
    assert.equal(h.store.size, 1);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes.length, 1);
    assert.equal(h.writes[0].data.module_1.nombre_negocio.answer, 'Nueva idea');
    assert.equal(h.writes[0].data.module_5, undefined);
    assert.equal(h.writes[0].options.merge, true);
    assert.equal(h.store.size, 0);
    assert.match(h.root.innerHTML, /Cambios guardados en la nube/);
});

test('si falla la sincronización conserva el borrador y muestra el error', async () => {
    const h = harness({ falla: true });
    await h.load();
    h.input('nombre_negocio', 'Mi negocio');
    await h.click({ accion: 'guardar' });
    assert.equal(h.store.size, 1);
    assert.match(h.root.innerHTML, /No se pudo guardar en la nube/);
});

test('avisa cuando fallan tanto la nube como el borrador local', async () => {
    const h = harness({ falla: true, fallaLocal: true });
    await h.load();
    h.input('nombre_negocio', 'Mi negocio');
    await h.click({ accion: 'guardar' });
    assert.match(h.root.innerHTML, /No se pudo guardar ni en la nube ni en este dispositivo/);
});

test('si no se puede cargar, no permite editar una versión vacía', async () => {
    const h = harness({ fallaCarga: true });
    await h.load();
    assert.match(h.root.innerHTML, /No se pudo cargar tu proyecto/);
    assert.match(h.root.innerHTML, /Reintentar/);
    assert.doesNotMatch(h.root.innerHTML, /data-campo/);
});

test('mantiene pendientes las ediciones realizadas durante el guardado', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ esperarGuardado: espera });
    await h.load();
    h.input('nombre_negocio', 'Primera versión');
    const saving = h.click({ accion: 'guardar' });
    await saving;
    h.input('nombre_negocio', 'Segunda versión');
    resolver();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.writes[0].data.module_1.nombre_negocio.answer, 'Primera versión');
    assert.equal(h.store.size, 1);
    assert.match(h.root.innerHTML, /nuevas ediciones pendientes/);
});

test('ofrece recuperar borrador antes de permitir guardar', async () => {
    const h = harness({ borrador: { 1: { nombre_negocio: { answer: 'Borrador' } } } });
    await h.load();
    assert.match(h.root.innerHTML, /Recuperar borrador/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes.length, 0);
    await h.click({ accion: 'recuperar' });
    assert.match(h.root.innerHTML, /Borrador/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_1.nombre_negocio.answer, 'Borrador');
});

test('la vista previa escapa HTML ingresado y calcula progreso', async () => {
    const h = harness();
    await h.load();
    h.input('nombre_negocio', '<script>alert(1)</script>');
    await h.click({ etapa: '1' });
    assert.match(h.root.innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(h.root.innerHTML, /<script>/);
    const result = h.context.testModule.progreso({ 1: { nombre_negocio: { answer: 'Nombre' } } });
    assert.equal(result.completados, 1);
    assert.equal(result.total, 21);
    assert.equal(result.porcentaje, 5);
});

test('el proyecto incluye las preguntas de valores, FODA y contenido de la primera semana', async () => {
    const h = harness();
    await h.load();
    const campos = h.context.testModule.etapas.map(etapa => etapa.campos.map(([clave]) => clave));
    assert.deepEqual(Array.from(campos[0]), ['nombre_negocio', 'eslogan', 'descripcion', 'mision', 'vision', 'valores']);
    assert.deepEqual(Array.from(campos[1]), ['cliente_ideal', 'competencia', 'propuesta_valor', 'fortalezas', 'oportunidades', 'debilidades', 'amenazas']);
    assert.deepEqual(Array.from(campos[3]), ['canales_venta', 'estrategia_redes', 'contenido_semana', 'campaña_lanzamiento']);
    assert.equal(new Set(campos.flat()).size, 21);
    await h.click({ etapa: '1' });
    assert.match(h.root.innerHTML, /Pregunta 1 de 7/);
    assert.match(h.root.innerHTML, /Fortalezas \(FODA\)/);
    assert.match(h.root.innerHTML, /Amenazas \(FODA\)/);
    h.input('fortalezas', 'Receta casera');
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_2.fortalezas.answer, 'Receta casera');
    const antiguo = harness({ remoto: { module_1: { nombre_negocio: { answer: 'Aurora', approved: true } }, module_4: { estrategia_redes: { answer: 'Instagram' } } } });
    await antiguo.load();
    assert.match(antiguo.root.innerHTML, /2 de 21 respuestas/);
    assert.equal(antiguo.writes.length, 0);
});

test('el administrador cuenta los mismos campos que el estudio', () => {
    const admin = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const structure = admin.match(/const projectStructure = (\{[\s\S]*?\n\s*\});/);
    assert.ok(structure, 'No se encontró la estructura de proyectos del administrador');
    const fields = vm.runInNewContext(`(${structure[1]})`);
    const h = harness();
    h.context.testModule.etapas.forEach((etapa, index) => {
        assert.deepEqual(Object.keys(fields[index + 1].fields), Array.from(etapa.campos, campo => campo[0]));
    });
});

test('la revisión administrativa acepta respuestas cortas y escapa el contenido', async () => {
    const admin = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const start = admin.indexOf('        async function reviewProject(projectId)');
    const end = admin.indexOf('        async function saveProjectFeedback(', start);
    assert.ok(start >= 0 && end > start);
    let modal;
    const context = {
        db: {},
        doc: () => ({}),
        getDoc: async () => ({
            exists: true,
            data: () => ({
                module_1: {
                    nombre_negocio: { answer: 'Pan', approved: true },
                    descripcion: { answer: '<img src=x onerror=alert(1)>', approved: true }
                }
            })
        }),
        getDocs: async () => ({ empty: true }),
        query: () => ({}), collection: () => ({}), where: () => ({}), limit: () => ({}),
        document: { createElement: () => ({}), body: { appendChild: element => { modal = element; } } },
        loadProjectFeedback() {},
        console,
        alert: message => { throw new Error(message); }
    };
    const escapeStart = admin.indexOf('        function escapeProjectText(text)');
    const escapeEnd = admin.indexOf('        async function loadProjects()', escapeStart);
    vm.runInNewContext(admin.slice(escapeStart, escapeEnd) + admin.slice(start, end) + '\nthis.reviewProject = reviewProject;', context);
    await context.reviewProject("estudiante' onclick='alert(1)@example.test");
    assert.match(modal.innerHTML, /NOMBRE NEGOCIO<\/strong>/);
    assert.doesNotMatch(modal.innerHTML, /NOMBRE NEGOCIO<\/strong> ✅/);
    assert.match(modal.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(modal.innerHTML, /<img src=x/);
    assert.match(modal.innerHTML, /data-project-id="estudiante&#39; onclick=&#39;alert\(1\)@example.test"/);
    assert.match(modal.innerHTML, /data-project-feedback[^>]*disabled/);
});

test('el estudiante puede consultar comentarios y se escapan sus contenidos', async () => {
    const h = harness({ comentario: '<img src=x onerror=alert(1)>\nRevisar gastos' });
    await h.load();
    h.input('nombre_negocio', 'Idea sin guardar');
    await h.click({ accion: 'cargar-comentario' });
    assert.match(h.root.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(h.root.innerHTML, /Revisar gastos/);
    assert.match(h.root.innerHTML, /Idea sin guardar/);
    assert.equal(h.store.size, 1);
    assert.equal(h.writes.length, 0);
    assert.equal(h.reads[1].collection, 'project_feedback');
});

test('distingue ausencia de comentarios de errores de lectura', async () => {
    const empty = harness();
    await empty.load();
    await empty.click({ accion: 'cargar-comentario' });
    assert.match(empty.root.innerHTML, /Todavía no hay comentarios/);
    const failed = harness({ fallaComentario: true });
    await failed.load();
    await failed.click({ accion: 'cargar-comentario' });
    assert.match(failed.root.innerHTML, /No se pudieron cargar los comentarios/);
    assert.doesNotMatch(failed.root.innerHTML, /Todavía no hay comentarios/);
});

test('no muestra comentarios que llegan después de cambiar la cuenta', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ comentario: 'Comentario privado', esperarComentario: espera });
    await h.load();
    await h.click({ accion: 'cargar-comentario' });
    h.cambiarAuth({ uid: 'otra-cuenta' });
    resolver();
    await new Promise(resolve => setImmediate(resolve));
    assert.doesNotMatch(h.root.innerHTML, /Comentario privado/);
    assert.match(h.root.innerHTML, /La sesión cambió/);
});

test('la carga de comentarios se limita al modal y evita sobrescribir si falla', async () => {
    const admin = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
    const start = admin.indexOf('        async function loadProjectFeedback(');
    const end = admin.indexOf('        function getStepDescription(', start);
    assert.ok(start >= 0 && end > start);
    let fail = false;
    const context = {
        db: {}, doc: () => ({}),
        getDoc: async () => {
            if (fail) throw new Error('sin conexión');
            return { exists: true, data: () => ({ feedback: 'Comentario existente' }) };
        },
        console: { error() {} }
    };
    vm.runInNewContext(admin.slice(start, end) + '\nthis.loadProjectFeedback = loadProjectFeedback;', context);
    function modal() {
        const elements = {
            '[data-project-feedback]': { value: '', disabled: true },
            '[data-project-id]': { disabled: true },
            '[data-feedback-state]': { textContent: '' }
        };
        return { elements, querySelector: selector => elements[selector] };
    }
    const first = modal();
    const second = modal();
    await context.loadProjectFeedback('primero', first);
    assert.equal(first.elements['[data-project-feedback]'].value, 'Comentario existente');
    assert.equal(first.elements['[data-project-id]'].disabled, false);
    assert.equal(second.elements['[data-project-feedback]'].value, '');
    fail = true;
    await context.loadProjectFeedback('segundo', second);
    assert.equal(second.elements['[data-project-id]'].disabled, true);
    assert.match(second.elements['[data-feedback-state]'].textContent, /No se pudieron cargar/);
});

test('calcula inversión y equilibrio con centavos, sin redondear hacia abajo', () => {
    const { calcularFinanzas } = harness().context.testModule;
    const r = calcularFinanzas({
        inversiones: [{ nombre: 'Horno', cantidad: '2', costo: '125,50' }, { nombre: 'Mesa', cantidad: '1', costo: '30.25' }],
        precio: '5.00', costo: '2.10', fijos: '100'
    });
    assert.equal(r.total, 28125);
    assert.equal(r.incompletas, false);
    assert.equal(r.contribucion, 290);
    assert.equal(r.equilibrio, 35);
});

test('no calcula equilibrio sin datos válidos o con margen no positivo', () => {
    const { calcularFinanzas } = harness().context.testModule;
    for (const [precio, costo, fijos] of [['', '1', '20'], ['1', '1', '20'], ['1', '2', '20'], ['1.234', '0', '20'], ['5', '2', '-1']]) {
        assert.equal(calcularFinanzas({ inversiones: [], precio, costo, fijos }).equilibrio, null);
    }
    const r = calcularFinanzas({ inversiones: [{ nombre: 'Horno', cantidad: '1', costo: '' }], precio: '', costo: '', fijos: '' });
    assert.equal(r.incompletas, true);
});

test('guarda y recupera datos financieros sin sobrescribir los anteriores', async () => {
    const remoto = { module_5: { inversion_inicial: { answer: 'Equipo anterior' }, prod_0_costo: { answer: '10' } } };
    const h = harness({ remoto });
    await h.load();
    await h.click({ etapa: '4' });
    await h.click({ accion: 'agregar-inversion', categoria: 'equipos' });
    h.inputFinanza('nombre', 'Horno', '0');
    h.inputFinanza('cantidad', '2', '0');
    h.inputFinanza('costo', '100.50', '0');
    h.inputFinanza('precio', '5');
    h.inputFinanza('costo', '2');
    h.inputFinanza('fijos', '10');
    await h.click({ accion: 'guardar' });
    const saved = h.writes[0].data.module_5;
    assert.equal(saved.inversion_inicial, undefined);
    assert.equal(saved.prod_0_costo, undefined);
    assert.match(saved.plan_financiero.answer, /Inversión total: \$201\.00/);
    assert.match(saved.plan_financiero.answer, /4 unidades al mes/);
    assert.equal(saved.plan_financiero.valores.inversiones[0].nombre, 'Horno');
    const restored = harness({ remoto: { module_5: { ...remoto.module_5, ...saved } } });
    await restored.load();
    await restored.click({ etapa: '4' });
    assert.match(restored.root.innerHTML, /value="Horno"/);
    assert.match(restored.root.innerHTML, /4 unidades al mes/);
});

test('conserva borrador de cambios financieros durante un guardado pendiente', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ esperarGuardado: espera });
    await h.load();
    await h.click({ etapa: '4' });
    h.inputFinanza('precio', '5');
    await h.click({ accion: 'guardar' });
    h.inputFinanza('precio', '7');
    resolver();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.writes[0].data.module_5.plan_financiero.valores.precio, '5');
    assert.equal(h.store.size, 1);
    assert.match(h.root.innerHTML, /nuevas ediciones pendientes/);
});

test('recupera un borrador financiero y no presenta totales incompletos como definitivos', async () => {
    const valores = { inversiones: [{ nombre: 'Horno', cantidad: '2', costo: '' }], precio: '5', costo: '', fijos: '10' };
    const h = harness({ borrador: { 5: { plan_financiero: { valores } } } });
    await h.load();
    await h.click({ accion: 'recuperar' });
    await h.click({ etapa: '4' });
    assert.match(h.root.innerHTML, /faltan datos o hay valores inválidos/);
    assert.doesNotMatch(h.root.innerHTML, /Inversión total:/);
    assert.doesNotMatch(h.root.innerHTML, /Punto de equilibrio estimado:/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_5.plan_financiero.valores.inversiones[0].nombre, 'Horno');
});

test('limita el número de elementos de inversión a cincuenta', async () => {
    const h = harness();
    await h.load();
    await h.click({ etapa: '4' });
    for (let i = 0; i < 51; i++) await h.click({ accion: 'agregar-inversion', categoria: 'equipos' });
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_5.plan_financiero.valores.inversiones.length, 50);
});

test('desglosa las tres inversiones y calcula subtotales y total exactos', async () => {
    const h = harness();
    await h.load();
    await h.click({ etapa: '4' });
    const valores = [
        ['equipos', 'Horno', '2', '125.50'],
        ['materia_prima', 'Harina', '3', '4.25'],
        ['marketing', 'Anuncios', '1', '20']
    ];
    for (const [indice, [categoria, nombre, cantidad, costo]] of valores.entries()) {
        await h.click({ accion: 'agregar-inversion', categoria });
        h.inputFinanza('nombre', nombre, String(indice));
        h.inputFinanza('cantidad', cantidad, String(indice));
        h.inputFinanza('costo', costo, String(indice));
    }
    await h.click({ accion: 'guardar' });
    const plan = h.writes[0].data.module_5.plan_financiero;
    assert.match(plan.answer, /Inversión en equipos: Subtotal: \$251\.00/);
    assert.match(plan.answer, /Inversión en materia prima: Subtotal: \$12\.75/);
    assert.match(plan.answer, /Inversión en marketing: Subtotal: \$20\.00/);
    assert.match(plan.answer, /Inversión total: \$283\.75/);
    const restored = harness({ remoto: { module_5: { plan_financiero: plan } } });
    await restored.load();
    await restored.click({ etapa: '4' });
    assert.match(restored.root.innerHTML, /Inversión en materia prima/);
    assert.match(restored.root.innerHTML, /value="Harina"/);
    assert.match(restored.root.innerHTML, /Inversión total: \$283\.75/);
});

test('conserva y permite clasificar inversiones anteriores sin categoría', async () => {
    const valores = { inversiones: [{ nombre: 'Horno', cantidad: '1', costo: '90' }], precio: '', costo: '', fijos: '' };
    const h = harness({ remoto: { module_5: { plan_financiero: { answer: 'Anterior', valores } } } });
    await h.load();
    await h.click({ etapa: '4' });
    assert.match(h.root.innerHTML, /Elementos anteriores sin clasificar/);
    assert.match(h.root.innerHTML, /Inversión sin clasificar: Subtotal: \$90\.00/);
    assert.equal(h.writes.length, 0);
    h.categoria(0, 'equipos');
    assert.doesNotMatch(h.root.innerHTML, /Elementos anteriores sin clasificar/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_5.plan_financiero.valores.inversiones[0].categoria, 'equipos');
    assert.match(h.writes[0].data.module_5.plan_financiero.answer, /Inversión en equipos: Subtotal: \$90\.00/);
});

test('no muestra como definitivos los subtotales ni total con datos incompletos', () => {
    const { calcularFinanzas } = harness().context.testModule;
    const r = calcularFinanzas({ inversiones: [
        { categoria: 'equipos', nombre: 'Horno', cantidad: '1', costo: '20' },
        { categoria: 'equipos', nombre: 'Mesa', cantidad: '', costo: '15' },
        { categoria: 'marketing', nombre: 'Anuncio', cantidad: '1', costo: '5' }
    ], precio: '', costo: '', fijos: '' });
    assert.equal(r.incompletas, true);
    assert.equal(r.categorias.equipos.incompletas, true);
    assert.equal(r.categorias.marketing.incompletas, false);
    assert.equal(r.categorias.marketing.total, 500);
});

test('la vista previa se actualiza con inversiones aún no guardadas', async () => {
    const h = harness();
    await h.load();
    await h.click({ etapa: '4' });
    await h.click({ accion: 'agregar-inversion', categoria: 'marketing' });
    h.inputFinanza('nombre', 'Campaña', '0');
    h.inputFinanza('cantidad', '2', '0');
    h.inputFinanza('costo', '10', '0');
    await h.click({ accion: 'vista' });
    assert.match(h.root.innerHTML, /Inversión en marketing: Subtotal: \$20\.00/);
    assert.match(h.root.innerHTML, /Inversión total: \$20\.00/);
    assert.equal(h.writes.length, 0);
});

test('desglosa gastos mensuales y añade la cuota al equilibrio', async () => {
    const h = harness();
    await h.load();
    await h.click({ etapa: '4' });
    for (const [indice, [nombre, monto]] of [['Arriendo', '250'], ['Servicios básicos', '50.50']].entries()) {
        await h.click({ accion: 'agregar-gasto' });
        h.inputGasto(indice, 'nombre', nombre);
        h.inputGasto(indice, 'monto', monto);
    }
    h.inputFinanza('precio', '5');
    h.inputFinanza('costo', '2');
    h.prestamo(true);
    h.inputFinanza('cuotaPrestamo', '100');
    await h.click({ accion: 'vista' });
    assert.match(h.root.innerHTML, /Total mensual para cubrir: \$400\.50/);
    assert.match(h.root.innerHTML, /Punto de equilibrio estimado: 134 unidades al mes/);
    await h.click({ accion: 'guardar' });
    const plan = h.writes[0].data.module_5.plan_financiero;
    assert.match(plan.answer, /Cuota mensual del préstamo: \$100\.00/);
    const restaurado = harness({ remoto: { module_5: { plan_financiero: plan } } });
    await restaurado.load();
    await restaurado.click({ etapa: '4' });
    assert.match(restaurado.root.innerHTML, /value="Arriendo"/);
    assert.match(restaurado.root.innerHTML, /value="100"/);
    assert.match(restaurado.root.innerHTML, /134 unidades al mes/);
    restaurado.prestamo(false);
    await restaurado.click({ accion: 'vista' });
    assert.match(restaurado.root.innerHTML, /Total mensual para cubrir: \$300\.50/);
    assert.match(restaurado.root.innerHTML, /101 unidades al mes/);
    restaurado.prestamo(true);
    assert.match(restaurado.root.innerHTML, /134 unidades al mes/);
});

test('no calcula equilibrio si gastos o cuota están incompletos o son inválidos', () => {
    const { calcularFinanzas } = harness().context.testModule;
    const base = { inversiones: [], precio: '5', costo: '2', gastosFijos: [{ nombre: 'Arriendo', monto: '100' }] };
    for (const variacion of [
        { gastosFijos: [] }, { gastosFijos: [{ nombre: '', monto: '100' }] },
        { gastosFijos: [{ nombre: 'Arriendo', monto: '' }] },
        { gastosFijos: [{ nombre: 'Arriendo', monto: '-1' }] },
        { tienePrestamo: true, cuotaPrestamo: '' }, { tienePrestamo: true, cuotaPrestamo: '-20' }
    ]) assert.equal(calcularFinanzas({ ...base, ...variacion }).equilibrio, null);
    assert.equal(calcularFinanzas({ ...base, tienePrestamo: false, cuotaPrestamo: '-20' }).equilibrio, 34);
    assert.equal(calcularFinanzas({ ...base, gastosFijos: [{ nombre: 'Sin gastos', monto: '0' }] }).equilibrio, 0);
});

test('conserva el total antiguo y advierte que no debe duplicarse al desglosar', async () => {
    const h = harness({ remoto: { module_5: { plan_financiero: { valores: { inversiones: [], precio: '5', costo: '2', fijos: '90' } } } } });
    await h.load();
    await h.click({ etapa: '4' });
    assert.match(h.root.innerHTML, /Total anterior sin desglosar/);
    assert.match(h.root.innerHTML, /borra este valor para no duplicarlo/);
    assert.match(h.root.innerHTML, /30 unidades al mes/);
    await h.click({ accion: 'agregar-gasto' });
    h.inputGasto(0, 'nombre', 'Arriendo');
    h.inputGasto(0, 'monto', '90');
    h.inputFinanza('fijos', '');
    await h.click({ accion: 'guardar' });
    const valores = h.writes[0].data.module_5.plan_financiero.valores;
    assert.equal(valores.fijos, '');
    assert.equal(valores.gastosFijos[0].monto, '90');
    assert.match(h.writes[0].data.module_5.plan_financiero.answer, /30 unidades al mes/);
});

test('recupera borrador de gastos y préstamo sin sincronizar automáticamente', async () => {
    const valores = { inversiones: [], precio: '10', costo: '5', gastosFijos: [{ nombre: 'Arriendo', monto: '200' }], tienePrestamo: true, cuotaPrestamo: '50' };
    const h = harness({ borrador: { 5: { plan_financiero: { valores } } } });
    await h.load();
    await h.click({ accion: 'recuperar' });
    await h.click({ etapa: '4' });
    assert.match(h.root.innerHTML, /50 unidades al mes/);
    assert.equal(h.writes.length, 0);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_5.plan_financiero.valores.cuotaPrestamo, '50');
});

test('mantiene cambios de gastos en el borrador cuando falla el guardado', async () => {
    const h = harness({ falla: true });
    await h.load();
    await h.click({ etapa: '4' });
    await h.click({ accion: 'agregar-gasto' });
    h.inputGasto(0, 'nombre', 'Servicios');
    h.inputGasto(0, 'monto', '45');
    h.prestamo(true);
    h.inputFinanza('cuotaPrestamo', '30');
    await h.click({ accion: 'guardar' });
    const borrador = JSON.parse([...h.store.values()][0]);
    assert.equal(borrador.datos[5].plan_financiero.valores.gastosFijos[0].monto, '45');
    assert.equal(borrador.datos[5].plan_financiero.valores.cuotaPrestamo, '30');
    assert.match(h.root.innerHTML, /No se pudo guardar en la nube/);
});

test('eliminar gastos actualiza el cálculo y persiste la eliminación', async () => {
    const valores = { inversiones: [], precio: '5', costo: '2', gastosFijos: [{ nombre: 'Arriendo', monto: '90' }, { nombre: 'Servicios', monto: '30' }] };
    const h = harness({ remoto: { module_5: { plan_financiero: { valores } } } });
    await h.load();
    await h.click({ etapa: '4' });
    await h.click({ accion: 'quitar-gasto', indice: '1' });
    assert.match(h.root.innerHTML, /30 unidades al mes/);
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes[0].data.module_5.plan_financiero.valores.gastosFijos.length, 1);
    assert.doesNotMatch(h.writes[0].data.module_5.plan_financiero.answer, /Servicios/);
});

test('descarga las respuestas actuales y el desglose financiero sin guardarlas', async () => {
    const h = harness();
    await h.load();
    h.input('nombre_negocio', 'Panadería Aurora');
    await h.click({ etapa: '4' });
    await h.click({ accion: 'agregar-inversion', categoria: 'materia_prima' });
    h.inputFinanza('nombre', 'Harina', '0');
    h.inputFinanza('cantidad', '2', '0');
    h.inputFinanza('costo', '10', '0');
    await h.click({ accion: 'agregar-gasto' });
    h.inputGasto(0, 'nombre', 'Arriendo');
    h.inputGasto(0, 'monto', '100');
    h.prestamo(true);
    h.inputFinanza('cuotaPrestamo', '20');
    h.inputFinanza('precio', '5');
    h.inputFinanza('costo', '2');
    await h.click({ accion: 'vista' });
    assert.match(h.root.innerHTML, /Descargar plan \(\.txt\)/);
    await h.click({ accion: 'descargar-plan' });
    assert.equal(h.downloads.length, 1);
    assert.equal(h.downloads[0].filename, 'mi-plan-de-emprendimiento.txt');
    assert.equal(h.downloads[0].blob.type, 'text/plain;charset=utf-8');
    const contenido = await h.downloads[0].blob.text();
    assert.match(contenido, /cambios que aún no se han guardado en la nube/);
    assert.match(contenido, /Panadería Aurora/);
    assert.match(contenido, /1\. IDENTIDAD/);
    assert.match(contenido, /5\. FINANZAS/);
    assert.match(contenido, /Eslogan:\r\nPendiente/);
    assert.match(contenido, /Inversión en materia prima: Subtotal: \$20\.00/);
    assert.match(contenido, /Cuota mensual del préstamo: \$20\.00/);
    assert.match(contenido, /Punto de equilibrio estimado: 40 unidades al mes/);
    assert.match(contenido, /sin impuestos ni costos no incluidos/);
    assert.equal(h.writes.length, 0);
    assert.equal(h.store.size, 1);
});

test('no descarga mientras hay un borrador pendiente de decisión', async () => {
    const h = harness({ borrador: { 1: { nombre_negocio: { answer: 'Borrador' } } } });
    await h.load();
    await h.click({ accion: 'descargar-plan' });
    assert.equal(h.downloads.length, 0);
});

test('avisa cuando no se puede preparar la descarga', async () => {
    const h = harness({ fallaDescarga: true });
    await h.load();
    await h.click({ accion: 'descargar-plan' });
    assert.match(h.root.querySelector('[data-estado]').textContent, /No se pudo preparar la descarga/);
    assert.equal(h.downloads.length, 0);
});

test('descarga incompletos sin inventar cifras y marca versión guardada', async () => {
    const valores = { inversiones: [], precio: '5', costo: '2', gastosFijos: [{ nombre: 'Arriendo', monto: '' }], tienePrestamo: true, cuotaPrestamo: '' };
    const h = harness({ remoto: { module_5: { plan_financiero: { valores } } } });
    await h.load();
    await h.click({ accion: 'descargar-plan' });
    const contenido = await h.downloads[0].blob.text();
    assert.match(contenido, /Copia de las respuestas disponibles/);
    assert.match(contenido, /Cuota mensual del préstamo: pendiente o inválida/);
    assert.match(contenido, /Punto de equilibrio pendiente/);
    assert.doesNotMatch(contenido, /Punto de equilibrio estimado: \d/);
});

test('la orientación de etapa cambia al completar o borrar una respuesta', async () => {
    const h = harness();
    await h.load();
    assert.match(h.root.innerHTML, /Puedes continuar con Nombre del negocio/);
    h.input('nombre_negocio', 'Panadería');
    assert.match(h.root.querySelector('[data-orientacion-etapa]').textContent, /Puedes continuar con Eslogan/);
    h.input('nombre_negocio', '   ');
    assert.match(h.root.querySelector('[data-orientacion-etapa]').textContent, /Puedes continuar con Nombre del negocio/);
    const completos = { 1: Object.fromEntries(h.context.testModule.etapas[0].campos.map(([clave]) => [clave, { answer: 'Respuesta' }])) };
    assert.match(h.context.testModule.orientacionEtapa(completos, 0), /Ya escribiste todas las respuestas/);
    assert.doesNotMatch(h.context.testModule.orientacionEtapa(completos, 0), /aprobado|validado/);
});

test('la orientación financiera detecta errores, préstamos y elementos sin clasificar', () => {
    const { orientacionFinanzas } = harness().context.testModule;
    const base = { inversiones: [{ nombre: 'Horno', cantidad: '1', costo: '' }], gastosFijos: [{ nombre: '', monto: '50' }], tienePrestamo: true, cuotaPrestamo: '', precio: '2', costo: '3' };
    const sugerencias = Array.from(orientacionFinanzas(base)).join('\n');
    assert.match(sugerencias, /inversión que tengan datos incompletos/);
    assert.match(sugerencias, /sin clasificar/);
    assert.match(sugerencias, /corrige el nombre y el monto/);
    assert.match(sugerencias, /cuota mensual válida/);
    assert.match(sugerencias, /precio debe superar el costo/);
    const listo = { inversiones: [{ categoria: 'equipos', nombre: 'Horno', cantidad: '1', costo: '100' }], gastosFijos: [{ nombre: 'Arriendo', monto: '50' }], tienePrestamo: true, cuotaPrestamo: '20', precio: '5', costo: '2' };
    assert.match(orientacionFinanzas(listo)[0], /el cálculo es una estimación/);
    assert.match(Array.from(orientacionFinanzas({ ...listo, gastosFijos: [], tienePrestamo: false })).join('\n'), /Registra tus gastos fijos/);
});

test('la orientación financiera se actualiza al editar y sin guardar el proyecto', async () => {
    const h = harness();
    await h.load();
    await h.click({ etapa: '4' });
    assert.match(h.root.innerHTML, /Qué revisar en tus finanzas/);
    await h.click({ accion: 'agregar-gasto' });
    h.inputGasto(0, 'nombre', 'Arriendo');
    h.inputGasto(0, 'monto', '100');
    h.inputFinanza('precio', '5');
    h.inputFinanza('costo', '2');
    const guia = h.root.querySelector('[data-orientacion-finanzas]').innerHTML;
    assert.match(guia, /Si necesitas inversión inicial/);
    assert.doesNotMatch(guia, /precio de venta y un costo variable válidos/);
    assert.doesNotMatch(guia, /Registra tus gastos fijos/);
    assert.equal(h.writes.length, 0);
});

test('exige una cuenta Firebase correspondiente antes de leer el proyecto', async () => {
    for (const firebaseEmail of [null, 'otro@example.test']) {
        const h = harness({ firebaseEmail });
        await h.load();
        assert.equal(h.reads.length, 0);
        assert.doesNotMatch(h.root.innerHTML, /data-campo/);
        assert.match(h.root.innerHTML, firebaseEmail ? /no coincide con la sesión del portal/ : /sesión de Firebase no está activa/);
        h.auth.email = 'ESTUDIANTE@example.test';
        await h.click({ accion: 'reintentar' });
        assert.equal(h.reads.length, 1);
        assert.match(h.root.innerHTML, /Nombre del negocio/);
    }
});

test('impide guardar si cambia la identidad y conserva el borrador', async () => {
    const h = harness();
    await h.load();
    h.input('nombre_negocio', 'Panadería');
    h.auth.email = 'otro@example.test';
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes.length, 0);
    assert.equal(h.store.size, 1);
    assert.match(h.root.innerHTML, /La sesión cambió/);
    assert.doesNotMatch(h.root.innerHTML, /Panadería/);
    h.auth.email = 'estudiante@example.test';
    await h.click({ accion: 'reintentar' });
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes.length, 1);
    assert.equal(h.writes[0].data.module_1.nombre_negocio.answer, 'Panadería');
});

test('requiere verificar correo antes de leer y permite enviar enlace y reintentar', async () => {
    const h = harness({ emailVerificado: false });
    await h.load();
    assert.equal(h.reads.length, 0);
    assert.match(h.root.innerHTML, /Verifica tu correo/);
    await h.click({ accion: 'enviar-verificacion' });
    assert.equal(h.envios(), 1);
    assert.match(h.root.querySelector('[data-verificacion-estado]').textContent, /Enviamos un enlace/);
    h.auth.emailVerified = true;
    await h.click({ accion: 'reintentar' });
    assert.equal(h.reads.length, 1);
    assert.match(h.root.innerHTML, /Nombre del negocio/);
});

test('refresca token cuando la verificación se confirma al consultar Firebase', async () => {
    const h = harness({ emailVerificado: false, verificaAlActualizar: true });
    await h.load();
    assert.equal(h.reads.length, 1);
    assert.equal(h.auth.tokenRefreshes, 1);
});

test('avisa cuando no se puede enviar el enlace de verificación', async () => {
    const h = harness({ emailVerificado: false, fallaVerificacion: true });
    await h.load();
    await h.click({ accion: 'enviar-verificacion' });
    assert.match(h.root.querySelector('[data-verificacion-estado]').textContent, /No se pudo enviar/);
    assert.equal(h.reads.length, 0);
});

test('si deja de estar verificado, no guarda y mantiene el borrador', async () => {
    const h = harness();
    await h.load();
    h.input('nombre_negocio', 'Panadería');
    h.auth.emailVerified = false;
    await h.click({ accion: 'guardar' });
    assert.equal(h.writes.length, 0);
    assert.equal(h.store.size, 1);
    assert.match(h.root.innerHTML, /La sesión cambió/);
    assert.doesNotMatch(h.root.innerHTML, /Panadería/);
});

test('oculta el proyecto al cambiar de cuenta y restaura el borrador solo con el mismo UID', async () => {
    const h = harness();
    await h.load();
    h.input('nombre_negocio', 'Idea privada');
    h.cambiarAuth({ uid: 'otra-cuenta' });
    assert.doesNotMatch(h.root.innerHTML, /Idea privada/);
    assert.match(h.root.innerHTML, /La sesión cambió/);
    await h.click({ accion: 'reintentar' });
    assert.doesNotMatch(h.root.innerHTML, /Idea privada/);
    assert.equal(h.store.size, 1);
    h.cambiarAuth({ uid: 'student-uid' });
    await h.click({ accion: 'reintentar' });
    assert.match(h.root.innerHTML, /Idea privada/);
});

test('no muestra la lectura anterior si la cuenta cambia durante la carga', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ remoto: { module_1: { nombre_negocio: { answer: 'Información privada' } } }, esperarCarga: espera });
    const carga = h.load();
    await new Promise(resolve => setImmediate(resolve));
    h.cambiarAuth({ uid: 'otra-cuenta' });
    resolver();
    await carga;
    assert.doesNotMatch(h.root.innerHTML, /Información privada/);
    assert.match(h.root.innerHTML, /La sesión cambió/);
    h.cambiarAuth({ uid: 'student-uid' });
    await h.click({ accion: 'reintentar' });
    assert.match(h.root.innerHTML, /Información privada/);
});

test('no vuelve a mostrar los datos al completar un guardado después de cambiar de cuenta', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ esperarGuardado: espera });
    await h.load();
    h.input('nombre_negocio', 'Idea privada');
    await h.click({ accion: 'guardar' });
    h.cambiarAuth({ uid: 'otra-cuenta' });
    resolver();
    await new Promise(resolve => setImmediate(resolve));
    assert.doesNotMatch(h.root.innerHTML, /Idea privada/);
    assert.match(h.root.innerHTML, /La sesión cambió/);
    h.cambiarAuth({ uid: 'student-uid' });
    await h.click({ accion: 'reintentar' });
    assert.match(h.root.innerHTML, /Idea privada/);
});

test('no inicia un guardado si la cuenta cambia durante la comprobación de autenticación', async () => {
    let resolver;
    const espera = new Promise(resolve => { resolver = resolve; });
    const h = harness({ esperarActualizacion: espera, verificaAlActualizar: true });
    await h.load();
    h.input('nombre_negocio', 'Idea privada');
    h.auth.emailVerified = false;
    await h.click({ accion: 'guardar' });
    h.cambiarAuth({ uid: 'otra-cuenta' });
    h.cambiarAuth({ uid: 'student-uid' });
    resolver();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.writes.length, 0);
    assert.equal(h.store.size, 1);
    assert.doesNotMatch(h.root.innerHTML, /Idea privada/);
    await h.click({ accion: 'reintentar' });
    assert.match(h.root.innerHTML, /Idea privada/);
});

test('al volver al asistente comprueba también la sesión del portal', async () => {
    const h = harness();
    await h.load();
    h.input('nombre_negocio', 'Idea privada');
    h.cambiarSesion('otra@example.test');
    await h.load();
    assert.doesNotMatch(h.root.innerHTML, /Idea privada/);
    assert.equal(h.store.size, 1);
    h.cambiarSesion('estudiante@example.test');
    await h.click({ accion: 'reintentar' });
    assert.match(h.root.innerHTML, /Idea privada/);
});
