// Árbol a la medida: mover cursos de semestre y añadir los que no están en el currículo.
//
// Un semestre es un número: 0 = antes de entrar, 1 = año 1 1er semestre, 2 = año 1 2do,
// 2.5 = verano del año 1, 3 = año 2 1er semestre…
//   estado.acomodo[major][id] = { c: semestre, y: posición }   lo que el estudiante movió
//   estado.propios[codigo]    = { titulo, creditos, col }      cursos añadidos por el estudiante
"use strict";

const RE_CURSO = /^[A-Z]{4}\d{4}[A-Z]?$/;
const acomodo = () => ((estado.acomodo ??= {})[major.id] ??= {});
const semestreDe = (d) => (d.anio - 1) * 2 + d.semestre;      // el del currículo
const esMovido = (n) => n.col != null && n.col !== n.nativo;

function nombreSem(c) {
  if (c === 0) return ["Antes", "previos o convalidados"];
  if (major.columnas) return [major.columnas[c - 1] || `Grupo ${c}`, ""];      // programa sin secuencia de semestres
  if (!Number.isInteger(c)) return [`Año ${Math.floor(c) / 2}`, "verano"];
  return [`Año ${Math.ceil(c / 2)}`, `${c % 2 ? "1er" : "2do"} semestre`];
}
const semTxt = (c) => (c === 0 ? "Antes de entrar (previos o convalidados)" : nombreSem(c).filter(Boolean).join(", "));
function semestresPosibles() {
  if (major.columnas) return [0, ...major.columnas.map((_, i) => i + 1)];
  const usados = Object.values(nodos).map((n) => n.col || 0);
  const anios = Math.max(6, Math.ceil(Math.max(...usados) / 2) + 1), out = [0];
  for (let a = 1; a <= anios; a++) out.push(2 * a - 1, 2 * a, 2 * a + 0.5);
  return out;
}
const opcionesSem = (actual) => semestresPosibles().map((c) => `<option value="${c}" ${c === actual ? "selected" : ""}>${semTxt(c)}</option>`).join("");

// "PRECALCULO II      [LISTA DE ESPERA]" -> "Precalculo II"
const tituloCurso = (cod) => catalogo?.[cod]?.t || nombrePropio((oferta?.cursos[cod]?.titulo || "").replace(/\[.*$/, "").trim()).replace(/\b(Ii|Iii|Iv|Vi)\b/g, (x) => x.toUpperCase());

function rehacer() { construir(); refrescar(); }

// Pone el curso en ese semestre; `i` es la posición (al final si no se dice)
function moverCurso(id, c, i) {
  const ids = (columnasGlobal.find((k) => k.col === c)?.items || []).map((x) => x.id).filter((x) => x !== id);
  ids.splice(i ?? ids.length, 0, id);
  ids.forEach((x, y) => (acomodo()[x] = { c, y }));
  guardar(); rehacer();
}
function devolverCurso(id) { delete acomodo()[id]; guardar(); rehacer(); }

// ---------- cursos añadidos ----------
function anadirPropio(cod, { titulo, creditos, col = 0 }) {
  (estado.propios ??= {})[cod] = { titulo: titulo || (tituloCurso(cod) || "Curso añadido"), creditos, col };
}
function quitarPropio(cod) {
  for (const m of [estado.propios, estado.cursos, estado.notas, estado.proyectadas, ...Object.values(estado.acomodo || {})]) delete m[cod];
  seleccionado = null; guardar(); rehacer();
}
// Antes, los aprobados fuera del currículo eran una lista de códigos en Progreso
function migrarExternos() {
  estado.propios ??= {};
  for (const c of estado.externos) {
    if (!estado.propios[c]) anadirPropio(c, { titulo: estado.notas[c]?.titulo, creditos: estado.notas[c]?.creditos ?? oferta?.cursos[c]?.secciones[0]?.creditos ?? 3 });
    estado.cursos[c] = "aprobado";
  }
  estado.externos = [];
}

// ---------- buscar en RUMAD un curso que la página no tiene ----------
const conocido = (cod) => !!(oferta && (oferta.cursos[cod] || oferta.no_ofrecidos.includes(cod)));
const buscando = new Map();
function buscarEnRumad(cod) {
  if (conocido(cod)) return Promise.resolve(!!oferta.cursos[cod]);
  if (!buscando.has(cod)) {
    buscando.set(cod, pedirRumad("/api/curso", { curso: cod }, () => {}).then((r) => {
      if (r?.tipo !== "oferta") throw new Error("Se cortó la conexión con RUMAD.");
      if (r.datos) oferta.cursos[cod] = r.datos; else oferta.no_ofrecidos.push(cod);
      return !!r.datos;
    }).finally(() => buscando.delete(cod)));
  }
  return buscando.get(cod);
}

// ---------- campos que solo aceptan números ----------
function soloNumeros(input, { decimal = false } = {}) {
  input.inputMode = decimal ? "decimal" : "numeric";
  input.autocomplete = "off";
  const limpiar = (t) => {
    if (!decimal) return t.replace(/\D/g, "");
    const [a, ...b] = t.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
    return b.length ? `${a}.${b.join("").slice(0, 2)}` : a;
  };
  input.addEventListener("input", () => {
    const pos = limpiar(input.value.slice(0, input.selectionStart)).length, v = limpiar(input.value);
    if (v !== input.value) { input.value = v; input.setSelectionRange(pos, pos); }
  });
}

// ---------- ventana "Añadir curso" ----------
function abrirAnadirCurso(codInicial = "") {
  const d = document.createElement("dialog");
  d.className = "dialogo";
  d.setAttribute("aria-labelledby", "add-t");
  d.innerHTML = `<h3 id="add-t">Añadir curso al árbol</h3>
    <p class="muted">Para cursos que no salen en tu currículo: precálculo, convalidados, de otro major o electivas.</p>
    <form id="add-form" autocomplete="off"><div class="campos">
      <label>Código<input id="add-cod" required placeholder="MATE3172" maxlength="10" list="add-lista" value="${esc(codInicial)}"></label>
      <label>Créditos<input id="add-cr" required maxlength="2" placeholder="3"></label>
      <label class="ancho">Título<input id="add-tit" maxlength="80" placeholder="Opcional"></label>
      <label>Semestre<select id="add-sem">${opcionesSem(0)}</select></label>
      <label>Estado<select id="add-est"><option value="aprobado">Aprobado</option><option value="en_curso">En curso</option><option value="">Pendiente</option></select></label>
    </div>
    <datalist id="add-lista"></datalist>
    <p class="muted" id="add-msg" role="status"></p>
    <div class="botones"><button class="btn lleno">Añadir</button><button type="button" class="btn" id="add-x">Cancelar</button></div></form>`;
  document.body.append(d);
  d.onclose = () => d.remove();
  $("#add-x").onclick = () => d.close();
  soloNumeros($("#add-cr"));
  pedirCatalogo().catch(() => null).then((k) => {
    if (d.isConnected) $("#add-lista").innerHTML = Object.keys(k || oferta?.cursos || {}).filter((c) => !nodos[c]).map((c) => `<option value="${c}">${esc(tituloCurso(c))}</option>`).join("");
  });
  const cod = () => norm($("#add-cod").value), msg = (t) => { if (d.isConnected) $("#add-msg").textContent = t; };
  let puestos = {};      // lo que llenamos nosotros se puede reemplazar; lo que escribió el estudiante no
  const llenar = (sel, v) => { const i = $(sel); if (v != null && (!i.value || i.value === puestos[sel])) { i.value = v; puestos[sel] = String(v); } };
  const completar = async () => {
    const c = cod();
    if (!RE_CURSO.test(c)) return msg("");
    if (nodos[c]) return msg(`${bonito(c)} ya está en tu árbol, en ${nodos[c].col == null ? "la columna de tu minor o secuencia" : semTxt(nodos[c].col)}. Puedes moverlo arrastrándolo.`);
    const k = (await pedirCatalogo().catch(() => null))?.[c];
    if (!d.isConnected || cod() !== c) return;
    if (k) {
      llenar("#add-tit", k.t); llenar("#add-cr", k.c);
      return msg(k.c2 && k.c2 !== k.c ? `Este curso puede ser de ${k.c} a ${k.c2} créditos: pon los tuyos.` : "");
    }
    try {
      if (EN_VIVO && !conocido(c)) msg("Buscando el curso en RUMAD…");
      const hay = await buscarEnRumad(c);
      if (!d.isConnected || cod() !== c) return;
      if (hay) { llenar("#add-tit", tituloCurso(c)); llenar("#add-cr", oferta.cursos[c].secciones[0].creditos); }
      msg(hay ? "" : `No se ofrece en ${oferta.etiqueta}. Puedes añadirlo igual: escribe los créditos.`);
    } catch { if (cod() === c) msg(EN_VIVO ? "No pude buscarlo en RUMAD. Puedes añadirlo igual: escribe los créditos." : "No tengo los datos de este curso. Puedes añadirlo igual: escribe los créditos."); }
  };
  let espera;
  $("#add-cod").oninput = () => { clearTimeout(espera); espera = setTimeout(completar, 500); };
  $("#add-form").onsubmit = (e) => {
    e.preventDefault();
    const c = cod(), cr = parseInt($("#add-cr").value, 10);
    if (!RE_CURSO.test(c)) return msg("El código lleva 4 letras y 4 números, por ejemplo MATE3172.");
    if (nodos[c]) return void completar();
    if (!(cr >= 0 && cr <= 12)) return msg("Los créditos van de 0 a 12.");
    anadirPropio(c, { titulo: $("#add-tit").value.trim(), creditos: cr, col: +$("#add-sem").value });
    if ($("#add-est").value) estado.cursos[c] = $("#add-est").value; else delete estado.cursos[c];
    d.close(); guardar(); irA("arbol"); rehacer(); mostrarCurso(c);
  };
  d.showModal();
  if (codInicial) completar();
}
function mostrarCurso(id) {
  const el = estado.ui.modo === "lista" ? document.querySelector(`#lista [data-id="${id}"]`) : nodos[id]?.el;
  el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  el?.classList.add("nuevo");
}

// ---------- ¿el curso quedó antes de su prerrequisito? ----------
// Semestre de cada curso; `mudanza` = {id, c} supone que ese curso ya se movió
function posiciones(mudanza) {
  const pos = {};
  for (const [id, n] of Object.entries(nodos)) {
    const c = mudanza?.id === id ? mudanza.c : n.col;
    if (c == null) continue;                                   // columna de un minor: no tiene semestre
    const cod = n.tipo === "slot" ? estado.slots[claveSlot(id)]?.codigo || (n.data.suelto ? null : n.data.opciones?.join("+")) : id;
    if (cod) for (const x of cod.split("+")) pos[x] = c;
  }
  for (const [viejo, nuevo] of Object.entries(alias)) pos[viejo] ??= pos[nuevo];
  return pos;
}
// Devuelve { ok, faltan }. ok es null cuando no se sabe (el curso no está en ningún semestre).
function revisarOrden(req, pos, ap, vale) {
  if (req == null) return { ok: true, faltan: [] };
  if (typeof req === "string") {
    const ok = ap.has(req) ? true : pos[req] == null ? null : vale(pos[req]);
    return { ok, faltan: ok === false ? [req] : [] };
  }
  const [op, hs] = Object.entries(req)[0], r = hs.map((h) => revisarOrden(h, pos, ap, vale));
  const alguno = (v) => r.some((x) => x.ok === v);
  const ok = op === "y" ? (alguno(false) ? false : alguno(null) ? null : true) : (alguno(true) ? true : alguno(false) ? false : null);
  return { ok, faltan: ok === false ? r.flatMap((x) => x.faltan) : [] };
}
// Solo avisa por lo que el estudiante movió, y no por cursos que ya aprobó
function fueraDeOrden(id, pos = posiciones(), mudanza = null) {
  const n = nodos[id], c = pos[id];
  if (n.tipo !== "curso" || c == null || estadoDe(id) === "aprobado") return [];
  const ap = aprobados();
  const movido = (cod) => { const k = nodoDe(cod); return mudanza?.id === k || (nodos[k] ? esMovido(nodos[k]) : true); };
  const buscar = (req, tipo, vale) => revisarOrden(req, pos, ap, vale).faltan.map((cod) => ({ cod, tipo, c: pos[cod] }));
  return [...buscar(n.data.prerrequisitos, "pre", (p) => p < c), ...buscar(n.data.correquisitos, "co", (p) => p <= c)]
    .filter((x) => movido(id) || movido(x.cod));
}
const ordenTxt = (id, x) => `${bonito(x.cod)}, ${x.tipo === "co" ? "su correquisito, está después" : x.c === nodos[id].col ? "su prerrequisito, está en el mismo semestre" : "su prerrequisito, está después"} (${semTxt(x.c)})`;

function pintarOrden() {
  const pos = posiciones(), malos = {};
  for (const id of Object.keys(nodos)) {
    const f = fueraDeOrden(id, pos);
    if (f.length) malos[id] = f;
    nodos[id].el.classList.toggle("fuera", !!f.length);
    nodos[id].el.title = f.map((x) => ordenTxt(id, x)).join("; ");
  }
  for (const a of aristas) a.el.classList.toggle("mala", !!malos[a.a]?.some((x) => nodoDe(x.cod) === a.de));
  const caja = $("#orden-avisos"), ids = Object.keys(malos);
  caja.hidden = !ids.length;
  caja.innerHTML = ids.length ? `<p><b>${ids.length === 1 ? "Un curso quedó" : `${ids.length} cursos quedaron`} antes de lo que ${ids.length === 1 ? "pide" : "piden"}</b></p>
    <ul>${ids.map((id) => `<li><button data-ver="${id}">${bonito(id)}</button>: ${malos[id].map((x) => esc(ordenTxt(id, x))).join("; ")}</li>`).join("")}</ul>` : "";
  caja.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => { if (seleccionado !== b.dataset.ver) seleccionar(b.dataset.ver); mostrarCurso(b.dataset.ver); }));
}
// ¿soltarlo ahí dejaría este curso, o alguno que depende de él, fuera de orden?
function quedariaMal(id, c) {
  const m = { id, c }, pos = posiciones(m);
  return [id, ...hijos[id]].some((x) => fueraDeOrden(x, pos, m).some((f) => x === id || nodoDe(f.cod) === id));
}

// ---------- sección "Semestre" en el detalle del curso ----------
function moverHTML(n) {
  return `<h3>Semestre en tu árbol</h3>
    <div class="botones"><select id="sel-mover" aria-label="Mover a otro semestre">${n.col == null ? '<option value="" selected>Sin semestre (minor o secuencia)</option>' : ""}${opcionesSem(n.col)}</select>
    ${esMovido(n) && !n.propio ? '<button class="btn link" id="btn-devolver">Volver a su lugar</button>' : ""}</div>
    ${fueraDeOrden(n.id).map((x) => `<div class="aviso">Fuera de orden: ${esc(ordenTxt(n.id, x))}.</div>`).join("")}
    ${esMovido(n) && n.nativo != null && !n.propio ? `<p class="muted" style="font-size:12px">En el currículo va en ${semTxt(n.nativo)}.</p>` : ""}
    ${n.propio ? '<p class="muted" style="font-size:12px">Lo añadiste tú: cuenta para prerrequisitos y GPA, no para los créditos del currículo.</p><button class="btn" id="btn-quitar-propio">Quitar del árbol</button>' : ""}`;
}
function conectarMover(n) {
  $("#sel-mover").onchange = (e) => { if (e.target.value !== "") { moverCurso(n.id, +e.target.value); mostrarCurso(n.id); } };
  if ($("#btn-devolver")) $("#btn-devolver").onclick = () => devolverCurso(n.id);
  if ($("#btn-quitar-propio")) $("#btn-quitar-propio").onclick = () => { if (confirm(`¿Quitar ${bonito(n.id)} del árbol, con su nota?`)) quitarPropio(n.id); };
}

// ---------- arrastrar ----------
let recienArrastrado = false;     // para que soltar no cuente como clic
function hacerArrastrable(el, id) {
  el.onpointerdown = (e) => {
    if (e.button !== 0 || e.pointerType === "touch") return;    // en el celular se mueve desde el detalle
    const x0 = e.clientX, y0 = e.clientY, arbol = $("#arbol"), lienzo = $("#lienzo"), pag = $("#principal");
    let activo = false, px = x0, py = y0, marca, destino = null, cuadro;
    const malo = {};      // semestre -> ¿quedaría fuera de orden? (se calcula una vez por arrastre)
    const caja = () => arbol.getBoundingClientRect();
    const escala = () => caja().width / arbolW || 1;
    const agarre = { x: (x0 - caja().left) / escala() - nodos[id].x, y: (y0 - caja().top) / escala() - nodos[id].y };

    const pintar = () => {
      const b = caja(), z = escala(), x = (px - b.left) / z, y = (py - b.top) / z;
      el.style.left = x - agarre.x + "px"; el.style.top = y - agarre.y + "px";
      const k = columnasGlobal.find((q) => x >= q.x - medidas.G / 2 && x < q.x + medidas.W + medidas.G / 2);
      const vuelve = k && k.col == null && k.items.some((q) => q.id === id || nodos[id].programas.some(({ prog }) => prog.corto === k.titulo));
      destino = null;
      if (k && k.col != null) {
        const otros = k.items.filter((q) => q.id !== id);
        const paso = medidas.H + medidas.VG;
        const i = Math.max(0, Math.min(otros.length, Math.round((y - agarre.y - medidas.TOP) / paso)));
        destino = { c: k.col, i };
        marca.style.top = medidas.TOP + i * paso - medidas.VG / 2 - 2 + "px";
      } else if (vuelve) { destino = { volver: true }; marca.style.top = medidas.TOP - 9 + "px"; }
      marca.hidden = !destino;
      if (destino) marca.style.left = k.x + "px";
      marca.classList.toggle("mala", destino?.c != null && (malo[destino.c] ??= quedariaMal(id, destino.c)));
    };
    const cuadroAnim = () => {
      const l = lienzo.getBoundingClientRect(), p = pag.getBoundingClientRect(), v = (a, b, c) => (a < b + 60 ? -14 : a > c - 60 ? 14 : 0);
      lienzo.scrollLeft += v(px, l.left, Math.min(l.right, innerWidth));
      pag.scrollTop += v(py, p.top, p.bottom - 70);
      pintar();
      cuadro = requestAnimationFrame(cuadroAnim);
    };
    const mover = (ev) => {
      px = ev.clientX; py = ev.clientY;
      if (!activo) {
        if (Math.hypot(px - x0, py - y0) < 6) return;
        activo = true;
        desenfocar();
        el.classList.add("arrastrando"); arbol.classList.add("moviendo");
        marca = document.createElement("div"); marca.className = "marca-destino"; arbol.append(marca);
        cuadro = requestAnimationFrame(cuadroAnim);
      }
      pintar();
    };
    const terminar = (soltar) => {
      removeEventListener("pointermove", mover); removeEventListener("pointerup", alSoltar);
      removeEventListener("pointercancel", cancelar); removeEventListener("keydown", tecla, true);
      if (!activo) return;
      cancelAnimationFrame(cuadro); marca.remove();
      el.classList.remove("arrastrando"); arbol.classList.remove("moviendo");
      recienArrastrado = true; setTimeout(() => (recienArrastrado = false), 0);
      if (soltar && destino?.volver) devolverCurso(id);
      else if (soltar && destino) moverCurso(id, destino.c, destino.i);
      else { el.style.left = nodos[id].x + "px"; el.style.top = nodos[id].y + "px"; }
    };
    const alSoltar = (ev) => { if (activo) { px = ev.clientX; py = ev.clientY; pintar(); } terminar(true); };
    const cancelar = () => terminar(false);
    const tecla = (ev) => { if (ev.key === "Escape" && activo) { ev.stopPropagation(); terminar(false); } };
    addEventListener("pointermove", mover); addEventListener("pointerup", alSoltar);
    addEventListener("pointercancel", cancelar); addEventListener("keydown", tecla, true);
  };
}
