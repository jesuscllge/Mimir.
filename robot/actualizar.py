"""Robot de cupos: lo corre GitHub cada hora (.github/workflows/cupos.yml).

Entra a la consulta pública de horarios de RUMAD (sin contraseña y sin datos de
nadie), revisa los cupos y deja cupos.json en la carpeta --salida. La página lee
ese archivo. Va despacio y con una sola sesión:

  1. Los cursos que se ofrecen, empezando por los que llevan más tiempo sin revisar.
  2. Si sobra tiempo, los demás cursos de los programas, para ver si ya se ofrecen.

Lo que no se pueda leer bien se queda como estaba, con su fecha anterior.
Una vez por semana refresca los % de Notaso.
"""
import argparse
import datetime as dt
import json
import pathlib
import sys
import time

AQUI = pathlib.Path(__file__).resolve().parent
sys.path[:0] = [str(AQUI), str(AQUI.parent / "scripts")]
import notaso  # noqa: E402
import rumad   # noqa: E402

DIAS_NO_OFRECIDO = 3      # cada cuánto se vuelve a mirar un curso que no se ofrece
DIAS_NOTASO = 7
FALTAS = 3                # corridas seguidas sin aparecer para quitar un curso
VACIOS = 10               # tantos vacíos seguidos: comprobar que la sesión sigue bien
MAX_FICHAS = 25           # páginas de Notaso por corrida


def leer(ruta):
    return json.loads(pathlib.Path(ruta).read_text(encoding="utf-8"))


def ahora():
    return dt.datetime.now().isoformat(timespec="minutes")


def hace_dias(n):
    return (dt.datetime.now() - dt.timedelta(days=n)).isoformat(timespec="minutes")


def base(datos, salida):
    """Lo último publicado por el robot; si no hay o es de otro semestre, lo de la página."""
    pagina = leer(datos)["secciones/actual.json"]
    previo = salida / "cupos.json"
    term = leer(previo) if previo.exists() else None
    if not term or (term["anio"], term["semestre"]) != (pagina["anio"], pagina["semestre"]):
        term = pagina
    for c in term["cursos"].values():
        c.setdefault("actualizado", term["actualizado"])
    term.setdefault("revisados", {c: term["actualizado"] for c in term["no_ofrecidos"]})
    return term


def revisar(term, cursos, minutos, solo=None):
    rev = term["revisados"]
    ofrecidos = sorted(term["cursos"], key=lambda c: term["cursos"][c]["actualizado"])
    otros = sorted((c for c in cursos if c not in term["cursos"] and rev.get(c, "") < hace_dias(DIAS_NO_OFRECIDO)),
                   key=lambda c: rev.get(c, ""))
    cola = solo or ofrecidos + otros
    fin, bien, mal, seguidos = time.time() + minutos * 60, 0, 0, 0
    r, faltas, vacios, testigo = None, term.setdefault("faltas", {}), [], None
    try:
        for cod in cola:
            if time.time() > fin or seguidos >= 6:
                break
            try:
                r = r or rumad.Rumad(term["anio"], term["semestre"])
                titulo, secs = rumad.leer_curso(r, cod)
                if len(vacios) >= VACIOS and testigo and not secs:
                    if not rumad.leer_curso(r, testigo)[1]:      # un curso que sí existe también sale vacío
                        for c in vacios:
                            rev.pop(c, None)
                            if faltas.get(c, 0) > 1:
                                faltas[c] -= 1
                            else:
                                faltas.pop(c, None)
                        vacios = []
                        raise ConnectionError("la sesión dejó de responder bien")
                    vacios = []
            except rumad.LecturaIncompleta as e:
                mal += 1
                seguidos += 1
                print(f"  {e}", file=sys.stderr)
                continue
            except Exception as e:      # se cayó la sesión: abrir otra
                mal += 1
                seguidos += 1
                print(f"  {cod}: {type(e).__name__}: {e}", file=sys.stderr)
                try:
                    r and r.cerrar()
                except Exception:
                    pass
                r = None
                time.sleep(20 * seguidos)
                continue
            bien, seguidos = bien + 1, 0
            if secs:
                vacios, testigo = [], cod
                faltas.pop(cod, None)
                term["cursos"][cod] = {"titulo": titulo, "secciones": secs, "actualizado": ahora()}
                rev.pop(cod, None)
            elif cod in term["cursos"] and faltas.get(cod, 0) + 1 < FALTAS:
                faltas[cod] = faltas.get(cod, 0) + 1      # se queda con sus datos anteriores
                vacios.append(cod)
                print(f"  {cod}: no apareció ({faltas[cod]} de {FALTAS})", file=sys.stderr)
            else:
                term["cursos"].pop(cod, None)
                faltas.pop(cod, None)
                vacios.append(cod)
                rev[cod] = ahora()
    finally:
        try:
            r and r.cerrar()
        except Exception:
            pass
    term["no_ofrecidos"] = sorted(rev)
    print(f"RUMAD: {bien} cursos revisados, {mal} fallos, {len(cola)} en cola; "
          f"{len(term['cursos'])} se ofrecen", file=sys.stderr)
    return bien


def emparejar(term, lista, deptos):
    usados = set()
    for cod, c in term["cursos"].items():
        for s in c["secciones"]:
            if s.get("profesor"):
                s["notaso"] = rumad.cruzar(s["profesor"], cod[:4], lista, deptos)
                usados.add(s["notaso"])
    usados.discard(None)
    return usados


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--datos", default="datos.json", help="datos.json de la página")
    ap.add_argument("--salida", default="salida")
    ap.add_argument("--minutos", type=float, default=40)
    ap.add_argument("--cursos", nargs="*", help="solo estos (para probar)")
    ap.add_argument("--sin-notaso", action="store_true")
    a = ap.parse_args()
    salida = pathlib.Path(a.salida)
    salida.mkdir(exist_ok=True)

    term = base(a.datos, salida)
    antes = len(term["cursos"])
    bien = revisar(term, leer(AQUI / "cursos.json"), a.minutos, a.cursos)
    if not bien:
        sys.exit("No pude leer ningún curso de RUMAD: no publico nada.")
    if len(term["cursos"]) < antes * 0.7:
        sys.exit(f"Desaparecieron demasiados cursos ({antes} -> {len(term['cursos'])}): no publico nada.")

    paginas = leer(a.datos)
    archivo = notaso.SALIDA = salida / "notaso.json"
    if not archivo.exists():
        notaso.guardar(paginas["profesores/notaso_uprm.json"])
    deptos = paginas["profesores/departamentos.json"]
    if not a.sin_notaso:
        try:
            if notaso.cargar().get("actualizado_lista", "") < hace_dias(DIAS_NOTASO)[:10]:
                notaso.lista(2)
            lista = notaso.cargar()["profesores"]
            faltan = [s for s in sorted(emparejar(term, lista, deptos)) if "evaluaciones" not in lista[s]][:MAX_FICHAS]
            if faltan:
                notaso.detalles(set(), 1.5, False, set(faltan))
        except Exception as e:      # sin Notaso se publican igual los cupos
            print(f"Notaso: {type(e).__name__}: {e}", file=sys.stderr)
    n = notaso.cargar()
    usados = emparejar(term, n["profesores"], deptos)
    term["profesores"] = {s: n["profesores"][s] for s in sorted(usados)}
    term["notaso_actualizado"] = n.get("actualizado_lista")
    term["actualizado"] = min(c["actualizado"] for c in term["cursos"].values())
    term["corrida"] = ahora()
    tmp = salida / "cupos.tmp"
    tmp.write_text(json.dumps(term, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(salida / "cupos.json")
    print(f"cupos.json: {len(term['cursos'])} cursos, el más viejo del {term['actualizado']}", file=sys.stderr)


if __name__ == "__main__":
    main()
