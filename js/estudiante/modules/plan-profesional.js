const escPlan = valor => String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const seccionesPlan = [
    { id: 'resumen', capitulo: 'Resumen ejecutivo', titulo: 'Resumen ejecutivo', paso: 'Redactando el resumen ejecutivo…' },
    { id: 'identidad_a', capitulo: 'Identidad del negocio', titulo: 'Nombre y descripción', paso: 'Construyendo tu identidad…' },
    { id: 'identidad_b', capitulo: 'Identidad del negocio', titulo: 'Misión, visión y valores', paso: 'Puliendo tu misión y visión…' },
    { id: 'mercado_a', capitulo: 'Análisis de mercado', titulo: 'Cliente y propuesta de valor', paso: 'Perfilando a tu cliente ideal…' },
    { id: 'mercado_b', capitulo: 'Análisis de mercado', titulo: 'Competencia y FODA', paso: 'Analizando competencia y FODA…' },
    { id: 'operaciones', capitulo: 'Operaciones y procesos', titulo: 'Operaciones y procesos', paso: 'Ordenando tus operaciones…' },
    { id: 'marketing_a', capitulo: 'Estrategia de marketing', titulo: 'Canales y redes sociales', paso: 'Diseñando tus canales y redes…' },
    { id: 'marketing_b', capitulo: 'Estrategia de marketing', titulo: 'Lanzamiento y metas', paso: 'Planeando tu lanzamiento…' },
    { id: 'finanzas', capitulo: 'Plan financiero', titulo: 'Análisis financiero', paso: 'Interpretando tus cifras…' },
    { id: 'conclusiones', capitulo: 'Conclusiones y plan de acción', titulo: 'Conclusiones y plan de 90 días', paso: 'Redactando conclusiones…' }
];

const entrelineas = texto => {
    const limpio = (String(texto).match(/\*\*/g) || []).length % 2 === 1 ? String(texto).replace(/\*\*/g, '') : String(texto);
    return escPlan(limpio).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
};
const esSeparador = linea => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(linea) && linea.includes('-');
const celdas = linea => linea.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(celda => celda.trim());

// Convierte el markdown limitado que produce la IA en HTML; todo el texto se escapa antes de darle formato.
export function markdownAHtml(texto) {
    const lineas = String(texto || '').replace(/\r/g, '').split('\n');
    let html = '';
    let i = 0;
    const especial = linea => /^\s*#{1,6}\s/.test(linea) || /^\s*[-•*]\s+/.test(linea) || /^\s*\d+[.)]\s+/.test(linea) || linea.trim().startsWith('|') || /^\s*-{3,}\s*$/.test(linea);
    while (i < lineas.length) {
        const linea = lineas[i];
        if (!linea.trim()) { i++; continue; }
        const titulo = linea.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/);
        if (titulo) { html += `<h3>${entrelineas(titulo[1])}</h3>`; i++; continue; }
        if (/^\s*-{3,}\s*$/.test(linea)) { i++; continue; }
        if (linea.trim().startsWith('|') && i + 1 < lineas.length && esSeparador(lineas[i + 1])) {
            const encabezado = celdas(linea);
            const filas = [];
            i += 2;
            while (i < lineas.length && lineas[i].trim().startsWith('|')) { filas.push(celdas(lineas[i])); i++; }
            html += `<table class="tabla"><thead><tr>${encabezado.map(c => `<th>${entrelineas(c)}</th>`).join('')}</tr></thead><tbody>${
                filas.map(fila => `<tr>${encabezado.map((_, n) => `<td>${entrelineas(fila[n] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
            continue;
        }
        if (/^\s*[-•*]\s+/.test(linea)) {
            const items = [];
            while (i < lineas.length && /^\s*[-•*]\s+/.test(lineas[i])) { items.push(lineas[i].replace(/^\s*[-•*]\s+/, '')); i++; }
            html += `<ul>${items.map(item => `<li>${entrelineas(item)}</li>`).join('')}</ul>`;
            continue;
        }
        if (/^\s*\d+[.)]\s+/.test(linea)) {
            const items = [];
            while (i < lineas.length && /^\s*\d+[.)]\s+/.test(lineas[i])) { items.push(lineas[i].replace(/^\s*\d+[.)]\s+/, '')); i++; }
            html += `<ol>${items.map(item => `<li>${entrelineas(item)}</li>`).join('')}</ol>`;
            continue;
        }
        const parrafo = [];
        while (i < lineas.length && lineas[i].trim() && !especial(lineas[i])) { parrafo.push(lineas[i].trim()); i++; }
        if (!parrafo.length) { html += `<p>${entrelineas(linea.trim())}</p>`; i++; continue; }
        html += `<p>${entrelineas(parrafo.join(' '))}</p>`;
    }
    return html;
}

export function huellaTexto(texto) {
    let hash = 5381;
    for (const caracter of String(texto)) hash = ((hash << 5) + hash + caracter.codePointAt(0)) | 0;
    return (hash >>> 0).toString(36);
}

export function nombreArchivoPlan(negocio) {
    const limpio = String(negocio || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return `plan-de-negocio${limpio ? `-${limpio}` : ''}`;
}

function tablasFinancieras(f) {
    if (!f?.hayDatos) {
        return '<p class="nota">Aún no se registraron datos financieros. Completa la inversión, los gastos fijos y los precios en «Mi Proyecto» para ver aquí las tablas y el punto de equilibrio.</p>';
    }
    const tarjeta = (titulo, valor) => `<td class="kpi"><span>${escPlan(titulo)}</span><strong>${escPlan(valor ?? 'Pendiente')}</strong></td>`;
    const categorias = f.categorias.filter(c => c.items.length).map(categoria => `<h3>${escPlan(categoria.titulo)}</h3>
        <table class="tabla"><thead><tr><th>Elemento</th><th>Cantidad</th><th>Costo unitario</th><th>Subtotal</th></tr></thead><tbody>${
            categoria.items.map(item => `<tr><td>${escPlan(item.nombre || 'Sin nombre')}</td><td>${escPlan(item.cantidad)}</td><td>${escPlan(item.costo)}</td><td>${escPlan(item.subtotal)}</td></tr>`).join('')}
        <tr class="total"><td colspan="3">Subtotal</td><td>${escPlan(categoria.subtotal ?? 'Pendiente')}</td></tr></tbody></table>`).join('');
    const gastos = f.gastos.length || f.gastoAnterior ? `<h3>Gastos fijos mensuales</h3><table class="tabla"><thead><tr><th>Concepto</th><th>Monto mensual</th></tr></thead><tbody>${
        f.gastoAnterior ? `<tr><td>Total anterior sin desglosar</td><td>${escPlan(f.gastoAnterior)}</td></tr>` : ''}${
        f.gastos.map(gasto => `<tr><td>${escPlan(gasto.nombre || 'Sin nombre')}</td><td>${escPlan(gasto.monto)}</td></tr>`).join('')}${
        f.cuota ? `<tr><td>Cuota mensual del préstamo</td><td>${escPlan(f.cuota)}</td></tr>` : ''}
        <tr class="total"><td>Total mensual a cubrir</td><td>${escPlan(f.fijos ?? 'Pendiente')}</td></tr></tbody></table>` : '';
    return `<table class="kpis"><tr>${tarjeta('Inversión inicial', f.total)}${tarjeta('Gastos fijos al mes', f.fijos)}${tarjeta('Margen por unidad', f.margen)}${tarjeta('Punto de equilibrio', f.equilibrio)}</tr></table>
        ${categorias}${gastos}
        <p class="nota">Cifras calculadas con los datos registrados por el estudiante. El punto de equilibrio es una estimación para un solo producto o servicio, sin impuestos ni costos no incluidos.</p>`;
}

const ESTILOS = `
@page { size: A4; margin: 2.2cm 2cm; }
body { font-family: Georgia, 'Times New Roman', serif; color: #1c2b36; line-height: 1.7; font-size: 11.5pt; margin: 0; }
.portada { text-align: center; padding: 3cm 1cm 2cm; page-break-after: always; border-top: 14px solid #0d7370; }
.portada .instituto { font-size: 10.5pt; letter-spacing: .18em; text-transform: uppercase; color: #5b6b75; margin-bottom: 3.2cm; }
.portada .tipo { font-size: 12pt; letter-spacing: .25em; text-transform: uppercase; color: #0d7370; margin-bottom: .6cm; }
.portada h1 { font-size: 30pt; line-height: 1.15; color: #123864; margin: 0 0 .5cm; }
.portada .eslogan { font-size: 14pt; font-style: italic; color: #4a5a64; margin-bottom: 3cm; }
.portada .datos { font-size: 11.5pt; line-height: 2; color: #2a3a45; }
.contenido { page-break-after: always; }
.contenido h2 { font-size: 18pt; color: #123864; border-bottom: 2px solid #0d7370; padding-bottom: .2cm; }
.contenido ol { margin-top: .8cm; font-size: 12.5pt; line-height: 2.1; }
h2.capitulo { page-break-before: always; font-size: 19pt; color: #123864; border-bottom: 3px solid #0d7370; padding-bottom: .25cm; margin: 0 0 .6cm; }
h2.capitulo:first-of-type { page-break-before: avoid; }
h3 { font-size: 13pt; color: #0d7370; margin: .9cm 0 .25cm; }
p { text-align: justify; margin: 0 0 .35cm; }
ul, ol { margin: .2cm 0 .5cm 1cm; padding-left: .5cm; }
li { margin-bottom: .15cm; }
table.tabla { width: 100%; border-collapse: collapse; margin: .4cm 0 .6cm; font-size: 10.5pt; page-break-inside: avoid; }
table.tabla th { background: #123864; color: #fff; text-align: left; padding: 7px 9px; }
table.tabla td { padding: 6px 9px; border-bottom: 1px solid #d5dde2; vertical-align: top; }
table.tabla tr:nth-child(even) td { background: #f4f8f8; }
table.tabla tr.total td { font-weight: bold; background: #e5f2ef; border-top: 2px solid #0d7370; }
table.kpis { width: 100%; border-collapse: separate; border-spacing: 8px; margin: .3cm 0 .6cm; }
td.kpi { width: 25%; text-align: center; padding: 12px 6px; background: #eef7f5; border: 1px solid #c9e3dd; }
td.kpi span { display: block; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .06em; color: #4a5a64; }
td.kpi strong { display: block; font-size: 14pt; color: #123864; margin-top: 4px; }
p.nota { font-size: 9.5pt; color: #5b6b75; font-style: italic; }
.pie { margin-top: 1.2cm; padding-top: .5cm; border-top: 1px solid #c3ced4; text-align: center; font-size: 9.5pt; color: #5b6b75; }
@media screen {
html { background: #e6ecee; }
body { max-width: 820px; margin: 24px auto; padding: 2.2cm 2.2cm 1.5cm; background: #fff; box-shadow: 0 6px 24px rgba(18, 56, 100, .18); }
.portada, .contenido { margin-bottom: 1.5cm; padding-bottom: 1cm; border-bottom: 1px dashed #c3ced4; }
h2.capitulo { margin-top: 1.8cm; }
}
@media screen and (max-width: 640px) {
body { margin: 0; padding: 1rem 1.1rem; box-shadow: none; }
.portada { padding: 1.2cm .2cm 1cm; }
.portada .instituto { letter-spacing: .08em; margin-bottom: 1.5cm; }
.portada .tipo { letter-spacing: .12em; }
.portada h1 { font-size: 24pt; }
.portada .eslogan { margin-bottom: 1.5cm; }
h2.capitulo { font-size: 16pt; }
table.tabla { display: block; overflow-x: auto; }
}
`;

export function construirDocumentoPlan({ negocio, eslogan, estudiante, programa, fecha, secciones, finanzas, paraWord = false }) {
    const capitulos = [];
    const agregar = (titulo, html) => capitulos.push({ titulo, html });
    for (const seccion of seccionesPlan) {
        if (seccion.id === 'finanzas') continue;
        let capitulo = capitulos.find(item => item.titulo === seccion.capitulo);
        const cuerpo = secciones[seccion.id] ? markdownAHtml(secciones[seccion.id]) : '<p class="nota">Este apartado aún no se ha elaborado.</p>';
        if (!capitulo) { agregar(seccion.capitulo, ''); capitulo = capitulos[capitulos.length - 1]; }
        capitulo.html += cuerpo;
    }
    const posicionFinanzas = capitulos.findIndex(item => item.titulo === 'Conclusiones y plan de acción');
    const analisis = secciones.finanzas ? markdownAHtml(secciones.finanzas) : '<p class="nota">Este apartado aún no se ha elaborado.</p>';
    capitulos.splice(posicionFinanzas, 0, { titulo: 'Plan financiero', html: `${tablasFinancieras(finanzas)}${analisis}` });
    const nombre = escPlan(negocio || 'Mi negocio');
    const envoltura = paraWord ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"' : '';
    return `<!DOCTYPE html><html lang="es"${envoltura}><head><meta charset="utf-8"><title>Plan de negocio · ${nombre}</title><style>${ESTILOS}</style></head><body>
<div class="portada"><div class="instituto">Escuela de Capacitación y Emprendimiento Charlotte</div><div class="tipo">Plan de negocio</div>
<h1>${nombre}</h1>${eslogan ? `<div class="eslogan">«${escPlan(eslogan)}»</div>` : '<div class="eslogan">&nbsp;</div>'}
<div class="datos"><strong>Presentado por:</strong> ${escPlan(estudiante || 'Estudiante')}<br><strong>Programa:</strong> ${escPlan(programa || 'Emprendimiento')}<br><strong>Elaborado con:</strong> Charlotte, tutora virtual<br><strong>Fecha:</strong> ${escPlan(fecha)}</div></div>
<div class="contenido"><h2>Contenido</h2><ol>${capitulos.map(capitulo => `<li>${escPlan(capitulo.titulo)}</li>`).join('')}</ol></div>
${capitulos.map((capitulo, indice) => `<h2 class="capitulo">${indice + 1}. ${escPlan(capitulo.titulo)}</h2>${capitulo.html}`).join('\n')}
<div class="pie">Documento elaborado a partir de las respuestas del estudiante y redactado con ayuda de inteligencia artificial. Revísalo y ajústalo antes de presentarlo.</div>
</body></html>`;
}

const iconoEstado = { listo: 'fa-circle-check', escribiendo: 'fa-spinner fa-spin', error: 'fa-triangle-exclamation', pendiente: 'fa-circle' };

export function renderEstudioPlan(vm) {
    const bloqueado = vm.generando;
    const lista = seccionesPlan.map(seccion => {
        const estado = vm.estados[seccion.id] || (vm.secciones[seccion.id] ? 'listo' : 'pendiente');
        return `<li class="plan-item is-${estado}"><i class="fas ${iconoEstado[estado]}" aria-hidden="true"></i><div><strong>${escPlan(seccion.titulo)}</strong><small>${escPlan(estado === 'escribiendo' ? seccion.paso : seccion.capitulo)}</small></div>
            <span class="plan-item-acciones">${vm.secciones[seccion.id] ? `<button type="button" class="copilot-icono" data-accion="plan-editar" data-seccion="${seccion.id}" aria-label="Editar ${escPlan(seccion.titulo)}" ${bloqueado ? 'disabled' : ''}><i class="fas fa-pen" aria-hidden="true"></i></button>` : ''}
            <button type="button" class="copilot-icono" data-accion="plan-regenerar" data-seccion="${seccion.id}" aria-label="${vm.secciones[seccion.id] ? 'Regenerar' : 'Elaborar'} ${escPlan(seccion.titulo)}" ${bloqueado ? 'disabled' : ''}><i class="fas fa-rotate" aria-hidden="true"></i></button></span></li>`;
    }).join('');
    const porcentaje = Math.round((vm.listos / seccionesPlan.length) * 100);
    let vista;
    if (vm.editando) {
        const seccion = seccionesPlan.find(item => item.id === vm.editando);
        vista = `<div class="plan-editor"><h4>Editando: ${escPlan(seccion?.titulo)}</h4><p>Puedes usar «### Subtítulo», viñetas con «- » y tablas con «|». Tus cambios se aplican al documento.</p>
            <textarea data-plan-texto rows="18" maxlength="6000" aria-label="Texto del capítulo">${escPlan(vm.textoEdicion)}</textarea>
            <div class="estudio-actions"><button type="button" class="estudio-btn estudio-btn-primary" data-accion="plan-guardar-edicion">Aplicar cambios</button><button type="button" class="estudio-btn estudio-btn-secondary" data-accion="plan-cancelar-edicion">Cancelar</button></div></div>`;
    } else if (vm.documento) {
        vista = `<iframe class="plan-marco" title="Vista previa del plan de negocio" sandbox="allow-same-origin allow-modals" srcdoc="${escPlan(vm.documento)}"></iframe>`;
    } else {
        vista = `<div class="plan-vacio"><i class="fas fa-file-lines" aria-hidden="true"></i><h4>Tu plan aparecerá aquí</h4><p>Charlotte redactará cada capítulo con tus respuestas y tus cifras de finanzas.</p>
            <button type="button" class="estudio-btn estudio-btn-primary" data-accion="plan-generar" ${bloqueado ? 'disabled' : ''}>Elaborar mi plan</button></div>`;
    }
    const aviso = vm.error ? `<p class="plan-aviso es-error" role="alert">${escPlan(vm.error)}</p>`
        : vm.obsoleto && !vm.generando ? '<p class="plan-aviso">Tus respuestas cambiaron desde que se elaboró este plan. Puedes actualizarlo con «Rehacer todo».</p>' : '';
    const guardado = { guardando: 'Guardando en tu proyecto…', guardado: 'Plan guardado en tu proyecto.', error: 'No se pudo guardar en la nube; descárgalo ahora para no perderlo.' }[vm.guardado] || '';
    const listo = vm.listos === seccionesPlan.length;
    return `<div class="plan-studio" data-plan-studio role="dialog" aria-modal="true" aria-label="Plan de negocio profesional"><div class="plan-studio-panel">
        <header class="plan-studio-cabecera"><div><span class="estudio-eyebrow">PLAN DE NEGOCIO PROFESIONAL</span><h3>${escPlan(vm.negocio || 'Mi negocio')}</h3></div>
            <div class="plan-studio-acciones"><button type="button" class="estudio-btn estudio-btn-light" data-accion="plan-imprimir" ${listo && !bloqueado ? '' : 'disabled'}><i class="fas fa-print" aria-hidden="true"></i> Imprimir / PDF</button>
            <button type="button" class="estudio-btn estudio-btn-light" data-accion="plan-word" ${listo && !bloqueado ? '' : 'disabled'}><i class="fas fa-file-word" aria-hidden="true"></i> Word</button>
            <button type="button" class="copilot-icono plan-cerrar" data-accion="plan-cerrar" aria-label="Cerrar el plan"><i class="fas fa-xmark" aria-hidden="true"></i></button></div></header>
        <div class="plan-studio-cuerpo ${listo ? 'is-listo' : ''}"><aside class="plan-lista"><div class="plan-progreso" role="status"><strong>${vm.generando ? 'Charlotte está elaborando tu plan…' : listo ? '¡Tu plan está listo!' : 'Capítulos del plan'}</strong>
            <div class="estudio-progress-bar"><span style="width:${porcentaje}%"></span></div><small>${vm.listos} de ${seccionesPlan.length} capítulos${guardado ? ` · ${escPlan(guardado)}` : ''}</small></div>
            ${aviso}<ul class="plan-items">${lista}</ul>
            <div class="plan-lista-acciones">${vm.listos < seccionesPlan.length && !vm.generando && vm.listos > 0 ? '<button type="button" class="estudio-btn estudio-btn-primary" data-accion="plan-generar">Completar capítulos pendientes</button>' : ''}
            ${vm.listos > 0 ? `<button type="button" class="estudio-btn estudio-btn-secondary" data-accion="plan-regenerar-todo" ${bloqueado ? 'disabled' : ''}>Rehacer todo</button>` : ''}</div>
            <small class="plan-privacidad">Charlotte usa IA externa (OpenRouter): se envían tus respuestas y cifras para redactar el plan. Revisa el documento antes de entregarlo.</small></aside>
            <section class="plan-vista">${vista}</section></div></div></div>`;
}
