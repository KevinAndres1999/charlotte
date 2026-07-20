(function() {
    'use strict';

    const TABS = {
        actividades: 'actividades',
        resultados: 'resultados'
    };

    function switchTab(tab) {
        const tabActividades = document.getElementById('tabActividades');
        const tabResultados = document.getElementById('tabResultadosActividades');
        const panelResultados = document.getElementById('panelResultadosActividades');
        const seccion = document.getElementById('entregas-viewer');

        if (!tabActividades || !tabResultados || !panelResultados || !seccion) {
            console.warn('ResultadosActividades: elementos de tabs no encontrados');
            return;
        }

        const mostrarResultados = tab === 'resultados';

        if (mostrarResultados) {
            tabResultados.style.background = '#10b981';
            tabResultados.style.color = 'white';
            tabActividades.style.background = '#f1f5f9';
            tabActividades.style.color = '#64748b';
            seccion.classList.add('mostrando-resultados');
            panelResultados.style.display = 'block';
            load();
        } else {
            tabActividades.style.background = '#0a2463';
            tabActividades.style.color = 'white';
            tabResultados.style.background = '#f1f5f9';
            tabResultados.style.color = '#64748b';
            seccion.classList.remove('mostrando-resultados');
            panelResultados.style.display = 'none';
        }
    }

    function switchActividadesTab(tab) {
        switchTab(tab);
    }

    function switchResultadosTab(tab) {
        const tabRespondidos = document.getElementById('tabRespondidosActividades');
        const tabNoRespondidos = document.getElementById('tabNoRespondidosActividades');
        const panelRespondidos = document.getElementById('panelRespondidosActividades');
        const panelNoRespondidos = document.getElementById('panelNoRespondidosActividades');

        if (!tabRespondidos || !tabNoRespondidos || !panelRespondidos || !panelNoRespondidos) {
            console.warn('ResultadosActividades: elementos de sub-tabs no encontrados');
            return;
        }

        if (tab === 'respondidos') {
            tabRespondidos.style.background = '#10b981';
            tabRespondidos.style.color = 'white';
            tabNoRespondidos.style.background = '#f1f5f9';
            tabNoRespondidos.style.color = '#64748b';
            panelRespondidos.style.display = 'block';
            panelNoRespondidos.style.display = 'none';
            load();
        } else if (tab === 'noRespondidos') {
            tabNoRespondidos.style.background = '#10b981';
            tabNoRespondidos.style.color = 'white';
            tabRespondidos.style.background = '#f1f5f9';
            tabRespondidos.style.color = '#64748b';
            panelRespondidos.style.display = 'none';
            panelNoRespondidos.style.display = 'block';
            loadNoRespondidos();
        }
    }

    function buildApprovedUsers() {
        const usersMap = {};
        const approvedUsersMap = {};
        const approvedEmailsSet = new Set();

        return getDocs(collection(db, 'users')).then(usersSnapshot => {
            usersSnapshot.forEach(docSnap => {
                const u = docSnap.data();
                const emailKey = (u.email || '').toString().toLowerCase();
                if (emailKey) {
                    usersMap[emailKey] = u;
                    if (window.allApprovedUsers && Array.isArray(window.allApprovedUsers)) {
                        const approvedUser = window.allApprovedUsers.find(au => (au.email || '').toString().toLowerCase() === emailKey);
                        if (approvedUser) {
                            approvedUsersMap[emailKey] = approvedUser;
                            approvedEmailsSet.add(emailKey);
                        }
                    }
                }
            });

            if (approvedEmailsSet.size === 0 && Array.isArray(window.allApprovedUsers)) {
                window.allApprovedUsers.forEach(au => {
                    const emailKey = (au.email || '').toString().toLowerCase();
                    if (emailKey) {
                        approvedUsersMap[emailKey] = au;
                        approvedEmailsSet.add(emailKey);
                    }
                });
            }

            if (approvedEmailsSet.size === 0) {
                Object.keys(usersMap).forEach(emailKey => approvedEmailsSet.add(emailKey));
            }

            return { usersMap, approvedUsersMap, approvedEmailsSet };
        });
    }

    function loadActividadesSelect() {
        const select = document.getElementById('filtroActividadResultados');
        const selectNoResp = document.getElementById('filtroActividadNoRespondidos');
        if (!select && !selectNoResp) return Promise.resolve();

        return Promise.all([
            getDocs(collection(db, 'activities')).catch(() => []),
            getDocs(collection(db, 'actividades_interactivas')).catch(() => [])
        ]).then(([actSnapshot, iaSnapshot]) => {
            const map = {};
            actSnapshot.forEach(d => { map[d.id] = { ...d.data(), coleccion: 'activities' }; });
            iaSnapshot.forEach(d => { map[d.id] = { ...d.data(), coleccion: 'actividades_interactivas' }; });

            const actividades = Object.entries(map).map(([id, a]) => ({ id, titulo: a.titulo || a.nombre || 'Sin título' }));
            actividades.sort((a, b) => a.titulo.localeCompare(b.titulo));

            const currentValue = select ? select.value : '';
            const currentNoResp = selectNoResp ? selectNoResp.value : '';

            if (select) {
                select.innerHTML = '<option value="">Todas las actividades</option>' +
                    actividades.map(a => `<option value="${a.id}">${a.titulo}</option>`).join('');
                select.value = currentValue;
            }
            if (selectNoResp) {
                selectNoResp.innerHTML = '<option value="">Seleccionar actividad</option>' +
                    actividades.map(a => `<option value="${a.id}">${a.titulo}</option>`).join('');
                selectNoResp.value = currentNoResp;
            }
        });
    }

    async function load() {
        const container = document.getElementById('resultadosActividadesList');
        if (!container) return;
        container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-spinner fa-spin" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">Cargando resultados...</p></div>';

        try {
            await loadActividadesSelect();

            const [entregasSnap, entregasIASnap, { approvedUsersMap, usersMap, approvedEmailsSet }] = await Promise.all([
                getDocs(collection(db, 'entregas')).catch(() => []),
                getDocs(collection(db, 'entregas_interactivas')).catch(() => []),
                buildApprovedUsers()
            ]);

            const actividadesMap = {};
            (await getDocs(collection(db, 'activities'))).forEach(d => { actividadesMap[d.id] = d.data(); });
            (await getDocs(collection(db, 'actividades_interactivas'))).forEach(d => { actividadesMap[d.id] = d.data(); });

            const entregas = [];
            entregasSnap.forEach(d => entregas.push({ id: d.id, ...d.data(), tipo: 'actividad' }));
            entregasIASnap.forEach(d => entregas.push({ id: d.id, ...d.data(), tipo: 'interactiva' }));

            const respuestasMap = new Map();
            entregas.forEach(e => {
                const estudianteIdKey = (e.estudianteId || '').toString().toLowerCase();
                if (!estudianteIdKey || !approvedEmailsSet.has(estudianteIdKey)) return;

                const actividad = actividadesMap[e.actividadId];
                if (!actividad) return;

                const usuario = approvedUsersMap[estudianteIdKey] || usersMap[estudianteIdKey] || {};

                const respuesta = {
                    id: e.id,
                    ...e,
                    actividadTitulo: actividad.titulo || actividad.nombre || 'Actividad eliminada',
                    actividadPrograma: actividad.programa || 'N/A',
                    estudianteNombre: usuario.name || e.nombre || e.estudianteId,
                    estudiantePrograma: usuario.programa || 'N/A',
                    estudianteSede: usuario.sede || 'N/A',
                    estudianteHorario: usuario.horario || 'N/A'
                };

                const clave = `${e.estudianteId}_${e.actividadId}`;
                const existente = respuestasMap.get(clave);
                if (!existente) {
                    respuestasMap.set(clave, respuesta);
                } else {
                    const fechaExistente = existente.fechaEntrega || existente.fechaRespuesta || 0;
                    const fechaNueva = e.fechaEntrega || e.fechaRespuesta || 0;
                    if (new Date(fechaNueva) > new Date(fechaExistente)) {
                        respuestasMap.set(clave, respuesta);
                    }
                }
            });

            let respuestas = Array.from(respuestasMap.values());

            const filtroPrograma = val('filtroProgResultadosActividades');
            const filtroSede = val('filtroSedeResultadosActividades');
            const filtroHorario = val('filtroHorarioResultadosActividades');
            const filtroActividad = val('filtroActividadResultados');
            const busqueda = (val('buscarEstudianteResultadosActividades') || '').toLowerCase();
            const orden = val('ordenResultadosActividades');

            let filtradas = respuestas.filter(r => {
                const matchPrograma = !filtroPrograma || r.actividadPrograma === filtroPrograma || r.estudiantePrograma === filtroPrograma;
                const matchSede = !filtroSede || r.estudianteSede === filtroSede;
                const matchHorario = !filtroHorario || r.estudianteHorario === filtroHorario;
                const matchActividad = !filtroActividad || r.actividadId === filtroActividad;
                const matchBusqueda = !busqueda ||
                    r.estudianteNombre.toLowerCase().includes(busqueda) ||
                    r.estudianteId.toLowerCase().includes(busqueda);
                return matchPrograma && matchSede && matchHorario && matchActividad && matchBusqueda;
            });

            filtradas.sort((a, b) => {
                switch (orden) {
                    case 'fecha-desc': return new Date(b.fechaEntrega || b.fechaRespuesta || 0) - new Date(a.fechaEntrega || a.fechaRespuesta || 0);
                    case 'fecha-asc': return new Date(a.fechaEntrega || a.fechaRespuesta || 0) - new Date(b.fechaEntrega || b.fechaRespuesta || 0);
                    case 'calificacion-desc': return (b.calificacion || 0) - (a.calificacion || 0);
                    case 'calificacion-asc': return (a.calificacion || 0) - (b.calificacion || 0);
                    case 'nombre-asc': return a.estudianteNombre.localeCompare(b.estudianteNombre);
                    case 'nombre-desc': return b.estudianteNombre.localeCompare(a.estudianteNombre);
                    default: return 0;
                }
            });

            const totalEl = document.getElementById('totalRespuestasActividades');
            const promEl = document.getElementById('promedioGeneralActividades');
            if (totalEl) totalEl.textContent = filtradas.length;
            const calificaciones = filtradas.filter(r => r.calificacion !== undefined && r.calificacion !== null);
            const promedio = calificaciones.length > 0
                ? Math.round(calificaciones.reduce((sum, r) => sum + (r.calificacion || 0), 0) / calificaciones.length)
                : 0;
            if (promEl) promEl.textContent = promedio + '%';

            if (filtradas.length === 0) {
                container.innerHTML = `
                    <div style="text-align: center; padding: 3rem; color: #64748b;">
                        <i class="fas fa-inbox" style="font-size: 3rem; color: #cbd5e1;"></i>
                        <h3 style="margin-top: 1rem; color: #374151;">No hay resultados</h3>
                        <p>No se encontraron entregas con los filtros seleccionados.</p>
                    </div>`;
                return;
            }

            container.innerHTML = `
                <table style="width: 100%; border-collapse: collapse;">
                    <thead style="background: #f8fafc;">
                        <tr>
                            <th style="padding: 1rem; text-align: left; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Estudiante</th>
                            <th style="padding: 1rem; text-align: left; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Actividad</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Programa</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Calificación</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Fecha</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filtradas.map((r, index) => {
                            const notaFinal = r.calificacion !== null && r.calificacion !== undefined ? r.calificacion : 0;
                            const calificacionColor = notaFinal >= 70 ? '#10b981' : notaFinal >= 50 ? '#f59e0b' : '#ef4444';
                            const estado = r.estado || (r.calificacion !== undefined && r.calificacion !== null ? 'Calificada' : 'Pendiente');
                            const fechaFormateada = (r.fechaEntrega || r.fechaRespuesta)
                                ? new Date(r.fechaEntrega || r.fechaRespuesta).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                                : 'Sin fecha';

                            return `
                                <tr style="border-bottom: 1px solid #e2e8f0; ${index % 2 === 0 ? 'background: #fafafa;' : ''}">
                                    <td style="padding: 1rem;">
                                        <div style="display: flex; align-items: center; gap: 0.75rem;">
                                            <div style="width: 40px; height: 40px; background: #10b981; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold;">
                                                ${(r.estudianteNombre || 'E').charAt(0).toUpperCase()}
                                            </div>
                                            <div>
                                                <div style="font-weight: 600; color: #1e3a8a;">${r.estudianteNombre}</div>
                                                <div style="font-size: 0.8rem; color: #64748b;">${r.estudianteId}</div>
                                                <div style="font-size: 0.75rem; color: #94a3b8;">${r.estudianteSede} • ${r.estudianteHorario}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td style="padding: 1rem;">
                                        <div style="font-weight: 500; color: #374151;">${r.actividadTitulo}</div>
                                    </td>
                                    <td style="padding: 1rem; text-align: center;">
                                        <span style="background: ${r.actividadPrograma.includes('Belleza') ? '#fce7f3' : '#fef3c7'}; color: ${r.actividadPrograma.includes('Belleza') ? '#be185d' : '#92400e'}; padding: 0.25rem 0.75rem; border-radius: 20px; font-size: 0.8rem; font-weight: 500;">
                                            ${r.actividadPrograma}
                                        </span>
                                    </td>
                                    <td style="padding: 1rem; text-align: center;">
                                        <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: ${calificacionColor}15; color: ${calificacionColor}; padding: 0.5rem 1rem; border-radius: 20px; font-weight: bold;">
                                            <i class="fas ${notaFinal >= 70 ? 'fa-check-circle' : notaFinal >= 50 ? 'fa-exclamation-circle' : 'fa-times-circle'}"></i>
                                            ${Math.round(notaFinal)}%
                                        </div>
                                    </td>
                                    <td style="padding: 1rem; text-align: center; color: #64748b; font-size: 0.9rem;">
                                        ${fechaFormateada}
                                    </td>
                                    <td style="padding: 1rem; text-align: center;">
                                        <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                                            <button onclick="resultadosActividades.verDetalle('${r.id}', '${r.tipo}')" style="background: #3b82f6; color: white; border: none; padding: 0.5rem 1rem; border-radius: 6px; cursor: pointer; font-size: 0.85rem; transition: all 0.2s;" onmouseover="this.style.background='#1e3a8a'" onmouseout="this.style.background='#3b82f6'">
                                                <i class="fas fa-eye"></i> Ver
                                            </button>
                                            <button onclick="resultadosActividades.permitirReintento('${r.id}', '${r.estudianteId}', '${r.actividadId}', '${r.tipo}')" style="background: #f59e0b; color: white; border: none; padding: 0.5rem 1rem; border-radius: 6px; cursor: pointer; font-size: 0.85rem; transition: all 0.2s;" onmouseover="this.style.background='#d97706'" onmouseout="this.style.background='#f59e0b'">
                                                <i class="fas fa-redo"></i> Reintento
                                            </button>
                                        </div>
                                    </td>
                                </tr>`;
                        }).join('')}
                    </tbody>
                </table>`;
        } catch (error) {
            console.error('Error cargando resultados de actividades:', error);
            if (container) {
                container.innerHTML = `
                    <div style="text-align: center; padding: 3rem; color: #ef4444;">
                        <i class="fas fa-exclamation-triangle" style="font-size: 2rem;"></i>
                        <p style="margin-top: 1rem;">Error al cargar resultados: ${error.message}</p>
                    </div>`;
            }
        }
    }

    async function loadNoRespondidos() {
        const container = document.getElementById('noRespondidosActividadesList');
        if (!container) return;

        const filtroActividad = val('filtroActividadNoRespondidos');
        if (!filtroActividad) {
            container.innerHTML = `
                <div style="text-align: center; padding: 3rem; color: #64748b;">
                    <i class="fas fa-info-circle" style="font-size: 2rem;"></i>
                    <p style="margin-top: 1rem;">Selecciona una actividad para ver estudiantes sin responder</p>
                </div>`;
            const totalEl = document.getElementById('totalNoRespondidosActividades');
            if (totalEl) totalEl.textContent = '0';
            return;
        }

        container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-spinner fa-spin" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">Cargando estudiantes...</p></div>';

        try {
            await loadActividadesSelect();

            const [entregasSnap, entregasIASnap, { approvedUsersMap, usersMap, approvedEmailsSet }] = await Promise.all([
                getDocs(query(collection(db, 'entregas'), where('actividadId', '==', filtroActividad))).catch(() => []),
                getDocs(query(collection(db, 'entregas_interactivas'), where('actividadId', '==', filtroActividad))).catch(() => []),
                buildApprovedUsers()
            ]);

            const respondieron = new Set();
            entregasSnap.forEach(d => { const e = d.data(); if (e.estudianteId) respondieron.add((e.estudianteId || '').toString().toLowerCase()); });
            entregasIASnap.forEach(d => { const e = d.data(); if (e.estudianteId) respondieron.add((e.estudianteId || '').toString().toLowerCase()); });

            let sinResponder = Object.keys(approvedUsersMap).length
                ? Object.values(approvedUsersMap)
                : Object.values(usersMap);

            const filtroPrograma = val('filtroProgNoRespondidosActividades');
            const filtroSede = val('filtroSedeNoRespondidosActividades');
            const filtroHorario = val('filtroHorarioNoRespondidosActividades');
            const busqueda = (val('buscarNoRespondidosActividades') || '').toLowerCase();

            sinResponder = sinResponder.filter(u => {
                const emailKey = (u.email || '').toString().toLowerCase();
                if (respondieron.has(emailKey)) return false;
                const matchPrograma = !filtroPrograma || u.programa === filtroPrograma;
                const matchSede = !filtroSede || u.sede === filtroSede;
                const matchHorario = !filtroHorario || u.horario === filtroHorario;
                const nombre = (u.name || '').toLowerCase();
                const matchBusqueda = !busqueda || nombre.includes(busqueda) || emailKey.includes(busqueda);
                return matchPrograma && matchSede && matchHorario && matchBusqueda;
            });

            const totalEl = document.getElementById('totalNoRespondidosActividades');
            if (totalEl) totalEl.textContent = sinResponder.length;

            if (sinResponder.length === 0) {
                container.innerHTML = `
                    <div style="text-align: center; padding: 3rem; color: #64748b;">
                        <i class="fas fa-check-circle" style="font-size: 3rem; color: #cbd5e1;"></i>
                        <h3 style="margin-top: 1rem; color: #374151;">Todos han respondido</h3>
                        <p>No hay estudiantes pendientes para esta actividad.</p>
                    </div>`;
                return;
            }

            container.innerHTML = `
                <table style="width: 100%; border-collapse: collapse;">
                    <thead style="background: #f8fafc;">
                        <tr>
                            <th style="padding: 1rem; text-align: left; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Estudiante</th>
                            <th style="padding: 1rem; text-align: left; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Email</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Programa</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Sede</th>
                            <th style="padding: 1rem; text-align: center; font-weight: 600; color: #1e3a8a; border-bottom: 2px solid #e2e8f0;">Horario</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${sinResponder.map((u, index) => `
                            <tr style="border-bottom: 1px solid #e2e8f0; ${index % 2 === 0 ? 'background: #fafafa;' : ''}">
                                <td style="padding: 1rem;">
                                    <div style="display: flex; align-items: center; gap: 0.75rem;">
                                        <div style="width: 40px; height: 40px; background: #f59e0b; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold;">
                                            ${((u.name || 'E').charAt(0) || 'E').toUpperCase()}
                                        </div>
                                        <div style="font-weight: 600; color: #1e3a8a;">${u.name || 'Sin nombre'}</div>
                                    </div>
                                </td>
                                <td style="padding: 1rem; color: #64748b;">${u.email}</td>
                                <td style="padding: 1rem; text-align: center;">
                                    <span style="background: ${(u.programa || '').includes('Belleza') ? '#fce7f3' : '#fef3c7'}; color: ${(u.programa || '').includes('Belleza') ? '#be185d' : '#92400e'}; padding: 0.25rem 0.75rem; border-radius: 20px; font-size: 0.8rem; font-weight: 500;">
                                        ${u.programa || 'N/A'}
                                    </span>
                                </td>
                                <td style="padding: 1rem; text-align: center; color: #64748b;">${u.sede || 'N/A'}</td>
                                <td style="padding: 1rem; text-align: center; color: #64748b;">${u.horario || 'N/A'}</td>
                            </tr>`).join('')}
                    </tbody>
                </table>`;
        } catch (error) {
            console.error('Error cargando estudiantes sin responder:', error);
            if (container) {
                container.innerHTML = `
                    <div style="text-align: center; padding: 3rem; color: #ef4444;">
                        <i class="fas fa-exclamation-triangle" style="font-size: 2rem;"></i>
                        <p style="margin-top: 1rem;">Error al cargar: ${error.message}</p>
                    </div>`;
            }
        }
    }

    async function verDetalle(entregaId, tipo) {
        const coleccion = tipo === 'interactiva' ? 'entregas_interactivas' : 'entregas';
        try {
            const docSnap = await getDoc(doc(db, coleccion, entregaId));
            if (!docSnap.exists) {
                alert('Entrega no encontrada');
                return;
            }
            const e = docSnap.data();
            const actividad = await buscarActividadPorId(e.actividadId);
            const nombreActividad = actividad ? (actividad.titulo || actividad.nombre) : `Actividad (${e.actividadId})`;
            const nota = e.calificacion !== undefined && e.calificacion !== null ? Math.round(e.calificacion) + '%' : 'Sin calificar';
            const estado = e.estado || (e.calificacion !== undefined && e.calificacion !== null ? 'Calificada' : 'Pendiente');
            const fecha = e.fechaEntrega || e.fechaRespuesta;
            const fechaStr = fecha ? new Date(fecha).toLocaleString('es-ES') : 'Sin fecha';

            alert(
                'Detalle de entrega\n\n' +
                'Estudiante: ' + (e.nombre || e.estudianteId) + '\n' +
                'Actividad: ' + nombreActividad + '\n' +
                'Calificación: ' + nota + '\n' +
                'Estado: ' + estado + '\n' +
                'Fecha: ' + fechaStr + '\n' +
                'Comentario: ' + (e.comentario || e.retroalimentacion || 'Sin comentarios')
            );
        } catch (err) {
            console.error('Error al ver detalle:', err);
            alert('Error al cargar el detalle: ' + err.message);
        }
    }

    async function permitirReintento(entregaId, estudianteId, actividadId, tipo) {
        if (!confirm('¿Permitir reintento para este estudiante? Se eliminará la entrega actual.')) return;
        const coleccion = tipo === 'interactiva' ? 'entregas_interactivas' : 'entregas';
        try {
            const ref = doc(db, coleccion, entregaId);
            const snap = await getDoc(ref);
            if (!snap.exists) {
                alert('La entrega ya no existe.');
                load();
                return;
            }
            await deleteDoc(ref);
            alert('Reintento permitido. El estudiante ya puede volver a entregar la actividad.');
            load();
        } catch (err) {
            console.error('Error al permitir reintento:', err);
            alert('Error al permitir reintento: ' + err.message);
        }
    }

    async function buscarActividadPorId(actividadId) {
        try {
            const d1 = await getDoc(doc(db, 'activities', actividadId));
            if (d1.exists) return d1.data();
            const d2 = await getDoc(doc(db, 'actividades_interactivas', actividadId));
            if (d2.exists) return d2.data();
        } catch (e) {
            console.warn('Error buscando actividad', e);
        }
        return null;
    }

    function val(id) {
        const el = document.getElementById(id);
        return el ? el.value : '';
    }

    window.resultadosActividades = {
        switchTab,
        switchActividadesTab,
        switchResultadosTab,
        load,
        loadNoRespondidos,
        verDetalle,
        permitirReintento
    };
})();
