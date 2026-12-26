// ARCHIVO DE EXCEL. Un .xlsx es un ZIP con varios textos XML dentro. Aquí se arma sin
// bibliotecas externas, para que la descarga funcione también sin internet.
// Función pura: recibe datos y devuelve los bytes del archivo.
const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = "http://schemas.openxmlformats.org/", HOJA = NS + "spreadsheetml/2006/main", REL = NS + "officeDocument/2006/relationships";

// Estilos de celda, en el orden de <cellXfs> más abajo.
const ESTILO = { texto: 0, titulo: 1, entero: 2, pesos: 3, decimal: 4 };
const letra = i => String.fromCharCode(65 + i);          // columna 0 → A (hasta 26 columnas)

// columnas: [{ titulo, tipo: "texto"|"entero"|"pesos"|"decimal", ancho }]
// filas: listas de valores en el mismo orden. null deja la celda vacía, que no es lo mismo que 0.
export function libroExcel(nombreHoja, columnas, filas) {
  const textos = new Map(), idTexto = s => { if (!textos.has(s)) textos.set(s, textos.size); return textos.get(s); };
  const celda = (v, c, f, tipo) => {
    const r = `r="${letra(c)}${f}" s="${ESTILO[tipo]}"`;
    if (v == null || v === "") return `<c ${r}/>`;
    // Un texto se guarda como texto aunque empiece con "=": Excel no lo ejecuta como fórmula.
    return typeof v === "number" ? `<c ${r}><v>${v}</v></c>` : `<c ${r} t="s"><v>${idTexto(String(v))}</v></c>`;
  };
  const renglones = [`<row r="1">${columnas.map((k, c) => celda(k.titulo, c, 1, "titulo")).join("")}</row>`,
    ...filas.map((fila, i) => `<row r="${i + 2}">${fila.map((v, c) => celda(v, c, i + 2, columnas[c].tipo)).join("")}</row>`)].join("");
  const rango = `A1:${letra(columnas.length - 1)}${filas.length + 1}`;
  const cols = columnas.map((k, c) => `<col min="${c + 1}" max="${c + 1}" width="${k.ancho}" customWidth="1"/>`).join("");

  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[["workbook", "sheet.main"], ["worksheets/sheet1", "worksheet"], ["styles", "styles"], ["sharedStrings", "sharedStrings"]].map(([a, t]) => `<Override PartName="/xl/${a}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${t}+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${HOJA}" xmlns:r="${REL}"><sheets><sheet name="${x(nombreHoja)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${NS}package/2006/relationships">${[["worksheet", "worksheets/sheet1"], ["styles", "styles"], ["sharedStrings", "sharedStrings"]].map(([t, a], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${t}" Target="${a}.xml"/>`).join("")}</Relationships>`,
    "xl/styles.xml": `${XML}<styleSheet xmlns="${HOJA}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFA3154F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>${[1, 164, 0].map(n => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    // Primera fila fija al desplazarse y con filtros.
    "xl/worksheets/sheet1.xml": `${XML}<worksheet xmlns="${HOJA}"><dimension ref="${rango}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${renglones}</sheetData><autoFilter ref="${rango}"/></worksheet>`,
    "xl/sharedStrings.xml": `${XML}<sst xmlns="${HOJA}" uniqueCount="${textos.size}">${[...textos.keys()].map(s => `<si><t xml:space="preserve">${x(s)}</t></si>`).join("")}</sst>`,
  });
}

/* ---------- ZIP sin compresión ---------- */
// CRC-32: residuo de dividir los bytes, vistos como polinomio sobre GF(2), entre un polinomio fijo.
// Excel lo usa para comprobar que el archivo no está dañado.
const TABLA = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = b => { let c = 0xffffffff; for (const v of b) c = TABLA[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
// Escribe pares [valor, número de bytes] en orden little-endian.
const bytes = xs => Uint8Array.from(xs.flatMap(([v, n]) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255)));

function zip(archivos) {
  const te = new TextEncoder(), partes = [], indice = [];
  const d = new Date(), hora = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, fecha = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  let pos = 0;
  for (const [nombre, texto] of Object.entries(archivos)) {
    const n = te.encode(nombre), b = te.encode(texto);
    const comun = [[20, 2], [0x800, 2], [0, 2], [hora, 2], [fecha, 2], [crc32(b), 4], [b.length, 4], [b.length, 4], [n.length, 2], [0, 2]];
    indice.push(bytes([[0x02014b50, 4], [20, 2], ...comun, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]]), n);
    const cab = bytes([[0x04034b50, 4], ...comun]);
    partes.push(cab, n, b); pos += cab.length + n.length + b.length;
  }
  const largo = indice.reduce((s, p) => s + p.length, 0), k = indice.length / 2;
  const todo = [...partes, ...indice, bytes([[0x06054b50, 4], [0, 2], [0, 2], [k, 2], [k, 2], [largo, 4], [pos, 4], [0, 2]])];
  const R = new Uint8Array(todo.reduce((s, p) => s + p.length, 0)); let i = 0;
  for (const p of todo) { R.set(p, i); i += p.length; }
  return R;
}
