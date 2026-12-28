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
    { key: 'ninas_2_4', label: '👧 2-4', genero: 'niña', rango: '2-4' },
    { key: 'ninos_2_4', label: '👦 2-4', genero: 'niño', rango: '2-4' },
    { key: 'ninas_5_9', label: '👧 5-9', genero: 'niña', rango: '5-9' },
    { key: 'ninos_5_9', label: '👦 5-9', genero: 'niño', rango: '5-9' },
    { key: 'ninas_10_14', label: '👧 10-14', genero: 'niña', rango: '10-14' },
    { key: 'ninos_10_14', label: '👦 10-14', genero: 'niño', rango: '10-14' }
];

let coordinadorActivo = 'general';
let logIglesias = [];
let iglesiaLlegadaId = null;
let iglesiaQRActual = null;
let balanceoCalculado = new Map(); // iglesiaId -> { pedido, balanceado, delta, desglosePedido, desgloseBalanceado, desgloseDelta }
let buscarDebounceTimer = null;

document.addEventListener('DOMContentLoaded', async () => {
    const loginCard = document.getElementById('log-login');
    if (loginCard) loginCard.classList.add('login-card-premium');

    const params = new URLSearchParams(window.location.search);
    const iglesiaIdParam = params.get('iglesiaId');

    if (iglesiaIdParam) {
        await renderVistaPublicaQR(iglesiaIdParam);
    }
});

function normalizarZona(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\./g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function nombreZonaPorId(zonaId) {
    const z = (typeof ZONAS_CATALOGO !== 'undefined')
        ? ZONAS_CATALOGO.find(item => item.id === Number(zonaId))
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
        zonasDisponibles.map(z => `<option value="${z.id}">${z.nombre}</option>`).join('');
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
            <td>
                <div class="skeleton-shimmer skeleton-line md"></div>
                <div class="skeleton-shimmer skeleton-line sm mb-0"></div>
            </td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:22px;width:44px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:22px;width:64px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:24px;width:92px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:28px;width:72px;"></div></td>
            <td class="text-center"><div class="skeleton-shimmer mx-auto" style="height:30px;width:110px;"></div></td>
        </tr>
    `).join('');
}

function onBuscarLogisticaInput() {
    renderSkeletonTablaLogistica(3);
    clearTimeout(buscarDebounceTimer);
    buscarDebounceTimer = setTimeout(() => {
        renderTablaLogistica();
    }, 160);
}

async function loginLogistica() {
    const coordinador = document.getElementById('log-coordinador').value;
    const pass = document.getElementById('log-pass').value.trim();

    if (!validarPasswordCoordinador(coordinador, pass)) {
        alert('Contraseña incorrecta.');
        return;
    }

    coordinadorActivo = coordinador;
    poblarFiltroZonasCoordinador();

    document.getElementById('log-login').classList.add('d-none');
    document.getElementById('log-panel').classList.remove('d-none');
    actualizarEtiquetaAlcance();
    renderSkeletonTablaLogistica(6);
    await cargarDatosLogistica();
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

function desglosarNinos(ninos = []) {
    const d = {
        ninas_2_4: 0,
        ninos_2_4: 0,
        ninas_5_9: 0,
        ninos_5_9: 0,
        ninas_10_14: 0,
        ninos_10_14: 0,
        total: 0
    };
    for (const n of ninos) {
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
    const { data, error } = await _supabase
        .from('iglesias')
        .select('*, ninos(*)')
        .order('nombre_iglesia', { ascending: true });

    if (error) {
        alert('Error al cargar iglesias: ' + error.message);
        return;
    }

    logIglesias = (data || []).filter(ig => zonaPerteneceACoordinador(ig.zona_id, coordinadorActivo));
    sincronizarBalanceoDesdeBD();
    renderKPIs();
    renderTablaLogistica();
}

function sincronizarBalanceoDesdeBD() {
    balanceoCalculado.clear();
    logIglesias.forEach(ig => {
        const dPedido = desglosarNinos(ig.ninos || []);
        const pedido = dPedido.total;
        if (typeof ig.cajas_balanceadas === 'number' && ig.cajas_balanceadas !== null) {
            balanceoCalculado.set(ig.id, {
                pedido,
                balanceado: ig.cajas_balanceadas,
                delta: ig.cajas_balanceadas - pedido,
                desglosePedido: dPedido,
                desgloseBalanceado: null
            });
        }
    });
}

function obtenerIglesiasFiltradas() {
    const q = normalizarBusqueda(document.getElementById('log-buscar')?.value || '');
    const zonaFiltro = document.getElementById('log-filtro-zona')?.value || 'todas';
    const estado = document.getElementById('log-filtro-estado')?.value || 'todos';

    return logIglesias.filter(ig => {
        if (!zonaPerteneceACoordinador(ig.zona_id, coordinadorActivo)) return false;
        if (zonaFiltro !== 'todas' && Number(ig.zona_id) !== Number(zonaFiltro)) return false;

        const matchTexto =
            normalizarBusqueda(ig.nombre_iglesia).includes(q) ||
            normalizarBusqueda(ig.nombre_pastor).includes(q) ||
            normalizarBusqueda(nombreZonaPorId(ig.zona_id)).includes(q);
        if (!matchTexto) return false;

        if (estado === 'confirmadas') return !!ig.llegada_confirmada;
        if (estado === 'pendientes') return !ig.llegada_confirmada;
        return true;
    });
}

function onCambioFiltroZona() {
    actualizarEtiquetaAlcance();
    renderSkeletonTablaLogistica(4);
    setTimeout(() => renderTablaLogistica(), 120);
}

function repartirCategoria(objetivo, key, totalCamionCat) {
    const items = objetivo.map(ig => ({
        id: ig.id,
        peso: desglosarNinos(ig.ninos || [])[key]
    }));
    const totalPedido = items.reduce((acc, x) => acc + x.peso, 0);
    if (totalPedido === 0) return new Map(items.map(x => [x.id, 0]));

    const cuotas = items.map(x => {
        const exacto = (x.peso / totalPedido) * totalCamionCat;
        const base = Math.floor(exacto);
        return { ...x, base, resto: exacto - base };
    });

    let restante = totalCamionCat - cuotas.reduce((acc, x) => acc + x.base, 0);
    const ordenados = [...cuotas].sort((a, b) => b.resto - a.resto);
    for (let i = 0; i < ordenados.length && restante > 0; i++) {
        ordenados[i].base += 1;
        restante -= 1;
    }
    return new Map(cuotas.map(x => [x.id, x.base]));
}

function leerConteosCamionDesdeUI() {
    const ids = ['ninas_2_4', 'ninos_2_4', 'ninas_5_9', 'ninos_5_9', 'ninas_10_14', 'ninos_10_14'];
    const valores = {};
    let algunoDefinido = false;
    for (const k of ids) {
        const el = document.getElementById(`camion-${k}`);
        if (el && el.value !== '') {
            valores[k] = Math.max(0, parseInt(el.value, 10) || 0);
            algunoDefinido = true;
        } else {
            valores[k] = 0;
        }
    }
    return { algunoDefinido, valores };
}

function aplicarBalanceoCamion() {
    const objetivo = obtenerIglesiasFiltradas();
    if (objetivo.length === 0) {
        alert('No hay iglesias en el filtro actual para balancear.');
        return;
    }

    const { algunoDefinido, valores } = leerConteosCamionDesdeUI();
    const totalManual = parseInt(document.getElementById('input-total-camion')?.value, 10);

    if (!algunoDefinido && (isNaN(totalManual) || totalManual < 0)) {
        alert('Ingresa el conteo real por sexo/edad del camión o el total general.');
        return;
    }

    const desglosesPedido = objetivo.map(ig => desglosarNinos(ig.ninos || []));
    const totalPedido = desglosesPedido.reduce((acc, d) => acc + d.total, 0);

    if (algunoDefinido) {
        const mapas = {};
        for (const cat of CATEGORIAS_LOG) {
            mapas[cat.key] = repartirCategoria(objetivo, cat.key, valores[cat.key]);
        }

        let totalCamion = 0;
        for (const cat of CATEGORIAS_LOG) totalCamion += valores[cat.key];

        objetivo.forEach((ig, idx) => {
            const dPed = desglosesPedido[idx];
            const dBal = {
                ninas_2_4: mapas.ninas_2_4.get(ig.id) || 0,
                ninos_2_4: mapas.ninos_2_4.get(ig.id) || 0,
                ninas_5_9: mapas.ninas_5_9.get(ig.id) || 0,
                ninos_5_9: mapas.ninos_5_9.get(ig.id) || 0,
                ninas_10_14: mapas.ninas_10_14.get(ig.id) || 0,
                ninos_10_14: mapas.ninos_10_14.get(ig.id) || 0
            };
            dBal.total = Object.values(dBal).reduce((a, b) => a + b, 0);
            balanceoCalculado.set(ig.id, {
                pedido: dPed.total,
                balanceado: dBal.total,
                delta: dBal.total - dPed.total,
                desglosePedido: dPed,
                desgloseBalanceado: dBal
            });
        });

        actualizarResumenBalanceo(totalPedido, totalCamion, objetivo.length, valores);
    } else {
        const cuotas = objetivo.map((ig, idx) => {
            const pedido = desglosesPedido[idx].total;
            const exacto = totalPedido === 0 ? 0 : (pedido / totalPedido) * totalManual;
            const base = Math.floor(exacto);
            return { id: ig.id, pedido, base, resto: exacto - base, dPed: desglosesPedido[idx] };
        });
        let restante = totalManual - cuotas.reduce((a, x) => a + x.base, 0);
        const ordenados = [...cuotas].sort((a, b) => b.resto - a.resto);
        for (let i = 0; i < ordenados.length && restante > 0; i++) {
            ordenados[i].base += 1;
            restante -= 1;
        }
        cuotas.forEach(c => {
            balanceoCalculado.set(c.id, {
                pedido: c.pedido,
                balanceado: c.base,
                delta: c.base - c.pedido,
                desglosePedido: c.dPed,
                desgloseBalanceado: null
            });
        });
        actualizarResumenBalanceo(totalPedido, totalManual, objetivo.length, null);
    }

    renderTablaLogistica();
}

function actualizarResumenBalanceo(totalPedido, totalCamion, cantidadIglesias, valoresCat) {
    const diff = totalCamion - totalPedido;
    const textoDiff = diff === 0
        ? 'Conteo exacto (0 diferencia)'
        : diff < 0
            ? `Faltan ${Math.abs(diff)} cajas`
            : `Sobran ${diff} cajas`;

    const extraCat = valoresCat
        ? `<div class="mt-1 text-muted">👧 2-4: <b>${valoresCat.ninas_2_4}</b> · 👦 2-4: <b>${valoresCat.ninos_2_4}</b> · 👧 5-9: <b>${valoresCat.ninas_5_9}</b> · 👦 5-9: <b>${valoresCat.ninos_5_9}</b> · 👧 10-14: <b>${valoresCat.ninas_10_14}</b> · 👦 10-14: <b>${valoresCat.ninos_10_14}</b></div>`
        : '';

    document.getElementById('log-resumen-balanceo').innerHTML =
        `<strong>Iglesias:</strong> ${cantidadIglesias} | <strong>Pedido:</strong> ${totalPedido} | <strong>Camión:</strong> ${totalCamion} | <strong>Estado:</strong> ${textoDiff}${extraCat}`;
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
            const { error } = await _supabase
                .from('iglesias')
                .update({ cajas_balanceadas: r.balanceado })
                .eq('id', r.id);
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
        const { error } = await _supabase
            .from('iglesias')
            .update({ cajas_balanceadas: null })
            .in('id', ids);
        if (error) throw error;

        ids.forEach(id => balanceoCalculado.delete(id));
        document.getElementById('log-resumen-balanceo').textContent =
            'Balanceo anterior eliminado. Ingresa el nuevo conteo del camión para calcular.';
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
    const cajitasAprox = base.reduce((acc, i) => acc + (i.ninos || []).length, 0);
    const cajasConfirmadas = base
        .filter(i => i.llegada_confirmada)
        .reduce((acc, i) => acc + (i.cajas_balanceadas ?? (i.ninos || []).length), 0);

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

function renderTablaLogistica() {
    const filtradas = obtenerIglesiasFiltradas();
    const tbody = document.getElementById('log-tbody');

    if (filtradas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No se encontraron iglesias con ese criterio.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtradas.map((ig, idx) => {
        const dPed = desglosarNinos(ig.ninos || []);
        const pedido = dPed.total;
        const calc = balanceoCalculado.get(ig.id);
        const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
        const delta = calc ? calc.delta : (ig.cajas_balanceadas != null ? ig.cajas_balanceadas - pedido : 0);

        const badgeDelta = delta === 0
            ? `<span class="badge bg-secondary">0</span>`
            : delta < 0
                ? `<span class="badge bg-danger">${delta}</span>`
                : `<span class="badge bg-info text-dark">+${delta}</span>`;

        const desgloseHtml = calc?.desgloseBalanceado
            ? `<div class="small text-success mt-1">Bal: 👧2-4:${calc.desgloseBalanceado.ninas_2_4} 👦2-4:${calc.desgloseBalanceado.ninos_2_4} 👧5-9:${calc.desgloseBalanceado.ninas_5_9} 👦5-9:${calc.desgloseBalanceado.ninos_5_9} 👧10-14:${calc.desgloseBalanceado.ninas_10_14} 👦10-14:${calc.desgloseBalanceado.ninos_10_14}</div>`
            : `<div class="small text-muted mt-1">Ped: 👧2-4:${dPed.ninas_2_4} 👦2-4:${dPed.ninos_2_4} 👧5-9:${dPed.ninas_5_9} 👦5-9:${dPed.ninos_5_9} 👧10-14:${dPed.ninas_10_14} 👦10-14:${dPed.ninos_10_14}</div>`;

        const estadoHtml = ig.llegada_confirmada
            ? `<span class="badge bg-success">Confirmada</span><div class="small text-muted">${(ig.fecha_llegada || '').replace('T', ' ').slice(0, 16)}</div>`
            : `<span class="badge bg-secondary">Pendiente</span>`;

        const evidenciaHtml = ig.evidencia_url
            ? `<a href="${ig.evidencia_url}" target="_blank" class="btn btn-sm btn-outline-success btn-animated">Ver foto</a>`
            : `<span class="text-muted small">Sin foto</span>`;

        const botonEstado = ig.llegada_confirmada
            ? `<button onclick="quitarConfirmacion(${ig.id})" class="btn btn-sm btn-outline-danger btn-animated me-1">Quitar</button>`
            : `<button onclick="abrirModalLlegada(${ig.id})" class="btn btn-sm btn-success btn-animated me-1">Check-in</button>`;

        return `
            <tr>
                <td>${idx + 1}</td>
                <td>
                    <strong>${sanitizarTexto(ig.nombre_iglesia)}</strong>
                    <span class="badge bg-dark ms-1">${sanitizarTexto(nombreZonaPorId(ig.zona_id))}</span>
                    <div class="small text-muted">${sanitizarTexto(ig.nombre_pastor)} · ${sanitizarTexto(ig.telefono || '')}</div>
                </td>
                <td class="text-center fw-bold">${pedido}</td>
                <td class="text-center fw-bold">${bal} ${badgeDelta}${desgloseHtml}</td>
                <td class="text-center">${estadoHtml}</td>
                <td class="text-center">${evidenciaHtml}</td>
                <td class="text-center text-nowrap">
                    ${botonEstado}
                    <button onclick="abrirModalQR(${ig.id})" class="btn btn-sm btn-dark btn-animated">QR</button>
                </td>
            </tr>
        `;
    }).join('');
}

function normalizarGenero(genero) {
    const g = normalizarBusqueda(genero);
    if (g.startsWith('nin') && g.endsWith('a')) return 'nina';
    if (g.startsWith('nin') && g.endsWith('o')) return 'nino';
    return g;
}

function normalizarRango(rango) {
    return String(rango || '').replace(/\s+/g, '').trim();
}
