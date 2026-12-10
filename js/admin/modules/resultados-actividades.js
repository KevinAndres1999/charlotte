(function() {
    'use strict';

    let cacheCatalogo = null;
    let cacheEntregas = null;
    let cacheUsuarios = null;

    function switchTab(tab) {
        const tabActividades = document.getElementById('tabActividades');
        const tabRespondidos = document.getElementById('tabRespondidosActividades');
        const tabNoRespondidos = document.getElementById('tabNoRespondidosActividades');
        const panelResultados = document.getElementById('panelResultadosActividades');
        const seccion = document.getElementById('entregas-viewer');

        if (!tabActividades || !tabRespondidos || !tabNoRespondidos || !panelResultados || !seccion) {
            console.warn('ResultadosActividades: elementos de tabs no encontrados');
            return;
        }

        [tabActividades, tabRespondidos, tabNoRespondidos].forEach(boton => {
            boton.classList.remove('active');
            boton.style.background = '#f1f5f9';
            boton.style.color = '#64748b';
        });
        const activa = tab === 'actividades' ? tabActividades : tab === 'respondidos' ? tabRespondidos : tabNoRespondidos;
        activa.classList.add('active');
        activa.style.background = tab === 'actividades' ? '#0a2463' : '#10b981';
        activa.style.color = 'white';

        const mostrarActividades = tab === 'actividades';
        seccion.classList.toggle('mostrando-resultados', !mostrarActividades);
        panelResultados.style.display = mostrarActividades ? 'none' : 'block';
        sincronizarFiltros(tab);
        if (!mostrarActividades) switchResultadosTab(tab);
    }

    function sincronizarFiltros(destino) {
        const pares = [
            ['filtroProgResultadosActividades', 'filtroProgNoRespondidosActividades'],
            ['filtroSedeResultadosActividades', 'filtroSedeNoRespondidosActividades'],
            ['filtroHorarioResultadosActividades', 'filtroHorarioNoRespondidosActividades'],
            ['filtroActividadResultados', 'filtroActividadNoRespondidos'],
            ['buscarEstudianteResultadosActividades', 'buscarNoRespondidosActividades']
        ];
        pares.forEach(([respondidos, noRespondidos]) => {
            const desde = document.getElementById(destino === 'respondidos' ? noRespondidos : respondidos);
            const hacia = document.getElementById(destino === 'respondidos' ? respondidos : noRespondidos);
            if (desde && hacia && desde.value) hacia.value = desde.value;
        });
    }

    function switchResultadosTab(tab) {
        const panelRespondidos = document.getElementById('panelRespondidosActividades');
        const panelNoRespondidos = document.getElementById('panelNoRespondidosActividades');

        if (!panelRespondidos || !panelNoRespondidos) {
            console.warn('ResultadosActividades: elementos de sub-tabs no encontrados');
            return;
        }

        if (tab === 'respondidos') {
            panelRespondidos.style.display = 'block';
            panelNoRespondidos.style.display = 'none';
            load();
        } else if (tab === 'noRespondidos') {
            panelRespondidos.style.display = 'none';
            panelNoRespondidos.style.display = 'block';
            loadNoRespondidos();
        }
    }

    function loadActividadesSelect() {
        const select = document.getElementById('filtroActividadResultados');
        const selectNoResp = document.getElementById('filtroActividadNoRespondidos');
        if (!select && !selectNoResp) return Promise.resolve();

        const cargarCatalogo = () => cacheCatalogo || Promise.all([
            getDocs(collection(db, 'activities')),
            getDocs(collection(db, 'actividades_interactivas')),
            getDocs(collection(db, 'clasesInteractivas'))
        ]).then(([actSnapshot, iaSnapshot, clasesSnapshot]) => {
            cacheCatalogo = [actSnapshot, iaSnapshot, clasesSnapshot];
            return cacheCatalogo;
        });
        return Promise.resolve(cargarCatalogo()).then(([actSnapshot, iaSnapshot, clasesSnapshot]) => {
            const actividades = [];
            actSnapshot.forEach(d => actividades.push({ clave: `actividad:${d.id}`, titulo: d.data().titulo || d.data().nombre || 'Sin título' }));
            iaSnapshot.forEach(d => actividades.push({ clave: `interactiva:${d.id}`, titulo: `${d.data().titulo || d.data().nombre || 'Sin título'} (interactiva)` }));
            clasesSnapshot.forEach(d => actividades.push({ clave: `clase:${d.id}`, titulo: `${d.data().titulo || 'Sin título'} (actividad de clase interactiva)` }));
            actividades.sort((a, b) => a.titulo.localeCompare(b.titulo));

            const currentValue = select ? select.value : '';
            const currentNoResp = selectNoResp ? selectNoResp.value : '';

            if (select) {
                select.innerHTML = '<option value="">Todas las actividades</option>' +
                    actividades.map(a => `<option value="${a.clave}">${a.titulo}</option>`).join('');
                select.value = currentValue;
            }
            if (selectNoResp) {
                selectNoResp.innerHTML = '<option value="">Seleccionar actividad</option>' +
                    actividades.map(a => `<option value="${a.clave}">${a.titulo}</option>`).join('');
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

            const cargarEntregas = () => cacheEntregas || Promise.all([
                getDocs(collection(db, 'entregas')),
                getDocs(collection(db, 'entregas_interactivas')),
                getDocs(collection(db, 'clasesInteractivasProgreso'))
            ]).then(dato => { cacheEntregas = dato; return dato; });
            const cargarUsuarios = () => cacheUsuarios || getDocs(collection(db, 'users'))
                .then(dato => { cacheUsuarios = dato; return dato; });
            const [[entregasSnap, entregasIASnap, progresoClasesSnap], usersSnap] = await Promise.all([
                cargarEntregas(), cargarUsuarios()
            ]);

            const usersMap = {};
            usersSnap.forEach(d => {
                const u = d.data();
                const emailKey = (u.email || '').toString().toLowerCase();
                if (!emailKey) return;
                const actual = usersMap[emailKey] || {};
                usersMap[emailKey] = combinarPerfilUsuario(actual, { ...u, id: d.id });
            });

            const actividadesMap = {};
            cacheCatalogo[0].forEach(d => { actividadesMap[`actividad:${d.id}`] = d.data(); });
            cacheCatalogo[1].forEach(d => { actividadesMap[`interactiva:${d.id}`] = d.data(); });
            cacheCatalogo[2].forEach(d => { actividadesMap[`clase:${d.id}`] = d.data(); });

            const entregas = [];
            entregasSnap.forEach(d => entregas.push({ id: d.id, ...d.data(), tipo: 'actividad' }));
            entregasIASnap.forEach(d => entregas.push({ id: d.id, ...d.data(), tipo: 'interactiva' }));
            progresoClasesSnap.forEach(d => {
                const data = d.data();
                if (data.completada === true) entregas.push({ id: d.id, ...data, actividadId: data.claseId, tipo: 'clase' });
            });

            const respuestasMap = new Map();
            entregas.forEach(e => {
                const estudianteIdKey = (e.estudianteId || '').toString().toLowerCase();
                if (!estudianteIdKey) return;

                const actividad = actividadesMap[`${e.tipo}:${e.actividadId}`] || {};

                const usuario = usersMap[estudianteIdKey] || {};

                const calificacion = e.tipo === 'clase'
                    ? (Number.isFinite(Number(e.notaFinal)) ? Math.round(Number(e.notaFinal) * 10) : null)
                    : CharlotteCalificaciones.actividadNota(e);
                const fecha = CharlotteCalificaciones.fecha(e) || e.fechaRespuesta || null;

                const respuesta = {
                    id: e.id,
                    ...e,
                    calificacionNorm: calificacion,
                    fechaNorm: fecha,
                    actividadTitulo: actividad.titulo || actividad.nombre || e.actividadTitulo || e.tituloActividad || 'Actividad eliminada',
                    actividadPrograma: actividad.programa || e.programa || 'N/A',
                    estudianteNombre: usuario.name || usuario.nombre || e.nombre || e.estudianteNombre || e.estudianteId,
                    estudiantePrograma: usuario.programa || usuario.program || e.programa || 'Sin programa',
                    estudianteSede: usuario.sede || usuario.campus || e.sede || 'Sin sede',
                    estudianteHorario: usuario.horario || usuario.schedule || e.horario || 'Sin horario'
                };

                const clave = JSON.stringify([estudianteIdKey, e.tipo, e.actividadId]);
                const existente = respuestasMap.get(clave);
                if (!existente) {
                    respuestasMap.set(clave, respuesta);
                } else {
                    const fechaExistente = existente.fechaNorm || 0;
                    const fechaNueva = fecha || 0;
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
                const matchActividad = !filtroActividad || `${r.tipo}:${r.actividadId}` === filtroActividad;
                const matchBusqueda = !busqueda ||
                    r.estudianteNombre.toLowerCase().includes(busqueda) ||
                    r.estudianteId.toLowerCase().includes(busqueda);
                return matchPrograma && matchSede && matchHorario && matchActividad && matchBusqueda;
            });

            filtradas.sort((a, b) => {
                switch (orden) {
                    case 'fecha-desc': return new Date(b.fechaNorm || 0) - new Date(a.fechaNorm || 0);
                    case 'fecha-asc': return new Date(a.fechaNorm || 0) - new Date(b.fechaNorm || 0);
                    case 'calificacion-desc': return (b.calificacionNorm || 0) - (a.calificacionNorm || 0);
                    case 'calificacion-asc': return (a.calificacionNorm || 0) - (b.calificacionNorm || 0);
                    case 'nombre-asc': return a.estudianteNombre.localeCompare(b.estudianteNombre);
                    case 'nombre-desc': return b.estudianteNombre.localeCompare(a.estudianteNombre);
                    default: return 0;
                }
            });

            const estudiantes = new Map();
            filtradas.forEach(respuesta => {
                const clave = (respuesta.estudianteId || '').toString().toLowerCase();
                if (!clave) return;
                if (!estudiantes.has(clave)) {
                    estudiantes.set(clave, {
                        estudianteId: respuesta.estudianteId,
                        estudianteNombre: respuesta.estudianteNombre,
                        estudiantePrograma: respuesta.estudiantePrograma,
                        estudianteSede: respuesta.estudianteSede,
                        estudianteHorario: respuesta.estudianteHorario,
                        actividades: []
                    });
                }
                estudiantes.get(clave).actividades.push(respuesta);
            });
            let agrupados = [...estudiantes.values()].map(estudiante => {
                const calificadas = estudiante.actividades
                    .map(item => item.calificacionNorm)
                    .filter(nota => nota !== null && nota !== undefined);
                return {
                    ...estudiante,
                    promedio: calificadas.length
                        ? Math.round(calificadas.reduce((suma, nota) => suma + nota, 0) / calificadas.length)
                        : null,
                    ultimaFecha: estudiante.actividades.reduce((ultima, item) =>
                        Math.max(ultima, Number(new Date(item.fechaNorm || 0))), 0)
                };
            });
            agrupados.sort((a, b) => {
                switch (orden) {
                    case 'fecha-asc': return a.ultimaFecha - b.ultimaFecha;
                    case 'fecha-desc': return b.ultimaFecha - a.ultimaFecha;
                    case 'calificacion-asc': return (a.promedio ?? -1) - (b.promedio ?? -1);
                    case 'calificacion-desc': return (b.promedio ?? -1) - (a.promedio ?? -1);
                    case 'nombre-desc': return b.estudianteNombre.localeCompare(a.estudianteNombre);
                    default: return a.estudianteNombre.localeCompare(b.estudianteNombre);
                }
            });

            const totalEl = document.getElementById('totalRespuestasActividades');
            const promEl = document.getElementById('promedioGeneralActividades');
            if (totalEl) totalEl.textContent = agrupados.length;
            const calificaciones = filtradas.filter(r => r.calificacionNorm !== undefined && r.calificacionNorm !== null);
            const promedio = calificaciones.length > 0
                ? Math.round(calificaciones.reduce((sum, r) => sum + (r.calificacionNorm || 0), 0) / calificaciones.length)
                : 0;
            if (promEl) promEl.textContent = promedio + '%';

            if (agrupados.length === 0) {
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
                        ${agrupados.map((grupo, index) => {
                            const idGrupo = `resultado-estudiante-${index}`;
                            const notaFinal = grupo.promedio ?? 0;
                            const calificacionColor = notaFinal >= 70 ? '#10b981' : notaFinal >= 50 ? '#f59e0b' : '#ef4444';
                            const fechaFormateada = grupo.ultimaFecha
                                ? new Date(grupo.ultimaFecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                                : 'Sin fecha';

                            return `
                                <tr style="border-bottom: 1px solid #e2e8f0; ${index % 2 === 0 ? 'background: #fafafa;' : ''}">
                                    <td style="padding: 1rem;">
                                        <div style="display: flex; align-items: center; gap: 0.75rem;">
                                            <div style="width: 40px; height: 40px; background: #10b981; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold;">
                                                ${(grupo.estudianteNombre || 'E').charAt(0).toUpperCase()}
                                            </div>
                                            <div>
                                                <div style="font-weight: 600; color: #1e3a8a;">${grupo.estudianteNombre}</div>
                                                <div style="font-size: 0.8rem; color: #64748b;">${grupo.estudianteId}</div>
                                                <div style="font-size: 0.75rem; color: #94a3b8;">${grupo.estudianteSede || 'Sin sede'} • ${grupo.estudianteHorario || 'Sin horario'}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td style="padding: 1rem;">
                                        <div style="font-weight: 700; color: #374151;">${grupo.actividades.length} actividad${grupo.actividades.length === 1 ? '' : 'es'}</div>
                                        <div style="font-size:.8rem;color:#64748b;">${grupo.actividades.slice(0, 2).map(r => r.actividadTitulo).join(' · ')}${grupo.actividades.length > 2 ? '…' : ''}</div>
                                    </td>
                                    <td style="padding: 1rem; text-align: center;">
                                        <span style="background: ${grupo.estudiantePrograma.includes('Belleza') ? '#fce7f3' : '#fef3c7'}; color: ${grupo.estudiantePrograma.includes('Belleza') ? '#be185d' : '#92400e'}; padding: 0.25rem 0.75rem; border-radius: 20px; font-size: 0.8rem; font-weight: 500;">
                                            ${grupo.estudiantePrograma}
                                        </span>
                                    </td>
                                    <td style="padding: 1rem; text-align: center;">
                                        <div style="display: inline-flex; align-items: center; gap: 0.5rem; background: ${calificacionColor}15; color: ${calificacionColor}; padding: 0.5rem 1rem; border-radius: 20px; font-weight: bold;">
                                            <i class="fas ${notaFinal >= 70 ? 'fa-check-circle' : notaFinal >= 50 ? 'fa-exclamation-circle' : 'fa-times-circle'}"></i>
                                            ${grupo.promedio === null ? 'Pendiente' : grupo.promedio + '% promedio'}
                                        </div>
                                    </td>
                                    <td style="padding: 1rem; text-align: center; color: #64748b; font-size: 0.9rem;">
                                        ${fechaFormateada}
                                    </td>
                                    <td style="padding: 1rem; text-align: center;">
                                        <div style="display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap;">
                                            <button onclick="resultadosActividades.toggleEstudiante('${idGrupo}', this)" style="background: #3b82f6; color: white; border: none; padding: 0.5rem 1rem; border-radius: 6px; cursor: pointer; font-size: 0.85rem;">
                                                <i class="fas fa-chevron-down"></i> Ver actividades
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                                <tr id="${idGrupo}" style="display:none;background:#f8fafc;">
                                    <td colspan="6" style="padding:0 1rem 1rem 4.75rem;">
                                        <div style="display:grid;gap:.65rem;padding-top:.75rem;">
                                            ${grupo.actividades.map(r => {
                                                const nota = r.calificacionNorm;
                                                const color = nota >= 70 ? '#166534' : nota >= 50 ? '#92400e' : '#b91c1c';
                                                const fecha = r.fechaNorm ? new Date(r.fechaNorm).toLocaleDateString('es-ES') : 'Sin fecha';
                                                return `<div style="display:grid;grid-template-columns:minmax(220px,1.5fr) 1fr auto;gap:1rem;align-items:center;padding:.8rem 1rem;background:white;border:1px solid #e2e8f0;border-left:4px solid ${color};border-radius:9px;">
                                                    <div><strong style="color:#1e293b;">${r.actividadTitulo}</strong><div style="font-size:.78rem;color:#64748b;margin-top:.2rem;">${r.tipo === 'clase' ? 'Clase interactiva' : r.tipo === 'interactiva' ? 'Actividad interactiva' : 'Actividad manual'} · ${fecha}</div></div>
                                                    <div style="color:${color};font-weight:800;">${nota === null || nota === undefined ? 'Pendiente' : `${Math.round(nota)}%`}</div>
                                                    <div style="display:flex;gap:.4rem;justify-content:flex-end;">
                                                        <button onclick="resultadosActividades.verDetalle('${r.id}', '${r.tipo}')" style="background:#3b82f6;color:white;border:0;padding:.45rem .7rem;border-radius:6px;cursor:pointer;"><i class="fas fa-eye"></i> ${r.tipo === 'clase' ? 'Ver' : 'Ver y calificar'}</button>
                                                        ${r.tipo === 'clase' ? '' : `<button onclick="resultadosActividades.permitirReintento('${r.id}', '${r.estudianteId}', '${r.actividadId}', '${r.tipo}')" style="background:#f59e0b;color:white;border:0;padding:.45rem .7rem;border-radius:6px;cursor:pointer;"><i class="fas fa-redo"></i> Reintento</button>`}
                                                    </div>
                                                </div>`;
                                            }).join('')}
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

            const separador = filtroActividad.indexOf(':');
            const tipo = filtroActividad.slice(0, separador);
            const actividadId = filtroActividad.slice(separador + 1);
            if (separador < 0 || !actividadId || !['actividad', 'interactiva', 'clase'].includes(tipo)) throw new Error('Selecciona una actividad válida.');
            const campoActividad = tipo === 'clase' ? 'claseId' : 'actividadId';
            const cargarUsuarios = () => cacheUsuarios || getDocs(collection(db, 'users'))
                .then(dato => { cacheUsuarios = dato; return dato; });
            const coleccionEntregas = tipo === 'clase' ? 'clasesInteractivasProgreso'
                : (tipo === 'interactiva' ? 'entregas_interactivas' : 'entregas');
            const [entregasSnap, usersSnap] = await Promise.all([
                getDocs(query(collection(db, coleccionEntregas), where(campoActividad, '==', actividadId))),
                cargarUsuarios()
            ]);

            const usersMap = {};
            usersSnap.forEach(d => {
                const u = d.data();
                const emailKey = (u.email || '').toString().toLowerCase();
                if (!emailKey) return;
                const actual = usersMap[emailKey] || {};
                usersMap[emailKey] = combinarPerfilUsuario(actual, { ...u, id: d.id });
            });

            const respondieron = new Set();
            entregasSnap.forEach(d => {
                const e = d.data();
                const perteneceAActividad = !e[campoActividad] || e[campoActividad] === actividadId;
                if (perteneceAActividad && e.estudianteId && (tipo !== 'clase' || e.completada === true)) {
                    respondieron.add(e.estudianteId.toString().toLowerCase());
                }
            });
            const actividad = await buscarActividadPorId(actividadId, tipo);
            if (!actividad) throw new Error('No se encontró la actividad seleccionada.');
            let sinResponder = Object.values(usersMap).filter(u =>
                u.role === 'student' && !['pending', 'graduado', 'retirado'].includes(u.status) &&
                CharlotteCalificaciones.asignado({ ...actividad, tipoCalificacion: tipo === 'actividad' ? 'manual' : tipo }, u)
            );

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
        const coleccion = tipo === 'clase' ? 'clasesInteractivasProgreso'
            : (tipo === 'interactiva' ? 'entregas_interactivas' : 'entregas');
        try {
            if (tipo !== 'clase') {
                await abrirEntregaDesdeResultados(entregaId, coleccion);
                return;
            }
            const docSnap = await getDoc(doc(db, coleccion, entregaId));
            if (!docSnap.exists) {
                alert('Entrega no encontrada');
                return;
            }
            const e = docSnap.data();
            const actividadId = tipo === 'clase' ? e.claseId : e.actividadId;
            const actividad = await buscarActividadPorId(actividadId, tipo);
            const nombreActividad = actividad ? (actividad.titulo || actividad.nombre) : `Actividad (${actividadId})`;
            const notaValor = tipo === 'clase'
                ? (Number.isFinite(Number(e.notaFinal)) ? Math.round(Number(e.notaFinal) * 10) : null)
                : CharlotteCalificaciones.actividadNota(e);
            const nota = notaValor !== null ? Math.round(notaValor) + '%' + (e.requiereRevision && !e.revisadaPorDocente ? ' (provisional)' : '') : 'Sin calificar';
            const estado = e.requiereRevision ? 'Pendiente de revisión' : (e.estado || (notaValor !== null ? 'Calificada' : 'Pendiente'));
            const fecha = e.fechaEntrega || e.fechaRespuesta || e.fechaCompletacion || e.fecha;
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
        if (tipo === 'clase') {
            alert('Las actividades de clases interactivas se repiten desde el visor de clases.');
            return;
        }
        if (!confirm('¿Permitir un nuevo intento conservando la entrega y su nota?')) return;
        const coleccion = tipo === 'interactiva' ? 'entregas_interactivas' : 'entregas';
        try {
            const ref = doc(db, coleccion, entregaId);
            const snap = await getDoc(ref);
            if (!snap.exists) {
                alert('La entrega ya no existe.');
                load();
                return;
            }
            const entrega = snap.data();
            if (tipo === 'interactiva') {
                await updateDoc(ref, { reintentosExtra: (entrega.reintentosExtra || 0) + 1 });
            } else {
                await updateDoc(ref, { reintentoPermitido: true });
            }
            alert('Reintento permitido. La entrega y su nota se conservaron.');
            cacheEntregas = null;
            load();
        } catch (err) {
            console.error('Error al permitir reintento:', err);
            alert('Error al permitir reintento: ' + err.message);
        }
    }

    async function buscarActividadPorId(actividadId, tipo) {
        await loadActividadesSelect();
        const indice = tipo === 'clase' ? 2 : tipo === 'interactiva' ? 1 : 0;
        const snapshot = cacheCatalogo?.[indice];
        let encontrado = snapshot?.docs?.find(item => item.id === actividadId) || null;
        if (!encontrado && typeof snapshot?.forEach === 'function') {
            snapshot.forEach(item => { if (item.id === actividadId) encontrado = item; });
        }
        if (encontrado) {
            const datos = encontrado.data();
            if (datos.programa || datos.sedes || datos.horarios || datos.visiblePara || datos.secciones) return datos;
        }
        const coleccion = tipo === 'clase' ? 'clasesInteractivas'
            : (tipo === 'interactiva' ? 'actividades_interactivas' : 'activities');
        const snap = await getDoc(doc(db, coleccion, actividadId));
        return snap.exists ? snap.data() : (encontrado ? encontrado.data() : null);
    }

    async function abrirActividad(actividadId, coleccion) {
        await loadActividadesSelect();
        const tipo = coleccion === 'activities' ? 'actividad' : 'interactiva';
        const select = document.getElementById('filtroActividadResultados');
        const selectPendientes = document.getElementById('filtroActividadNoRespondidos');
        const clave = `${tipo}:${actividadId}`;
        if (select) select.value = clave;
        if (selectPendientes) selectPendientes.value = clave;
        switchTab('respondidos');
    }

    function val(id) {
        const el = document.getElementById(id);
        return el ? el.value : '';
    }

    function combinarPerfilUsuario(actual, nuevo) {
        const combinado = { ...actual, ...nuevo };
        const elegir = campo => nuevo[campo] || actual[campo] || combinado[campo] || '';
        combinado.name = elegir('name') || elegir('nombre');
        combinado.nombre = combinado.nombre || combinado.name;
        combinado.programa = elegir('programa') || elegir('program');
        combinado.sede = elegir('sede') || elegir('campus');
        combinado.horario = elegir('horario') || elegir('schedule');
        combinado.telefono = elegir('telefono') || elegir('phone');
        combinado.role = elegir('role') || elegir('rol');
        combinado.status = elegir('status') || elegir('estado');
        return combinado;
    }

    function toggleEstudiante(id, boton) {
        const fila = document.getElementById(id);
        if (!fila) return;
        const abrir = fila.style.display === 'none';
        fila.style.display = abrir ? 'table-row' : 'none';
        boton.innerHTML = abrir
            ? '<i class="fas fa-chevron-up"></i> Ocultar'
            : '<i class="fas fa-chevron-down"></i> Ver actividades';
    }

    window.resultadosActividades = {
        switchTab,
        switchActividadesTab: tab => switchTab(tab),
        switchResultadosTab: tab => switchTab(tab === 'respondidos' ? 'respondidos' : 'noRespondidos'),
        abrirActividad,
        invalidarCache() {
            cacheCatalogo = null;
            cacheEntregas = null;
            cacheUsuarios = null;
        },
        load,
        loadNoRespondidos,
        verDetalle,
        permitirReintento,
        toggleEstudiante
    };
})();
