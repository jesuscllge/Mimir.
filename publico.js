// Reemplaza a matricula.js en la versión pública (scripts/publicar.py).
// Aquí no hay servidor: no se matricula ni se piden datos. Los cupos los busca un robot
// de GitHub cada hora (robot/actualizar.py) y esta página lee lo que el robot dejó.
"use strict";

const EN_VIVO = false;
const pedirRumad = () => Promise.reject(new Error("Este curso no está entre los guardados. Míralo en la oferta oficial del RUM."));

function matriculaHTML() {
  const reqs = requisitosMatricula(), lista = reqs.every(([ok]) => ok);
  return `<section class="matricula"><div><h3 class="primero">Lleva tu plan a matrícula</h3>
      <p class="muted">Esta página no matricula ni pide tus datos. Copia tus secciones y matricúlate en el portal oficial del RUM.</p></div>
    <div><ul class="requisitos">${reqs.map(([ok, t]) => `<li class="${ok ? "si" : ""}"><i>${ok ? "✓" : ""}</i>${esc(t)}</li>`).join("")}</ul>
      <button class="btn lleno" id="btn-matricula" ${lista ? "" : "disabled"}>Copiar mis secciones</button></div></section>`;
}
// ---------- cupos del robot ----------
const CUPOS_URL = "https://raw.githubusercontent.com/jesuscllge/Mimir./cupos/cupos.json", CADA = 5 * 60000;
let cuposCorrida = null, cuposReloj = null, cuposMsg = "", cuposNuevos = [], cuposBuscando = false;
const horaPR = (t) => new Date(/Z|[+-]\d\d:\d\d$/.test(t) ? t : t + "-04:00");     // el robot escribe la hora de Puerto Rico
function haceTxt(t) {
  const m = Math.max(0, Math.round((Date.now() - horaPR(t)) / 60000));
  return m < 2 ? "ahora mismo" : m < 60 ? `hace ${m} minutos` : m < 1440 ? `hace ${suma(Math.floor(m / 60), "hora", "horas")}` : `hace ${suma(Math.floor(m / 1440), "día", "días")}`;
}
async function traerCupos(espera = 20000) {
  const r = await fetch(`${CUPOS_URL}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store", signal: AbortSignal.timeout(espera) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const n = await r.json();
  if (!oferta || n.anio !== oferta.anio || n.semestre !== oferta.semestre) return [];
  const abiertos = [], misCursos = new Map((typeof plan === "function" && estado ? plan() : []).filter((x) => x.id).map((x) => [x.id, x.sec]));
  for (const [cod, c] of Object.entries(n.cursos)) {
    const viejo = oferta.cursos[cod], fecha = (x) => x.actualizado || oferta.actualizado;
    if (viejo && fecha(viejo) > c.actualizado) continue;
    if (viejo && misCursos.has(cod)) for (const s of c.secciones) {
      const v = viejo.secciones.find((o) => o.seccion === s.seccion);
      if (s.disponibles > 0 && !(v?.disponibles > 0)) abiertos.push({ cod, sec: s.seccion, n: s.disponibles, mia: misCursos.get(cod) === s.seccion });
    }
    oferta.cursos[cod] = c;
  }
  for (const cod of n.no_ofrecidos) if (!((oferta.cursos[cod]?.actualizado || oferta.actualizado) > (n.revisados?.[cod] || ""))) delete oferta.cursos[cod];
  oferta.no_ofrecidos = [...new Set([...oferta.no_ofrecidos, ...n.no_ofrecidos])].filter((c) => !oferta.cursos[c]);
  oferta.actualizado = n.actualizado;
  if (profes) {
    Object.assign(profes.notaso.profesores, n.profesores);
    if (n.notaso_actualizado) profes.notaso.actualizado_lista = n.notaso_actualizado;
  }
  cuposCorrida = n.corrida;
  const pie = $("#pie-cupos");
  if (pie) pie.textContent = n.corrida.replace("T", " ");
  return abiertos;
}
const alEmpezarCupos = () => traerCupos(5000).catch(() => {});     // si falla, quedan los que trae la página

function cuposHTML() {
  return `<div class="cupos" id="cupos">${cuposDentro()}</div>`;
}
function cuposDentro() {
  const estadoTxt = cuposMsg || (cuposCorrida ? `Última búsqueda en RUMAD: ${haceTxt(cuposCorrida)}.` : `Cupos al ${esc(oferta?.actualizado.replace("T", " ") || "")}.`);
  return `<button class="btn ${cuposReloj ? "" : "lleno"}" data-cupos ${cuposBuscando ? "disabled" : ""}>${cuposBuscando ? "Buscando…" : cuposReloj ? "Dejar de buscar" : "Buscar cupos"}</button>
    <p class="muted" role="status">${estadoTxt} ${cuposReloj ? "Reviso cada 5 minutos mientras esta página esté abierta y te aviso si se abre un cupo en los cursos de tu plan." : "Un robot los busca cada hora, de 6 am a 11 pm."}</p>
    ${cuposNuevos.length ? `<div class="aviso" role="alert"><b>¡Se abrió cupo!</b> ${cuposNuevos.map((a) => `${bonito(a.cod)} sec. ${esc(a.sec)}${a.mia ? " (la tuya)" : ""}: ${suma(a.n, "cupo", "cupos")}`).join(" · ")}. Confírmalo en el portal oficial.</div>` : ""}`;
}
const pintarCupos = () => { if ($("#cupos")) $("#cupos").innerHTML = cuposDentro(); };
async function buscarCupos() {
  const antes = cuposCorrida;
  cuposBuscando = true; cuposMsg = ""; pintarCupos();
  try {
    const abiertos = await traerCupos();
    if (abiertos.length) { cuposNuevos = abiertos.sort((a, b) => b.mia - a.mia); document.title = "¡Hay cupo! · Mímir"; }
    if (cuposCorrida && cuposCorrida === antes) cuposMsg = `Ya tienes lo último: el robot buscó ${haceTxt(cuposCorrida)}.`;
  } catch { cuposMsg = "No pude traer los cupos. Revisa tu internet."; }
  cuposBuscando = false;
  // no interrumpir a quien está escribiendo, ni mover la página
  const escribe = document.activeElement?.matches?.("input[type=text], select");
  if (cuposCorrida !== antes && major && !escribe) { const y = $("#principal").scrollTop; refrescar(); $("#principal").scrollTop = y; }
  pintarCupos();
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-cupos]")) return;
  if (cuposReloj) { clearInterval(cuposReloj); cuposReloj = null; cuposMsg = ""; cuposNuevos = []; document.title = "Operación Mímir"; return pintarCupos(); }
  cuposReloj = setInterval(buscarCupos, CADA);
  buscarCupos();
});

const abrirMatricula = () => $("#plan-copiar").click();

// Guía corta para quien entra por primera vez
document.addEventListener("DOMContentLoaded", () => {
  const caja = $("#bienvenida"), visto = "mimir:bienvenida";
  try { caja.hidden = !!localStorage.getItem(visto); } catch { caja.hidden = false; }
  $("#bienvenida-ok").onclick = () => { caja.hidden = true; try { localStorage.setItem(visto, "1"); } catch { /* sin almacenamiento */ } };
});
