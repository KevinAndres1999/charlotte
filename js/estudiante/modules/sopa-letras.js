/**
 * Sopa de letras para Clases Interactivas.
 * Funciones puras: el tablero es determinista para una misma lista de palabras,
 * de modo que al volver a una lección el estudiante ve el mismo tablero.
 */

const ABECEDARIO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIRECCIONES = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]];

export function normalizarPalabraSopa(valor) {
    return String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z]/g, '');
}

function crearAzar(semilla) {
    let estado = 0;
    for (let i = 0; i < semilla.length; i++) {
        estado = (Math.imul(estado, 31) + semilla.charCodeAt(i)) >>> 0;
    }
    return function azar() {
        estado = (estado + 0x6D2B79F5) >>> 0;
        let t = estado;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Genera el tablero. Devuelve solo las palabras que lograron colocarse,
 * para no pedir nunca una palabra imposible de encontrar.
 */
export function generarSopa(palabrasOriginales) {
    const vistas = new Set();
    const palabras = (palabrasOriginales || [])
        .map(normalizarPalabraSopa)
        .filter(palabra => palabra.length >= 2 && !vistas.has(palabra) && vistas.add(palabra))
        .sort((a, b) => b.length - a.length);

    const mayor = palabras.reduce((max, palabra) => Math.max(max, palabra.length), 0);
    const tam = Math.min(18, Math.max(10, Math.min(15, mayor + 3), mayor));
    const azar = crearAzar(palabras.join('|'));
    const grid = Array.from({ length: tam }, () => Array(tam).fill(''));
    const colocadas = [];
    const ubicaciones = {};

    palabras.forEach(palabra => {
        for (let intento = 0; intento < 300; intento++) {
            const [df, dc] = DIRECCIONES[Math.floor(azar() * DIRECCIONES.length)];
            const fila = Math.floor(azar() * tam);
            const col = Math.floor(azar() * tam);
            const celdas = [];
            let valida = true;
            for (let k = 0; k < palabra.length; k++) {
                const f = fila + df * k;
                const c = col + dc * k;
                if (f < 0 || f >= tam || c < 0 || c >= tam || (grid[f][c] && grid[f][c] !== palabra[k])) {
                    valida = false;
                    break;
                }
                celdas.push([f, c]);
            }
            if (!valida) continue;
            celdas.forEach(([f, c], k) => { grid[f][c] = palabra[k]; });
            colocadas.push(palabra);
            ubicaciones[palabra] = celdas;
            return;
        }
    });

    for (let f = 0; f < tam; f++) {
        for (let c = 0; c < tam; c++) {
            if (!grid[f][c]) grid[f][c] = ABECEDARIO[Math.floor(azar() * ABECEDARIO.length)];
        }
    }

    return { tam, grid, palabras: colocadas, ubicaciones };
}

/**
 * Devuelve las celdas y el texto de la línea recta entre dos casillas,
 * o null si no forman una línea horizontal, vertical o diagonal.
 */
export function lineaSopa(grid, inicio, fin) {
    const df = fin.fila - inicio.fila;
    const dc = fin.col - inicio.col;
    const largo = Math.max(Math.abs(df), Math.abs(dc));
    if (largo === 0 || (df !== 0 && dc !== 0 && Math.abs(df) !== Math.abs(dc))) return null;

    const pasoF = Math.sign(df);
    const pasoC = Math.sign(dc);
    const celdas = [];
    let texto = '';
    for (let k = 0; k <= largo; k++) {
        const fila = inicio.fila + pasoF * k;
        const col = inicio.col + pasoC * k;
        if (!grid[fila] || grid[fila][col] === undefined) return null;
        celdas.push({ fila, col });
        texto += grid[fila][col];
    }
    return { celdas, texto };
}

/** Busca la palabra seleccionada (en cualquier sentido) entre las pendientes. */
export function palabraSeleccionada(texto, pendientes) {
    const inverso = [...texto].reverse().join('');
    return pendientes.find(palabra => palabra === texto || palabra === inverso) || null;
}
