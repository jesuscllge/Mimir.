// Reemplaza a matricula.js en la versión pública (scripts/publicar.py).
// Aquí no hay servidor: no se matricula, no se piden datos y no se consulta RUMAD en vivo.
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
const abrirMatricula = () => $("#plan-copiar").click();

// Guía corta para quien entra por primera vez
document.addEventListener("DOMContentLoaded", () => {
  const caja = $("#bienvenida"), visto = "mimir:bienvenida";
  try { caja.hidden = !!localStorage.getItem(visto); } catch { caja.hidden = false; }
  $("#bienvenida-ok").onclick = () => { caja.hidden = true; try { localStorage.setItem(visto, "1"); } catch { /* sin almacenamiento */ } };
});
