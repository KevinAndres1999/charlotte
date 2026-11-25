// =================== CALCULADORA DE PRECIOS PROFESIONAL ===================
// Módulo para integrar la calculadora en el portal estudiante

export function init(containerId) {
    const container = document.getElementById(containerId);
    if (!container) {
        console.error('❌ Contenedor no encontrado:', containerId);
        return;
    }

    // Evitar doble inicialización
    if (container.dataset.calculadoraInicializada === 'true') {
        console.log('ℹ️ Calculadora ya inicializada en este contenedor');
        return;
    }
    container.dataset.calculadoraInicializada = 'true';

    // ========== INYECTAR HTML ==========
    container.innerHTML = `
        <div class="calculadora-wrapper">
            <style>
                /* ===== ESTILOS SCOPED PARA CALCULADORA ===== */
                #${containerId} .calculadora-wrapper * { margin: 0; padding: 0; box-sizing: border-box; }
                #${containerId} .calculadora-wrapper > *,
                #${containerId} .calculadora-wrapper .calc-container > *,
                #${containerId} .calculadora-wrapper .section > * { min-width: 0; max-width: 100%; }
                #${containerId} .calculadora-wrapper {
                    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                    background: #f0f4f8;
                    padding: 20px;
                    color: #1a1a2e;
                    border-radius: 16px;
                    width: 100%;
                    min-width: 0;
                    overflow: hidden;
                }
                #${containerId} .calc-container {
                    max-width: 1200px;
                    margin: 0 auto;
                    background: #fff;
                    padding: 30px 35px;
                    border-radius: 16px;
                    box-shadow: 0 8px 30px rgba(0,0,0,0.08);
                    width: 100%;
                    min-width: 0;
                }
                #${containerId} .calc-container h1 { font-size: 28px; margin-bottom: 8px; display: flex; align-items: center; gap: 10px; line-height: 1.2; }
                #${containerId} .calc-subtitle { color: #666; margin-bottom: 25px; font-size: 15px; }
                #${containerId} .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; }
                @media (max-width: 900px) { #${containerId} .grid-2 { grid-template-columns: 1fr; } }

                #${containerId} .section {
                    background: #f9faff;
                    padding: 20px 22px;
                    border-radius: 12px;
                    border: 1px solid #e9edf5;
                    margin-bottom: 25px;
                    display: block;
                }
                #${containerId} .section-title {
                    font-size: 18px;
                    font-weight: 600;
                    margin-bottom: 16px;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    color: #1a1a2e;
                }
                #${containerId} .section-title i { color: #4a6fa5; }

                #${containerId} .ingredient-row {
                    display: grid;
                    grid-template-columns: 1.5fr 1fr 0.8fr 1fr 0.9fr 0.9fr 0.5fr;
                    gap: 8px;
                    align-items: center;
                    background: #fff;
                    padding: 8px 12px;
                    border-radius: 8px;
                    margin-bottom: 6px;
                    box-shadow: 0 1px 4px rgba(0,0,0,0.04);
                    border-left: 3px solid #4a6fa5;
                }
                #${containerId} .ingredient-row input, #${containerId} .ingredient-row select {
                    padding: 6px 8px;
                    border: 1px solid #d0d9e8;
                    border-radius: 6px;
                    font-size: 14px;
                    width: 100%;
                    background: #fff;
                }
                #${containerId} .ingredient-row input:focus, #${containerId} .ingredient-row select:focus {
                    border-color: #4a6fa5;
                    outline: none;
                    box-shadow: 0 0 0 3px rgba(74,111,165,0.15);
                }
                #${containerId} .ingredient-row input::placeholder { color: #b0b8c8; font-size: 12px; }
                #${containerId} .ingredient-row button { min-height: 34px; }
                #${containerId} .ingredient-field { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
                #${containerId} .ingredient-field label { font-size: 11px; font-weight: 600; color: #526174; line-height: 1.2; }

                #${containerId} .btn {
                    padding: 8px 18px;
                    border: none;
                    border-radius: 8px;
                    font-weight: 600;
                    font-size: 14px;
                    cursor: pointer;
                    transition: 0.2s;
                    background: #eef3fa;
                    color: #1a1a2e;
                }
                #${containerId} .btn-primary { background: #4a6fa5; color: #fff; }
                #${containerId} .btn-primary:hover { background: #3a5a8a; transform: translateY(-1px); }
                #${containerId} .btn-success { background: #2a9d8f; color: #fff; }
                #${containerId} .btn-success:hover { background: #21867a; }
                #${containerId} .btn-danger { background: #e63946; color: #fff; }
                #${containerId} .btn-danger:hover { background: #c62836; }
                #${containerId} .btn-sm { padding: 4px 12px; font-size: 13px; }

                #${containerId} .flex-row { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; margin-top: 12px; }
                #${containerId} .field-group { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 15px; }
                @media (max-width: 600px) { #${containerId} .field-group { grid-template-columns: 1fr; } }
                #${containerId} .field {
                    display: flex;
                    flex-direction: column;
                    gap: 4px;
                }
                #${containerId} .field label {
                    font-size: 13px;
                    font-weight: 500;
                    color: #444;
                }
                #${containerId} .field input, #${containerId} .field select {
                    padding: 9px 12px;
                    border: 1px solid #d0d9e8;
                    border-radius: 8px;
                    font-size: 14px;
                }
                #${containerId} .field .hint { font-size: 12px; color: #888; margin-top: 2px; }

                #${containerId} .costos-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
                @media (max-width: 600px) { #${containerId} .costos-grid { grid-template-columns: 1fr; } }

                #${containerId} .result-box {
                    background: linear-gradient(135deg, #1a2a3a, #2a4a6a);
                    color: #fff;
                    padding: 20px 25px;
                    border-radius: 12px;
                    margin-top: 20px;
                }
                #${containerId} .result-grid {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 20px;
                }
                @media (max-width: 600px) { #${containerId} .result-grid { grid-template-columns: 1fr; } }
                #${containerId} .result-item {
                    background: rgba(255,255,255,0.1);
                    padding: 14px 16px;
                    border-radius: 10px;
                    text-align: center;
                }
                #${containerId} .result-item .label { font-size: 14px; opacity: 0.8; }
                #${containerId} .result-item .value { font-size: 26px; font-weight: 700; margin-top: 4px; }
                #${containerId} .result-item .sub { font-size: 13px; opacity: 0.7; margin-top: 2px; }

                #${containerId} .cost-breakdown {
                    margin-top: 15px;
                    background: #fff;
                    color: #1a1a2e;
                    padding: 18px 22px;
                    border-radius: 10px;
                    border: 1px solid #dde3ed;
                }
                #${containerId} .cost-breakdown table {
                    width: 100%;
                    border-collapse: collapse;
                    font-size: 14px;
                }
                #${containerId} .cost-breakdown th, #${containerId} .cost-breakdown td {
                    padding: 8px 10px;
                    border-bottom: 1px solid #e9edf5;
                    text-align: left;
                }
                #${containerId} .cost-breakdown th { background: #f4f7fc; font-weight: 600; }
                #${containerId} .cost-breakdown .total-row { font-weight: 700; background: #f0f4fe; }

                #${containerId} .help-box {
                    background: #edf2fa;
                    border-radius: 8px;
                    padding: 12px 16px;
                    margin-bottom: 14px;
                    font-size: 14px;
                    color: #1a2a4a;
                    border-left: 4px solid #4a6fa5;
                }
                #${containerId} .help-box .example {
                    background: #fff;
                    padding: 8px 12px;
                    border-radius: 6px;
                    margin-top: 6px;
                    font-size: 13px;
                    color: #333;
                    border: 1px solid #d0d9e8;
                }

                #${containerId} .hidden { display: none !important; }
                #${containerId} .recipe-select {
                    padding: 8px 14px;
                    border: 1px solid #d0d9e8;
                    border-radius: 6px;
                    background: #fff;
                    min-width: 150px;
                }

                #${containerId} .capacidad-box {
                    background: #d6eaf8;
                    border-radius: 8px;
                    padding: 12px 16px;
                    margin: 10px 0;
                    text-align: center;
                    font-size: 16px;
                    color: #1a5276;
                }
                #${containerId} .capacidad-box strong { font-size: 22px; color: #0a2a4a; }

                #${containerId} .ingreso-mensual {
                    background: #d5f5e3;
                    padding: 12px 16px;
                    border-radius: 8px;
                    margin-top: 10px;
                    text-align: center;
                    font-size: 15px;
                    color: #1a6e4a;
                }
                #${containerId} .ingreso-mensual strong { font-size: 20px; }

                #${containerId} .tipo-selector {
                    display: flex;
                    gap: 15px;
                    margin-bottom: 10px;
                }
                #${containerId} .tipo-selector label {
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    cursor: pointer;
                    font-weight: 500;
                }
                #${containerId} .tipo-selector input[type="radio"] { width: 18px; height: 18px; cursor: pointer; }

                #${containerId} .equilibrio-box {
                    background: #fef9e7;
                    border-radius: 8px;
                    padding: 12px 16px;
                    margin: 10px 0;
                    text-align: center;
                    font-size: 15px;
                    color: #7d6608;
                    border: 1px solid #f9e79f;
                }
                #${containerId} .equilibrio-box strong { font-size: 18px; color: #5a3e00; }

                #${containerId} .valor-hora {
                    background: #eaf2f8;
                    border-radius: 8px;
                    padding: 10px 14px;
                    margin: 8px 0;
                    font-size: 14px;
                    color: #1a3a5a;
                    text-align: center;
                }
                #${containerId} .valor-hora strong { color: #0a2a4a; }

                #${containerId} .total-fijos-box {
                    background: #eef3fa;
                    padding: 10px 14px;
                    border-radius: 8px;
                    margin: 8px 0;
                    font-size: 14px;
                    text-align: center;
                    color: #1a2a3a;
                }
                #${containerId} .total-fijos-box strong { color: #0a2a4a; }

                #${containerId} .resumen-fijos {
                    background: #f8f9fa;
                    border-radius: 8px;
                    padding: 12px 16px;
                    margin-top: 10px;
                    font-size: 14px;
                    border: 1px solid #e9edf5;
                    color: #1a2a3a;
                }
                #${containerId} .resumen-fijos strong { color: #0a2a4a; }
                #${containerId} .resumen-fijos .margen { font-weight: 600; }
                #${containerId} .depreciacion-box {
                    background: #fff8e7;
                    border: 1px solid #f4d58d;
                    border-radius: 8px;
                    padding: 12px 16px;
                    margin-top: 10px;
                    font-size: 14px;
                    color: #6b4f00;
                }
                #${containerId} .depreciacion-box strong { color: #4d3900; }

                @media (max-width: 768px) {
                    #${containerId} .calculadora-wrapper { padding: 8px; border-radius: 10px; }
                    #${containerId} .calc-container { padding: 18px 14px; border-radius: 12px; overflow: hidden; }
                    #${containerId} .calc-container h1 { font-size: 21px; align-items: flex-start; flex-wrap: wrap; overflow-wrap: anywhere; }
                    #${containerId} .calc-subtitle { font-size: 13px; margin-bottom: 16px; }
                    #${containerId} .calc-container > div:first-child { gap: 12px; align-items: stretch !important; }
                    #${containerId} .calc-container > div:first-child > div:first-child { width: 100%; min-width: 0; }
                    #${containerId} .calc-container > div:first-child > div:last-child { width: 100%; display: grid !important; grid-template-columns: 1fr 1fr; gap: 8px !important; }
                    #${containerId} .calc-container > div:first-child > div:last-child .btn,
                    #${containerId} .calc-container > div:first-child > div:last-child .recipe-select { width: 100%; min-width: 0; min-height: 44px; }
                    #${containerId} .grid-2 { gap: 14px; min-width: 0; width: 100%; }
                    #${containerId} .grid-2 > div { min-width: 0; width: 100%; }
                    #${containerId} .section { padding: 14px 12px; margin-bottom: 14px; min-width: 0; width: 100%; }
                    #${containerId} .section-title { font-size: 16px; margin-bottom: 12px; }
                    #${containerId} .help-box { padding: 10px 12px; font-size: 13px; }
                    #${containerId} .tipo-selector { flex-direction: column; gap: 10px; }
                    #${containerId} .tipo-selector label { min-height: 32px; }
                    #${containerId} .ingredient-row {
                        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
                        gap: 8px;
                        padding: 12px;
                        border-left-width: 4px;
                    }
                    #${containerId} .ingredient-row input:first-child { grid-column: 1 / -1; }
                    #${containerId} .ingredient-row button { grid-column: 1 / -1; width: 100%; min-height: 42px; }
                    #${containerId} .ingredient-field:first-child { grid-column: 1 / -1; }
                    #${containerId} .ingredient-row input,
                    #${containerId} .ingredient-row select,
                    #${containerId} .field input,
                    #${containerId} .field select,
                    #${containerId} .recipe-select { min-height: 44px; min-width: 0; max-width: 100%; font-size: 16px; }
                    #${containerId} .flex-row { gap: 8px; }
                    #${containerId} .flex-row .btn { flex: 1 1 140px; min-height: 44px; }
                    #${containerId} .result-box { padding: 14px 12px; }
                    #${containerId} .result-grid { grid-template-columns: 1fr 1fr; gap: 8px; }
                    #${containerId} .result-item { padding: 12px 8px; }
                    #${containerId} .result-item .label { font-size: 12px; }
                    #${containerId} .result-item .value { font-size: 21px; }
                    #${containerId} .cost-breakdown { padding: 12px; overflow: hidden; }
                          /* Anular el estilo global móvil de tablas (block + nowrap), que aquí
                              provocaba que el desglose se cortara dentro del contenedor. */
                          #${containerId} .cost-breakdown table { display: table !important; width: 100%; min-width: 0; table-layout: fixed; font-size: 13px; white-space: normal !important; overflow: visible !important; }
                          #${containerId} .cost-breakdown th, #${containerId} .cost-breakdown td { padding: 8px 5px; white-space: normal !important; overflow-wrap: anywhere; word-break: break-word; }
                    #${containerId} .cost-breakdown th:first-child, #${containerId} .cost-breakdown td:first-child { width: 42%; }
                    #${containerId} .cost-breakdown th:not(:first-child), #${containerId} .cost-breakdown td:not(:first-child) { width: 29%; }
                    #${containerId} .resumen-fijos { padding: 10px 12px; line-height: 1.7; overflow-wrap: anywhere; word-break: break-word; }
                    #${containerId} .help-box, #${containerId} .tooltip, #${containerId} .equilibrio-box, #${containerId} .ingreso-mensual { overflow-wrap: anywhere; word-break: break-word; }
                }

                @media (max-width: 420px) {
                    #${containerId} .calc-container { padding: 14px 10px; }
                    #${containerId} .calc-container h1 { font-size: 19px; }
                    #${containerId} .calc-container > div:first-child > div:last-child { grid-template-columns: 1fr; }
                    #${containerId} .ingredient-row { grid-template-columns: minmax(0, 1fr); }
                    #${containerId} .ingredient-field:first-child,
                    #${containerId} .ingredient-row button { grid-column: auto; }
                    #${containerId} .result-grid { grid-template-columns: 1fr; }
                    #${containerId} .result-item .value { font-size: 24px; }
                }
            </style>

            <div class="calc-container" id="calc-app">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;">
                    <div>
                        <h1>📊 Calculadora de Precios Profesional</h1>
                        <div class="calc-subtitle">Todos los valores se actualizan en tiempo real</div>
                    </div>
                    <div style="display: flex; gap: 10px;">
                        <button class="btn btn-success" onclick="window.calc_guardarReceta()">💾 Guardar receta</button>
                        <select class="recipe-select" id="calc_recetaSelect" onchange="window.calc_cargarReceta(this.value)">
                            <option value="">— Cargar receta —</option>
                        </select>
                    </div>
                </div>

                <div class="grid-2">
                    <!-- Columna izquierda -->
                    <div>
                        <!-- Tipo de negocio -->
                        <div class="section">
                            <div class="section-title"><i>🏷️</i> Tipo de negocio</div>
                            <div class="tipo-selector">
                                <label><input type="radio" name="calc_tipoNegocio" value="producto" checked onchange="window.calc_cambiarTipo()"> 🍞 Producto</label>
                                <label><input type="radio" name="calc_tipoNegocio" value="servicio" onchange="window.calc_cambiarTipo()"> 💅 Servicio</label>
                            </div>
                            <div id="calc_tipoHint" style="font-size:13px; color:#666;">
                                💡 Para productos: una receta produce varias unidades. Para servicios: 1 unidad = 1 servicio.
                            </div>
                        </div>

                        <!-- Ingredientes -->
                        <div class="section">
                            <div class="section-title"><i>🧾</i> <span id="calc_ingredientesTitle">Ingredientes / Insumos</span></div>
                            <div class="help-box" id="calc_ingredientesHelp">
                                <strong>📌 ¿Cómo llenar los campos?</strong>
                                <ul style="margin: 6px 0 0 18px; line-height: 1.6;">
                                    <li><strong>Cant. compra:</strong> lo que compras (ej. 50 kg).</li>
                                    <li><strong>Unidad:</strong> kg, g, litros, unidades, etc.</li>
                                    <li><strong>Precio compra:</strong> lo que pagas por esa cantidad (ej. $38).</li>
                                    <li><strong>Cant. usada:</strong> lo que usas en <strong>UNA RECETA</strong> (ej. 0.550 kg).</li>
                                </ul>
                                <div class="example" id="calc_ingredientesExample">
                                    💡 Ejemplo: Compras <strong>50 kg</strong> de harina a <strong>$38</strong> y usas <strong>0.550 kg</strong> por receta.
                                </div>
                            </div>
                            <div id="calc_ingredientesContainer"></div>
                            <div class="flex-row">
                                <button class="btn btn-primary btn-sm" onclick="window.calc_agregarIngrediente()">+ Agregar</button>
                                <button class="btn btn-sm" onclick="window.calc_limpiarIngredientes()">🗑️ Limpiar</button>
                            </div>
                        </div>

                        <!-- Otros costos variables -->
                        <div class="section">
                            <div class="section-title"><i>📦</i> <span id="calc_variablesTitle">Otros costos variables por unidad</span></div>
                            <div class="field" style="margin-top: 8px;">
                                <label>Costos variables adicionales (empaques, comisiones, envío, etc.)</label>
                                <input type="number" id="calc_costosVariablesExtra" value="0" step="0.01" min="0">
                                <span class="hint">Ej: empaque $0.50 + comisión $0.30 + envío $1.00 = $1.80</span>
                            </div>
                        </div>

                        <!-- Producción y Tiempo -->
                        <div class="section">
                            <div class="section-title"><i>⏱️</i> <span id="calc_produccionTitle">Producción y Tiempo</span></div>
                            <div class="field-group">
                                <div class="field">
                                    <label id="calc_labelCantidad">📦 ¿Cuántas unidades produce una receta?</label>
                                    <input type="number" id="calc_cantidadReceta" value="30" step="1" min="1">
                                    <span class="hint" id="calc_hintCantidad">Ej: 30 panes</span>
                                </div>
                                <div class="field">
                                    <label id="calc_labelTiempoTotal">⏱️ Tiempo total de elaboración (minutos)</label>
                                    <input type="number" id="calc_tiempoTotal" value="40" step="1" min="1">
                                    <span class="hint">Ej: 40 minutos para toda la receta</span>
                                </div>
                                <div class="field">
                                    <label id="calc_labelTiempoUnidad">⏱️ Tiempo por unidad (calculado)</label>
                                    <input type="text" id="calc_tiempoPorUnidad" value="1.33 min" readonly style="background:#eef3fa; color:#1a2a3a; font-weight:600;">
                                    <span class="hint">Se calcula automáticamente</span>
                                </div>
                            </div>
                            <div style="margin-top:12px;">
                                <div class="field">
                                    <label>🕐 Horas de trabajo al día</label>
                                    <input type="number" id="calc_horasDia" value="6" step="0.5" min="0.5">
                                </div>
                                <div class="field" style="margin-top:8px;">
                                    <label>📅 Días de trabajo al mes</label>
                                    <input type="number" id="calc_diasMes" value="22" step="1" min="1">
                                </div>
                            </div>
                            <div class="valor-hora" id="calc_valorHoraBox">
                                💰 Valor de tu hora de trabajo: <strong id="calc_valorHora">$0.00</strong>
                            </div>
                            <div class="capacidad-box" id="calc_capacidadBox">
                                📦 <span id="calc_capacidadLabel">Capacidad mensual</span>: <strong id="calc_capacidadMensual">0</strong> <span id="calc_capacidadUnidad">unidades</span>
                            </div>
                            <div class="tooltip" style="font-size:13px; color:#666;">
                                💡 Capacidad = (horas_día × días_mes × 60) / (tiempo_total / cantidad_receta)
                            </div>
                        </div>

                        <!-- Costos fijos -->
                        <div class="section">
                            <div class="section-title"><i>🏢</i> Costos Fijos Mensuales</div>
                            <div class="help-box" style="margin-bottom:12px;">
                                <strong>⚠️ IMPORTANTE:</strong> El sueldo que ingreses es el pago por tu trabajo. 
                                ¡No es ganancia, es tu salario! Sin incluirlo, el negocio no es sostenible.
                            </div>
                            <div class="costos-grid">
                                <div class="field">
                                    <label>💰 Tu sueldo deseado (mensual) *</label>
                                    <input type="number" id="calc_sueldo" value="800" step="1" min="0" style="border-color: #2a9d8f;">
                                    <span class="hint">Lo mínimo que necesitas para vivir</span>
                                </div>
                                <div class="field">
                                    <label>🏠 Arriendo / Local</label>
                                    <input type="number" id="calc_arriendo" value="300" step="1" min="0">
                                </div>
                                <div class="field">
                                    <label>💡 Agua, luz, internet</label>
                                    <input type="number" id="calc_servicios" value="150" step="1" min="0">
                                </div>
                                <div class="field">
                                    <label>📦 Otros gastos fijos</label>
                                    <input type="number" id="calc_otros" value="50" step="1" min="0">
                                </div>
                            </div>
                            <div class="total-fijos-box" id="calc_totalFijosBox">
                                💰 Total costos fijos mensuales: <strong id="calc_totalFijos">$0.00</strong>
                            </div>
                            <div class="tooltip" style="font-size:13px; color:#666; margin-top:8px;">
                                💡 Estos costos se dividen entre la capacidad mensual para obtener el costo fijo por unidad.
                            </div>
                        </div>

                        <!-- Depreciación de equipos -->
                        <div class="section">
                            <div class="section-title"><i>🛠️</i> Depreciación de equipos</div>
                            <div class="help-box">
                                <strong>📌 ¿Para qué sirve?</strong>
                                <div style="margin-top:6px;">Distribuye mensualmente el valor de tus equipos para reservar dinero para mantenimiento o reposición.</div>
                                <div class="example">💡 Fórmula: (valor de compra − valor residual) ÷ vida útil en meses.</div>
                            </div>
                            <div class="costos-grid">
                                <div class="field">
                                    <label>💰 Valor de compra de equipos</label>
                                    <input type="number" id="calc_valorEquipos" value="0" step="0.01" min="0">
                                    <span class="hint">Ej: horno, máquinas, secadoras o herramientas</span>
                                </div>
                                <div class="field">
                                    <label>♻️ Valor residual estimado</label>
                                    <input type="number" id="calc_valorResidual" value="0" step="0.01" min="0">
                                    <span class="hint">Valor que conservarán al final de su vida útil</span>
                                </div>
                                <div class="field">
                                    <label>📅 Vida útil (años)</label>
                                    <input type="number" id="calc_vidaUtilAnios" value="5" step="0.5" min="0.5">
                                    <span class="hint">Tiempo estimado antes de reemplazarlos</span>
                                </div>
                            </div>
                            <div class="depreciacion-box" id="calc_depreciacionBox">
                                🛠️ Depreciación mensual estimada: <strong id="calc_depreciacionMensual">$0.00</strong>
                            </div>
                        </div>
                    </div>

                    <!-- Columna derecha: Resultados -->
                    <div>
                        <div class="section" style="background: #fff;">
                                    <div class="section-title"><i>📊</i> <span id="calc_resultadosTitle">Precios y Proyecciones</span></div>
                            <button class="btn btn-primary" style="width:100%; padding:12px; font-size:16px;" onclick="window.calc_calcularPrecio()">🔢 Calcular precio</button>

                            <div id="calc_resultados" class="hidden">
                                    <div style="background:#eaf2f8; padding:10px 14px; border-radius:8px; margin:10px 0; text-align:center; font-size:14px;">
                                    ⏱️ Valor de tu hora de trabajo: <strong id="calc_valorHoraResultado">$0.00</strong>
                                    <br><span style="font-size:12px; color:#555;">Mano de obra por unidad: <strong id="calc_manoObraUnidad">$0.00</strong></span>
                                </div>

                                <div class="result-box">
                                    <div class="result-grid">
                                        <div class="result-item">
                                            <div class="label" id="calc_costoUnitarioLabel">💰 Costo total por unidad</div>
                                            <div class="value" id="calc_costoUnitario">$0.00</div>
                                            <div class="sub" style="font-size:11px;">Variables + Fijos + Mano de obra</div>
                                            <div class="sub" style="font-size:11px;">Depreciación por unidad: <strong id="calc_depreciacionPorUnidad">$0.00</strong></div>
                                        </div>
                                        <div class="result-item">
                                            <div class="label">📈 Utilidad 20%</div>
                                            <div class="value" id="calc_precio20">$0.00</div>
                                            <div class="sub" id="calc_ingreso20">Ingreso mensual: $0</div>
                                        </div>
                                        <div class="result-item" style="background:rgba(255,255,255,0.2); border:2px solid #f1c40f;">
                                            <div class="label">⭐ Utilidad 30% (Recomendado)</div>
                                            <div class="value" id="calc_precio30">$0.00</div>
                                            <div class="sub" id="calc_ingreso30">Ingreso mensual: $0</div>
                                        </div>
                                        <div class="result-item">
                                            <div class="label">📈 Utilidad 40%</div>
                                            <div class="value" id="calc_precio40">$0.00</div>
                                            <div class="sub" id="calc_ingreso40">Ingreso mensual: $0</div>
                                        </div>
                                    </div>
                                </div>

                                <div class="equilibrio-box" id="calc_equilibrioBox">
                                    🎯 Punto de equilibrio con 30% de utilidad: 
                                    <strong id="calc_equilibrioUnidades">0</strong> unidades/mes 
                                    (<strong id="calc_equilibrioDolares">$0</strong> en ventas)
                                </div>

                                <div class="ingreso-mensual" id="calc_resumenMensual">
                                    <strong id="calc_resumenTexto">Con el precio al 30% de utilidad, ganarías $X al mes</strong>
                                </div>

                                <!-- Resumen de costos fijos y márgenes -->
                                <div class="resumen-fijos" id="calc_resumenFijos">
                                    <strong>Costos fijos mensuales:</strong> 
                                    <span id="calc_resumenSueldo">$0</span> | 
                                    <span id="calc_resumenArriendo">$0</span> | 
                                    <span id="calc_resumenServicios">$0</span> | 
                                    <span id="calc_resumenOtros">$0</span> | 
                                    <span>Depreciación <span id="calc_resumenDepreciacion">$0.00</span></span> | 
                                    <strong>Total <span id="calc_resumenTotalFijos">$0</span></strong>
                                    <br>
                                    <strong>Costo fijo por unidad:</strong> <span id="calc_resumenCostoFijoUnidad">$0.00</span>
                                    <br><br>
                                    <span class="margen">Margen bruto (30%): <span id="calc_resumenMargenBruto">0.0</span>%</span>
                                    <span style="margin-left:20px;" class="margen">Margen neto (30%): <span id="calc_resumenMargenNeto">0.0</span>%</span>
                                </div>

                                <div class="cost-breakdown">
                                    <h4 style="margin-bottom:10px;">🔍 Desglose detallado de costos</h4>
                                    <div id="calc_desglose">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Concepto</th>
                                                    <th>Por receta</th>
                                                    <th>Por unidad</th>
                                                </tr>
                                            </thead>
                                            <tbody id="calc_desgloseBody"></tbody>
                                        </table>
                                    </div>
                                    <div style="margin-top: 12px; font-size: 14px; color: #555; border-top:1px solid #e9edf5; padding-top:10px;">
                                        <p><strong>Fórmula:</strong> Precio = (Costo Unitario) / (1 - %Utilidad)</p>
                                        <p>Ejemplo: Costo $5, utilidad 30% → 5 / (1 - 0.30) = $7.14</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    // ========== INICIALIZAR JAVASCRIPT DE LA CALCULADORA ==========
    // Todas las funciones se exponen en window.calc_* para que los onclick del HTML las encuentren.
    // Pero también se mantienen dentro del closure para acceso privado.

    // Estado
    let ingredientes = [];
    let recetas = JSON.parse(localStorage.getItem('recetasPrecios')) || {};
    const containerIngredientes = container.querySelector('#calc_ingredientesContainer');
    const resultadosDiv = container.querySelector('#calc_resultados');

    // Funciones auxiliares con prefijo calc_
    window.calc_calcularValorHora = function() {
        const sueldo = parseFloat(container.querySelector('#calc_sueldo').value) || 0;
        const horas = parseFloat(container.querySelector('#calc_horasDia').value) || 1;
        const dias = parseFloat(container.querySelector('#calc_diasMes').value) || 1;
        const horasMes = horas * dias;
        const valorHora = horasMes > 0 ? sueldo / horasMes : 0;
        container.querySelector('#calc_valorHora').textContent = '$' + valorHora.toFixed(2);
        container.querySelector('#calc_valorHoraResultado').textContent = '$' + valorHora.toFixed(2) + '/hora';
        return valorHora;
    };

    function calcularDepreciacionMensual() {
        const valorEquipos = Math.max(0, parseFloat(container.querySelector('#calc_valorEquipos').value) || 0);
        const valorResidual = Math.min(valorEquipos, Math.max(0, parseFloat(container.querySelector('#calc_valorResidual').value) || 0));
        const vidaUtilAnios = parseFloat(container.querySelector('#calc_vidaUtilAnios').value) || 0;
        const vidaUtilMeses = vidaUtilAnios * 12;
        return vidaUtilMeses > 0 ? (valorEquipos - valorResidual) / vidaUtilMeses : 0;
    }

    window.calc_actualizarDepreciacion = function() {
        const depreciacion = calcularDepreciacionMensual();
        container.querySelector('#calc_depreciacionMensual').textContent = '$' + depreciacion.toFixed(2);
        return depreciacion;
    };

    window.calc_actualizarTotalFijos = function() {
        const sueldo = parseFloat(container.querySelector('#calc_sueldo').value) || 0;
        const arriendo = parseFloat(container.querySelector('#calc_arriendo').value) || 0;
        const servicios = parseFloat(container.querySelector('#calc_servicios').value) || 0;
        const otros = parseFloat(container.querySelector('#calc_otros').value) || 0;
        const depreciacion = calcularDepreciacionMensual();
        const total = sueldo + arriendo + servicios + otros + depreciacion;
        container.querySelector('#calc_totalFijos').textContent = '$' + total.toFixed(2);
        container.querySelector('#calc_depreciacionMensual').textContent = '$' + depreciacion.toFixed(2);
        return total;
    };

    window.calc_calcularTiempoPorUnidad = function() {
        const cantidad = parseFloat(container.querySelector('#calc_cantidadReceta').value) || 1;
        const tiempoTotal = parseFloat(container.querySelector('#calc_tiempoTotal').value) || 1;
        const tiempoPorUnidad = tiempoTotal / cantidad;
        container.querySelector('#calc_tiempoPorUnidad').value = tiempoPorUnidad.toFixed(2) + ' min';
        return tiempoPorUnidad;
    };

    window.calc_calcularCapacidad = function() {
        const cantidad = parseFloat(container.querySelector('#calc_cantidadReceta').value) || 1;
        const tiempoTotal = parseFloat(container.querySelector('#calc_tiempoTotal').value) || 1;
        const tiempoPorUnidad = tiempoTotal / cantidad;
        const horas = parseFloat(container.querySelector('#calc_horasDia').value) || 1;
        const dias = parseFloat(container.querySelector('#calc_diasMes').value) || 1;
        const capacidad = (horas * dias * 60) / tiempoPorUnidad;
        container.querySelector('#calc_capacidadMensual').textContent = Math.floor(capacidad);
        return capacidad;
    };

    // Agregar ingrediente
    window.calc_agregarIngrediente = function(nombre = '', cantCompra = '', unidad = 'kg', precioCompra = '', cantUsada = '', unidadUsada = unidad) {
        const id = Date.now() + Math.random();
        const row = document.createElement('div');
        row.className = 'ingredient-row';
        row.dataset.id = id;
        row.innerHTML = `
            <div class="ingredient-field">
                <label>Ingrediente o insumo</label>
                <input type="text" placeholder="ej. Harina o producto" value="${nombre}" class="ing-nombre">
            </div>
            <div class="ingredient-field">
                <label>Cantidad que compra</label>
                <input type="number" placeholder="50" value="${cantCompra}" step="any" min="0" class="ing-cantCompra">
            </div>
            <div class="ingredient-field">
                <label>Unidad</label>
                <select class="ing-unidad">
                    <option value="kg" ${unidad==='kg'?'selected':''}>kg</option>
                    <option value="g" ${unidad==='g'?'selected':''}>g</option>
                    <option value="lb" ${unidad==='lb'?'selected':''}>lb</option>
                    <option value="unidades" ${unidad==='unidades'?'selected':''}>unidades</option>
                    <option value="litros" ${unidad==='litros'?'selected':''}>litros</option>
                    <option value="ml" ${unidad==='ml'?'selected':''}>ml</option>
                </select>
            </div>
            <div class="ingredient-field">
                <label>Precio de compra</label>
                <input type="number" placeholder="38" value="${precioCompra}" step="any" min="0" class="ing-precioCompra">
            </div>
            <div class="ingredient-field">
                <label class="ing-cantUsadaLabel">Cantidad usada por receta</label>
                <input type="number" placeholder="0.550" value="${cantUsada}" step="any" min="0" class="ing-cantUsada">
            </div>
            <div class="ingredient-field">
                <label>Unidad usada</label>
                <select class="ing-unidadUsada">
                    <option value="kg" ${unidadUsada==='kg'?'selected':''}>kg</option>
                    <option value="g" ${unidadUsada==='g'?'selected':''}>g</option>
                    <option value="lb" ${unidadUsada==='lb'?'selected':''}>lb</option>
                    <option value="unidades" ${unidadUsada==='unidades'?'selected':''}>unidades</option>
                    <option value="litros" ${unidadUsada==='litros'?'selected':''}>litros</option>
                    <option value="ml" ${unidadUsada==='ml'?'selected':''}>ml</option>
                </select>
            </div>
            <button class="btn btn-danger btn-sm" onclick="window.calc_eliminarIngrediente(this)">✕</button>
        `;
        actualizarTextoIngrediente(row);
        containerIngredientes.appendChild(row);
        ingredientes.push({ id, element: row });
        row.querySelectorAll('input, select').forEach(el => {
            el.addEventListener('change', window.calc_calcularPrecio);
            el.addEventListener('input', window.calc_calcularPrecio);
        });
    };

    function actualizarTextoIngrediente(row) {
        const tipo = container.querySelector('input[name="calc_tipoNegocio"]:checked')?.value || 'producto';
        const cantidad = row.querySelector('.ing-cantCompra');
        const precio = row.querySelector('.ing-precioCompra');
        const usada = row.querySelector('.ing-cantUsada');
        const unidadUsada = row.querySelector('.ing-unidadUsada');
        const usadaLabel = row.querySelector('.ing-cantUsadaLabel');
        const nombreLabel = row.querySelector('.ingredient-field:first-child label');
        cantidad.placeholder = tipo === 'servicio' ? 'Ej. 1' : 'Ej. 50';
        precio.placeholder = tipo === 'servicio' ? 'Ej. 10' : 'Ej. 38';
        usada.placeholder = tipo === 'servicio' ? 'Por servicio' : 'Por receta';
        nombreLabel.textContent = tipo === 'servicio' ? 'Insumo o producto' : 'Ingrediente o insumo';
        usadaLabel.textContent = tipo === 'servicio' ? 'Cantidad usada por servicio' : 'Cantidad usada por receta';
        cantidad.setAttribute('aria-label', tipo === 'servicio' ? 'Cantidad comprada' : 'Cantidad comprada para la receta');
        usada.setAttribute('aria-label', tipo === 'servicio' ? 'Cantidad usada por servicio' : 'Cantidad usada por receta');
        unidadUsada.setAttribute('aria-label', tipo === 'servicio' ? 'Unidad usada por servicio' : 'Unidad usada por receta');
    }

    window.calc_eliminarIngrediente = function(btn) {
        const row = btn.closest('.ingredient-row');
        if (row) {
            const id = row.dataset.id;
            ingredientes = ingredientes.filter(i => i.id != id);
            row.remove();
            window.calc_calcularPrecio();
        }
    };

    window.calc_limpiarIngredientes = function() {
        if (confirm('¿Eliminar todos los ingredientes?')) {
            containerIngredientes.innerHTML = '';
            ingredientes = [];
            window.calc_calcularPrecio();
        }
    };

    // Lectura de datos
    function obtenerFactorUnidad(unidad) {
        if (unidad === 'kg' || unidad === 'litros') return 1000;
        if (unidad === 'lb') return 453.592;
        return 1;
    }

    function obtenerIngredientes() {
        const rows = containerIngredientes.querySelectorAll('.ingredient-row');
        const data = [];
        rows.forEach(row => {
            const nombre = row.querySelector('.ing-nombre').value.trim();
            const cantCompra = parseFloat(row.querySelector('.ing-cantCompra').value) || 0;
            const unidad = row.querySelector('.ing-unidad').value;
            const precioCompra = parseFloat(row.querySelector('.ing-precioCompra').value) || 0;
            const cantUsada = parseFloat(row.querySelector('.ing-cantUsada').value) || 0;
            const unidadUsada = row.querySelector('.ing-unidadUsada').value;
            if (nombre && cantCompra > 0 && precioCompra > 0 && cantUsada > 0) {
                data.push({ nombre, cantCompra, unidad, precioCompra, cantUsada, unidadUsada });
            }
        });
        return data;
    }

    function obtenerCostosFijos() {
        const sueldo = parseFloat(container.querySelector('#calc_sueldo').value) || 0;
        const arriendo = parseFloat(container.querySelector('#calc_arriendo').value) || 0;
        const servicios = parseFloat(container.querySelector('#calc_servicios').value) || 0;
        const otros = parseFloat(container.querySelector('#calc_otros').value) || 0;
        const depreciacion = calcularDepreciacionMensual();
        return { sueldo, arriendo, servicios, otros, depreciacion, total: sueldo + arriendo + servicios + otros + depreciacion };
    }

    // Cálculo principal
    window.calc_calcularPrecio = function() {
        const ingredientesData = obtenerIngredientes();
        if (ingredientesData.length === 0) {
            resultadosDiv.classList.add('hidden');
            return;
        }

        // 1. Costo de ingredientes POR RECETA
        let costoIngredientesReceta = 0;
        const desgloseIng = [];
        ingredientesData.forEach(item => {
            const { nombre, cantCompra, precioCompra, cantUsada, unidad, unidadUsada = unidad } = item;
            const factorCompra = obtenerFactorUnidad(unidad);
            const factorUsada = obtenerFactorUnidad(unidadUsada);
            const cantidadBase = cantCompra * factorCompra;
            const precioPorUnidad = cantidadBase > 0 ? precioCompra / cantidadBase : 0;
            const costoUnitario = precioPorUnidad * (cantUsada * factorUsada);
            costoIngredientesReceta += costoUnitario;
            desgloseIng.push({ nombre, cantidad: cantUsada, unidad: unidadUsada, costo: costoUnitario });
        });

        // 2. Costos variables adicionales
        const costoVariableExtra = parseFloat(container.querySelector('#calc_costosVariablesExtra').value) || 0;

        // 3. Capacidad y tiempos
        const cantidadReceta = parseFloat(container.querySelector('#calc_cantidadReceta').value) || 1;
        const tiempoTotal = parseFloat(container.querySelector('#calc_tiempoTotal').value) || 1;
        const tiempoPorUnidad = tiempoTotal / cantidadReceta;
        const horas = parseFloat(container.querySelector('#calc_horasDia').value) || 1;
        const dias = parseFloat(container.querySelector('#calc_diasMes').value) || 1;
        const horasMes = horas * dias;
        const capacidad = (horasMes * 60) / tiempoPorUnidad;

        // 4. Valor de la hora y mano de obra por unidad
        const sueldo = parseFloat(container.querySelector('#calc_sueldo').value) || 0;
        const valorHora = horasMes > 0 ? sueldo / horasMes : 0;
        const manoObraPorUnidad = (tiempoPorUnidad / 60) * valorHora;

        // 5. Costos fijos por unidad
        const fijos = obtenerCostosFijos();
        const costoFijoPorUnidad = capacidad > 0 ? fijos.total / capacidad : 0;
        const depreciacionPorUnidad = capacidad > 0 ? fijos.depreciacion / capacidad : 0;
        const costoFijoSinDepreciacionPorUnidad = capacidad > 0
            ? (fijos.total - fijos.depreciacion) / capacidad
            : 0;

        // 6. Costo total por unidad
        const costoIngredientesPorUnidad = costoIngredientesReceta / cantidadReceta;
        const costoTotal = costoIngredientesPorUnidad
            + costoFijoSinDepreciacionPorUnidad
            + depreciacionPorUnidad
            + costoVariableExtra
            + manoObraPorUnidad;

        // 7. Precios con utilidad
        const utilidades = [0.20, 0.30, 0.40];
        const precios = utilidades.map(util => costoTotal / (1 - util));
        const ingresosMensuales = precios.map(p => p * capacidad);

        // 8. Punto de equilibrio
        const precio30 = precios[1];
        const costoVariableTotal = costoIngredientesPorUnidad + costoVariableExtra + manoObraPorUnidad;
        const puntoEquilibrioUnidades = (precio30 - costoVariableTotal) > 0 ? fijos.total / (precio30 - costoVariableTotal) : Infinity;
        const puntoEquilibrioDolares = puntoEquilibrioUnidades * precio30;

        // 9. Mostrar resultados
        mostrarResultados(costoTotal, precios, ingresosMensuales, capacidad, desgloseIng, fijos, 
                         costoFijoPorUnidad, costoIngredientesReceta, cantidadReceta, 
                         costoVariableExtra, manoObraPorUnidad, valorHora, 
                         puntoEquilibrioUnidades, puntoEquilibrioDolares, costoVariableTotal, 
                         precio30, costoTotal, depreciacionPorUnidad);
    };

    function mostrarResultados(costoTotal, precios, ingresosMensuales, capacidad, desgloseIng, fijos, 
                              costoFijoPorUnidad, costoIngredientesReceta, cantidadReceta, 
                              costoVariableExtra, manoObraPorUnidad, valorHora, 
                              puntoEquilibrioUnidades, puntoEquilibrioDolares, costoVariableTotal,
                              precio30, costoTotalFinal, depreciacionPorUnidad) {
        resultadosDiv.classList.remove('hidden');
        container.querySelector('#calc_costoUnitario').innerHTML = `$${costoTotalFinal.toFixed(2)}`;
        container.querySelector('#calc_depreciacionPorUnidad').textContent = '$' + depreciacionPorUnidad.toFixed(2);
        container.querySelector('#calc_precio20').innerHTML = `$${precios[0].toFixed(2)}`;
        container.querySelector('#calc_precio30').innerHTML = `$${precios[1].toFixed(2)}`;
        container.querySelector('#calc_precio40').innerHTML = `$${precios[2].toFixed(2)}`;
        container.querySelector('#calc_ingreso20').textContent = `Ingreso mensual: $${ingresosMensuales[0].toFixed(0)}`;
        container.querySelector('#calc_ingreso30').textContent = `Ingreso mensual: $${ingresosMensuales[1].toFixed(0)}`;
        container.querySelector('#calc_ingreso40').textContent = `Ingreso mensual: $${ingresosMensuales[2].toFixed(0)}`;

        container.querySelector('#calc_valorHoraResultado').textContent = '$' + valorHora.toFixed(2) + '/hora';
        container.querySelector('#calc_manoObraUnidad').textContent = '$' + manoObraPorUnidad.toFixed(2);

        if (isFinite(puntoEquilibrioUnidades)) {
            container.querySelector('#calc_equilibrioUnidades').textContent = Math.ceil(puntoEquilibrioUnidades);
            container.querySelector('#calc_equilibrioDolares').textContent = '$' + puntoEquilibrioDolares.toFixed(2);
        } else {
            container.querySelector('#calc_equilibrioUnidades').textContent = '∞ (revisa tus costos)';
            container.querySelector('#calc_equilibrioDolares').textContent = 'N/A';
        }

        const esServicio = container.querySelector('input[name="calc_tipoNegocio"]:checked').value === 'servicio';
        const unidadTexto = esServicio ? 'servicios' : 'unidades';
        container.querySelector('#calc_resumenTexto').textContent =
            `Con el precio al 30% de utilidad ($${precios[1].toFixed(2)}), ganarías $${ingresosMensuales[1].toFixed(0)} al mes realizando ${Math.floor(capacidad)} ${unidadTexto}.`;

        // Resumen fijos y márgenes
        const margenBruto = ((precio30 - costoVariableTotal) / precio30 * 100);
        const margenNeto = ((precio30 - costoTotalFinal) / precio30 * 100);
        container.querySelector('#calc_resumenSueldo').textContent = '$' + fijos.sueldo;
        container.querySelector('#calc_resumenArriendo').textContent = '$' + fijos.arriendo;
        container.querySelector('#calc_resumenServicios').textContent = '$' + fijos.servicios;
        container.querySelector('#calc_resumenOtros').textContent = '$' + fijos.otros;
        container.querySelector('#calc_resumenDepreciacion').textContent = '$' + fijos.depreciacion.toFixed(2);
        container.querySelector('#calc_resumenTotalFijos').textContent = '$' + fijos.total;
        container.querySelector('#calc_resumenCostoFijoUnidad').textContent = '$' + costoFijoPorUnidad.toFixed(2);
        container.querySelector('#calc_resumenMargenBruto').textContent = margenBruto.toFixed(1);
        container.querySelector('#calc_resumenMargenNeto').textContent = margenNeto.toFixed(1);

        // Desglose
        const tbody = container.querySelector('#calc_desgloseBody');
        tbody.innerHTML = '';
        desgloseIng.forEach(item => {
            const tr = document.createElement('tr');
            tr.innerHTML = `<td>${item.nombre} (${item.cantidad} ${item.unidad})</td>
                            <td>$${item.costo.toFixed(2)}</td>
                            <td>$${(item.costo / cantidadReceta).toFixed(2)}</td>`;
            tbody.appendChild(tr);
        });

        const costoIngPorUnidad = costoIngredientesReceta / cantidadReceta;
        const trIng = document.createElement('tr');
        trIng.style.fontWeight = '600';
        trIng.innerHTML = `<td>Total ingredientes</td>
                           <td>$${costoIngredientesReceta.toFixed(2)}</td>
                           <td>$${costoIngPorUnidad.toFixed(2)}</td>`;
        tbody.appendChild(trIng);

        const trMano = document.createElement('tr');
        const unidadCorta = esServicio ? 'servicio' : 'und';
        trMano.innerHTML = `<td>Mano de obra (${(cantidadReceta > 0 ? (parseFloat(container.querySelector('#calc_tiempoTotal').value) / cantidadReceta).toFixed(2) : 0)} min/${unidadCorta})</td>
                            <td>$${(manoObraPorUnidad * cantidadReceta).toFixed(2)}</td>
                            <td>$${manoObraPorUnidad.toFixed(2)}</td>`;
        tbody.appendChild(trMano);

        if (costoVariableExtra > 0) {
            const trExtra = document.createElement('tr');
            trExtra.innerHTML = `<td>Otros costos variables</td>
                                 <td>$${(costoVariableExtra * cantidadReceta).toFixed(2)}</td>
                                 <td>$${costoVariableExtra.toFixed(2)}</td>`;
            tbody.appendChild(trExtra);
        }

        const trDepreciacion = document.createElement('tr');
        trDepreciacion.innerHTML = `<td>Depreciación mensual de equipos</td>
                        <td>$${fijos.depreciacion.toFixed(2)} / mes</td>
                        <td>$${costoFijoPorUnidad > 0 && capacidad > 0 ? (fijos.depreciacion / capacidad).toFixed(2) : '0.00'}</td>`;
        tbody.appendChild(trDepreciacion);

        const trFijos = document.createElement('tr');
        trFijos.innerHTML = `<td>Costos fijos prorrateados (${Math.floor(capacidad)} unds)</td>
                             <td>$${(costoFijoPorUnidad * capacidad).toFixed(2)}</td>
                             <td>$${costoFijoPorUnidad.toFixed(2)}</td>`;
        tbody.appendChild(trFijos);

        const trTotal = document.createElement('tr');
        trTotal.className = 'total-row';
        trTotal.innerHTML = `<td><strong>TOTAL POR UNIDAD</strong></td>
                             <td><strong>$${(costoTotalFinal * capacidad).toFixed(2)}</strong></td>
                             <td><strong>$${costoTotalFinal.toFixed(2)}</strong></td>`;
        tbody.appendChild(trTotal);
    }

    // Guardar / Cargar recetas
    window.calc_guardarReceta = function() {
        const nombre = prompt('Nombre de la receta (ej: Pan de masa madre):');
        if (!nombre) return;
        const ingredientesData = obtenerIngredientes();
        const fijos = obtenerCostosFijos();
        const tipo = container.querySelector('input[name="calc_tipoNegocio"]:checked').value;
        const receta = {
            nombre,
            tipo,
            ingredientes: ingredientesData,
            cantidadReceta: parseFloat(container.querySelector('#calc_cantidadReceta').value) || 1,
            tiempoTotal: parseFloat(container.querySelector('#calc_tiempoTotal').value) || 1,
            horasDia: parseFloat(container.querySelector('#calc_horasDia').value) || 6,
            diasMes: parseFloat(container.querySelector('#calc_diasMes').value) || 22,
            costosVariablesExtra: parseFloat(container.querySelector('#calc_costosVariablesExtra').value) || 0,
            fijos: { sueldo: fijos.sueldo, arriendo: fijos.arriendo, servicios: fijos.servicios, otros: fijos.otros },
            depreciacion: {
                valorEquipos: parseFloat(container.querySelector('#calc_valorEquipos').value) || 0,
                valorResidual: parseFloat(container.querySelector('#calc_valorResidual').value) || 0,
                vidaUtilAnios: parseFloat(container.querySelector('#calc_vidaUtilAnios').value) || 5
            },
            fecha: new Date().toISOString()
        };
        recetas[nombre] = receta;
        localStorage.setItem('recetasPrecios', JSON.stringify(recetas));
        actualizarSelectRecetas();
        alert(`✅ Receta "${nombre}" guardada.`);
    };

    window.calc_cargarReceta = function(nombre) {
        if (!nombre || !recetas[nombre]) return;
        const receta = recetas[nombre];
        containerIngredientes.innerHTML = '';
        ingredientes = [];
        receta.ingredientes.forEach(item => {
            window.calc_agregarIngrediente(item.nombre, item.cantCompra, item.unidad, item.precioCompra, item.cantUsada, item.unidadUsada || item.unidad);
        });
        container.querySelector('#calc_cantidadReceta').value = receta.cantidadReceta || 1;
        container.querySelector('#calc_tiempoTotal').value = receta.tiempoTotal || 1;
        container.querySelector('#calc_horasDia').value = receta.horasDia || 6;
        container.querySelector('#calc_diasMes').value = receta.diasMes || 22;
        container.querySelector('#calc_costosVariablesExtra').value = receta.costosVariablesExtra || 0;
        container.querySelector('#calc_sueldo').value = receta.fijos?.sueldo || 0;
        container.querySelector('#calc_arriendo').value = receta.fijos?.arriendo || 0;
        container.querySelector('#calc_servicios').value = receta.fijos?.servicios || 0;
        container.querySelector('#calc_otros').value = receta.fijos?.otros || 0;
        container.querySelector('#calc_valorEquipos').value = receta.depreciacion?.valorEquipos || 0;
        container.querySelector('#calc_valorResidual').value = receta.depreciacion?.valorResidual || 0;
        container.querySelector('#calc_vidaUtilAnios').value = receta.depreciacion?.vidaUtilAnios || 5;
        if (receta.tipo) {
            container.querySelector(`input[name="calc_tipoNegocio"][value="${receta.tipo}"]`).checked = true;
        }
        window.calc_cambiarTipo();
        window.calc_calcularValorHora();
        window.calc_actualizarTotalFijos();
        window.calc_calcularTiempoPorUnidad();
        window.calc_calcularCapacidad();
        window.calc_calcularPrecio();
        container.querySelector('#calc_recetaSelect').value = nombre;
    };

    function actualizarSelectRecetas() {
        const select = container.querySelector('#calc_recetaSelect');
        const currentVal = select.value;
        select.innerHTML = '<option value="">— Cargar receta —</option>';
        Object.keys(recetas).forEach(key => {
            const opt = document.createElement('option');
            opt.value = key;
            opt.textContent = key;
            select.appendChild(opt);
        });
        if (currentVal && recetas[currentVal]) select.value = currentVal;
    }

    // Cambiar tipo
    window.calc_cambiarTipo = function() {
        const tipo = container.querySelector('input[name="calc_tipoNegocio"]:checked').value;
        const label = container.querySelector('#calc_labelCantidad');
        const hint = container.querySelector('#calc_hintCantidad');
        const input = container.querySelector('#calc_cantidadReceta');
        const tipoHint = container.querySelector('#calc_tipoHint');
        const ingredientesTitle = container.querySelector('#calc_ingredientesTitle');
        const ingredientesHelp = container.querySelector('#calc_ingredientesHelp');
        const ingredientesExample = container.querySelector('#calc_ingredientesExample');
        const variablesTitle = container.querySelector('#calc_variablesTitle');
        const produccionTitle = container.querySelector('#calc_produccionTitle');
        const labelTiempoTotal = container.querySelector('#calc_labelTiempoTotal');
        const labelTiempoUnidad = container.querySelector('#calc_labelTiempoUnidad');
        const capacidadLabel = container.querySelector('#calc_capacidadLabel');
        const capacidadUnidad = container.querySelector('#calc_capacidadUnidad');
        const resultadosTitle = container.querySelector('#calc_resultadosTitle');
        const costoUnitarioLabel = container.querySelector('#calc_costoUnitarioLabel');
        const esServicio = tipo === 'servicio';

        if (tipo === 'servicio') {
            label.textContent = '👤 Servicios realizados por jornada';
            hint.textContent = 'Usa 1 si calculas el precio de una atención individual';
            input.value = 1;
            tipoHint.textContent = '💅 Para servicios se calcula el costo de una atención según insumos, tiempo de trabajo y gastos del negocio.';
            ingredientesTitle.textContent = 'Insumos utilizados en el servicio';
            ingredientesHelp.innerHTML = '<strong>📌 Registra los insumos del servicio</strong><ul style="margin: 6px 0 0 18px; line-height: 1.6;"><li><strong>Cant. compra:</strong> cantidad adquirida.</li><li><strong>Precio compra:</strong> cuánto pagaste.</li><li><strong>Cant. usada:</strong> cuánto utilizas en un servicio.</li></ul>';
            ingredientesExample.innerHTML = '💡 Ejemplo: compras un tinte por <strong>$12</strong> y utilizas una parte en cada servicio.';
            variablesTitle.textContent = 'Otros costos variables por servicio';
            produccionTitle.textContent = 'Atención y tiempo del servicio';
            labelTiempoTotal.textContent = '⏱️ Tiempo total de atención (minutos)';
            labelTiempoUnidad.textContent = '⏱️ Tiempo por servicio (calculado)';
            capacidadLabel.textContent = 'Capacidad mensual';
            capacidadUnidad.textContent = 'servicios';
            resultadosTitle.textContent = 'Precios y proyecciones del servicio';
            costoUnitarioLabel.textContent = '💰 Costo total por servicio';
        } else {
            label.textContent = '📦 ¿Cuántas unidades produce una receta?';
            hint.textContent = 'Ej: 30 panes';
            input.value = 30;
            tipoHint.textContent = '🍞 Para productos una receta produce varias unidades. Registra los ingredientes usados en toda la receta.';
            ingredientesTitle.textContent = 'Ingredientes / Insumos';
            ingredientesHelp.innerHTML = '<strong>📌 ¿Cómo llenar los campos?</strong><ul style="margin: 6px 0 0 18px; line-height: 1.6;"><li><strong>Cant. compra:</strong> lo que compras.</li><li><strong>Unidad:</strong> kg, g, litros, unidades, etc.</li><li><strong>Precio compra:</strong> lo que pagas por esa cantidad.</li><li><strong>Cant. usada:</strong> lo que usas en una receta completa.</li></ul>';
            ingredientesExample.innerHTML = '💡 Ejemplo: compras <strong>50 kg</strong> de harina a <strong>$38</strong> y usas <strong>0.550 kg</strong> por receta.';
            variablesTitle.textContent = 'Otros costos variables por unidad';
            produccionTitle.textContent = 'Producción y Tiempo';
            labelTiempoTotal.textContent = '⏱️ Tiempo total de elaboración (minutos)';
            labelTiempoUnidad.textContent = '⏱️ Tiempo por unidad (calculado)';
            capacidadLabel.textContent = 'Capacidad mensual';
            capacidadUnidad.textContent = 'unidades';
            resultadosTitle.textContent = 'Precios y Proyecciones';
            costoUnitarioLabel.textContent = '💰 Costo total por unidad';
        }
        containerIngredientes.querySelectorAll('.ingredient-row').forEach(actualizarTextoIngrediente);
        window.calc_calcularTiempoPorUnidad();
        window.calc_calcularCapacidad();
        window.calc_calcularValorHora();
        window.calc_calcularPrecio();
    };

    // ========== EVENT LISTENERS ==========
    const camposDinamicos = ['calc_sueldo', 'calc_horasDia', 'calc_diasMes', 'calc_arriendo', 'calc_servicios', 'calc_otros', 'calc_valorEquipos', 'calc_valorResidual', 'calc_vidaUtilAnios', 'calc_cantidadReceta', 'calc_tiempoTotal', 'calc_costosVariablesExtra'];
    camposDinamicos.forEach(id => {
        const el = container.querySelector('#' + id);
        if (el) {
            el.addEventListener('change', () => {
                window.calc_calcularValorHora();
                window.calc_actualizarTotalFijos();
                window.calc_calcularTiempoPorUnidad();
                window.calc_calcularCapacidad();
                window.calc_calcularPrecio();
            });
            el.addEventListener('input', () => {
                window.calc_calcularValorHora();
                window.calc_actualizarTotalFijos();
                window.calc_calcularTiempoPorUnidad();
                window.calc_calcularCapacidad();
                window.calc_calcularPrecio();
            });
        }
    });

    // Radio buttons
    container.querySelectorAll('input[name="calc_tipoNegocio"]').forEach(el => {
        el.addEventListener('change', window.calc_cambiarTipo);
    });

    // Inicializar con ingredientes de ejemplo
    window.calc_agregarIngrediente('Harina', 50, 'kg', 38, 0.550);
    window.calc_agregarIngrediente('Mantequilla', 10, 'kg', 45, 0.200);
    window.calc_agregarIngrediente('Huevos', 30, 'unidades', 12, 4);

    actualizarSelectRecetas();
    const keys = Object.keys(recetas);
    if (keys.length > 0) {
        container.querySelector('#calc_recetaSelect').value = keys[0];
        window.calc_cargarReceta(keys[0]);
    }

    // Calcular todo al inicio
    window.calc_calcularValorHora();
    window.calc_actualizarTotalFijos();
    window.calc_calcularTiempoPorUnidad();
    window.calc_calcularCapacidad();
    window.calc_calcularPrecio();

    console.log('✅ Calculadora de Precios inicializada en', containerId);
}