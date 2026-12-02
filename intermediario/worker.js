// Intermediario de Al Artículo con LeyChile (BCN), en Cloudflare Workers (plan gratuito).
//
// La BCN no acepta consultas desde el navegador de otros sitios (CORS). Este Worker solo reenvía, sin cambiarlas,
// dos consultas públicas de LeyChile y agrega el permiso CORS para la app. La conversión al formato de la app
// se hace en el navegador (convertir.js), para gastar casi nada de CPU aquí.
//
// Límites a propósito, para que no sirva de proxy abierto:
//   - solo responde a los orígenes de la app (ORIGENES);
//   - solo consulta nuevo.leychile.cl y solo estas dos rutas, con parámetros validados.
//
//   GET /norma?idNorma=172986   ·   GET /norma?idLey=19496
//   GET /buscar?q=consumidor&n=10

const ORIGENES = new Set([
  "https://diegomagdiel.github.io",
  "http://localhost:8790",
  "http://127.0.0.1:8790",
]);
const BCN = "https://nuevo.leychile.cl/servicios";
const UN_DIA = 86400;

function cors(origen) {
  return {
    "Access-Control-Allow-Origin": origen,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
}

function respuesta(cuerpo, estado, origen, extra = {}) {
  return new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), {
    status: estado,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(origen), ...extra },
  });
}

export default {
  async fetch(req) {
    const origen = req.headers.get("Origin") || "";
    if (!ORIGENES.has(origen)) return new Response("No permitido", { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origen) });
    if (req.method !== "GET") return respuesta({ error: "Solo GET" }, 405, origen);

    const url = new URL(req.url);
    const p = url.searchParams;
    let destino;
    if (url.pathname === "/estado") return respuesta({ ok: true }, 200, origen);
    if (url.pathname === "/norma") {
      const idNorma = p.get("idNorma"), idLey = (p.get("idLey") || "").replace(/\./g, "");
      if (idNorma && /^\d{1,9}$/.test(idNorma)) destino = `${BCN}/Navegar/get_norma_json?idNorma=${idNorma}`;
      else if (idLey && /^\d{1,6}$/.test(idLey)) destino = `${BCN}/Navegar/get_norma_json?idLey=${idLey}`;
    } else if (url.pathname === "/buscar") {
      const q = (p.get("q") || "").trim().slice(0, 120);
      const n = Math.min(Math.max(parseInt(p.get("n") || "8", 10) || 8, 1), 20);
      if (q.length >= 2) destino = `${BCN}/Consulta/listaresultadosimple?cadena=${encodeURIComponent(q)}`
        + `&exacta=0&orden=2&tipoviene=1&totalitems=${n}&seleccionado=0&npagina=1&itemsporpagina=${n}`;
    }
    if (!destino) return respuesta({ error: "Consulta no válida" }, 400, origen);

    try {
      // La respuesta de la BCN se guarda un día en la caché de Cloudflare
      const r = await fetch(destino, {
        headers: { "User-Agent": "Mozilla/5.0 (prototipo Al Articulo)" },
        cf: { cacheTtl: UN_DIA, cacheEverything: true },
      });
      if (!r.ok) return respuesta({ error: `La BCN respondió ${r.status}` }, 502, origen);
      return new Response(r.body, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${UN_DIA}`, ...cors(origen) },
      });
    } catch {
      return respuesta({ error: "No se pudo consultar la BCN" }, 502, origen);
    }
  },
};
