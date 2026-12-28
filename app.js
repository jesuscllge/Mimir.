// Operación Mímir — árbol de habilidades: un major + minors / secuencias
"use strict";

let todo = null;     // datos.json, se baja una sola vez
const CLAVE = "mimir:v2";
const POR_COLUMNA = 8;
const COLORES_DEP = {
  MATE: "#5b9cf5", FISI: "#8b95a5", QUIM: "#f06fb0", CIIC: "#f2c94c", INSO: "#a974ff",
  INGE: "#7ed491", INEL: "#f2994a", ININ: "#b5e655", INME: "#c86bfa", ESPA: "#56ccf2",
  INGL: "#eb5757", EDFI: "#c9b36a",
};
// Los demás departamentos: un color fijo que sale de las letras del código
function colorDep(cod) {
  const d = cod.slice(0, 4);
  if (!COLORES_DEP[d]) COLORES_DEP[d] = `hsl(${[...d].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 55% 62%)`;
  return COLORES_DEP[d];
}
const COLORES_CAT = {
  ingles: "#eb5757", espanol: "#56ccf2", socio_humanistica: "#c792ea", libre: "#8fa3bf",
  tecnica: "#a974ff", profesional: "#c86bfa", educacion_fisica: "#c9b36a",
  alternativa: "#7ed491", ciencias: "#5b9cf5", recomendada: "#8fa3bf", especialidad: "#a974ff", fuera: "#f2994a", tesis: "#d9a21b",
};
const NOMBRES_CAT = {
  ingles: "Inglés", espanol: "Español", socio_humanistica: "Socio-humanísticas", libre: "Electivas libres",
  tecnica: "Electiva técnica", profesional: "Electivas profesionales", educacion_fisica: "Educación física",
  alternativa: "Cursos a escoger", ciencias: "Ciencias y matemáticas", recomendada: "Electivas recomendadas",
  especialidad: "Electivas de especialidad", fuera: "Fuera del área", tesis: "Tesis, proyecto o disertación",
};

const $ = (s) => document.querySelector(s);
const norm = (c) => (c || "").toUpperCase().replace(/\s+/g, "");
const bonito = (c) => c.replace(/([A-Z]{4})(\d)/g, "$1 $2").replace(/\+/g, " + ");
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

let indice = null;         // data/index.json
let major = null;          // major cargado
let extras = [];           // minors / secuencias activos
let estado = null;         // progreso del estudiante (localStorage)
let nodos = {};            // id -> {tipo:'curso'|'slot', data, x, y, el, programas, orden}
let aristas = [];          // {de, a, tipo:'pre'|'co', el}
let alias = {};            // código sustituido -> código equivalente
let opcionDe = {};         // código -> espacio "escoge uno" donde aparece
let hijos = {}, padres = {};
let seleccionado = null;

// ---------- estado guardado (uno por estudiante, compartido entre programas) ----------
function cargarEstado() {
  try { estado = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { estado = {}; }
  estado.cursos ??= {};      // codigo -> 'en_curso' | 'aprobado'
  estado.slots ??= {};       // "<major>:<slot>" -> {estado, codigo}
  estado.externos ??= [];
  estado.planificar ??= false;
  estado.extras ??= [];
  estado.notas ??= {};       // clave (código o "slot:<major>:<id>") -> {nota, creditos, titulo}
  estado.proyectadas ??= {}; // código -> nota esperada (solo simulación)
  migrarExternos();
}

// ---------- GPA (escala UPR: A=4 … F=0; P, NP, W, I no cuentan) ----------
const PUNTOS = { A: 4, B: 3, C: 2, D: 1, F: 0 };
const NOTAS = ["A", "B", "C", "D", "F", "P", "NP", "W", "I"];
const APRUEBA = new Set(["A", "B", "C", "D", "P"]);
let vista = "arbol", vistaPintada = null;
let columnasGlobal = [], arbolW = 0, arbolH = 0, medidas = {};

function entradasNotas() {
  return Object.entries(estado.notas).map(([clave, v]) => ({ clave, codigo: clave.startsWith("slot:") ? null : clave, ...v }));
}
function promedio(entradas) {
  let pts = 0, cr = 0;
  for (const e of entradas) if (e.nota in PUNTOS) { pts += PUNTOS[e.nota] * e.creditos; cr += e.creditos; }
  return { gpa: cr ? pts / cr : null, pts, cr };
}
const fmtGPA = (g) => (g == null ? "—" : g.toFixed(2));
function creditosDe(codigo) {
  const n = nodos[codigo];
  return n?.data?.creditos ?? estado.notas[codigo]?.creditos ?? null;
}
// Pone (o quita) la nota de un curso y sincroniza su estado aprobado
function ponerNota(clave, nota, creditos, titulo) {
  if (!nota) delete estado.notas[clave];
  else estado.notas[clave] = { nota, creditos, titulo };
  if (clave.startsWith("slot:")) return;
  if (nota && !nodos[clave] && !estado.propios[clave]) anadirPropio(clave, { titulo, creditos });   // entra al árbol
  if (APRUEBA.has(nota)) estado.cursos[clave] = "aprobado";
  else if (nota === "I") estado.cursos[clave] = "en_curso";
  else if (nota) delete estado.cursos[clave];
  if (nota) delete estado.proyectadas[clave];
}
function selectNota(id, actual, vacio = "—") {
  return `<select id="${id}"><option value="">${vacio}</option>${NOTAS.map((n) => `<option ${n === actual ? "selected" : ""}>${n}</option>`).join("")}</select>`;
}
function guardar() { localStorage.setItem(CLAVE, JSON.stringify(estado)); }
const claveSlot = (id) => `${major.id}:${id}`;

// ---------- requisitos ----------
function codigosDe(req) {
  if (req == null) return [];
  if (typeof req === "string") return [req];
  return Object.values(req)[0].flatMap(codigosDe);
}
// Lo que la página no puede comprobar ("48 créditos", permiso del director) no bloquea, pero se enseña
const incierto = (req) => req === "PERMISO_DIRECTOR" || req.startsWith("TEXTO:");
function evaluar(req, set) {      // true, false o null (no se puede saber)
  if (req == null) return true;
  if (typeof req === "string") return incierto(req) ? null : set.has(req);
  const [op, hs] = Object.entries(req)[0], r = hs.map((h) => evaluar(h, set));
  if (op === "y") return r.includes(false) ? false : r.includes(null) ? null : true;
  return r.includes(true) ? true : r.includes(false) ? false : null;
}
const cumple = (req, set) => evaluar(req, set) !== false;
function conEquivalencias(set) {
  for (const [viejo, nuevo] of Object.entries(alias)) if (set.has(nuevo)) set.add(viejo);
  return set;
}
function marcados(valor) {
  const s = new Set();
  for (const [c, v] of Object.entries(estado.cursos)) if (v === valor) s.add(c);
  for (const sl of Object.values(estado.slots)) if (sl.estado === valor && sl.codigo) sl.codigo.split("+").forEach((c) => s.add(c));
  return s;
}
function aprobados() {
  const s = marcados("aprobado");
  for (const e of estado.externos) s.add(e);
  return conEquivalencias(s);
}
function enCurso() { return conEquivalencias(marcados("en_curso")); }
function base() {
  const a = aprobados();
  if (estado.planificar) for (const c of enCurso()) a.add(c);
  return a;
}
// Cache por refresco: qué está aprobado y qué se puede tomar
let cache = null;
function calcularCache() {
  const ap = aprobados(), b = base();
  const tomables = new Set(Object.keys(nodos).filter((id) => nodos[id].tipo === "curso" && cumple(nodos[id].data.prerrequisitos, b)));
  const conCo = new Set([...b, ...enCurso(), ...tomables]);
  cache = { ap, b, tomables, conCo };
}
function estadoDe(id) {
  const n = nodos[id];
  const marcado = n.tipo === "curso" ? estado.cursos[id] : estado.slots[claveSlot(id)]?.estado;
  if (marcado === "aprobado") return "aprobado";
  if (marcado === "en_curso") return "en-curso";
  if (!cache) calcularCache();
  if (n.tipo === "slot") return cumple(n.data.prerrequisitos, cache.b) ? "disponible" : "bloqueado";
  if (cache.ap.has(id)) return "aprobado"; // convalidado por equivalencia o curso externo
  // disponible: prerrequisitos cumplidos y correquisitos que se pueden tomar a la vez
  return cache.tomables.has(id) && cumple(n.data.correquisitos, cache.conCo) ? "disponible" : "bloqueado";
}
const convalidado = (id) => !estado.cursos[id] && aprobados().has(id);

// ---------- carga ----------
async function json(ruta) {
  if (ruta === "catalogo.json") {      // pesa: se baja solo cuando alguien abre un curso
    const r = await fetch("catalogo.json?v=202612272134");
    if (!r.ok) throw new Error(`Falta el archivo catalogo.json (HTTP ${r.status})`);
    return r.json();
  }
  todo ??= fetch("datos.json?v=202612272134").then((r) => {
    if (!r.ok) throw new Error(`Falta el archivo datos.json (HTTP ${r.status})`);
    return r.json();
  });
  const datos = await todo;
  if (!(ruta in datos)) throw new Error(`${ruta} no está en datos.json`);
  return structuredClone(datos[ruta]);
}

// ---------- profesores (Notaso) ----------
let profes = null;   // {notaso, deptos, porCurso}
async function cargarProfes() {
  try {
    const [notaso, deptos, porCurso] = await Promise.all([
      json("profesores/notaso_uprm.json"), json("profesores/departamentos.json"), json("profesores/por_curso.json"),
    ]);
    profes = { notaso, deptos, porCurso: porCurso.cursos || {} };
  } catch { profes = null; }
}
// ---------- oferta del próximo término (RUMAD, vía scripts/rumad.py) ----------
let oferta = null;   // {etiqueta, actualizado, cursos:{COD:{titulo, secciones}}, no_ofrecidos}
async function cargarOferta() {
  try { oferta = await json("secciones/actual.json"); } catch { oferta = null; }
}
function ofertaDe(codigo) {
  if (!oferta) return null;
  const c = oferta.cursos[codigo];
  if (!c) return oferta.no_ofrecidos.includes(codigo) ? { ofrecido: false, secciones: [], disp: 0 } : null;   // null: no se ha buscado
  const disp = c.secciones.reduce((s, x) => s + Math.max(0, x.disponibles || 0), 0);
  return { ofrecido: true, secciones: c.secciones, disp, titulo: c.titulo, actualizado: c.actualizado || oferta.actualizado };
}
function ofertaCorta(codigo) {
  const o = ofertaDe(codigo);
  if (!o) return "";
  if (!o.ofrecido) return `No se ofrece en ${oferta.etiqueta}`;
  return `${o.secciones.length} ${o.secciones.length === 1 ? "sección" : "secciones"} en ${oferta.etiqueta} · ${o.disp > 0 ? `${o.disp} cupo${o.disp === 1 ? "" : "s"}` : "llenas"}`;
}
function marcaOferta(codigo) {
  const o = ofertaDe(codigo);
  if (!o) return "";
  const [cls, t] = !o.ofrecido ? ["no", "No se ofrece"] : o.disp > 0 ? ["ok", `${o.disp} cupo${o.disp === 1 ? "" : "s"}`] : ["lleno", "Secciones llenas"];
  return `<i class="oferta ${cls}" title="${esc(oferta.etiqueta)}: ${t}"></i>`;
}
function horaBonita(r) {
  return `${r.dias || ""} ${r.hora || ""}`.trim() + (r.salon ? ` · ${r.salon}` : "");
}
function seccionesHTML(codigo) {
  if (!oferta) return '<p class="muted" style="font-size:12px">Sin datos de RUMAD. Corre <code>python scripts/rumad.py</code>.</p>';
  const o = ofertaDe(codigo);
  if (!o && !EN_VIVO) return '<p class="muted">Este curso no está entre los guardados. Míralo en la oferta oficial del RUM.</p>';
  if (!o) return '<p class="muted" id="rumad-msg">Este curso todavía no se ha buscado en RUMAD.</p><button class="btn" id="btn-rumad">Buscar en RUMAD</button>';
  if (!o.ofrecido) return `<p class="muted">No aparece en la oferta de ${esc(oferta.etiqueta)}.</p>`;
  const todos = profes ? profes.notaso.profesores : {};
  const filas = o.secciones.map((s) => {
    const p = s.notaso && todos[s.notaso];
    const prof = !s.profesor ? '<span class="muted">Por asignar</span>'
      : p ? `<a href="${p.url}" target="_blank" rel="noopener">${esc(p.nombre)}</a> <b class="pct-mini" style="color:${colorPct(p.score)}">${p.score == null ? "" : p.score.toFixed(0) + "%"}</b>`
      : `${esc(nombrePropio(s.profesor))} <span class="muted" title="No está en Notaso o no se pudo emparejar">· sin Notaso</span>`;
    const cupo = s.disponibles > 0 ? `<b class="ok-txt">${s.disponibles}</b>` : `<span class="no-txt" title="${s.disponibles < 0 ? "Sobrecupo: hay más matriculados que espacios" : "Llena"}">${s.disponibles}</span>`;
    return `<tr class="${s.disponibles > 0 ? "" : "llena"}"><td><b>${esc(s.seccion)}</b>${s.reservada ? '<span title="Reservada (para ciertos programas)">*</span>' : ""}</td>
      <td>${(s.reuniones || []).map((r) => esc(horaBonita(r))).join("<br>") || "—"}</td>
      <td>${prof}</td><td class="num">${cupo}<small>/${s.cupo}</small></td></tr>`;
  }).join("");
  return `<table class="secciones"><thead><tr><th>Sec.</th><th>Horario · salón</th><th>Profesor</th><th class="num">Cupo</th></tr></thead><tbody>${filas}</tbody></table>
    <p class="muted" style="font-size:11px;margin-top:6px">RUMAD, ${esc(oferta.etiqueta)}. Cupos al ${esc(o.actualizado.replace("T", " "))}; cambian rápido en matrícula. * = sección reservada.</p>`;
}
const nombrePropio = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
const colorPct = (s) => (s == null ? "var(--texto-2)" : s >= 85 ? "var(--verde)" : s >= 70 ? "var(--ambar)" : "var(--rojo)");

const MIN_EVAL = 5;
// Profesores de un curso. Si RUMAD tiene secciones, SOLO salen los que dan
// esas secciones (con o sin Notaso). El departamento completo es un último
// recurso, escondido y marcado como tal, porque no dice quién da el curso.
function profesoresDe(codigo) {
  const todos = profes ? profes.notaso.profesores : {};
  const deptos = profes ? profes.deptos[codigo.slice(0, 4)] || [] : [];
  const o = ofertaDe(codigo);
  if (o && o.ofrecido) {
    const por = new Map();
    for (const s of o.secciones) {
      if (!s.profesor) continue;
      const clave = s.notaso || "rumad:" + s.profesor;
      const p = por.get(clave) || (s.notaso && todos[s.notaso]
        ? { slug: s.notaso, ...todos[s.notaso] }
        : { nombre: nombrePropio(s.profesor), sinNotaso: true });
      p.secciones = [...(p.secciones || []), s.seccion];
      p.cupos = (p.cupos || 0) + Math.max(0, s.disponibles || 0);
      por.set(clave, p);
    }
    const lista = [...por.values()];
    ordenarProfes(lista);
    return { modo: "curso", lista, deptos, porAsignar: o.secciones.some((s) => !s.profesor) };
  }
  const lista = Object.entries(todos).filter(([, p]) => deptos.includes(p.departamento)).map(([slug, p]) => ({ slug, ...p }));
  ordenarProfes(lista);
  return { modo: o ? "no-ofrecido" : "sin-rumad", lista, deptos };
}
function ordenarProfes(lista) {
  const fiable = (p) => (p.sinNotaso ? -1 : p.evaluaciones == null ? 1 : p.evaluaciones >= MIN_EVAL ? 2 : 0);
  lista.sort((a, b) => fiable(b) - fiable(a) || (b.score ?? -1) - (a.score ?? -1) || (b.evaluaciones ?? 0) - (a.evaluaciones ?? 0));
}
let filtroProfe = "", verTodosProfes = false, verDepto = false;
function profesHTML(codigo) {
  if (!profes) return '<p class="muted" style="font-size:12px">No hay datos de profesores. Corre <code>python scripts/notaso.py --lista</code>.</p>';
  const { modo, lista, deptos, porAsignar } = profesoresDe(codigo);
  const pie = `<p class="muted" style="font-size:11px;margin-top:8px">% de <a href="https://notaso.com" target="_blank" rel="noopener" style="color:var(--cian)">Notaso</a>${profes.notaso.actualizado_lista ? ` (actualizado ${profes.notaso.actualizado_lista})` : ""}: opinión de estudiantes; con menos de ${MIN_EVAL} evaluaciones dice poco.</p>`;
  let intro;
  if (modo === "curso") {
    if (!lista.length) return `<p class="muted">No hay profesor asignado en el curso.</p>`;
    intro = `Quienes dan este curso en ${esc(oferta.etiqueta)}, según RUMAD${porAsignar ? " (hay secciones por asignar)" : ""}.`;
  } else {
    const porque = modo === "no-ofrecido" ? `No se ofrece en ${esc(oferta.etiqueta)}, así que no se sabe quién lo dará.`
      : "No hay datos de RUMAD para saber quién lo da.";
    if (!verDepto) return `<p class="muted" style="font-size:12px">${porque}</p>${deptos.length ? `<button class="btn link" id="btn-depto">Ver profesores de ${deptos.map(esc).join(" / ")} (no necesariamente dan este curso)</button>` : ""}`;
    intro = `<b>Ojo:</b> todos los de ${deptos.map(esc).join(", ")}; no necesariamente dan este curso.`;
  }
  const f = filtroProfe.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const visibles = lista.filter((p) => !f || p.nombre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(f));
  const mostrar = verTodosProfes || f ? visibles : visibles.slice(0, 6);
  return `
    <p class="muted" style="font-size:12px">${intro}</p>
    ${lista.length > 6 ? `<input type="text" id="in-profe" placeholder="Buscar profesor…" value="${esc(filtroProfe)}" style="width:100%;margin-bottom:6px">` : ""}
    <ul class="profes">${mostrar.map((p) => `
      <li>${p.sinNotaso ? `<span>${esc(p.nombre)}</span>` : `<a href="${p.url}" target="_blank" rel="noopener">${esc(p.nombre)}</a>`}
        <span class="pct" style="color:${colorPct(p.score)}">${p.sinNotaso || p.score == null ? "—" : p.score.toFixed(0) + "%"}</span>
        <small>${[p.secciones ? `sec. ${p.secciones.join(", ")}${p.cupos ? ` · ${p.cupos} cupo${p.cupos === 1 ? "" : "s"}` : " · llenas"}` : null,
          p.sinNotaso ? "no está en Notaso" : null,
          p.evaluaciones == null ? null : `${p.evaluaciones} ${p.evaluaciones === 1 ? "evaluación" : "evaluaciones"}${p.evaluaciones < MIN_EVAL ? " (pocas)" : ""}`,
          modo !== "curso" && deptos.length > 1 ? esc(p.departamento) : null].filter(Boolean).join(" · ")}</small></li>`).join("")}</ul>
    ${!f && visibles.length > 6 ? `<button class="btn link" id="btn-profes">${verTodosProfes ? "Ver menos" : `Ver todos (${visibles.length})`}</button>` : ""}
    ${pie}`;
}function conectarProfes(codigo) {
  const caja = $("#profes-caja");
  if (!caja) return;
  const pintar = () => { caja.innerHTML = profesHTML(codigo); conectar(); };
  const conectar = () => {
    const inp = $("#in-profe");
    if (inp) inp.oninput = () => { filtroProfe = inp.value; const pos = inp.selectionStart; pintar(); const n = $("#in-profe"); n.focus(); n.setSelectionRange(pos, pos); };
    const b = $("#btn-profes");
    if (b) b.onclick = () => { verTodosProfes = !verTodosProfes; pintar(); };
    const d = $("#btn-depto");
    if (d) d.onclick = () => { verDepto = true; pintar(); };
  };
  conectar();
}

async function iniciar() {
  indice = await json("index.json");
  await Promise.all([cargarProfes(), cargarOferta()]);
  if (!EN_VIVO) await alEmpezarCupos();
  cargarEstado();
  estado.ui = { modo: innerWidth <= 760 ? "lista" : "arbol", filtro: "todo", resaltar: "", lineasHover: false, zoom: 1, tema: "claro", ...(estado.ui || {}) };
  if (estado.ui.estilo !== 2) { estado.ui.estilo = 2; estado.ui.tema = "claro"; }  // estética nueva: empieza en claro
  aplicarTema();
  conectarUI();
  $("#btn-programa").onclick = () => abrirInicio("programa");
  $("#btn-minors").onclick = () => abrirInicio("minors");
  $("#marca").onclick = () => abrirInicio();
  $("#chk-plan").checked = estado.planificar;
  $("#chk-plan").onchange = (e) => { estado.planificar = e.target.checked; guardar(); refrescar(); };
  if (indice.majors.some((m) => m.id === estado.major)) await cargarProgramas();
  else { vista = "inicio"; pintarPanel(); }
}

async function cargarProgramas() {
  const m = indice.majors.find((x) => x.id === estado.major);
  major = { ...(await json(m.archivo)), nivel: m.nivel };
  extras = await Promise.all(minorsPosibles().filter((c) => estado.extras.includes(c.id)).map((c) => json(c.archivo)));
  if (Object.keys(estado.propios).length) await pedirCatalogo().catch(() => {});      // sus títulos y prerrequisitos salen de ahí
  catReglas = null;
  $("#menu-major").textContent = major.nombre + (major.opcion ? `, ${major.opcion}` : "");
  $("#menu-cambios").hidden = !minorsPosibles().length;
  $("#complementos").innerHTML = extras.map((x) => `<label><input type="checkbox" value="${x.id}" checked>${esc(x.nombre)}</label>`).join("") || '<span class="muted">Ninguno todavía.</span>';
  $("#complementos").querySelectorAll("input").forEach((ch) => (ch.onchange = () => alternarMinor(ch.value)));
  $("#sub-major").textContent = [major.nombre + (major.opcion ? `, ${major.opcion}` : ""), ...extras.map((p) => p.corto)].join(" + ") +
    ` · ${/^Cat/.test(major.version_curriculo) ? "" : "currículo "}${major.version_curriculo}`;
  seleccionado = null;
  construir();
  refrescar();
}

// ---------- construcción del árbol ----------
function rolEn(prog, codigo) {
  const r = prog.reglas.find((x) => x.cursos.includes(codigo));
  return r ? r.tipo : null;
}

function construir() {
  const arbol = $("#arbol");
  arbol.querySelectorAll(".nodo, .col-titulo").forEach((e) => e.remove());
  desenfocar();      // un nodo que se quita ya no avisa cuando el ratón sale de él
  nodos = {}; aristas = []; hijos = {}; padres = {}; alias = {}; opcionDe = {};
  for (const p of [major, ...extras]) for (const e of p.equivalencias || []) alias[e.sustituye] = e.curso;

  const css = getComputedStyle(document.documentElement);
  const W = parseInt(css.getPropertyValue("--col")), G = parseInt(css.getPropertyValue("--gap-col"));
  const H = parseInt(css.getPropertyValue("--nodo-h")), VG = 14, TOP = 60;

  medidas = { W, G, H, VG, TOP };

  // cada semestre junta lo del currículo, lo que el estudiante movió y lo que añadió
  const porSem = {}, puestos = new Set(), sitio = acomodo();
  const poner = (n, nativo) => {
    const s = sitio[n.id], c = s?.c ?? nativo, k = (porSem[c] ??= []);
    puestos.add(n.id);
    k.push({ ...n, col: c, nativo, lugar: s?.y ?? k.length });
  };
  for (const c of major.cursos) poner({ id: c.codigo, tipo: "curso", data: c, orden: semestreDe(c) }, semestreDe(c));
  for (const s of major.espacios_electivos) poner({ id: s.id, tipo: "slot", data: s, orden: semestreDe(s) }, semestreDe(s));
  const nSem = Math.max(...Object.keys(porSem).map(Number), ...major.cursos.map(semestreDe));

  // columnas: [{titulo, sub, color?, col?, items:[{id,tipo,data,orden,col,nativo}]}]
  const deExtras = [];
  const etiquetas = {}; // codigo -> [{prog, rol}]
  for (const p of extras) {
    const propios = [];
    const orden = { todos: 0, apoyo: 1, elegir: 2 };
    const cursos = [...p.cursos].sort((a, b) => (orden[rolEn(p, a.codigo)] ?? 3) - (orden[rolEn(p, b.codigo)] ?? 3));
    for (const c of cursos) {
      (etiquetas[c.codigo] ??= []).push({ prog: p, rol: rolEn(p, c.codigo) });
      if (puestos.has(c.codigo)) continue;
      if (!sitio[c.codigo] && listaLarga(p, c.codigo) && !estado.cursos[c.codigo]) continue;
      const n = { id: c.codigo, tipo: "curso", data: c, orden: 99 };
      if (sitio[c.codigo]) poner(n, undefined);
      else { puestos.add(c.codigo); propios.push(n); }
    }
    for (const s of espaciosDe(p)) {
      etiquetas[s.id] = [{ prog: p, rol: "elegir" }];
      const n = { id: s.id, tipo: "slot", data: s, orden: 99 };
      if (sitio[s.id]) poner(n, undefined); else propios.push(n);
    }
    for (let i = 0; i < propios.length; i += POR_COLUMNA) {
      deExtras.push({ titulo: p.corto, sub: i === 0 ? p.nombre.replace(/^(Minor|Secuencia Curricular) en /, "") : "continuación", color: p.color, items: propios.slice(i, i + POR_COLUMNA) });
    }
  }
  for (const [cod, p] of Object.entries(estado.propios)) {
    if (puestos.has(cod)) continue;
    poner({ id: cod, tipo: "curso", orden: 99, propio: true, data: { codigo: cod, titulo: p.titulo, creditos: p.creditos, prerrequisitos: catalogo?.[cod]?.pre ?? null, correquisitos: catalogo?.[cod]?.co ?? null, prereq_por_confirmar: !catalogo?.[cod] } }, p.col);
  }
  for (let i = 1; i <= nSem; i++) porSem[i] ??= [];
  const columnas = Object.keys(porSem).map(Number).sort((a, b) => a - b).map((c) => {
    const items = porSem[c].sort((a, b) => a.lugar - b.lugar), [titulo, sub] = nombreSem(c);
    return { titulo, sub, cr: items.reduce((s, x) => s + x.data.creditos, 0), col: c, items };
  }).concat(deExtras);
  $("#btn-orden").hidden = !Object.keys(sitio).length;

  let maxY = 0;
  columnas.forEach((k, i) => {
    const x = (k.x = i * (W + G));
    const t = document.createElement("div");
    t.className = "col-titulo" + (k.color ? " prog" : "");
    if (k.color) t.style.setProperty("--c", k.color);
    t.style.left = x + "px";
    t.innerHTML = `<b>${esc(k.titulo)}</b>${esc(k.sub)}${k.cr == null ? "" : ` · ${k.cr} cr`}`;
    arbol.appendChild(t);

    k.items.forEach((n, j) => {
      const y = TOP + j * (H + VG);
      maxY = Math.max(maxY, y + H);
      const el = document.createElement("div");
      const tags = (etiquetas[n.id] || []).map(({ prog, rol }) =>
        `<span class="tag" style="--c:${prog.color}" title="${esc(prog.nombre)}${rol === "elegir" ? " (electiva)" : rol === "apoyo" ? " (prerrequisito, no cuenta)" : ""}">${esc(prog.corto)}${rol === "elegir" ? "?" : ""}</span>`).join("");
      const opcional = n.tipo === "curso" && n.orden === 99 && !n.propio && (etiquetas[n.id] || []).every((e) => e.rol !== "todos");
      el.className = "nodo" + (n.tipo === "slot" || opcional ? " electivo" : "") + (n.propio ? " propio" : "");
      el.style.left = x + "px"; el.style.top = y + "px";
      if (n.tipo === "curso") {
        el.style.setProperty("--dep", colorDep(n.id));
        el.innerHTML = `<div class="cod"><span>${bonito(n.id)}<span class="tags">${tags}</span></span><small>${marcaOferta(n.id)}${n.data.creditos} cr</small></div><div class="tit">${esc(n.data.titulo)}</div>`;
      } else {
        el.style.setProperty("--dep", COLORES_CAT[n.data.categoria] || "#777");
        el.innerHTML = `<div class="cod"><span class="slot-cod"></span><small>${n.data.creditos} cr</small></div><div class="tit">${esc(n.data.titulo)}</div>`;
      }
      el.onmouseenter = () => enfocar(n.id);
      el.onmouseleave = desenfocar;
      el.onclick = () => { if (!recienArrastrado) seleccionar(n.id); };
      hacerArrastrable(el, n.id);
      arbol.appendChild(el);
      nodos[n.id] = { ...n, x, y, el, programas: etiquetas[n.id] || [] };
      hijos[n.id] = new Set(); padres[n.id] = new Set();
    });
  });

  // aristas
  for (const [id, n] of Object.entries(nodos)) if (!n.data.suelto) for (const c of n.data.opciones || []) for (const x of c.split("+")) opcionDe[x] ??= id;
  for (const [id, n] of Object.entries(nodos)) {
    for (const [req, tipo] of [[n.data.prerrequisitos, "pre"], [n.data.correquisitos, "co"]]) {
      for (const cod of new Set(codigosDe(req))) {
        const de = nodoDe(cod);
        if (!de || de === id || aristas.some((a) => a.de === de && a.a === id)) continue;
        aristas.push({ de, a: id, tipo });
        hijos[de].add(id); padres[id].add(de);
      }
    }
  }

  columnasGlobal = columnas;
  const svg = $("#aristas");
  const ancho = columnas.length * (W + G);
  arbolW = ancho; arbolH = maxY + 20;
  arbol.style.width = ancho + "px";
  arbol.style.height = maxY + 20 + "px";
  svg.setAttribute("width", ancho); svg.setAttribute("height", maxY + 20);
  svg.innerHTML = "";
  for (const a of aristas) {
    const d = nodos[a.de], h = nodos[a.a];
    let path;
    if (d.x === h.x) {
      const y1 = d.y + H / 2, y2 = h.y + H / 2;
      path = `M${d.x},${y1} C${d.x - 28},${y1} ${h.x - 28},${y2} ${h.x},${y2}`;
    } else if (d.x > h.x) { // va hacia atrás (p.ej. curso de un minor que pide algo del major tardío): curva por debajo
      const x1 = d.x, y1 = d.y + H, x2 = h.x + W, y2 = h.y + H;
      path = `M${x1},${y1} C${x1},${y1 + 40} ${x2},${y2 + 40} ${x2},${y2}`;
    } else {
      const x1 = d.x + W, y1 = d.y + H / 2, x2 = h.x, y2 = h.y + H / 2;
      const dx = Math.max(30, (x2 - x1) / 2);
      path = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    }
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", path);
    if (a.tipo === "co") p.classList.add("co");
    svg.appendChild(p);
    a.el = p;
  }
}

// Nodo que cubre un código: el curso, su equivalente o el espacio "escoge uno" que lo incluye
function nodoDe(cod) {
  if (nodos[cod]) return cod;
  if (nodos[alias[cod]]) return alias[cod];
  return opcionDe[cod] || null;
}
// Electivas de un minor con listas enormes: el árbol enseña un espacio por cada una que hay que escoger
const larga = (r) => r.tipo === "elegir" && r.cursos.length > 15;
const listaLarga = (p, cod) => p.reglas.filter((r) => r.cursos.includes(cod)).every(larga);
const espaciosDe = (p) => p.reglas.flatMap((r, i) => (larga(r) ? Array.from({ length: r.cantidad }, (_, k) => ({
  id: `${p.id}-${i}-${k + 1}`, categoria: "alternativa", titulo: r.titulo, creditos: 3, opciones: r.cursos, patron: r.cursos, suelto: true, prerrequisitos: null,
})) : []));

// ---------- cadena ----------
function recorrer(id, mapa, out = new Set()) {
  for (const n of mapa[id] || []) if (!out.has(n)) { out.add(n); recorrer(n, mapa, out); }
  return out;
}
function desbloquea(id) {
  const s = new Set();
  const ir = (x) => { for (const a of aristas) if (a.de === x && a.tipo === "pre" && !s.has(a.a)) { s.add(a.a); ir(a.a); } };
  ir(id);
  return s;
}
function enfocar(id) {
  const cadena = new Set([...recorrer(id, padres), ...recorrer(id, hijos), id]);
  $("#arbol").classList.add("enfoque");
  for (const [k, n] of Object.entries(nodos)) {
    n.el.classList.toggle("cadena", cadena.has(k));
    n.el.classList.toggle("foco", k === id);
  }
  for (const a of aristas) a.el.classList.toggle("cadena", cadena.has(a.de) && cadena.has(a.a));
}
function desenfocar() { $("#arbol").classList.remove("enfoque"); }

// ---------- refresco ----------
function refrescar() {
  calcularCache();
  const listo = (id) => estadoDe(id) === "aprobado";
  for (const [id, n] of Object.entries(nodos)) {
    n.el.classList.remove("aprobado", "en-curso", "disponible", "bloqueado");
    n.el.classList.add(estadoDe(id));
    n.el.classList.toggle("seleccionado", id === seleccionado);
    if (n.tipo === "slot") {
      const cod = estado.slots[claveSlot(id)]?.codigo;
      n.el.querySelector(".slot-cod").textContent = cod ? bonito(cod) : nombreEspacio(n.data);
    }
  }
  for (const a of aristas) a.el.classList.toggle("hecha", listo(a.de) && listo(a.a));
  pintarOrden();
  aplicarFiltros();
  if (estado.ui.modo === "lista") pintarLista();
  const { hechos, total } = creditosMajor();
  $("#prog-fill").style.width = (100 * hechos / total).toFixed(1) + "%";
  $("#prog-txt").textContent = `${hechos} / ${total} cr`;
  pintarPanel();
}

const nombreEspacio = (s) => ({ alternativa: "Escoge uno", tesis: /proyecto|internado/i.test(s.titulo) ? "Proyecto" : /seminar/i.test(s.titulo) ? "Seminario" : "Investigación" }[s.categoria] || "Electiva");

function creditosMajor() {
  let hechos = 0, curso = 0;
  const porCat = {};
  const ap = aprobados();
  for (const c of major.cursos) {
    const cat = c.concentracion ? "Concentración" : "Otros cursos requeridos";
    porCat[cat] ??= [0, 0]; porCat[cat][1] += c.creditos;
    if (ap.has(c.codigo)) { hechos += c.creditos; porCat[cat][0] += c.creditos; }
    if (estado.cursos[c.codigo] === "en_curso") curso += c.creditos;
  }
  for (const s of major.espacios_electivos) {
    const cat = NOMBRES_CAT[s.categoria] || s.categoria;
    porCat[cat] ??= [0, 0]; porCat[cat][1] += s.creditos;
    const e = estado.slots[claveSlot(s.id)]?.estado;
    if (e === "aprobado") { hechos += s.creditos; porCat[cat][0] += s.creditos; }
    if (e === "en_curso") curso += s.creditos;
  }
  return { hechos, curso, total: major.creditos_totales, porCat };
}

function progresoPrograma(p) {
  const ap = aprobados();
  const cred = Object.fromEntries(p.cursos.map((c) => [c.codigo, c.creditos]));
  let hechos = 0;
  const lineas = [], usado = new Set(), veces = (c) => p.reglas.filter((r) => r.cursos.includes(c)).length;
  for (const r of p.reglas) {
    // un curso que sale en dos listas cuenta en una sola
    const listos = r.cursos.filter((c) => ap.has(c) && !usado.has(c)).sort((a, b) => veces(a) - veces(b) || cred[b] - cred[a]);
    if (r.tipo !== "apoyo") listos.slice(0, r.cantidad ?? listos.length).forEach((c) => usado.add(c));
    if (r.tipo === "todos") {
      hechos += listos.reduce((s, c) => s + cred[c], 0);
      lineas.push(`${r.titulo}: ${listos.length} / ${r.cursos.length}`);
    } else if (r.tipo === "elegir") {
      const usados = listos.slice(0, r.cantidad).map((c) => cred[c]);
      hechos += usados.reduce((s, x) => s + x, 0);
      lineas.push(`${r.titulo}: ${Math.min(listos.length, r.cantidad)} / ${r.cantidad}`);
    } else {
      lineas.push(`${r.titulo}: ${listos.length ? "✓" : "pendiente"}`);
    }
  }
  return { hechos, lineas };
}

function avisosPrograma(p) {
  const out = [];
  if (p.excluye_majors?.includes(major.id)) {
    out.push(`No puedes solicitar este minor desde ${major.nombre}. Podrás hacerlo cuando estés en otro programa.`);
  }
  if (p.maximo_aprobado_al_solicitar) {
    const { hechos } = progresoPrograma(p);
    const limite = p.creditos_totales * p.maximo_aprobado_al_solicitar;
    if (hechos > limite) out.push(`Ya aprobaste ${hechos} de ${p.creditos_totales} créditos del minor: más del ${p.maximo_aprobado_al_solicitar * 100}% permitido al solicitar. Habla con el departamento.`);
    else if (hechos > 0) out.push(`Llevas ${hechos} de ${p.creditos_totales} créditos del minor. Tienes que solicitarlo antes de pasar de ${limite} créditos aprobados.`);
  }
  return out;
}

// ---------- panel ----------
function seleccionar(id) {
  seleccionado = seleccionado === id ? null : id;
  filtroProfe = ""; verTodosProfes = false; verDepto = false;
  refrescar();
}

function reqHTML(req, set, raiz = true) {
  if (req == null) return '<span class="muted">Ninguno</span>';
  if (typeof req === "string") {
    if (incierto(req)) return `<span class="duda">${req === "PERMISO_DIRECTOR" ? "Permiso del director" : `<span lang="en">${esc(req.slice(6))}</span>`} <small>(por confirmar)</small></span>`;
    const ok = set.has(req);
    return `<span class="${ok ? "ok" : "no"}">${ok ? "✓" : "✗"} ${bonito(req)}</span>`;
  }
  const [op, hs] = Object.entries(req)[0];
  const txt = hs.map((h) => reqHTML(h, set, false)).join(op === "y" ? " <b>y</b> " : " <b>o</b> ");
  return raiz ? txt : `(${txt})`;
}
function reqTexto(req, raiz = true) {
  if (typeof req === "string") return req === "PERMISO_DIRECTOR" ? "permiso del director" : incierto(req) ? req.slice(6) : bonito(req);
  const [op, hs] = Object.entries(req)[0];
  const txt = hs.map((h) => reqTexto(h, false)).join(op === "y" ? " y " : " o ");
  return raiz ? txt : `(${txt})`;
}
const tagsHTML = (n) => n.programas.map(({ prog }) => `<span class="tag" style="--c:${prog.color}">${esc(prog.corto)}</span>`).join("");

function pintarProgreso(p) {

  const { hechos, curso, total, porCat } = creditosMajor();
  const b = base();
  const reco = recomendados(8);

  p.innerHTML = `${tabsHTML()}
    ${hero(["<span>Tu progreso</span>", etq(sigla(major)), `<span>${hechos} de ${total} créditos</span>`], "Progreso", "Cuánto llevas y qué te conviene tomar ahora.")}
    <div class="tarjetas">
    <div class="prog-bloque" style="--c:var(--oro)">
      <h4>${esc(major.nombre)}</h4>
      <div class="medidor"><div style="width:${(100 * hechos / total).toFixed(1)}%"></div></div>
      <p class="muted">${hechos} de ${total} créditos (${(100 * hechos / total).toFixed(0)}%)${curso ? ` · ${curso} en curso` : ""}</p>
      <div class="stats">${Object.entries(porCat).map(([k, [h, t]]) => `<span>${k}</span><span>${h} / ${t}</span>`).join("")}</div>
    </div>
    ${extras.map((x) => {
      const pr = progresoPrograma(x);
      return `<div class="prog-bloque" style="--c:${x.color}">
        <h4>${esc(x.nombre)}</h4>
        <div class="medidor"><div style="width:${Math.min(100, 100 * pr.hechos / x.creditos_totales).toFixed(1)}%"></div></div>
        <p class="muted">${pr.hechos} de ${x.creditos_totales} créditos</p>
        <div class="stats">${pr.lineas.map((l) => { const i = l.lastIndexOf(": "); return `<span>${esc(l.slice(0, i))}</span><span>${esc(l.slice(i + 2))}</span>`; }).join("")}</div>
        ${avisosPrograma(x).map((a) => `<div class="aviso">${esc(a)}</div>`).join("")}
        <details><summary class="muted" style="cursor:pointer;font-size:12px">Cursos, requisitos de admisión y notas</summary>
          ${requisitosProgramaHTML(x)}
          <ul style="font-size:12px;padding-left:18px">${[...x.requisitos_admision, ...x.notas].map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
          <p class="muted" style="font-size:12px">${fuenteHTML(x)}</p>
        </details>
      </div>`;
    }).join("")}
    </div>

    <h3>Recomendados ahora</h3>
    ${reco.length ? `<ul class="reco">${reco.map(({ id, n, d }) => `
      <li data-id="${id}"><b>${bonito(id)} ${tagsHTML(n)}</b><small>${esc(n.data.titulo)}<br>${d ? `desbloquea ${d} curso${d > 1 ? "s" : ""}` : "no desbloquea otros"}${n.data.correquisitos && !cumple(n.data.correquisitos, b) ? `<br>tomar junto con: ${reqTexto(n.data.correquisitos)}` : ""}${ofertaCorta(id) ? `<br><span class="${ofertaDe(id).disp ? "ok-txt" : "no-txt"}">${esc(ofertaCorta(id))}</span>` : ""}</small></li>`).join("")}</ul>`
      : '<p class="muted">Nada disponible todavía. Marca los cursos que ya aprobaste.</p>'}
    <p class="muted" style="font-size:12px">Orden: primero los que más cursos desbloquean (la ruta crítica), luego los que van antes en la secuencia.</p>

    <h3>Datos</h3>
    <p class="muted" style="font-size:12px">Fuente: ${fuenteHTML(major)} (${esc(major.version_curriculo)}). Tu progreso se guarda solo en este navegador y se comparte entre majors.</p>
    ${(major.notas || []).map((t) => `<p class="muted" style="font-size:12px">• ${esc(t)}</p>`).join("")}
    <div class="botones"><button class="btn" id="btn-reset">Borrar mi progreso</button></div>
  `;
  conectarTabs(p);
  conectarCursos(p);
  p.querySelectorAll(".reco li").forEach((li) => (li.onclick = () => seleccionar(li.dataset.id)));
  $("#btn-reset").onclick = () => {
    if (confirm("¿Borrar todo tu progreso en este navegador?")) {
      const { major: m, extras: x, ui } = estado;
      localStorage.removeItem(CLAVE); cargarEstado(); Object.assign(estado, { major: m, extras: x, ui }); guardar(); rehacer();
    }
  };
}

function recomendados(n) {
  return Object.entries(nodos)
    .filter(([id, x]) => x.tipo === "curso" && !x.data.prereq_por_confirmar && estadoDe(id) === "disponible")
    .map(([id, x]) => ({ id, n: x, d: desbloquea(id).size }))
    .sort((a, z) => z.d - a.d || a.n.orden - z.n.orden)
    .slice(0, n);
}

// ---------- asistente de AI ----------
// El contexto se arma aquí (el progreso vive en este navegador) y va al
// servidor local, que es quien tiene la credencial de Claude.
function contextoAsistente() {
  const L = [];
  const est = { aprobado: "aprobado", "en-curso": "en curso", disponible: "disponible", bloqueado: "bloqueado" };
  const todas = entradasNotas();
  const conc = new Set(major.cursos.filter((c) => c.concentracion).map((c) => c.codigo));
  const g = promedio(todas), gc = promedio(todas.filter((e) => conc.has(e.codigo)));
  const { hechos, total } = creditosMajor();
  L.push(`Fecha: ${new Date().toISOString().slice(0, 10)}`);
  L.push(`Programa: ${major.nombre}${major.opcion ? `, ${major.opcion}` : ""} (${major.universidad || "UPRM"}), currículo ${major.version_curriculo}. ${hechos}/${total} créditos.`);
  L.push(`GPA general: ${fmtGPA(g.gpa)} (${g.cr} cr con nota). GPA de concentración: ${fmtGPA(gc.gpa)} (${gc.cr} cr).`);
  if (estado.planificar) L.push("Modo 'planificar próximo semestre' activado: los cursos en curso cuentan como aprobados.");
  for (const x of extras) {
    L.push(`\nPrograma adicional: ${x.nombre} [${x.corto}], ${progresoPrograma(x).hechos}/${x.creditos_totales} cr.`);
    for (const r of x.reglas) L.push(`  Regla ${r.tipo}${r.cantidad ? ` (${r.cantidad})` : ""}: ${r.titulo || ""} — ${r.cursos.join(", ")}`);
    for (const t of [...(x.requisitos_admision || []), ...(x.notas || [])]) L.push(`  • ${t}`);
    for (const a of avisosPrograma(x)) L.push(`  ⚠ ${a}`);
  }
  if (todas.length) L.push(`Notas: ${todas.map((e) => `${e.codigo || e.clave} ${e.nota} (${e.creditos} cr)`).join("; ")}`);
  const espera = Object.entries(estado.proyectadas);
  if (espera.length) L.push(`Notas esperadas en cursos en curso: ${espera.map(([c, n]) => `${c} ${n}`).join(", ")}`);

  L.push(`\nRecomendados por la página (más desbloquean primero): ${recomendados(10).map(({ id, d }) => `${id} (abre ${d})`).join(", ") || "ninguno"}`);
  if (oferta) L.push(`\nOferta de RUMAD: ${oferta.etiqueta}, cupos al ${oferta.actualizado}. "*" = sección reservada.`);

  L.push("\nCURSOS (código | título | cr | ubicación | estado | prerrequisitos | correquisitos | programas | oferta):");
  for (const [id, n] of Object.entries(nodos)) {
    if (n.tipo === "slot") {
      const s = estado.slots[claveSlot(id)] || {};
      L.push(`[electiva] ${n.data.titulo} | ${n.data.creditos} cr | año ${n.data.anio} sem ${n.data.semestre} | ${s.estado || "pendiente"}${s.codigo ? ` (usó ${s.codigo})` : ""}${n.data.patron ? ` | aplica: ${n.data.patron.join(", ")}` : ""}`);
      continue;
    }
    const c = n.data;
    if (n.propio) { L.push(`${id} | ${c.titulo} | ${c.creditos} cr | añadido por el estudiante, fuera del currículo | ${est[estadoDe(id)]}`); continue; }
    const progs = n.programas.map(({ prog, rol }) => `${prog.corto}:${rol}`).join(" ");
    let linea = `${id} | ${c.titulo} | ${c.creditos} cr | ${c.anio ? `año ${c.anio} sem ${c.semestre}` : "minor/sec."} | ${est[estadoDe(id)]}${convalidado(id) ? " (por equivalencia)" : ""} | pre: ${c.prereq_por_confirmar ? "por confirmar" : c.prerrequisitos ? reqTexto(c.prerrequisitos) : "—"} | co: ${c.correquisitos ? reqTexto(c.correquisitos) : "—"}${progs ? ` | ${progs}` : ""}`;
    const o = ofertaDe(id);
    if (o && estadoDe(id) !== "aprobado") {
      if (!o.ofrecido) linea += " | no se ofrece";
      else {
        const notaso = profes ? profes.notaso.profesores : {};
        linea += " | secciones: " + o.secciones.map((s) => {
          const p = s.notaso && notaso[s.notaso];
          const prof = !s.profesor ? "por asignar" : p ? `${p.nombre} ${p.score == null ? "" : p.score.toFixed(0) + "%"}${p.evaluaciones != null ? `/${p.evaluaciones}ev` : ""}` : nombrePropio(s.profesor);
          return `${s.seccion}${s.reservada ? "*" : ""} ${(s.reuniones || []).map((r) => `${r.dias} ${r.hora}`).join("+")} ${prof} cupo ${s.disponibles}/${s.cupo}`;
        }).join("; ");
      }
    }
    L.push(linea);
  }
  return L.join("\n");
}

const ASISTENTE_ACTIVO = false;   // apagado por ahora; el código queda listo para prenderlo
let chat = JSON.parse(sessionStorage.getItem("mimir:chat") || "[]");
let pensando = false;
const SUGERENCIAS = [
  "¿Qué cursos me recomiendas para el próximo semestre y con qué profesor?",
  "Ármame un horario de 15-17 créditos sin choques y con cupo.",
  "¿Cuándo me conviene solicitar el minor de Computación?",
  "¿Qué me falta para la secuencia de Física?",
];
function mdSimple(t) {
  return esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|\n)_([^_\n]+)_(?=\n|$)/g, "$1<i>$2</i>")
    .replace(/(^|\n)#{1,4} ([^\n]+)/g, "$1<b>$2</b>")
    .replace(/(^|\n)\s*[-*] /g, "$1• ").replace(/\n/g, "<br>");
}
function pintarAsistente(p) {
  if (!ASISTENTE_ACTIVO) {
    p.innerHTML = `${hero([etq("Pronto")], "Asistente", "No disponible por ahora.")}`;
    return conectarTabs(p);
  }
  p.innerHTML = `${tabsHTML()}
    ${hero(["<span>Pregúntale a Mímir</span>"], "Asistente")}
    <p class="muted" style="font-size:12px">Conoce tu progreso, tus notas, la oferta de RUMAD y Notaso de esta página. Confirma lo oficial con tu consejero.</p>
    <div id="chat" class="chat">${chat.length ? chat.map((m) => `<div class="msg ${m.role}">${mdSimple(m.content)}</div>`).join("")
      : `<div class="sugerencias">${SUGERENCIAS.map((s) => `<button class="chip" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div>`}</div>
    <div class="chat-entrada">
      <textarea id="in-chat" rows="2" placeholder="Pregúntale a Mímir…" ${pensando ? "disabled" : ""}></textarea>
      <button class="btn" id="btn-chat" ${pensando ? "disabled" : ""}>${pensando ? "…" : "Enviar"}</button>
    </div>
    ${chat.length ? '<button class="btn link" id="btn-nuevo" style="font-size:12px">Nueva conversación</button>' : ""}`;
  conectarTabs(p);
  const caja = $("#chat");
  caja.scrollTop = caja.scrollHeight;
  const enviar = (texto) => { texto = texto.trim(); if (texto && !pensando) preguntar(texto); };
  $("#btn-chat").onclick = () => enviar($("#in-chat").value);
  $("#in-chat").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(e.target.value); } };
  p.querySelectorAll("[data-sug]").forEach((b) => (b.onclick = () => enviar(b.dataset.sug)));
  const nuevo = $("#btn-nuevo");
  if (nuevo) nuevo.onclick = () => { chat = []; sessionStorage.removeItem("mimir:chat"); pintarPanel(); };
  if (!pensando) $("#in-chat").focus();
}
async function preguntar(texto) {
  chat.push({ role: "user", content: texto });
  const resp = { role: "assistant", content: "" };
  chat.push(resp);
  pensando = true;
  pintarPanel();
  const burbuja = () => (vista === "ai" && !seleccionado ? $("#chat .msg.assistant:last-child") : null);
  if (burbuja()) burbuja().innerHTML = '<span class="muted">Pensando…</span>';
  try {
    const r = await fetch("/api/asistente", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mensajes: chat.slice(0, -1), contexto: contextoAsistente() }),
    });
    if (r.status === 501 || r.status === 405 || r.status === 404) {
      resp.content = "⚠️ El asistente necesita el servidor de Mímir. Ciérralo y abre la página con `python servidor.py` (en la carpeta mimir).";
    } else if (!r.ok) {
      resp.content = "⚠️ " + (await r.text());
    } else {
      const lector = r.body.getReader(), dec = new TextDecoder();
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        resp.content += dec.decode(value, { stream: true });
        const b = burbuja();
        if (b) { b.innerHTML = mdSimple(resp.content); $("#chat").scrollTop = $("#chat").scrollHeight; }
      }
    }
  } catch (e) {
    resp.content = "⚠️ No pude conectar con el servidor de Mímir: " + e.message;
  }
  if (!resp.content) resp.content = "⚠️ No llegó respuesta.";
  pensando = false;
  sessionStorage.setItem("mimir:chat", JSON.stringify(chat.slice(-30)));
  pintarPanel();
}

function tabsHTML() { return ""; }
function conectarTabs() {}
function tabsViejas() {
  return `<div class="tabs">${[["progreso", "Progreso"], ["gpa", "GPA"], ["ai", "Asistente"]].map(([v, t]) =>
    v === "ai" && !ASISTENTE_ACTIVO ? `<button class="tab" disabled title="No disponible por ahora">${t} <small>(pronto)</small></button>`
      : `<button class="tab ${vista === v ? "activa" : ""}" data-vista="${v}">${t}</button>`).join("")}</div>`;
}
function conectarTabsViejas(p) {
  p.querySelectorAll("[data-vista]").forEach((b) => (b.onclick = () => { vista = b.dataset.vista; pintarPanel(); }));
}

function pintarGPA(p) {
  const todas = entradasNotas();
  const general = promedio(todas);
  const conc = new Set(major.cursos.filter((c) => c.concentracion).map((c) => c.codigo));
  const concentracion = promedio(todas.filter((e) => conc.has(e.codigo)));

  // proyección: notas reales + notas esperadas de los cursos en curso
  const proy = Object.entries(estado.proyectadas)
    .filter(([cod]) => !estado.notas[cod] && creditosDe(cod))
    .map(([cod, nota]) => ({ clave: cod, codigo: cod, nota, creditos: creditosDe(cod) }));
  const generalP = promedio([...todas, ...proy]);
  const concP = promedio([...todas, ...proy].filter((e) => conc.has(e.codigo)));

  const fila = (titulo, r, extra = "") => `<span>${titulo}</span><span><b style="color:var(--texto)">${fmtGPA(r.gpa)}</b> <small>(${r.cr} cr)</small>${extra}</span>`;
  const marca = (g, min) => (g == null ? "" : g >= min ? ` <span class="ok-txt">✓ ≥ ${min.toFixed(2)}</span>` : ` <span class="no-txt">✗ &lt; ${min.toFixed(2)}</span>`);

  const programas = extras.map((x) => {
    const cods = new Set(x.reglas.filter((r) => r.tipo !== "apoyo").flatMap((r) => r.cursos));
    const r = promedio(todas.filter((e) => cods.has(e.codigo)));
    const lineas = [fila("Cursos del programa", r, x.gpa_minimo ? marca(r.gpa, x.gpa_minimo) : "")];
    if (x.gpa_general_minimo) lineas.push(`<span>Admisión (GPA general)</span><span>${marca(general.gpa, x.gpa_general_minimo) || "—"}</span>`);
    for (const a of x.gpa_admision || []) {
      const ra = promedio(todas.filter((e) => e.codigo && (a.cursos ? a.cursos.includes(e.codigo) : e.codigo.startsWith(a.prefijo))));
      lineas.push(fila(`Admisión: ${esc(a.titulo)}`, ra, marca(ra.gpa, a.minimo)));
    }
    const bajos = x.nota_minima ? todas.filter((e) => cods.has(e.codigo) && e.nota in PUNTOS && PUNTOS[e.nota] < PUNTOS[x.nota_minima]) : [];
    return `<div class="prog-bloque" style="--c:${x.color}"><h4>${esc(x.nombre)}</h4><div class="stats">${lineas.join("")}</div>
      ${bajos.map((e) => `<div class="aviso">${bonito(e.codigo)} tiene ${e.nota}: el minor exige ${x.nota_minima} o más.</div>`).join("")}</div>`;
  }).join("");

  const filas = todas.sort((a, b) => (a.codigo || a.titulo || "").localeCompare(b.codigo || b.titulo || ""));

  p.innerHTML = `${tabsHTML()}
    ${hero(["<span>Promedios</span>", etq("Escala UPR"), `<span>${general.cr} créditos con nota</span>`], "GPA", "General, de concentración y lo que necesitas para llegar a tu meta.")}
    <div class="gpa-grande">
      <div><small>General</small><b>${fmtGPA(general.gpa)}</b><span>${general.cr} cr con nota</span></div>
      <div><small>Concentración</small><b>${fmtGPA(concentracion.gpa)}</b><span>${concentracion.cr} cr · ${esc(major.id.toUpperCase())}</span></div>
    </div>
    ${proy.length ? `<div class="aviso">
      Con tus notas esperadas en ${proy.length} curso${proy.length > 1 ? "s" : ""} en curso: general <b>${fmtGPA(generalP.gpa)}</b>, concentración <b>${fmtGPA(concP.gpa)}</b>.</div>` : ""}
    ${programas}

    <h3>¿Qué necesito para llegar a mi meta?</h3>
    <div class="botones" style="align-items:center">
      <span class="muted">Meta</span><input type="text" id="in-meta" size="4" value="${estado.meta ?? "3.50"}">
      <span class="muted">en los próximos</span><input type="text" id="in-meta-cr" size="3" value="${estado.metaCr ?? "15"}"><span class="muted">créditos</span>
    </div>
    <p id="meta-res" style="font-size:13px"></p>

    <h3>Mis notas (${filas.length})</h3>
    ${filas.length ? `<table class="notas">${filas.map((e) => `<tr>
        <td>${e.codigo ? `<a href="#" data-ir="${e.codigo}">${bonito(e.codigo)}</a>` : esc(e.titulo || "Electiva")}${conc.has(e.codigo) ? ' <span class="tag" style="--c:var(--oro)">CONC</span>' : ""}</td>
        <td class="num">${e.creditos} cr</td>
        <td>${selectNota("n-" + e.clave.replace(/[^\w-]/g, "_"), e.nota).replace("<select", `<select data-clave="${esc(e.clave)}"`)}</td>
        <td><button class="btn link" data-borrar="${esc(e.clave)}" title="Quitar nota">✕</button></td></tr>`).join("")}</table>`
      : '<p class="muted">Todavía no hay notas. Ponlas al hacer clic en un curso del árbol, o añade aquí un curso que no está en el árbol.</p>'}

    <h3>Añadir curso que no está en el árbol</h3>
    <p class="muted" style="font-size:12px">Por ejemplo INGL 3101, o cursos que tomaste en otro major. Cuentan para el GPA general y aparecen en tu árbol, en "Antes"; allí puedes moverlos de semestre.</p>
    <div class="botones">
      <input type="text" id="in-cod" placeholder="INGL3101" size="9">
      <input type="text" id="in-cr" placeholder="cr" size="2">
      ${selectNota("in-nota", "")}
      <button class="btn" id="btn-nota">Añadir</button>
    </div>
    <p class="muted" style="font-size:12px;margin-top:14px">Escala: A=4, B=3, C=2, D=1, F=0, ponderado por créditos. P, NP, W e I no cuentan. Si repetiste un curso, pon aquí la nota que cuenta según la regla de repeticiones del RUM (confírmala en Registraduría).</p>
  `;
  conectarTabs(p);

  const calcMeta = () => {
    const meta = parseFloat($("#in-meta").value), cr = parseFloat($("#in-meta-cr").value);
    estado.meta = $("#in-meta").value; estado.metaCr = $("#in-meta-cr").value; guardar();
    const res = $("#meta-res");
    if (!(meta >= 0 && meta <= 4) || !(cr > 0)) { res.textContent = "Escribe una meta entre 0 y 4 y cuántos créditos vas a tomar."; return; }
    const necesito = (meta * (general.cr + cr) - general.pts) / cr;
    res.innerHTML = necesito > 4 ? `No se puede en ${cr} créditos: necesitarías <b>${necesito.toFixed(2)}</b> (más de 4.00). Prueba con más créditos.`
      : necesito <= 0 ? `Ya estás en tu meta: te mantienes en ${meta.toFixed(2)} o más saques lo que saques en esos ${cr} créditos.`
      : `Necesitas un promedio de <b>${necesito.toFixed(2)}</b> en esos ${cr} créditos (≈ ${necesito >= 3.5 ? "casi todo A" : necesito >= 3 ? "mayoría A y B" : necesito >= 2.5 ? "mayoría B" : "B y C"}).`;
  };
  soloNumeros($("#in-meta"), { decimal: true }); soloNumeros($("#in-meta-cr")); soloNumeros($("#in-cr"));   // antes que calcMeta: limpia primero
  $("#in-meta").addEventListener("input", calcMeta); $("#in-meta-cr").addEventListener("input", calcMeta); calcMeta();

  p.querySelectorAll("select[data-clave]").forEach((s) => (s.onchange = () => {
    const e = estado.notas[s.dataset.clave];
    ponerNota(s.dataset.clave, s.value, e.creditos, e.titulo); guardar(); refrescar();
  }));
  p.querySelectorAll("[data-borrar]").forEach((b) => (b.onclick = () => {
    const e = estado.notas[b.dataset.borrar];
    ponerNota(b.dataset.borrar, "", e.creditos, e.titulo); guardar(); refrescar();
  }));
  p.querySelectorAll("[data-ir]").forEach((a) => (a.onclick = (ev) => {
    ev.preventDefault();
    if (nodos[a.dataset.ir]) { seleccionado = a.dataset.ir; refrescar(); nodos[a.dataset.ir].el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }); }
  }));
  $("#btn-nota").onclick = () => {
    const cod = norm($("#in-cod").value), cr = parseInt($("#in-cr").value, 10), nota = $("#in-nota").value;
    if (!RE_CURSO.test(cod) || !(cr > 0) || !nota) { alert("Escribe el código (ej. INGL3101), los créditos y la nota."); return; }
    ponerNota(cod, nota, creditosDe(cod) ?? cr, nodos[cod]?.data?.titulo ?? ""); guardar(); rehacer();
    if (!catalogo) pedirCatalogo().then(rehacer).catch(() => {});
  };
}

function botonesEstado(actual) {
  const ops = [["pendiente", "Pendiente"], ["en_curso", "En curso"], ["aprobado", "Aprobado"]];
  return `<div class="botones">${ops.map(([v, t]) => `<button class="btn ${actual === v ? "activo " + v : ""}" data-estado="${v}">${t}</button>`).join("")}</div>`;
}

function pintarDetalle(p, n) {
  const b = base();
  const ubicacion = () => (n.col == null ? "Curso de minor/secuencia" : semTxt(n.col));
  if (n.tipo === "slot") {
    const s = n.data, st = estado.slots[claveSlot(n.id)] || {};
    p.innerHTML = `
      <button id="volver" title="Cerrar (Esc)" aria-label="Cerrar">✕</button>
      <h2>${esc(s.titulo)}</h2>
      <p class="muted">${s.creditos} créditos · ${ubicacion(s)}</p>
      ${s.opciones && st.codigo && catalogo ? `<p><b>${esc(st.codigo.split("+").map((x) => catalogo[x]?.t || bonito(x)).join(" + "))}</b></p>` : ""}
      ${s.patron && !s.opciones ? `<p>Cursos que aplican: ${s.patron.map((x) => /\d{4}$/.test(x) ? bonito(x) : x.replace(/^([A-Z]{4})(\d?)$/, "$1 $2xxx")).join(", ")}</p>` : ""}
      ${s.nota ? `<p class="muted" style="font-size:12px">${esc(s.nota).replace(/(https?:\/\/\S+)/, '<a href="$1" target="_blank" rel="noopener" style="color:var(--cian)">lista oficial</a>')}</p>` : ""}
      <h3>${s.opciones ? "Escoge tu curso" : "Curso que usaste"}</h3>
      ${s.opciones ? `<div class="chips" role="group">${s.opciones.map((o) => `<button class="chip${st.codigo === o ? " hecho" : ""}" data-opcion="${o}" aria-pressed="${st.codigo === o}" title="${esc(o.split("+").map((x) => catalogo?.[x]?.t || "").join(" + "))}">${bonito(o)}</button>`).join("")}</div><p id="slot-msg" class="no-txt" role="status"></p>`
        : `<div class="botones"><input type="text" id="in-slot" value="${esc(st.codigo || "")}" placeholder="Código (opcional)" size="12"><button class="btn" id="btn-slot">Guardar</button></div>`}
      ${s.prerrequisitos ? `<h3>Prerrequisitos</h3><div class="req">${reqHTML(s.prerrequisitos, b)}</div>` : ""}
      <h3>Estado</h3>
      ${botonesEstado(st.estado || "pendiente")}
      <div class="botones" style="align-items:center"><span class="muted">Nota</span> ${selectNota("sel-nota", estado.notas["slot:" + claveSlot(n.id)]?.nota)}</div>
      ${moverHTML(n)}
    `;
    $("#sel-nota").onchange = (ev) => {
      const v = ev.target.value, k = claveSlot(n.id);
      if (v && s.opciones?.length > 4 && !estado.slots[k]?.codigo) { ev.target.value = ""; $("#slot-msg").textContent = "Primero escoge el curso."; return; }
      ponerNota("slot:" + k, v, s.creditos, estado.slots[k]?.codigo ? bonito(estado.slots[k].codigo) : s.titulo);
      if (v) estado.slots[k] = { ...(estado.slots[k] || {}), estado: APRUEBA.has(v) ? "aprobado" : v === "I" ? "en_curso" : undefined, codigo: estado.slots[k]?.codigo || s.opciones?.[0] };
      guardar(); refrescar();
    };
    // con pocas opciones se asume la primera; con muchas hay que escoger
    const faltaEscoger = () => s.opciones?.length > 4 && !estado.slots[claveSlot(n.id)]?.codigo && ($("#slot-msg").textContent = "Primero escoge el curso.", true);
    p.querySelectorAll("[data-estado]").forEach((bt) => (bt.onclick = () => {
      const v = bt.dataset.estado;
      if (v !== "pendiente" && faltaEscoger()) return;
      estado.slots[claveSlot(n.id)] = { ...st, estado: v === "pendiente" ? undefined : v, codigo: st.codigo || (v === "pendiente" ? undefined : s.opciones?.[0]) };
      if (v === "pendiente") delete estado.notas["slot:" + claveSlot(n.id)];
      guardar(); refrescar();
    }));
    if (s.opciones && !catalogo) pedirCatalogo().then(() => seleccionado === n.id && pintarPanel()).catch(() => {});      // para enseñar los títulos
    p.querySelectorAll("[data-opcion]").forEach((bt) => (bt.onclick = () => {
      const o = bt.dataset.opcion;
      estado.slots[claveSlot(n.id)] = { ...st, codigo: st.codigo === o && !st.estado ? undefined : o };
      guardar(); refrescar();
    }));
    if ($("#btn-slot")) $("#btn-slot").onclick = () => {
      const v = norm($("#in-slot").value);
      estado.slots[claveSlot(n.id)] = { ...(estado.slots[claveSlot(n.id)] || {}), codigo: v || undefined };
      guardar(); refrescar();
    };
  } else {
    const c = n.data;
    const abre = [...hijos[n.id]].filter((h) => aristas.some((a) => a.de === n.id && a.a === h && a.tipo === "pre"));
    const total = desbloquea(n.id).size;
    const e = estadoDe(n.id);
    const textoEstado = convalidado(n.id) ? "Aprobado por equivalencia o curso externo"
      : { aprobado: "Aprobado", "en-curso": "En curso", disponible: "Disponible: cumples los requisitos", bloqueado: "Bloqueado: te faltan requisitos" }[e];
    const rolTxt = { todos: "requerido", elegir: "electiva", apoyo: "prerrequisito (no cuenta)" };
    p.innerHTML = `
      <button id="volver" title="Cerrar (Esc)" aria-label="Cerrar">✕</button>
      <h2><span class="cod-grande">${bonito(c.codigo)}</span>${esc(c.titulo)}</h2>
      <p class="muted">${c.creditos} créditos · ${ubicacion(c)}${c.concentracion ? " · cuenta para concentración" : ""}</p>
      ${n.programas.length ? `<p>${n.programas.map(({ prog, rol }) => `<span class="tag" style="--c:${prog.color}">${esc(prog.corto)}</span> ${rolTxt[rol] || ""}`).join(" &nbsp; ")}</p>` : ""}
      <p><b>${textoEstado}</b></p>
      ${botonesEstado(estado.cursos[c.codigo] || "pendiente")}
      ${ofertaDe(c.codigo)?.ofrecido && e !== "aprobado" ? `<div class="botones"><button class="btn ${enPlan(c.codigo) ? "" : "lleno"}" id="btn-plan">${enPlan(c.codigo) ? "Quitar del Planificador" : "Añadir al Planificador"}</button></div>` : ""}
      <div class="botones" style="align-items:center">
        <span class="muted">Nota</span> ${selectNota("sel-nota", estado.notas[c.codigo]?.nota)}
        ${estado.cursos[c.codigo] === "en_curso" ? `<span class="muted" style="margin-left:8px">Esperada</span> ${selectNota("sel-proy", estado.proyectadas[c.codigo], "simular…")}` : ""}
      </div>
      ${n.programas.filter(({ prog }) => prog.nota_minima && estado.notas[c.codigo]?.nota in PUNTOS && PUNTOS[estado.notas[c.codigo].nota] < PUNTOS[prog.nota_minima])
        .map(({ prog }) => `<div class="aviso">${esc(prog.nombre)} exige ${prog.nota_minima} o más en este curso.</div>`).join("")}
      ${moverHTML(n)}
      <h3>Descripción</h3>
      <div id="cat-caja">${descripcionHTML(c.codigo)}</div>
      <h3>Prerrequisitos</h3>
      ${c.prereq_por_confirmar ? `<div class="aviso">${n.propio ? "El catálogo no describe este curso: confirma sus prerrequisitos con el departamento." : "Prerrequisitos por confirmar en el catálogo del departamento."}</div>` : `<div class="req">${reqHTML(c.prerrequisitos, b)}</div>`}
      <h3>Correquisitos <span class="muted" style="text-transform:none;letter-spacing:0">(aprobado o tomándolo a la vez)</span></h3>
      <div class="req">${reqHTML(c.correquisitos, new Set([...b, ...enCurso()]))}</div>
      <h3>Desbloquea</h3>
      ${abre.length ? `<div class="chips">${abre.map((h) => `<span class="chip" data-ir="${h}">${bonito(h)}</span>`).join("")}</div>
        <p class="muted" style="font-size:12px">En total abre el camino a ${total} curso${total > 1 ? "s" : ""}.</p>` : '<p class="muted">Ningún curso cargado depende de este.</p>'}
      ${c.nota ? `<h3>Nota</h3><p class="muted">${esc(c.nota)}</p>` : ""}
      <h3>Secciones${oferta ? ` · ${esc(oferta.etiqueta)}` : ""}</h3>
      ${seccionesHTML(c.codigo)}
      <h3>Profesores (Notaso)</h3>
      <div id="profes-caja">${profesHTML(c.codigo)}</div>
    `;
    conectarProfes(c.codigo);
    conectarDescripcion(c.codigo);
    if ($("#btn-rumad")) $("#btn-rumad").onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = "Buscando en RUMAD…";
      try { await buscarEnRumad(c.codigo); rehacer(); } catch (err) { if ($("#rumad-msg")) { $("#rumad-msg").textContent = err.message; $("#btn-rumad").disabled = false; $("#btn-rumad").textContent = "Intentar otra vez"; } }
    };
    if ($("#btn-plan")) $("#btn-plan").onclick = () => {
      if (enPlan(c.codigo)) ponerPlan(plan().filter((x) => x.id !== c.codigo)); else anadirAlPlan(c.codigo);
      guardar(); refrescar();
    };
    p.querySelectorAll("[data-estado]").forEach((bt) => (bt.onclick = () => {
      const v = bt.dataset.estado;
      if (v === "pendiente") { delete estado.cursos[c.codigo]; delete estado.notas[c.codigo]; delete estado.proyectadas[c.codigo]; }
      else estado.cursos[c.codigo] = v;
      if (v !== "en_curso") delete estado.proyectadas[c.codigo];
      guardar(); refrescar();
    }));
    $("#sel-nota").onchange = (ev) => { ponerNota(c.codigo, ev.target.value, c.creditos, c.titulo); guardar(); refrescar(); };
    if ($("#sel-proy")) $("#sel-proy").onchange = (ev) => {
      if (ev.target.value) estado.proyectadas[c.codigo] = ev.target.value; else delete estado.proyectadas[c.codigo];
      guardar(); refrescar();
    };
    p.querySelectorAll("[data-ir]").forEach((ch) => (ch.onclick = () => {
      seleccionado = ch.dataset.ir; refrescar();
      nodos[ch.dataset.ir].el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    }));
  }
  conectarMover(n);
  $("#volver").onclick = () => { seleccionado = null; refrescar(); };
}

// ---------- interfaz: navegación, cajón, tema ----------
// Titular grande de cada sección. `meta` y `extra` son HTML; `titulo` es texto.
function heroHTML(meta, titulo, extra = "") {
  return `<p class="hero-meta">${meta.filter(Boolean).join("")}</p>
    <h2 class="titular" style="--n:${titulo.length}">${esc(titulo)}</h2>${extra}`;
}
const hero = (meta, titulo, bajada = "") =>
  `<div class="hero">${heroHTML(meta, titulo, bajada && `<p class="bajada">${bajada}</p>`)}</div>`;
const etq = (t) => (t ? `<span class="etq">${esc(t)}</span>` : "");
function pintarHeroArbol() {
  const { hechos, total } = creditosMajor();
  const corto = (x) => x.nombre.replace(/^(Minor|Secuencia Curricular) en /, "");
  $("#hero-arbol").innerHTML = heroHTML(
    [`<span>Tu ${NIVELES[major.nivel].toLowerCase()}</span>`, etq(/^Cat/.test(major.version_curriculo) ? major.version_curriculo : `Currículo ${major.version_curriculo.split(",")[0]}`), `<span>${hechos} de ${total} créditos</span>`],
    major.nombre.replace(/\s*\(.*\)$/, ""),
    `<ul class="creditos-hero"><li><i>${esc(sigla(major))}</i>${esc(major.opcion || "Recinto de Mayagüez")}</li>${extras.map((x) => `<li><i>${esc(x.corto)}</i>${esc(corto(x))}</li>`).join("")}</ul>`);
}
function pintarPanel() {
  if (!major) vista = "inicio";
  document.body.classList.toggle("en-inicio", vista === "inicio");
  document.querySelectorAll("#nav [data-vista]").forEach((b) => b.classList.toggle("activa", b.dataset.vista === vista));
  const enArbol = vista === "arbol";
  $("#vista-arbol").hidden = !enArbol;
  $("#vista").hidden = enArbol;
  const pag = $("#principal"), s = vista === vistaPintada ? pag.scrollTop : 0;
  vistaPintada = vista;
  if (enArbol) pintarHeroArbol();
  else {
    const v = $("#vista");
    ({ inicio: pintarInicio, catalogo: pintarCatalogo, plan: pintarPlan, progreso: pintarProgreso, gpa: pintarGPA, profes: pintarProfesVista, ai: pintarAsistente }[vista] || pintarProgreso)(v);
  }
  pag.scrollTop = s;
  const abierto = !!(seleccionado && (nodos[seleccionado] || catalogo?.[seleccionado]));
  $("#cajon").classList.toggle("abierto", abierto);
  $("#fondo-cajon").classList.toggle("visible", abierto && innerWidth <= 760);
  if (abierto) {
    const c = $("#cajon-cuerpo"), mismo = c.dataset.id === seleccionado, s = c.scrollTop;
    if (nodos[seleccionado]) pintarDetalle(c, nodos[seleccionado]); else pintarFicha(c, seleccionado);
    c.dataset.id = seleccionado;
    c.scrollTop = mismo ? s : 0;
  }
}
function irA(v) {
  document.querySelector(`#nav [data-vista="${v}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
  vista = v; planAviso = "";
  if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
  pintarPanel();
}
function cerrarDetalle() { if (seleccionado) { seleccionado = null; refrescar(); } }

function aplicarTema() {
  const t = estado.ui.tema === "auto" ? (matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "oscuro") : estado.ui.tema;
  document.documentElement.dataset.tema = t;
  document.querySelector('meta[name="theme-color"]').content = t === "claro" ? "#e9e9e9" : "#1e1e1e";
  $("#btn-tema").textContent = t === "claro" ? "☾" : "☀";
  $("#btn-tema").title = t === "claro" ? "Cambiar a modo oscuro" : "Cambiar a modo claro";
}

const VISTAS = ["inicio", "arbol", "catalogo", "plan", "progreso", "gpa", "profes", "ai"];
function conectarUI() {
  const hash = location.hash.slice(1);
  vista = VISTAS.includes(hash) ? hash : "inicio";
  addEventListener("hashchange", () => { const h = location.hash.slice(1); if (VISTAS.includes(h) && h !== vista) { vista = h; pintarPanel(); } });
  document.querySelectorAll("#nav [data-vista]").forEach((b) => (b.onclick = () => irA(b.dataset.vista)));

  $("#btn-tema").onclick = () => {
    estado.ui.tema = document.documentElement.dataset.tema === "claro" ? "oscuro" : "claro";
    guardar(); aplicarTema();
  };
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => estado.ui.tema === "auto" && aplicarTema());

  // cerrar menús al hacer clic fuera
  document.addEventListener("click", (e) => {
    document.querySelectorAll(".menu[open], .leyenda-menu[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { document.querySelectorAll("details[open]").forEach((d) => (d.open = false)); cerrarDetalle(); }
  });
  $("#fondo-cajon").onclick = cerrarDetalle;

  // herramientas del árbol
  document.querySelectorAll("[data-modo]").forEach((b) => (b.onclick = () => { estado.ui.modo = b.dataset.modo; guardar(); aplicarModo(); refrescar(); }));
  document.querySelectorAll("[data-filtro]").forEach((b) => (b.onclick = () => { estado.ui.filtro = b.dataset.filtro; guardar(); refrescar(); }));
  $("#sel-resaltar").onchange = (e) => { estado.ui.resaltar = e.target.value; guardar(); refrescar(); };
  $("#arbol").onmouseleave = desenfocar;
  $("#btn-anadir-curso").onclick = () => abrirAnadirCurso();
  $("#btn-orden").onclick = () => {
    if (confirm("¿Devolver todos los cursos a su semestre del currículo? Tu progreso y tus notas no cambian.")) { estado.acomodo[major.id] = {}; guardar(); rehacer(); }
  };
  $("#chk-lineas").checked = estado.ui.lineasHover;
  $("#chk-lineas").onchange = (e) => { estado.ui.lineasHover = e.target.checked; guardar(); aplicarFiltros(); };
  $("#zoom-menos").onclick = () => ponerZoom(estado.ui.zoom - 0.1);
  $("#zoom-mas").onclick = () => ponerZoom(estado.ui.zoom + 0.1);
  $("#zoom-ajustar").onclick = () => {
    // que quepa el alto completo del árbol debajo de las herramientas y sobre la barra flotante
    ponerZoom(Math.min(1, ($("#principal").clientHeight - $("#herramientas").offsetHeight - 130) / arbolH));
    $("#herramientas").scrollIntoView({ block: "start" });
  };
  $("#lienzo").addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    ponerZoom(estado.ui.zoom * (e.deltaY < 0 ? 1.1 : 0.9));
  }, { passive: false });
  aplicarModo();
}
function aplicarModo() {
  const lista = estado.ui.modo === "lista";
  $("#lienzo").hidden = lista;
  $("#lista").hidden = !lista;
  $("#herramientas").classList.toggle("modo-arbol", !lista);
  document.querySelectorAll("[data-modo]").forEach((b) => b.classList.toggle("activa", b.dataset.modo === estado.ui.modo));
  document.querySelectorAll(".solo-arbol").forEach((e) => (e.style.display = lista ? "none" : ""));
}
function ponerZoom(z) {
  estado.ui.zoom = Math.round(Math.max(0.3, Math.min(1.6, z)) * 100) / 100;
  $("#arbol").style.zoom = estado.ui.zoom;
  guardar();
}

// ¿el nodo pasa el filtro y el resaltado?
function enPrograma(id) {
  const r = estado.ui.resaltar, n = nodos[id];
  if (!r) return true;
  if (r === "major") return n.orden !== 99;
  return n.programas.some((x) => x.prog.id === r);
}
function pasaFiltro(id) {
  const e = estadoDe(id), f = estado.ui.filtro;
  if (f === "falta") return e !== "aprobado";
  if (f === "disp") return e === "disponible" || e === "en-curso";
  return true;
}
function aplicarFiltros() {
  const a = $("#arbol");
  a.classList.toggle("f-falta", estado.ui.filtro === "falta");
  a.classList.toggle("f-disp", estado.ui.filtro === "disp");
  a.classList.toggle("lineas-hover", estado.ui.lineasHover);
  a.style.zoom = estado.ui.zoom;
  for (const [id, n] of Object.entries(nodos)) n.el.classList.toggle("atenuado", !enPrograma(id));
  document.querySelectorAll("[data-filtro]").forEach((b) => b.classList.toggle("activa", b.dataset.filtro === estado.ui.filtro));
  const sel = $("#sel-resaltar");
  const ops = [["", "Todos"], ["major", sigla(major)], ...extras.map((x) => [x.id, x.corto])];
  if (!ops.some(([v]) => v === estado.ui.resaltar)) estado.ui.resaltar = "";
  sel.innerHTML = ops.map(([v, t]) => `<option value="${v}" ${v === estado.ui.resaltar ? "selected" : ""}>${esc(t)}</option>`).join("");
}

// ---------- vista de lista (celular) ----------
function pintarLista() {
  const textoEstado = { aprobado: "Aprobado", "en-curso": "En curso", disponible: "Puedes tomarlo", bloqueado: "Bloqueado" };
  const grupos = columnasGlobal.map((k) => {
    const filas = k.items.filter((it) => pasaFiltro(it.id) && enPrograma(it.id)).map((it) => {
      const n = nodos[it.id], e = estadoDe(it.id);
      const dep = n.tipo === "curso" ? colorDep(it.id) : COLORES_CAT[n.data.categoria] || "#777";
      const cod = n.tipo === "curso" ? bonito(it.id) : (estado.slots[claveSlot(it.id)]?.codigo ? bonito(estado.slots[claveSlot(it.id)].codigo) : nombreEspacio(n.data));
      return `<div class="fila ${e}${n.el.classList.contains("fuera") ? " fuera" : ""}${it.id === seleccionado ? " seleccionado" : ""}" data-id="${it.id}" style="--dep:${dep}">
        <span class="estado" title="${textoEstado[e]}"></span>
        <div style="min-width:0"><div class="cod">${cod}${n.tipo === "curso" ? tagsHTML(n) : ""}</div><div class="tit">${esc(n.data.titulo)}</div></div>
        <div class="der">${n.tipo === "curso" ? marcaOferta(it.id) : ""}${n.data.creditos} cr<br><small>${n.el.classList.contains("fuera") ? "Fuera de orden" : textoEstado[e]}</small></div></div>`;
    }).join("");
    if (!filas) return "";
    const total = k.items.reduce((s, it) => s + (nodos[it.id].data.creditos || 0), 0);
    return `<div class="lista-grupo"><h3 class="${k.color ? "prog" : ""}" style="${k.color ? `--c:${k.color}` : ""}"><span>${esc(k.titulo)} · ${esc(k.sub)}</span><span>${total} cr</span></h3>${filas}</div>`;
  }).join("");
  const l = $("#lista"), s = l.scrollTop;
  l.innerHTML = grupos || '<p class="muted" style="text-align:center;margin-top:40px">Nada que mostrar con este filtro.</p>';
  l.scrollTop = s;
  l.querySelectorAll(".fila").forEach((f) => (f.onclick = () => seleccionar(f.dataset.id)));
}

// ---------- vista de profesores ----------
let pfBuscar = "", pfSoloDisp = false, pfOrden = "pct", pfEspera = null;
const pfFallo = {};      // código -> por qué no se pudo buscar en RUMAD
const llano = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "");
function pintarProfesVista(p) {
  p.innerHTML = `${hero(["<span>Quién da qué</span>", etq(oferta?.etiqueta), "<span>Notaso</span>"], "Profesores", `Busca ${EN_VIVO ? "cualquier curso del RUM" : "un curso"} y mira quién lo da, con su % de Notaso.`)}
    <div class="filtros">
      <input type="text" id="pf-buscar" placeholder="Curso o profesor: MATE 3172" value="${esc(pfBuscar)}" autocomplete="off" aria-label="Buscar curso o profesor" style="flex:1;min-width:180px">
      <label class="check mini"><input type="checkbox" id="pf-disp" ${pfSoloDisp ? "checked" : ""}> Solo cursos que puedo tomar</label>
      <label class="grupo">Ordenar <select id="pf-orden">
        <option value="pct" ${pfOrden === "pct" ? "selected" : ""}>% Notaso</option>
        <option value="nombre" ${pfOrden === "nombre" ? "selected" : ""}>Nombre</option>
        <option value="cupos" ${pfOrden === "cupos" ? "selected" : ""}>Cupos</option></select></label>
    </div>
    ${cuposHTML()}
    <div id="pf-tabla"></div>
    <p class="muted" style="font-size:12px;margin-top:12px">El % de <a href="https://notaso.com" target="_blank" rel="noopener">Notaso</a> es la opinión de estudiantes; con menos de ${MIN_EVAL} evaluaciones dice poco. Los nombres de RUMAD vienen cortados; los que no se pudieron emparejar salen sin %.</p>`;
  $("#pf-buscar").oninput = (e) => { pfBuscar = e.target.value; tablaPf(); };
  $("#pf-disp").onchange = (e) => { pfSoloDisp = e.target.checked; tablaPf(); };
  $("#pf-orden").onchange = (e) => { pfOrden = e.target.value; tablaPf(); };
  tablaPf();
}
function tablaPf() {
  const caja = $("#pf-tabla");
  if (!caja) return;
  const cod = norm(pfBuscar), exacto = RE_CURSO.test(cod) ? cod : null;
  clearTimeout(pfEspera);
  caja.innerHTML = oferta && exacto ? cursoProfesHTML(exacto) : tablaProfes();
  caja.querySelectorAll("[data-ir]").forEach((c) => (c.onclick = () => {
    if (nodos[c.dataset.ir]) return seleccionar(c.dataset.ir);
    pfBuscar = bonito(c.dataset.ir); $("#pf-buscar").value = pfBuscar; tablaPf();     // no está en el árbol: enseñar el curso
  }));
  caja.querySelectorAll("[data-arbol]").forEach((b) => (b.onclick = () => abrirAnadirCurso(b.dataset.arbol)));
  caja.querySelectorAll("[data-reintentar]").forEach((b) => (b.onclick = () => { delete pfFallo[b.dataset.reintentar]; tablaPf(); }));
  if (EN_VIVO && oferta && exacto && !conocido(exacto) && !pfFallo[exacto]) {
    pfEspera = setTimeout(async () => {
      try { await buscarEnRumad(exacto); } catch (e) { pfFallo[exacto] = e.message; }
      if (vista === "profes" && norm(pfBuscar) === exacto) tablaPf();
    }, 600);
  }
}
// Un curso exacto: sus profesores, o por qué no hay
function cursoProfesHTML(cod) {
  if (!conocido(cod)) {
    if (!EN_VIVO) return `<p>${bonito(cod)} no está entre los ${Object.keys(oferta.cursos).length} cursos guardados. Míralo en la oferta oficial del RUM.</p>`;
    return pfFallo[cod] ? `<div class="aviso">${esc(pfFallo[cod])}</div><button class="btn" data-reintentar="${cod}">Intentar otra vez</button>`
      : `<p role="status">Buscando ${bonito(cod)} en RUMAD… tarda unos segundos.</p>`;
  }
  const o = ofertaDe(cod), sin = o.secciones.filter((s) => !s.profesor).length;
  const titulo = nodos[cod]?.data.titulo || tituloCurso(cod);
  const cab = `<div class="pf-curso"><div><h3>${bonito(cod)}</h3><p class="muted">${esc(titulo)}</p></div>
    <button class="btn" ${nodos[cod] ? `data-ir="${cod}">Ver detalle` : `data-arbol="${cod}">Añadir a mi árbol`}</button></div>`;
  if (!o.ofrecido) return `${cab}<p>No se ofrece en ${esc(oferta.etiqueta)}.</p>`;
  if (sin === o.secciones.length) return `${cab}<div class="aviso">No hay profesor asignado en el curso.</div>${seccionesHTML(cod)}`;
  return `${cab}${sin ? `<div class="aviso">${sin === 1 ? "Hay 1 sección que no tiene profesor asignado" : `Hay ${sin} secciones que no tienen profesor asignado`}.</div>` : ""}
    ${tablaProfes(cod)}<h3>Secciones</h3>${seccionesHTML(cod)}`;
}
function tablaProfes(soloCurso) {
  if (!oferta) return '<p class="muted">No hay datos de RUMAD. Corre <code>python scripts/rumad.py</code>.</p>';
  const notaso = profes ? profes.notaso.profesores : {};
  const q = soloCurso ? "" : llano(pfBuscar);
  const por = new Map();
  // sin búsqueda: lo que te falta de tus programas; buscando: todo lo que hay en la oferta
  for (const [id, o] of Object.entries(oferta.cursos)) {
    const n = nodos[id], e = n ? estadoDe(id) : null;
    if (soloCurso ? id !== soloCurso : (!q && (!n || e === "aprobado")) || (pfSoloDisp && e !== "disponible")) continue;
    for (const s of o.secciones) {
      if (!s.profesor) continue;
      const clave = s.notaso || "r:" + s.profesor;
      const p = por.get(clave) || (s.notaso && notaso[s.notaso] ? { ...notaso[s.notaso], cursos: new Map() } : { nombre: nombrePropio(s.profesor), sinNotaso: true, cursos: new Map() });
      const c = p.cursos.get(id) || { secs: 0, cupos: 0 };
      c.secs++; c.cupos += Math.max(0, s.disponibles || 0);
      p.cursos.set(id, c);
      por.set(clave, p);
    }
  }
  const casa = (id) => id.toLowerCase().includes(q) || llano(oferta.cursos[id].titulo).includes(q) || llano(nodos[id]?.data.titulo || "").includes(q);
  const lista = [...por.values()].filter((p) => !q || llano(p.nombre).includes(q) || [...p.cursos.keys()].some(casa));
  const cupos = (p) => [...p.cursos.values()].reduce((s, c) => s + c.cupos, 0);
  if (pfOrden === "nombre") lista.sort((a, b) => a.nombre.localeCompare(b.nombre));
  else if (pfOrden === "cupos") lista.sort((a, b) => cupos(b) - cupos(a));
  else ordenarProfes(lista);   // % de Notaso, primero los que tienen suficientes evaluaciones
  const vacios = q ? Object.keys(oferta.cursos).filter((id) => casa(id) && oferta.cursos[id].secciones.every((s) => !s.profesor)) : [];
  const avisos = vacios.slice(0, 8).map((id) => `<div class="aviso"><b>${bonito(id)}:</b> No hay profesor asignado en el curso.</div>`).join("");
  if (!lista.length) return avisos || `<p class="muted">Ningún profesor con esos filtros. ${q && EN_VIVO ? "Para buscar un curso en RUMAD escribe el código completo, por ejemplo MATE 3172." : ""}</p>`;
  return `${avisos}<table class="tabla-profes"><thead><tr><th>Profesor</th><th class="num">%</th><th>${soloCurso ? "Este curso" : "Cursos este semestre"}</th></tr></thead><tbody>
    ${lista.map((p) => `<tr>
      <td>${p.sinNotaso ? esc(p.nombre) : `<a href="${p.url}" target="_blank" rel="noopener">${esc(p.nombre)}</a>`}
        <br><small class="muted">${p.sinNotaso ? "no está en Notaso" : `${p.evaluaciones != null ? `${p.evaluaciones} ${p.evaluaciones === 1 ? "evaluación" : "evaluaciones"}${p.evaluaciones < MIN_EVAL ? " (pocas)" : ""} · ` : ""}${esc(p.departamento)}`}</small></td>
      <td class="num"><b style="color:${colorPct(p.sinNotaso ? null : p.score)}">${p.sinNotaso || p.score == null ? "—" : p.score.toFixed(0) + "%"}</b></td>
      <td>${soloCurso ? [...p.cursos.values()].map((x) => `${x.secs} ${x.secs === 1 ? "sección" : "secciones"} · ${x.cupos ? cuposTxt(x.cupos) : "sin cupo"}`).join("")
        : `<div class="chips">${[...p.cursos.entries()].map(([c, x]) => `<span class="chip" data-ir="${c}" title="${x.secs} ${x.secs === 1 ? "sección" : "secciones"} · ${x.cupos} cupos">${x.cupos ? '<i class="oferta ok"></i>' : '<i class="oferta lleno"></i>'}${bonito(c)}</span>`).join("")}</div>`}</td>
    </tr>`).join("")}</tbody></table>`;
}

iniciar().catch((err) => {
  $("#vista").hidden = false; $("#vista").innerHTML = `<h2>No se pudo cargar</h2><p class="muted">${esc(err)}</p><p class="muted">${EN_VIVO ? "Abre la página con python servidor.py, desde la carpeta Mimir." : "Recarga la página en un momento."}</p>`;
});
