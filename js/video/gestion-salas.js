/**
 * Gestión de salas de videoconferencia (crear, programar, editar, asistencia).
 * Se monta en el panel del administrador y en la página de clases en vivo (para docentes).
 *
 *   const gestion = VideoGestion.montar(contenedor, { db, firebase, auth });
 *   gestion.recargar(); gestion.nueva();
 */
(function (global) {
    'use strict';

    var U = global.VideoUtils;
    var PROGRAMAS = ['Belleza Integral', 'Panadería y Pastelería', 'Asesoría Técnica'];
    var SEDES = ['Carapungo', 'Sangolquí'];
    var HORARIOS = ['Sábado Matutina', 'Sábado Vespertina', 'Domingo Matutina'];
    var esc = U.escapeHtml;

    function aValorLocal(ms) {
        if (ms == null) return '';
        var f = new Date(ms);
        var p = function (n) { return n < 10 ? '0' + n : String(n); };
        return f.getFullYear() + '-' + p(f.getMonth() + 1) + '-' + p(f.getDate()) + 'T' + p(f.getHours()) + ':' + p(f.getMinutes());
    }

    function montar(contenedor, ctx) {
        var db = ctx.db;
        var firebase = ctx.firebase || global.firebase;
        var FV = firebase.firestore.FieldValue;
        var yo = { uid: null, name: 'Docente', role: '', esAdmin: false };
        var salas = [];
        var conteos = {};
        var cargando = false;

        contenedor.classList.add('vcg');
        contenedor.innerHTML = '<div class="vcg-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando...</div>';

        // ---------- Avisos y confirmaciones sin alert() ----------
        function aviso(texto, tipo) {
            var caja = document.createElement('div');
            caja.className = 'vcg-aviso vcg-aviso-' + (tipo || 'ok');
            caja.setAttribute('role', 'status');
            caja.textContent = texto;
            document.body.appendChild(caja);
            setTimeout(function () { caja.remove(); }, 3200);
        }

        function ventana(titulo, cuerpoHtml, ancho) {
            var capa = document.createElement('div');
            capa.className = 'vcg-capa';
            capa.innerHTML = '<div class="vcg-modal" role="dialog" aria-modal="true" aria-label="' + esc(titulo) + '" style="max-width:' + (ancho || 560) + 'px">' +
                '<header><h3>' + esc(titulo) + '</h3><button type="button" class="vcg-cerrar" aria-label="Cerrar"><i class="fas fa-times"></i></button></header>' +
                '<div class="vcg-cuerpo">' + cuerpoHtml + '</div></div>';
            document.body.appendChild(capa);
            var cerrar = function () { capa.remove(); document.removeEventListener('keydown', alTeclear); };
            var alTeclear = function (e) { if (e.key === 'Escape') cerrar(); };
            document.addEventListener('keydown', alTeclear);
            capa.addEventListener('click', function (e) { if (e.target === capa) cerrar(); });
            capa.querySelector('.vcg-cerrar').addEventListener('click', cerrar);
            return { capa: capa, cerrar: cerrar };
        }

        function confirmar(titulo, texto, textoBoton, peligro) {
            return new Promise(function (resolver) {
                var v = ventana(titulo, '<p class="vcg-texto">' + esc(texto) + '</p><div class="vcg-acciones"><button type="button" class="vcg-btn" data-no>Cancelar</button>' +
                    '<button type="button" class="vcg-btn ' + (peligro ? 'vcg-peligro' : 'vcg-primario') + '" data-si>' + esc(textoBoton) + '</button></div>', 440);
                v.capa.querySelector('[data-no]').addEventListener('click', function () { v.cerrar(); resolver(false); });
                v.capa.querySelector('[data-si]').addEventListener('click', function () { v.cerrar(); resolver(true); });
                v.capa.querySelector('.vcg-cerrar').addEventListener('click', function () { resolver(false); });
            });
        }

        // ---------- Datos ----------
        async function cargarUsuario() {
            var u = (ctx.auth || firebase.auth()).currentUser;
            if (!u) return;
            yo.uid = u.uid;
            try {
                var perfil = (await db.collection('users').doc(u.uid).get()).data() || {};
                yo.name = perfil.name || u.displayName || u.email || 'Docente';
                yo.role = String(perfil.role || perfil.rol || '').toLowerCase();
            } catch (e) { yo.name = u.displayName || u.email || 'Docente'; }
            yo.esAdmin = yo.role === 'admin' || yo.role === 'superadmin';
        }

        async function recargar() {
            if (cargando) return;
            cargando = true;
            try {
                if (!yo.uid) await cargarUsuario();
                var instantanea = await db.collection('videoRooms').where('active', '==', true).get();
                salas = [];
                instantanea.forEach(function (d) {
                    var sala = Object.assign({ id: d.id }, d.data());
                    if (yo.esAdmin || sala.createdByUid === yo.uid) salas.push(sala);
                });
                var desde = firebase.firestore.Timestamp.fromMillis(Date.now() - U.VIGENCIA_PRESENCIA_MS);
                conteos = {};
                await Promise.all(salas.map(function (sala) {
                    return db.collection('videoRooms').doc(sala.id).collection('participants').where('lastSeen', '>=', desde).get()
                        .then(function (s) { conteos[sala.id] = s.size; })
                        .catch(function () { conteos[sala.id] = 0; });
                }));
                pintar();
            } catch (error) {
                console.error('[gestion-salas]', error);
                contenedor.innerHTML = '<div class="vcg-vacio vcg-error"><i class="fas fa-circle-exclamation"></i> No se pudieron cargar las salas. Revisa tu conexión e inténtalo de nuevo.</div>';
            } finally {
                cargando = false;
            }
        }

        // ---------- Pantalla principal ----------
        function pintar() {
            var ordenadas = U.ordenarSalas(salas, conteos);
            var enVivo = ordenadas.filter(function (s) { return (conteos[s.id] || 0) > 0 && s.status !== 'ended'; }).length;
            contenedor.innerHTML =
                '<div class="vcg-barra"><div class="vcg-resumen"><strong>' + salas.length + '</strong> sala' + (salas.length === 1 ? '' : 's') +
                (enVivo ? ' · <span class="vcg-vivo"><i class="fas fa-circle"></i> ' + enVivo + ' en vivo</span>' : '') + '</div>' +
                '<div class="vcg-barra-botones"><button type="button" class="vcg-btn" data-accion="recargar"><i class="fas fa-rotate"></i> Actualizar</button>' +
                '<button type="button" class="vcg-btn vcg-primario" data-accion="nueva"><i class="fas fa-plus"></i> Nueva sala</button></div></div>' +
                (ordenadas.length ? '<div class="vcg-grid">' + ordenadas.map(tarjeta).join('') + '</div>' :
                    '<div class="vcg-vacio"><i class="fas fa-video-slash"></i><h4>Aún no tienes salas</h4><p>Crea una sala, elige el programa, la sede y el horario, y comparte el enlace con tus estudiantes.</p></div>');
        }

        function tarjeta(sala) {
            var enSala = conteos[sala.id] || 0;
            var estado = U.estadoSala(sala, enSala);
            var detalles = [sala.programa || 'Todos los programas']
                .concat(sala.sedes && sala.sedes.length ? sala.sedes : [])
                .concat(sala.horarios && sala.horarios.length ? sala.horarios : []);
            var finalizada = sala.status === 'ended';
            return '<article class="vcg-tarjeta' + (estado.codigo === 'vivo' ? ' vcg-en-vivo' : '') + (finalizada ? ' vcg-finalizada' : '') + '" data-id="' + esc(sala.id) + '">' +
                '<div class="vcg-tarjeta-arriba"><span class="vcg-estado" style="--estado:' + estado.color + '"><i class="fas fa-circle"></i> ' + esc(finalizada ? 'Finalizada' : estado.etiqueta) + '</span>' +
                '<span class="vcg-cuenta"><i class="fas fa-users"></i> ' + enSala + '/' + (sala.maxParticipants || 30) + '</span></div>' +
                '<h4>' + esc(sala.name) + '</h4>' +
                (sala.description ? '<p class="vcg-desc">' + esc(sala.description) + '</p>' : '') +
                '<div class="vcg-etiquetas">' + detalles.map(function (d) { return '<span>' + esc(d) + '</span>'; }).join('') + '</div>' +
                (yo.esAdmin && sala.createdByName ? '<p class="vcg-creador"><i class="fas fa-chalkboard-user"></i> ' + esc(sala.createdByName) + '</p>' : '') +
                '<div class="vcg-botones">' +
                (finalizada ? '<button type="button" class="vcg-btn" data-accion="reabrir"><i class="fas fa-rotate-left"></i> Reabrir</button>'
                    : '<button type="button" class="vcg-btn vcg-primario" data-accion="entrar"><i class="fas fa-door-open"></i> Entrar</button>') +
                '<button type="button" class="vcg-btn" data-accion="enlace" title="Copiar enlace para estudiantes"><i class="far fa-copy"></i> Enlace</button>' +
                '<button type="button" class="vcg-btn" data-accion="asistencia"><i class="fas fa-clipboard-user"></i> Asistencia</button>' +
                '<button type="button" class="vcg-btn" data-accion="editar"><i class="fas fa-pen"></i></button>' +
                (finalizada ? '' : '<button type="button" class="vcg-btn" data-accion="finalizar" title="Finalizar la clase"><i class="fas fa-flag-checkered"></i></button>') +
                '<button type="button" class="vcg-btn vcg-peligro-suave" data-accion="eliminar" title="Eliminar sala"><i class="fas fa-trash"></i></button>' +
                '</div></article>';
        }

        function enlaceDe(id) {
            return global.location.origin + '/videoconferencia.html?room=' + encodeURIComponent(id);
        }

        // ---------- Crear / editar ----------
        function formulario(sala) {
            var editando = !!sala;
            sala = sala || {};
            var programaActual = sala.programa || '';
            var marcados = function (lista, valor) { return (lista || []).indexOf(valor) !== -1 ? ' checked' : ''; };
            var cuerpo =
                '<form class="vcg-form" novalidate>' +
                '<label>Nombre de la clase<input name="name" maxlength="120" required value="' + esc(sala.name || '') + '" placeholder="Ej. Panadería · Fermentación de masas"></label>' +
                '<label>Descripción<textarea name="description" rows="2" maxlength="300" placeholder="Qué se verá en la clase">' + esc(sala.description || '') + '</textarea></label>' +
                '<div class="vcg-dos">' +
                '<label>Programa<select name="programa"><option value="">Todos los programas</option>' +
                PROGRAMAS.map(function (p) { return '<option' + (p === programaActual ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></label>' +
                '<label>Fecha y hora (opcional)<input type="datetime-local" name="scheduledAt" value="' + esc(aValorLocal(U.aMilis(sala.scheduledAt))) + '"></label></div>' +
                '<fieldset><legend>Sedes <small>(ninguna marcada = todas)</small></legend>' +
                SEDES.map(function (s) { return '<label class="vcg-check"><input type="checkbox" name="sedes" value="' + esc(s) + '"' + marcados(sala.sedes, s) + '> ' + esc(s) + '</label>'; }).join('') + '</fieldset>' +
                '<fieldset><legend>Horarios <small>(ninguno marcado = todos)</small></legend>' +
                HORARIOS.map(function (h) { return '<label class="vcg-check"><input type="checkbox" name="horarios" value="' + esc(h) + '"' + marcados(sala.horarios, h) + '> ' + esc(h) + '</label>'; }).join('') + '</fieldset>' +
                '<label>Capacidad máxima<input type="number" name="maxParticipants" min="2" max="30" value="' + (sala.maxParticipants || 30) + '"><small>Hasta 30 personas: estudiantes conectados al docente, sin conexiones directas entre alumnos.</small></label>' +
                '<p class="vcg-error-form" role="alert" hidden></p>' +
                '<div class="vcg-acciones"><button type="button" class="vcg-btn" data-cancelar>Cancelar</button><button type="submit" class="vcg-btn vcg-primario">' + (editando ? 'Guardar cambios' : 'Crear sala') + '</button></div></form>';
            var v = ventana(editando ? 'Editar sala' : 'Nueva sala', cuerpo, 600);
            var form = v.capa.querySelector('form');
            var mensaje = form.querySelector('.vcg-error-form');
            form.querySelector('[data-cancelar]').addEventListener('click', v.cerrar);
            form.addEventListener('submit', async function (e) {
                e.preventDefault();
                var datos = new FormData(form);
                var nombre = String(datos.get('name') || '').trim();
                var capacidad = parseInt(datos.get('maxParticipants'), 10);
                if (!nombre) { mensaje.textContent = 'Escribe el nombre de la clase.'; mensaje.hidden = false; return; }
                if (!(capacidad >= 2 && capacidad <= 30)) { mensaje.textContent = 'La capacidad debe estar entre 2 y 30.'; mensaje.hidden = false; return; }
                var programada = String(datos.get('scheduledAt') || '');
                var campos = {
                    name: nombre,
                    description: String(datos.get('description') || '').trim(),
                    programa: String(datos.get('programa') || ''),
                    sedes: datos.getAll('sedes'),
                    horarios: datos.getAll('horarios'),
                    scheduledAt: programada ? firebase.firestore.Timestamp.fromMillis(new Date(programada).getTime()) : null,
                    maxParticipants: capacidad
                };
                var boton = form.querySelector('[type=submit]');
                boton.disabled = true;
                try {
                    if (editando) {
                        await db.collection('videoRooms').doc(sala.id).update(campos);
                        aviso('Sala actualizada');
                    } else {
                        await db.collection('videoRooms').add(Object.assign({}, campos, {
                            active: true, status: 'scheduled', kicked: [],
                            createdByUid: yo.uid, createdByName: yo.name, createdAt: FV.serverTimestamp()
                        }));
                        aviso('Sala creada. Ya puedes compartir el enlace.');
                    }
                    v.cerrar();
                    recargar();
                } catch (error) {
                    console.error('[gestion-salas]', error);
                    mensaje.textContent = error && error.code === 'permission-denied' ? 'No tienes permiso para esta acción.' : 'No se pudo guardar. Inténtalo de nuevo.';
                    mensaje.hidden = false;
                    boton.disabled = false;
                }
            });
            var primero = form.querySelector('input[name=name]');
            if (primero) primero.focus();
        }

        // ---------- Asistencia ----------
        async function verAsistencia(sala) {
            var v = ventana('Asistencia · ' + sala.name, '<div class="vcg-vacio"><i class="fas fa-spinner fa-spin"></i> Cargando...</div>', 760);
            try {
                var instantanea = await db.collection('videoRooms').doc(sala.id).collection('attendance').get();
                var filas = [];
                instantanea.forEach(function (d) { filas.push(Object.assign({ uid: d.id }, d.data())); });
                filas.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'es'); });
                var cuerpo = v.capa.querySelector('.vcg-cuerpo');
                if (!filas.length) { cuerpo.innerHTML = '<div class="vcg-vacio"><i class="fas fa-user-clock"></i><p>Todavía nadie ha entrado a esta sala.</p></div>'; return; }
                cuerpo.innerHTML =
                    '<div class="vcg-barra"><div class="vcg-resumen"><strong>' + filas.length + '</strong> persona' + (filas.length === 1 ? '' : 's') + ' asistieron</div>' +
                    '<button type="button" class="vcg-btn" data-csv><i class="fas fa-file-csv"></i> Descargar CSV</button></div>' +
                    '<div class="vcg-tabla-caja"><table class="vcg-tabla"><thead><tr><th>Nombre</th><th>Primera entrada</th><th>Última salida</th><th>Ingresos</th><th>Tiempo</th></tr></thead><tbody>' +
                    filas.map(function (f) {
                        var primera = U.aMilis(f.firstJoinAt), ultima = U.aMilis(f.lastLeaveAt || f.lastSeenAt);
                        return '<tr><td><strong>' + esc(f.name || 'Sin nombre') + '</strong><br><small>' + esc(f.email || '') + '</small></td>' +
                            '<td>' + (primera == null ? '—' : esc(new Date(primera).toLocaleString('es-EC'))) + '</td>' +
                            '<td>' + (ultima == null ? '—' : esc(new Date(ultima).toLocaleString('es-EC'))) + (f.open ? ' <span class="vcg-badge">en línea</span>' : '') + '</td>' +
                            '<td>' + (f.joins || 0) + '</td><td>' + esc(U.formatoDuracion(f.totalSeconds)) + '</td></tr>';
                    }).join('') + '</tbody></table></div>';
                cuerpo.querySelector('[data-csv]').addEventListener('click', function () {
                    var blob = new Blob([U.asistenciaCsv(filas)], { type: 'text/csv;charset=utf-8' });
                    var enlace = document.createElement('a');
                    enlace.href = URL.createObjectURL(blob);
                    enlace.download = 'asistencia-' + String(sala.name || 'clase').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.csv';
                    document.body.appendChild(enlace);
                    enlace.click();
                    enlace.remove();
                    setTimeout(function () { URL.revokeObjectURL(enlace.href); }, 5000);
                });
            } catch (error) {
                console.error('[gestion-salas]', error);
                v.capa.querySelector('.vcg-cuerpo').innerHTML = '<div class="vcg-vacio vcg-error">No se pudo cargar la asistencia.</div>';
            }
        }

        // ---------- Acciones ----------
        async function copiarEnlace(id) {
            var enlace = enlaceDe(id);
            try {
                await global.navigator.clipboard.writeText(enlace);
                aviso('Enlace copiado');
            } catch (e) {
                global.prompt('Copia este enlace:', enlace);
            }
        }

        async function cambiar(sala, campos, mensajeOk) {
            try {
                await db.collection('videoRooms').doc(sala.id).update(campos);
                aviso(mensajeOk);
                recargar();
            } catch (error) {
                console.error('[gestion-salas]', error);
                aviso(error && error.code === 'permission-denied' ? 'No tienes permiso para esta acción.' : 'No se pudo completar la acción.', 'error');
            }
        }

        contenedor.addEventListener('click', async function (e) {
            var boton = e.target.closest('[data-accion]');
            if (!boton || !contenedor.contains(boton)) return;
            var accion = boton.getAttribute('data-accion');
            if (accion === 'recargar') return recargar();
            if (accion === 'nueva') return formulario(null);
            var tarjetaEl = boton.closest('[data-id]');
            var sala = tarjetaEl && salas.find(function (s) { return s.id === tarjetaEl.getAttribute('data-id'); });
            if (!sala) return;
            if (accion === 'entrar') { global.open(enlaceDe(sala.id), '_blank', 'noopener'); return; }
            if (accion === 'enlace') return copiarEnlace(sala.id);
            if (accion === 'asistencia') return verAsistencia(sala);
            if (accion === 'editar') return formulario(sala);
            if (accion === 'reabrir') return cambiar(sala, { status: 'scheduled', kicked: [] }, 'Sala reabierta');
            if (accion === 'finalizar') {
                if (await confirmar('Finalizar la clase', 'Se cerrará la sala y se desconectará a quienes sigan dentro. Podrás reabrirla después.', 'Finalizar', true)) {
                    cambiar(sala, { status: 'ended' }, 'Clase finalizada');
                }
                return;
            }
            if (accion === 'eliminar') {
                if (await confirmar('Eliminar sala', '«' + sala.name + '» dejará de aparecer para todos. La asistencia ya registrada se conserva.', 'Eliminar', true)) {
                    cambiar(sala, { active: false }, 'Sala eliminada');
                }
            }
        });

        recargar();
        var refresco = setInterval(function () { if (!document.hidden && contenedor.isConnected && !document.querySelector('.vcg-capa')) recargar(); }, 45000);

        return {
            recargar: recargar,
            nueva: function () { formulario(null); },
            destruir: function () { clearInterval(refresco); contenedor.innerHTML = ''; }
        };
    }

    global.VideoGestion = { montar: montar, PROGRAMAS: PROGRAMAS, SEDES: SEDES, HORARIOS: HORARIOS };
})(typeof window !== 'undefined' ? window : globalThis);
