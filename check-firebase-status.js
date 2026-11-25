/**
 * Script para verificar el estado de limpieza
 * Muestra usuarios en Firebase Auth, users y pendingStudents
 */

const admin = require('firebase-admin');
const path = require('path');

const serviceAccount = require('./charlotte-a0d47-firebase-adminsdk-fbsvc-0b73eda623.json');

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
});

const db = admin.firestore();

async function checkStatus() {
    console.log('🔍 Verificando estado de Firebase Auth y Firestore...\n');

    try {
        // 1. Contar usuarios en Firebase Auth
        console.log('📥 Contando usuarios en Firebase Auth...');
        const allAuthUsers = [];
        let pageToken = undefined;
        let batchCount = 0;

        do {
            const batch = await admin.auth().listUsers(1000, pageToken);
            allAuthUsers.push(...batch.users);
            pageToken = batch.pageToken;
            batchCount++;
        } while (pageToken);

        console.log(`✅ Total Firebase Auth: ${allAuthUsers.length} usuarios\n`);

        // 2. Contar usuarios en 'users' (activos)
        console.log('📥 Contando usuarios activos...');
        const usersSnapshot = await db.collection('users').get();
        const activeEmails = new Set();
        usersSnapshot.forEach(doc => {
            if (doc.data().email) {
                activeEmails.add(doc.data().email.toLowerCase());
            }
        });
        console.log(`✅ Usuarios activos: ${activeEmails.size}\n`);

        // 3. Contar usuarios en 'pendingStudents' (pendientes)
        console.log('📥 Contando usuarios pendientes...');
        const pendingSnapshot = await db.collection('pendingStudents').get();
        const pendingEmails = new Set();
        const pendingUsers = [];
        pendingSnapshot.forEach(doc => {
            const data = doc.data();
            if (data.email) {
                pendingEmails.add(data.email.toLowerCase());
                pendingUsers.push({
                    id: doc.id,
                    email: data.email,
                    name: data.name,
                    registeredDate: data.registeredDate
                });
            }
        });
        console.log(`✅ Usuarios pendientes: ${pendingEmails.size}\n`);

        // 4. Identificar usuarios orfandos
        console.log('🔍 Identificando usuarios orfandos...');
        const orphanUsers = [];
        allAuthUsers.forEach(user => {
            const emailLower = user.email?.toLowerCase();
            if (emailLower && !activeEmails.has(emailLower) && !pendingEmails.has(emailLower)) {
                orphanUsers.push({
                    email: user.email,
                    uid: user.uid,
                    createdAt: new Date(user.metadata.creationTime).toLocaleString(),
                    lastSignIn: user.metadata.lastSignInTime ? new Date(user.metadata.lastSignInTime).toLocaleString() : 'Nunca'
                });
            }
        });

        console.log(`⚠️  Usuarios orfandos encontrados: ${orphanUsers.length}\n`);

        // 5. Mostrar resumen
        console.log('═'.repeat(80));
        console.log('📊 RESUMEN');
        console.log('═'.repeat(80));
        console.log(`Firebase Auth Total:     ${allAuthUsers.length}`);
        console.log(`Usuarios Activos:        ${activeEmails.size}`);
        console.log(`Usuarios Pendientes:     ${pendingEmails.size}`);
        console.log(`Usuarios Orfandos:       ${orphanUsers.length}`);
        console.log(`─`.repeat(80));
        console.log(`Esperado en Firebase:    ${activeEmails.size + pendingEmails.size} (activos + pendientes)`);
        console.log(`Diferencia (orfandos):   ${orphanUsers.length}`);
        console.log('═'.repeat(80) + '\n');

        // 6. Mostrar detalles de orfandos si hay
        if (orphanUsers.length > 0) {
            console.log('📋 USUARIOS ORFANDOS:\n');
            orphanUsers.slice(0, 10).forEach((user, idx) => {
                console.log(`${idx + 1}. ${user.email}`);
                console.log(`   UID: ${user.uid}`);
                console.log(`   Creado: ${user.createdAt}`);
                console.log(`   Último acceso: ${user.lastSignIn}\n`);
            });

            if (orphanUsers.length > 10) {
                console.log(`... y ${orphanUsers.length - 10} más\n`);
            }
        }

        // 7. Mostrar usuarios pendientes
        if (pendingUsers.length > 0) {
            console.log('📋 USUARIOS PENDIENTES (primeros 10):\n');
            pendingUsers.slice(0, 10).forEach((user, idx) => {
                const date = user.registeredDate ? new Date(user.registeredDate).toLocaleString() : 'Desconocida';
                console.log(`${idx + 1}. ${user.email} - ${user.name}`);
                console.log(`   Registrado: ${date}\n`);
            });

            if (pendingUsers.length > 10) {
                console.log(`... y ${pendingUsers.length - 10} más\n`);
            }
        }

    } catch (error) {
        console.error('❌ Error:', error.message);
    } finally {
        process.exit(0);
    }
}

checkStatus();
