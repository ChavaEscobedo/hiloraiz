import { negocio } from "./config.js";
import { CATALOGO } from "./catalogo.js";
import { abrirDatos, enNube, inc, COLS, siFalla } from "./datos.js";
import * as K from "./calculos.js";

/* ---------- utilidades ---------- */
const $ = id => document.getElementById(id);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
const $$ = x => fmt.format(x);
const num = s => { const x = parseFloat(String(s ?? "").replace(",", ".")); return Number.isFinite(x) ? x : null; };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
const fFecha = f => f ? new Date(f + "T12:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "sin fecha";
const hora = ts => new Date(ts).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
const norm = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
let tAviso;
const aviso = m => { $("aviso").textContent = m; $("aviso").classList.add("ver"); clearTimeout(tAviso); tAviso = setTimeout(() => $("aviso").classList.remove("ver"), 3500); };

/* ---------- estado ---------- */
const D = Object.fromEntries(COLS.map(c => [c, {}]));
const pend = {};                       // colecciones con cambios sin subir
const listo = new Set();               // colecciones ya leídas
let yo = { uid: "local", nombre: "Dueña", rol: "admin" };
let bd, vista = "vender", carrito = {}, busca = "", cat = "", sub = "nueva", pago = "";
let per = { tipo: "mes", f: K.fechaLocal() };
const esAdmin = () => yo.rol === "admin";
const arr = c => Object.entries(D[c]).map(([id, d]) => ({ id, ...d }));
const prods = () => arr("productos").filter(p => p.activo).sort((a, b) => (D.categorias[a.cat]?.orden ?? 99) - (D.categorias[b.cat]?.orden ?? 99) || a.id.localeCompare(b.id));
const cats = () => arr("categorias").sort((a, b) => a.orden - b.orden);
const tarifas = () => D.config.general?.tarifas || [];
const costoDe = sku => K.costoUnitario(D.costos[sku], tarifas(), Date.now());
const aplicar = ops => { try { bd.aplicar(ops); return true; } catch (e) { console.error(e); aviso("No se pudo guardar: " + e.message); return false; } };
const mov = (sku, delta, tipo, nota = "") => ({ t: "set", c: "movimientos", id: uid(), d: { sku, delta, tipo, nota, ts: Date.now(), fecha: K.fechaLocal(), por: yo.nombre } });

/* ---------- diálogos ---------- */
let alEnviar;
function dialogo(html, enviar) {
  $("dlg").innerHTML = `<form novalidate>${html}<p class="err" id="err" role="alert"></p></form>`;
  // El foco va al título para que no se abra el teclado sin pedirlo.
  const t = $("dlg").querySelector("h2"); t.tabIndex = -1; t.autofocus = true;
  alEnviar = enviar; if (!$("dlg").open) $("dlg").showModal(); $("dlg").scrollTop = 0;
}
const cerrar = () => $("dlg").close();
const err = m => { $("err").textContent = m; $("err").scrollIntoView({ block: "nearest" }); return false; };
$("dlg").addEventListener("submit", e => {
  e.preventDefault(); if (!e.target.matches("form") || !alEnviar) return;
  if (alEnviar(Object.fromEntries(new FormData(e.target)), e.submitter?.value) !== false) cerrar();
});
const confirmar = (m, si = "Sí", no = "No") => new Promise(r => {
  const c = $("conf");
  c.innerHTML = `<div class="ficha"><p>${h(m)}</p><div class="pie"><button class="sec" value="n">${h(no)}</button><button class="pri" value="s">${h(si)}</button></div></div>`;
  c.onclick = e => { const b = e.target.closest("button"); if (b) { c.onclose = null; c.close(); r(b.value === "s"); } };
  c.onclose = () => r(null); c.showModal();
});
const pie = (t = "Guardar", extra = "") => `<div class="pie">${extra}<button type="button" class="sec" data-a="cerrar">Cancelar</button><button class="pri">${t}</button></div>`;
const campo = (n, t, v = "", at = "", ay = "") => `<label>${t}<input name="${n}" id="f-${n}" value="${h(v)}" ${at}>${ay ? `<small>${ay}</small>` : ""}</label>`;
const DEC = 'inputmode="decimal" autocomplete="off"', ENT = 'inputmode="numeric" autocomplete="off"';
const opc = (xs, v) => xs.map(([k, t]) => `<option value="${h(k)}"${k === v ? " selected" : ""}>${h(t)}</option>`).join("");

/* ---------- fotos ---------- */
// Se guardan reducidas (lado mayor 640 px, menos de ~110 kB) como texto dentro de la base de datos.
// Al volver a codificarlas se pierden los metadatos del original, como la ubicación GPS.
const urls = {};
function urlFoto(sku) {
  const img = D.fotos[sku]?.img; if (!img) return null;
  if (urls[sku]?.img !== img) {
    if (urls[sku]) URL.revokeObjectURL(urls[sku].url);
    try {
      const b = atob(img.split(",")[1]), u = Uint8Array.from(b, c => c.charCodeAt(0));
      urls[sku] = { img, url: URL.createObjectURL(new Blob([u], { type: "image/jpeg" })) };
    } catch { return null; }
  }
  return urls[sku].url;
}
const mini = p => { const u = urlFoto(p.id); return u ? `<img class="mini" src="${u}" alt="" loading="lazy">` : `<div class="mini" aria-hidden="true">${h(p.nombre[0])}</div>`; };
async function reducir(archivo) {
  const b = await createImageBitmap(archivo), cv = document.createElement("canvas"), x = cv.getContext("2d");
  for (let lado = 640, q = .82; ; lado *= .85, q = .72) {
    const e = Math.min(1, lado / Math.max(b.width, b.height));
    cv.width = Math.max(1, Math.round(b.width * e)); cv.height = Math.max(1, Math.round(b.height * e));
    x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.imageSmoothingQuality = "high"; x.drawImage(b, 0, 0, cv.width, cv.height);
    const s = cv.toDataURL("image/jpeg", q);
    if (s.length < 150000 || lado < 200) { b.close(); return s; }
  }
}
function pedirFoto(modo, cb) {
  const i = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
  if (modo === "camara") i.setAttribute("capture", "environment");
  i.onchange = async () => { if (!i.files[0]) return; let s; try { s = await reducir(i.files[0]); } catch { return aviso("No se pudo leer esa imagen. Prueba con una JPG o PNG."); } cb(s); };
  i.click();
}
let fotoNueva = null;                  // foto elegida en el formulario de un producto que aún no existe
const botonesFoto = (id, hay) => `<div class="fila"><button type="button" class="x" data-a="foto" data-id="${h(id)}" data-v="camara">Tomar foto</button><button type="button" class="x" data-a="foto" data-id="${h(id)}" data-v="galeria">Elegir foto</button>${hay ? `<button type="button" class="sec mal" data-a="quitarFoto" data-id="${h(id)}">Quitar foto</button>` : ""}</div>`;

/* ---------- escáner ---------- */
let flujo, lazo = 0, alLeer;
async function escanear(cb) {
  alLeer = cb; $("camMsg").textContent = "Apunta al código de barras"; $("camCod").value = ""; $("cam").showModal();
  const n = ++lazo;
  try {
    if (!navigator.mediaDevices) throw Error("La cámara solo funciona en una dirección https");
    const f = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } });
    if (n !== lazo) { f.getTracks().forEach(t => t.stop()); return; }
    flujo = f; $("video").srcObject = f; await $("video").play();
    const leer = await lector(); let ult = "", tUlt = 0;
    while (n === lazo) {
      const s = await leer($("video")).catch(() => null);
      if (n !== lazo) break;
      // El mismo código cuenta otra vez solo si dejó de verse durante 1.5 s.
      if (s) { if (s !== ult || Date.now() - tUlt > 1500) recibir(s); ult = s; tUlt = Date.now(); }
      await new Promise(r => setTimeout(r, 120));
    }
  } catch (e) { if (n === lazo) $("camMsg").textContent = e.name === "NotAllowedError" ? "No hay permiso para usar la cámara. Escribe el código." : "Cámara no disponible. " + (e.name === "Error" ? e.message : "Escribe el código."); }
}
function recibir(s) {
  s = s.trim().toUpperCase(); navigator.vibrate?.(60);
  const m = alLeer(s); if (m) $("camMsg").textContent = m;
}
const finCam = () => { lazo++; flujo?.getTracks().forEach(t => t.stop()); flujo = null; if ($("cam").open) $("cam").close(); };
// Android trae un lector propio (BarcodeDetector). Si no está, se usa la biblioteca ZXing incluida.
async function lector() {
  try {
    if ("BarcodeDetector" in self && (await BarcodeDetector.getSupportedFormats()).includes("code_128")) {
      const d = new BarcodeDetector({ formats: ["code_128"] }); return async v => (await d.detect(v))[0]?.rawValue;
    }
  } catch {}
  if (!self.ZXing) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "lib/zxing.min.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
  const Z = self.ZXing, r = new Z.MultiFormatReader(), cv = document.createElement("canvas");
  r.setHints(new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128]], [Z.DecodeHintType.TRY_HARDER, true]]));
  return async v => {
    if (!v.videoWidth) return null;
    cv.width = v.videoWidth; cv.height = v.videoHeight; cv.getContext("2d", { willReadFrequently: true }).drawImage(v, 0, 0);
    try { return r.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))).getText(); } catch { return null; }
  };
}
$("camForm").addEventListener("submit", e => { e.preventDefault(); if ($("camCod").value.trim()) recibir($("camCod").value); $("camCod").value = ""; });
$("camFin").addEventListener("click", finCam); $("cam").addEventListener("close", finCam);

/* ---------- vistas ---------- */
const VISTAS = { vender: "Vender", inventario: "Inventario", pedidos: "Pedidos", gastos: "Gastos", resumen: "Resumen" };
function pintar() {
  const act = document.activeElement?.id, pos = document.activeElement?.selectionStart;
  if (!esAdmin()) vista = "vender";
  const sinSubir = Object.values(pend).some(Boolean);
  const est = !enNube ? "Modo de prueba: los datos viven solo en este teléfono" : (navigator.onLine ? (sinSubir ? "Subiendo cambios…" : "Sincronizado") : "Sin internet: todo se guarda y se sube después");
  $("cab").innerHTML = `<h1>${h(negocio)}<small>${est}</small></h1><button data-a="ajustes">${esAdmin() ? "Ajustes" : h(yo.nombre)}</button>`;
  $("nav").innerHTML = esAdmin() ? Object.entries(VISTAS).map(([k, t]) => `<button data-a="ir" data-id="${k}"${k === vista ? ' aria-current="page"' : ""}>${t}</button>`).join("") : "";
  $("vista").innerHTML = V[vista]();
  if (act && act !== document.activeElement?.id && $("vista").querySelector("#" + CSS.escape(act))) { $(act).focus(); try { $(act).setSelectionRange(pos, pos); } catch {} }
}
let rafP; const repinta = () => { cancelAnimationFrame(rafP); rafP = requestAnimationFrame(pintar); };

const filtros = () => `<input id="busca" type="search" placeholder="Buscar por nombre o código" value="${h(busca)}" aria-label="Buscar">
  <div class="chips">${[["", "Todas"], ...cats().map(c => [c.id, c.nombre])].map(([k, t]) => `<button data-a="cat" data-id="${h(k)}" aria-pressed="${k === cat}">${h(t)}</button>`).join("")}</div>`;
const visibles = () => prods().filter(p => (!cat || p.cat === cat) && (!busca || norm(p.nombre + " " + p.id).includes(norm(busca))));
const seg = (k, xs) => `<div class="chips">${xs.map(([id, t]) => `<button data-a="${k}" data-id="${id}" aria-pressed="${id === (k === "sub" ? sub : per.tipo)}">${t}</button>`).join("")}</div>`;
const items = () => Object.entries(carrito).filter(([s]) => D.productos[s]).map(([sku, cant]) => ({ sku, cant, nombre: D.productos[sku].nombre, precio: D.productos[sku].precio || 0 }));
const totalCar = () => K.r2(items().reduce((s, x) => s + x.cant * x.precio, 0));

// Forma de pago de una venta como lista de [método, importe]. Una venta normal tiene un solo método;
// la entrega de un pedido puede tener varios, por ejemplo anticipo en efectivo y saldo con tarjeta.
function pagosDe(v) {
  const ps = (D.pedidos[v.pedidoId]?.pagos || []).filter(x => x.monto > 0);
  if (v.cancelada || !ps.length) return [[v.metodo, v.total]];
  const g = {}; for (const x of ps) g[x.metodo] = K.r2((g[x.metodo] || 0) + x.monto);
  return Object.entries(g);
}

const V = {
  vender() {
    const cab = seg("sub", [["nueva", "Nueva venta"], ["hist", esAdmin() ? "Ventas registradas" : "Mis ventas"]]);
    if (sub === "hist") {
      const todas = arr("ventas").sort((a, b) => b.ts - a.ts), hoy = todas.filter(v => v.fecha === K.fechaLocal() && !v.cancelada);
      const vs = todas.filter(v => !pago || pagosDe(v).some(([m]) => m === pago)).slice(0, 200);
      const hoyEn = m => K.r2(hoy.flatMap(pagosDe).reduce((s, [k, x]) => s + (k === m ? x : 0), 0));
      return cab + `<section><h3>Forma de pago</h3><div class="chips" style="margin-top:6px">${[["", "Todas"], ...METODOS].map(([k, t]) => `<button data-a="pago" data-id="${k}" aria-pressed="${k === pago}">${t}</button>`).join("")}</div></section>
        <div><p class="nota">Vendido hoy${pago ? `: ${pago.toLowerCase()}` : ""}</p><p class="total">${$$(pago ? hoyEn(pago) : hoy.reduce((s, v) => s + v.total, 0))}</p>${pago ? "" : `<table class="cta">${METODOS.map(([k, t]) => `<tr><td>${t}</td><td>${$$(hoyEn(k))}</td></tr>`).join("")}</table>`}</div><ul class="lista">${vs.map(v => `<li class="boton" data-a="verVenta" data-id="${h(v.id)}" tabindex="0"><div class="t"><b>${h(v.items.map(x => (x.cant > 1 ? x.cant + " " : "") + x.nombre).join(", "))}</b><small>${fFecha(v.fecha)}, ${hora(v.ts)}, ${h(v.vendedor)}</small></div><div class="n"><b>${$$(v.total)}</b><small>${v.cancelada ? '<span class="mal">Cancelada</span>, ' : ""}${h(pagosDe(v).map(([m]) => m).join(" + "))}</small></div></li>`).join("") || `<li class="vacio">${pago ? "No hay ventas con esta forma de pago." : "Aún no hay ventas."}</li>`}</ul>`;
    }
    const it = items();
    return cab + `<button class="pri" data-a="scanVenta" style="min-height:58px;font-size:18px">Escanear producto</button>
      ${it.length ? `<section class="carrito"><h2>Venta en curso</h2><ul class="lista">${it.map(x => `<li>${mini({ id: x.sku, nombre: x.nombre })}<div class="t"><b>${h(x.nombre)}</b><small>${$$(x.precio)} c/u${x.cant > D.productos[x.sku].stock ? ` <span class="mal">Solo hay ${D.productos[x.sku].stock} en inventario</span>` : ""}</small></div><div class="cant"><button data-a="menos" data-id="${h(x.sku)}" aria-label="Quitar uno">−</button><span>${x.cant}</span><button data-a="mas" data-id="${h(x.sku)}" aria-label="Agregar uno">+</button></div></li>`).join("")}</ul>
        <div class="fila" style="margin-top:12px"><div class="x total">${$$(totalCar())}</div><button class="sec" data-a="vaciar">Vaciar</button><button class="pri" data-a="cobrar">Cobrar</button></div></section>` : ""}
      ${sinCatalogo()}${filtros()}
      <ul class="lista">${visibles().map(p => `<li class="boton" data-a="agregar" data-id="${h(p.id)}" tabindex="0">${mini(p)}<div class="t"><b>${h(p.nombre)}</b><small>${p.precio == null ? '<span class="mal">Sin precio</span>' : $$(p.precio)}</small></div><div class="stock ${p.stock <= 0 ? "bajo" : ""}">${p.stock}<small style="display:block;font-weight:400;font-size:13px">en stock</small></div></li>`).join("") || '<li class="vacio">No hay productos que coincidan.</li>'}</ul>`;
  },
  inventario() {
    const ps = prods(), falta = ps.filter(p => p.precio == null || !D.costos[p.id]).length;
    const valor = ps.reduce((s, p) => s + Math.max(0, p.stock) * (costoDe(p.id)?.total || 0), 0);
    return `<div class="fila"><h2 class="x">${ps.reduce((s, p) => s + p.stock, 0)} piezas en ${ps.length} productos</h2></div><p class="nota">Valor del inventario a costo: ${$$(valor)}</p>
      ${falta ? `<div class="banda">A ${falta} productos les falta precio o costo. Sin precio no se pueden vender; sin costo la utilidad sale inflada.<br><button data-a="captura">Completar datos</button></div>` : ""}
      ${sinCatalogo()}
      <div class="fila"><button class="pri x" data-a="scanInv">Escanear</button><button class="x" data-a="nuevoProd">Nuevo producto</button><button class="x" data-a="etiquetas">Etiquetas</button></div>
      ${ps.length ? '<button class="sec" data-a="excel">Descargar inventario en Excel</button>' : ""}
      ${filtros()}<ul class="lista">${visibles().map(p => { const c = costoDe(p.id); return `<li class="boton" data-a="verProd" data-id="${h(p.id)}" tabindex="0">${mini(p)}<div class="t"><b>${h(p.nombre)}</b><small>${h(p.id)}, ${p.precio == null ? "sin precio" : $$(p.precio)}${c ? `, costo ${$$(c.total)}` : ", sin costo"}</small></div><div class="stock ${p.stock <= p.minimo ? "bajo" : ""}">${p.stock}<small style="display:block;font-weight:400;font-size:13px">${p.stock <= p.minimo ? "reponer" : "en stock"}</small></div></li>`; }).join("") || '<li class="vacio">No hay productos que coincidan.</li>'}</ul>`;
  },
  pedidos() {
    const ps = arr("pedidos"), ab = ps.filter(p => !["entregado", "cancelado"].includes(p.estado)).sort((a, b) => (a.entrega || "9").localeCompare(b.entrega || "9"));
    const ce = ps.filter(p => ["entregado", "cancelado"].includes(p.estado)).sort((a, b) => b.ts - a.ts).slice(0, 50), hoy = K.fechaLocal();
    const li = p => `<li class="boton" data-a="verPed" data-id="${h(p.id)}" tabindex="0"><div class="t"><b>${h(p.pieza)}${p.cant > 1 ? ` × ${p.cant}` : ""}</b><small>${h(p.cliente)}, ${p.estado === "cancelado" ? "cancelado" : `<span class="${p.estado !== "entregado" && p.entrega && p.entrega < hoy ? "mal" : ""}">entrega ${fFecha(p.entrega)}</span>`}</small></div><div class="n"><b>${ESTADOS[p.estado]}</b><small>${p.estado === "cancelado" ? "" : K.saldo(p) > 0 ? "debe " + $$(K.saldo(p)) : "pagado"}</small></div></li>`;
    return `<div class="fila"><h2 class="x">${ab.length ? `${ab.length} ${ab.length === 1 ? "pedido abierto" : "pedidos abiertos"}` : "Sin pedidos abiertos"}</h2><button class="pri" data-a="nuevoPed">Nuevo pedido</button></div>
      ${ab.length ? `<p class="nota">Por cobrar: ${$$(ab.reduce((s, p) => s + Math.max(0, K.saldo(p)), 0))}</p>` : '<p class="nota">Registra aquí lo que te encargan: anticipo, fecha de entrega y avance.</p>'}<ul class="lista">${ab.map(li).join("")}</ul>${ce.length ? `<h3>Cerrados</h3><ul class="lista">${ce.map(li).join("")}</ul>` : ""}`;
  },
  gastos() {
    const [i, f, t] = rango(), gs = arr("gastos").filter(g => g.fecha >= i && g.fecha <= f).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.ts - a.ts);
    return periodo(t) + `<div class="fila"><div class="x"><p class="nota">Gastado en el periodo</p><p class="total">${$$(gs.reduce((s, g) => s + g.monto, 0))}</p></div><button class="pri" data-a="nuevoGasto">Registrar gasto</button></div>
      <ul class="lista">${gs.map(g => `<li class="boton" data-a="verGasto" data-id="${h(g.id)}" tabindex="0"><div class="t"><b>${h(g.concepto)}</b><small>${fFecha(g.fecha)}, ${g.tipo === "material" ? "compra de material" : "gasto de operación"}</small></div><div class="n"><b>${$$(g.monto)}</b></div></li>`).join("") || '<li class="vacio">No hay gastos en este periodo.</li>'}</ul>`;
  },
  resumen() {
    const [i, f, t] = rango(), R = K.resultados(fuente(), i, f), mx = R.porProducto[0]?.ingreso || 1;
    const fila = (a, b, ay = "", s = "") => `<tr class="${s}"><td>${a}${ay ? `<small>${ay}</small>` : ""}</td><td>${$$(b)}</td></tr>`;
    return periodo(t) + `<section class="res"><p>Utilidad de operación</p><p class="g">${$$(R.uOperacion)}</p><p>${R.nVentas} ${R.nVentas === 1 ? "venta" : "ventas"}, ${R.piezas} ${R.piezas === 1 ? "pieza" : "piezas"}</p></section>
      ${R.sinCosto.length ? `<div class="banda">La utilidad está inflada: se vendió sin costo registrado ${h(R.sinCosto.join(", "))}. Captura el costo y se recalcula.</div>` : ""}
      <section><h3>Resultado del periodo</h3><table class="cta">${fila("Ingresos", R.ingresos, R.retenido ? `Incluye ${$$(R.retenido)} de anticipos retenidos` : "")}${fila("− Material de lo vendido", R.material)}${fila("− Trabajo de lo vendido", R.trabajo, "Horas × tarifa")}${fila("= Utilidad bruta", R.uBruta, "", "s")}${fila("− Gastos de operación", R.operacion)}${fila("= Utilidad de operación", R.uOperacion, "Lo que queda después de pagar el trabajo", "s")}${fila("Utilidad más trabajo", R.conTrabajo, "Lo que gana en total quien teje y es dueña del negocio")}</table></section>
      <section><h3>Dinero que entró y salió</h3><table class="cta">${fila("Cobrado", R.cobrado, "Ventas y anticipos recibidos")}${fila("− Gastos de operación", R.operacion)}${fila("− Compras de material", R.compraMaterial, "No se resta en la utilidad: ahí ya cuenta el material de cada pieza vendida")}${fila("= Flujo de efectivo", R.flujo, "", "s")}</table></section>
      ${R.porProducto.length ? `<section><h3>Lo que más vende</h3><ul class="lista">${R.porProducto.slice(0, 10).map(p => `<li><div class="t"><b>${h(p.nombre)}</b><div class="barra"><i style="width:${Math.max(0, 100 * p.ingreso / mx)}%"></i></div></div><div class="n"><b>${$$(p.ingreso)}</b><small>${p.cant} pzas</small></div></li>`).join("")}</ul></section>` : ""}`;
  },
};
const sinCatalogo = () => esAdmin() && listo.has("categorias") && !cats().length ? `<div class="banda">El catálogo está vacío.<br><button data-a="sembrar">Cargar los 20 productos iniciales</button></div>` : "";
const fuente = () => ({ ventas: arr("ventas"), gastos: arr("gastos"), pedidos: arr("pedidos"), costos: D.costos, tarifas: tarifas() });
function rango() {
  const [a, m] = per.f.split("-").map(Number);
  if (per.tipo === "dia") return [per.f, per.f, fFecha(per.f)];
  if (per.tipo === "anio") return [`${a}-01-01`, `${a}-12-31`, String(a)];
  const t = new Date(a, m - 1, 1).toLocaleDateString("es-MX", { month: "long", year: "numeric" });
  return [per.f.slice(0, 7) + "-01", K.fechaLocal(new Date(a, m, 0, 12).getTime()), t[0].toUpperCase() + t.slice(1)];
}
const periodo = t => seg("per", [["dia", "Día"], ["mes", "Mes"], ["anio", "Año"]]) + `<div class="fila nw"><button data-a="antes" aria-label="Periodo anterior">‹</button><h2 class="x" style="text-align:center">${t}</h2><button data-a="desp" aria-label="Periodo siguiente">›</button></div>`;
const mover = n => { const [a, m, d] = per.f.split("-").map(Number); per.f = K.fechaLocal((per.tipo === "dia" ? new Date(a, m - 1, d + n, 12) : per.tipo === "mes" ? new Date(a, m - 1 + n, 1, 12) : new Date(a + n, 0, 1, 12)).getTime()); pintar(); };
const ESTADOS = { pendiente: "Pendiente", proceso: "Tejiendo", listo: "Listo", entregado: "Entregado", cancelado: "Cancelado" };
const METODOS = [["Efectivo", "Efectivo"], ["Transferencia", "Transferencia"], ["Tarjeta", "Tarjeta"]];

/* ---------- acciones ---------- */
function agregar(sku) {
  const p = D.productos[sku];
  if (!p || !p.activo) return `El código ${sku} no existe`;
  if (p.precio == null) return `${p.nombre} no tiene precio todavía`;
  carrito[sku] = (carrito[sku] || 0) + 1; pintar();
  return `${p.nombre}: ${carrito[sku]} en la venta. Total ${$$(totalCar())}`;
}
const guardaCosto = (sku, material, horas) => ({ t: "set", c: "costos", id: sku, d: { hist: K.agregarHist(D.costos[sku]?.hist, { desde: Date.now(), material, horas }) } });
const costoIgual = (sku, m, hr) => { const c = K.vigente(D.costos[sku]?.hist, Date.now()); return c && c.material === m && c.horas === hr; };

const A = {
  cerrar, ir(id) { vista = id; busca = ""; cat = ""; pintar(); scrollTo(0, 0); },
  cat(id) { cat = id; pintar(); }, sub(id) { sub = id; pago = ""; pintar(); }, pago(id) { pago = id; pintar(); },
  per(id) { per.tipo = id; pintar(); }, antes: () => mover(-1), desp: () => mover(1),
  agregar(id) { const m = agregar(id); if (!carrito[id]) aviso(m); }, mas(id) { carrito[id]++; pintar(); },
  menos(id) { if (--carrito[id] <= 0) delete carrito[id]; pintar(); },
  async vaciar() { if (await confirmar("¿Vaciar la venta en curso?")) { carrito = {}; pintar(); } },
  scanVenta: () => escanear(agregar),
  scanInv: () => escanear(s => { if (!D.productos[s]) return `El código ${s} no existe`; finCam(); A.verProd(s); }),

  cobrar() {
    const T = totalCar();
    dialogo(`<h2>Cobrar ${$$(T)}</h2><label>Forma de pago<select name="metodo" id="f-metodo">${opc(METODOS)}</select></label>
      ${esAdmin() ? campo("desc", "Descuento en pesos", "", DEC) : ""}${campo("rec", "Recibido en efectivo", "", DEC, "Opcional, para calcular el cambio")}<p id="cambio" class="total" aria-live="polite">${$$(T)}</p>${pie("Registrar venta")}`, d => {
      const desc = num(d.desc) || 0; if (desc < 0 || desc > T) return err("El descuento debe estar entre 0 y el total.");
      const it = items(); if (!it.length) return err("La venta está vacía.");
      const id = uid(), ts = Date.now();
      const ok = aplicar([{ t: "set", c: "ventas", id, d: { ts, fecha: K.fechaLocal(ts), uid: yo.uid, vendedor: yo.nombre, metodo: d.metodo, items: it, cant: Object.fromEntries(it.map(x => [x.sku, x.cant])), descuento: desc, total: K.r2(T - desc), cancelada: false, pedidoId: null } },
        ...it.map(x => ({ t: "upd", c: "productos", id: x.sku, d: { stock: inc(-x.cant), ultimaVenta: id } }))]);
      if (!ok) return false;
      carrito = {}; aviso(`Venta registrada: ${$$(T - desc)}`); pintar();
    });
    const c = () => { const f = num($("f-desc")?.value) || 0, r = num($("f-rec").value), t = K.r2(T - f); $("cambio").textContent = r == null ? $$(t) : r < t ? `Faltan ${$$(t - r)}` : `Cambio ${$$(r - t)}`; };
    $("f-rec").oninput = c; if ($("f-desc")) $("f-desc").oninput = c;
  },
  verVenta(id) {
    const v = D.ventas[id];
    dialogo(`<h2>${$$(v.total)}</h2><p class="nota">${fFecha(v.fecha)}, ${hora(v.ts)}. ${h(v.vendedor)}${v.cancelada ? ". Cancelada" : ""}</p><ul class="lista">${v.items.map(x => `<li><div class="t"><b>${h(x.nombre)}</b><small>${x.cant} × ${$$(x.precio)}</small></div><div class="n">${$$(x.cant * x.precio)}</div></li>`).join("")}${v.descuento ? `<li><div class="t">Descuento</div><div class="n">${$$(-v.descuento)}</div></li>` : ""}</ul>
      <h3>Forma de pago</h3><table class="cta">${pagosDe(v).map(([m, x]) => `<tr><td>${h(m)}</td><td>${$$(x)}</td></tr>`).join("")}</table>
      <div class="pie">${esAdmin() && !v.cancelada ? `<button type="button" class="sec mal" data-a="cancVenta" data-id="${h(id)}">Cancelar venta</button>` : ""}<button type="button" class="pri" data-a="cerrar">Cerrar</button></div>`);
  },
  async cancVenta(id) {
    const v = D.ventas[id];
    if (v.cancelada || !await confirmar(v.pedidoId ? "¿Cancelar esta entrega? El pedido vuelve a estar listo y conserva sus pagos." : "¿Cancelar esta venta? Las piezas regresan al inventario y el importe deja de contar.", "Cancelar venta", "Volver")) return;
    const ops = [{ t: "upd", c: "ventas", id, d: { cancelada: true } }];
    if (v.pedidoId) { if (D.pedidos[v.pedidoId]) ops.push({ t: "upd", c: "pedidos", id: v.pedidoId, d: { estado: "listo" } }); }
    else for (const x of v.items) if (D.productos[x.sku]) ops.push({ t: "upd", c: "productos", id: x.sku, d: { stock: inc(x.cant) } }, mov(x.sku, x.cant, "cancelación de venta"));
    if (aplicar(ops)) { cerrar(); aviso("Venta cancelada"); }
  },

  verProd(id) {
    const p = D.productos[id], c = costoDe(id), u = urlFoto(id);
    dialogo(`<h2>${h(p.nombre)}</h2>${u ? `<img class="foto" src="${u}" alt="Foto de ${h(p.nombre)}">` : ""}${botonesFoto(id, u)}<p class="nota">${h(D.categorias[p.cat]?.nombre)}. ${p.precio == null ? "Sin precio" : "Precio " + $$(p.precio)}${c ? `. Costo ${$$(c.total)} (material ${$$(c.material)}, trabajo ${$$(c.trabajo)})` : ". Sin costo"}${c && p.precio ? `. Deja ${$$(p.precio - c.total)} por pieza` : ""}</p>
      <div class="cod">${barras(id)}</div><p><span class="total">${p.stock}</span> en inventario</p>
      <div class="dos">${campo("n", "Piezas", "", ENT)}<label>Operación<select name="op" id="f-op">${opc([["mas", "Entraron (tejidas)"], ["menos", "Salieron (regalo, merma)"], ["conteo", "Conteo: hay esta cantidad"]])}</select></label></div>${campo("nota", "Nota")}
      <div class="pie"><button type="button" class="sec" data-a="kardex" data-id="${h(id)}">Movimientos</button><button type="button" class="sec" data-a="editProd" data-id="${h(id)}">Editar</button><button type="button" class="sec" data-a="cerrar">Cerrar</button><button class="pri">Registrar</button></div>`, d => {
      const n = num(d.n); if (n == null || !Number.isInteger(n) || n < 0 || (d.op !== "conteo" && n === 0)) return err("Escribe un número entero de piezas.");
      const delta = d.op === "mas" ? n : d.op === "menos" ? -n : n - D.productos[id].stock;
      if (!delta) { aviso("El conteo coincide con el inventario"); return; }
      if (!aplicar([{ t: "upd", c: "productos", id, d: { stock: inc(delta) } }, mov(id, delta, { mas: "entrada", menos: "salida", conteo: "ajuste por conteo" }[d.op], d.nota.trim())])) return false;
      aviso(`${p.nombre}: ${D.productos[id].stock} en inventario`);
    });
  },
  foto(id, modo) {
    pedirFoto(modo, img => {
      if (!id) { fotoNueva = img; const v = $("f-vista"); if (v) { v.src = img; v.hidden = false; } return; }
      if (aplicar([{ t: "set", c: "fotos", id, d: { img } }])) { if ($("dlg").open) A.verProd(id); aviso("Foto guardada"); }
    });
  },
  async quitarFoto(id) { if (await confirmar("¿Quitar la foto de este producto?", "Quitar", "Volver") && aplicar([{ t: "del", c: "fotos", id }])) A.verProd(id); },
  kardex(id) {
    const ms = [...arr("movimientos").filter(m => m.sku === id).map(m => ({ ts: m.ts, d: m.delta, t: m.tipo + (m.nota ? `: ${m.nota}` : ""), por: m.por })),
      ...arr("ventas").filter(v => v.cant?.[id]).map(v => ({ ts: v.ts, d: -v.cant[id], t: "venta" + (v.cancelada ? " (cancelada después)" : ""), por: v.vendedor }))].sort((a, b) => b.ts - a.ts);
    const s = ms.reduce((a, m) => a + m.d, 0), st = D.productos[id].stock;
    dialogo(`<h2>Movimientos de ${h(D.productos[id].nombre)}</h2><p class="${s === st ? "nota" : "err"}">${s === st ? `La suma de movimientos da ${s}, igual que el inventario.` : `La suma de movimientos da ${s} y el inventario dice ${st}. Haz un conteo físico.`}</p>
      <ul class="lista">${ms.slice(0, 200).map(m => `<li><div class="t"><b>${h(m.t)}</b><small>${fFecha(K.fechaLocal(m.ts))}, ${hora(m.ts)}, ${h(m.por)}</small></div><div class="n"><b class="${m.d < 0 ? "mal" : "bien"}">${m.d > 0 ? "+" : ""}${m.d}</b></div></li>`).join("") || '<li class="vacio">Sin movimientos.</li>'}</ul><div class="pie"><button type="button" class="pri" data-a="cerrar">Cerrar</button></div>`);
  },
  nuevoProd: () => formProd(null), editProd: id => formProd(id),
  async archivar(id) {
    if (await confirmar(`¿Quitar ${D.productos[id].nombre} del catálogo? Sus ventas anteriores se conservan y su código no se reutiliza.`, "Quitar", "Volver") && aplicar([{ t: "upd", c: "productos", id, d: { activo: false } }])) { delete carrito[id]; cerrar(); }
  },
  captura() {
    const w = K.vigente(tarifas(), Date.now())?.valor;
    dialogo(`<h2>Completar datos</h2><p class="nota">Costo = material + horas × tarifa. Media hora se escribe 0.5. Puedes dejar vacío lo que no sepas y volver después.</p>${campo("tarifa", "Tarifa por hora de trabajo", w ?? "", DEC)}
      ${prods().map(p => { const c = K.vigente(D.costos[p.id]?.hist, Date.now()), i = (n, t, v, a) => `<label>${t}<input name="${n}-${p.id}" id="f-${n}-${p.id}" value="${h(v ?? "")}" ${a}></label>`; return `<div class="cap"><b>${h(p.nombre)}</b><div class="g">${i("st", "Existencia", p.stock, ENT)}${i("pr", "Precio $", p.precio, DEC)}${i("ma", "Material $", c?.material, DEC)}${i("ho", "Horas", c?.horas, DEC)}</div></div>`; }).join("")}${pie()}`, d => {
      const ops = [], inicial = Object.fromEntries(prods().map(p => [p.id, p]));
      for (const [k, v] of Object.entries(d)) if (v.trim() && (num(v) == null || num(v) < 0)) { $("f-" + k)?.focus(); return err("Hay un número que no es válido."); }
      if (!d.tarifa.trim() && Object.keys(d).some(k => k.startsWith("ho-") && num(d[k]) > 0)) return err("Falta la tarifa por hora.");
      if (d.tarifa.trim() && num(d.tarifa) !== w) ops.push(opTarifa(num(d.tarifa)));
      for (const p of Object.values(inicial)) {
        const st = num(d["st-" + p.id]), pr = num(d["pr-" + p.id]), ma = num(d["ma-" + p.id]), ho = num(d["ho-" + p.id]), u = {};
        if (d["st-" + p.id] === undefined) continue;
        if (st != null && !Number.isInteger(st)) return err(`La existencia de ${p.nombre} debe ser un número entero.`);
        if ((ma == null) !== (ho == null)) return err(`${p.nombre}: captura material y horas juntos (usa 0 si no aplica).`);
        if (pr !== p.precio) u.precio = pr;
        if (st != null && st !== p.stock) { u.stock = inc(st - p.stock); ops.push(mov(p.id, st - p.stock, "ajuste por conteo", "captura rápida")); }
        if (Object.keys(u).length) ops.push({ t: "upd", c: "productos", id: p.id, d: u });
        if (ma != null && !costoIgual(p.id, ma, ho)) ops.push(guardaCosto(p.id, ma, ho));
      }
      if (ops.length && !aplicar(ops)) return false;
      aviso("Datos guardados");
    });
  },
  sembrar() {
    if (cats().length) return;
    const ops = [];
    CATALOGO.forEach((c, i) => {
      const id = c.prefijo.toLowerCase(); ops.push({ t: "set", c: "categorias", id, d: { nombre: c.nombre, prefijo: c.prefijo, orden: i } });
      c.productos.forEach((n, j) => ops.push({ t: "set", c: "productos", id: c.prefijo + String(j + 1).padStart(3, "0"), d: { nombre: n, cat: id, precio: null, stock: 0, minimo: 2, activo: true } }));
    });
    aplicar(ops);
  },

  etiquetas() {
    dialogo(`<h2>Etiquetas con código de barras</h2><p class="nota">Hoja tamaño carta, 3 columnas y 9 filas. Imprime al 100 %, sin ajustar a la página.</p><label class="chk"><input type="checkbox" name="precio" id="f-precio"> Incluir el precio</label>
      <ul class="lista">${prods().map(p => `<li><div class="t"><b>${h(p.nombre)}</b><small>${h(p.id)}</small></div><input style="width:84px" name="q-${p.id}" id="f-q-${p.id}" value="${Math.max(0, p.stock)}" ${ENT} aria-label="Etiquetas de ${h(p.nombre)}"></li>`).join("")}</ul>${pie("Imprimir")}`, d => {
      const xs = prods().flatMap(p => Array(Math.min(500, Math.max(0, Math.trunc(num(d["q-" + p.id]) || 0)))).fill(p));
      if (!xs.length) return err("Indica cuántas etiquetas quieres de al menos un producto.");
      $("hoja").innerHTML = xs.map(p => `<div class="eti"><b>${h(p.nombre)}</b>${barras(p.id, true)}${h(p.id)}${d.precio && p.precio != null ? ` &nbsp; ${$$(p.precio)}` : ""}</div>`).join("");
      cerrar(); setTimeout(() => print(), 150);
    });
  },

  nuevoPed: () => formPed(null), editPed: id => formPed(id),
  verPed(id) {
    const p = { id, ...D.pedidos[id] }, ab = !["entregado", "cancelado"].includes(p.estado), b = (a, t, c = "sec", v = "") => `<button type="button" class="${c}" data-a="${a}" data-id="${h(id)}" data-v="${v}">${t}</button>`;
    dialogo(`<h2>${h(p.pieza)}${p.cant > 1 ? ` × ${p.cant}` : ""}</h2><p class="nota">${h(p.cliente)}${p.contacto ? `, ${h(p.contacto)}` : ""}. Entrega ${fFecha(p.entrega)}. ${ESTADOS[p.estado]}.</p>${p.nota ? `<p style="white-space:pre-wrap">${h(p.nota)}</p>` : ""}
      <table class="cta"><tr><td>Precio acordado</td><td>${$$(p.precio)}</td></tr>${p.pagos.map(x => `<tr><td>${x.monto < 0 ? "Devolución" : "Pago"}<small>${fFecha(x.fecha)}, ${h(x.metodo)}</small></td><td>${$$(-x.monto)}</td></tr>`).join("")}${p.estado === "cancelado" ? "" : `<tr class="s"><td>Saldo</td><td>${$$(K.saldo(p))}</td></tr>`}</table>
      ${ab ? `<div class="chips">${["pendiente", "proceso", "listo"].map(e => `<button type="button" data-a="estPed" data-id="${h(id)}" data-v="${e}" aria-pressed="${e === p.estado}">${ESTADOS[e]}</button>`).join("")}</div><div class="pie">${b("cancPed", "Cancelar pedido", "sec mal")}${b("editPed", "Editar")}${K.saldo(p) > 0 ? b("pagoPed", "Registrar pago") : ""}${b("entregar", "Entregar", "pri")}</div>` : ""}<div class="pie"><button type="button" class="sec" data-a="cerrar">Cerrar</button></div>`);
  },
  estPed(id, v) { if (aplicar([{ t: "upd", c: "pedidos", id, d: { estado: v } }])) A.verPed(id); },
  pagoPed(id) {
    const p = D.pedidos[id];
    dialogo(`<h2>Pago de ${h(p.cliente)}</h2>${campo("m", "Cantidad", K.saldo(p), DEC)}<label>Forma de pago<select name="metodo">${opc(METODOS)}</select></label>${pie()}`, d => {
      const m = num(d.m); if (!(m > 0) || m > K.saldo(D.pedidos[id])) return err(`Escribe una cantidad entre 0 y ${$$(K.saldo(D.pedidos[id]))}.`);
      return aplicar([{ t: "upd", c: "pedidos", id, d: { pagos: [...D.pedidos[id].pagos, { fecha: K.fechaLocal(), monto: K.r2(m), metodo: d.metodo }] } }]);
    });
  },
  entregar(id) {
    const p = D.pedidos[id], s = K.saldo(p);
    dialogo(`<h2>Entregar pedido</h2><p>${s > 0 ? `Se cobra el saldo de <b>${$$(s)}</b> y se registra la venta por ${$$(p.precio)}.` : `Ya está pagado. Se registra la venta por ${$$(p.precio)}.`}</p>${s > 0 ? `<label>Forma de pago<select name="metodo">${opc(METODOS)}</select></label>` : ""}${pie("Entregar")}`, d => {
      const ts = Date.now(), fecha = K.fechaLocal(ts), metodo = d.metodo || p.pagos.at(-1)?.metodo || "Efectivo";
      if (!aplicar([{ t: "upd", c: "pedidos", id, d: { estado: "entregado", pagos: s > 0 ? [...p.pagos, { fecha, monto: s, metodo }] : p.pagos } },
        { t: "set", c: "ventas", id: uid(), d: { ts, fecha, uid: yo.uid, vendedor: yo.nombre, metodo, items: [{ sku: null, nombre: p.pieza, cant: p.cant, precio: p.precio / p.cant }], cant: {}, descuento: 0, total: p.precio, cancelada: false, pedidoId: id } }])) return false;
      aviso("Pedido entregado");
    });
  },
  async cancPed(id) {
    const p = D.pedidos[id], pg = K.pagado(p); let dev = false;
    if (!await confirmar("¿Cancelar este pedido?", "Cancelar pedido", "Volver")) return;
    if (pg > 0) { dev = await confirmar(`El cliente pagó ${$$(pg)}. ¿Se le devuelve?`, "Sí, se devuelve", "No, se conserva"); if (dev === null) return; }
    const fecha = K.fechaLocal();
    if (aplicar([{ t: "upd", c: "pedidos", id, d: { estado: "cancelado", fechaCancel: fecha, pagos: dev ? [...p.pagos, { fecha, monto: -pg, metodo: "Devolución" }] : p.pagos } }])) cerrar();
  },

  nuevoGasto: () => formGasto(null), verGasto: id => formGasto(id),
  async borrarGasto(id) { if (await confirmar("¿Borrar este gasto? No se puede deshacer.", "Borrar", "Volver") && aplicar([{ t: "del", c: "gastos", id }])) cerrar(); },

  ajustes() {
    if (!esAdmin()) return dialogo(`<h2>${h(yo.nombre)}</h2><p class="nota">Acceso: registro de ventas.</p><div class="pie">${enNube ? '<button type="button" class="sec" data-a="salir">Cerrar sesión</button>' : '<button type="button" class="sec" data-a="probar" data-id="admin">Volver a vista de dueña</button>'}<button type="button" class="pri" data-a="cerrar">Cerrar</button></div>`);
    const w = K.vigente(tarifas(), Date.now())?.valor;
    dialogo(`<h2>Ajustes</h2>${campo("tarifa", "Tarifa por hora de trabajo", w ?? "", DEC, "Al cambiarla, las ventas anteriores conservan la tarifa que tenían.")}<button class="pri">Guardar tarifa</button>
      <h3>Categorías</h3><ul class="lista">${cats().map(c => `<li><div class="t"><b>${h(c.nombre)}</b><small>Códigos ${h(c.prefijo)}…</small></div></li>`).join("")}</ul><button type="button" data-a="nuevaCat">Agregar categoría</button>
      <h3>Personas</h3>${enNube ? `<ul class="lista">${arr("usuarios").map(u => `<li><div class="t"><b>${h(u.nombre)}</b><small>${h(u.correo)}</small></div>${u.id === yo.uid ? "Tú" : `<select style="width:150px" data-rol="${h(u.id)}" aria-label="Permiso de ${h(u.nombre)}">${opc([["pendiente", "Sin acceso"], ["ventas", "Solo ventas"], ["admin", "Todo"]], u.rol)}</select>`}</li>`).join("")}</ul><p class="nota">Cada persona crea su cuenta desde su teléfono y aquí le das permiso.</p>` : '<p class="nota">Las cuentas funcionan al conectar la nube (LEEME.md).</p><button type="button" data-a="probar" data-id="ventas">Probar como vendedora</button>'}
      <h3>Datos</h3><div class="fila"><button type="button" class="x" data-a="csv">Ventas en CSV</button><button type="button" class="x" data-a="respaldo">Guardar respaldo</button><button type="button" class="x" data-a="restaurar">Cargar respaldo</button></div>
      <div class="pie">${enNube ? '<button type="button" class="sec" data-a="salir">Cerrar sesión</button>' : ""}<button type="button" class="sec" data-a="cerrar">Cerrar</button></div>`, d => {
      const t = num(d.tarifa); if (!(t >= 0)) return err("Escribe la tarifa en pesos por hora.");
      if (t !== w && !aplicar([opTarifa(t)])) return false; aviso("Tarifa guardada");
    });
  },
  probar(r) { yo = { ...yo, rol: r, nombre: r === "admin" ? "Dueña" : "Vendedora de prueba" }; vista = "vender"; sub = "nueva"; cerrar(); pintar(); },
  nuevaCat() {
    dialogo(`<h2>Nueva categoría</h2>${campo("nombre", "Nombre")}${campo("prefijo", "Tres letras para sus códigos", "", 'maxlength="3" autocapitalize="characters"', "Por ejemplo BOL para Bolsas. No se puede cambiar después.")}${pie()}`, d => {
      const n = d.nombre.trim(), p = d.prefijo.trim().toUpperCase();
      if (!n) return err("Falta el nombre."); if (!/^[A-Z]{3}$/.test(p)) return err("El prefijo son tres letras de la A a la Z, sin acentos ni ñ.");
      if (cats().some(c => c.prefijo === p)) return err("Ese prefijo ya lo usa otra categoría.");
      return aplicar([{ t: "set", c: "categorias", id: p.toLowerCase(), d: { nombre: n, prefijo: p, orden: cats().length } }]);
    });
  },
  csv() {
    const F = [["fecha", "hora", "venta", "codigo", "producto", "cantidad", "precio", "costo_material", "costo_trabajo", "descuento_venta", "forma_pago", "vendedor", "tipo", "cancelada"]];
    for (const v of arr("ventas").sort((a, b) => a.ts - b.ts)) for (const x of v.items) {
      const p = D.pedidos[v.pedidoId], w = K.vigente(tarifas(), v.ts)?.valor || 0;
      const c = v.pedidoId ? p && { material: p.material / p.cant, trabajo: p.horas * w / p.cant } : K.costoUnitario(D.costos[x.sku], tarifas(), v.ts);
      F.push([v.fecha, hora(v.ts), v.id, x.sku || "", x.nombre, x.cant, x.precio, c ? K.r2(c.material) : "", c ? K.r2(c.trabajo) : "", v.descuento, v.metodo, v.vendedor, v.pedidoId ? "pedido" : "mostrador", v.cancelada ? "si" : "no"]);
    }
    bajar(`ventas-${K.fechaLocal()}.csv`, K.csv(F), "text/csv");
  },
  // Todos los productos del catálogo, sin importar el filtro en pantalla. Dato sin capturar = celda vacía.
  async excel() {
    if (!esAdmin()) return;
    try {
      const { libroExcel } = await import("./excel.js");
      const filas = prods().map(p => { const c = K.vigente(D.costos[p.id]?.hist, Date.now()); return [p.nombre, D.categorias[p.cat]?.nombre, p.stock, p.precio, c?.material, c?.horas, p.id]; });
      bajar(`inventario-${K.fechaLocal()}.xlsx`, libroExcel("Inventario", [
        { titulo: "Nombre del producto", tipo: "texto", ancho: 32 }, { titulo: "Categoría", tipo: "texto", ancho: 16 }, { titulo: "Existencia", tipo: "entero", ancho: 13 },
        { titulo: "Precio de venta", tipo: "pesos", ancho: 18 }, { titulo: "Costo de material", tipo: "pesos", ancho: 20 }, { titulo: "Horas de trabajo", tipo: "decimal", ancho: 19 }, { titulo: "Código del producto", tipo: "texto", ancho: 22 }], filas),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      aviso(`Inventario descargado: ${filas.length} ${filas.length === 1 ? "producto" : "productos"}`);
    } catch (e) { console.error(e); aviso("No se pudo crear el archivo de Excel. Conéctate a internet, recarga la app e inténtalo de nuevo."); }
  },
  respaldo() { const { usuarios, ...R } = D; bajar(`respaldo-${K.fechaLocal()}.json`, JSON.stringify({ app: "crochet", version: 1, datos: R }), "application/json"); },
  restaurar() {
    const i = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
    i.onchange = async () => {
      try {
        const j = JSON.parse(await i.files[0].text()); if (j.app !== "crochet" || !j.datos) throw 0;
        if (!await confirmar("Se reemplazan los registros que coincidan con los del respaldo, incluidas las existencias. ¿Continuar?", "Cargar", "Volver")) return;
        const ops = []; for (const c of COLS) if (c !== "usuarios") for (const [id, d] of Object.entries(j.datos[c] || {})) ops.push({ t: "set", c, id, d });
        if (aplicar(ops)) { cerrar(); aviso("Respaldo cargado"); }
      } catch { aviso("Ese archivo no es un respaldo de esta app"); }
    }; i.click();
  },
  async salir() {
    if (Object.values(pend).some(Boolean) && !await confirmar("Hay cambios que aún no se suben. Se conservan en este teléfono hasta que vuelvas a entrar con esta cuenta. ¿Salir?", "Salir", "Volver")) return;
    await bd.salir(); location.reload();
  },
  otraCuenta: () => entrada(true), yaTengo: () => entrada(false),
  async olvide() { const c = $("a-correo").value.trim(); if (!c) { $("a-err").textContent = "Escribe tu correo arriba."; return; } try { await bd.recuperar(c); aviso("Te enviamos un correo para cambiar la contraseña"); } catch (e) { $("a-err").textContent = errAuth(e); } },
};
const opTarifa = v => ({ t: "set", c: "config", id: "general", d: { ...(D.config.general || {}), tarifas: K.agregarHist(tarifas(), { desde: Date.now(), valor: v }) } });
const bajar = (n, t, m) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: m })); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
// Módulo de 0.33 mm, el ancho nominal habitual para que cualquier teléfono lo lea.
function barras(sku, imp) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  JsBarcode(s, sku, { format: "CODE128", width: 1, height: 44, margin: 0, marginLeft: 10, marginRight: 10, displayValue: !imp, fontSize: 13 });
  const w = parseFloat(s.getAttribute("width")), al = parseFloat(s.getAttribute("height"));
  s.setAttribute("viewBox", `0 0 ${w} ${al}`); s.setAttribute("preserveAspectRatio", imp ? "none" : "xMidYMid meet");
  s.setAttribute("width", imp ? `${(w * .33).toFixed(2)}mm` : w * 2); if (imp) s.removeAttribute("height"); else s.setAttribute("height", al * 2);
  return s.outerHTML;
}
function formProd(id) {
  const p = id ? D.productos[id] : { nombre: "", cat: cat || cats()[0]?.id, minimo: 2, precio: null }, c = id && K.vigente(D.costos[id]?.hist, Date.now());
  if (!cats().length) return A.nuevaCat();
  fotoNueva = null;
  dialogo(`<h2>${id ? "Editar producto" : "Nuevo producto"}</h2>${campo("nombre", "Nombre", p.nombre, "", "Si varía en color o tamaño, crea un producto por cada variante.")}${id ? "" : `<img class="foto" id="f-vista" alt="Foto elegida" hidden>${botonesFoto("", false)}`}
    ${id ? `<p class="nota">Código ${h(id)}</p>` : `<label>Categoría<select name="cat">${opc(cats().map(x => [x.id, x.nombre]), p.cat)}</select></label>${campo("stock", "Existencia inicial", 0, ENT)}`}
    <div class="dos">${campo("precio", "Precio de venta", p.precio ?? "", DEC)}${campo("minimo", "Avisar al llegar a", p.minimo, ENT)}${campo("material", "Costo de material", c?.material ?? "", DEC)}${campo("horas", "Horas de trabajo", c?.horas ?? "", DEC)}</div>
    ${pie("Guardar", id ? `<button type="button" class="sec mal" data-a="archivar" data-id="${h(id)}">Quitar</button>` : "")}`, d => {
    const n = d.nombre.trim(), pr = num(d.precio), mi = num(d.minimo) ?? 0, ma = num(d.material), ho = num(d.horas), st = num(d.stock) ?? 0;
    if (!n) return err("Falta el nombre."); if ([pr, mi, ma, ho, st].some(x => x != null && x < 0)) return err("No se aceptan números negativos.");
    if ((ma == null) !== (ho == null)) return err("Captura material y horas juntos (usa 0 si no aplica).");
    if (!Number.isInteger(st)) return err("La existencia debe ser un número entero.");
    if (ho > 0 && !tarifas().length) aviso("Falta la tarifa por hora en Ajustes");
    const ops = [], sku = id || K.siguienteSku(D.categorias[d.cat].prefijo, Object.keys(D.productos));
    if (id) ops.push({ t: "upd", c: "productos", id, d: { nombre: n, precio: pr, minimo: mi } });
    else { ops.push({ t: "set", c: "productos", id: sku, d: { nombre: n, cat: d.cat, precio: pr, stock: st, minimo: mi, activo: true } }); if (st) ops.push(mov(sku, st, "existencia inicial")); if (fotoNueva) ops.push({ t: "set", c: "fotos", id: sku, d: { img: fotoNueva } }); }
    if (ma != null && !costoIgual(sku, ma, ho)) ops.push(guardaCosto(sku, ma, ho));
    return aplicar(ops);
  });
}
function formPed(id) {
  const p = id ? D.pedidos[id] : { cant: 1 };
  dialogo(`<h2>${id ? "Editar pedido" : "Nuevo pedido"}</h2>${campo("cliente", "Cliente", p.cliente)}${campo("contacto", "Teléfono o contacto", p.contacto)}
    ${id ? "" : `<label>Basado en<select name="base" id="f-base">${opc([["", "Pieza especial"], ...prods().map(x => [x.id, x.nombre])], "")}</select></label>`}${campo("pieza", "Qué hay que tejer", p.pieza)}
    <div class="dos">${campo("cant", "Piezas", p.cant, ENT)}${campo("entrega", "Fecha de entrega", p.entrega, 'type="date"')}${campo("precio", "Precio total", p.precio, DEC)}${id ? "" : campo("anticipo", "Anticipo", "", DEC)}${campo("material", "Material total", p.material, DEC)}${campo("horas", "Horas totales", p.horas, DEC)}</div>
    ${id ? "" : `<label>Pago del anticipo<select name="metodo">${opc(METODOS)}</select></label>`}<label>Notas<textarea name="nota" rows="2">${h(p.nota)}</textarea></label>${pie()}`, d => {
    const x = { cliente: d.cliente.trim(), contacto: d.contacto.trim(), pieza: d.pieza.trim(), cant: num(d.cant), entrega: d.entrega, precio: num(d.precio), material: num(d.material) || 0, horas: num(d.horas) || 0, nota: d.nota.trim() }, an = num(d.anticipo) || 0;
    if (!x.cliente || !x.pieza) return err("Faltan el cliente o la pieza."); if (!Number.isInteger(x.cant) || x.cant < 1) return err("Las piezas deben ser un entero mayor que cero.");
    if (!(x.precio > 0)) return err("Falta el precio total."); if (x.material < 0 || x.horas < 0 || an < 0) return err("No se aceptan números negativos.");
    x.precio = K.r2(x.precio);
    if (id ? x.precio < K.pagado(p) : an > x.precio) return err("Lo pagado no puede ser mayor que el precio.");
    return aplicar([id ? { t: "upd", c: "pedidos", id, d: x } : { t: "set", c: "pedidos", id: uid(), d: { ...x, ts: Date.now(), estado: "pendiente", pagos: an ? [{ fecha: K.fechaLocal(), monto: K.r2(an), metodo: d.metodo }] : [] } }]);
  });
  if (!id) { // al elegir un producto base, propone precio y costo × piezas
    const f = e => { const b = D.productos[$("f-base").value]; if (!b) return; const c = K.vigente(D.costos[$("f-base").value]?.hist, Date.now()), n = num($("f-cant").value) || 1; if (e.target.id === "f-base") $("f-pieza").value = b.nombre; $("f-precio").value = b.precio != null ? K.r2(b.precio * n) : ""; $("f-material").value = c ? K.r2(c.material * n) : ""; $("f-horas").value = c ? K.r2(c.horas * n) : ""; };
    $("f-base").onchange = f; $("f-cant").oninput = f;
  }
}
function formGasto(id) {
  const g = id ? D.gastos[id] : { fecha: K.fechaLocal(), tipo: "operacion" };
  dialogo(`<h2>${id ? "Editar gasto" : "Registrar gasto"}</h2>${campo("concepto", "Concepto", g.concepto, 'placeholder="Renta de puesto, bolsas, publicidad"')}<div class="dos">${campo("monto", "Cantidad", g.monto, DEC)}${campo("fecha", "Fecha", g.fecha, 'type="date"')}</div>
    <label>Tipo<select name="tipo">${opc([["operacion", "Gasto de operación"], ["material", "Compra de material (estambre, relleno)"]], g.tipo)}</select><small>El material no baja la utilidad al comprarlo, sino al vender la pieza que lo usa.</small></label>${pie("Guardar", id ? `<button type="button" class="sec mal" data-a="borrarGasto" data-id="${h(id)}">Borrar</button>` : "")}`, d => {
    const m = num(d.monto); if (!d.concepto.trim()) return err("Falta el concepto."); if (!(m > 0)) return err("La cantidad debe ser mayor que cero."); if (!d.fecha) return err("Falta la fecha.");
    return aplicar([{ t: "set", c: "gastos", id: id || uid(), d: { concepto: d.concepto.trim(), monto: K.r2(m), fecha: d.fecha, tipo: d.tipo, ts: g.ts || Date.now() } }]);
  });
}

/* ---------- eventos ---------- */
document.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b) A[b.dataset.a]?.(b.dataset.id, b.dataset.v); });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("li.boton")) e.target.click(); });
document.addEventListener("input", e => { if (e.target.id === "busca") { busca = e.target.value; pintar(); } });
document.addEventListener("change", e => { const u = e.target.dataset?.rol; if (u) aplicar([{ t: "upd", c: "usuarios", id: u, d: { rol: e.target.value } }]); });
addEventListener("online", repinta); addEventListener("offline", repinta);
siFalla((e, c) => { console.error(e); aviso(c === "fotos" && e.code === "permission-denied" ? "Para ver fotos falta publicar las reglas nuevas en Firebase." : e.code === "permission-denied" ? "El servidor rechazó un cambio por permisos. Revísalo con la administradora." : e.code === "resource-exhausted" ? "Se agotó la cuota gratuita de hoy; se reintentará después." : "Error de datos: " + e.message); });

/* ---------- cuentas (modo nube) ---------- */
const errAuth = e => ({ "auth/invalid-credential": "Correo o contraseña incorrectos.", "auth/email-already-in-use": "Ese correo ya tiene cuenta.", "auth/weak-password": "Usa al menos 6 caracteres.", "auth/invalid-email": "El correo no es válido.", "auth/network-request-failed": "La primera vez se necesita internet para entrar." }[e.code] || e.message);
let nombreNuevo = "";
function entrada(nueva) {
  $("nav").innerHTML = ""; $("cab").innerHTML = `<h1>${h(negocio)}</h1>`;
  $("vista").innerHTML = `<form class="ficha" id="acceso"><h2>${nueva ? "Crear cuenta" : "Entrar"}</h2>${nueva ? '<label>Tu nombre<input id="a-nombre" autocomplete="name" required></label>' : ""}<label>Correo<input id="a-correo" type="email" autocomplete="email" required></label><label>Contraseña<input id="a-clave" type="password" minlength="6" autocomplete="${nueva ? "new" : "current"}-password" required></label><p class="err" id="a-err" role="alert"></p><button class="pri">${nueva ? "Crear cuenta" : "Entrar"}</button><button type="button" class="sec" data-a="${nueva ? "yaTengo" : "otraCuenta"}">${nueva ? "Ya tengo cuenta" : "Crear una cuenta"}</button>${nueva ? "" : '<button type="button" class="sec" data-a="olvide">Olvidé mi contraseña</button>'}</form>`;
  $("acceso").onsubmit = async e => {
    e.preventDefault(); const c = $("a-correo").value.trim(), k = $("a-clave").value; nombreNuevo = $("a-nombre")?.value.trim() || "";
    try { await (nueva ? bd.crear(c, k) : bd.entrar(c, k)); } catch (x) { if ($("a-err")) $("a-err").textContent = errAuth(x); }
  };
}
const espera = m => { $("nav").innerHTML = ""; $("cab").innerHTML = `<h1>${h(negocio)}</h1>`; $("vista").innerHTML = `<h2>${h(m)}</h2><button class="sec" data-a="salir">Cerrar sesión</button>`; };
function suscribir() {
  const cs = esAdmin() ? COLS : ["productos", "categorias", "ventas", "fotos"];
  for (const c of cs) bd.escuchar(c, enNube && !esAdmin() && c === "ventas" ? yo.uid : null, (d, p, cache) => { D[c] = d; pend[c] = p; if (!cache) listo.add(c); repinta(); });
}

(async () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.storage?.persist?.();
  bd = await abrirDatos();
  if (!enNube) { suscribir(); if (!cats().length) A.sembrar(); return pintar(); }
  let rol = null;
  bd.sesion(u => {
    if (!u) return entrada(false);
    espera("Entrando…");
    bd.miUsuario(u.uid, (d, cache) => {
      if (!d) { if (!cache) bd.aplicar([{ t: "set", c: "usuarios", id: u.uid, d: { nombre: nombreNuevo || u.email.split("@")[0], correo: u.email, rol: "pendiente" } }]); return; }
      if (rol && rol !== d.rol && rol !== "pendiente") return location.reload();   // cambió el permiso
      const antes = rol; rol = d.rol;
      if (rol === "pendiente") return espera("Tu cuenta está creada. Pide a la administradora que te dé acceso.");
      yo = { uid: u.uid, nombre: d.nombre, rol }; if (antes !== rol) { suscribir(); pintar(); }
    });
  });
})().catch(e => { console.error(e); $("vista").innerHTML = `<p class="err">No se pudo abrir la app: ${h(e.message)}</p>`; });
