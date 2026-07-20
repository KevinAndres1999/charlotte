(function() {
    'use strict';

    const TABS = {
        gestion: 'panelGestionCuestionarios',
        resultados: 'panelResultadosCuestionarios'
    };

    function switchTab(tab) {
        const tabGestion = document.getElementById('tabGestion');
        const tabResultados = document.getElementById('tabResultados');
        const panelGestion = document.getElementById('panelGestionCuestionarios');
        const panelResultados = document.getElementById('panelResultadosCuestionarios');

        if (!tabGestion || !tabResultados || !panelGestion || !panelResultados) {
            console.warn('ResultadosCuestionarios: elementos de tabs no encontrados');
            return;
        }

        if (tab === 'gestion') {
            tabGestion.style.background = '#667eea';
            tabGestion.style.color = 'white';
            tabResultados.style.background = '#f1f5f9';
            tabResultados.style.color = '#64748b';
            panelGestion.style.display = 'block';
            panelResultados.style.display = 'none';
        } else if (tab === 'resultados') {
            tabResultados.style.background = '#10b981';
            tabResultados.style.color = 'white';
            tabGestion.style.background = '#f1f5f9';
            tabGestion.style.color = '#64748b';
            panelGestion.style.display = 'none';
            panelResultados.style.display = 'block';
            loadResultadosCuestionarios();
        }
    }

    function loadResultadosCuestionarios() {
        const container = document.getElementById('resultadosCuestionariosList');
        if (!container) return;
        container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-spinner fa-spin" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">Cargando resultados...</p></div>';

        getDocs(collection(db, 'cuestionarios')).then(snapshot => {
            const cuestionarios = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            renderResultadosCuestionarios(cuestionarios);
        }).catch(err => {
            console.error('Error cargando resultados de cuestionarios:', err);
            if (container) {
                container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #dc2626;"><i class="fas fa-exclamation-triangle" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">Error al cargar resultados</p></div>';
            }
        });
    }

    function renderResultadosCuestionarios(cuestionarios) {
        const container = document.getElementById('resultadosCuestionariosList');
        if (!container) return;

        if (!cuestionarios.length) {
            container.innerHTML = '<div style="text-align: center; padding: 3rem; color: #64748b;"><i class="fas fa-info-circle" style="font-size: 2rem;"></i><p style="margin-top: 1rem;">No hay resultados para mostrar</p></div>';
            return;
        }

        container.innerHTML = cuestionarios.map(c => `
            <div style="padding: 1.5rem; border-bottom: 1px solid #e2e8f0;">
                <strong>${c.titulo || 'Sin título'}</strong>
                <span style="color: #64748b; font-size: 0.9rem;">${c.programa || ''}</span>
            </div>
        `).join('');
    }

    window.resultadosCuestionarios = {
        switchTab,
        loadResultadosCuestionarios
    };
})();