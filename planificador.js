// Planificador: arma el próximo semestre y recomienda qué más tomar, con quién y a qué hora.
// Se carga antes que app.js; usa sus variables globales (estado, nodos, oferta, profes…).
"use strict";

const DIAS = { L: "Lun", M: "Mar", W: "Mié", J: "Jue", V: "Vie" };
const CR_MIN = 12, CR_MAX = 18;          // carga típica a tiempo completo
let planAviso = "";                      // resultado del último botón

// ---------- lo planificado (un plan por semestre) ----------
// cada curso: { id: "MATE3032", sec: "030"|null }  ·  cada electiva: { slot: "inme:socio-1", titulo, creditos }
const terminoPlan = () => (oferta ? `${oferta.anio}-${oferta.semestre}` : "sin-oferta");
function plan() {
  estado.planes ??= {};
  return (estado.planes[terminoPlan()] ??= []);
}
function ponerPlan(items) { estado.planes ??= {}; estado.planes[terminoPlan()] = items; }
const enPlan = (id) => plan().some((x) => x.id === id);

function infoCurso(id) {
  const n = nodos[id], o = oferta?.cursos[id];
  return {
    titulo: n?.data?.titulo || (tituloCurso(id) || id),
    creditos: n?.data?.creditos ?? o?.secciones[0]?.creditos ?? 3,
  };
}
const creditosItem = (x) => (x.slot ? x.creditos : infoCurso(x.id).creditos);
const creditosPlan = () => plan().reduce((s, x) => s + creditosItem(x), 0);

// Para el semestre que viene, lo que está "en curso" ya se habrá aprobado
function basePlan() { return new Set([...aprobados(), ...enCurso()]); }
const conPlan = (b) => conEquivalencias(new Set([...b, ...plan().filter((x) => x.id).map((x) => x.id)]));

// ---------- horarios ----------
// RUMAD solo marca "pm" en la hora final: "10:30-1:20pm" empieza a las 10:30 am
function minutos(hora) {
  const m = /^(\d+):(\d+)-(\d+):(\d+)(pm)?$/.exec(hora || "");
  if (!m) return null;
  const [h1, m1, h2, m2] = m.slice(1, 5).map(Number);
  if (!m[5]) return [h1 * 60 + m1, h2 * 60 + m2];
  const pm = (h) => (h % 12) + 12;
  const fin = pm(h2) * 60 + m2, tarde = pm(h1) * 60 + m1;
  return [tarde < fin ? tarde : h1 * 60 + m1, fin];
}
function bloques(sec) {
  return sec.reuniones.flatMap((r) => {
    const t = minutos(r.hora);
    return t ? [...(r.dias || "")].map((d) => ({ d, a: t[0], z: t[1], salon: r.salon })) : [];
  });
}
const chocan = (s1, s2) => {
  const b2 = bloques(s2);
  return bloques(s1).some((x) => b2.some((y) => x.d === y.d && x.a < y.z && y.a < x.z));
};
const seccionDe = (id, sec) => oferta?.cursos[id]?.secciones.find((s) => s.seccion === sec) || null;
// secciones ya escogidas, sin contar el curso `menos`
function escogidas(menos) {
  return plan().filter((x) => x.id && x.id !== menos && x.sec)
    .map((x) => ({ id: x.id, s: seccionDe(x.id, x.sec) })).filter((x) => x.s);
}
const horarioTxt = (s) => s.reuniones.map((r) => `${r.dias || ""} ${r.hora || ""}`.trim()).join(" + ");

// ---------- qué tan buena es una sección ----------
function profeDe(s) {
  if (!s.profesor) return { nombre: "Profesor por asignar", pct: null, ev: 0, porAsignar: true };
  const p = s.notaso && profes?.notaso.profesores[s.notaso];
  return p ? { nombre: p.nombre, pct: p.score, ev: p.evaluaciones ?? 0, url: p.url }
    : { nombre: nombrePropio(s.profesor), pct: null, ev: 0 };
}
// Con pocas evaluaciones, el % se acerca a 60 para que un 100% de una sola reseña no gane
function valorProfe(p) {
  if (p.porAsignar) return 55;
  if (p.pct == null) return 58;
  return (p.pct * p.ev + 60 * 4) / (p.ev + 4);
}
function opciones(id) {
  const otras = escogidas(id);
  return (oferta?.cursos[id]?.secciones || []).map((s) => {
    const p = profeDe(s), choca = otras.filter((o) => chocan(o.s, s)).map((o) => o.id);
    const cupo = Math.max(0, s.disponibles || 0);
    return { s, p, choca, cupo, sirve: cupo > 0 && !choca.length, valor: valorProfe(p) - (s.reservada ? 8 : 0) };
  }).sort((a, b) => b.sirve - a.sirve || b.valor - a.valor || b.cupo - a.cupo);
}

// ---------- recomendaciones ----------
function faltanCo(id, set) {
  const co = nodos[id]?.data.correquisitos;
  return cumple(co, set) ? [] : codigosDe(co).filter((c) => !set.has(c));
}
function recomendarPlan(n) {
  const b = basePlan(), conMi = conPlan(b), cr = creditosPlan();
  const pideCo = new Set(plan().filter((x) => x.id && nodos[x.id]).flatMap((x) => faltanCo(x.id, conMi)));
  const tomable = (id) => nodos[id]?.tipo === "curso" && !b.has(id) && cumple(nodos[id].data.prerrequisitos, b) && ofertaDe(id)?.ofrecido;
  const fuertes = plan().filter((x) => x.id && infoCurso(x.id).creditos >= 3 && !/^(ESPA|INGL|EDFI|FILO|SOCI|ADMI)/.test(x.id)).length;
  const out = [];

  for (const [id, x] of Object.entries(nodos)) {
    if (x.tipo !== "curso" || enPlan(id) || x.data.prereq_por_confirmar || !tomable(id)) continue;
    const co = faltanCo(id, new Set([...conMi, id]));
    if (co.length && !co.some((c) => tomable(c))) continue;          // el correquisito no se puede tomar
    const ops = opciones(id), mejor = ops.find((o) => o.sirve) || null;
    const abre = desbloquea(id).size, porque = [];
    let v = Math.min(abre, 20) * 2 + (10 - Math.min(x.orden, 14)) * 1.5;
    if (pideCo.has(id)) { v += 60; porque.push(["bien", "Lo pide un curso de tu plan"]); }
    if (abre) porque.push(["", `Abre ${abre} curso${abre > 1 ? "s" : ""}`]);
    for (const { prog, rol } of x.programas) if (rol !== "apoyo") { v += 4; porque.push(["", `Cuenta para ${prog.corto}`]); }
    if (co.length) porque.push(["", `Va junto con ${co.filter(tomable).map(bonito).join(", ")}`]);
    if (mejor) {
      v += (mejor.valor - 60) * 0.6;
      if (escogidas().length) porque.push(["bien", "No choca con tu horario"]);
    } else {
      v -= 45;
      porque.push(["mal", ops.some((o) => o.cupo > 0) ? "Las que tienen cupo chocan con tu horario" : "Secciones llenas"]);
    }
    if (cr + x.data.creditos > CR_MAX) { v -= 25; porque.push(["mal", `Pasarías de ${CR_MAX} créditos`]); }
    out.push({ id, v, porque, mejor, creditos: x.data.creditos, titulo: x.data.titulo });
  }
  return { cursos: out.sort((a, z) => z.v - a.v).slice(0, n), fuertes };
}
// la próxima electiva pendiente de cada tipo
function electivasPendientes() {
  const vistas = new Set(), puestas = new Set(plan().map((x) => x.slot));
  return major.espacios_electivos.filter((s) => {
    const k = s.categoria === "espanol" ? "espanol" : s.categoria + "|" + (s.patron || "");   // Español II va después de I
    if (estado.slots[claveSlot(s.id)]?.estado || puestas.has(claveSlot(s.id)) || vistas.has(k)) return false;
    vistas.add(k);
    return true;
  }).map((s) => ({
    ...s,
    // cursos de esta electiva que RUMAD ofrece y no son ya requisitos del currículo
    ofrecidos: (s.patron || []).flatMap((p) => Object.keys(oferta?.cursos || {}).filter((c) => c.startsWith(p)))
      .filter((c) => nodos[c]?.tipo !== "curso" && !enPlan(c) && !basePlan().has(c)),
  }));
}

// ---------- acciones ----------
function anadirAlPlan(id, sec) {
  if (enPlan(id)) return;
  const elegida = sec !== undefined ? sec : opciones(id).find((o) => o.sirve)?.s.seccion ?? null;
  plan().push({ id, sec: elegida });
}
// Prueba combinaciones de secciones: primero que quepan más cursos, después mejores profesores
function armarHorario() {
  const items = plan().filter((x) => x.id);
  const listas = items.map((x) => ({
    x, ops: (oferta?.cursos[x.id]?.secciones || []).filter((s) => s.disponibles > 0)
      .map((s) => ({ s, valor: valorProfe(profeDe(s)) - (s.reservada ? 8 : 0) })).sort((a, b) => b.valor - a.valor),
  })).sort((a, b) => a.ops.length - b.ops.length);
  const techo = listas.map(() => 0);     // lo máximo que se puede sumar desde i
  for (let i = listas.length - 1; i >= 0; i--) techo[i] = (techo[i + 1] || 0) + (listas[i].ops.length ? 1000 + listas[i].ops[0].valor : 0);
  let mejor = { v: -1, sel: [] }, pasos = 0;
  (function probar(i, sel, v) {
    if (v > mejor.v) mejor = { v, sel: [...sel] };
    if (i === listas.length || v + techo[i] <= mejor.v || ++pasos > 150000) return;
    for (const o of listas[i].ops) {
      if (sel.some((y) => y && chocan(y, o.s))) continue;
      sel.push(o.s); probar(i + 1, sel, v + 1000 + o.valor); sel.pop();
    }
    sel.push(null); probar(i + 1, sel, v); sel.pop();
  })(0, [], 0);
  const sin = [];
  listas.forEach(({ x }, i) => { x.sec = mejor.sel[i]?.seccion ?? null; if (!x.sec) sin.push(bonito(x.id)); });
  planAviso = sin.length
    ? `No hay sección con cupo y sin choque para ${sin.join(", ")}. Las demás ya tienen la mejor combinación.`
    : "Listo: la mejor combinación de profesores, con cupo y sin choques.";
}

// ---------- ¿el plan está listo para matrícula? ----------
const listaMatricula = () => plan().filter((x) => x.id);
const suma = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// lo que tiene que estar listo antes de poder matricular
function requisitosMatricula() {
  const it = listaMatricula(), sinSec = it.filter((x) => !seccionDe(x.id, x.sec)), e = escogidas();
  const chocados = e.filter((a) => e.some((b) => b.id !== a.id && chocan(a.s, b.s)));
  const llenas = e.filter((x) => x.s.disponibles <= 0);
  const nombres = (l) => l.map((x) => bonito(x.id)).join(", ");
  return [
    [it.length > 0, it.length ? `${suma(it.length, "curso", "cursos")} en tu plan` : "Escoge al menos un curso"],
    [it.length > 0 && !sinSec.length, sinSec.length ? `Falta escoger sección: ${nombres(sinSec)}` : "Cada curso tiene su sección"],
    [it.length > 0 && !chocados.length, chocados.length ? `Chocan entre sí: ${nombres(chocados)}` : "Los horarios no chocan"],
    [it.length > 0 && !llenas.length, llenas.length ? `Sin cupo: ${nombres(llenas)}` : "Hay cupo en todas las secciones"],
  ];
}
// ---------- pantalla ----------
const pctHTML = (p) => `<b class="pct" style="color:${colorPct(p.pct)}">${p.pct == null ? "—" : p.pct.toFixed(0) + "%"}</b>`;
const evalTxt = (p) => (p.pct == null ? (p.porAsignar ? "" : "no está en Notaso") : `${p.ev} ${p.ev === 1 ? "evaluación" : "evaluaciones"}${p.ev < MIN_EVAL ? " (pocas)" : ""}`);
const cuposTxt = (n) => (n > 0 ? `${n} cupo${n === 1 ? "" : "s"}` : "llena");

function avisosItem(x) {
  const a = [], b = basePlan(), n = nodos[x.id];
  if (aprobados().has(x.id)) a.push("Ya lo tienes aprobado.");
  if (n && !cumple(n.data.prerrequisitos, b)) a.push(`Te falta un prerrequisito: ${reqTexto(n.data.prerrequisitos)}.`);
  const co = n ? faltanCo(x.id, conPlan(b)) : [];
  if (co.length) a.push(`Hay que tomarlo junto con ${co.map(bonito).join(", ")}.`);
  if (!ofertaDe(x.id)?.ofrecido) a.push(`No se ofrece en ${oferta?.etiqueta || "RUMAD"}.`);
  const s = seccionDe(x.id, x.sec);
  if (s) {
    const ch = escogidas(x.id).filter((o) => chocan(o.s, s)).map((o) => bonito(o.id));
    if (ch.length) a.push(`Choca con ${ch.join(", ")}.`);
    if (s.disponibles <= 0) a.push("Esta sección está llena.");
    if (s.reservada) a.push("Sección reservada: confirma que tu programa puede matricularla.");
  }
  return a;
}
function itemHTML(x, i) {
  const quitar = `<button class="btn icono quitar" data-quitar-plan="${i}" title="Quitar del plan" aria-label="Quitar">✕</button>`;
  if (x.slot) {
    return `<li class="plan-item"><div class="plan-cab"><div><b class="plan-cod">Electiva</b><span>${esc(x.titulo)} · ${x.creditos} cr</span></div>${quitar}</div>
      <p class="muted">Sin sección: escoge el curso en RUMAD o búscalo arriba por su código.</p></li>`;
  }
  const inf = infoCurso(x.id), ops = opciones(x.id), s = seccionDe(x.id, x.sec), p = s && profeDe(s);
  return `<li class="plan-item">
    <div class="plan-cab"><div><button class="plan-cod" ${nodos[x.id] ? `data-ver="${x.id}"` : "disabled"}>${bonito(x.id)}</button><span>${esc(inf.titulo)} · ${inf.creditos} cr</span></div>${quitar}</div>
    ${ops.length ? `<select data-sec="${x.id}" aria-label="Sección de ${bonito(x.id)}"><option value="">Escoge una sección…</option>
      ${ops.map((o) => `<option value="${esc(o.s.seccion)}" ${o.s.seccion === x.sec ? "selected" : ""}>${esc(o.s.seccion)} · ${esc(horarioTxt(o.s))} · ${esc(o.p.nombre)}${o.p.pct == null ? "" : ` ${o.p.pct.toFixed(0)}%`} · ${o.choca.length ? "choca" : cuposTxt(o.cupo)}</option>`).join("")}</select>` : ""}
    ${p ? `<div class="plan-profe"><span>${p.url ? `<a href="${p.url}" target="_blank" rel="noopener">${esc(p.nombre)}</a>` : esc(p.nombre)} <small class="muted">${evalTxt(p)}</small></span>${pctHTML(p)}</div>` : ""}
    ${avisosItem(x).map((t) => `<div class="aviso">${esc(t)}</div>`).join("")}
  </li>`;
}
function recoHTML(r) {
  const lista = profesoresDe(r.id).lista.sort((a, b) => (b.cupos > 0) - (a.cupos > 0)).slice(0, 3);   // con cupo primero
  const m = r.mejor;
  return `<li class="plan-reco">
    <div><button class="plan-cod grande" data-ver="${r.id}">${bonito(r.id)}</button><span>${esc(r.titulo)} · ${r.creditos} cr</span></div>
    <div class="razones">${r.porque.map(([t, x]) => `<span class="${t}">${esc(x)}</span>`).join("")}</div>
    <ul class="mini-profes">${lista.map((p) => `<li><span>${p.sinNotaso ? esc(p.nombre) : `<a href="${p.url}" target="_blank" rel="noopener">${esc(p.nombre)}</a>`}
        <small class="muted">sec. ${p.secciones.map(esc).join(", ")} · ${p.cupos ? cuposTxt(p.cupos) : "sin cupo"} · ${evalTxt({ pct: p.sinNotaso ? null : p.score, ev: p.evaluaciones ?? 0 })}</small></span>
        ${pctHTML({ pct: p.sinNotaso ? null : p.score })}</li>`).join("") || '<li class="muted">Profesores por asignar</li>'}</ul>
    <div class="plan-pie">
      ${m ? `<p><b>Mejor opción:</b> sección ${esc(m.s.seccion)}, ${esc(horarioTxt(m.s))}, ${esc(m.p.nombre)}${m.p.pct == null ? "" : ` (${m.p.pct.toFixed(0)}%)`}, ${cuposTxt(m.cupo)}${m.s.reservada ? ", reservada" : ""}.</p>` : '<p class="muted">Ahora mismo no hay una sección que te sirva.</p>'}
      <button class="btn ${m ? "lleno" : ""}" data-anadir="${r.id}">${m ? "Añadir" : "Añadir de todos modos"}</button>
    </div></li>`;
}
function horarioHTML() {
  const secs = escogidas(), bs = secs.flatMap(({ id, s }) => bloques(s).map((b) => ({ ...b, id, sec: s.seccion })));
  if (!bs.length) return '<div class="horario-vacio">Tu horario aparece aquí cuando escojas secciones.</div>';
  const ini = Math.floor(Math.min(...bs.map((b) => b.a)) / 60), fin = Math.ceil(Math.max(...bs.map((b) => b.z)) / 60);
  const alto = 64, y = (m) => (m / 60 - ini) * alto, reloj = (h) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
  const hm = (m) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")}`;
  const sinHora = secs.filter(({ s }) => !bloques(s).length).map((x) => bonito(x.id));
  return `<div class="horario" style="--alto:${(fin - ini) * alto}px;--hora:${alto}px">
    <div class="h-horas"><span class="h-dia"></span><div>${Array.from({ length: fin - ini }, (_, i) => `<span style="top:${i * alto}px">${reloj(ini + i)}</span>`).join("")}</div></div>
    ${Object.entries(DIAS).map(([d, t]) => `<div class="h-col"><span class="h-dia">${t}</span><div>${bs.filter((b) => b.d === d).map((b) => {
      const mal = bs.some((o) => o.id !== b.id && o.d === d && o.a < b.z && b.a < o.z);
      return `<div class="h-bloque ${mal ? "choca" : ""}" style="top:${y(b.a)}px;height:${y(b.z) - y(b.a) - 2}px;--dep:${COLORES_DEP[b.id.slice(0, 4)] || "#8b95a5"}" title="${bonito(b.id)} sec. ${esc(b.sec)} · ${hm(b.a)}-${hm(b.z)} · ${esc(b.salon || "")}"><b>${bonito(b.id)}</b><small>${hm(b.a)}</small></div>`;
    }).join("")}</div></div>`).join("")}
  </div>${sinHora.length ? `<p class="muted">Hora por anunciar: ${sinHora.join(", ")}.</p>` : ""}`;
}
function cargaTxt(cr) {
  if (!cr) return "Empieza con uno de los recomendados.";
  if (cr < CR_MIN) return `Te faltan ${CR_MIN - cr} para tiempo completo (${CR_MIN} créditos).`;
  if (cr <= CR_MAX) return `Carga típica de tiempo completo (${CR_MIN} a ${CR_MAX}).`;
  return `Pasas de ${CR_MAX}: confirma con tu consejero si necesitas permiso.`;
}

function pintarPlan(p) {
  if (!oferta) { p.innerHTML = `${hero([], "Planificador")}<p class="muted">No hay datos de RUMAD para el próximo semestre.${EN_VIVO ? " Corre <code>python scripts/rumad.py</code>." : ""}</p>`; return; }
  const items = plan(), cr = creditosPlan(), { cursos, fuertes } = recomendarPlan(6), elect = electivasPendientes();
  const llevas = [...marcados("en_curso")];
  const nombres = items.filter((x) => x.id).map((x) => bonito(x.id));
  p.innerHTML = `${hero(["<span>Próximo semestre</span>", etq(oferta.etiqueta), `<span>${items.length} curso${items.length === 1 ? "" : "s"} · ${cr} créditos</span>`], "Planificador", "Escoge tus cursos. Mímir te dice cuáles más te convienen, con qué profesor y a qué hora.")}
    ${cuposHTML()}
    <div class="plan-grid">
      <div>
        <h3 class="primero">Tu semestre</h3>
        <p class="plan-carga"><b>${cr}</b><span>créditos<br><small class="muted">${esc(cargaTxt(cr))}</small></span></p>
        <form class="botones" id="plan-form"><input type="text" id="plan-buscar" list="plan-cursos" placeholder="Añadir por código: MATE3032" autocomplete="off" aria-label="Añadir curso por código"><button class="btn">Añadir</button></form>
        <datalist id="plan-cursos">${Object.keys(oferta.cursos).sort().filter((c) => !enPlan(c)).map((c) => `<option value="${c}">${esc(infoCurso(c).titulo)}</option>`).join("")}</datalist>
        ${planAviso ? `<div class="aviso" role="status">${esc(planAviso)}</div>` : ""}
        ${items.length ? `<ul class="plan-lista">${items.map(itemHTML).join("")}</ul>` : '<p class="muted">Todavía no has escogido cursos.</p>'}
        ${items.length ? `<div class="botones">${items.some((x) => x.id) ? '<button class="btn lleno" id="plan-armar">Armar el mejor horario</button><button class="btn" id="plan-copiar">Copiar secciones</button>' : ""}<button class="btn link" id="plan-vaciar">Vaciar</button></div>` : ""}
      </div>
      <div class="plan-horario"><h3 class="primero">Horario</h3>${horarioHTML()}</div>
    </div>
    ${items.length ? matriculaHTML() : ""}

    <h3>${nombres.length ? "Te recomiendo añadir" : "Empieza con estos"}</h3>
    <p class="muted">${nombres.length ? `Según tu plan (${nombres.join(", ")}): ` : ""}cumples los prerrequisitos y se ofrecen el próximo semestre. Van primero los que más cursos abren, con buenos profesores, cupo y sin choques.${llevas.length ? ` Asumo que apruebas lo que tienes en curso (${llevas.map(bonito).join(", ")}).` : ""}</p>
    ${cursos.length ? `<ul class="plan-recos">${cursos.map(recoHTML).join("")}</ul>` : '<p class="muted">No queda ningún curso de tus programas que puedas añadir. Marca en el Árbol lo que ya aprobaste.</p>'}

    ${elect.length ? `<h3>Electivas pendientes</h3>
    <p class="muted">${fuertes >= 3 ? `Ya tienes ${fuertes} cursos fuertes: una electiva te ayuda a balancear la carga.` : "Para completar créditos o balancear la carga."}</p>
    <ul class="plan-electivas">${elect.map((s) => `<li><div><b>${esc(s.titulo)}</b><small class="muted">${s.creditos} crédito${s.creditos === 1 ? "" : "s"}</small></div>
      ${s.ofrecidos.length ? `<div class="chips">${s.ofrecidos.map((c) => { const m = opciones(c).find((o) => o.sirve); return `<button class="chip" data-anadir="${c}" title="${esc(infoCurso(c).titulo)}">+ ${bonito(c)}${m ? (m.p.pct == null ? "" : ` · ${m.p.pct.toFixed(0)}%`) : " · sin cupo"}</button>`; }).join("")}</div>`
      : `<button class="btn" data-slot="${s.id}">Apartar ${s.creditos} cr</button>`}</li>`).join("")}</ul>` : ""}
    <p class="muted" style="font-size:12px;margin-top:36px">Cupos de RUMAD al ${esc(oferta.actualizado.replace("T", " "))}; cambian rápido. El % es de Notaso y pesa menos cuando hay pocas evaluaciones. Confirma tu plan con tu consejero y tu matrícula en el portal oficial.</p>`;

  const listo = (aviso = "") => { planAviso = aviso; guardar(); refrescar(); };
  const cada = (sel, f) => p.querySelectorAll(sel).forEach((e) => f(e));
  cada("[data-ver]", (e) => (e.onclick = () => seleccionar(e.dataset.ver)));
  cada("[data-anadir]", (e) => (e.onclick = () => { anadirAlPlan(e.dataset.anadir); listo(`${bonito(e.dataset.anadir)} añadido a tu semestre.`); }));
  cada("[data-quitar-plan]", (e) => (e.onclick = () => { plan().splice(+e.dataset.quitarPlan, 1); listo(); }));
  cada("[data-sec]", (e) => (e.onchange = () => { plan().find((x) => x.id === e.dataset.sec).sec = e.value || null; listo(); }));
  cada("[data-slot]", (e) => (e.onclick = () => {
    const s = major.espacios_electivos.find((x) => x.id === e.dataset.slot);
    plan().push({ slot: claveSlot(s.id), titulo: s.titulo, creditos: s.creditos }); listo(`${s.titulo} apartada: ${s.creditos} créditos.`);
  }));
  $("#plan-form").onsubmit = async (e) => {
    e.preventDefault();
    const c = norm($("#plan-buscar").value);
    if (!c) return;
    if (enPlan(c)) return listo(`${bonito(c)} ya está en tu plan.`);
    if (!conocido(c) && !nodos[c]) {
      if (!RE_CURSO.test(c)) return listo("Escribe el código completo, por ejemplo MATE3172.");
      const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Buscando…";
      try { await buscarEnRumad(c); } catch (err) { return listo(err.message); }
      if (enPlan(c)) return;
    }
    if (!oferta.cursos[c] && !nodos[c]) return listo(`${bonito(c)} no se ofrece en ${oferta.etiqueta}.`);
    anadirAlPlan(c); listo(`${bonito(c)} añadido a tu semestre.`);
  };
  if ($("#btn-matricula")) $("#btn-matricula").onclick = abrirMatricula;
  if ($("#plan-armar")) $("#plan-armar").onclick = () => { armarHorario(); listo(planAviso); };
  if ($("#plan-copiar")) $("#plan-copiar").onclick = async () => {
    const txt = plan().filter((x) => x.id).map((x) => `${x.id} ${x.sec || "(sin sección)"}`).join("\n");
    try { await navigator.clipboard.writeText(txt); listo("Copiado: curso y sección de cada clase."); }
    catch { listo(`Tu navegador no dejó copiar. Tus secciones: ${txt.replace(/\n/g, ", ")}`); }
  };
  if ($("#plan-vaciar")) $("#plan-vaciar").onclick = () => { if (confirm("¿Quitar todos los cursos de este plan?")) { ponerPlan([]); listo(); } };
}
