/**
 * Utilidades compartidas de las salas de videoconferencia
 * (lista del estudiante, panel del administrador y sala).
 */
(function (global) {
    'use strict';

    var VIGENCIA_PRESENCIA_MS = 5 * 60 * 1000;

    function escapeHtml(valor) {
        return String(valor == null ? '' : valor).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    /** Convierte Timestamp de Firestore, Date, número o texto ISO a milisegundos (o null). */
    function aMilis(valor) {
        if (valor == null || valor === '') return null;
        if (typeof valor.toMillis === 'function') return valor.toMillis();
        if (valor instanceof Date) return valor.getTime();
        if (typeof valor === 'number') return valor;
        var ms = Date.parse(valor);
        return Number.isFinite(ms) ? ms : null;
    }

    function esPersonal(rol) {
        return ['admin', 'superadmin', 'teacher', 'docente'].indexOf(String(rol || '').toLowerCase()) !== -1;
    }

    /** Misma regla que firestore.rules: programa, sede y horario de la sala frente al perfil del estudiante. */
    function puedeVerSala(sala, perfil, personal) {
        if (!sala || sala.active === false || sala.status === 'ended') return false;
        if (personal) return true;
        if (!perfil) return false;
        var sedes = Array.isArray(sala.sedes) ? sala.sedes : [];
        var horarios = Array.isArray(sala.horarios) ? sala.horarios : [];
        return (!sala.programa || perfil.programa === sala.programa) &&
            (sedes.length === 0 || sedes.indexOf(perfil.sede) !== -1) &&
            (horarios.length === 0 || horarios.indexOf(perfil.horario) !== -1);
    }

    function esExpulsado(sala, uid) {
        return Array.isArray(sala && sala.kicked) && sala.kicked.indexOf(uid) !== -1;
    }

    var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

    function dosDigitos(n) { return n < 10 ? '0' + n : String(n); }

    function textoProgramacion(ms) {
        if (ms == null) return '';
        var f = new Date(ms);
        return DIAS[f.getDay()] + ' ' + f.getDate() + ' ' + MESES[f.getMonth()] + ' · ' + dosDigitos(f.getHours()) + ':' + dosDigitos(f.getMinutes());
    }

    /**
     * Estado visible de una sala: en vivo (hay gente conectada), próxima, de hoy o disponible.
     * `enVivo` es la cantidad de participantes vigentes.
     */
    function estadoSala(sala, enVivo, ahora) {
        ahora = ahora == null ? Date.now() : ahora;
        if (!sala || sala.status === 'ended' || sala.active === false) return { codigo: 'finalizada', etiqueta: 'Finalizada', color: '#64748b' };
        if (enVivo > 0) return { codigo: 'vivo', etiqueta: 'En vivo', color: '#16a34a' };
        var inicio = aMilis(sala.scheduledAt);
        if (inicio != null && inicio > ahora) {
            var mismaFecha = new Date(inicio).toDateString() === new Date(ahora).toDateString();
            return { codigo: mismaFecha ? 'hoy' : 'proxima', etiqueta: (mismaFecha ? 'Hoy · ' : '') + textoProgramacion(inicio), color: '#d97706' };
        }
        return { codigo: 'disponible', etiqueta: 'Sala abierta', color: '#2563eb' };
    }

    /** Ordena: en vivo primero, luego por fecha programada más cercana, luego las más recientes. */
    function ordenarSalas(salas, conteos, ahora) {
        ahora = ahora == null ? Date.now() : ahora;
        var peso = { vivo: 0, hoy: 1, proxima: 2, disponible: 3, finalizada: 4 };
        return salas.slice().sort(function (a, b) {
            var ea = estadoSala(a, (conteos && conteos[a.id]) || 0, ahora).codigo;
            var eb = estadoSala(b, (conteos && conteos[b.id]) || 0, ahora).codigo;
            if (peso[ea] !== peso[eb]) return peso[ea] - peso[eb];
            var ia = aMilis(a.scheduledAt), ib = aMilis(b.scheduledAt);
            if (ia != null && ib != null && ia !== ib) return ia - ib;
            return (aMilis(b.createdAt) || 0) - (aMilis(a.createdAt) || 0);
        });
    }

    function formatoDuracion(segundos) {
        segundos = Math.max(0, Math.round(Number(segundos) || 0));
        var h = Math.floor(segundos / 3600);
        var m = Math.floor((segundos % 3600) / 60);
        return h > 0 ? h + ' h ' + dosDigitos(m) + ' min' : m + ' min';
    }

    function csvCelda(valor) {
        var texto = String(valor == null ? '' : valor);
        // Evita que Excel interprete texto como fórmula
        if (/^[=+\-@\t\r]/.test(texto)) texto = "'" + texto;
        return '"' + texto.replace(/"/g, '""') + '"';
    }

    function asistenciaCsv(filas) {
        var encabezado = ['Nombre', 'Correo', 'Primera entrada', 'Última salida', 'Ingresos', 'Tiempo (min)'];
        var lineas = [encabezado.map(csvCelda).join(',')];
        filas.forEach(function (f) {
            var primera = aMilis(f.firstJoinAt), ultima = aMilis(f.lastLeaveAt || f.lastSeenAt);
            lineas.push([
                f.name, f.email,
                primera == null ? '' : new Date(primera).toLocaleString('es-EC'),
                ultima == null ? '' : new Date(ultima).toLocaleString('es-EC'),
                f.joins || 0, Math.round((f.totalSeconds || 0) / 60)
            ].map(csvCelda).join(','));
        });
        return '\ufeff' + lineas.join('\r\n');
    }

    var api = {
        VIGENCIA_PRESENCIA_MS: VIGENCIA_PRESENCIA_MS,
        escapeHtml: escapeHtml,
        aMilis: aMilis,
        esPersonal: esPersonal,
        puedeVerSala: puedeVerSala,
        esExpulsado: esExpulsado,
        textoProgramacion: textoProgramacion,
        estadoSala: estadoSala,
        ordenarSalas: ordenarSalas,
        formatoDuracion: formatoDuracion,
        asistenciaCsv: asistenciaCsv
    };

    if (typeof module === 'object' && module.exports) module.exports = api;
    global.VideoUtils = api;
})(typeof window !== 'undefined' ? window : globalThis);
