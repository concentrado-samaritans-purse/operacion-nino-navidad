let logIglesias = [];
let iglesiaLlegadaId = null;
let iglesiaQRActual = null;
let balanceoCalculado = new Map(); // iglesiaId -> { pedido, balanceado, delta }

const ZONAS_RESPONSABLES = {
    david: [
        'san andres',
        'carlos a. carrillo',
        'carrillo',
        'sayula',
        'cosamaloapan',
        'cd. aleman',
        'cd aleman'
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

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const iglesiaIdParam = params.get('iglesiaId');

    if (iglesiaIdParam) {
        await renderVistaPublicaQR(iglesiaIdParam);
        return;
    }

    poblarSelectZonas();
});

function normalizarZona(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function obtenerResponsableZona(zonaId) {
    const zNorm = normalizarZona(nombreZonaPorId(zonaId));
    if (ZONAS_RESPONSABLES.david.some(item => zNorm.includes(item))) {
        return 'david';
    }
    if (ZONAS_RESPONSABLES.israel.some(item => zNorm.includes(item))) {
        return 'israel';
    }
    return 'otra';
}

function etiquetaResponsable(responsable) {
    if (responsable === 'david') return 'David';
    if (responsable === 'israel') return 'Israel';
    return 'Sin asignar';
}

function poblarSelectZonas(responsableFiltro = 'todos') {
    const selZona = document.getElementById('log-filtro-zona');
    if (!selZona || typeof ZONAS_CATALOGO === 'undefined') return;

    const prev = selZona.value;
    const zonasDisponibles = ZONAS_CATALOGO.filter(z => {
        if (responsableFiltro === 'todos') return true;
        return obtenerResponsableZona(z.id) === responsableFiltro;
    });

    selZona.innerHTML =
        '<option value="todas">-- Todas las zonas --</option>' +
        zonasDisponibles.map(z => `<option value="${z.id}">${z.nombre}</option>`).join('');

    if ([...selZona.options].some(opt => opt.value === prev)) {
        selZona.value = prev;
    } else {
        selZona.value = 'todas';
    }
}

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
    renderResumenResponsables();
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
    const respFiltro = document.getElementById('log-filtro-responsable')?.value || 'todos';
    const zonaFiltro = document.getElementById('log-filtro-zona')?.value || 'todas';
    const estado = document.getElementById('log-filtro-estado')?.value || 'todos';

    return logIglesias.filter(ig => {
        const resp = obtenerResponsableZona(ig.zona_id);
        if (respFiltro !== 'todos' && resp !== respFiltro) {
            return false;
        }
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

function actualizarTextoAlcance() {
    const respFiltro = document.getElementById('log-filtro-responsable')?.value || 'todos';
    const zonaFiltro = document.getElementById('log-filtro-zona')?.value || 'todas';

    let texto = 'Zona activa: Todas las zonas juntas';
    if (respFiltro !== 'todos' && zonaFiltro === 'todas') {
        texto = `Bloque activo: ${etiquetaResponsable(respFiltro)} (sus zonas asignadas)`;
    } else if (zonaFiltro !== 'todas') {
        texto = `Zona activa: ${nombreZonaPorId(zonaFiltro)} (${etiquetaResponsable(obtenerResponsableZona(zonaFiltro))})`;
    }
    document.getElementById('log-alcance-activo').textContent = texto;
}

function onCambioFiltroResponsable() {
    const respFiltro = document.getElementById('log-filtro-responsable').value;
    poblarSelectZonas(respFiltro);
    actualizarTextoAlcance();
    renderKPIs();
    renderTablaLogistica();
}

function onCambioFiltroZona() {
    actualizarTextoAlcance();
    renderKPIs();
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
    renderResumenResponsables();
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

    const respFiltro = document.getElementById('log-filtro-responsable').value;
    const zonaFiltro = document.getElementById('log-filtro-zona').value;
    const alcance = zonaFiltro !== 'todas'
        ? `la zona ${nombreZonaPorId(zonaFiltro)}`
        : respFiltro !== 'todos'
            ? `las zonas de ${etiquetaResponsable(respFiltro)}`
            : 'TODAS las zonas';

    if (!confirm(`¿Eliminar el balanceo guardado en la base de datos para ${alcance} y poder poner uno nuevo?`)) {
        return;
    }

    try {
        const ids = objetivo.map(ig => ig.id);
        const { error } = await _supabase
            .from('iglesias')
            .update({ cajas_balanceadas: null })
            .in('id', ids);

        if (error) throw error;

        ids.forEach(id => balanceoCalculado.delete(id));
        document.getElementById('input-total-camion').value = '';
        document.getElementById('log-resumen-balanceo').textContent =
            'Balanceo anterior eliminado. Ingresa el nuevo conteo del camión para calcular.';

        await cargarDatosLogistica();
    } catch (err) {
        alert('Error al eliminar balanceo: ' + err.message);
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

function resumenPorGrupo(grupo) {
    const lista = logIglesias.filter(ig => obtenerResponsableZona(ig.zona_id) === grupo);
    const iglesias = lista.length;
    const pedido = lista.reduce((acc, ig) => acc + (ig.ninos || []).length, 0);
    const balanceado = lista.reduce((acc, ig) => {
        const calc = balanceoCalculado.get(ig.id);
        return acc + (calc ? calc.balanceado : (ig.cajas_balanceadas ?? (ig.ninos || []).length));
    }, 0);
    return { iglesias, pedido, balanceado };
}

function renderResumenResponsables() {
    const d = resumenPorGrupo('david');
    const i = resumenPorGrupo('israel');

    document.getElementById('log-resumen-responsables').innerHTML = `
        <div class="col-md-6">
            <div class="card-custom p-3 h-100 border-start border-4 border-primary">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <h5 class="fw-bold text-primary mb-0">David</h5>
                    <span class="badge bg-primary">${d.iglesias} iglesias</span>
                </div>
                <div class="small text-muted mb-2">San Andrés · Carrillo · Sayula · Cosamaloapan · Cd. Alemán</div>
                <div class="fw-bold">Pedido: ${d.pedido} cajitas &nbsp;|&nbsp; Balanceado: ${d.balanceado} cajas</div>
            </div>
        </div>
        <div class="col-md-6">
            <div class="card-custom p-3 h-100 border-start border-4 border-success">
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <h5 class="fw-bold text-success mb-0">Israel</h5>
                    <span class="badge bg-success">${i.iglesias} iglesias</span>
                </div>
                <div class="small text-muted mb-2">Tezonapa · Orizaba · Xalapa · Manlio · Medellín · Coatepec</div>
                <div class="fw-bold">Pedido: ${i.pedido} cajitas &nbsp;|&nbsp; Balanceado: ${i.balanceado} cajas</div>
            </div>
        </div>
    `;
}

function renderKPIs() {
    const base = obtenerIglesiasFiltradas();
    const esperadas = base.length;
    const confirmadas = base.filter(i => i.llegada_confirmada).length;
    const pendientes = esperadas - confirmadas;
    const cajitasAprox = base.reduce((acc, i) => acc + (i.ninos || []).length, 0);
    const cajasConfirmadas = base
        .filter(i => i.llegada_confirmada)
        .reduce((acc, i) => acc + (i.cajas_balanceadas ?? (i.ninos || []).length), 0);

    document.getElementById('log-kpis').innerHTML = `
        <div class="col-6 col-lg"><div class="card bg-primary text-white p-3 rounded-4 h-100"><h6>Esperadas</h6><p class="h3 fw-bold mb-0">${esperadas}</p></div></div>
        <div class="col-6 col-lg"><div class="card bg-success text-white p-3 rounded-4 h-100"><h6>Confirmadas</h6><p class="h3 fw-bold mb-0">${confirmadas}</p></div></div>
        <div class="col-6 col-lg"><div class="card bg-danger text-white p-3 rounded-4 h-100"><h6>Pendientes</h6><p class="h3 fw-bold mb-0">${pendientes}</p></div></div>
        <div class="col-6 col-lg"><div class="card bg-info text-dark p-3 rounded-4 h-100"><h6>Cajitas Aprox.</h6><p class="h3 fw-bold mb-0">${cajitasAprox}</p></div></div>
        <div class="col-12 col-lg"><div class="card bg-warning text-dark p-3 rounded-4 h-100"><h6>Cajas Confirmadas</h6><p class="h3 fw-bold mb-0">${cajasConfirmadas}</p></div></div>
    `;
}

function renderTablaLogistica() {
    const filtradas = obtenerIglesiasFiltradas();
    const tbody = document.getElementById('log-tbody');

    tbody.innerHTML = filtradas.map((ig, idx) => {
        const pedido = (ig.ninos || []).length;
        const calc = balanceoCalculado.get(ig.id);
        const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
        const delta = calc ? calc.delta : (ig.cajas_balanceadas !== null && ig.cajas_balanceadas !== undefined ? ig.cajas_balanceadas - pedido : 0);
        const badgeDelta = delta === 0
            ? `<span class="badge bg-secondary">0</span>`
            : delta < 0
                ? `<span class="badge bg-danger">${delta}</span>`
                : `<span class="badge bg-info text-dark">+${delta}</span>`;

        const resp = etiquetaResponsable(obtenerResponsableZona(ig.zona_id));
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
                    <span class="badge bg-secondary ms-1">${resp}</span>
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

async function generarTarjetaQRCanvas(ig, pedido, bal, urlQR) {
    const tempDiv = document.createElement('div');
    new QRCode(tempDiv, {
        text: urlQR,
        width: 260,
        height: 260
    });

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

    if (qrCanvasSource) {
        ctx.drawImage(qrCanvasSource, 170, 300, 260, 260);
    } else if (qrImg && qrImg.complete) {
        ctx.drawImage(qrImg, 170, 300, 260, 260);
    }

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
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        return false;
    }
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

    const pedido = (ig.ninos || []).length;
    const calc = balanceoCalculado.get(ig.id);
    const bal = calc ? calc.balanceado : (ig.cajas_balanceadas ?? pedido);
    const urlQR = construirUrlQR(ig.id);
    iglesiaQRActual = { ig, pedido, bal, urlQR };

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
        } else {
            if (navigator.clipboard?.writeText) {
                try {
                    await navigator.clipboard.writeText(mensajeTexto);
                } catch (_) {
                    // Ignorar si el navegador bloquea el portapapeles
                }
            }
            alert('Tu navegador no permitió copiar la imagen al portapapeles. Usa "Descargar QR" o pega el mensaje en WhatsApp.');
        }

        const waUrl = waTel ? `https://wa.me/${waTel}?text=${msg}` : `https://wa.me/?text=${msg}`;
        window.open(waUrl, '_blank');
    };

    new bootstrap.Modal(document.getElementById('modalQR')).show();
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
    const conteo = {
        ninas: { '2-4': 0, '5-9': 0, '10-14': 0 },
        ninos: { '2-4': 0, '5-9': 0, '10-14': 0 }
    };

    ninos.forEach(n => {
        const g = normalizarGenero(n.genero);
        const r = normalizarRango(n.rango_edad);
        if (g === 'nina' && conteo.ninas[r] !== undefined) conteo.ninas[r]++;
        if (g === 'nino' && conteo.ninos[r] !== undefined) conteo.ninos[r]++;
    });

    const totNinas = conteo.ninas['2-4'] + conteo.ninas['5-9'] + conteo.ninas['10-14'];
    const totNinos = conteo.ninos['2-4'] + conteo.ninos['5-9'] + conteo.ninos['10-14'];
    const tot24 = conteo.ninas['2-4'] + conteo.ninos['2-4'];
    const tot59 = conteo.ninas['5-9'] + conteo.ninos['5-9'];
    const tot1014 = conteo.ninas['10-14'] + conteo.ninos['10-14'];
    const pedido = ninos.length;
    const bal = ig.cajas_balanceadas ?? pedido;

    box.innerHTML = `
        <div class="text-center mb-3">
            <img src="img/logo.jpg" class="rounded-circle logo-inicio mb-2" onerror="this.style.display='none'">
            <h3 class="text-title-green h4 fw-bold mb-0">Resumen de Concentrado y Balanceo</h3>
        </div>
        <p class="mb-1 fs-5"><strong>Iglesia:</strong> ${sanitizarTexto(ig.nombre_iglesia)}</p>
        <p class="mb-1 fs-5"><strong>Zona:</strong> ${sanitizarTexto(nombreZonaPorId(ig.zona_id))}</p>
        <p class="mb-1 fs-5"><strong>Pastor:</strong> ${sanitizarTexto(ig.nombre_pastor)}</p>
        <p class="mb-1 fs-5"><strong>Teléfono:</strong> ${sanitizarTexto(ig.telefono || '')}</p>
        <p class="mb-3 fs-5"><strong>Municipio:</strong> ${sanitizarTexto(ig.municipio_estado || '')}</p>

        <div class="table-responsive mb-3">
            <table class="table table-bordered text-center align-middle mb-0 bg-white">
                <thead class="table-light">
                    <tr>
                        <th class="fw-bold">EDAD</th>
                        <th class="fw-bold">2-4</th>
                        <th class="fw-bold">5-9</th>
                        <th class="fw-bold">10-14</th>
                        <th class="fw-bold">TOT</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td class="fw-bold">NIÑAS</td>
                        <td>${conteo.ninas['2-4']}</td>
                        <td>${conteo.ninas['5-9']}</td>
                        <td>${conteo.ninas['10-14']}</td>
                        <td class="fw-bold">${totNinas}</td>
                    </tr>
                    <tr>
                        <td class="fw-bold">NIÑOS</td>
                        <td>${conteo.ninos['2-4']}</td>
                        <td>${conteo.ninos['5-9']}</td>
                        <td>${conteo.ninos['10-14']}</td>
                        <td class="fw-bold">${totNinos}</td>
                    </tr>
                    <tr>
                        <td class="fw-bold">TOTAL</td>
                        <td class="fw-bold">${tot24}</td>
                        <td class="fw-bold">${tot59}</td>
                        <td class="fw-bold">${tot1014}</td>
                        <td class="fw-bold">${pedido}</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <div class="p-3 bg-light rounded border mb-0">
            <div><strong>Concentrado original:</strong> ${pedido} (2-4: ${tot24}, 5-9: ${tot59}, 10-14: ${tot1014})</div>
            <div class="mt-1"><strong>Balanceo asignado:</strong> <span class="badge bg-success">${bal} cajas</span></div>
            <div class="mt-1"><strong>Llegada:</strong> ${ig.llegada_confirmada ? 'Confirmada' : 'Pendiente'}</div>
        </div>
        ${ig.evidencia_url ? `<img src="${ig.evidencia_url}" class="img-fluid rounded mt-3" alt="Evidencia">` : ''}
    `;
}
