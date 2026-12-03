/* Referencias entre artículos: encuentra en el texto de un artículo las menciones a otros artículos
   ("artículo 1682", "arts. 44 y 45 del Código Civil", "el artículo anterior") y a qué norma apuntan.
   Lo usan la app (enlaces en el texto) y herramientas/indices.js (el "Citado por" que se calcula cada noche),
   para que ambos lean las referencias exactamente igual. */
(function (global) {
  const sinTildes = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const normal = s => sinTildes(String(s).toLowerCase()).replace(/[°º]/g, " ").replace(/\s+/g, " ").trim();
  const claveNum = n => normal(n).replace(/[^a-z0-9ñ]/g, "");

  const SUF = "bis|ter|qu[aá]ter|quinquies|sexies|septies|octies|nonies|novies|decies|undecies|duodecies";
  // Un número de artículo: 1682 · 548-1 · 161-A · 152 bis A · 5°
  const ITEM = `(\\d{1,4})(?:\\s*[°º])?((?:\\s*-\\s*(?:\\d{1,3}|[A-Z])(?![a-záéíóúñ]))?(?:\\s+(?:${SUF})\\b)?(?:\\s+[A-Z](?![A-Za-záéíóúñ]))?)`;
  const SEP = "(?:\\s*,\\s*|\\s+(?:y|e|o|u|a|al|hasta)\\s+)";
  const RE_ART = new RegExp(`\\b(?:[Aa]rt[íi]culos?|ART[ÍI]CULOS?|[Aa]rts?\\.)\\s+(?:N[°º.]?\\s*)?(${ITEM}(?:${SEP}(?:N[°º.]?\\s*)?${ITEM})*)`, "g");
  const RE_ITEM = new RegExp(ITEM, "g");
  const RE_REL = /\b(?:[Aa]rt[íi]culo|ART[ÍI]CULO)\s+(anterior|precedente|siguiente)\b/g;

  // ¿A qué norma apunta lo que viene después de la referencia? "del Código Civil", "de la ley N° 19.496", "de esta ley"
  function normaDestino(cola, ctx) {
    const t = normal(cola);
    const m = t.match(/^(?:,?\s*(?:inciso|incisos|numero|numeros|numeral|letra|letras|literal|n)\b[^,;.]{0,30}?,?)?\s*,?\s*(?:del|de la|de el|de este|de esta|de dicho|de dicha|de los|de las|en el|en la)\s+(.{0,80})/);
    if (!m) return ctx.sigla;
    const r = m[1];
    if (/^(presente|este|esta|mismo|misma)\b/.test(r)) return ctx.sigla;
    const ley = r.match(/^ley\s*(?:n\s*)?(\d{1,2})[ .]?(\d{3})\b/);
    if (ley) return "ley" + ley[1] + ley[2];
    for (const n of ctx.normas) if (n.nombreNormal && r.startsWith(n.nombreNormal)) return n.sigla;
    if (/^(ley|codigo)\b/.test(r) && !/^(ley|codigo)\s*(n\s*)?\d/.test(r)) {
      const esLey = /^ley/.test(ctx.sigla), esCod = !esLey;
      return (/^ley/.test(r) ? esLey : esCod) && /^(ley|codigo)\s*(,|;|\.|$|y |o |que |en |se |a |para |sobre |respecto )/.test(r + " ") ? ctx.sigla : null;
    }
    // Otra norma que no se puede resolver: decreto, reglamento, tratado, constitución sin nombre conocido…
    if (/^(decreto|d f l|dfl|d l|reglamento|tratado|convencion|estatuto|ordenanza|constitucion|ley|codigo|auto acordado|resolucion)\b/.test(r)) return null;
    return ctx.sigla;   // "del artículo 10, inciso primero, del mismo cuerpo", "de la sentencia"… → la misma norma
  }

  /* texto: texto del artículo · desde: dónde termina su encabezado ("Art. 1683.") · ctx: {sigla, normas, existe(sigla, k), anterior, siguiente}
     Devuelve [{ini, fin, sigla, k}] ordenadas, solo las que apuntan a un artículo que existe. */
  function buscar(texto, desde, ctx) {
    const res = [];
    RE_ART.lastIndex = desde;
    let m;
    while ((m = RE_ART.exec(texto))) {
      const lista = m[1], iniLista = m.index + m[0].length - lista.length;
      const destino = normaDestino(texto.slice(m.index + m[0].length, m.index + m[0].length + 110), ctx);
      if (!destino) continue;
      RE_ITEM.lastIndex = 0;
      let it;
      while ((it = RE_ITEM.exec(lista))) {
        const k = claveNum(it[1] + (it[2] || ""));
        let kk = k;
        if (ctx.existe(destino, kk) === false && ctx.existe(destino, kk + "transitorio")) kk += "transitorio";
        if (ctx.existe(destino, kk) === false && it[2]) kk = claveNum(it[1]);   // "5 A" que en realidad era "5" seguido de texto
        if (ctx.existe(destino, kk) === false) continue;
        const largo = kk === k ? it[0].length : it[1].length;
        const ini = iniLista + it.index;
        res.push({ ini: ini === iniLista ? m.index : ini, fin: ini + largo, sigla: destino, k: kk });
      }
    }
    RE_REL.lastIndex = desde;
    while ((m = RE_REL.exec(texto))) {
      const a = /siguiente/i.test(m[1]) ? ctx.siguiente : ctx.anterior;
      if (a) res.push({ ini: m.index, fin: m.index + m[0].length, sigla: ctx.sigla, k: a });
    }
    return res.sort((x, y) => x.ini - y.ini);
  }

  // Normas conocidas, del nombre más largo al más corto ("Código de Procedimiento Civil" antes que "Código Civil")
  function preparar(normas) {
    return normas.map(n => ({ sigla: n.sigla, nombreNormal: normal(n.nombre).replace(/\s*\(.*\)$/, "") }))
      .filter(n => n.nombreNormal.length > 5 && !/^ley \d/.test(n.nombreNormal))
      .sort((x, y) => y.nombreNormal.length - x.nombreNormal.length);
  }

  const api = { buscar, preparar, normal, claveNum };
  if (typeof module === "object" && module.exports) module.exports = api;
  else global.Referencias = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
