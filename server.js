const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const Database = require('better-sqlite3');
const http = require('http');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
const admin = require('firebase-admin');
const fs = require('fs');

const app = express();
const server = http.createServer(app);

// Configuración de CORS para producción
const allowedOrigins = [
  'http://localhost:3000',
  'http://localhost:5000',
  'http://127.0.0.1:3000',
  'https://cursoscharlotte.com',
  'https://www.cursoscharlotte.com',
  'https://cursoscharlotte.netlify.app',
  // Agregar más dominios según sea necesario
];

// Configurar ffmpeg para usar el binario de ffmpeg-static
ffmpeg.setFfmpegPath(ffmpegStatic);

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  console.error('⚠️ ERROR: JWT_SECRET no está configurado en las variables de entorno');
  console.error('Por favor configure JWT_SECRET en su archivo .env o variables de entorno');
  process.exit(1);
}

// Inicializar Firebase Admin
try {
  const serviceAccount = require('./charlotte-a0d47-firebase-adminsdk-fbsvc-0b73eda623.json');
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
  console.log('✅ Firebase Admin SDK inicializado correctamente');
} catch (error) {
  console.warn('⚠️ Firebase Admin SDK no disponible (esto es normal en desarrollo local sin credenciales)');
  console.warn('   Las funciones de eliminación de usuarios de Firebase Auth no funcionarán');
}

app.use(cors({
  origin: function(origin, callback) {
    // Permitir requests sin origin (como mobile apps o postman)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.indexOf(origin) === -1) {
      const msg = 'La política CORS no permite acceso desde el origen: ' + origin;
      return callback(new Error(msg), false);
    }
    return callback(null, true);
  },
  credentials: true
}));
app.use(express.json());

// ============================================
// CONFIGURACIÓN DE CARGA DE VIDEOS
// ============================================
const videosDir = path.join(__dirname, 'videos');

// Crear directorio de videos si no existe
if (!fs.existsSync(videosDir)) {
  fs.mkdirSync(videosDir, { recursive: true });
}

// Configurar multer para carga de videos
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, videosDir);
  },
  filename: (req, file, cb) => {
    // Sanitizar nombre del archivo
    const timestamp = Date.now();
    const ext = path.extname(file.originalname);
    const name = path.basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9-_]/g, '-')
      .substring(0, 50);
    cb(null, `${name}-${timestamp}${ext}`);
  }
});

const uploadFilter = (req, file, cb) => {
  const allowedMimes = ['video/mp4', 'video/webm', 'video/x-matroska'];
  const allowedExts = ['.mp4', '.webm', '.mkv'];
  const ext = path.extname(file.originalname).toLowerCase();
  
  if (allowedMimes.includes(file.mimetype) || allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Solo se permiten videos MP4, WebM o MKV'), false);
  }
};

const upload = multer({
  storage,
  fileFilter: uploadFilter,
  limits: {
    fileSize: 300 * 1024 * 1024 // 300MB max
  }
});

// ============================================
// FUNCIÓN DE COMPRESIÓN DE VIDEOS
// ============================================
function compressVideo(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    console.log(`🎥 Iniciando compresión de video: ${path.basename(inputPath)}`);
    
    ffmpeg(inputPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .audioChannels(2)
      .audioFreq(44100)
      .format('mp4')
      .on('start', (commandLine) => {
        console.log('🚀 Comando FFmpeg:', commandLine);
      })
      .on('progress', (progress) => {
        // Log cada 25% de progreso para no saturar logs
        if (progress.percent && Math.round(progress.percent) % 25 === 0) {
          console.log(`📊 Compresión: ${Math.round(progress.percent)}%`);
        }
      })
      .on('end', () => {
        console.log(`✅ Compresión completada: ${path.basename(outputPath)}`);
        resolve(outputPath);
      })
      .on('error', (err) => {
        console.error(`❌ Error comprimiendo video: ${err.message}`);
        reject(err);
      })
      .save(outputPath);
  });
}

// Endpoint para subir video (actualizado para Firestore Auth)
app.post('/api/upload-video', upload.single('video'), async (req, res) => {
  // Solo requiere que haya un archivo, la autenticación se valida desde el cliente
  if (!req.file) {
    return res.status(400).json({ message: 'No se subió ningún archivo' });
  }

  try {
    const { titulo, descripcion, programa, duracion, userEmail } = req.body;
    
    if (!titulo || !programa) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ message: 'Título y programa son requeridos' });
    }

    const originalSize = req.file.size;
    const originalFilename = req.file.filename;
    const originalPath = req.file.path;
    
    // Logging básico
    console.log(`📹 Video subido por ${userEmail}: ${titulo} (${formatBytes(originalSize)})`);

    // Responder al cliente inmediatamente (no esperar compresión)
    const videoUrl = `/videos/${originalFilename}`;
    
    res.json({
      success: true,
      message: 'Video recibido. Comprimiendo...',
      video: {
        filename: originalFilename,
        url: videoUrl,
        size: originalSize,
        sizeHuman: formatBytes(originalSize),
        titulo,
        descripcion,
        programa,
        duracion,
        uploadedBy: userEmail,
        fechaSubida: new Date().toISOString(),
        compressing: true
      }
    });

    // ============================================
    // INICIAR COMPRESIÓN EN BACKGROUND
    // ============================================
    try {
      // Crear nombre para la versión comprimida (siempre .mp4)
      const ext = path.extname(originalFilename);
      const nameWithoutExt = path.basename(originalFilename, ext);
      const compressedFilename = `${nameWithoutExt}.mp4`;
      const compressedPath = path.join(videosDir, compressedFilename);

      console.log(`🎬 Comenzando compresión en background...`);
      console.log(`   Original: ${originalFilename} (${formatBytes(originalSize)})`);
      console.log(`   Destino: ${compressedFilename}`);
      
      // Comprimir video
      await compressVideo(originalPath, compressedPath);
      
      // Obtener tamaño del video comprimido
      const compressedSize = fs.statSync(compressedPath).size;
      const ratio = ((1 - compressedSize / originalSize) * 100).toFixed(1);
      
      console.log(`📦 Compresión exitosa:`);
      console.log(`   Tamaño original: ${formatBytes(originalSize)}`);
      console.log(`   Tamaño comprimido: ${formatBytes(compressedSize)}`);
      console.log(`   Reducción: ${ratio}%`);
      
      // Eliminar archivo original
      if (fs.existsSync(originalPath)) {
        fs.unlinkSync(originalPath);
        console.log(`🗑️  Archivo original eliminado`);
      }
      
      console.log(`✨ Video disponible como: ${compressedFilename}`);
      
    } catch (compressErr) {
      console.error(`⚠️  Error en compresión (video original disponible): ${compressErr.message}`);
      // El video original sigue disponible, no es un error crítico
    }

  } catch (err) {
    // Eliminar archivo en caso de error
    if (req.file) {
      fs.unlinkSync(req.file.path);
    }
    console.error('Error uploading video:', err);
    res.status(500).json({ message: 'Error al subir video: ' + err.message });
  }
});

// ============================================
// SERVIR ARCHIVOS ESTÁTICOS (VIDEOS) CON SOPORTE DE STREAMING
// ============================================

// Mejor manejador para servir videos con streaming y CORS
app.get('/videos/:filename', (req, res) => {
  const filename = req.params.filename;
  const filepath = path.join(videosDir, filename);
  
  // Seguridad: prevenir path traversal
  if (!filepath.startsWith(videosDir)) {
    return res.status(403).json({ message: 'Acceso denegado' });
  }
  
  // Verificar que el archivo existe
  if (!fs.existsSync(filepath)) {
    console.warn(`⚠️ Video no encontrado: ${filename}`);
    return res.status(404).json({ message: 'Video no encontrado' });
  }
  
  // Obtener información del archivo
  const stat = fs.statSync(filepath);
  const fileSize = stat.size;
  
  // Detectar tipo MIME correcto
  const ext = path.extname(filename).toLowerCase();
  let mimeType = 'video/mp4';
  if (ext === '.webm') mimeType = 'video/webm';
  if (ext === '.mkv') mimeType = 'video/x-matroska';
  
  // Headers CORS y de video
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', fileSize);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  
  // Soporte para range requests (para scrubbing de video)
  const range = req.headers.range;
  let stream;
  
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    
    if (start >= fileSize) {
      return res.status(416).json({ message: 'Range no válido' });
    }
    
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', end - start + 1);
    
    stream = fs.createReadStream(filepath, { start, end });
    stream.pipe(res);
    
    console.log(`📺 Streaming ${filename} (${start}-${end}/${fileSize} bytes)`);
  } else {
    // Sin range request, servir todo el archivo
    stream = fs.createReadStream(filepath);
    stream.pipe(res);
    
    console.log(`📺 Sirviendo ${filename} (${fileSize} bytes, tipo: ${mimeType})`);
  }
  
  // Manejo de errores
  stream.on('error', (err) => {
    console.error(`❌ Error sirviendo video ${filename}:`, err);
    if (!res.headersSent) {
      res.status(500).json({ message: 'Error sirviendo archivo' });
    }
  });
});

// Fallback para servir archivos estáticos normales
app.use('/videos', express.static(path.join(__dirname, 'videos')));

// Endpoint para listar videos disponibles
app.get('/api/videos/list', (req, res) => {
  const videosPath = path.join(__dirname, 'videos');
  try {
    const files = fs.readdirSync(videosPath)
      .filter(file => /\.(mp4|webm|mkv)$/i.test(file))
      .map(file => ({
        name: file,
        url: `/videos/${file}`,
        size: fs.statSync(path.join(videosPath, file)).size,
        sizeHuman: formatBytes(fs.statSync(path.join(videosPath, file)).size)
      }));
    res.json({ videos: files });
  } catch(err) {
    console.error('Error listing videos:', err);
    res.status(500).json({ message: 'Error al listar videos' });
  }
});

// Helper para formatear bytes
function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

// --- Rate limiting: protección contra fuerza bruta en auth ---
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutos
  max: 15,                    // máximo 15 intentos por ventana por IP
  message: { message: 'Demasiados intentos de autenticación. Espera 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Inicializar SQLite (archivo data.db en la raíz del proyecto)
const db = new Database(path.join(__dirname, 'data.db'));
db.exec(
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    passwordHash TEXT NOT NULL,
    active INTEGER DEFAULT 1,
    role TEXT DEFAULT 'student'
  );`
);
// Tabla de settings para opciones configurables
db.exec(
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );`
);

// Si la tabla existía sin las columnas, añadirlas (ALTER TABLE solo si faltan)
const cols = db.prepare("PRAGMA table_info('users')").all().map(r => r.name);
if (!cols.includes('active')) db.prepare("ALTER TABLE users ADD COLUMN active INTEGER DEFAULT 1").run();
if (!cols.includes('role')) db.prepare("ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'student'").run();

// Crear usuario demo si no existe (password: password123 por defecto o DEV_STUDENT_PASSWORD env)
(async function ensureDemoUser(){
  if (process.env.NODE_ENV === 'production') return;
  try{
    const demoEmail = 'estudiante@ejemplo.edu';
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(demoEmail);
    if(!existing){
      const plain = process.env.DEV_STUDENT_PASSWORD || 'password123';
      const passwordHash = await bcrypt.hash(plain, 10);
      const insert = db.prepare('INSERT INTO users (email, name, passwordHash, active, role) VALUES (?, ?, ?, ?, ?)');
      insert.run(demoEmail, 'estudiante', passwordHash, 1, 'student');
      console.log('Usuario demo creado:', demoEmail);
    }
    // Crear admin demo si no existe
    const adminEmail = 'admin@admin.local';
    const adminExists = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
    if(!adminExists){
      const adminPass = process.env.DEV_ADMIN_PASSWORD || 'admin123';
      const adminHash = await bcrypt.hash(adminPass, 10);
      const insertAdmin = db.prepare('INSERT INTO users (email, name, passwordHash, active, role) VALUES (?, ?, ?, ?, ?)');
      insertAdmin.run(adminEmail, 'admin', adminHash, 1, 'admin');
      console.log('Usuario admin creado:', adminEmail);
    }
  }catch(err){ console.error('Error creando usuario demo', err); }
})();

// Helpers para settings
function getSetting(key){
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setSetting(key, value){
  const up = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  up.run(key, value);
}

app.post('/api/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ message: 'Email y contraseña requeridos' });
  try{
    const row = db.prepare('SELECT email, name, passwordHash, active, role FROM users WHERE email = ?').get(email);
    if(!row) return res.status(401).json({ message: 'Credenciales inválidas' });
    if(!row.active) return res.status(403).json({ message: 'Cuenta deshabilitada' });
    const ok = await bcrypt.compare(password, row.passwordHash);
    if(!ok) return res.status(401).json({ message: 'Credenciales inválidas' });
    const token = jwt.sign({ email: row.email, name: row.name, role: row.role }, JWT_SECRET, { expiresIn: '1h' });
    res.json({ token, user: { email: row.email, name: row.name, role: row.role, active: row.active } });
  }catch(err){
    console.error('Login error', err);
    res.status(500).json({ message: 'Error interno' });
  }
});

// Registro de usuario (demo, guardar en memoria)
app.post('/api/register', authLimiter, async (req, res) => {
  const { email, password, name } = req.body || {};
  if (!email ||!password || !name) return res.status(400).json({ message: 'Nombre, email y contraseña requeridos' });
  if (password.length < 6) return res.status(400).json({ message: 'La contraseña debe tener al menos 6 caracteres' });
  try{
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) return res.status(409).json({ message: 'El email ya está registrado' });
    const passwordHash = await bcrypt.hash(password, 10);
    // Seguridad: el registro público siempre crea estudiantes.
    // La creación de docentes debe hacerse solo desde flujos de admin.
    const userRole = 'student';
    const insert = db.prepare('INSERT INTO users (email, name, passwordHash, active, role) VALUES (?, ?, ?, ?, ?)');
    insert.run(email, name, passwordHash, 1, userRole);
    const token = jwt.sign({ email, name, role: userRole }, JWT_SECRET, { expiresIn: '1h' });
    console.log('Usuario registrado en backend:', email, 'con rol:', userRole);
    res.status(201).json({ token, user: { email, name, role: userRole, active: 1 } });
  }catch(err){
    console.error('Register error', err);
    res.status(500).json({ message: 'Error interno' });
  }
});

// Middleware para verificar Firebase ID token
async function verifyFirebaseToken(req, res, next) {
  const auth = req.headers.authorization || '';
  const parts = auth.split(' ');
  if(parts.length !== 2) return res.status(401).json({ message: 'No autorizado' });
  const token = parts[1];
  
  try {
    if (!admin.auth) {
      // Si no hay Firebase Admin disponible, usar JWT normal
      const data = jwt.verify(token, JWT_SECRET);
      req.user = data; // {email,name,role}
      return next();
    }
    
    const decodedToken = await admin.auth().verifyIdToken(token);
    let fbRole = 'student';
    let roleResolvedFromFirestore = false;
    try {
      // Firebase admins live in Firestore; the SQLite users table only contains
      // accounts created through the legacy backend login and is not authoritative.
      const firestore = admin.firestore();
      let userSnapshot = await firestore.collection('users').doc(decodedToken.uid).get();

      // Support legacy Firestore documents whose ID is not the Firebase UID.
      if (!userSnapshot.exists && decodedToken.email) {
        const matches = await firestore.collection('users')
          .where('email', '==', decodedToken.email.toLowerCase())
          .limit(1)
          .get();
        if (!matches.empty) userSnapshot = matches.docs[0];
      }

      if (userSnapshot.exists) {
        const userData = userSnapshot.data() || {};
        fbRole = String(userData.role || userData.rol || 'student').toLowerCase();
        roleResolvedFromFirestore = true;
      }
    } catch (firestoreError) {
      console.warn('No se pudo resolver el rol admin desde Firestore:', firestoreError.message);
    }

    // Compatibility for legacy backend-admin accounts without a Firestore profile.
    if (!roleResolvedFromFirestore && decodedToken.email) {
      try {
        const dbUser = db.prepare('SELECT role FROM users WHERE lower(email) = lower(?)').get(decodedToken.email);
        if (dbUser) fbRole = String(dbUser.role || 'student').toLowerCase();
      } catch(e) {}
    }

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      name: decodedToken.name || decodedToken.email,
      role: fbRole
    };
    next();
  } catch (error) {
    console.error('Token verification error:', error);
    // Fallback a JWT si Firebase falla
    try {
      const data = jwt.verify(token, JWT_SECRET);
      req.user = data;
      return next();
    } catch (jwtError) {
      return res.status(401).json({ message: 'Token inválido' });
    }
  }
}

// Middleware simple para verificar token y adjuntar payload
function requireAuth(req, res, next){
  const auth = req.headers.authorization || '';
  const parts = auth.split(' ');
  if(parts.length !== 2) return res.status(401).json({ message: 'No autorizado' });
  const token = parts[1];
  try{
    const data = jwt.verify(token, JWT_SECRET);
    req.user = data; // {email,name,role}
    next();
  } catch(err){
    return res.status(401).json({ message: 'Token inválido' });
  }
}

// Endpoint admin: listar usuarios
app.get('/api/admin/users', requireAuth, (req, res) => {
  if(!req.user || req.user.role !== 'admin') return res.status(403).json({ message: 'Acceso restringido' });
  try{
    const rows = db.prepare('SELECT id, email, name, role, active FROM users ORDER BY id DESC').all();
    res.json({ users: rows });
  }catch(err){
    console.error('Admin list error', err);
    res.status(500).json({ message: 'Error interno' });
  }
});

// Endpoint admin: actualizar active
app.patch('/api/admin/users/:email/active', requireAuth, (req, res) => {
  if(!req.user || req.user.role !== 'admin') return res.status(403).json({ message: 'Acceso restringido' });
  const email = req.params.email;
  const { active } = req.body || {};
  if(typeof active === 'undefined') return res.status(400).json({ message: 'Campo active requerido' });
  try{
    const update = db.prepare('UPDATE users SET active = ? WHERE email = ?');
    const info = update.run(active ? 1 : 0, email);
    if(info.changes === 0) return res.status(404).json({ message: 'Usuario no encontrado' });
    res.json({ message: 'OK' });
  }catch(err){
    console.error('Admin update error', err);
    res.status(500).json({ message: 'Error interno' });
  }
});

// Endpoint admin: eliminar usuario (Firestore + Firebase Auth)
app.post('/api/admin/delete-user', verifyFirebaseToken, async (req, res) => {
  if(!req.user || !['admin', 'superadmin'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Acceso restringido' });
  }
  
  const { firebaseUID, email } = req.body || {};
  
  if (!firebaseUID || !email) {
    return res.status(400).json({ message: 'firebaseUID y email requeridos' });
  }

  try {
    // Intentar eliminar de Firebase Auth usando Admin SDK
    if (admin.auth) {
      try {
        await admin.auth().deleteUser(firebaseUID);
        console.log(`✅ Usuario eliminado de Firebase Auth: ${email}`);
      } catch (firebaseError) {
        if (firebaseError.code === 'auth/user-not-found') {
          // En perfiles legados el ID del documento de Firestore puede no ser
          // el UID de Auth; buscar por email antes de dar la eliminación por hecha.
          try {
            const authUser = await admin.auth().getUserByEmail(email);
            await admin.auth().deleteUser(authUser.uid);
            console.log(`✅ Usuario eliminado de Firebase Auth por email: ${email}`);
          } catch (emailLookupError) {
            if (emailLookupError.code === 'auth/user-not-found') {
              console.log(`ℹ️ Usuario ya no existía en Firebase Auth: ${email}`);
            } else {
              console.error(`❌ Error buscando usuario por email en Firebase Auth: ${emailLookupError.message}`);
              return res.status(502).json({ message: 'No se pudo localizar/eliminar el usuario de Firebase Auth' });
            }
          }
        } else {
          console.error(`❌ Error eliminando usuario de Firebase Auth: ${firebaseError.message}`);
          return res.status(502).json({ message: 'No se pudo eliminar el usuario de Firebase Auth' });
        }
      }
    }

    res.json({ 
      message: 'Usuario eliminado correctamente',
      email: email
    });
  } catch (err) {
    console.error('Error eliminando usuario:', err);
    res.status(500).json({ message: 'Error al eliminar usuario: ' + err.message });
  }
});

// Endpoint admin: limpiar usuarios orfandos de Firebase Auth
app.post('/api/admin/cleanup-orphan-users', verifyFirebaseToken, async (req, res) => {
  if(!req.user || req.user.role !== 'admin') return res.status(403).json({ message: 'Acceso restringido' });
  
  try {
    if (!admin.auth) {
      return res.status(500).json({ message: 'Firebase Admin Auth no disponible' });
    }

    // Obtener todos los usuarios en Firebase Auth
    console.log('📥 Obteniendo usuarios de Firebase Auth...');
    const allAuthUsers = [];
    let pageToken = undefined;

    do {
      const batch = await admin.auth().listUsers(1000, pageToken);
      allAuthUsers.push(...batch.users);
      pageToken = batch.pageToken;
    } while (pageToken);

    console.log(`✅ Total de usuarios en Firebase Auth: ${allAuthUsers.length}`);

    // Obtener emails activos en Firestore (users)
    const usersRef = db.collection('users');
    const usersSnapshot = await usersRef.get();
    const activeEmails = new Set();
    usersSnapshot.forEach(doc => {
      if (doc.data().email) {
        activeEmails.add(doc.data().email.toLowerCase());
      }
    });

    // Obtener emails pendientes
    const pendingRef = db.collection('pendingStudents');
    const pendingSnapshot = await pendingRef.get();
    const pendingEmails = new Set();
    pendingSnapshot.forEach(doc => {
      if (doc.data().email) {
        pendingEmails.add(doc.data().email.toLowerCase());
      }
    });

    // Identificar usuarios orfandos
    const orphanUsers = [];
    allAuthUsers.forEach(user => {
      const emailLower = user.email?.toLowerCase();
      if (emailLower && !activeEmails.has(emailLower) && !pendingEmails.has(emailLower)) {
        orphanUsers.push(user);
      }
    });

    if (orphanUsers.length === 0) {
      return res.json({ 
        message: 'No hay usuarios orfandos', 
        deleted: 0,
        total: allAuthUsers.length
      });
    }

    // Eliminar usuarios orfandos
    console.log(`🗑️  Eliminando ${orphanUsers.length} usuarios orfandos...`);
    let deleted = 0;
    let errors = [];

    for (const user of orphanUsers) {
      try {
        await admin.auth().deleteUser(user.uid);
        deleted++;
      } catch (error) {
        errors.push({ email: user.email, error: error.message });
      }
    }

    console.log(`✅ Limpieza completada: ${deleted} usuarios eliminados, ${errors.length} errores`);

    res.json({ 
      message: 'Limpieza completada',
      deleted: deleted,
      errors: errors,
      total: allAuthUsers.length,
      remaining: allAuthUsers.length - deleted
    });
  } catch (err) {
    console.error('Error limpiando usuarios orfandos:', err);
    res.status(500).json({ message: 'Error al limpiar usuarios: ' + err.message });
  }
});
app.get('/api/admin/settings', requireAuth, (req, res) => {
  if(!req.user || req.user.role !== 'admin') return res.status(403).json({ message: 'Acceso restringido' });
  try{
    const confirmWord = getSetting('confirmWord') || 'CONFIRMAR';
    res.json({ settings: { confirmWord } });
  }catch(err){
    console.error('Admin settings get error', err);
    res.status(500).json({ message: 'Error interno' });
  }
});

app.patch('/api/admin/settings', requireAuth, (req, res) => {
  if(!req.user || req.user.role !== 'admin') return res.status(403).json({ message: 'Acceso restringido' });
  const { confirmWord } = req.body || {};
  if(typeof confirmWord !== 'string' || !confirmWord.trim()) return res.status(400).json({ message: 'confirmWord requerido' });
  try{
    setSetting('confirmWord', confirmWord.trim().toUpperCase());
    res.json({ message: 'OK', settings: { confirmWord: confirmWord.trim().toUpperCase() } });
  }catch(err){
    console.error('Admin settings update error', err);
    res.status(500).json({ message: 'Error interno' });
  }
});

app.get('/api/profile', (req, res) => {
  const auth = req.headers.authorization || '';
  const parts = auth.split(' ');
  if (parts.length !== 2) return res.status(401).json({ message: 'No autorizado' });
  const token = parts[1];
  try {
    const data = jwt.verify(token, JWT_SECRET);
    res.json({ user: { email: data.email, name: data.name } });
  } catch (err) {
    res.status(401).json({ message: 'Token inválido' });
  }
});

// Servir archivos estáticos (frontend) desde la carpeta del proyecto
// Nunca servir código del servidor, bases de datos, credenciales ni documentación interna
const RUTAS_PRIVADAS = /(^|\/)(server\.js|package(-lock)?\.json|render\.yaml|netlify\.toml|firestore\.rules|\.env[^\/]*|[^\/]*\.(db|db-shm|db-wal|sqlite|zip|md|ps1|cjs|log))$|(^|\/)(node_modules|netlify|scripts|tests|\.git|data)(\/|$)|adminsdk/i;
app.use((req, res, next) => {
  let ruta = req.path;
  try { ruta = decodeURIComponent(req.path); } catch (e) { return res.status(400).end(); }
  if (RUTAS_PRIVADAS.test(ruta)) return res.status(404).end();
  next();
});
app.use(express.static(path.join(__dirname), { dotfiles: 'deny' }));
app.get(/^\/(?!api).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

server.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));
