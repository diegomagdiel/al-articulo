/* Conversión del JSON de LeyChile (BCN) al formato de la app, en el navegador.
   Es la misma lógica que herramientas/descargar_bcn.py (convertir, numero_articulo, resolver_ley); si se cambia una,
   hay que cambiar la otra. Se usa con el intermediario en la nube (intermediario/worker.js), que solo reenvía. */
const BCNConv = (() => {
  const sinTildes = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  // (?i:...) de Python: se arma la versión sin distinguir mayúsculas letra por letra
  const ci = s => s.replace(/[a-záéíóú]/g, c => `[${c}${c.toUpperCase()}]`);
  const SUFIJOS = "bis|ter|qu[aá]ter|quinquies|sexies|septies|octies|nonies|novies|decies|undecies|duodecies";
  const SUF = ci(SUFIJOS.replace("[aá]", "X")).replace("X", "[aáAÁ]");

  const ENTIDADES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í",
    oacute: "ó", uacute: "ú", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", ntilde: "ñ", Ntilde: "Ñ",
    uuml: "ü", Uuml: "Ü", ordm: "º", ordf: "ª", deg: "°", laquo: "«", raquo: "»", iexcl: "¡", iquest: "¿", ndash: "–",
    mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", hellip: "…", sect: "§", middot: "·" };
  const desescapar = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
      : (ENTIDADES[e] ?? m));

  function aTexto(f) {
    let s = f.replace(/<br\s*\/?>/g, "\n").replace(/<\/div>/g, "\n").replace(/<[^>]+>/g, "");
    s = desescapar(s).replace(/ /g, " ");
    return s.split("\n").map(l => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
  }
  function separarNotas(f) {
    const notas = [...f.matchAll(/<span class="n"[^>]*>(.*?)<\/span>/gs)].map(m => aTexto(m[1]).replace(/\n/g, " "));
    return [aTexto(f.replace(/<span class="n"[^>]*>.*?<\/span>/gs, "")), notas];
  }

  const UNIDADES = ["primer", "segund", "tercer", "cuart", "quint", "sext", "septim", "octav", "noven"];
  const DECENAS = [["decim", 10], ["vigesim", 20], ["trigesim", 30], ["cuadragesim", 40], ["quincuagesim", 50],
    ["sexagesim", 60], ["septuagesim", 70]];
  function numeroOrdinal(palabra) {
    let p = sinTildes(palabra.toLowerCase()).replace(/ /g, "").replace(/[oa]$/, "");
    if (p === "undecim") return 11;
    if (p === "duodecim") return 12;
    let base = 0;
    for (const [pre, v] of DECENAS) if (p.startsWith(pre)) { base = v; p = p.slice(pre.length).replace(/^[oa]/, ""); break; }
    if (!p) return base || null;
    const i = UNIDADES.indexOf(p);
    return i >= 0 ? base + i + 1 : null;
  }

  const ART = "(?:Art[íi]culo|ART[ÍI]CULO|Art\\.?|ART\\.?)";
  const RE_NUM = new RegExp("^" + ART + "\\s*(\\d+)\\s*[°º]?\\.?"
    + "(?:\\s*-\\s*(\\d+|[A-Z])(?![a-záéíóú]))?"
    + "(?:\\s*(" + SUF + ")(?![A-Za-z0-9_]))?"
    + "(?:\\s*([A-ZÑ](?=[\\s.\\-):,]|$)|[a-zñ](?=[.)]|\\s+[A-ZÁÉÍÓÚ])))?"
    + "(?:\\s*(" + SUF + ")(?![A-Za-z0-9_]))?", "d");
  const RE_SIMPLE = new RegExp("^" + ART + "\\s*(\\d+)");

  // "DISPOSICIONES TRANSITORIAS" sí; "empresas de servicios transitorios" o una nota de la BCN, no (igual que en Python)
  function esDivisionTransitoria(encabezado) {
    const nombre = sinTildes(encabezado.split(" · ").slice(0, 2).join(" · ").toLowerCase());
    return /\b(disposicion|disposiciones|articulo|articulos|norma|normas)\s+transitori/.test(nombre)
      || /^\W*transitori[oa]s?\W*$/.test(nombre);
  }
  function numeroArticulo(texto, ruta) {
    const t = texto.trim().replace(/^["“«]+\s*/, "");   // a veces la BCN deja una comilla antes de "Artículo"
    const transitorio = ruta.some(esDivisionTransitoria)
      || /^\s*Art[íi]culo\s+\S+\s+transitori/i.test(t);
    let m = t.match(RE_NUM), n;
    if (m && m[2] && t.slice(m.indices[1][1], m.indices[2][0]).includes(".")) {
      m = t.match(RE_SIMPLE);   // "Artículo 1.- A la presente ley": el guion es puntuación
      if (m) return [m[1] + (transitorio ? " transitorio" : ""), m[0].trim()];
    }
    if (m) {
      n = m[1];
      if (m[2]) n += "-" + m[2].toUpperCase();
      if (m[3]) n += " " + sinTildes(m[3].toLowerCase());
      if (m[4]) n += " " + m[4].toUpperCase();
      if (m[5]) n += " " + sinTildes(m[5].toLowerCase());
      if (transitorio) n += " transitorio";
      return [n, m[0].trim()];
    }
    m = t.match(/^(Art[íi]culo)\s+([a-záéíóúñ]+)\s*(transitori[oa])?/i);
    if (m) {
      const num = numeroOrdinal(m[2]);
      if (num) return [(transitorio || m[3]) ? `${num} transitorio` : String(num), m[0].trim()];
      const pl = sinTildes(m[2].toLowerCase());
      if (pl === "final" || pl === "unico") return [pl, m[0].trim()];
    }
    m = t.match(/^([A-ZÁÉÍÓÚa-záéíóú]+(?: [A-ZÁÉÍÓÚ]+)?)\.-?\s/);
    if (m && transitorio) { const num = numeroOrdinal(m[1]); if (num) return [`${num} transitorio`, m[0].trim()]; }
    return [null, null];
  }

  function limpiarRuta(texto) {
    let t = separarNotas(texto)[0].replace(/\n/g, " · ");
    t = t.replace(/(·\s*)?\bNOTA\b(\s*\d+)?/g, "").replace(/\s*·\s*NOTA\s*$/, "");
    return t.replace(/\s+/g, " ").trim().replace(/^[ ·]+|[ ·]+$/g, "").slice(0, 140);
  }

  // ast.literal_eval de Python para los metadatos que la BCN entrega como texto ("[{'numero': '19496', ...}]")
  function literal(v) {
    if (typeof v !== "string") return v ?? [];
    let i = 0;
    const esp = () => { while (/\s/.test(v[i])) i++; };
    function val() {
      esp();
      const c = v[i];
      if (c === "[" || c === "(") { const cierre = c === "[" ? "]" : ")"; i++; const a = []; esp();
        while (v[i] !== cierre) { a.push(val()); esp(); if (v[i] === ",") i++; esp(); } i++; return a; }
      if (c === "{") { i++; const o = {}; esp();
        while (v[i] !== "}") { const k = val(); esp(); i++; o[k] = val(); esp(); if (v[i] === ",") i++; esp(); } i++; return o; }
      if (c === "'" || c === '"') { i++; let s = "";
        while (v[i] !== c) { if (v[i] === "\\") { i++; s += ({ n: "\n", t: "\t" })[v[i]] ?? v[i]; } else s += v[i]; i++; if (i > v.length) throw 0; }
        i++; return s; }
      const m = v.slice(i).match(/^(True|False|None|-?\d+(?:\.\d+)?)/);
      if (!m) throw 0;
      i += m[0].length;
      return m[0] === "True" ? true : m[0] === "False" ? false : m[0] === "None" ? null : Number(m[0]);
    }
    try { return val(); } catch { return []; }
  }

  function convertir(datos, sigla, nombre) {
    const meta = datos.metadatos;
    const articulos = [], vistos = {};
    function recorrer(nodo, ruta) {
      if (nodo.h) { const nueva = [...ruta, limpiarRuta(nodo.t)]; for (const h of nodo.h) recorrer(h, nueva); return; }
      const [cuerpo, notas] = separarNotas(nodo.t);
      const [n, encabezado] = numeroArticulo(cuerpo, ruta);
      if (!n) return;
      let clave = n;
      if (clave in vistos) {   // numeración repetida (p. ej. el Libro IV del Código de Comercio): "1 (2)", "1 (3)"…
        vistos[n] += 1;
        clave = `${n} (${vistos[n]})`;
      }
      if (!(clave in vistos)) vistos[clave] = 1;
      const art = { n: clave, e: encabezado, r: ruta.filter(x => x && !/^art[ií]culo\s/i.test(x)), t: cuerpo, m: notas, i: nodo.i };
      if ((nodo.v || []).includes("MODIFICACION")) art.mod = 1;
      articulos.push(art);
    }
    for (const nodo of datos.html) recorrer(nodo, []);
    const tipos = literal(meta.tipos_numeros);
    const vig = literal(meta.vigencia);
    return {
      sigla, nombre,
      titulo: meta.titulo_norma || "",
      identificacion: (tipos[0] ? `${tipos[0].descripcion || ""} ${tipos[0].numero || ""}` : "").trim(),
      idNorma: parseInt(meta.id_norma || 0, 10),
      publicacion: meta.fecha_publicacion || "",
      vigenteDesde: vig && !Array.isArray(vig) ? vig.inicio_vigencia || "" : "",
      versiones: literal(meta.vigencias).length,
      derogada: String(meta.derogado) === "True",
      descargado: new Date().toISOString().slice(0, 10),
      articulos,
    };
  }

  function resultadosBusqueda(datos) {
    return (datos[0] || []).map(x => ({
      idNorma: parseInt(x.IDNORMA, 10), norma: x.NORMA || "", numero: x.NUMERO || "", tipo: x.DESCRIPCION || "",
      titulo: (x.TITULO_NORMA || "").trim(), comun: x.NOMBRES_USO_COMUN || "", publicacion: x.FECHA_PUBLICACION || "",
      derogada: !!x.FECHA_DEROGACION, refundidaEn: literal(x.datos_refundidas),
    }));
  }

  return { convertir, resultadosBusqueda, numeroArticulo, literal };
})();
