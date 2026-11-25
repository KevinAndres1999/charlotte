/**
 * Señalización WebRTC sobre Firestore (reemplaza a Socket.io, sin servidor propio).
 *
 * Expone un objeto con la misma forma que el socket que usaba el cliente:
 *   senal.on(evento, fn) · senal.emit(evento, carga) · senal.disconnect() · senal.id
 *
 * Estructura en Firestore (reglas en firestore.rules):
 *   videoRooms/{sala}/participants/{uid_sesion}  presencia y estado de cada sesión
 *   videoRooms/{sala}/signals/{id}               ofertas, respuestas y candidatos ICE (se borran al leerse)
 *   videoRooms/{sala}/messages/{id}              chat
 *   videoRooms/{sala}/events/{id}                reacciones y acciones del personal (silenciar, expulsar, terminar)
 *   videoRooms/{sala}/attendance/{uid}           asistencia por estudiante
 */
(function (global) {
    'use strict';

    var LATIDO_MS = 45000;
    var VIGENCIA_MS = 150000;
    var LOTE_CANDIDATOS_MS = 250;
    var VIDA_REACCION_MS = 20000;
    var ESPERA_SALIDA_MS = 2500;

    function nuevoIdSesion(uid) {
        var sufijo = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(2, 8);
        while (sufijo.length < 4) sufijo += '0';
        return uid + '_' + sufijo;
    }

    function uidDeSesion(pid) {
        var i = String(pid).lastIndexOf('_');
        return i > 0 ? String(pid).slice(0, i) : String(pid);
    }

    function milis(valor) {
        if (valor && typeof valor.toMillis === 'function') return valor.toMillis();
        return typeof valor === 'number' ? valor : null;
    }

    function esVigente(datos, referenciaMs) {
        var ms = milis(datos && datos.lastSeen);
        return ms === null || ms >= referenciaMs - VIGENCIA_MS;
    }

    function mensajeDeError(error) {
        var codigo = error && error.code;
        if (codigo === 'permission-denied') return 'No tienes acceso a esta sala o la clase ya terminó.';
        if (codigo === 'unavailable') return 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
        return 'No se pudo conectar a la sala.';
    }

    function resumen(pid, d) {
        return {
            socketId: pid,
            userName: d.name || 'Participante',
            isAdmin: !!d.isStaff,
            audio: d.audio !== false,
            video: d.video !== false,
            hand: !!d.hand,
            listenOnly: !!d.listenOnly,
            screen: !!d.screen,
            recording: !!d.recording
        };
    }

    var NOOP = function () {};

    function crear(opciones) {
        var firebase = opciones.firebase || global.firebase;
        var db = opciones.db;
        var FV = firebase.firestore.FieldValue;
        var roomId = opciones.roomId;
        var usuario = opciones.usuario; // { uid, name, email, isStaff }
        var pid = nuevoIdSesion(usuario.uid);
        var sala = db.collection('videoRooms').doc(roomId);
        var coleccion = function (nombre) { return sala.collection(nombre); };

        var manejadores = {};
        var conocidos = new Map();
        var bajas = [];
        var salio = false;
        var relojLatido = null;
        var ahoraServidor = Date.now();
        var contabilizado = 0;
        var secuencia = 0;
        var colaSenales = Promise.resolve();
        var lotes = new Map();
        var api = { id: pid, connected: false };

        function llamar(nombre, carga) {
            return Promise.all((manejadores[nombre] || []).slice().map(function (fn) {
                try { return Promise.resolve(fn(carga)).catch(function (e) { console.error('[senal]', nombre, e); }); }
                catch (e) { console.error('[senal]', nombre, e); return Promise.resolve(); }
            }));
        }

        api.on = function (nombre, fn) { (manejadores[nombre] = manejadores[nombre] || []).push(fn); return api; };
        api.off = function (nombre, fn) { manejadores[nombre] = (manejadores[nombre] || []).filter(function (h) { return h !== fn; }); return api; };

        function actualizarReloj(datos) {
            var ms = milis(datos && datos.lastSeen);
            if (ms !== null && ms > ahoraServidor) ahoraServidor = ms;
        }

        // ---------- Entrada a la sala ----------
        async function unirse() {
            var ref = coleccion('participants').doc(pid);
            try {
                await ref.set({
                    uid: usuario.uid, name: usuario.name, email: usuario.email || '', isStaff: !!usuario.isStaff,
                    joinedAt: FV.serverTimestamp(), lastSeen: FV.serverTimestamp(),
                    audio: true, video: true, hand: false, listenOnly: false, screen: false, recording: false
                });
            } catch (error) {
                console.error('[senal] no se pudo entrar:', error);
                llamar('error', { message: mensajeDeError(error) });
                return;
            }

            var propio = await ref.get();
            var datosPropios = propio.data({ serverTimestamps: 'estimate' }) || {};
            // La hora de referencia es la del servidor (sello de mi propio documento), no la del reloj del equipo
            ahoraServidor = milis(datosPropios.lastSeen) || Date.now();
            var unidoEn = datosPropios.joinedAt || firebase.firestore.Timestamp.now();
            contabilizado = Date.now();

            var instantanea = await coleccion('participants').get();
            var lista = [];
            instantanea.forEach(function (d) {
                if (d.id === pid) return;
                var datos = d.data({ serverTimestamps: 'estimate' });
                actualizarReloj(datos);
                conocidos.set(d.id, datos);
            });
            conocidos.forEach(function (datos, id) {
                if (esVigente(datos, ahoraServidor)) lista.push(resumen(id, datos));
                else conocidos.delete(id);
            });

            api.connected = true;
            registrarEntrada();
            llamar('connect', {});
            await llamar('room-joined', { roomId: roomId, participants: lista });
            if (salio) return;
            suscribir(unidoEn);
            relojLatido = setInterval(latido, LATIDO_MS);
        }

        // ---------- Escucha de cambios ----------
        function suscribir(unidoEn) {
            var alFallar = function (error) { console.warn('[senal] escucha interrumpida:', error && error.code); };

            bajas.push(coleccion('participants').onSnapshot(function (instantanea) {
                instantanea.docChanges().forEach(function (cambio) {
                    var id = cambio.doc.id;
                    var datos = cambio.doc.data({ serverTimestamps: 'estimate' });
                    actualizarReloj(datos);

                    if (id === pid) {
                        if (cambio.type === 'removed' && !salio) llamar('kick-participant', { reason: 'Fuiste retirado de la sala.' });
                        return;
                    }
                    if (cambio.type === 'removed') {
                        if (conocidos.delete(id)) llamar('user-left', { socketId: id, userName: datos.name });
                        return;
                    }
                    var anterior = conocidos.get(id);
                    if (!anterior) {
                        if (!esVigente(datos, ahoraServidor)) return;
                        conocidos.set(id, datos);
                        llamar('user-joined', resumen(id, datos));
                        return;
                    }
                    conocidos.set(id, datos);
                    notificarCambios(id, anterior, datos);
                });
            }, alFallar));

            bajas.push(coleccion('signals').where('toUid', '==', usuario.uid).onSnapshot(function (instantanea) {
                var nuevas = [];
                instantanea.docChanges().forEach(function (c) { if (c.type === 'added') nuevas.push(c.doc); });
                nuevas.sort(function (a, b) { return (a.data().seq || 0) - (b.data().seq || 0); });
                nuevas.forEach(function (d) {
                    colaSenales = colaSenales.then(function () { return procesarSenal(d); }).catch(function (e) { console.error('[senal]', e); });
                });
            }, alFallar));

            bajas.push(coleccion('messages').orderBy('createdAt').onSnapshot(function (instantanea) {
                instantanea.docChanges().forEach(function (c) {
                    if (c.type !== 'added') return;
                    var d = c.doc.data({ serverTimestamps: 'estimate' });
                    var cuando = milis(d.createdAt);
                    llamar('chat-message', {
                        socketId: d.from, userName: d.name || 'Participante', message: d.text,
                        timestamp: new Date(cuando || Date.now()).toISOString()
                    });
                });
            }, alFallar));

            bajas.push(coleccion('events').where('createdAt', '>=', unidoEn).onSnapshot(function (instantanea) {
                instantanea.docChanges().forEach(function (c) {
                    if (c.type !== 'added') return;
                    var d = c.doc.data({ serverTimestamps: 'estimate' });
                    if (d.from === pid) return;
                    if (d.type === 'reaction') llamar('reaction', { socketId: d.from, userName: d.name, reaction: d.emoji });
                    else if (d.type === 'mute' && d.toPid === pid) llamar('mute-participant', { reason: d.reason });
                    else if (d.type === 'kick' && d.toPid === pid) llamar('kick-participant', { reason: d.reason });
                    else if (d.type === 'end') llamar('room-closed', { message: 'La clase ha terminado.' });
                });
            }, alFallar));

            bajas.push(sala.onSnapshot(function (s) {
                var d = s.exists ? s.data() : null;
                if (!salio && (!d || d.active === false || d.status === 'ended')) {
                    llamar('room-closed', { message: 'La sala ha sido cerrada.' });
                }
            }, alFallar));
        }

        function notificarCambios(id, antes, ahora) {
            var base = { socketId: id, userName: ahora.name };
            if (antes.audio !== ahora.audio || antes.video !== ahora.video) {
                llamar('user-media-state', { socketId: id, audio: ahora.audio !== false, video: ahora.video !== false });
            }
            if (!!antes.hand !== !!ahora.hand) llamar('hand-raised', Object.assign({ raised: !!ahora.hand }, base));
            if (!!antes.listenOnly !== !!ahora.listenOnly) llamar('listen-only-mode', Object.assign({ enabled: !!ahora.listenOnly }, base));
            if (!!antes.screen !== !!ahora.screen) llamar(ahora.screen ? 'user-screen-share-started' : 'user-screen-share-stopped', { socketId: id });
            if (!!antes.recording !== !!ahora.recording) llamar('recording-state', Object.assign({ recording: !!ahora.recording }, base));
        }

        async function asegurarConocido(id) {
            if (conocidos.has(id)) return true;
            var instantanea = await coleccion('participants').doc(id).get();
            if (!instantanea.exists) return false;
            var datos = instantanea.data({ serverTimestamps: 'estimate' });
            if (!conocidos.has(id)) {
                conocidos.set(id, datos);
                await llamar('user-joined', resumen(id, datos));
            }
            return true;
        }

        async function procesarSenal(documento) {
            var d = documento.data();
            if (d.to !== pid) return; // señal de otra pestaña del mismo usuario
            documento.ref.delete().catch(NOOP);
            if (!(await asegurarConocido(d.from))) return;
            var carga;
            try { carga = JSON.parse(d.data); } catch (e) { return; }
            if (d.type === 'offer') await llamar('offer', { from: d.from, offer: carga });
            else if (d.type === 'answer') await llamar('answer', { from: d.from, answer: carga });
            else if (d.type === 'candidates') {
                for (var i = 0; i < carga.length; i++) await llamar('ice-candidate', { from: d.from, candidate: carga[i] });
            }
        }

        // ---------- Envío ----------
        function enviarSenal(para, tipo, carga) {
            var destino = conocidos.get(para);
            var uidDestino = destino && destino.uid ? destino.uid : uidDeSesion(para);
            return coleccion('signals').add({
                from: pid, fromUid: usuario.uid, to: para, toUid: uidDestino, type: tipo,
                data: JSON.stringify(carga), seq: Date.now() * 1000 + (secuencia++ % 1000),
                createdAt: FV.serverTimestamp()
            }).catch(function (e) { console.warn('[senal] no se pudo enviar', tipo, e && e.code); });
        }

        function vaciarLote(para) {
            var lote = lotes.get(para);
            if (!lote) return Promise.resolve();
            clearTimeout(lote.reloj);
            lotes.delete(para);
            return lote.candidatos.length ? enviarSenal(para, 'candidates', lote.candidatos) : Promise.resolve();
        }

        function encolarCandidato(para, candidato) {
            var lote = lotes.get(para);
            if (!lote) {
                lote = { candidatos: [], reloj: null };
                lotes.set(para, lote);
                lote.reloj = setTimeout(function () { vaciarLote(para); }, LOTE_CANDIDATOS_MS);
            }
            lote.candidatos.push(candidato && typeof candidato.toJSON === 'function' ? candidato.toJSON() : candidato);
        }

        function parche(campos) {
            return coleccion('participants').doc(pid).update(campos).catch(function (e) { console.warn('[senal] estado no actualizado', e && e.code); });
        }

        function evento(tipo, extra) {
            var ref = coleccion('events').doc();
            var datos = Object.assign({ from: pid, fromUid: usuario.uid, type: tipo, name: usuario.name, createdAt: FV.serverTimestamp() }, extra || {});
            return ref.set(datos).then(function () { return ref; }).catch(function (e) { console.warn('[senal] evento rechazado', tipo, e && e.code); return null; });
        }

        api.emit = function (nombre, carga) {
            carga = carga || {};
            switch (nombre) {
                case 'join-room': return unirse();
                case 'offer': return enviarSenal(carga.to, 'offer', carga.offer);
                case 'answer': return enviarSenal(carga.to, 'answer', carga.answer);
                case 'ice-candidate': return encolarCandidato(carga.to, carga.candidate);
                case 'chat-message':
                    return coleccion('messages').add({
                        from: pid, fromUid: usuario.uid, name: usuario.name, text: String(carga.message || '').slice(0, 500), createdAt: FV.serverTimestamp()
                    }).catch(function (e) { console.warn('[senal] mensaje rechazado', e && e.code); });
                case 'media-state-change': return parche({ audio: carga.audio !== false, video: carga.video !== false });
                case 'hand-raised': return parche({ hand: !!carga.raised });
                case 'listen-only-mode': return parche({ listenOnly: !!carga.enabled });
                case 'screen-share-started': return parche({ screen: true });
                case 'screen-share-stopped': return parche({ screen: false });
                case 'recording-state': return parche({ recording: !!carga.recording });
                case 'reaction':
                    return evento('reaction', { emoji: String(carga.reaction || '').slice(0, 8) }).then(function (ref) {
                        if (ref) setTimeout(function () { ref.delete().catch(NOOP); }, VIDA_REACCION_MS);
                    });
                case 'mute-participant':
                    return evento('mute', { toPid: carga.socketId, reason: String(carga.reason || '').slice(0, 200) });
                case 'kick-participant': {
                    var objetivo = conocidos.get(carga.socketId);
                    return evento('kick', { toPid: carga.socketId, reason: String(carga.reason || '').slice(0, 200) }).then(function () {
                        var tareas = [coleccion('participants').doc(carga.socketId).delete().catch(NOOP)];
                        if (objetivo && objetivo.uid) tareas.push(sala.update({ kicked: FV.arrayUnion(objetivo.uid) }).catch(NOOP));
                        return Promise.all(tareas);
                    });
                }
                case 'end-class':
                    return sala.update({ status: 'ended' }).catch(NOOP).then(function () { return evento('end'); });
                default:
                    return Promise.resolve();
            }
        };

        // ---------- Presencia y asistencia ----------
        function latido() {
            coleccion('participants').doc(pid).update({ lastSeen: FV.serverTimestamp() }).catch(NOOP);
            registrarAvance(false);
        }

        function registrarEntrada() {
            var ref = coleccion('attendance').doc(usuario.uid);
            return ref.get().then(function (s) {
                var datos = { name: usuario.name, email: usuario.email || '', lastJoinAt: FV.serverTimestamp(), lastSeenAt: FV.serverTimestamp(), joins: FV.increment(1), open: true };
                if (!s.exists) { datos.firstJoinAt = FV.serverTimestamp(); datos.totalSeconds = 0; }
                return ref.set(datos, { merge: true });
            }).catch(NOOP);
        }

        function registrarAvance(final) {
            var ahora = Date.now();
            var segundos = Math.max(0, Math.round((ahora - contabilizado) / 1000));
            contabilizado = ahora;
            var datos = { lastSeenAt: FV.serverTimestamp(), totalSeconds: FV.increment(segundos) };
            if (final) { datos.open = false; datos.lastLeaveAt = FV.serverTimestamp(); }
            return coleccion('attendance').doc(usuario.uid).set(datos, { merge: true }).catch(NOOP);
        }

        // ---------- Salida ----------
        api.disconnect = function () {
            if (salio) return Promise.resolve();
            salio = true;
            api.connected = false;
            clearInterval(relojLatido);
            lotes.forEach(function (l) { clearTimeout(l.reloj); });
            lotes.clear();
            bajas.forEach(function (baja) { try { baja(); } catch (e) { /* ya cancelada */ } });
            var terminar = Promise.all([
                registrarAvance(true),
                coleccion('participants').doc(pid).delete().catch(NOOP)
            ]);
            var limite = new Promise(function (resolver) { setTimeout(resolver, ESPERA_SALIDA_MS); });
            return Promise.race([terminar, limite]).then(function () { llamar('disconnect', {}); });
        };

        api.participantes = function () { return Array.from(conocidos.keys()); };
        return api;
    }

    var internos = { nuevoIdSesion: nuevoIdSesion, uidDeSesion: uidDeSesion, esVigente: esVigente, resumen: resumen, VIGENCIA_MS: VIGENCIA_MS, LATIDO_MS: LATIDO_MS };
    var api = { crear: crear, _internos: internos };

    if (typeof module === 'object' && module.exports) module.exports = api;
    global.CharlotteSignaling = api;
})(typeof window !== 'undefined' ? window : globalThis);
