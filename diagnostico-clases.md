# Guía de Diagnóstico: Clases Visibles Estudiante vs Admin

## 🔍 Pasos para Diagnosticar el Problema

### 1. **Abre estudiante.html como Estudiante**
   - Inicia sesión con una cuenta de estudiante
   - Ve a "Clases"
   - Selecciona un módulo

### 2. **Abre la Consola del Navegador**
   - Presiona `F12` o `Ctrl+Shift+I`
   - Ve a la pestaña **Console**

### 3. **Ejecuta el Script de Depuración**
   - Copia el contenido de `debug-filtro-clases.js`
   - Pégalo en la consola y presiona Enter

### 4. **Revisa la Salida**
La consola te mostrará:
- ✅ **Usuario Actual**: Nombre, programa, sede, horario
- ✅ **Clases Cargadas**: Total de clases ANTES de aplicar filtros
- ✅ **Clases Filtradas**: Total de clases DESPUÉS de aplicar filtros
- ✅ **Comparación de Programas**: Cómo se normalizan los valores

---

## 🐛 Problemas Comunes

### **Problema 1: Todas las clases desaparecen**
**Posible causa**: El campo `programa` de las clases no coincide con el programa del estudiante

**Solución**:
1. Verifica en la consola que "Usuario Actual" tiene un `programa` definido
2. Verifica que las clases tienen un `programa` que coincida
3. Revisa la normalización: ¿se ve igual después de normalizar?

```
Ejemplo:
  Usuario: "Belleza" → "belleza"
  Clase: "BELLEZA" → "belleza" ✅ (Debería coincidir)
  Clase: "Belleza -" → "belleza -" ❌ (No coincide por espacio)
```

---

### **Problema 2: Clases sin `programa` definido**
Si una clase no tiene `programa`, será **rechazada automáticamente**.

**Solución en Admin**:
1. Edita la clase
2. Asigna el `programa` correcto ("Belleza", "Panadería", etc.)
3. Guarda los cambios

---

### **Problema 3: Filtro `visiblePara` es muy restrictivo**
Si una clase tiene `visiblePara` definido pero el estudiante no cumple la condición:

**Formato esperado**: `"Sede-Horario"` ejemplo: `"Bogota-Mañana"`

```javascript
// Ejemplo de visiblePara correcto:
visiblePara: ["Bogota-Mañana", "Bogota-Tarde", "Cali-Mañana"]

// El estudiante debe tener AMBOS:
sede: "Bogota"
horario: "Mañana"
```

---

### **Problema 4: Sistema antiguo de `sedes` y `horarios`**
Si las clases usan el sistema antiguo (sin `visiblePara`):

```javascript
// Sistema antiguo:
sedes: ["Bogota", "Cali"]
horarios: ["Mañana", "Tarde"]
```

El estudiante necesita coincidir con **sede** Y si tiene horario, debe coincidir también.

---

## 📋 Checklist de Verificación

Para cada clase que debería ser visible:

- [ ] ¿Tiene `programa` igual al del estudiante? (normalizado)
- [ ] ¿Si tiene `visiblePara`, coincide con Sede-Horario del estudiante?
- [ ] ¿Si usa sistema antiguo (`sedes`/`horarios`), coinciden?
- [ ] ¿Está marcada como `visible: true`?
- [ ] ¿El estado es `"publicada"` o vacío?
- [ ] ¿La fecha actual está entre `fechaPublicacion` y `fechaFinalizacion`?
- [ ] ¿El estudiante cumple con los `prerequisitos`?

---

## 🔧 Cómo Arreglarlo

### Si el problema es `programa`:

**En Admin**:
1. Ve a "Clases"
2. Edita cada clase
3. Asegúrate que el campo "Programa" coincida exactamente con:
   - El programa del estudiante
   - Sin espacios extras
   - Sin acentos problemáticos

**Ejemplo de valores correctos**:
- `"Belleza"` (no `"BELLEZA"`, `"belleza -"`, `"Belleza."`)
- `"Panadería"` (no `"panaderia"`, `"Panaderia"`)

### Si el problema es `visiblePara`:

**Opción A**: Elimina `visiblePara` si no lo necesitas
1. Edita la clase en Admin
2. Deja el campo `visiblePara` vacío
3. El filtro usará sedes/horarios antiguos

**Opción B**: Configura `visiblePara` correctamente
1. Edita la clase
2. Agrega cada combinación que debe verla: `"Sede-Horario"`
3. Ejemplo: `["Bogota-Mañana", "Cali-Tarde"]`

---

## 📞 Más Ayuda

Si después de esto sigue sin funcionar:
1. Comparte la salida de la consola
2. Dime qué programa tiene el estudiante
3. Dime qué clase específica debería ver pero no ve
4. Revisaré los datos en Firestore directamente

