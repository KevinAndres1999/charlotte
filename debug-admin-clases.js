/**
 * Script de Diagnóstico para Admin
 * Uso: Pégalo en la consola del navegador en admin.html dentro de "Clases"
 * Muestra todas las clases sin filtro y su información de visibilidad
 */

(function() {
    console.log('=== DIAGNÓSTICO DE CLASES (ADMIN SIN FILTRO) ===\n');
    
    // Función para normalizar (debe existir en el código)
    const normalizeVisibilityValue = (value) => {
        return (value || '')
            .toString()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    };
    
    // Busca las clases en las tablas del DOM del admin
    const claseRows = document.querySelectorAll('table tbody tr');
    
    console.log(`📊 Total de clases en la tabla: ${claseRows.length}\n`);
    
    // Crear un array con la información visible en la tabla
    const clasesInfo = [];
    
    claseRows.forEach((row, index) => {
        const cells = row.querySelectorAll('td');
        if (cells.length > 0) {
            const claseInfo = {
                numero: index + 1,
                titulo: cells[0]?.textContent?.trim() || 'N/A',
                programa: cells[1]?.textContent?.trim() || 'N/A',
                modulo: cells[2]?.textContent?.trim() || 'N/A',
                estado: cells[3]?.textContent?.trim() || 'N/A',
                visible: cells[4]?.textContent?.trim() || 'N/A',
            };
            
            clasesInfo.push(claseInfo);
            
            console.log(`${index + 1}. ${claseInfo.titulo}`);
            console.log(`   Programa: "${claseInfo.programa}" → "${normalizeVisibilityValue(claseInfo.programa)}"`);
            console.log(`   Módulo: ${claseInfo.modulo}`);
            console.log(`   Estado: ${claseInfo.estado}`);
            console.log(`   Visible: ${claseInfo.visible}`);
            console.log('');
        }
    });
    
    // Mostrar resumen
    console.log('\n=== RESUMEN ===');
    const programasUnicos = [...new Set(clasesInfo.map(c => c.programa))];
    console.log('Programas encontrados:');
    programasUnicos.forEach(p => {
        const cantidad = clasesInfo.filter(c => c.programa === p).length;
        console.log(`  - "${p}": ${cantidad} clases`);
    });
    
    // Ver también en Firestore si es posible
    if (window.db) {
        console.log('\n📄 Nota: También puedes verificar directamente en Firestore:');
        console.log('  1. Abre Firebase Console → Firestore');
        console.log('  2. Ve a la colección "classes"');
        console.log('  3. Busca clases con el programa correcto');
    }
    
    console.log('\n=== FIN DIAGNÓSTICO ===');
})();
