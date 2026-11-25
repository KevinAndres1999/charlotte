import crosswordGenerator from '../../vendor/crossword-layout-generator.js';

const mensajeInvalido = 'No se pudo construir este crucigrama con todas sus palabras. Solicita al docente revisar las pistas y respuestas.';

function normalizarPalabra(valor) {
    return String(valor || '').toUpperCase().replace(/Ñ/g, '\uE000').normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/\uE000/g, 'Ñ').replace(/[^A-ZÑ]/g, '');
}

function escaparHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, caracter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[caracter]);
}

export function construirCrucigrama(pregunta) {
    const palabras = Array.isArray(pregunta?.palabras) ? pregunta.palabras : [
        ...(Array.isArray(pregunta?.horizontales) ? pregunta.horizontales : []),
        ...(Array.isArray(pregunta?.verticales) ? pregunta.verticales : [])
    ];
    const entradas = palabras.map(item => ({
        answer: normalizarPalabra(item?.palabra || item?.respuesta),
        clue: String(item?.pista || '').trim()
    }));
    if (entradas.length < 2 || entradas.length > 16 || entradas.some(item => item.answer.length < 2 || item.answer.length > 30 || !item.clue) || new Set(entradas.map(item => item.answer)).size !== entradas.length) {
        return null;
    }

    for (let intento = 0; intento < Math.min(entradas.length, 8); intento++) {
        const ordenadas = entradas.slice(intento).concat(entradas.slice(0, intento));
        let resultado;
        try {
            resultado = crosswordGenerator.generateLayout(ordenadas.map(item => ({ ...item })));
        } catch (error) {
            console.warn('No se pudo generar un diseño de crucigrama:', error);
            continue;
        }
        if (!resultado?.rows || !resultado?.cols || resultado.result.length !== entradas.length || resultado.result.some(item => !['across', 'down'].includes(item.orientation))) continue;

        const celdas = new Map();
        const conexiones = resultado.result.map(() => new Set());
        let valido = true;
        for (const [indice, palabra] of resultado.result.entries()) {
            for (let posicion = 0; posicion < palabra.answer.length; posicion++) {
                const fila = palabra.starty - 1 + (palabra.orientation === 'down' ? posicion : 0);
                const columna = palabra.startx - 1 + (palabra.orientation === 'across' ? posicion : 0);
                const clave = `${fila}-${columna}`;
                const existente = celdas.get(clave);
                if (fila < 0 || columna < 0 || fila >= resultado.rows || columna >= resultado.cols || (existente && (existente.letra !== palabra.answer[posicion] || existente.direcciones.includes(palabra.orientation)))) {
                    valido = false;
                    break;
                }
                if (existente) {
                    existente.indices.forEach(otro => { conexiones[indice].add(otro); conexiones[otro].add(indice); });
                    existente.indices.push(indice);
                    existente.direcciones.push(palabra.orientation);
                } else {
                    celdas.set(clave, { letra: palabra.answer[posicion], indices: [indice], direcciones: [palabra.orientation] });
                }
            }
            if (!valido) break;
        }
        if (!valido) continue;
        const visitadas = new Set([0]);
        const pendientes = [0];
        while (pendientes.length) {
            conexiones[pendientes.pop()].forEach(indice => {
                if (!visitadas.has(indice)) { visitadas.add(indice); pendientes.push(indice); }
            });
        }
        if (visitadas.size !== entradas.length) continue;

        const inicios = [...new Set(resultado.result.map(item => `${item.starty - 1}-${item.startx - 1}`))]
            .sort((primero, segundo) => {
                const [filaA, columnaA] = primero.split('-').map(Number);
                const [filaB, columnaB] = segundo.split('-').map(Number);
                return filaA - filaB || columnaA - columnaB;
            });
        const numeros = new Map(inicios.map((clave, indice) => [clave, indice + 1]));
        const pistas = resultado.result.map(item => ({
            ...item,
            numero: numeros.get(`${item.starty - 1}-${item.startx - 1}`)
        })).sort((primero, segundo) => primero.numero - segundo.numero);
        return { filas: resultado.rows, columnas: resultado.cols, celdas, numeros, pistas };
    }
    return null;
}

export function renderizarCrucigrama(pregunta, identificador) {
    const diseno = construirCrucigrama(pregunta);
    if (!diseno) return { diseno: null, html: `<p class="cw-error" role="status">${mensajeInvalido}</p>` };
    let cuadrilla = '';
    for (let fila = 0; fila < diseno.filas; fila++) {
        for (let columna = 0; columna < diseno.columnas; columna++) {
            const clave = `${fila}-${columna}`;
            const celda = diseno.celdas.get(clave);
            if (!celda) {
                cuadrilla += '<div class="cw-bloque" aria-hidden="true"></div>';
                continue;
            }
            const numero = diseno.numeros.get(clave);
            cuadrilla += `<div class="cw-casilla">${numero ? `<span class="cw-numero" aria-hidden="true">${numero}</span>` : ''}<input class="cw-letra" type="text" maxlength="1" autocomplete="off" autocapitalize="characters" spellcheck="false" data-fila="${fila}" data-columna="${columna}" aria-label="Fila ${fila + 1}, columna ${columna + 1}${numero ? `, pista ${numero}` : ''}"></div>`;
        }
    }
    const lista = orientacion => diseno.pistas.filter(item => item.orientation === orientacion).map(item =>
        `<li><button type="button" class="cw-pista" data-fila="${item.starty - 1}" data-columna="${item.startx - 1}" data-direccion="${item.orientation}"><strong>${item.numero}.</strong> ${escaparHtml(item.clue)} <span>(${item.answer.length})</span></button></li>`
    ).join('');
    const html = `<div class="cw" data-crucigrama="${escaparHtml(identificador)}"><div class="cw-grid-scroll"><div class="cw-grid" style="grid-template-columns:repeat(${diseno.columnas}, 2.5rem)" role="group" aria-label="Cuadrícula del crucigrama">${cuadrilla}</div></div><div class="cw-pistas"><section><h5>Horizontales</h5><ol>${lista('across')}</ol></section><section><h5>Verticales</h5><ol>${lista('down')}</ol></section></div></div>`;
    return { diseno, html };
}

export function activarCrucigrama(contenedor, diseno, respuestas, alCambiar) {
    if (!contenedor || !diseno) return;
    const inputs = [...contenedor.querySelectorAll('.cw-letra')];
    const buscar = (fila, columna) => inputs.find(input => Number(input.dataset.fila) === fila && Number(input.dataset.columna) === columna);
    let direccion = 'across';
    const guardar = () => {
        const resultado = {};
        inputs.forEach(input => {
            const clave = `${input.dataset.fila}-${input.dataset.columna}`;
            resultado[clave] = { valor: input.value, correcta: diseno.celdas.get(clave).letra };
        });
        alCambiar(resultado);
    };
    inputs.forEach(input => {
        const clave = `${input.dataset.fila}-${input.dataset.columna}`;
        const respuestaGuardada = respuestas?.[clave];
        const letraCorrecta = diseno.celdas.get(clave).letra;
        input.value = respuestaGuardada?.correcta === letraCorrecta
            ? normalizarPalabra(respuestaGuardada.valor || '').slice(0, 1)
            : '';
        input.addEventListener('focus', () => {
            const direcciones = diseno.celdas.get(clave).direcciones;
            if (!direcciones.includes(direccion)) direccion = direcciones[0];
            input.select();
        });
        input.addEventListener('input', () => {
            input.value = normalizarPalabra(input.value).slice(0, 1);
            guardar();
            if (input.value) {
                const fila = Number(input.dataset.fila), columna = Number(input.dataset.columna);
                buscar(fila + (direccion === 'down' ? 1 : 0), columna + (direccion === 'across' ? 1 : 0))?.focus();
            }
        });
        input.addEventListener('keydown', evento => {
            const movimientos = { ArrowRight: [0, 1, 'across'], ArrowLeft: [0, -1, 'across'], ArrowDown: [1, 0, 'down'], ArrowUp: [-1, 0, 'down'] };
            const movimiento = movimientos[evento.key];
            if (movimiento) {
                evento.preventDefault();
                direccion = movimiento[2];
                buscar(Number(input.dataset.fila) + movimiento[0], Number(input.dataset.columna) + movimiento[1])?.focus();
            } else if (evento.key === 'Backspace' && !input.value) {
                const fila = Number(input.dataset.fila), columna = Number(input.dataset.columna);
                buscar(fila - (direccion === 'down' ? 1 : 0), columna - (direccion === 'across' ? 1 : 0))?.focus();
            }
        });
    });
    contenedor.querySelectorAll('.cw-pista').forEach(boton => boton.addEventListener('click', () => {
        direccion = boton.dataset.direccion;
        buscar(Number(boton.dataset.fila), Number(boton.dataset.columna))?.focus();
    }));
}