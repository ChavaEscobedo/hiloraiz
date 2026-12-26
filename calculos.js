// CÁLCULOS. Funciones puras: no tocan la pantalla ni la base de datos.
// Los importes se redondean a centavos para no acumular error de punto flotante.
export const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const suma = (xs, f) => xs.reduce((s, x) => s + f(x), 0);

// Fecha local AAAA-MM-DD (toISOString daría la fecha UTC, que en México cambia por la tarde).
export const fechaLocal = (ts = Date.now()) => {
  const d = new Date(ts), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// Función escalonada: valor vigente en t de un historial [{desde, ...}] ordenado.
// Antes del primer registro se usa el primero.
export const vigente = (hist, t) => {
  if (!hist?.length) return null;
  let v = hist[0];
  for (const h of hist) if (h.desde <= t) v = h;
  return v;
};

// Agrega un registro al historial. Dos cambios el mismo día cuentan como corrección.
export const agregarHist = (hist, nuevo) => {
  const h = [...(hist || [])], u = h.at(-1);
  if (u && fechaLocal(u.desde) === fechaLocal(nuevo.desde)) h[h.length - 1] = { ...nuevo, desde: u.desde };
  else h.push(nuevo);
  return h;
};

// Costo unitario c_i(t) = m_i(t) + h_i(t)·w(t). Devuelve null si falta algún dato.
export const costoUnitario = (costo, tarifas, t) => {
  const c = vigente(costo?.hist, t);
  if (!c) return null;
  const w = vigente(tarifas, t);
  if (!w && c.horas > 0) return null;
  const trabajo = c.horas * (w?.valor || 0);
  return { material: c.material, trabajo, total: c.material + trabajo };
};

export const pagado = p => r2(suma(p.pagos || [], x => x.monto));
export const saldo = p => r2(p.precio - pagado(p));

// Siguiente código libre de un prefijo. Nunca reutiliza uno anterior.
export const siguienteSku = (prefijo, skus) => {
  const n = skus.filter(s => s.startsWith(prefijo)).map(s => +s.slice(prefijo.length)).filter(Number.isInteger);
  return prefijo + String(Math.max(0, ...n) + 1).padStart(3, "0");
};

// Estado de resultados en [ini, fin] (fechas AAAA-MM-DD, extremos incluidos).
export function resultados({ ventas, gastos, pedidos, costos, tarifas }, ini, fin) {
  const en = f => f >= ini && f <= fin;
  const vs = ventas.filter(v => !v.cancelada && en(v.fecha));
  const ped = Object.fromEntries(pedidos.map(p => [p.id, p]));
  let material = 0, trabajo = 0;
  const sinCosto = new Set(), porProducto = {};

  for (const v of vs) {
    const bruto = suma(v.items, x => x.cant * x.precio) || 1;
    for (const x of v.items) {
      let c;
      if (v.pedidoId) {                       // pieza sobre pedido: costo propio del pedido
        const p = ped[v.pedidoId], w = vigente(tarifas, v.ts);
        c = p && (p.material || p.horas) && (w || !p.horas)
          ? { material: p.material, trabajo: p.horas * (w?.valor || 0) } : null;
      } else {
        const u = costoUnitario(costos[x.sku], tarifas, v.ts);
        c = u && { material: u.material * x.cant, trabajo: u.trabajo * x.cant };
      }
      if (c) { material += c.material; trabajo += c.trabajo; } else sinCosto.add(x.nombre);
      const k = v.pedidoId ? "Sobre pedido" : x.nombre;
      const g = porProducto[k] ||= { nombre: k, cant: 0, ingreso: 0 };
      g.cant += x.cant;
      g.ingreso += v.total * (x.cant * x.precio) / bruto;   // descuento repartido a prorrata
    }
  }
  // Anticipo no devuelto de un pedido cancelado: es ingreso en la fecha de cancelación.
  const retenido = suma(pedidos.filter(p => p.estado === "cancelado" && en(p.fechaCancel)), pagado);
  const ingresos = suma(vs, v => v.total) + retenido;
  const gs = gastos.filter(g => en(g.fecha));
  const operacion = suma(gs.filter(g => g.tipo === "operacion"), g => g.monto);
  const compraMaterial = suma(gs.filter(g => g.tipo === "material"), g => g.monto);
  const cobrado = suma(vs.filter(v => !v.pedidoId), v => v.total)
    + suma(pedidos.flatMap(p => p.pagos || []).filter(x => en(x.fecha)), x => x.monto);

  const uBruta = ingresos - material - trabajo, uOperacion = uBruta - operacion;
  const R = { ingresos, retenido, material, trabajo, uBruta, operacion, uOperacion,
    conTrabajo: uOperacion + trabajo, cobrado, compraMaterial, flujo: cobrado - operacion - compraMaterial };
  for (const k in R) R[k] = r2(R[k]);
  return { ...R, nVentas: vs.length, piezas: suma(vs, v => suma(v.items, x => x.cant)), sinCosto: [...sinCosto],
    porProducto: Object.values(porProducto).sort((a, b) => b.ingreso - a.ingreso) };
}

export const csv = (filas) => {
  // Un texto que empieza con = + - @ se ejecutaría como fórmula en Excel: se neutraliza con '.
  const c = v => { let s = String(v ?? ""); if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  return "\ufeff" + filas.map(f => f.map(c).join(",")).join("\r\n");
};
