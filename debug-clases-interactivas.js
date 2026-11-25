/**
 * Script de depuración para verificar clases interactivas en Firestore
 * 
 * USAR EN CONSOLA DEL NAVEGADOR (F12):
 * 1. Abre estudiante.html (como estudiante)
 * 2. Abre la consola (F12)
 * 3. Copia y pega este código (o espera a que se cargue automáticamente)
 * 4. Ejecuta: window.debugClasesInteractivas()
 */

window.debugClasesInteractivas = async function() {
    console.log('🔍 === INICIANDO DIAGNÓSTICO DE CLASES INTERACTIVAS ===\n');
    
    const db = window.db;
    if (!db) {
        console.error('❌ Firestore no está inicializado. Asegúrate de que estés en estudiante.html');
        return;
    }
    
    try {
        // 1. Verificar usuario actual
        const currentUser = JSON.parse(sessionStorage.getItem('currentUser') || 'null');
        console.log('👤 Usuario actual:', currentUser);
        
        // 2. Contar TODAS las clases en Firestore
        const { getDocs, collection, getFirestore } = window.__FIREBASE_IMPORTS__ || {};
        const allClasesSnapshot = await getDocs(collection(db, 'clasesInteractivas'));
        console.log(`\n📊 Total de clases en Firestore: ${allClasesSnapshot.size}`);
        
        if (allClasesSnapshot.size === 0) {
            console.warn('⚠️  NO HAY CLASES en Firestore. Necesitas crear una clase interactiva desde el Admin.');
            console.log('\n✅ SOLUCIÓN: Ve a admin.html y crea una clase interactiva con:');
            console.log('   - Programa: El que uses');
            console.log('   - Módulo: modulo3 (o el que prefieras)');
            console.log('   - Marca como: Visible = true');
            return;
        }
        
        // 3. Analizar cada clase
        console.log('\n📚 Analizando clases:');
        let visibleCount = 0;
        let modulo3Count = 0;
        
        allClasesSnapshot.forEach((doc, idx) => {
            const clase = doc.data();
            const isVisible = clase.visible === true;
            const isModulo3 = clase.modulo === 'modulo3';
            
            if (isVisible) visibleCount++;
            if (isModulo3) modulo3Count++;
            
            console.log(`\n  [${idx}] ${clase.titulo}`);
            console.log(`      ID: ${doc.id}`);
            console.log(`      Módulo: ${clase.modulo}`);
            console.log(`      Visible: ${isVisible} ${isVisible ? '✅' : '❌'}`);
            console.log(`      Estado: ${clase.estado || 'sin estado'}`);
            console.log(`      Programa: ${clase.programa || 'sin programa'}`);
            console.log(`      Secciones: ${clase.secciones ? clase.secciones.length : 0}`);
        });
        
        console.log(`\n\n📈 RESUMEN:`);
        console.log(`   Total de clases: ${allClasesSnapshot.size}`);
        console.log(`   Clases VISIBLES: ${visibleCount}`);
        console.log(`   Clases en modulo3: ${modulo3Count}`);
        
        if (visibleCount === 0) {
            console.error('❌ PROBLEMA: No hay clases marcadas como visibles. Todas están ocultas.');
            console.log('✅ SOLUCIÓN: Ve a admin.html y edita una clase, marca "visible" = true');
        }
        
        if (modulo3Count === 0 && visibleCount > 0) {
            console.warn('⚠️  PROBLEMA: No hay clases en modulo3, pero hay clases en otros módulos.');
            console.log('✅ SOLUCIÓN: Selecciona otro módulo en la interfaz de estudiante, o');
            console.log('   crea una clase nueva asignada a modulo3');
        }
        
        // 4. Verificar progreso del estudiante
        if (currentUser) {
            const { query, where } = window.__FIREBASE_IMPORTS__ || {};
            const progresoSnapshot = await getDocs(
                query(
                    collection(db, 'clasesInteractivasProgreso'),
                    where('estudianteId', '==', currentUser.email)
                )
            );
            console.log(`\n👁️  Progreso del estudiante: ${progresoSnapshot.size} registros`);
        }
        
        console.log('\n✅ === FIN DEL DIAGNÓSTICO ===\n');
        
    } catch (error) {
        console.error('❌ Error durante el diagnóstico:', error);
    }
};

// Ejecutar automáticamente si estamos en estudiante.html
if (window.location.pathname.includes('estudiante.html')) {
    console.log('💡 Tip: Ejecuta window.debugClasesInteractivas() para diagnosticar clases interactivas');
}
