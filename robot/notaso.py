"""Descarga el % de los profesores de la UPRM desde la API pública de Notaso.

Notaso es de código abierto (github.com/jpadilla/notaso) y expone una API de
solo lectura en https://notaso.com/api/v2/. Este script:

  1. --lista     Baja la lista de profesores (nombre, departamento, score, grade)
                 usando la API, con pocas peticiones grandes, y se queda con la UPRM.
  2. --detalles  Para los departamentos indicados, lee la página pública de cada
                 profesor para sacar cuántas evaluaciones tiene (la API no lo da).
                 Va despacio (una petición cada --pausa segundos) y guarda lo que
                 ya bajó, así que se puede interrumpir y seguir después.

Resultado: data/profesores/notaso_uprm.json

Uso:
  python notaso.py --lista
  python notaso.py --detalles "Ingeniería Mecánica" "Física" --pausa 1.5
"""
import argparse
import datetime as dt
import json
import pathlib
import re
import sys
import time
import urllib.request

API = "https://notaso.com/api/v2/professors/"
SITIO = "https://notaso.com/professors/{slug}/"
UNIVERSIDAD = "Universidad de Puerto Rico Mayagüez"
UA = "Mozilla/5.0 (compatible; proyecto estudiantil, uso no comercial)"
SALIDA = pathlib.Path(__file__).resolve().parent.parent / "data" / "profesores" / "notaso_uprm.json"


def pedir(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, text/html"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8")


def cargar():
    if SALIDA.exists():
        return json.loads(SALIDA.read_text(encoding="utf-8"))
    return {"fuente": "https://notaso.com", "universidad": UNIVERSIDAD, "profesores": {}}


def guardar(datos):
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    SALIDA.write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")


def lista(pausa):
    datos = cargar()
    url = f"{API}?format=json&limit=500&offset=0"
    vistos = 0
    while url:
        pagina = json.loads(pedir(url))
        for p in pagina["results"]:
            vistos += 1
            if p["university"] != UNIVERSIDAD:
                continue
            previo = datos["profesores"].get(p["slug"], {})
            datos["profesores"][p["slug"]] = {
                **previo,
                "nombre": f"{p['first_name'].strip()} {p['last_name'].strip()}",
                "departamento": p["department"],
                "score": round(p["score"] * 100, 1) if p["score"] is not None else None,
                "grade": p["grade"],
                "url": SITIO.format(slug=p["slug"]),
            }
        print(f"  {vistos}/{pagina['count']} revisados, {len(datos['profesores'])} de la UPRM", file=sys.stderr)
        url = pagina["next"]
        if url:
            time.sleep(pausa)
    datos["actualizado_lista"] = dt.date.today().isoformat()
    guardar(datos)
    deps = {}
    for p in datos["profesores"].values():
        deps[p["departamento"]] = deps.get(p["departamento"], 0) + 1
    for d, n in sorted(deps.items(), key=lambda x: -x[1]):
        print(f"{n:4d}  {d}")


RE_EVAL = re.compile(r"(\d+)\s*Evaluaci", re.I)
RE_COM = re.compile(r"(\d+)\s*Comentario", re.I)


def detalles(departamentos, pausa, refrescar, slugs=None):
    datos = cargar()
    objetivo = [s for s, p in datos["profesores"].items()
                if (p["departamento"] in departamentos or (slugs and s in slugs))
                and (refrescar or "evaluaciones" not in p)]
    print(f"{len(objetivo)} páginas por leer (~{len(objetivo) * pausa / 60:.0f} min)", file=sys.stderr)
    for i, slug in enumerate(objetivo, 1):
        try:
            html = pedir(SITIO.format(slug=slug))
            texto = re.sub(r"<[^>]+>", " ", html)
            m, c = RE_EVAL.search(texto), RE_COM.search(texto)
            datos["profesores"][slug]["evaluaciones"] = int(m.group(1)) if m else 0
            datos["profesores"][slug]["comentarios"] = int(c.group(1)) if c else 0
        except Exception as e:  # una página rota no detiene todo
            print(f"  {slug}: {e}", file=sys.stderr)
        if i % 25 == 0:
            guardar(datos)
            print(f"  {i}/{len(objetivo)}", file=sys.stderr)
        time.sleep(pausa)
    datos["actualizado_detalles"] = dt.date.today().isoformat()
    guardar(datos)
    print("listo", file=sys.stderr)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--lista", action="store_true")
    ap.add_argument("--detalles", nargs="*")
    ap.add_argument("--pausa", type=float, default=1.5)
    ap.add_argument("--refrescar", action="store_true")
    ap.add_argument("--de-rumad", action="store_true",
                    help="evaluaciones de los profesores que dan cursos según por_curso.json (rumad.py)")
    a = ap.parse_args()
    if a.lista:
        lista(a.pausa)
    if a.detalles or a.de_rumad:
        slugs = None
        if a.de_rumad:
            pc = json.loads((SALIDA.parent / "por_curso.json").read_text(encoding="utf-8"))["cursos"]
            slugs = {s for lista_ in pc.values() for s in lista_}
        detalles(set(a.detalles or []), a.pausa, a.refrescar, slugs)
