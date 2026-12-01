(function (root) {
    'use strict';

    const defaults = { actividades: 1, evaluaciones: 2, practica: 6, feria: 1 };
    const componentes = Object.keys(defaults);
    const etiquetasComponente = { actividades: 'Actividades', evaluaciones: 'Evaluaciones', practica: 'Práctica', feria: 'Feria' };
    const etiquetasTipo = { manual: 'Actividad', interactiva: 'Actividad interactiva', clase: 'Actividad de clase interactiva', foro: 'Foro' };
    const etiquetasFuente = { auto: 'Automático', docente: 'Docente', manual: 'Manual (admin)', 'sin-datos': 'Sin datos' };
    const camposDueno = ['estudianteId', 'email', 'estudianteEmail', 'studentId', 'studentEmail', 'userId', 'uid', 'autorId'];

    function programaKey(value) {
        return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    }

    function moduloKey(value) {
        const match = String(value == null ? '' : value).trim().match(/^(?:m[oó]dulo\s*[-_:]?\s*|m\s*[-_:]?\s*)?([1-4])$/i);
        return match ? `modulo${match[1]}` : null;
    }

    function pesos(value) {
        const result = {};
        for (const key of componentes) {
            const n = value && value[key] !== undefined ? Number(value[key]) : defaults[key];
            if (!Number.isFinite(n) || n < 0) throw new Error(`Peso inválido: ${key}`);
            result[key] = n;
        }
        if (Math.abs(componentes.reduce((sum, key) => sum + result[key], 0) - 10) > 0.0001) {
            throw new Error('Los pesos del módulo deben sumar 10 puntos.');
        }
        return result;
    }

    function configModulo(config) {
        const weights = pesos(config && config.pesos);
        return {
            pesos: weights,
            pesosOriginales: pesos(config && config.pesosOriginales ? config.pesosOriginales : defaults),
            actividades: (config && config.actividades) || {}
        };
    }

    function score(value) {
        if (value === null || value === undefined || value === '') return null;
        const n = Number(value);
        return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
    }

    function fecha(data) {
        const value = data.fechaActualizacion || data.updatedAt || data.actualizadoEn || data.fechaCalificacion || data.fechaEnvio || data.fechaEntrega || data.fechaCompletacion || data.fecha || data.fechaCreacion || data.createdAt;
        if (value && typeof value.toMillis === 'function') return value.toMillis();
        if (value && typeof value.seconds === 'number') return value.seconds * 1000;
        return Date.parse(value) || 0;
    }

    function actividadNota(entrega) {
        if (entrega.revisadaPorDocente === true && entrega.nota != null) return score(entrega.nota);
        const calificacion = entrega.calificacion;
        return score((calificacion && typeof calificacion === 'object')
            ? (calificacion.nota ?? calificacion.puntaje ?? calificacion.valor)
            : (entrega.nota ?? calificacion ?? entrega.puntaje));
    }

    function calificarRubrica(texto, criterios) {
        if (!Array.isArray(criterios) || !criterios.length) return null;
        const normalizar = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        const respuesta = ` ${normalizar(texto)} `;
        const detalles = criterios.map(criterio => {
            const frase = normalizar(criterio);
            if (!frase) throw new Error('La rúbrica contiene un criterio vacío.');
            return { criterio, cumplido: respuesta.includes(` ${frase} `) };
        });
        return { nota: Math.round(detalles.filter(item => item.cumplido).length / detalles.length * 100), detalles };
    }

    function notaManual(data, componente, config) {
        if (data[componente] === null || data[componente] === undefined || data[componente] === '') return null;
        const nota = Number(data[componente]);
        const base = Number(data.pesosBase?.[componente] ?? config.pesosOriginales[componente]);
        if (!Number.isFinite(nota) || nota < 0 || !Number.isFinite(base) || base < 0 || nota > base + 0.0001) {
            throw new Error(`Nota o peso de origen inválido para ${componente}.`);
        }
        return base === 0 ? 0 : nota / base * config.pesos[componente];
    }

    function combinarCalificaciones(registros) {
        const combinado = { pesosBase: {} };
        const ordenados = [...registros].sort((a, b) => fecha(a) - fecha(b) || String(a.idCalificacion || '').localeCompare(String(b.idCalificacion || '')));
        for (const registro of ordenados) {
            for (const componente of componentes) {
                if (registro[componente] === undefined || registro[componente] === null) continue;
                combinado[componente] = registro[componente];
                if (registro.pesosBase?.[componente] !== undefined) combinado.pesosBase[componente] = registro.pesosBase[componente];
                else delete combinado.pesosBase[componente];
            }
        }
        return combinado;
    }

    function prepararEvaluaciones(resultados, catalogo) {
        const porId = new Map((catalogo || []).map(item => [item.id, item]));
        return (resultados || []).map(resultado => {
            const evaluacion = porId.get(resultado.evaluacionId) || {};
            return {
                ...resultado,
                modulo: evaluacion.modulo || resultado.modulo || resultado.evaluacionInfo?.modulo,
                titulo: evaluacion.titulo || resultado.evaluacionInfo?.titulo || resultado.titulo
            };
        });
    }

    function claveDueno(value) {
        return String(value == null ? '' : value).trim().toLowerCase();
    }

    function clavesEstudiante(estudiante) {
        return new Set([estudiante.email, estudiante.uid, estudiante.userId, estudiante.id].map(claveDueno).filter(Boolean));
    }

    function esDe(item, claves) {
        return camposDueno.some(campo => {
            const clave = claveDueno(item[campo]);
            return clave && claves.has(clave);
        });
    }

    function lista(value) {
        return Array.isArray(value) ? value : [];
    }

    // Decide si un elemento del catálogo corresponde al estudiante (programa, sede, horario y fecha de inicio).
    function asignado(item, estudiante) {
        const tipo = item.tipoCalificacion || 'manual';
        if (tipo === 'foro' && (item.status !== 'approved' || item.activo === false)) return false;
        if (tipo === 'clase' && item.visible !== true) return false;

        const programas = tipo === 'foro' ? lista(item.approvedPrograms) : (item.programa ? [item.programa] : []);
        if (programas.length) {
            if (!programas.map(programaKey).includes(programaKey(estudiante.programa))) return false;
        } else if (tipo === 'manual' || tipo === 'interactiva') {
            return false;
        }

        const sede = programaKey(estudiante.sede);
        const horario = programaKey(estudiante.horario);
        const sedes = tipo === 'foro' ? item.approvedSedes : item.sedes;
        const horarios = tipo === 'foro' ? item.approvedHorarios : item.horarios;
        if (lista(item.visiblePara).length) {
            const destinos = item.visiblePara.map(programaKey);
            if (horario ? !destinos.includes(`${sede}-${horario}`) : !destinos.some(destino => sede && destino.startsWith(`${sede}-`))) return false;
        } else {
            if (lista(sedes).length && !sedes.map(programaKey).includes(sede)) return false;
            if (lista(horarios).length && horario && !horarios.map(programaKey).includes(horario)) return false;
        }

        const inicio = item.fechaInicio;
        const fechaInicio = inicio && typeof inicio.toDate === 'function' ? inicio.toDate() : new Date(inicio);
        if (inicio && Number.isNaN(fechaInicio.getTime())) throw new Error('Fecha de inicio de actividad inválida.');
        return !inicio || fechaInicio <= new Date();
    }

    function claveItem(item) {
        return `${item.tipoCalificacion || 'manual'}:${item.id}`;
    }

    // Elementos del catálogo (actividades, clases, foros) que cuentan en un módulo de un programa.
    function itemsDeModulo(catalogo, modulo, programa) {
        const module = moduloKey(modulo);
        return (catalogo || []).filter(item => {
            if (moduloKey(item.modulo) !== module) return false;
            const tipo = item.tipoCalificacion || 'manual';
            if (tipo === 'foro' && item.status !== 'approved') return false;
            if (tipo === 'clase' && item.visible !== true) return false;
            const programas = tipo === 'foro' ? lista(item.approvedPrograms) : (item.programa ? [item.programa] : []);
            return programas.length ? programas.map(programaKey).includes(programaKey(programa)) : (tipo !== 'manual' && tipo !== 'interactiva');
        });
    }

    function componenteDocente(texto) {
        const t = programaKey(texto);
        if (t.includes('practic')) return 'practica';
        if (t.includes('feria')) return 'feria';
        return null;
    }

    function notasDocente(notas, module) {
        const porComponente = { practica: [], feria: [] };
        let sinClasificar = 0;
        for (const nota of notas || []) {
            if (moduloKey(nota.modulo) !== module) continue;
            const componente = componenteDocente(nota.componente);
            if (!componente) { sinClasificar++; continue; }
            const escala = nota.escalaMaxima === undefined || nota.escalaMaxima === null ? 100 : Number(nota.escalaMaxima);
            const puntaje = Number(nota.puntaje);
            if (!Number.isFinite(escala) || escala <= 0 || !Number.isFinite(puntaje) || puntaje < 0 || puntaje > escala) {
                throw new Error(`Nota del docente inválida para ${componente}.`);
            }
            porComponente[componente].push({
                nota: puntaje / escala * 100, puntaje, escala,
                docente: nota.teacherName || nota.teacherEmail || '', comentario: nota.comentario || ''
            });
        }
        return { porComponente, sinClasificar };
    }

    function promedio(valores) {
        return valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null;
    }

    function resumenModulo(options) {
        const config = configModulo(options.config);
        const module = moduloKey(options.modulo);
        const estudiante = options.estudiante || { programa: options.programa };
        const items = (options.actividades || []).filter(item => moduloKey(item.modulo) === module && asignado(item, estudiante));
        const clavesItems = new Set(items.map(claveItem));

        // Las clases usan nota 0-10; los foros cuentan como 100 si el estudiante participó.
        const notas = new Map();
        const guardar = (clave, nota, datos) => {
            const anterior = notas.get(clave);
            if (!anterior || fecha(datos) >= fecha(anterior.datos)) notas.set(clave, { nota, datos });
        };
        for (const entrega of options.entregas || []) {
            const tipo = entrega.tipoCalificacion || 'manual';
            if (tipo !== 'interactiva' && !entrega.calificada) continue;
            const clave = `${tipo}:${entrega.actividadId || entrega.actividad || ''}`;
            if (!clavesItems.has(clave)) continue;
            const nota = actividadNota(entrega);
            if (nota === null) {
                if (entrega.calificada || entrega.puntaje != null) throw new Error(`Nota inválida para la actividad ${clave}.`);
                continue;
            }
            guardar(clave, nota, entrega);
        }
        for (const progreso of options.progresoClases || []) {
            const clave = `clase:${progreso.claseId}`;
            if (!clavesItems.has(clave) || !progreso.completada) continue;
            const nota = score(Number(progreso.notaFinal) * 10);
            if (nota === null) throw new Error(`Nota inválida para la clase ${progreso.claseId}.`);
            guardar(clave, nota, progreso);
        }
        const claves = options.claves || clavesEstudiante(estudiante);
        for (const item of items.filter(i => i.tipoCalificacion === 'foro')) {
            const clave = claveItem(item);
            const participo = claves.has(claveDueno(item.autorId))
                || (options.respuestasForos || []).some(respuesta => respuesta.foroId === item.id && claves.has(claveDueno(respuesta.autorId)));
            if (participo) guardar(clave, 100, item);
        }

        let totalPesos = 0;
        let totalNotas = 0;
        const detalleActividades = items.map(item => {
            const clave = claveItem(item);
            const peso = config.actividades[clave] === undefined ? 1 : Number(config.actividades[clave]);
            if (!Number.isFinite(peso) || peso < 0) throw new Error('Peso de actividad inválido.');
            totalPesos += peso;
            const nota = notas.has(clave) ? notas.get(clave).nota : null;
            if (nota !== null) totalNotas += nota * peso;
            return { clave, tipo: item.tipoCalificacion || 'manual', titulo: item.titulo || item.nombre || 'Sin título', peso, nota };
        });
        for (const fila of detalleActividades) {
            fila.aporte = totalPesos && fila.nota !== null ? fila.nota * fila.peso / totalPesos / 100 * config.pesos.actividades : 0;
        }

        const resultados = new Map();
        for (const resultado of options.evaluaciones || []) {
            if (moduloKey(resultado.modulo) !== module) continue;
            if (resultado.calificada === false) continue;
            const valor = resultado.calificacionRecalculada ?? resultado.calificacion ?? resultado.notaFinal ?? resultado.nota;
            const nota = score(valor);
            if (nota === null) {
                if (valor != null && valor !== '') throw new Error(`Nota inválida para la evaluación ${resultado.evaluacionId || resultado.id}.`);
                continue;
            }
            const id = resultado.evaluacionId || resultado.id;
            if (!id) continue;
            const anterior = resultados.get(id);
            if (!anterior || fecha(resultado) >= fecha(anterior)) resultados.set(id, resultado);
        }
        const detalleEvaluaciones = [...resultados.values()].map(r => ({
            titulo: r.titulo || 'Evaluación',
            nota: score(r.calificacionRecalculada ?? r.calificacion ?? r.notaFinal ?? r.nota)
        }));

        const docente = notasDocente(options.notasDocente, module);
        const auto = {
            actividades: totalPesos ? totalNotas / totalPesos / 100 * config.pesos.actividades : 0,
            evaluaciones: detalleEvaluaciones.length ? promedio(detalleEvaluaciones.map(d => d.nota)) / 100 * config.pesos.evaluaciones : 0,
            practica: docente.porComponente.practica.length ? promedio(docente.porComponente.practica.map(d => d.nota)) / 100 * config.pesos.practica : 0,
            feria: docente.porComponente.feria.length ? promedio(docente.porComponente.feria.map(d => d.nota)) / 100 * config.pesos.feria : 0
        };
        const hayDatos = {
            actividades: detalleActividades.length > 0,
            evaluaciones: detalleEvaluaciones.length > 0,
            practica: docente.porComponente.practica.length > 0,
            feria: docente.porComponente.feria.length > 0
        };
        const automatica = { actividades: 'auto', evaluaciones: 'auto', practica: 'docente', feria: 'docente' };

        const data = options.calificacion || {};
        const values = {};
        const fuentes = {};
        for (const componente of componentes) {
            const manual = notaManual(data, componente, config);
            values[componente] = manual ?? auto[componente];
            fuentes[componente] = manual !== null ? 'manual' : (hayDatos[componente] ? automatica[componente] : 'sin-datos');
        }
        return {
            ...values,
            total: componentes.reduce((sum, key) => sum + values[key], 0),
            pesos: config.pesos,
            fuentes,
            automatico: auto,
            detalle: {
                actividades: detalleActividades,
                evaluaciones: detalleEvaluaciones,
                docente: { practica: docente.porComponente.practica, feria: docente.porComponente.feria, sinClasificar: docente.sinClasificar }
            }
        };
    }

    // Todos los módulos son independientes; el promedio final incluye siempre los cuatro.
    function promedioFinal(resumenes) {
        const totales = Object.values(resumenes || {}).map(resumen => resumen.total);
        return totales.length ? totales.reduce((a, b) => a + b, 0) / 4 : 0;
    }

    function resumenAsistencia(registros) {
        const resumen = { presentes: 0, ausentes: 0, justificadas: 0, total: 0, porcentaje: null };
        for (const registro of registros || []) {
            if (registro.estado === 'presente') resumen.presentes++;
            else if (registro.estado === 'ausente') resumen.ausentes++;
            else if (registro.estado === 'justificada' || registro.estado === 'justificado') resumen.justificadas++;
            else continue;
            resumen.total++;
        }
        if (resumen.total) resumen.porcentaje = Math.round(resumen.presentes / resumen.total * 100);
        return resumen;
    }

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    }

    const colorFuente = { auto: '#0369a1', docente: '#6d28d9', manual: '#b45309', 'sin-datos': '#64748b' };

    function etiquetaFuenteHtml(fuente) {
        return `<span style="font-size:0.7rem; font-weight:700; color:${colorFuente[fuente] || '#64748b'}; border:1px solid currentColor; border-radius:999px; padding:0 0.45rem; white-space:nowrap;">${esc(etiquetasFuente[fuente] || fuente)}</span>`;
    }

    // Desglose de un módulo, compartido por el panel del administrador y el portal del estudiante.
    function detalleHtml(resumen, titulo) {
        const filas = (items, vacio) => items.length
            ? `<ul style="margin:0.3rem 0 0.8rem; padding-left:1.1rem; color:#334155; font-size:0.85rem;">${items.join('')}</ul>`
            : `<p style="margin:0.3rem 0 0.8rem; color:#64748b; font-size:0.85rem;">${esc(vacio)}</p>`;
        const nota = valor => valor === null ? 'pendiente (cuenta 0)' : `${valor.toFixed(0)}/100`;
        const secciones = {
            actividades: filas(resumen.detalle.actividades.map(a =>
                `<li>${esc(etiquetasTipo[a.tipo] || a.tipo)}: ${esc(a.titulo)} — ${nota(a.nota)}, peso ${a.peso}</li>`), 'No hay actividades asignadas en este módulo.'),
            evaluaciones: filas(resumen.detalle.evaluaciones.map(e => `<li>${esc(e.titulo)} — ${nota(e.nota)}</li>`), 'Aún no hay evaluaciones calificadas en este módulo.'),
            practica: filas(resumen.detalle.docente.practica.map(d => `<li>${esc(d.docente || 'Docente')}: ${d.puntaje}/${d.escala}${d.comentario ? ` — ${esc(d.comentario)}` : ''}</li>`), 'El docente aún no registra la práctica.'),
            feria: filas(resumen.detalle.docente.feria.map(d => `<li>${esc(d.docente || 'Docente')}: ${d.puntaje}/${d.escala}${d.comentario ? ` — ${esc(d.comentario)}` : ''}</li>`), 'El docente aún no registra la feria.')
        };
        return `<div>
            <h3 style="margin:0 0 0.8rem; color:#1e3a8a;">${esc(titulo)} · ${resumen.total.toFixed(1)}/10</h3>
            ${componentes.map(componente => `
                <div>
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.6rem; font-weight:700; color:#0f172a;">
                        <span>${esc(etiquetasComponente[componente])}: ${resumen[componente].toFixed(2)} / ${resumen.pesos[componente]}</span>
                        ${etiquetaFuenteHtml(resumen.fuentes[componente])}
                    </div>
                    ${resumen.fuentes[componente] === 'manual' ? `<p style="margin:0.3rem 0 0.8rem; color:#92400e; font-size:0.85rem;">Nota fijada manualmente. Automático sería ${resumen.automatico[componente].toFixed(2)}.</p>` : secciones[componente]}
                </div>`).join('')}
            ${resumen.detalle.docente.sinClasificar ? `<p style="color:#b45309; font-size:0.8rem;">${resumen.detalle.docente.sinClasificar} nota(s) del docente no se reconocen como Práctica ni Feria y no cuentan.</p>` : ''}
        </div>`;
    }

    root.CharlotteCalificaciones = {
        defaults, componentes, etiquetasComponente, etiquetasTipo, etiquetasFuente,
        programaKey, moduloKey, pesos, configModulo, fecha, actividadNota, calificarRubrica, combinarCalificaciones,
        prepararEvaluaciones, clavesEstudiante, esDe, asignado, itemsDeModulo, claveItem,
        resumenModulo, promedioFinal, resumenAsistencia, etiquetaFuenteHtml, detalleHtml
    };
})(typeof globalThis === 'undefined' ? window : globalThis);
