const esc = valor => String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const accionesCopiloto = [
    { id: 'ideas', icono: 'fa-lightbulb', titulo: 'Dame ideas', detalle: 'Para empezar esta pregunta', pensando: 'Buscando ideas para ti…' },
    { id: 'mejorar', icono: 'fa-wand-magic-sparkles', titulo: 'Mejora mi respuesta', detalle: '3 versiones con el tono que elijas', pensando: 'Puliendo tu respuesta…' },
    { id: 'preguntas', icono: 'fa-circle-question', titulo: 'Hazme preguntas', detalle: 'Modo coach: tú descubres la respuesta', pensando: 'Preparando preguntas para ti…' },
    { id: 'ejemplo', icono: 'fa-book-open', titulo: 'Ver un ejemplo', detalle: 'De un negocio como el tuyo', pensando: 'Buscando un ejemplo…' },
    { id: 'revisar_etapa', icono: 'fa-clipboard-check', titulo: 'Revisar esta etapa', detalle: 'Puntaje y próximos pasos', pensando: 'Revisando tu etapa…' },
    { id: 'revisar_plan', icono: 'fa-chart-pie', titulo: 'Revisar todo mi plan', detalle: 'Coherencia entre etapas', pensando: 'Revisando todo tu plan…' },
    { id: 'finanzas', icono: 'fa-calculator', titulo: 'Explicar mis finanzas', detalle: 'Qué significan tus cifras', pensando: 'Analizando tus cifras…', soloFinanzas: true }
];

export const tonosCopiloto = [['sencillo', 'Sencillo'], ['profesional', 'Profesional'], ['inspirador', 'Inspirador']];

const inline = texto => {
    const limpio = (String(texto).match(/\*\*/g) || []).length % 2 === 1 ? String(texto).replace(/\*\*/g, '') : texto;
    return esc(limpio).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
};

// Sugerencias de «qué hacer después», calculadas con lo que el estudiante ya escribió (nunca inventadas por el modelo).
export function siguientesAcciones(accion, contexto) {
    const { tieneRespuesta, etapaConRespuestas, planConRespuestas, enFinanzas } = contexto;
    const porAccion = {
        ideas: [tieneRespuesta ? 'mejorar' : 'preguntas', 'ejemplo'],
        mejorar: ['preguntas', 'revisar_etapa'],
        preguntas: ['ideas', 'ejemplo'],
        ejemplo: [tieneRespuesta ? 'mejorar' : 'ideas', 'preguntas'],
        revisar_etapa: ['revisar_plan', 'ideas'],
        revisar_plan: ['revisar_etapa', 'preguntas'],
        finanzas: ['revisar_etapa'],
        chat: ['ideas', 'preguntas']
    };
    const aplicable = id => {
        if (id === 'mejorar') return tieneRespuesta;
        if (id === 'revisar_etapa') return etapaConRespuestas;
        if (id === 'revisar_plan') return planConRespuestas;
        if (id === 'finanzas') return enFinanzas;
        return true;
    };
    return (porAccion[accion] || []).filter(id => id !== accion && aplicable(id)).slice(0, 3);
}

export function formatearTexto(texto) {
    let html = '';
    let enLista = false;
    for (const linea of String(texto || '').split(/\r?\n/)) {
        const item = linea.match(/^\s*[-•*]\s+(.+)$/);
        if (item) {
            if (!enLista) { html += '<ul>'; enLista = true; }
            html += `<li>${inline(item[1])}</li>`;
        } else {
            if (enLista) { html += '</ul>'; enLista = false; }
            if (linea.trim()) html += `<p>${inline(linea)}</p>`;
        }
    }
    return enLista ? `${html}</ul>` : html;
}

export function resumenPlan(datos, etapas, soloEtapa) {
    const items = [];
    etapas.forEach((etapa, indice) => {
        if (soloEtapa !== undefined && soloEtapa !== indice) return;
        etapa.campos.forEach(([clave, titulo]) => {
            items.push({ etapa: etapa.titulo, campo: titulo, respuesta: String(datos[indice + 1]?.[clave]?.answer || '').trim() });
        });
    });
    return items;
}

function puntaje(valor) {
    return `<div class="copilot-puntaje" role="img" aria-label="Puntaje ${valor} de 5">${[1, 2, 3, 4, 5].map(n => `<span class="${n <= valor ? 'is-on' : ''}"></span>`).join('')}<strong>${valor}/5</strong></div>`;
}

function evaluacion(datos) {
    const lista = (titulo, items, clase) => items.length ? `<div class="copilot-eval-bloque ${clase}"><strong>${titulo}</strong><ul>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ul></div>` : '';
    return `<div class="copilot-eval"><div class="copilot-eval-cabecera"><span>Revisión de Charlotte</span>${puntaje(datos.puntaje)}</div>
        ${lista('Lo que ya funciona', datos.fortalezas, 'es-bien')}${lista('Para mejorar', datos.mejorar, 'es-mejorar')}
        ${datos.siguiente ? `<p class="copilot-eval-siguiente"><strong>Tu siguiente paso:</strong> ${esc(datos.siguiente)}</p>` : ''}</div>`;
}

function mensaje(m, indice, esUltimo, deshabilitado) {
    if (m.rol === 'user') {
        return `<div class="copilot-msg copilot-msg-user"><p>${esc(m.texto)}</p></div>`;
    }
    const mejoras = m.mejoras?.length ? `<div class="copilot-mejoras"><strong>Versiones que podrías usar</strong>${m.mejoras.map((mejora, j) =>
        `<div class="copilot-mejora"><p>${esc(mejora)}</p><button type="button" class="estudio-btn estudio-btn-secondary" data-accion="usar-mejora" data-mensaje="${indice}" data-mejora="${j}" ${deshabilitado ? 'disabled' : ''}>Usar esta versión</button></div>`).join('')}</div>` : '';
    const preguntas = m.preguntas?.length ? `<ol class="copilot-preguntas">${m.preguntas.map(p => `<li>${esc(p)}</li>`).join('')}</ol>` : '';
    const siguientes = esUltimo && m.siguientes?.length ? `<div class="copilot-seguimientos"><span class="copilot-seguimientos-titulo">¿Qué sigue?</span>${m.siguientes.map(id => {
        const accion = accionesCopiloto.find(item => item.id === id);
        return accion ? `<button type="button" class="copilot-chip" data-accion="ia" data-ia="${accion.id}" ${deshabilitado ? 'disabled' : ''}><i class="fas ${accion.icono}" aria-hidden="true"></i> ${esc(accion.titulo)}</button>` : '';
    }).join('')}</div>` : '';
    return `<div class="copilot-msg copilot-msg-ia ${m.error ? 'is-error' : ''}"><span class="copilot-avatar" aria-hidden="true"><i class="fas fa-wand-magic-sparkles"></i></span>
        <div class="copilot-burbuja">${formatearTexto(m.texto)}${preguntas}${mejoras}${m.evaluacion ? evaluacion(m.evaluacion) : ''}${siguientes}</div></div>`;
}

export function renderCopilot(vm) {
    const acciones = accionesCopiloto.filter(accion => !accion.soloFinanzas || vm.mostrarFinanzas);
    const bloqueado = vm.pensando || vm.deshabilitado;
    const bienvenida = `<div class="copilot-bienvenida"><h4>¡Hola${vm.nombre ? `, ${esc(vm.nombre)}` : ''}! Soy Charlotte</h4>
        <p>Soy tu copiloto de emprendimiento. Conozco tu plan y puedo ayudarte a:</p>
        <ul><li><strong>Pensar</strong> con ideas y preguntas, sin darte todo hecho</li><li><strong>Escribir</strong> mejores versiones de tus respuestas</li>
        <li><strong>Revisar</strong> cada etapa y todo tu plan con un puntaje</li><li><strong>Entender</strong> tus cifras de finanzas</li></ul>
        <p>Elige una acción o escríbeme lo que necesites.</p></div>`;
    const pensando = vm.pensando ? `<div class="copilot-msg copilot-msg-ia copilot-pensando" role="status"><span class="copilot-avatar" aria-hidden="true"><i class="fas fa-wand-magic-sparkles"></i></span>
        <div class="copilot-burbuja"><p>${esc(accionesCopiloto.find(a => a.id === vm.pensando)?.pensando || 'Charlotte está pensando…')}</p><span class="copilot-puntos" aria-hidden="true"><i></i><i></i><i></i></span></div></div>` : '';
    return `<aside class="estudio-copilot ${vm.abierto ? 'is-open' : ''}" data-copilot aria-label="Charlotte, tu copiloto de emprendimiento">
        <header class="copilot-cabecera"><span class="copilot-avatar copilot-avatar-grande" aria-hidden="true"><i class="fas fa-wand-magic-sparkles"></i></span>
            <div><strong>Charlotte</strong><small><span class="copilot-estado"></span> Copiloto de tu negocio</small></div>
            <div class="copilot-cabecera-acciones"><button type="button" class="copilot-icono" data-accion="limpiar-chat" aria-label="Borrar conversación" title="Borrar conversación" ${vm.mensajes.length ? '' : 'disabled'}><i class="fas fa-trash-can" aria-hidden="true"></i></button>
            <button type="button" class="copilot-icono copilot-cerrar" data-accion="cerrar-copilot" aria-label="Cerrar a Charlotte"><i class="fas fa-xmark" aria-hidden="true"></i></button></div></header>
        <div class="copilot-contexto"><i class="fas fa-location-crosshairs" aria-hidden="true"></i><span>Trabajando en <strong>${esc(vm.contexto.etapa)}</strong> › ${esc(vm.contexto.titulo)}</span></div>
        <div class="copilot-acciones ${vm.mensajes.length || vm.pensando ? 'is-compactas' : ''}" role="group" aria-label="Acciones de Charlotte">${acciones.map(accion =>
            `<button type="button" class="copilot-accion" data-accion="ia" data-ia="${accion.id}" ${bloqueado ? 'disabled' : ''}><i class="fas ${accion.icono}" aria-hidden="true"></i><span><strong>${esc(accion.titulo)}</strong><small>${esc(accion.detalle)}</small></span></button>`).join('')}</div>
        <div class="copilot-tono"><label for="copilot-tono">Tono al escribir</label><select id="copilot-tono" data-tono>${tonosCopiloto.map(([valor, titulo]) =>
            `<option value="${valor}" ${vm.tono === valor ? 'selected' : ''}>${titulo}</option>`).join('')}</select></div>
        <div class="copilot-chat" data-chat role="log" aria-live="polite" aria-label="Conversación con Charlotte">${vm.mensajes.length ? '' : bienvenida}
            ${vm.mensajes.map((m, i) => mensaje(m, i, i === vm.mensajes.length - 1 && !vm.pensando, vm.deshabilitado)).join('')}${pensando}</div>
        <form class="copilot-composer" data-chat-form><label class="copilot-sr" for="copilot-mensaje">Escríbele a Charlotte</label>
            <textarea id="copilot-mensaje" data-chat-input rows="1" maxlength="600" placeholder="Pregúntale a Charlotte…" ${vm.deshabilitado ? 'disabled' : ''}>${esc(vm.borrador)}</textarea>
            ${vm.puedeDictar ? `<button type="button" class="copilot-icono ${vm.escuchando ? 'is-escuchando' : ''}" data-accion="dictar" aria-label="${vm.escuchando ? 'Detener dictado' : 'Dictar con la voz'}" aria-pressed="${vm.escuchando ? 'true' : 'false'}" ${vm.deshabilitado ? 'disabled' : ''}><i class="fas fa-microphone" aria-hidden="true"></i></button>` : ''}
            <button type="button" class="copilot-enviar" data-accion="enviar-chat" aria-label="Enviar mensaje" ${bloqueado ? 'disabled' : ''}><i class="fas fa-paper-plane" aria-hidden="true"></i></button></form>
        <p class="copilot-privacidad">Charlotte usa IA externa (OpenRouter): se envía lo que escribes y un resumen de tu plan. Evita datos personales. Las sugerencias pueden contener errores; revísalas.</p></aside>`;
}
