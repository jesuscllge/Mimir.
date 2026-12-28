// Pantalla de inicio (nivel → programa → minors), catálogo de cursos y datos del programa.
//
// Se carga antes que app.js; usa sus variables globales (estado, major, nodos, indice…).
"use strict";

const NIVELES = { subgrado: "Bachillerato", maestria: "Maestría", doctorado: "Doctorado" };
const SUPER = /[\u0300-\u036f]/g;
const busca = (t) => String(t).toLowerCase().normalize("NFD").replace(SUPER, "");
const esGraduado = () => !!major && !!major.nivel && major.nivel !== "subgrado";
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const nombreCorto = (x) => x.nombre.replace(/^(Minor|Secuencia Curricular) en /, "");
// Etiqueta corta del programa: INSO, INQU… o el grado cuando el id no es una sigla
const sigla = (m) => (m.id.length <= 4 ? m.id.toUpperCase() : m.titulo_grado || "RUM");
const fuenteHTML = (x) => (/^https?:/.test(x.fuente) ? `<a href="${x.fuente}" target="_blank" rel="noopener">Fuente oficial</a>` : esc(x.fuente));

// ---------- catálogo de cursos (se baja la primera vez que hace falta) ----------
let catalogo = null, catalogoPromesa = null;    // {COD: {t título, c créditos, d descripción, h horas, pre, co, pt, ct, p página}}
function pedirCatalogo() {
  return (catalogoPromesa ??= json("catalogo.json").then((c) => (catalogo = c)).catch((e) => { catalogoPromesa = null; throw e; }));
}
const crTxt = (c) => (c.c == null ? "Créditos por confirmar" : c.c2 && c.c2 !== c.c ? `De ${c.c} a ${c.c2} créditos` : plural(c.c, "crédito", "créditos"));
const paginaTxt = (p) => `Catálogo ${p[0] === "G" ? "Graduado" : "Subgraduado"} 2025-2026${p.length > 1 ? `, página ${p.slice(1)}` : ""}`;
function descripcionHTML(cod) {
  if (!catalogo) return '<p class="muted" role="status">Buscando la descripción…</p>';
  const c = catalogo[cod];
  if (!c) return '<p class="muted">El catálogo 2025-2026 no describe este curso.</p>';
  return `${c.d ? `<p lang="en">${esc(c.d)}</p>` : '<p class="muted">El catálogo no trae descripción.</p>'}
    ${c.h ? `<p class="muted" lang="en">${esc(c.h)}</p>` : ""}
    ${c.pt ? `<p class="muted">Prerrequisitos en el catálogo: <span lang="en">${esc(c.pt)}</span></p>` : ""}
    ${c.ct ? `<p class="muted">Correquisitos en el catálogo: <span lang="en">${esc(c.ct)}</span></p>` : ""}
    ${c.of ? `<p class="muted">Se ofrece: ${esc(c.of)}.</p>` : ""}
    <p class="muted">${paginaTxt(c.p)}</p>`;
}
function conectarDescripcion(cod) {
  if (catalogo) return;
  const caja = $("#cat-caja");
  pedirCatalogo().then(() => { if (caja.isConnected) caja.innerHTML = descripcionHTML(cod); })
    .catch(() => { if (caja.isConnected) caja.innerHTML = '<p class="muted">No se pudo cargar el catálogo. Recarga la página.</p>'; });
}
// Curso que no está en el árbol: se abre en el mismo cajón
function pintarFicha(p, cod) {
  const c = catalogo[cod], b = base();
  p.innerHTML = `
    <button id="volver" title="Cerrar (Esc)" aria-label="Cerrar">✕</button>
    <h2><span class="cod-grande">${bonito(cod)}</span>${esc(c.t)}</h2>
    <p class="muted">${crTxt(c)} · No está en tu árbol</p>
    <div class="botones"><button class="btn lleno" id="ficha-anadir">Añadir a mi árbol</button></div>
    <h3>Descripción</h3>${descripcionHTML(cod)}
    <h3>Prerrequisitos</h3><div class="req">${reqHTML(c.pre, b)}</div>
    ${c.co ? `<h3>Correquisitos</h3><div class="req">${reqHTML(c.co, new Set([...b, ...enCurso()]))}</div>` : ""}
    <h3>Secciones${oferta ? ` · ${esc(oferta.etiqueta)}` : ""}</h3>${ofertaDe(cod) ? seccionesHTML(cod) : `<p class="muted">Míralas en Profesores: busca ${bonito(cod)}.</p>`}`;
  $("#ficha-anadir").onclick = () => abrirAnadirCurso(cod);
  $("#volver").onclick = () => { seleccionado = null; refrescar(); };
}
function abrirCurso(cod) {
  if (nodos[cod]) return void (seleccionado === cod || seleccionar(cod));
  pedirCatalogo().then(() => { if (catalogo[cod] && seleccionado !== cod) seleccionar(cod); });
}
const chipCurso = (cod, hecho) => `<button class="chip${hecho ? " hecho" : ""}" data-curso="${cod}">${hecho ? "✓ " : ""}${bonito(cod)}</button>`;
const conectarCursos = (p) => p.querySelectorAll("[data-curso]").forEach((b) => (b.onclick = () => abrirCurso(b.dataset.curso)));

// ---------- inicio ----------
let ini = { paso: "nivel", nivel: null, colegio: "", texto: "" };
function programasDe(nivel) {      // uno por programa, con sus planes juntos
  const por = new Map();
  for (const m of indice.majors) {
    if (m.nivel !== nivel) continue;
    const k = m.grupo || m.id;
    if (!por.has(k)) por.set(k, { ...m, planes: [] });
    por.get(k).planes.push(m);
  }
  return [...por.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
function abrirInicio(paso = "nivel") {
  const m = major && indice.majors.find((x) => x.id === major.id);
  ini = { paso, nivel: paso === "nivel" ? null : m?.nivel || "subgrado", colegio: "", texto: "" };
  seleccionado = null;
  $("#menu-programas").open = false;
  irA("inicio");
  $("#principal").scrollTop = 0;
}
function pasoInicio(cambios) { Object.assign(ini, { colegio: "", texto: "" }, cambios); irA("inicio"); $("#principal").scrollTop = 0; }

function pintarInicio(p) {
  ({ nivel: iniNivel, programa: iniPrograma, minors: iniMinors })[ini.paso](p);
  p.querySelectorAll("[data-paso]").forEach((b) => (b.onclick = () => pasoInicio({ paso: b.dataset.paso, nivel: b.dataset.nivel || ini.nivel })));
  p.querySelectorAll("[data-seguir]").forEach((b) => (b.onclick = () => { irA("arbol"); $("#principal").scrollTop = 0; }));
}
function iniNivel(p) {
  const n = Object.fromEntries(Object.keys(NIVELES).map((k) => [k, programasDe(k).length]));
  p.innerHTML = `${hero(["<span>Recinto Universitario de Mayagüez</span>", etq("Catálogo 2025-2026")], "¿Qué estudias?", "Escoge tu nivel y te enseño los cursos, los requisitos y en qué orden van.")}
    ${major ? `<div class="seguir"><p>Ya tienes un árbol: <b>${esc(major.nombre)}</b></p><button class="btn lleno" data-seguir>Seguir con mi árbol</button></div>` : ""}
    <div class="niveles">
      <button class="nivel" data-paso="programa" data-nivel="subgrado"><span class="nivel-n">${n.subgrado}</span><b>Undergraduate</b><span>Bachilleratos, con ${indice.complementos.length - 1} minors y secuencias</span></button>
      <button class="nivel oscuro" data-paso="programa" data-nivel="maestria"><span class="nivel-n">${n.maestria + n.doctorado}</span><b>Graduate</b><span>${n.maestria} maestrías y ${n.doctorado} doctorados</span></button>
    </div>`;
}
function iniPrograma(p) {
  const grad = ini.nivel !== "subgrado";
  p.innerHTML = `${hero([`<button class="btn link" data-paso="nivel">← Cambiar de nivel</button>`, etq(grad ? "Graduate" : "Undergraduate")],
      grad ? "Elige tu grado" : "Elige tu bachillerato")}
    <div class="ini-filtros">
      ${grad ? `<div class="segmentado" role="group" aria-label="Grado">${["maestria", "doctorado"].map((k) => `<button data-nivel-g="${k}" class="${ini.nivel === k ? "activa" : ""}" aria-pressed="${ini.nivel === k}">${NIVELES[k]}</button>`).join("")}</div>` : ""}
      <input type="text" id="ini-buscar" placeholder="Buscar: ${grad ? "materiales, MBA, biología" : "mecánica, biología, contabilidad"}" aria-label="Buscar programa" value="${esc(ini.texto)}" autocomplete="off">
      <div class="segmentado" role="group" aria-label="Colegio" id="ini-colegios"></div>
    </div>
    <div id="ini-lista"></div>`;
  const pintar = () => {
    const todos = programasDe(ini.nivel), q = busca(ini.texto).trim();
    const colegios = [...new Set(todos.map((x) => x.colegio))].sort((a, b) => a.localeCompare(b, "es"));
    $("#ini-colegios").innerHTML = ["", ...colegios].map((c) => `<button data-colegio="${esc(c)}" class="${c === ini.colegio ? "activa" : ""}" aria-pressed="${c === ini.colegio}">${c || "Todos"}</button>`).join("");
    const ver = todos.filter((x) => (!ini.colegio || x.colegio === ini.colegio) && (!q || q.split(/\s+/).every((w) => busca(`${x.nombre} ${x.id} ${x.titulo} ${x.departamento} ${x.desc}`).includes(w))));
    $("#ini-lista").innerHTML = colegios.map((c) => {
      const xs = ver.filter((x) => x.colegio === c);
      return xs.length ? `<h3>${c} <small>${plural(xs.length, "programa", "programas")}</small></h3><div class="programas">${xs.map(tarjetaPrograma).join("")}</div>` : "";
    }).join("") || `<p>No encontré ese programa. Prueba con otra palabra${grad ? " o en el otro grado" : ""}.</p>`;
    $("#ini-colegios").querySelectorAll("button").forEach((b) => (b.onclick = () => { ini.colegio = b.dataset.colegio; pintar(); }));
    $("#ini-lista").querySelectorAll("[data-major]").forEach((b) => (b.onclick = () => elegirPrograma(b.dataset.major)));
  };
  $("#ini-buscar").oninput = (e) => { ini.texto = e.target.value; pintar(); };
  p.querySelectorAll("[data-nivel-g]").forEach((b) => (b.onclick = () => { ini.nivel = b.dataset.nivelG; ini.colegio = ""; pintarPanel(); }));
  pintar();
}
function tarjetaPrograma(x) {
  const mio = (m) => major?.id === m.id, uno = x.planes.length === 1;
  const crs = [...new Set(x.planes.map((m) => m.creditos))].sort((a, b) => a - b);
  const cuerpo = `<span class="prog-top"><span class="etq">${esc(x.titulo)}</span><span>${crs.length > 1 ? `${crs[0]} a ${crs.at(-1)}` : crs[0]} créditos</span></span><b>${esc(x.nombre)}</b><span class="prog-desc">${esc(x.desc)}</span>`;
  if (uno) return `<button class="programa${mio(x) ? " mio" : ""}" data-major="${x.id}">${cuerpo}</button>`;
  return `<div class="programa con-planes${x.planes.some(mio) ? " mio" : ""}">${cuerpo}<span class="planes">${x.planes.map((m) => `<button data-major="${m.id}" class="${mio(m) ? "activa" : ""}"><span>${esc(m.opcion)}</span><span>${m.creditos} cr</span></button>`).join("")}</span></div>`;
}
async function elegirPrograma(id) {
  estado.major = id; guardar();
  await cargarProgramas();
  if (minorsPosibles().length) return pasoInicio({ paso: "minors", nivel: indice.majors.find((m) => m.id === id).nivel });
  irA("arbol"); $("#principal").scrollTop = 0;
}

// ---------- minors y secuencias ----------
const minorsPosibles = () => indice.complementos.filter((c) => (c.colegio === "Graduado") === esGraduado() && (c.id !== "sec-tesol" || major.id.startsWith("g-educacion-ingles")));
async function alternarMinor(id) {
  estado.extras = estado.extras.includes(id) ? estado.extras.filter((x) => x !== id) : [...estado.extras, id];
  guardar();
  await cargarProgramas();
}
function iniMinors(p) {
  p.innerHTML = `${hero([`<button class="btn link" data-paso="programa">← Cambiar de programa</button>`, etq(sigla(major))], "Minors y secuencias", `Son opcionales. Marca los que te interesan y sus cursos salen en tu árbol de ${esc(major.nombre.replace(/\s*\([^)]*\)$/, ""))}.`)}
    <div class="ini-filtros">
      <input type="text" id="ini-buscar" placeholder="Buscar: computación, música, finanzas" aria-label="Buscar minor o secuencia" value="${esc(ini.texto)}" autocomplete="off">
      <button class="btn lleno" data-seguir>Ir a mi árbol</button>
    </div>
    <div id="ini-lista"></div>`;
  const pintar = () => {
    const q = busca(ini.texto).trim(), xs = minorsPosibles().filter((c) => !q || q.split(/\s+/).every((w) => busca(`${c.nombre} ${c.corto} ${c.colegio}`).includes(w)));
    const col = [...new Set(xs.map((c) => c.colegio))].sort((a, b) => a.localeCompare(b, "es"));
    $("#ini-lista").innerHTML = col.map((k) => `<h3>${k}</h3><div class="programas">${xs.filter((c) => c.colegio === k).sort((a, b) => nombreCorto(a).localeCompare(nombreCorto(b), "es")).map((c) => {
      const si = estado.extras.includes(c.id);
      return `<button class="programa minor${si ? " mio" : ""}" data-minor="${c.id}" aria-pressed="${si}"><span class="prog-top"><span class="etq">${c.tipo === "minor" ? "Minor" : "Secuencia"}</span><span>${c.creditos} créditos</span></span><b>${esc(nombreCorto(c))}</b><span class="prog-desc">${si ? "✓ En tu árbol" : "Añadir"}</span></button>`;
    }).join("")}</div>`).join("") || "<p>No encontré ese minor. Prueba con otra palabra.</p>";
    $("#ini-lista").querySelectorAll("[data-minor]").forEach((b) => (b.onclick = async () => {
      const id = b.dataset.minor;
      await alternarMinor(id);
      const n = $(`[data-minor="${id}"]`); if (n) n.focus();
    }));
  };
  $("#ini-buscar").oninput = (e) => { ini.texto = e.target.value; pintar(); };
  pintar();
}

// ---------- sección "Catálogo": tu programa, buscador de cursos y reglas ----------
let catBuscar = "", catReglas = null, reglamento = null;
function requisitosProgramaHTML(x) {
  const ap = aprobados();
  return x.reglas.map((r) => `<p><b>${esc(r.titulo)}</b>${r.tipo === "elegir" ? ` · escoge ${r.cantidad}` : r.tipo === "apoyo" ? " · no cuentan para los créditos" : ""}</p>
    <div class="chips">${r.cursos.map((c) => chipCurso(c, ap.has(c))).join("")}</div>`).join("");
}
function pintarCatalogo(p) {
  const { porCat } = creditosMajor(), lista = (xs) => `<ul class="puntos">${xs.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
  catReglas ??= esGraduado() ? "graduado" : "subgrado";
  p.innerHTML = `${hero(["<span>Cursos, requisitos y reglas</span>", etq("2025-2026")], "Catálogo", "Busca cualquier curso del RUM, o mira lo que pide tu programa.")}
    <input type="text" id="cat-buscar" class="cat-buscar" placeholder="INME 4001 o thermodynamics" aria-label="Buscar curso en el catálogo" value="${esc(catBuscar)}" autocomplete="off">
    <p class="muted">Los títulos y descripciones están en inglés, como en el catálogo oficial.</p>
    <div id="cat-res" role="status"></div>

    <h3>Tu programa</h3>
    <div class="ficha-prog"><div>
        <p class="ficha-nombre">${esc(major.nombre)}</p>
        ${major.opcion ? `<p>${esc(major.opcion)}</p>` : ""}
        ${major.descripcion ? `<p>${esc(major.descripcion)}</p>` : ""}
        <p class="muted">${[major.colegio && `Colegio de ${major.colegio}`, major.departamento].filter(Boolean).map(esc).join(" · ")}</p>
        <p class="muted">${fuenteHTML(major)}</p>
        <div class="botones"><button class="btn" id="cat-cambiar">Cambiar programa</button></div>
      </div>
      <div class="stats">${Object.entries(porCat).map(([k, [, t]]) => `<span>${k}</span><span>${t} cr</span>`).join("")}<span><b>Total</b></span><span>${major.creditos_totales} cr</span></div></div>
    ${major.admision?.length ? `<h3>Requisitos de admisión</h3>${lista(major.admision)}` : ""}
    ${major.notas?.length ? `<h3>Notas del currículo</h3>${lista(major.notas)}` : ""}
    ${extras.map((x) => `<h3>${esc(x.nombre)}</h3><div class="ficha-minor">${requisitosProgramaHTML(x)}${lista([...x.requisitos_admision, ...x.notas])}<p class="muted">${fuenteHTML(x)}</p></div>`).join("")}

    <h3>Reglas académicas</h3>
    <div class="segmentado" role="group" aria-label="Nivel">${[["subgrado", "Undergraduate"], ["graduado", "Graduate"]].map(([k, t]) => `<button data-reglas="${k}" class="${catReglas === k ? "activa" : ""}" aria-pressed="${catReglas === k}">${t}</button>`).join("")}</div>
    <div id="cat-reglas"></div>`;
  $("#cat-buscar").oninput = (e) => { catBuscar = e.target.value; pintarBusqueda(); };
  $("#cat-cambiar").onclick = () => abrirInicio("programa");
  p.querySelectorAll("[data-reglas]").forEach((b) => (b.onclick = () => { catReglas = b.dataset.reglas; pintarPanel(); }));
  conectarCursos(p);
  pintarBusqueda();
  pintarReglas();
}
function pintarBusqueda() {
  const caja = $("#cat-res"), q = busca(catBuscar).trim();
  if (q.length < 2) { caja.innerHTML = ""; return; }
  if (!catalogo) {
    caja.innerHTML = '<p class="muted">Cargando el catálogo…</p>';
    pedirCatalogo().then(() => vista === "catalogo" && pintarBusqueda()).catch(() => (caja.innerHTML = "<p>No se pudo cargar el catálogo. Recarga la página.</p>"));
    return;
  }
  const cod = q.replace(/\s+/g, "").toUpperCase(), palabras = q.split(/\s+/), res = [];
  for (const [k, c] of Object.entries(catalogo)) {
    const t = busca(c.t);
    const nota = k.startsWith(cod) ? 3 : palabras.every((w) => t.includes(w)) ? 2 : palabras.every((w) => w.length > 3 && busca(c.d || "").includes(w)) ? 1 : 0;
    if (nota) res.push([nota, k, c]);
  }
  res.sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]));
  caja.innerHTML = res.length ? `<p class="muted">${plural(res.length, "curso", "cursos")}${res.length > 40 ? ". Salen los primeros 40: escribe más para acercarte" : ""}.</p>
    <div class="cat-lista">${res.slice(0, 40).map(([, k, c]) => `<button data-curso="${k}"><b>${bonito(k)}</b><span>${esc(c.t)}</span><span class="muted">${nodos[k] ? "En tu árbol · " : ""}${c.c == null ? "" : `${c.c}${c.c2 ? `–${c.c2}` : ""} cr`}</span></button>`).join("")}</div>`
    : "<p>Ningún curso con eso. Prueba con el código, o con el título en inglés.</p>";
  conectarCursos(caja);
}
async function pintarReglas() {
  const caja = $("#cat-reglas");
  try { reglamento ??= await json("reglamento.json"); } catch { caja.innerHTML = "<p>No se pudieron cargar las reglas. Recarga la página.</p>"; return; }
  const r = reglamento[catReglas];
  caja.innerHTML = `${r.secciones.map((s) => `<details class="regla"><summary>${esc(s.titulo)}</summary><ul class="puntos">${s.puntos.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`).join("")}
    <p class="muted">${esc(r.fuente)}. Es un resumen: confirma con Registraduría o con tu consejero.</p>`;
}
