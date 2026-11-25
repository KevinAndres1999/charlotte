'use strict';
/**
 * Firestore falso en memoria con la API "compat" que usa js/video/signaling.js.
 * Soporta: collection/doc/add/set/update/delete/get/where/orderBy/onSnapshot(docChanges),
 * FieldValue.serverTimestamp/increment/arrayUnion y Timestamp.
 */
class Marca {
    constructor(ms) { this.ms = ms; }
    toMillis() { return this.ms; }
    toDate() { return new Date(this.ms); }
}

const clon = valor => {
    if (valor instanceof Marca) return new Marca(valor.ms);
    if (Array.isArray(valor)) return valor.map(clon);
    if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, clon(v)]));
    return valor;
};
const valorDe = v => (v instanceof Marca ? v.ms : v);

function crearFirestoreFalso({ ahora = () => Date.now(), denegar = () => false, retardoOyentes = {} } = {}) {
    const docs = new Map(); // ruta -> datos
    const oyentes = new Set();
    let autoId = 0;

    const FieldValue = {
        serverTimestamp: () => ({ __t: 'ts' }),
        increment: n => ({ __t: 'inc', n }),
        arrayUnion: (...v) => ({ __t: 'union', v })
    };
    const Timestamp = { now: () => new Marca(ahora()), fromMillis: ms => new Marca(ms) };

    function aplicar(actual, entrada) {
        const resultado = { ...actual };
        for (const [campo, valor] of Object.entries(entrada)) {
            if (valor && valor.__t === 'ts') resultado[campo] = new Marca(ahora());
            else if (valor && valor.__t === 'inc') resultado[campo] = (Number(resultado[campo]) || 0) + valor.n;
            else if (valor && valor.__t === 'union') resultado[campo] = [...new Set([...(resultado[campo] || []), ...valor.v])];
            else resultado[campo] = clon(valor);
        }
        return resultado;
    }

    function comprobar(operacion, ruta) {
        if (denegar(operacion, ruta)) throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
    }

    function hijosDe(rutaColeccion) {
        const prefijo = rutaColeccion + '/';
        return [...docs.entries()].filter(([ruta]) => ruta.startsWith(prefijo) && !ruta.slice(prefijo.length).includes('/'));
    }

    function instantaneaDoc(ruta) {
        const datos = docs.get(ruta);
        return {
            id: ruta.split('/').pop(), exists: datos !== undefined, ref: referenciaDoc(ruta),
            data: () => (datos === undefined ? undefined : clon(datos))
        };
    }

    function notificar() {
        for (const oyente of [...oyentes]) {
            const retardo = oyente.retardo || 0;
            const ejecutar = () => { if (oyentes.has(oyente)) oyente.revisar(); };
            if (retardo) setTimeout(ejecutar, retardo); else queueMicrotask(ejecutar);
        }
    }

    function referenciaDoc(ruta) {
        return {
            id: ruta.split('/').pop(), path: ruta,
            collection: nombre => referenciaColeccion(`${ruta}/${nombre}`),
            async set(datos, opciones) {
                comprobar('write', ruta);
                const base = opciones && opciones.merge ? (docs.get(ruta) || {}) : {};
                docs.set(ruta, aplicar(base, datos));
                notificar();
            },
            async update(datos) {
                comprobar('write', ruta);
                if (!docs.has(ruta)) throw Object.assign(new Error('not-found'), { code: 'not-found' });
                docs.set(ruta, aplicar(docs.get(ruta), datos));
                notificar();
            },
            async delete() {
                comprobar('write', ruta);
                docs.delete(ruta);
                notificar();
            },
            async get() { comprobar('read', ruta); return instantaneaDoc(ruta); },
            onSnapshot(callback) {
                let anterior = null;
                const oyente = {
                    retardo: retardoOyentes[ruta.split('/').slice(-2)[0]] || 0,
                    revisar() {
                        const actual = JSON.stringify(docs.get(ruta) ?? null);
                        if (actual === anterior) return;
                        anterior = actual;
                        callback(instantaneaDoc(ruta));
                    }
                };
                oyentes.add(oyente);
                queueMicrotask(() => oyente.revisar());
                return () => oyentes.delete(oyente);
            }
        };
    }

    function consulta(rutaColeccion, filtros = [], orden = null) {
        const evaluar = () => {
            let lista = hijosDe(rutaColeccion).filter(([, d]) => filtros.every(([campo, op, valor]) => {
                const a = valorDe(d[campo]), b = valorDe(valor);
                return op === '==' ? a === b : op === '>=' ? a !== undefined && a >= b : false;
            }));
            if (orden) lista = lista.sort(([, a], [, b]) => (valorDe(a[orden]) > valorDe(b[orden]) ? 1 : -1));
            return lista;
        };
        const snap = (lista, cambios = []) => ({
            size: lista.length,
            docs: lista.map(([ruta]) => instantaneaDoc(ruta)),
            forEach: fn => lista.forEach(([ruta]) => fn(instantaneaDoc(ruta))),
            docChanges: () => cambios
        });
        return {
            where: (campo, op, valor) => consulta(rutaColeccion, [...filtros, [campo, op, valor]], orden),
            orderBy: campo => consulta(rutaColeccion, filtros, campo),
            async get() { comprobar('read', rutaColeccion); return snap(evaluar()); },
            onSnapshot(callback) {
                let anterior = new Map();
                const oyente = {
                    retardo: retardoOyentes[rutaColeccion.split('/').pop()] || 0,
                    revisar() {
                        const lista = evaluar();
                        const actual = new Map(lista.map(([ruta, d]) => [ruta, clon(d)]));
                        const cambios = [];
                        for (const [ruta, datos] of actual) {
                            if (!anterior.has(ruta)) cambios.push({ type: 'added', doc: instantaneaDoc(ruta) });
                            else if (JSON.stringify(anterior.get(ruta)) !== JSON.stringify(datos)) cambios.push({ type: 'modified', doc: instantaneaDoc(ruta) });
                        }
                        for (const [ruta, datos] of anterior) {
                            if (!actual.has(ruta)) cambios.push({ type: 'removed', doc: { id: ruta.split('/').pop(), ref: referenciaDoc(ruta), exists: false, data: () => clon(datos) } });
                        }
                        anterior = actual;
                        if (cambios.length) callback(snap(lista, cambios));
                    }
                };
                oyentes.add(oyente);
                queueMicrotask(() => oyente.revisar());
                return () => oyentes.delete(oyente);
            }
        };
    }

    function referenciaColeccion(ruta) {
        return {
            ...consulta(ruta),
            path: ruta,
            doc: id => referenciaDoc(`${ruta}/${id || 'auto' + (++autoId)}`),
            async add(datos) { const ref = referenciaDoc(`${ruta}/auto${++autoId}`); await ref.set(datos); return ref; }
        };
    }

    const db = { collection: nombre => referenciaColeccion(nombre) };
    const firebase = { firestore: { FieldValue, Timestamp } };
    return { db, firebase, docs, Marca, notificar };
}

module.exports = { crearFirestoreFalso, Marca };
