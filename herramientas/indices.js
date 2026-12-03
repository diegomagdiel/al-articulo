/* Calcula, para cada artículo de los códigos y leyes precargados:
     - c: "Citado por": los artículos que lo mencionan (con referencias.js, igual que los enlaces de la app);
     - r: "Relacionados por tema": sugerencias automáticas por parecido del texto (TF-IDF), que no son citas.
   Escribe datos/extra/<sigla>.json. Lo corre el robot nocturno después de descargar_bcn.py.

   Uso (desde prototipos/codigo-anotado):  node herramientas/indices.js */
"use strict";
const fs = require("fs");
const path = require("path");
const R = require("../referencias.js");

const DATOS = path.join(__dirname, "..", "datos");
const SALIDA = path.join(DATOS, "extra");
const MAX_REL = 5;          // relacionados por artículo
const UMBRAL = 0.22;        // parecido mínimo (coseno) para sugerir
const TERMINOS = 30;        // términos con más peso que representan a cada artículo

const indice = JSON.parse(fs.readFileSync(path.join(DATOS, "indice.json"), "utf8"));
const normas = [...indice.codigos, ...indice.leyes];
const NORMAS = R.preparar(normas);
const textos = {};
for (const n of normas) textos[n.sigla] = JSON.parse(fs.readFileSync(path.join(DATOS, `${n.sigla}.json`), "utf8"));

const arts = [];             // todos los artículos, con su norma y posición
const porClave = {};         // sigla → Map(k → artículo)
for (const n of normas) {
  porClave[n.sigla] = new Map();
  textos[n.sigla].articulos.forEach((a, i) => {
    const x = { s: n.sigla, n: a.n, k: R.claveNum(a.n), pos: i, a };
    arts.push(x);
    if (!porClave[n.sigla].has(x.k)) porClave[n.sigla].set(x.k, x);
  });
}
const existe = (s, k) => (porClave[s] ? porClave[s].has(k) : undefined);
const inicioCuerpo = a => { const i = a.t.indexOf(a.e || ""); return i >= 0 ? i + (a.e || "").length : 0; };

/* ---------- Citado por ---------- */
const citas = new Map();     // "sigla|k" destino → Set("sigla|n" origen)
const salientes = new Map(); // "sigla|k" origen → Set("sigla|k" destino), para no repetirlos como "relacionados"
for (const x of arts) {
  const lista = textos[x.s].articulos;
  const ctx = { sigla: x.s, normas: NORMAS, existe,
    anterior: x.pos > 0 ? R.claveNum(lista[x.pos - 1].n) : null,
    siguiente: x.pos < lista.length - 1 ? R.claveNum(lista[x.pos + 1].n) : null };
  for (const ref of R.buscar(x.a.t, inicioCuerpo(x.a), ctx)) {
    if (ref.sigla === x.s && ref.k === x.k) continue;
    const dest = `${ref.sigla}|${ref.k}`;
    if (!existe(ref.sigla, ref.k)) continue;            // ley no precargada
    if (!citas.has(dest)) citas.set(dest, new Set());
    citas.get(dest).add(`${x.s}|${x.n}`);
    const orig = `${x.s}|${x.k}`;
    if (!salientes.has(orig)) salientes.set(orig, new Set());
    salientes.get(orig).add(dest);
  }
}

/* ---------- Relacionados por tema (TF-IDF + coseno) ---------- */
const VACIAS = new Set(("para pero sino como cuando donde desde hasta entre sobre segun sera seran sera debe deben podra podran " +
  "dicho dicha dichos dichas este esta estos estas aquel otra otro otras otros todo toda todos todas cada mismo misma " +
  "articulo articulos inciso incisos presente codigo leyes caso casos dispuesto establecido conforme respecto parte partes " +
  "siguiente siguientes anterior anteriores numero letra cual cuales quien quienes tiene tienen haya hayan sido sean siendo " +
  "contra tambien solo misma demas dentro fuera menos mayor menor bien bienes alguna alguno ningun ninguna mediante cuyo cuya " +
  "derogado derogada reemplazado modificado agregado suprimido intercalado").split(" "));
const raiz = w => (w.length > 5 ? w.replace(/(es|s)$/, "") : w);
function terminos(a) {
  const t = R.normal(a.t.slice(inicioCuerpo(a))).replace(/[^a-zñ ]/g, " ");
  const tf = new Map();
  for (const w of t.split(" ")) if (w.length >= 4 && !VACIAS.has(w)) { const r = raiz(w); tf.set(r, (tf.get(r) || 0) + 1); }
  return tf;
}
const docs = arts.map(x => (x.a.t.length - inicioCuerpo(x.a) >= 120 ? terminos(x.a) : new Map()));
const df = new Map();
for (const tf of docs) for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
const N = docs.length;
const vectores = docs.map(tf => {
  const v = [...tf].map(([w, f]) => [w, (1 + Math.log(f)) * Math.log(N / df.get(w))])
    .filter(([w]) => df.get(w) > 1 && df.get(w) < N * 0.05)       // ni únicos ni demasiado comunes
    .sort((x, y) => y[1] - x[1]).slice(0, TERMINOS);
  const norma = Math.hypot(...v.map(x => x[1])) || 1;
  return new Map(v.map(([w, p]) => [w, p / norma]));
});
const invertido = new Map();
vectores.forEach((v, i) => { for (const [w, p] of v) { if (!invertido.has(w)) invertido.set(w, []); invertido.get(w).push([i, p]); } });

const relacionados = new Array(N);
for (let i = 0; i < N; i++) {
  const v = vectores[i];
  if (v.size < 4) continue;
  const puntaje = new Map();
  for (const [w, p] of v) for (const [j, q] of invertido.get(w)) if (j !== i) puntaje.set(j, (puntaje.get(j) || 0) + p * q);
  const x = arts[i];
  const ya = salientes.get(`${x.s}|${x.k}`) || new Set();
  const citan = citas.get(`${x.s}|${x.k}`) || new Set();
  relacionados[i] = [...puntaje].filter(([j, p]) => {
    const y = arts[j];
    if (p < UMBRAL) return false;
    if (y.s === x.s && Math.abs(y.pos - x.pos) <= 2) return false;   // los vecinos ya están en la lista lateral
    return !ya.has(`${y.s}|${y.k}`) && !citan.has(`${y.s}|${y.n}`);
  }).sort((a, b) => b[1] - a[1]).slice(0, MAX_REL).map(([j, p]) => [arts[j].s, arts[j].n, Math.round(p * 100) / 100]);
}

/* ---------- Escribir (solo si cambió, para no generar commits vacíos) ---------- */
fs.mkdirSync(SALIDA, { recursive: true });
let nCitas = 0, nRel = 0;
for (const n of normas) {
  const salida = {};
  arts.forEach((x, i) => {
    if (x.s !== n.sigla) return;
    const c = [...(citas.get(`${x.s}|${x.k}`) || [])].map(o => o.split("|"));
    const r = relacionados[i] || [];
    if (c.length || r.length) salida[x.k] = { ...(c.length ? { c } : {}), ...(r.length ? { r } : {}) };
    nCitas += c.length; nRel += r.length;
  });
  const archivo = path.join(SALIDA, `${n.sigla}.json`);
  const nuevo = JSON.stringify(salida);
  if (!fs.existsSync(archivo) || fs.readFileSync(archivo, "utf8") !== nuevo) fs.writeFileSync(archivo, nuevo);
}
console.log(`${arts.length} artículos · ${nCitas} citas · ${nRel} relacionados por tema`);
