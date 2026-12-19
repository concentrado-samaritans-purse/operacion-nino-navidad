function calcularBalanceo(iglesias, totalCamion) {
  const items = iglesias.map((ig) => ({
    ...ig,
    pedidas: Number(ig.cajas_pedidas ?? ig.total_ninos ?? 0),
  }));

  const totalPedido = items.reduce((acc, x) => acc + Math.max(0, x.pedidas), 0);
  if (totalPedido === 0) {
    return items.map((x) => ({
      ...x,
      cajas_balanceadas: 0,
      diferencia_cajas: -x.pedidas,
    }));
  }

  const calculados = items.map((x) => {
    const exacto = (x.pedidas / totalPedido) * totalCamion;
    const base = Math.floor(exacto);
    return { ...x, base, resto: exacto - base };
  });

  let restante = totalCamion - calculados.reduce((acc, x) => acc + x.base, 0);

  const ordenados = [...calculados].sort((a, b) =>
    b.resto !== a.resto ? b.resto - a.resto : b.pedidas - a.pedidas
  );

  const asignaciones = new Map();
  for (const item of ordenados) {
    const extra = restante > 0 ? 1 : 0;
    if (restante > 0) restante -= 1;
    asignaciones.set(item.id, item.base + extra);
  }

  return items.map((x) => {
    const balanceadas = asignaciones.get(x.id) ?? 0;
    return {
      ...x,
      cajas_balanceadas: balanceadas,
      diferencia_cajas: balanceadas - x.pedidas,
    };
  });
}

module.exports = { calcularBalanceo };
