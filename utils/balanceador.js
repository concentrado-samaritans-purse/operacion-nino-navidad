const CATEGORIAS_BALANCEO = [
    { key: 'ninas_2_4', genero: 'niña', rango: '2-4' },
    { key: 'ninos_2_4', genero: 'niño', rango: '2-4' },
    { key: 'ninas_5_9', genero: 'niña', rango: '5-9' },
    { key: 'ninos_5_9', genero: 'niño', rango: '5-9' },
    { key: 'ninas_10_14', genero: 'niña', rango: '10-14' },
    { key: 'ninos_10_14', genero: 'niño', rango: '10-14' }
];

function repartirProporcional(items, totalObjetivo) {
    const limpioTotal = Math.max(0, Math.floor(Number(totalObjetivo) || 0));
    const totalBase = items.reduce((acc, x) => acc + Math.max(0, Number(x.peso) || 0), 0);

    if (items.length === 0) return [];
    if (totalBase === 0) {
        return items.map((x) => ({ id: x.id, asignado: 0, resto: 0 }));
    }

    const cuotas = items.map((x) => {
        const peso = Math.max(0, Number(x.peso) || 0);
        const exacto = (peso / totalBase) * limpioTotal;
        const base = Math.floor(exacto);
        return { id: x.id, peso, base, resto: exacto - base };
    });

    let restante = limpioTotal - cuotas.reduce((acc, x) => acc + x.base, 0);
    const ordenados = [...cuotas].sort((a, b) =>
        b.resto !== a.resto ? b.resto - a.resto : b.peso - a.peso
    );

    const mapa = new Map();
    for (const item of ordenados) {
        const extra = restante > 0 ? 1 : 0;
        if (restante > 0) restante -= 1;
        mapa.set(item.id, item.base + extra);
    }

    return items.map((x) => ({
        id: x.id,
        asignado: mapa.get(x.id) ?? 0
    }));
}

function extraerDesgloseIglesia(iglesia) {
    const ninos = Array.isArray(iglesia.ninos) ? iglesia.ninos : [];
    const counts = {
        ninas_2_4: 0,
        ninos_2_4: 0,
        ninas_5_9: 0,
        ninos_5_9: 0,
        ninas_10_14: 0,
        ninos_10_14: 0
    };

    if (ninos.length > 0) {
        for (const n of ninos) {
            const g = String(n.genero || '').toLowerCase().trim();
            const r = String(n.rango_edad || '').replace(/\s+/g, '').trim();
            if (g === 'niña' && r === '2-4') counts.ninas_2_4++;
            else if (g === 'niño' && r === '2-4') counts.ninos_2_4++;
            else if (g === 'niña' && r === '5-9') counts.ninas_5_9++;
            else if (g === 'niño' && r === '5-9') counts.ninos_5_9++;
            else if (g === 'niña' && r === '10-14') counts.ninas_10_14++;
            else if (g === 'niño' && r === '10-14') counts.ninos_10_14++;
        }
    } else {
        const totalFallback = Number(iglesia.cajas_pedidas ?? iglesia.total_ninos ?? 0);
        counts.ninas_2_4 = totalFallback;
    }

    counts.total =
        counts.ninas_2_4 + counts.ninos_2_4 +
        counts.ninas_5_9 + counts.ninos_5_9 +
        counts.ninas_10_14 + counts.ninos_10_14;

    return counts;
}

/**
 * Balancea iglesias por categoría (sexo + edad) si se pasan conteos reales del camión,
 * o por total general si solo se pasa `totalCamion`.
 */
function calcularBalanceoPorCategorias(iglesias, conteosCamion = {}) {
    const desgloses = iglesias.map((ig) => ({
        iglesia: ig,
        pedido: extraerDesgloseIglesia(ig)
    }));

    const asignacionesPorId = new Map();
    desgloses.forEach(({ iglesia, pedido }) => {
        asignacionesPorId.set(iglesia.id, {
            id: iglesia.id,
            pedido,
            balanceado: {
                ninas_2_4: 0,
                ninos_2_4: 0,
                ninas_5_9: 0,
                ninos_5_9: 0,
                ninas_10_14: 0,
                ninos_10_14: 0,
                total: 0
            },
            diferencia: {
                ninas_2_4: 0,
                ninos_2_4: 0,
                ninas_5_9: 0,
                ninos_5_9: 0,
                ninas_10_14: 0,
                ninos_10_14: 0,
                total: 0
            }
        });
    });

    const tieneDesglosePorCategoria = CATEGORIAS_BALANCEO.some(
        (cat) => conteosCamion[cat.key] !== undefined && conteosCamion[cat.key] !== null && conteosCamion[cat.key] !== ''
    );

    if (tieneDesglosePorCategoria) {
        for (const cat of CATEGORIAS_BALANCEO) {
            const totalCatCamion = Math.max(0, Number(conteosCamion[cat.key] || 0));
            const reparto = repartirProporcional(
                desgloses.map(({ iglesia, pedido }) => ({
                    id: iglesia.id,
                    peso: pedido[cat.key]
                })),
                totalCatCamion
            );
            for (const r of reparto) {
                const entry = asignacionesPorId.get(r.id);
                entry.balanceado[cat.key] = r.asignado;
                entry.diferencia[cat.key] = r.asignado - entry.pedido[cat.key];
            }
        }
        for (const entry of asignacionesPorId.values()) {
            entry.balanceado.total = CATEGORIAS_BALANCEO.reduce((s, c) => s + entry.balanceado[c.key], 0);
            entry.diferencia.total = entry.balanceado.total - entry.pedido.total;
        }
    } else {
        const totalCamion = Math.max(0, Number(conteosCamion.total ?? conteosCamion ?? 0));
        const repartoTotal = repartirProporcional(
            desgloses.map(({ iglesia, pedido }) => ({
                id: iglesia.id,
                peso: pedido.total
            })),
            totalCamion
        );
        for (const r of repartoTotal) {
            const entry = asignacionesPorId.get(r.id);
            entry.balanceado.total = r.asignado;
            entry.diferencia.total = r.asignado - entry.pedido.total;
        }
    }

    return desgloses.map(({ iglesia }) => {
        const res = asignacionesPorId.get(iglesia.id);
        return {
            ...iglesia,
            cajas_pedidas: res.pedido.total,
            cajas_balanceadas: res.balanceado.total,
            diferencia_cajas: res.diferencia.total,
            desglose_pedido: res.pedido,
            desglose_balanceado: res.balanceado,
            desglose_diferencia: res.diferencia
        };
    });
}

function calcularBalanceo(iglesias, totalCamion) {
    return calcularBalanceoPorCategorias(iglesias, Number(totalCamion) || 0);
}

module.exports = {
    CATEGORIAS_BALANCEO,
    extraerDesgloseIglesia,
    calcularBalanceoPorCategorias,
    calcularBalanceo
};
