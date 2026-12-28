"""Baja las secciones de RUMAD (oferta, horario, profesor y cupos) para Mímir.

Usa la misma idea que ClassTracker: entra por SSH a rumad.uprm.edu con el
usuario público de consulta "horario" (no pide contraseña) y lee la pantalla
"Estado de secciones" de cada curso. SOLO consulta: no toca matrícula ni usa
datos personales.

Por defecto consulta todos los cursos que aparecen en los programas de
data/ (majors y complementos). Va despacio (como ClassTracker, ~1 s entre
teclas) y usa UNA sola sesión para todo.

Resultado:
  data/secciones/<anio>-<semestre>.json   secciones por curso
  data/secciones/actual.json              copia del último término bajado
  data/profesores/por_curso.json          curso -> profesores de Notaso que lo dan

Requiere: pip install "paramiko<4" pyte   (paramiko 4+ ya no acepta ssh-rsa,
que es lo que usa RUMAD)

Uso:
  python rumad.py --anio 2026 --semestre 3          # 2do semestre 2026-27
  python rumad.py --anio 2026 --semestre 3 --cursos INME4001 MATE3031
  python rumad.py --solo-cruce                      # rehace el cruce con Notaso
Semestres: 1=1er verano, 2=1er semestre, 3=2do semestre, 4=2do verano.
"""
import argparse
import datetime as dt
import json
import pathlib
import re
import socket
import sys
import time
import unicodedata

RAIZ = pathlib.Path(__file__).resolve().parent.parent / "data"
HOST = "rumad.uprm.edu"
USUARIO = "horario"
SEMESTRES = {"1": "1er Verano", "2": "1er Semestre", "3": "2do Semestre", "4": "2do Verano"}
PAUSA = 1.0


# ---------------------------------------------------------------- RUMAD (SSH)
class Rumad:
    def __init__(self, anio, semestre):
        import paramiko, pyte
        sock = socket.create_connection((HOST, 22), timeout=20)
        self.t = paramiko.Transport(sock)
        o = self.t.get_security_options()
        o.key_types = ["ssh-rsa"]
        o.digests = ["hmac-sha1"] + list(o.digests)
        o.ciphers = ["aes128-ctr", "aes192-ctr", "aes256-ctr"] + list(o.ciphers)
        self.t.connect(username=USUARIO, password="")
        self.ch = self.t.open_session()
        self.ch.get_pty(term="vt100", width=132, height=24)
        self.ch.invoke_shell()
        self.scr = pyte.Screen(132, 24)
        self.st = pyte.Stream(self.scr)
        self.crudo = ""
        self.esperar(["2010)"]); self.enviar(anio)
        self.esperar(["1=Verano"]); self.enviar(semestre)
        self.esperar(["QUIM3001L"])
        time.sleep(2)            # la primera pantalla tarda en asentarse
        while self.ch.recv_ready():
            self.st.feed(self.ch.recv(65535).decode("latin-1", "ignore"))

    def pantalla(self):
        return "\n".join(self.scr.display)

    def enviar(self, texto):
        time.sleep(PAUSA)
        self.crudo = ""          # solo miramos lo que llegue después de enviar
        self.ch.send(texto + "\r")

    def esperar(self, marcas, timeout=20):
        """Espera a que llegue alguna de las marcas; devuelve la que llegó."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            if self.ch.recv_ready():
                datos = self.ch.recv(65535).decode("latin-1", "ignore")
                self.crudo += datos
                self.st.feed(datos)
                for m in marcas:
                    if m in self.crudo:
                        time.sleep(0.3)  # deja terminar de pintar
                        while self.ch.recv_ready():
                            d = self.ch.recv(65535).decode("latin-1", "ignore")
                            self.crudo += d; self.st.feed(d)
                        return m
            elif self.ch.closed:
                raise ConnectionError("RUMAD cerró la conexión")
            else:
                time.sleep(0.2)
        raise TimeoutError(f"no llegó {marcas}")

    def curso(self, codigo, crudo=False):
        # A veces la pantalla de curso se repinta justo después de escribir y
        # parece un "no existe"; por eso se intenta dos veces.
        for intento in range(2):
            self.enviar(codigo)
            m = self.esperar(["001#", "Incorrecto", "QUIM3001L"])
            if m == "001#":
                break
            if crudo:
                print(f"[{codigo}] intento {intento + 1}: marca {m!r}", file=sys.stderr)
            if m == "QUIM3001L":
                try:
                    if self.esperar(["001#"], timeout=4) == "001#":
                        break
                except TimeoutError:
                    pass
            time.sleep(2)
        else:
            return None                       # no existe o no se ofrece
        self.enviar("")                       # todas las secciones
        paginas = []
        for _ in range(30):
            m = self.esperar(["Oprima Enter", "QUIM3001L"])
            if m == "QUIM3001L":
                break
            paginas.append(self.pantalla())
            if crudo:
                print(self.pantalla(), file=sys.stderr)
            self.enviar("")
        return paginas

    def cerrar(self):
        try:
            self.enviar("fin"); time.sleep(1)
        finally:
            self.t.close()


# ------------------------------------------------------------- lectura pantalla
RE_TITULO = re.compile(r"C u r s o:\s+([A-Z]{4})\s+(\d{4}[A-Z]?)\s+(.*)$", re.M)
RE_HORA = re.compile(r"\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*(?:am|pm)?")
RE_FILA = re.compile(
    r"^(?P<sec>\d{3}[A-Z]?)?\s{0,3}(?P<res>\*)?\s*"
    r"(?P<resto>.*?)\s+(?P<cr>\d{1,2})?\s{2,}(?P<prof>[A-Z][A-Z.,'\- ]*?)?\s{2,}"
    r"(?P<cap>\d+)\s+(?P<uti>\d+)\s+(?P<disp>\d+)(?P<neg>-?)\s*$")


def leer_paginas(paginas):
    titulo, secciones = "", []
    for p in paginas:
        lineas = p.splitlines()
        datos = False
        for ln in lineas:
            m = RE_TITULO.search(ln)
            if m:
                titulo = m.group(3).strip()
                continue
            if ln.startswith("----"):
                datos = True
                continue
            if not datos or not ln.strip():
                continue
            if "Reservada" in ln or "Totales" in ln or "Oprima" in ln:
                datos = False
                continue
            sec = ln[:4].strip()
            if re.fullmatch(r"\d{3}[A-Z]?", sec):
                f = RE_FILA.match(ln)
                if not f:
                    secciones.append({"seccion": sec, "crudo": ln.rstrip()})
                    continue
                reunion = reunion_de(f.group("resto"))
                secciones.append({
                    "seccion": sec,
                    "reservada": bool(f.group("res")),
                    "reuniones": [reunion] if reunion else [],
                    "creditos": int(f.group("cr")) if f.group("cr") else None,
                    "profesor": " ".join((f.group("prof") or "").split()),
                    "cupo": int(f.group("cap")), "usados": int(f.group("uti")),
                    "disponibles": -int(f.group("disp")) if f.group("neg") else int(f.group("disp")),
                })
            elif secciones:
                # línea de continuación: otra reunión (lab, segundo salón...)
                reunion = reunion_de(ln[4:])
                if reunion:
                    secciones[-1].setdefault("reuniones", []).append(reunion)
    return titulo, secciones


RE_TOTAL = re.compile(r"Totales:\s+[A-Z]{4}\s+\d{4}[A-Z]?\s+(\d+)\s+secci")


class LecturaIncompleta(TimeoutError):
    """Lo leído no cuadra con el total que imprime RUMAD: no se debe guardar."""


def leer_curso(r, cod, crudo=False):
    """(titulo, secciones) de un curso. A veces una pantalla se lee a medio
    pintar y se pierde una página; por eso se compara con el total de RUMAD."""
    for intento in range(3):
        paginas = r.curso(cod, crudo) if crudo else r.curso(cod)
        if not paginas:
            return "", []
        titulo, secs = leer_paginas(paginas)
        texto = "\n".join(paginas)
        total = RE_TOTAL.search(texto)
        de_otro = {a + b for a, b, _ in RE_TITULO.findall(texto)} - {cod}      # respuesta atrasada de otro curso
        if total and not de_otro and int(total.group(1)) == len({s["seccion"] for s in secs}) == len(secs):
            return titulo, secs
        time.sleep(1)
    raise LecturaIncompleta(f"{cod}: leí {len(secs)} secciones y RUMAD dice {total.group(1) if total else '?'}")


def reunion_de(texto):
    """'L 121   MJ     9:00-10:15' -> {salon, dias, hora}"""
    texto = texto.strip().lstrip("*").strip()
    h = RE_HORA.search(texto)
    if not h:
        return {"salon": texto, "dias": "", "hora": "Por anunciar"} if texto else None
    antes = texto[:h.start()].split()
    dias = antes[-1] if antes and re.fullmatch(r"[LMWJVSD]+", antes[-1]) else ""
    salon = " ".join(antes[:-1] if dias else antes)
    return {"salon": salon, "dias": dias, "hora": re.sub(r"\s+", "", h.group(0))}


# ------------------------------------------------------------ cruce con Notaso
def norm(s):
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z ]", " ", s.upper()).split()


def cruzar(nombre_rumad, prefijo, profes, deptos):
    """Busca en Notaso al profesor que RUMAD muestra (en mayúsculas, sin
    acentos y cortado a ~20 letras). Devuelve el slug o None.
    Regla: mismo primer nombre y al menos un apellido en común (una palabra
    cortada cuenta si es el inicio de la otra y tiene 4+ letras)."""
    r = [w for w in norm(nombre_rumad) if len(w) > 1]
    if len(r) < 2:
        return None
    parece = lambda a, b: a == b or (min(len(a), len(b)) >= 4 and (a.startswith(b) or b.startswith(a)))
    candidatos = []
    for slug, p in profes.items():
        n = [w for w in norm(p["nombre"]) if len(w) > 1]
        if len(n) < 2 or n[0] != r[0]:
            continue
        aciertos = sum(1 for w in n[1:] if any(parece(w, x) for x in r[1:]))
        # el primer apellido de RUMAD tiene que estar (evita casar solo por "Rodríguez")
        if not aciertos or not any(parece(w, r[1]) for w in n[1:]):
            continue
        en_depto = p["departamento"] in deptos.get(prefijo, [])
        candidatos.append((aciertos, en_depto, p.get("evaluaciones") or 0, slug))
    if not candidatos:
        return None
    candidatos.sort(reverse=True)
    mejor = candidatos[0]
    empatados = [c for c in candidatos if c[:2] == mejor[:2]]
    if len(empatados) > 1 and not mejor[1]:
        return None   # ambiguo y fuera del departamento: mejor no adivinar
    return mejor[3]

def hacer_cruce(term):
    notaso = json.loads((RAIZ / "profesores" / "notaso_uprm.json").read_text(encoding="utf-8"))["profesores"]
    deptos = json.loads((RAIZ / "profesores" / "departamentos.json").read_text(encoding="utf-8"))
    por_curso, sin = {}, set()
    for cod, c in term["cursos"].items():
        for s in c["secciones"]:
            if not s.get("profesor"):
                continue
            slug = cruzar(s["profesor"], cod[:4], notaso, deptos)
            s["notaso"] = slug
            if slug:
                por_curso.setdefault(cod, [])
                if slug not in por_curso[cod]:
                    por_curso[cod].append(slug)
            else:
                sin.add(s["profesor"])
    (RAIZ / "profesores" / "por_curso.json").write_text(json.dumps({
        "_nota": f"Generado por rumad.py desde RUMAD ({term['etiqueta']}). Curso -> slugs de Notaso.",
        "termino": term["etiqueta"], "cursos": por_curso}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"cruce: {sum(len(v) for v in por_curso.values())} profesor-curso con Notaso; "
          f"{len(sin)} nombres de RUMAD sin pareja", file=sys.stderr)
    return sin


# --------------------------------------------- un curso suelto (servidor.py)
def escribir(ruta, term):
    """Escribe completo o nada: la página puede estar leyendo el archivo."""
    tmp = ruta.with_suffix(".tmp")
    tmp.write_text(json.dumps(term, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(ruta)


def buscar_curso(cod, consulta=None, guardar=True):
    """Busca en RUMAD un curso que no está en los programas y lo añade a la
    oferta guardada. Devuelve {titulo, secciones, actualizado} o None."""
    actual = RAIZ / "secciones" / "actual.json"
    term = json.loads(actual.read_text(encoding="utf-8"))
    r = (consulta or Rumad)(term["anio"], term["semestre"])
    try:
        titulo, secs = leer_curso(r, cod)
    finally:
        try:
            r.cerrar()
        except Exception:
            pass
    if not secs:
        return None
    notaso = json.loads((RAIZ / "profesores" / "notaso_uprm.json").read_text(encoding="utf-8"))["profesores"]
    deptos = json.loads((RAIZ / "profesores" / "departamentos.json").read_text(encoding="utf-8"))
    for s in secs:
        if s.get("profesor"):
            s["notaso"] = cruzar(s["profesor"], cod[:4], notaso, deptos)
    curso = {"titulo": titulo, "secciones": secs, "actualizado": dt.datetime.now().isoformat(timespec="minutes")}
    if guardar:
        term["cursos"][cod] = curso
        term["no_ofrecidos"] = [c for c in term["no_ofrecidos"] if c != cod]
        escribir(RAIZ / "secciones" / f"{term['anio']}-{term['semestre']}.json", term)
        escribir(actual, term)
    return curso


# ----------------------------------------------------------------------- main
def cursos_de_programas():
    codigos = set()
    for f in list((RAIZ / "majors").glob("*.json")) + list((RAIZ / "complementos").glob("*.json")):
        codigos |= set(re.findall(r'"([A-Z]{4}\d{4}[A-Z]?)"', f.read_text(encoding="utf-8")))
    return sorted(codigos)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--anio", default="2026")
    ap.add_argument("--semestre", default="3", choices=list(SEMESTRES))
    ap.add_argument("--cursos", nargs="*")
    ap.add_argument("--crudo", action="store_true", help="imprime las pantallas")
    ap.add_argument("--solo-cruce", action="store_true")
    a = ap.parse_args()

    salida_dir = RAIZ / "secciones"
    salida_dir.mkdir(exist_ok=True)
    archivo = salida_dir / f"{a.anio}-{a.semestre}.json"

    if a.solo_cruce:
        term = json.loads((salida_dir / "actual.json").read_text(encoding="utf-8"))
        sin = hacer_cruce(term)
    else:
        cursos = a.cursos or cursos_de_programas()
        if not a.cursos and archivo.exists():   # también los que se buscaron sueltos
            cursos = sorted({*cursos, *json.loads(archivo.read_text(encoding="utf-8"))["cursos"]})
        ahora = lambda: dt.datetime.now().isoformat(timespec="minutes")
        a2 = int(a.anio) + 1
        term = {"anio": a.anio, "semestre": a.semestre,
                "etiqueta": f"{SEMESTRES[a.semestre]} {a.anio}-{str(a2)[-2:]}",
                "fuente": "RUMAD (rumad.uprm.edu, consulta de horarios)",
                "cursos": {}, "no_ofrecidos": []}
        previos = json.loads(archivo.read_text(encoding="utf-8"))["cursos"] if archivo.exists() else {}
        if archivo.exists() and a.cursos:   # actualización parcial
            viejo = json.loads(archivo.read_text(encoding="utf-8"))
            term["cursos"], term["no_ofrecidos"] = viejo["cursos"], viejo["no_ofrecidos"]
            term["actualizado"] = viejo["actualizado"]    # los demás cupos siguen siendo de esa fecha
        print(f"{len(cursos)} cursos, {term['etiqueta']}", file=sys.stderr)
        r = Rumad(a.anio, a.semestre)
        try:
            for i, cod in enumerate(cursos, 1):
                try:
                    titulo, secs = leer_curso(r, cod, a.crudo)
                except LecturaIncompleta as e:
                    print(f"  {e}; me quedo con lo anterior", file=sys.stderr)
                    if cod in previos:
                        term["cursos"][cod] = previos[cod]
                    continue
                except TimeoutError as e:
                    print(f"  {cod}: {e}; reconecto", file=sys.stderr)
                    if cod in previos:
                        term["cursos"][cod] = previos[cod]
                    r.cerrar(); time.sleep(5); r = Rumad(a.anio, a.semestre)
                    continue
                if secs:
                    term["cursos"][cod] = {"titulo": titulo, "secciones": secs, "actualizado": ahora()}
                    if cod in term["no_ofrecidos"]:
                        term["no_ofrecidos"].remove(cod)
                else:
                    term["cursos"].pop(cod, None)
                    if cod not in term["no_ofrecidos"]:
                        term["no_ofrecidos"].append(cod)
                print(f"  {i}/{len(cursos)} {cod}: {len(secs)} secciones", file=sys.stderr)
        finally:
            r.cerrar()
        term.setdefault("actualizado", ahora())
        sin = hacer_cruce(term)
        escribir(archivo, term)
        escribir(salida_dir / "actual.json", term)
    if sin:
        print("sin pareja en Notaso:", ", ".join(sorted(sin)), file=sys.stderr)


if __name__ == "__main__":
    main()
