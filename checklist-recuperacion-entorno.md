# Checklist de recuperacion del entorno (PC nueva)

Objetivo: dejar esta copia funcionando igual que la de tu otra computadora en 10-15 minutos.

## 1) Recuperar archivos que no se suben al repo

- [ ] Copiar a la raiz del proyecto el JSON de Firebase Admin:
  - `charlotte-a0d47-firebase-adminsdk-fbsvc-0b73eda623.json`
- [ ] Verificar que exista el archivo anterior en la raiz.
- [ ] Si en tu otra PC existe `load-components.js`, copiarlo tambien a la raiz.

## 2) Crear variables de entorno locales

En PowerShell, desde la raiz del proyecto:

```powershell
# Genera un secreto fuerte para JWT
$jwt = [Convert]::ToBase64String((1..64 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 }))

# Crea .env
@"
JWT_SECRET=$jwt
DEV_STUDENT_PASSWORD=CAMBIAR_ESTA_CLAVE
DEV_ADMIN_PASSWORD=CAMBIAR_ESTA_CLAVE
"@ | Set-Content -Path .env -Encoding UTF8
```

- [ ] Confirmar que `.env` se creo correctamente.
- [ ] Reemplazar `DEV_STUDENT_PASSWORD` y `DEV_ADMIN_PASSWORD` por claves reales.

## 3) Corregir configuracion de deploy (Netlify)

Archivo: `netlify.toml`

- [ ] Reemplazar el redirect placeholder:
  - De: `https://api.example.com/:splat`
  - A: URL real de backend (por ejemplo Render).
- [ ] Dejar una sola regla valida de `/api/*` para evitar conflictos.

## 4) Variables en servicios cloud

### Render (backend)
- [ ] Configurar `JWT_SECRET` (si no lo genera automaticamente).
- [ ] Confirmar que el servicio arranca sin error de JWT.

### Netlify (functions)
- [ ] Configurar `OPENROUTER_API_KEY` en variables de entorno.

## 5) Instalacion y arranque local

```powershell
npm install
npm start
```

- [ ] Verificar que el servidor inicie sin errores.
- [ ] Confirmar que no falle por falta de JSON de Firebase Admin.

## 6) Pruebas rapidas (smoke test)

- [ ] Abrir `http://localhost:3000`.
- [ ] Probar login en `login.html`.
- [ ] Validar endpoint de perfil con token (flujo normal).
- [ ] Verificar carga de paginas que usan componentes (`belleza.html`, `panaderia.html`).
- [ ] Si usas videoconferencia, probar listado de salas y acceso.

## 7) Confirmacion final

Si todo lo anterior esta en OK, esta PC ya quedo alineada con tu entorno anterior.

---

## Checklist de faltantes detectados en esta copia

- [ ] `charlotte-a0d47-firebase-adminsdk-fbsvc-0b73eda623.json` (faltante)
- [ ] `.env` (faltante)
- [ ] `.env.example` (faltante recomendado)
- [ ] `load-components.js` (faltante, pero referenciado por algunas paginas)
- [ ] Redirect placeholder en `netlify.toml` (pendiente de corregir)
