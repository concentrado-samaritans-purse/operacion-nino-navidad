const COORDINADORES_ZONAS = {
    david: [
        'san andres',
        'carlos a carrillo',
        'carrillo',
        'sayula',
        'cosamaloapan',
        'cd aleman',
        'ciudad aleman'
    ],
    israel: [
        'tezonapa',
        'orizaba',
        'xalapa',
        'manlio',
        'medellin',
        'coatepec'
    ]
};

const CATEGORIAS_LOG = [
    { key: 'ninas_2_4', label: '👧 Niñas 2-4', genero: 'nina', rango: '2-4' },
    { key: 'ninos_2_4', label: '👦 Niños 2-4', genero: 'nino', rango: '2-4' },
    { key: 'ninas_5_9', label: '👧 Niñas 5-9', genero: 'nina', rango: '5-9' },
    { key: 'ninos_5_9', label: '👦 Niños 5-9', genero: 'nino', rango: '5-9' },
    { key: 'ninas_10_14', label: '👧 Niñas 10-14', genero: 'nina', rango: '10-14' },
    { key: 'ninos_10_14', label: '👦 Niños 10-14', genero: 'nino', rango: '10-14' }
];

let coordinadorActivo = 'general';
let logIglesias = [];
let iglesiaLlegadaId = null;
let iglesiaQRActual = null;
let datosQRActual = null;
let balanceoCalculado = new Map();
let filasExpandidas = new Set();
let buscarDebounceTimer = null;

function safeText(v) {
    if (v === null || v === undefined) return '';
    if (typeof sanitizarTexto === 'function') {
        try { return sanitizarTexto(String(v)); } catch (_) {}
    }
    return String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function safeNorm(v) {
    if (typeof normalizarBusqueda === 'function') {
        try { return normalizarBusqueda(String(v || '')); } catch (_) {}
    }
    return String(v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const iglesiaIdParam = params.get('iglesiaId');
    if (iglesiaIdParam) {
        await renderVistaPublicaQR(iglesiaIdParam);
    }
});

function normalizarZona(texto) {
    return safeNorm(texto).replace(/\./g, '').replace(/\s+/g, ' ');
}

function nombreZonaPorId(zonaId) {
    const z = (typeof ZONAS_CATALOGO !== 'undefined')
        ? ZONAS_CATALOGO.find(item => Number(item.id) === Number(zonaId))
        : null;
    return z ? z.nombre : `Zona ${zonaId}`;
}

function zonaPerteneceACoordinador(zonaId, coordinador = coordinadorActivo) {
    if (coordinador === 'general') return true;
    const permitidas = COORDINADORES_ZONAS[coordinador] || [];
    const nombreNorm = normalizarZona(nombreZonaPorId(zonaId));
    return permitidas.some(z => nombreNorm === z || nombreNorm.includes(z));
}

function poblarFiltroZonasCoordinador() {
    const selZona = document.getElementById('log-filtro-zona');
    if (!selZona || typeof ZONAS_CATALOGO === 'undefined') return;

    const zonasDisponibles = ZONAS_CATALOGO.filter(z => zonaPerteneceACoordinador(z.id, coordinadorActivo));
    selZona.innerHTML =
        '<option value="todas">-- Todas mis zonas --</option>' +
        zonasDisponibles.map(z => `<option value="${z.id}">${safeText(z.nombre)}</option>`).join('');
}

function validarPasswordCoordinador(coordinador, pass) {
    if (!pass) return false;
    if (typeof MASTER_ADMIN_PASS !== 'undefined' && pass === MASTER_ADMIN_PASS) return true;

    const customPasses = (typeof COORDINADORES_PASS !== 'undefined') ? COORDINADORES_PASS : {};
    if (coordinador !== 'general' && customPasses[coordinador] && pass === customPasses[coordinador]) {
        return true;
    }

    const passesZonas = (typeof ZONAS_CATALOGO !== 'undefined') ? ZONAS_CATALOGO.map(z => z.pass) : [];
    return passesZonas.includes(pass);
}

function renderSkeletonTablaLogistica(filas = 5) {
    const tbody = document.getElementById('log-tbody');
    if (!tbody) return;
    tbody.innerHTML = Array.from({ length: filas }).map(() => `
        <tr>
            <td><div class="skeleton-shimmer" style="height:16px;width:24px;"></div></td>
            <td><div class="skeleton-shimmer skeleton-line md"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:22px;width:44px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:24px;width:72px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:24px;width:92px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:28px;width:72px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:30px;width:155px;"></div></td>
        </tr>
    `).join('');
}

function actualizarBotonLimpiarLog() {
    const input = document.getElementById('log-buscar');
    const btn = document.getElementById('btn-limpiar-log-buscar');
    if (!input || !btn) return;
    btn.classList.toggle('d-none', input.value.trim() === '');
}

function limpiarBusquedaLogistica() {
    const input = document.getElementById('log-buscar');
    if (input) input.value = '';
    actualizarBotonLimpiarLog();
    renderTablaLogistica();
}

function onBuscarLogisticaInput() {
    actualizarBotonLimpiarLog();
    clearTimeout(buscarDebounceTimer);
    buscarDebounceTimer = setTimeout(() => {
        renderTablaLogistica();
    }, 120);
}

async function loginLogistica() {
    const coordinador = document.getElementById('log-coordinador').value;
    const pass = document.getElementById('log-pass').value.trim();
    const btn = document.getElementById('btn-log-login');

    if (!validarPasswordCoordinador(coordinador, pass)) {
        alert('Contraseña incorrecta.');
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span> Abriendo...`;
    }

    try {
        coordinadorActivo = coordinador;
        poblarFiltroZonasCoordinador();

        document.getElementById('log-login').classList.add('d-none');
        document.getElementById('log-panel').classList.remove('d-none');
        actualizarEtiquetaAlcance();
        renderSkeletonTablaLogistica(5);
        await cargarDatosLogistica();
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="bi bi-truck me-1"></i> Abrir Control de Entrega`;
        }
    }
}

function actualizarEtiquetaAlcance() {
    const zonaFiltro = document.getElementById('log-filtro-zona')?.value || 'todas';
    const coordLabel = coordinadorActivo === 'david'
        ? 'David'
        : coordinadorActivo === 'israel'
            ? 'Israel'
            : 'General (Todas las zonas)';

    const zonaLabel = zonaFiltro === 'todas'
        ? 'Todas sus zonas asignadas'
        : nombreZonaPorId(zonaFiltro);

    document.getElementById('log-alcance-activo').textContent =
        `Coordinador: ${coordLabel} · Alcance: ${zonaLabel}`;
}

function normalizarGenero(genero) {
    const g = safeNorm(genero);
    if (g.startsWith('nin') && g.endsWith('a')) return 'nina';
    if (g.startsWith('nin') && g.endsWith('o')) return 'nino';
    return g;
}

function normalizarRango(rango) {
    return String(rango || '').replace(/\s+/g, '').trim();
}

function desglosarNinos(ninos = []) {
    const d = {
        ninas_2_4: 0, ninos_2_4: 0,
        ninas_5_9: 0, ninos_5_9: 0,
        ninas_10_14: 0, ninos_10_14: 0,
        total: 0
    };
    if (!Array.isArray(ninos)) return d;

    for (let i = 0; i < ninos.length; i++) {
        const n = ninos[i];
        if (!n) continue;
        const g = normalizarGenero(n.genero);
        const r = normalizarRango(n.rango_edad);
        if (g === 'nina' && r === '2-4') d.ninas_2_4++;
        else if (g === 'nino' && r === '2-4') d.ninos_2_4++;
        else if (g === 'nina' && r === '5-9') d.ninas_5_9++;
        else if (g === 'nino' && r === '5-9') d.ninos_5_9++;
        else if (g === 'nina' && r === '10-14') d.ninas_10_14++;
        else if (g === 'nino' && r === '10-14') d.ninos_10_14++;
    }
    d.total = d.ninas_2_4 + d.ninos_2_4 + d.ninas_5_9 + d.ninos_5_9 + d.ninas_10_14 + d.ninos_10_14;
    return d;
}

async function cargarDatosLogistica() {
    renderSkeletonTablaLogistica(5);
    try {
        const { data, error } = await _supabase
            .from('iglesias')
            .select('*, ninos(genero, rango_edad)')
            .order('nombre_iglesia', { ascending: true });

        if (error) throw error;

        const filtradasCoord = (data || []).filter(ig => zonaPerteneceACoordinador(ig.zona_id, coordinadorActivo));

        logIglesias = filtradasCoord.map(ig => ({
            ...ig,
            _desglose: desglosarNinos(ig.ninos || [])
        }));

        sincronizarBalanceoDesdeBD();
        renderKPIs();
        renderTablaLogistica();
    } catch (err) {
        console.error('Error cargarDatosLogistica:', err);
        const tbody = document.getElementById('log-tbody');
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">Error al cargar: ${safeText(err.message || err)}</td></tr>`;
        }
    }
}

function sincronizarBalanceoDesdeBD() {
    balanceoCalculado.clear();
    logIglesias.forEach(ig => {
        const dPedido = ig._desglose;
        const pedido = dPedido.total;
        if (typeof ig.cajas_balanceadas === 'number' && ig.cajas_balanceadas !== null) {
            balanceoCalculado.set(ig.id, {
                pedido,
                balanceado: ig.cajas_balanceadas,
                delta: ig.cajas_balanceadas - pedido,
                desglosePedido: dPedido,
                desgloseBalanceado: ig.balanceo_detalle || null
            });
        }
    });
}

function obtenerIglesiasFiltradas() {
    const q = safeNorm(document.getElementById('log-buscar')?.value || '');
    const zonaFiltro = document.getElementById('log-filtro-zona')?.value || 'todas';
    const estado = document.getElementById('log-filtro-estado')?.value || 'todos';

    return logIglesias.filter(ig => {
        if (zonaFiltro !== 'todas' && Number(ig.zona_id) !== Number(zonaFiltro)) return false;

        if (q) {
            const matchTexto =
                safeNorm(ig.nombre_iglesia).includes(q) ||
                safeNorm(ig.nombre_pastor).includes(q) ||
                safeNorm(nombreZonaPorId(ig.zona_id)).includes(q);
            if (!matchTexto) return false;
        }

        if (estado === 'confirmadas') return !!ig.llegada_confirmada;
        if (estado === 'pendientes') return !ig.llegada_confirmada;
        return true;
    });
}

function onCambioFiltroZona() {
    actualizarEtiquetaAlcance();
    renderTablaLogistica();
}

function leerConteosCamionPorGrupo() {
    const valores = {};
    let totalCamion = 0;
    let algunoCapturado = false;

    for (const cat of CATEGORIAS_LOG) {
        const el = document.getElementById(`camion-${cat.key}`);
        const raw = el ? el.value.trim() : '';
        if (raw !== '') algunoCapturado = true;
        const num = Math.max(0, parseInt(raw, 10) || 0);
        valores[cat.key] = num;
        totalCamion += num;
    }

    return { valores, totalCamion, algunoCapturado };
}

function actualizarTotalCamionPreview() {
    const { totalCamion } = leerConteosCamionPorGrupo();
    const preview = document.getElementById('camion-total-preview');
    if (preview) preview.textContent = String(totalCamion);
}

function repartirGrupoProporcional(objetivo, key, totalCamionGrupo) {
    const items = objetivo.map(ig => ({ id: ig.id, peso: ig._desglose[key] || 0 }));
    const totalPedido = items.reduce((acc, x) => acc + x.peso, 0);
    if (totalPedido === 0) return new Map(items.map(x => [x.id, 0]));

    const cuotas = items.map(x => {
        const exacto = (x.peso / totalPedido) * totalCamionGrupo;
        const base = Math.floor(exacto);
        return { id: x.id, peso: x.peso, base, resto: exacto - base };
    });

    let restante = totalCamionGrupo - cuotas.reduce((acc, x) => acc + x.base, 0);
    const ordenados = [...cuotas].sort((a, b) =>
        b.resto !== a.resto ? b.resto - a.resto : b.peso - a.peso
    );

    for (let i = 0; i < ordenados.length && restante > 0; i++) {
        ordenados[i].base += 1;
        restante -= 1;
    }

    return new Map(cuotas.map(x => [x.id, x.base]));
}

function aplicarBalanceoCamion() {
    const objetivo = obtenerIglesiasFiltradas();
    if (objetivo.length === 0) {
        alert('No hay iglesias en el filtro actual para balancear.');
        return;
    }

    const { valores, totalCamion, algunoCapturado } = leerConteosCamionPorGrupo();
    if (!algunoCapturado) {
        alert('Captura al menos un total de cajas del camión por sexo y edad.');
        return;
    }

    const mapas = {};
    const totalesPedidosGrupo = {};
    for (const cat of CATEGORIAS_LOG) {
        mapas[cat.key] = repartirGrupoProporcional(objetivo, cat.key, valores[cat.key]);
        totalesPedidosGrupo[cat.key] = objetivo.reduce((acc, ig) => acc + (ig._desglose[cat.key] || 0), 0);
    }

    let totalPedidoGeneral = 0;
    objetivo.forEach(ig => {
        const dPed = ig._desglose;
        totalPedidoGeneral += dPed.total;

        const dBal = {
            ninas_2_4: mapas.ninas_2_4.get(ig.id) || 0,
            ninos_2_4: mapas.ninos_2_4.get(ig.id) || 0,
            ninas_5_9: mapas.ninas_5_9.get(ig.id) || 0,
            ninos_5_9: mapas.ninos_5_9.get(ig.id) || 0,
            ninas_10_14: mapas.ninas_10_14.get(ig.id) || 0,
            ninos_10_14: mapas.ninos_10_14.get(ig.id) || 0
        };
        dBal.total = dBal.ninas_2_4 + dBal.ninos_2_4 + dBal.ninas_5_9 + dBal.ninos_5_9 + dBal.ninas_10_14 + dBal.ninos_10_14;

        balanceoCalculado.set(ig.id, {
            pedido: dPed.total,
            balanceado: dBal.total,
            delta: dBal.total - dPed.total,
            desglosePedido: dPed,
            desgloseBalanceado: dBal
        });
    });

    const diff = totalCamion - totalPedidoGeneral;
    const estadoDiff = diff === 0 ? 'Exacto (0)' : diff < 0 ? `Faltan ${Math.abs(diff)}` : `Sobran ${diff}`;

    document.getElementById('log-resumen-balanceo').innerHTML = `
        <div><strong>Iglesias:</strong> ${objetivo.length} | <strong>Pedido total:</strong> ${totalPedidoGeneral} | <strong>Camión total:</strong> <strong id="camion-total-preview">${totalCamion}</strong> | <strong>Diferencia:</strong> ${estadoDiff}</div>
        <div class="mt-1 text-muted">
            👧 2-4: <b>${valores.ninas_2_4}</b>/${totalesPedidosGrupo.ninas_2_4} ·
            👦 2-4: <b>${valores.ninos_2_4}</b>/${totalesPedidosGrupo.ninos_2_4} ·
            👧 5-9: <b>${valores.ninas_5_9}</b>/${totalesPedidosGrupo.ninas_5_9} ·
            👦 5-9: <b>${valores.ninos_5_9}</b>/${totalesPedidosGrupo.ninos_5_9} ·
            👧 10-14: <b>${valores.ninas_10_14}</b>/${totalesPedidosGrupo.ninas_10_14} ·
            👦 10-14: <b>${valores.ninos_10_14}</b>/${totalesPedidosGrupo.ninos_10_14}
        </div>
    `;

    renderTablaLogistica();
}

async function guardarBalanceoEnBD() {
    const objetivo = obtenerIglesiasFiltradas();
    const registros = objetivo
        .filter(ig => balanceoCalculado.has(ig.id))
        .map(ig => ({ id: ig.id, ...balanceoCalculado.get(ig.id) }));

    if (registros.length === 0) {
        alert('Primero calcula un balanceo.');
        return;
    }

    try {
        for (const r of registros) {
            const payload = { cajas_balanceadas: r.balanceado };
            if (r.desgloseBalanceado) {
                payload.balanceo_detalle = r.desgloseBalanceado;
            }

            let { error } = await _supabase
                .from('iglesias')
                .update(payload)
                .eq('id', r.id);

            if (error && /balanceo_detalle/i.test(error.message || '')) {
                ({ error } = await _supabase
                    .from('iglesias')
                    .update({ cajas_balanceadas: r.balanceado })
                    .eq('id', r.id));
            }
            if (error) throw error;
        }
        alert('Balanceo guardado en Supabase.');
        await cargarDatosLogistica();
    } catch (err) {
        alert('Error al guardar balanceo: ' + err.message);
    }
}

async function borrarBalanceoAnterior() {
    const objetivo = obtenerIglesiasFiltradas();
    if (objetivo.length === 0) return;

    const zonaFiltro = document.getElementById('log-filtro-zona').value;
    const alcance = zonaFiltro === 'todas'
        ? `las zonas de ${coordinadorActivo.toUpperCase()}`
        : `la zona ${nombreZonaPorId(zonaFiltro)}`;

    if (!confirm(`¿Eliminar el balanceo guardado en la base de datos para ${alcance}?`)) return;

    try {
        const ids = objetivo.map(ig => ig.id);
        let { error } = await _supabase
            .from('iglesias')
            .update({ cajas_balanceadas: null, balanceo_detalle: null })
            .in('id', ids);

        if (error && /balanceo_detalle/i.test(error.message || '')) {
            ({ error } = await _supabase
                .from('iglesias')
                .update({ cajas_balanceadas: null })
                .in('id', ids));
        }
        if (error) throw error;

        ids.forEach(id => balanceoCalculado.delete(id));
        CATEGORIAS_LOG.forEach(cat => {
            const el = document.getElementById(`camion-${cat.key}`);
            if (el) el.value = '';
        });
        await cargarDatosLogistica();
    } catch (err) {
        alert('Error al eliminar balanceo: ' + err.message);
    }
}

async function quitarConfirmacion(id) {
    const ig = logIglesias.find(x => x.id === id);
    if (!ig || !confirm(`¿Quitar el estado de Confirmada a "${ig.nombre_iglesia}"?`)) return;

    const { error } = await _supabase
        .from('iglesias')
        .update({ llegada_confirmada: false, fecha_llegada: null })
        .eq('id', id);

    if (error) return alert('Error al quitar confirmación: ' + error.message);
    await cargarDatosLogistica();
}

function renderKPIs() {
    const base = logIglesias;
    const esperadas = base.length;
    const confirmadas = base.filter(i => i.llegada_confirmada).length;
    const pendientes = esperadas - confirmadas;
    const cajitasAprox = base.reduce((acc, i) => acc + (i._desglose?.total || 0), 0);
    const cajasConfirmadas = base
        .filter(i => i.llegada_confirmada)
        .reduce((acc, i) => acc + (i.cajas_balanceadas ?? (i._desglose?.total || 0)), 0);

    const etiqueta = coordinadorActivo === 'david'
        ? 'David · General'
        : coordinadorActivo === 'israel'
            ? 'Israel · General'
            : 'Todas las zonas';

    document.getElementById('log-kpis').innerHTML = `
        <div class="col-6 col-lg"><div class="card bg-primary text-white p-3 rounded-4 h-100"><div class="d-flex justify-content-between align-items-center mb-1"><h6 class="mb-0">Esperadas</h6><small class="opacity-75">${etiqueta}</small></div><p class="h3 fw-bold mb-0">${esperadas}</p></div></div>
        <div class="col-6 col-lg"><div class="card bg-success text-white p-3 rounded-4 h-100"><div class="d-flex justify-content-between align-items-center mb-1"><h6 class="mb-0">Confirmadas</h6><small class="opacity-75">${etiqueta}</small></div><p class="h3 fw-bold mb-0">${confirmadas}</p></div></div>
        <div class="col-6 col-lg"><div class="card bg-danger text-white p-3 rounded-4 h-100"><div class="d-flex justify-content-between align-items-center mb-1"><h6 class="mb-0">Pendientes</h6><small class="opacity-75">${etiqueta}</small></div><p class="h3 fw-bold mb-0">${pendientes}</p></div></div>
        <div class="col-6 col-lg"><div class="card bg-info text-dark p-3 rounded-4 h-100"><div class="d-flex justify-content-between align-items-center mb-1"><h6 class="mb-0">Cajitas Aprox.</h6><small class="opacity-75">${etiqueta}</small></div><p class="h3 fw-bold mb-0">${cajitasAprox}</p></div></div>
        <div class="col-12 col-lg"><div class="card bg-warning text-dark p-3 rounded-4 h-100"><div class="d-flex justify-content-between align-items-center mb-1"><h6 class="mb-0">Cajas Confirmadas</h6><small class="opacity-75">${etiqueta}</small></div><p class="h3 fw-bold mb-0">${cajasConfirmadas}</p></div></div>
    `;
}

function toggleDesgloseIglesia(event, id) {
    if (event && event.target.closest('button, a, input, select')) return;

    const mainRow = document.querySelector(`tr[data-iglesia-row="${id}"]`);
    const detailRow = document.querySelector(`tr[data-iglesia-detail="${id}"]`);

    if (filasExpandidas.has(id)) {
        filasExpandidas.delete(id);
        mainRow?.classList.remove('is-expanded');
        detailRow?.classList.remove('is-open');
    } else {
        filasExpandidas.add(id);
        mainRow?.classList.add('is-expanded');
        detailRow?.classList.add('is-open');
    }
}

function alternarTodosDesgloses() {
    const filtradas = obtenerIglesiasFiltradas();
    if (filtradas.length === 0) return;

    const todosAbiertos = filtradas.every(ig => filasExpandidas.has(ig.id));
    if (todosAbiertos) filtradas.forEach(ig => filasExpandidas.delete(ig.id));
    else filtradas.forEach(ig => filasExpandidas.add(ig.id));
    renderTablaLogistica();
}

function formatearDelta(delta) {
    if (delta === 0) return '<span class="text-muted fw-semibold">0</span>';
    if (delta < 0) return `<span class="text-danger fw-bold">${delta}</span>`;
    return `<span class="text-success fw-bold">+${delta}</span>`;
}

function renderPanelDesgloseHTML(ig, dPed, calc, bal, delta) {
    const tieneBalanceoDetallado = !!calc?.desgloseBalanceado;
    const dBal = calc?.desgloseBalanceado || null;
    const pedidoTotal = dPed?.total ?? 0;

    const reduccionTotal = bal - pedidoTotal;
    const resumenTexto = reduccionTotal < 0
        ? `Reducción total de <strong>${Math.abs(reduccionTotal)}</strong> cajas respecto al pedido original.`
        : reduccionTotal > 0
            ? `Incremento total de <strong>+${reduccionTotal}</strong> cajas respecto al pedido original.`
            : `Sin cambios respecto al pedido original (<strong>0</strong> cajas de diferencia).`;

    const filasGrupo = CATEGORIAS_LOG.map(cat => {
        const pedVal = dPed[cat.key] || 0;
        const balVal = tieneBalanceoDetallado ? (dBal[cat.key] || 0) : pedVal;
        const diffVal = balVal - pedVal;

        return `
            <tr>
                <td class="fw-semibold">${cat.label}</td>
                <td class="text-center">${pedVal}</td>
                <td class="text-center fw-bold text-success">${tieneBalanceoDetallado ? balVal : `${balVal} <span class="text-muted fw-normal">(sin balancear)</span>`}</td>
                <td class="text-center">${tieneBalanceoDetallado ? formatearDelta(diffVal) : '<span class="text-muted">—</span>'}</td>
            </tr>
        `;
    }).join('');

    return `
        <div class="p-3 bg-light rounded-3 border my-1">
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <div>
                    <span class="badge bg-success me-1">Especificación personalizada</span>
                    <strong class="text-dark">${safeText(ig.nombre_iglesia)}</strong>
                    <span class="text-muted small ms-2">Pastor: ${safeText(ig.nombre_pastor || '')}</span>
                </div>
                <div class="small">${resumenTexto}</div>
            </div>
            <div class="table-responsive">
                <table class="table table-sm table-bordered bg-white mb-0 align-middle">
                    <thead class="table-light">
                        <tr>
                            <th>Grupo (Sexo y Edad)</th>
                            <th class="text-center">Pedido</th>
                            <th class="text-center">Balanceado</th>
                            <th class="text-center">Diferencia / Reducción</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filasGrupo}
                        <tr class="table-secondary fw-bold">
                            <td>TOTAL GENERAL</td>
                            <td class="text-center">${pedidoTotal}</td>
                            <td class="text-center text-success">${bal}</td>
                            <td class="text-center">${formatearDelta(delta)}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderTablaLogistica() {
    const tbody = document.getElementById('log-tbody');
    if (!tbody) return;

    try {
        const filtradas = obtenerIglesiasFiltradas();
        if (filtradas.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No se encontraron iglesias con ese criterio.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtradas.map((ig, idx) => {
            const dPed = ig._desglose || desglosarNinos(ig.ninos || []);
            const pedido = dPed.total;
            const calc = balanceoCalculado.get(ig.id);
            const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
            const delta = calc ? calc.delta : (ig.cajas_balanceadas != null ? ig.cajas_balanceadas - pedido : 0);
            const estaAbierta = filasExpandidas.has(ig.id);

            const badgeDelta = delta === 0
                ? `<span class="badge bg-secondary">0</span>`
                : delta < 0
                    ? `<span class="badge bg-danger">${delta}</span>`
                    : `<span class="badge bg-info text-dark">+${delta}</span>`;

            const estadoHtml = ig.llegada_confirmada
                ? `<span class="badge bg-success">Confirmada</span><div class="small text-muted">${safeText((ig.fecha_llegada || '').replace('T', ' ').slice(0, 16))}</div>`
                : `<span class="badge bg-secondary">Pendiente</span>`;

            const evidenciaHtml = ig.evidencia_url
                ? `<a href="${safeText(ig.evidencia_url)}" target="_blank" class="btn btn-sm btn-outline-success btn-animated">Ver foto</a>`
                : `<span class="text-muted small">Sin foto</span>`;

            const botonEstado = ig.llegada_confirmada
                ? `<button onclick="quitarConfirmacion(${ig.id})" class="btn btn-sm btn-outline-danger btn-animated me-1">Quitar</button>`
                : `<button onclick="abrirModalLlegada(${ig.id})" class="btn btn-sm btn-success btn-animated me-1">Check-in</button>`;

            return `
                <tr data-iglesia-row="${ig.id}" class="fila-iglesia-clickable ${estaAbierta ? 'is-expanded' : ''}" onclick="toggleDesgloseIglesia(event, ${ig.id})">
                    <td>${idx + 1}</td>
                    <td>
                        <strong>${safeText(ig.nombre_iglesia)}</strong>
                        <span class="badge bg-dark ms-1">${safeText(nombreZonaPorId(ig.zona_id))}</span>
                        <div class="small text-muted">${safeText(ig.nombre_pastor)} · ${safeText(ig.telefono || '')}</div>
                    </td>
                    <td class="text-center fw-bold">${pedido}</td>
                    <td class="text-center fw-bold">${bal} ${badgeDelta}</td>
                    <td class="text-center">${estadoHtml}</td>
                    <td class="text-center">${evidenciaHtml}</td>
                    <td class="text-center text-nowrap">
                        <button onclick="toggleDesgloseIglesia(event, ${ig.id})" class="btn btn-sm btn-outline-primary btn-animated me-1">
                            <i class="bi bi-chevron-${estaAbierta ? 'up' : 'down'}"></i> Detalle
                        </button>
                        ${botonEstado}
                        <button onclick="abrirModalQR(${ig.id})" class="btn btn-sm btn-dark btn-animated">QR</button>
                    </td>
                </tr>
                <tr data-iglesia-detail="${ig.id}" class="detalle-balanceo-row ${estaAbierta ? 'is-open' : ''}">
                    <td colspan="7" class="p-0 border-0">
                        <div class="detalle-balanceo-wrapper">
                            <div class="detalle-balanceo-inner">
                                ${renderPanelDesgloseHTML(ig, dPed, calc, bal, delta)}
                            </div>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        console.error('Error renderTablaLogistica:', err);
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">Error al pintar la tabla: ${safeText(err.message || err)}</td></tr>`;
    }
}

function abrirModalLlegada(id) {
    const ig = logIglesias.find(x => x.id === id);
    if (!ig) return;
    iglesiaLlegadaId = id;
    document.getElementById('llegada-nombre-iglesia').textContent = ig.nombre_iglesia;
    document.getElementById('llegada-fecha').value = new Date().toISOString().slice(0, 16);
    document.getElementById('llegada-foto').value = '';
    new bootstrap.Modal(document.getElementById('modalLlegada')).show();
}

async function guardarConfirmacionLlegada() {
    const ig = logIglesias.find(x => x.id === iglesiaLlegadaId);
    if (!ig) return;

    const btn = document.getElementById('btn-guardar-llegada');
    btn.disabled = true;

    try {
        const fechaLlegada = document.getElementById('llegada-fecha').value || new Date().toISOString();
        const file = document.getElementById('llegada-foto').files[0];
        let evidenciaUrl = ig.evidencia_url || null;

        if (file) {
            const ext = file.name.split('.').pop() || 'jpg';
            const path = `zona_${ig.zona_id}/iglesia_${ig.id}_${Date.now()}.${ext}`;
            const { error: upErr } = await _supabase.storage
                .from('evidencias-entrega')
                .upload(path, file, { upsert: true });

            if (!upErr) {
                const { data: pub } = _supabase.storage.from('evidencias-entrega').getPublicUrl(path);
                evidenciaUrl = pub.publicUrl;
            }
        }

        const { error } = await _supabase
            .from('iglesias')
            .update({
                llegada_confirmada: true,
                fecha_llegada: fechaLlegada,
                evidencia_url: evidenciaUrl
            })
            .eq('id', ig.id);

        if (error) throw error;

        bootstrap.Modal.getInstance(document.getElementById('modalLlegada')).hide();
        await cargarDatosLogistica();
    } catch (err) {
        alert('Error al confirmar llegada: ' + err.message);
    } finally {
        btn.disabled = false;
    }
}

function construirUrlQR(iglesiaId) {
    const base = window.location.origin + window.location.pathname;
    return `${base}?iglesiaId=${encodeURIComponent(iglesiaId)}`;
}

async function generarTarjetaQRCanvas(ig, pedido, bal, urlQR) {
    const tempDiv = document.createElement('div');
    new QRCode(tempDiv, { text: urlQR, width: 260, height: 260 });
    await new Promise(resolve => setTimeout(resolve, 120));
    const qrImg = tempDiv.querySelector('img');
    const qrCanvasSource = tempDiv.querySelector('canvas');

    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 780;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#198754';
    ctx.fillRect(0, 0, canvas.width, 95);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText("Pase QR - Samaritan's Purse", canvas.width / 2, 58);

    ctx.fillStyle = '#212529';
    ctx.font = 'bold 24px Segoe UI, sans-serif';
    ctx.fillText(ig.nombre_iglesia || '', canvas.width / 2, 145);

    ctx.font = '20px Segoe UI, sans-serif';
    ctx.fillText(`Pastor: ${ig.nombre_pastor || ''}`, canvas.width / 2, 185);
    ctx.fillText(`Zona: ${nombreZonaPorId(ig.zona_id)}`, canvas.width / 2, 220);
    ctx.fillText(`Pedido: ${pedido} cajas  |  Balanceo: ${bal} cajas`, canvas.width / 2, 260);

    if (qrCanvasSource) ctx.drawImage(qrCanvasSource, 170, 300, 260, 260);
    else if (qrImg && qrImg.complete) ctx.drawImage(qrImg, 170, 300, 260, 260);

    ctx.fillStyle = '#495057';
    ctx.font = '18px Segoe UI, sans-serif';
    ctx.fillText('Escanee este código al llegar por sus cajas', canvas.width / 2, 620);

    return canvas;
}

async function descargarImagenQRActual() {
    if (!iglesiaQRActual) return;
    const { ig, pedido, bal, urlQR } = iglesiaQRActual;
    const canvas = await generarTarjetaQRCanvas(ig, pedido, bal, urlQR);
    const link = document.createElement('a');
    link.download = `QR_${(ig.nombre_iglesia || 'iglesia').replace(/\s+/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
}

async function copiarImagenQRAlPortapapeles(canvas) {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') return false;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
    } catch (_) {
        return false;
    }
}

function abrirModalQR(id) {
    const ig = logIglesias.find(x => x.id === id);
    if (!ig) return;

    const dPed = ig._desglose || desglosarNinos(ig.ninos || []);
    const pedido = dPed.total;
    const calc = balanceoCalculado.get(ig.id);
    const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
    const urlQR = construirUrlQR(ig.id);
    iglesiaQRActual = { ig, pedido, bal, urlQR };

    const body = document.getElementById('qr-modal-body');
    body.innerHTML = `
        <p class="mb-1"><strong>Iglesia:</strong> ${safeText(ig.nombre_iglesia)}</p>
        <p class="mb-1"><strong>Zona:</strong> ${safeText(nombreZonaPorId(ig.zona_id))}</p>
        <p class="mb-1"><strong>Pastor:</strong> ${safeText(ig.nombre_pastor)}</p>
        <p class="mb-1"><strong>Concentrado pedido:</strong> ${pedido} cajas</p>
        <p class="mb-3"><strong>Nuevo balanceo:</strong> <span class="badge bg-success fs-6">${bal} cajas</span></p>
        <div id="qr-canvas" class="d-flex justify-content-center my-3"></div>
    `;

    new QRCode(document.getElementById('qr-canvas'), { text: urlQR, width: 210, height: 210 });

    const mensajeTexto =
        `¡Dios le bendiga Pastor ${ig.nombre_pastor}!\n` +
        `Pase QR de entrega - ${ig.nombre_iglesia} (${nombreZonaPorId(ig.zona_id)})\n` +
        `Concentrado: ${pedido} cajas | Balanceo actual: ${bal} cajas`;
    const msg = encodeURIComponent(mensajeTexto);
    const tel = (ig.telefono || '').replace(/\D/g, '');
    const waTel = tel.length === 10 ? '52' + tel : tel;

    document.getElementById('btn-qr-wa').onclick = async () => {
        const canvas = await generarTarjetaQRCanvas(ig, pedido, bal, urlQR);
        const copiado = await copiarImagenQRAlPortapapeles(canvas);
        if (copiado) {
            alert('Imagen QR copiada al portapapeles. Se abrirá WhatsApp; pega la imagen con Ctrl + V junto al mensaje.');
        }
        const waUrl = waTel ? `https://wa.me/${waTel}?text=${msg}` : `https://wa.me/?text=${msg}`;
        window.open(waUrl, '_blank');
    };

    new bootstrap.Modal(document.getElementById('modalQR')).show();
}

function repartirProporcionalLocal(items, totalObjetivo) {
    const limpioTotal = Math.max(0, Math.floor(Number(totalObjetivo) || 0));
    const totalBase = items.reduce((acc, x) => acc + Math.max(0, Number(x.peso) || 0), 0);

    if (!items.length) return new Map();
    if (totalBase === 0) return new Map(items.map(x => [x.id, 0]));

    const cuotas = items.map(x => {
        const peso = Math.max(0, Number(x.peso) || 0);
        const exacto = (peso / totalBase) * limpioTotal;
        const base = Math.floor(exacto);
        return { id: x.id, peso, base, resto: exacto - base };
    });

    let restante = limpioTotal - cuotas.reduce((acc, x) => acc + x.base, 0);
    const ordenados = [...cuotas].sort((a, b) =>
        b.resto !== a.resto ? b.resto - a.resto : b.peso - a.peso
    );

    for (let i = 0; i < ordenados.length && restante > 0; i++) {
        ordenados[i].base += 1;
        restante -= 1;
    }

    return new Map(cuotas.map(x => [x.id, x.base]));
}

function construirDesgloseBalanceadoQR(ig, companerosZona = []) {
    const dPed = desglosarNinos(ig.ninos || []);
    const balTotal = (typeof ig.cajas_balanceadas === 'number' && ig.cajas_balanceadas !== null)
        ? ig.cajas_balanceadas
        : dPed.total;

    if (ig.balanceo_detalle && typeof ig.balanceo_detalle === 'object') {
        const det = ig.balanceo_detalle;
        const dBal = {
            ninas_2_4: Number(det.ninas_2_4) || 0,
            ninos_2_4: Number(det.ninos_2_4) || 0,
            ninas_5_9: Number(det.ninas_5_9) || 0,
            ninos_5_9: Number(det.ninos_5_9) || 0,
            ninas_10_14: Number(det.ninas_10_14) || 0,
            ninos_10_14: Number(det.ninos_10_14) || 0
        };
        dBal.total = CATEGORIAS_LOG.reduce((s, c) => s + dBal[c.key], 0);
        return { dPed, dBal, balTotal, esEstimado: false };
    }

    if (balTotal === dPed.total) {
        return { dPed, dBal: { ...dPed }, balTotal, esEstimado: false };
    }

    const pool = (Array.isArray(companerosZona) && companerosZona.length > 0)
        ? companerosZona.map(item => ({
            id: item.id,
            desglose: desglosarNinos(item.ninos || []),
            bal: (typeof item.cajas_balanceadas === 'number' && item.cajas_balanceadas !== null)
                ? item.cajas_balanceadas
                : desglosarNinos(item.ninos || []).total
        }))
        : [{ id: ig.id, desglose: dPed, bal: balTotal }];

    const totalPedidoPool = pool.reduce((s, p) => s + p.desglose.total, 0);
    const totalBalPool = pool.reduce((s, p) => s + p.bal, 0);

    const dBal = {
        ninas_2_4: 0, ninos_2_4: 0,
        ninas_5_9: 0, ninos_5_9: 0,
        ninas_10_14: 0, ninos_10_14: 0,
        total: balTotal
    };

    if (totalPedidoPool > 0 && dPed.total > 0) {
        for (const cat of CATEGORIAS_LOG) {
            const pedidoCatPool = pool.reduce((s, p) => s + (p.desglose[cat.key] || 0), 0);
            const ratioCat = totalPedidoPool > 0 ? pedidoCatPool / totalPedidoPool : 0;
            const objetivoCatPool = Math.round(totalBalPool * ratioCat);
            const mapaCat = repartirProporcionalLocal(
                pool.map(p => ({ id: p.id, peso: p.desglose[cat.key] || 0 })),
                objetivoCatPool
            );
            dBal[cat.key] = mapaCat.get(ig.id) ?? 0;
        }

        let diffTotal = balTotal - CATEGORIAS_LOG.reduce((s, c) => s + dBal[c.key], 0);
        if (diffTotal !== 0) {
            const ordenCats = [...CATEGORIAS_LOG].sort((a, b) => (dPed[b.key] || 0) - (dPed[a.key] || 0));
            let i = 0;
            while (diffTotal !== 0 && ordenCats.length > 0) {
                const key = ordenCats[i % ordenCats.length].key;
                if (diffTotal < 0 && dBal[key] > 0) {
                    dBal[key] -= 1;
                    diffTotal += 1;
                } else if (diffTotal > 0) {
                    dBal[key] += 1;
                    diffTotal -= 1;
                }
                i++;
                if (i > 500) break;
            }
        }
    }

    dBal.total = CATEGORIAS_LOG.reduce((s, c) => s + dBal[c.key], 0);
    return { dPed, dBal, balTotal, esEstimado: true };
}

function renderConcentradoQRHTML(ig, dPed, balTotal) {
    const totNinas = dPed.ninas_2_4 + dPed.ninas_5_9 + dPed.ninas_10_14;
    const totNinos = dPed.ninos_2_4 + dPed.ninos_5_9 + dPed.ninos_10_14;
    const tot24 = dPed.ninas_2_4 + dPed.ninos_2_4;
    const tot59 = dPed.ninas_5_9 + dPed.ninos_5_9;
    const tot1014 = dPed.ninas_10_14 + dPed.ninos_10_14;
    const pedido = dPed.total;

    return `
        <div class="table-responsive mb-3">
            <table class="table table-bordered text-center align-middle mb-0 bg-white">
                <thead class="table-light">
                    <tr><th>EDAD</th><th>2-4</th><th>5-9</th><th>10-14</th><th>TOT</th></tr>
                </thead>
                <tbody>
                    <tr><td class="fw-bold">NIÑAS</td><td>${dPed.ninas_2_4}</td><td>${dPed.ninas_5_9}</td><td>${dPed.ninas_10_14}</td><td class="fw-bold">${totNinas}</td></tr>
                    <tr><td class="fw-bold">NIÑOS</td><td>${dPed.ninos_2_4}</td><td>${dPed.ninos_5_9}</td><td>${dPed.ninos_10_14}</td><td class="fw-bold">${totNinos}</td></tr>
                    <tr><td class="fw-bold">TOTAL</td><td class="fw-bold">${tot24}</td><td class="fw-bold">${tot59}</td><td class="fw-bold">${tot1014}</td><td class="fw-bold">${pedido}</td></tr>
                </tbody>
            </table>
        </div>
        <div class="p-3 bg-light rounded border">
            <div><strong>Concentrado original:</strong> ${pedido} (2-4: ${tot24}, 5-9: ${tot59}, 10-14: ${tot1014})</div>
            <div class="mt-1"><strong>Balanceo asignado:</strong> <span class="badge bg-success">${balTotal} cajas</span></div>
            <div class="mt-1"><strong>Llegada:</strong> ${ig.llegada_confirmada ? 'Confirmada' : 'Pendiente'}</div>
        </div>
    `;
}

function renderBalanceadoQRHTML(ig, dPed, dBal, balTotal, esEstimado) {
    const pedidoTotal = dPed.total;
    const deltaTotal = balTotal - pedidoTotal;

    const resumenTexto = deltaTotal < 0
        ? `Reducción total de <strong>${Math.abs(deltaTotal)}</strong> cajas respecto al pedido original.`
        : deltaTotal > 0
            ? `Incremento total de <strong>+${deltaTotal}</strong> cajas respecto al pedido original.`
            : `Sin cambios respecto al pedido original (<strong>0</strong> cajas).`;

    const filas = CATEGORIAS_LOG.map(cat => {
        const pedVal = dPed[cat.key] || 0;
        const balVal = dBal[cat.key] || 0;
        const diff = balVal - pedVal;
        return `
            <tr>
                <td class="fw-semibold text-start">${cat.label}</td>
                <td>${pedVal}</td>
                <td class="fw-bold text-success">${balVal}</td>
                <td>${formatearDelta(diff)}</td>
            </tr>
        `;
    }).join('');

    return `
        <div class="p-3 bg-white rounded-3 border shadow-sm">
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <div>
                    <span class="badge bg-success">Especificación personalizada</span>
                    <strong class="ms-1">${safeText(ig.nombre_iglesia)}</strong>
                </div>
                <div class="small text-muted">${resumenTexto}</div>
            </div>
            <div class="table-responsive">
                <table class="table table-sm table-bordered text-center align-middle mb-0">
                    <thead class="table-light">
                        <tr>
                            <th class="text-start">Grupo (Sexo y Edad)</th>
                            <th>Pedido</th>
                            <th>Balanceado</th>
                            <th>Diferencia / Reducción</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filas}
                        <tr class="table-secondary fw-bold">
                            <td class="text-start">TOTAL GENERAL</td>
                            <td>${pedidoTotal}</td>
                            <td class="text-success">${balTotal}</td>
                            <td>${formatearDelta(deltaTotal)}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
            ${esEstimado ? `<div class="form-text mt-2 mb-0">Desglose balanceado calculado proporcionalmente según el total asignado en la zona.</div>` : ''}
        </div>
    `;
}

function alternarVistaQR(vista) {
    if (!datosQRActual) return;
    datosQRActual.vistaActiva = vista;

    const btnConc = document.getElementById('btn-qr-vista-concentrado');
    const btnBal = document.getElementById('btn-qr-vista-balanceado');
    const contenedor = document.getElementById('qr-contenido-dinamico');

    if (btnConc && btnBal) {
        btnConc.classList.toggle('active', vista === 'concentrado');
        btnBal.classList.toggle('active', vista === 'balanceado');
    }

    if (!contenedor) return;
    const { ig, dPed, dBal, balTotal, esEstimado } = datosQRActual;
    contenedor.innerHTML = vista === 'balanceado'
        ? renderBalanceadoQRHTML(ig, dPed, dBal, balTotal, esEstimado)
        : renderConcentradoQRHTML(ig, dPed, balTotal);
}

async function renderVistaPublicaQR(iglesiaId) {
    document.getElementById('log-login').classList.add('d-none');
    document.getElementById('log-panel').classList.add('d-none');
    const box = document.getElementById('log-qr-view');
    box.classList.remove('d-none');

    const { data: ig, error } = await _supabase
        .from('iglesias')
        .select('*, ninos(genero, rango_edad)')
        .eq('id', iglesiaId)
        .single();

    if (error || !ig) {
        box.innerHTML = '<p class="text-danger text-center mb-0">No se encontró el pase QR de esta iglesia.</p>';
        return;
    }

    const { data: companerosZona } = await _supabase
        .from('iglesias')
        .select('id, zona_id, cajas_balanceadas, ninos(genero, rango_edad)')
        .eq('zona_id', ig.zona_id);

    const { dPed, dBal, balTotal, esEstimado } = construirDesgloseBalanceadoQR(ig, companerosZona || []);
    datosQRActual = { ig, dPed, dBal, balTotal, esEstimado, vistaActiva: 'concentrado' };

    box.innerHTML = `
        <div class="text-center mb-3">
            <img src="img/logo.jpg" class="rounded-circle logo-inicio mb-2" onerror="this.style.display='none'">
            <h3 class="text-title-green h4 fw-bold mb-0">Resumen de Concentrado y Balanceo</h3>
        </div>
        <p class="mb-1 fs-5"><strong>Iglesia:</strong> ${safeText(ig.nombre_iglesia)}</p>
        <p class="mb-1 fs-5"><strong>Zona:</strong> ${safeText(nombreZonaPorId(ig.zona_id))}</p>
        <p class="mb-1 fs-5"><strong>Pastor:</strong> ${safeText(ig.nombre_pastor)}</p>
        <p class="mb-1 fs-5"><strong>Teléfono:</strong> ${safeText(ig.telefono || '')}</p>
        <p class="mb-3 fs-5"><strong>Municipio:</strong> ${safeText(ig.municipio_estado || '')}</p>

        <div class="btn-group w-100 mb-3 qr-toggle-group" role="group" aria-label="Selector de resumen QR">
            <button type="button" id="btn-qr-vista-concentrado" class="btn btn-outline-success fw-bold active" onclick="alternarVistaQR('concentrado')">
                <i class="bi bi-table me-1"></i> Resumen de concentrado
            </button>
            <button type="button" id="btn-qr-vista-balanceado" class="btn btn-outline-success fw-bold" onclick="alternarVistaQR('balanceado')">
                <i class="bi bi-scales me-1"></i> Concentrado balanceado
            </button>
        </div>

        <div id="qr-contenido-dinamico"></div>
        ${ig.evidencia_url ? `<img src="${safeText(ig.evidencia_url)}" class="img-fluid rounded mt-3" alt="Evidencia">` : ''}
    `;

    alternarVistaQR('concentrado');
}
