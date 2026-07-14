/**
 * Script de Depuración para Filtro de Clases
 * Uso: Abre la consola en estudiante.html y pega esto para ver el diagnóstico
 */

(function() {
    console.log('=== DIAGNÓSTICO DE FILTRO DE CLASES ===\n');
    
    // 1. Ver usuario actual
    const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
    console.log('👤 Usuario Actual:', currentUser);
    
    // 2. Ver todas las clases disponibles en el módulo actual
    if (window.allClases) {
        console.log('\n📚 Clases Cargadas (antes de filtrar):', window.allClases.length);
        window.allClases.forEach(clase => {
            console.log({
                id: clase.id,
                titulo: clase.titulo,
                programa: clase.programa,
                sede: clase.sede,
                sedes: clase.sedes,
                horario: clase.horario,
                horarios: clase.horarios,
                visiblePara: clase.visiblePara,
                visible: clase.visible,
                estado: clase.estado,
                fechaPublicacion: clase.fechaPublicacion,
                fechaFinalizacion: clase.fechaFinalizacion
            });
        });
    }
    
    // 3. Ver clases filtradas
    if (window.filteredClases) {
        console.log('\n✅ Clases Filtradas (después de filtrar):', window.filteredClases.length);
        window.filteredClases.forEach(clase => {
            console.log(`  - ${clase.titulo} (${clase.id})`);
        });
    }
    
    // 4. Comparar programa normalizador
    if (window.normalizeVisibilityValue && currentUser) {
        console.log('\n🔤 Normalización de Programa:');
        console.log(`  Usuario: "${currentUser.programa}" → "${window.normalizeVisibilityValue(currentUser.programa)}"`);
        
        if (window.allClases && window.allClases.length > 0) {
            const programasUnicos = [...new Set(window.allClases.map(c => c.programa))];
            console.log('  Clases - Programas únicos:');
            programasUnicos.forEach(programa => {
                console.log(`    "${programa}" → "${window.normalizeVisibilityValue(programa)}"`);
            });
        }
    }
    
    console.log('\n=== FIN DIAGNÓSTICO ===');
})();
