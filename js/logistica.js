let logIglesias = [];
let iglesiaLlegadaId = null;
let balanceoCalculado = new Map(); // iglesiaId -> { pedido, balanceado, delta }

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const iglesiaIdParam = params.get('iglesiaId');

    if (iglesiaIdParam) {
        await renderVistaPublicaQR(iglesiaIdParam);
        return;
    }

    const selZona = document.getElementById('log-filtro-zona');
    if (selZona && typeof ZONAS_CATALOGO !== 'undefined') {
        selZona.innerHTML =
            '<option value="todas">-- Todas las zonas --</option>' +
            ZONAS_CATALOGO.map(z => `<option value="${z.id}">${z.nombre}</option>`).join('');
    }
});

function nombreZonaPorId(zonaId) {
    const z = (typeof ZONAS_CATALOGO !== 'undefined')
        ? ZONAS_CATALOGO.find(item => item.id === Number(zonaId))
        : null;
    return z ? z.nombre : `Zona ${zonaId}`;
}

async function loginLogistica() {
    const pass = document.getElementById('log-pass').value.trim();
    const passesZonas = (typeof ZONAS_CATALOGO !== 'undefined') ? ZONAS_CATALOGO.map(z => z.pass) : [];

    if (pass !== MASTER_ADMIN_PASS && !passesZonas.includes(pass)) {
        alert('Contraseña incorrecta.');
        return;
    }

    document.getElementById('log-login').classList.add('d-none');
    document.getElementById('log-panel').classList.remove('d-none');
    await cargarDatosLogistica();
}

async function cargarDatosLogistica() {
    const { data, error } = await _supabase
        .from('iglesias')
        .select('*, ninos(*)')
        .order('nombre_iglesia', { ascending: true });

    if (error) {
        alert('Error al cargar iglesias: ' + error.message);
        return;
    }

    logIglesias = data || [];
    sincronizarBalanceoDesdeBD();
    renderKPIs();
    renderTablaLogistica();
}

function sincronizarBalanceoDesdeBD() {
    balanceoCalculado.clear();
    logIglesias.forEach(ig => {
        const pedido = (ig.ninos || []).length;
        if (typeof ig.cajas_balanceadas === 'number' && ig.cajas_balanceadas !== null) {
            balanceoCalculado.set(ig.id, {
                pedido,
                balanceado: ig.cajas_balanceadas,
                delta: ig.cajas_balanceadas - pedido
            });
        }
    });
}

function obtenerIglesiasFiltradas() {
    const q = normalizarBusqueda(document.getElementById('log-buscar')?.value || '');
    const zonaFiltro = document.getElementById('log-filtro-zona')?.value || 'todas';
    const estado = document.getElementById('log-filtro-estado')?.value || 'todos';

    return logIglesias.filter(ig => {
        if (zonaFiltro !== 'todas' && Number(ig.zona_id) !== Number(zonaFiltro)) {
            return false;
        }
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
    const zonaFiltro = document.getElementById('log-filtro-zona').value;
    document.getElementById('log-alcance-activo').textContent =
        zonaFiltro === 'todas'
            ? 'Mostrando todas las zonas juntas'
            : `Zona filtrada: ${nombreZonaPorId(zonaFiltro)}`;
    renderTablaLogistica();
}

function calcularRepartoProporcional(iglesias, totalCamion) {
    const items = iglesias.map(ig => ({
        id: ig.id,
        pedido: (ig.ninos || []).length
    }));
    const totalPedido = items.reduce((acc, x) => acc + x.pedido, 0);

    if (totalPedido === 0) {
        return items.map(x => ({ id: x.id, pedido: 0, balanceado: 0, delta: 0 }));
    }

    const cuotas = items.map(x => {
        const exacto = (x.pedido / totalPedido) * totalCamion;
        const base = Math.floor(exacto);
        return { ...x, base, resto: exacto - base };
    });

    let restante = totalCamion - cuotas.reduce((acc, x) => acc + x.base, 0);
    const ordenados = [...cuotas].sort((a, b) => b.resto - a.resto);

    for (let i = 0; i < ordenados.length && restante > 0; i++) {
        ordenados[i].base += 1;
        restante -= 1;
    }

    return cuotas.map(x => ({
        id: x.id,
        pedido: x.pedido,
        balanceado: x.base,
        delta: x.base - x.pedido
    }));
}

function aplicarBalanceoCamion() {
    const totalCamion = parseInt(document.getElementById('input-total-camion').value, 10);
    if (isNaN(totalCamion) || totalCamion < 0) {
        alert('Ingresa un conteo válido del camión.');
        return;
    }

    const objetivo = obtenerIglesiasFiltradas();
    if (objetivo.length === 0) {
        alert('No hay iglesias en el filtro actual para balancear.');
        return;
    }

    const totalPedido = objetivo.reduce((acc, ig) => acc + (ig.ninos || []).length, 0);
    const resultado = calcularRepartoProporcional(objetivo, totalCamion);

    resultado.forEach(r => balanceoCalculado.set(r.id, r));
    actualizarResumenBalanceo(totalPedido, totalCamion, objetivo.length);
    renderTablaLogistica();
}

function actualizarResumenBalanceo(totalPedido, totalCamion, cantidadIglesias) {
    const diff = totalCamion - totalPedido;
    const textoDiff = diff === 0
        ? 'Conteo exacto (0 diferencia)'
        : diff < 0
            ? `Faltan ${Math.abs(diff)} cajas (se restó proporcionalmente)`
            : `Sobran ${diff} cajas (se sumó proporcionalmente)`;

    document.getElementById('log-resumen-balanceo').innerHTML =
        `<strong>Iglesias en cálculo:</strong> ${cantidadIglesias} | <strong>Pedido:</strong> ${totalPedido} | <strong>Camión:</strong> ${totalCamion} | <strong>Estado:</strong> ${textoDiff}`;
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
                .update({
                    cajas_balanceadas: r.balanceado,
                    ajuste_cajas: r.delta
                })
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
    const alcance = zonaFiltro === 'todas' ? 'TODAS las zonas' : `la zona ${nombreZonaPorId(zonaFiltro)}`;

    if (!confirm(`¿Borrar el balanceo guardado en la base de datos para ${alcance} y poder calcular uno nuevo?`)) {
        return;
    }

    try {
        const ids = objetivo.map(ig => ig.id);
        const { error } = await _supabase
            .from('iglesias')
            .update({
                cajas_balanceadas: null,
                ajuste_cajas: 0
            })
            .in('id', ids);

        if (error) throw error;

        document.getElementById('input-total-camion').value = '';
        document.getElementById('log-resumen-balanceo').textContent =
            'Balanceo anterior eliminado. Ingresa el nuevo conteo del camión para calcular.';

        await cargarDatosLogistica();
    } catch (err) {
        alert('Error al borrar balanceo: ' + err.message);
    }
}

async function quitarConfirmacion(id) {
    const ig = logIglesias.find(x => x.id === id);
    if (!ig) return;

    if (!confirm(`¿Quitar el estado de Confirmada a "${ig.nombre_iglesia}"?`)) {
        return;
    }

    try {
        const { error } = await _supabase
            .from('iglesias')
            .update({
                llegada_confirmada: false,
                fecha_llegada: null
            })
            .eq('id', id);

        if (error) throw error;
        await cargarDatosLogistica();
    } catch (err) {
        alert('Error al quitar confirmación: ' + err.message);
    }
}

function renderKPIs() {
    const esperadas = logIglesias.length;
    const confirmadas = logIglesias.filter(i => i.llegada_confirmada).length;
    const pendientes = esperadas - confirmadas;
    const cajasConfirmadas = logIglesias
        .filter(i => i.llegada_confirmada)
        .reduce((acc, i) => acc + (i.cajas_balanceadas ?? (i.ninos || []).length), 0);

    document.getElementById('log-kpis').innerHTML = `
        <div class="col-6 col-md-3"><div class="card bg-primary text-white p-3 rounded-4"><h6>Esperadas</h6><p class="h3 fw-bold mb-0">${esperadas}</p></div></div>
        <div class="col-6 col-md-3"><div class="card bg-success text-white p-3 rounded-4"><h6>Confirmadas</h6><p class="h3 fw-bold mb-0">${confirmadas}</p></div></div>
        <div class="col-6 col-md-3"><div class="card bg-danger text-white p-3 rounded-4"><h6>Pendientes</h6><p class="h3 fw-bold mb-0">${pendientes}</p></div></div>
        <div class="col-6 col-md-3"><div class="card bg-warning text-dark p-3 rounded-4"><h6>Cajas Confirmadas</h6><p class="h3 fw-bold mb-0">${cajasConfirmadas}</p></div></div>
    `;
}

function renderTablaLogistica() {
    const filtradas = obtenerIglesiasFiltradas();
    const tbody = document.getElementById('log-tbody');

    tbody.innerHTML = filtradas.map((ig, idx) => {
        const pedido = (ig.ninos || []).length;
        const calc = balanceoCalculado.get(ig.id);
        const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
        const delta = calc ? calc.delta : (ig.ajuste_cajas ?? 0);
        const badgeDelta = delta === 0
            ? `<span class="badge bg-secondary">0</span>`
            : delta < 0
                ? `<span class="badge bg-danger">${delta}</span>`
                : `<span class="badge bg-info text-dark">+${delta}</span>`;

        const estadoHtml = ig.llegada_confirmada
            ? `<span class="badge bg-success">Confirmada</span><div class="small text-muted">${(ig.fecha_llegada || '').replace('T', ' ').slice(0, 16)}</div>`
            : `<span class="badge bg-secondary">Pendiente</span>`;

        const evidenciaHtml = ig.evidencia_url
            ? `<a href="${ig.evidencia_url}" target="_blank" class="btn btn-sm btn-outline-success">Ver foto</a>`
            : `<span class="text-muted small">Sin foto</span>`;

        const botonEstado = ig.llegada_confirmada
            ? `<button onclick="quitarConfirmacion(${ig.id})" class="btn btn-sm btn-outline-danger me-1">Quitar Confirmación</button>`
            : `<button onclick="abrirModalLlegada(${ig.id})" class="btn btn-sm btn-success me-1">Check-in</button>`;

        return `
            <tr>
                <td>${idx + 1}</td>
                <td>
                    <strong>${sanitizarTexto(ig.nombre_iglesia)}</strong>
                    <span class="badge bg-dark ms-1">${sanitizarTexto(nombreZonaPorId(ig.zona_id))}</span>
                    <div class="small text-muted">${sanitizarTexto(ig.nombre_pastor)} · ${sanitizarTexto(ig.telefono || '')}</div>
                </td>
                <td class="text-center fw-bold">${pedido}</td>
                <td class="text-center fw-bold">${bal} ${badgeDelta}</td>
                <td class="text-center">${estadoHtml}</td>
                <td class="text-center">${evidenciaHtml}</td>
                <td class="text-center text-nowrap">
                    ${botonEstado}
                    <button onclick="abrirModalQR(${ig.id})" class="btn btn-sm btn-dark">QR</button>
                </td>
            </tr>
        `;
    }).join('');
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

function abrirModalQR(id) {
    const ig = logIglesias.find(x => x.id === id);
    if (!ig) return;

    const pedido = (ig.ninos || []).length;
    const calc = balanceoCalculado.get(ig.id);
    const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
    const urlQR = construirUrlQR(ig.id);

    const body = document.getElementById('qr-modal-body');
    body.innerHTML = `
        <p class="mb-1"><strong>Iglesia:</strong> ${sanitizarTexto(ig.nombre_iglesia)}</p>
        <p class="mb-1"><strong>Zona:</strong> ${sanitizarTexto(nombreZonaPorId(ig.zona_id))}</p>
        <p class="mb-1"><strong>Pastor:</strong> ${sanitizarTexto(ig.nombre_pastor)}</p>
        <p class="mb-1"><strong>Concentrado pedido:</strong> ${pedido} cajas</p>
        <p class="mb-3"><strong>Nuevo balanceo:</strong> <span class="badge bg-success fs-6">${bal} cajas</span></p>
        <div id="qr-canvas" class="d-flex justify-content-center my-3"></div>
    `;

    new QRCode(document.getElementById('qr-canvas'), {
        text: urlQR,
        width: 210,
        height: 210
    });

    const msg = encodeURIComponent(
        `¡Dios le bendiga Pastor ${ig.nombre_pastor}!\n` +
        `Pase QR de entrega - ${ig.nombre_iglesia} (${nombreZonaPorId(ig.zona_id)})\n` +
        `Concentrado: ${pedido} cajas | Balanceo actual: ${bal} cajas\n` +
        `Ver detalle / QR: ${urlQR}`
    );
    const tel = (ig.telefono || '').replace(/\D/g, '');
    const waTel = tel.length === 10 ? '52' + tel : tel;

    document.getElementById('btn-qr-wa').onclick = () => {
        const waUrl = waTel ? `https://wa.me/${waTel}?text=${msg}` : `https://wa.me/?text=${msg}`;
        window.open(waUrl, '_blank');
    };

    new bootstrap.Modal(document.getElementById('modalQR')).show();
}

async function renderVistaPublicaQR(iglesiaId) {
    document.getElementById('log-login').classList.add('d-none');
    document.getElementById('log-panel').classList.add('d-none');
    const box = document.getElementById('log-qr-view');
    box.classList.remove('d-none');

    const { data: ig, error } = await _supabase
        .from('iglesias')
        .select('*, ninos(*)')
        .eq('id', iglesiaId)
        .single();

    if (error || !ig) {
        box.innerHTML = '<p class="text-danger text-center mb-0">No se encontró el pase QR de esta iglesia.</p>';
        return;
    }

    const ninos = ig.ninos || [];
    const pedido = ninos.length;
    const bal = ig.cajas_balanceadas ?? pedido;
    const n24 = ninos.filter(n => n.rango_edad === '2-4').length;
    const n59 = ninos.filter(n => n.rango_edad === '5-9').length;
    const n1014 = ninos.filter(n => n.rango_edad === '10-14').length;

    box.innerHTML = `
        <div class="text-center mb-3">
            <img src="img/logo.jpg" class="rounded-circle logo-inicio mb-2" onerror="this.style.display='none'">
            <h3 class="text-title-green h5 mb-0">Resumen de Concentrado y Balanceo</h3>
        </div>
        <p class="mb-1"><strong>Iglesia:</strong> ${sanitizarTexto(ig.nombre_iglesia)}</p>
        <p class="mb-1"><strong>Zona:</strong> ${sanitizarTexto(nombreZonaPorId(ig.zona_id))}</p>
        <p class="mb-1"><strong>Pastor:</strong> ${sanitizarTexto(ig.nombre_pastor)}</p>
        <p class="mb-1"><strong>Teléfono:</strong> ${sanitizarTexto(ig.telefono || '')}</p>
        <p class="mb-3"><strong>Municipio:</strong> ${sanitizarTexto(ig.municipio_estado || '')}</p>
        <div class="p-3 bg-light rounded border mb-3">
            <div><strong>Concentrado original:</strong> ${pedido} (2-4: ${n24}, 5-9: ${n59}, 10-14: ${n1014})</div>
            <div class="mt-1"><strong>Balanceo asignado:</strong> <span class="badge bg-success">${bal} cajas</span></div>
            <div class="mt-1"><strong>Llegada:</strong> ${ig.llegada_confirmada ? 'Confirmada' : 'Pendiente'}</div>
        </div>
        ${ig.evidencia_url ? `<img src="${ig.evidencia_url}" class="img-fluid rounded mb-3" alt="Evidencia">` : ''}
        <a href="logistica.html" class="btn btn-dark w-100 fw-bold">Ir al Panel de Logística</a>
    `;
}
