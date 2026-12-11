"""Arma el catálogo inicial (E6-01): `catalog/index.json`, `catalog/scores/*.mxl` y `catalog/LICENSES.md`.

Fuente: PDMX (https://zenodo.org/records/15571083), partituras de MuseScore marcadas como dominio público o CC0.
Lee la lista curada `scripts/catalog_sources.json` y, para cada pieza:
  1. comprueba en PDMX.csv que la licencia sea `cc-zero` o `publicdomain` y que no tenga conflicto de licencia;
  2. saca el .mxl de mxl.tar.gz (se lee de corrido; no se baja a mano);
  3. valida que music21 lo abra y corre `analyze_musicxml` (tonalidad, compases, dificultad);
  4. lo copia a `catalog/scores/<id>.mxl` y escribe el índice y los créditos.

Las descargas (PDMX.csv 225 MB y mxl.tar.gz 1,9 GB) van a una carpeta temporal fuera del repo (`--cache`).
Uso (desde backend/):  .\\.venv\\Scripts\\python scripts\\import_catalog.py [--cache CARPETA]
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
sys.path.insert(0, str(BACKEND))

from app.analysis import analyze_musicxml  # noqa: E402
from app.catalog import Catalog  # noqa: E402

ZENODO = "https://zenodo.org/api/records/15571083/files/{}/content"
ALLOWED = {"cc-zero", "publicdomain"}
LICENSE_NAMES = {"cc-zero": "CC0 1.0 (dominio público)", "publicdomain": "Dominio público (Public Domain Mark 1.0)"}
LICENSE_URLS = {
    "cc-zero": "https://creativecommons.org/publicdomain/zero/1.0/",
    "publicdomain": "https://creativecommons.org/publicdomain/mark/1.0/",
}


def download(name: str, cache: Path) -> Path:
    target = cache / name
    if not target.exists():
        print(f"Bajando {name} ...")
        urllib.request.urlretrieve(ZENODO.format(name), target)
    return target


def read_xml(mxl: bytes) -> str:
    import io
    import zipfile
    from xml.etree import ElementTree as ET

    with zipfile.ZipFile(io.BytesIO(mxl)) as z:
        root = ET.fromstring(z.read("META-INF/container.xml"))
        name = next(r.get("full-path") for r in root.iter() if r.tag.endswith("rootfile"))
        return z.read(name).decode("utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=str(Path(tempfile.gettempdir()) / "pdmx"))
    ap.add_argument("--fuentes", default=str(Path(__file__).with_name("catalog_sources.json")))
    ap.add_argument("--salida", default=str(ROOT / "catalog"))
    args = ap.parse_args()
    cache = Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)
    out = Path(args.salida)
    (out / "scores").mkdir(parents=True, exist_ok=True)

    sources = json.loads(Path(args.fuentes).read_text(encoding="utf-8"))
    wanted = {s["mxl"]: s for s in sources}

    csv.field_size_limit(10**9)
    meta = {}
    with open(download("PDMX.csv", cache), encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if row["mxl"] in wanted:
                meta[row["mxl"]] = row
    missing = set(wanted) - set(meta)
    if missing:
        sys.exit(f"Estas piezas no están en PDMX.csv: {sorted(missing)}")

    for path, row in meta.items():
        if row["license"] not in ALLOWED or row["license_conflict"] == "True" or row["has_paywall"] == "True":
            sys.exit(f"{path}: licencia no permitida ({row['license']}, conflicto={row['license_conflict']}).")

    files: dict[str, bytes] = {}
    with tarfile.open(download("mxl.tar.gz", cache), "r|gz") as tar:  # lectura de corrido
        for member in tar:
            key = "./" + member.name.lstrip("./")
            if key in wanted and member.isfile():
                files[key] = tar.extractfile(member).read()
                if len(files) == len(wanted):
                    break
    if set(files) != set(wanted):
        sys.exit(f"No encontré en mxl.tar.gz: {sorted(set(wanted) - set(files))}")

    pieces = []
    for src in sources:
        row, data = meta[src["mxl"]], files[src["mxl"]]
        info = analyze_musicxml(read_xml(data))  # falla si music21 no lo abre
        (out / "scores" / f"{src['id']}.mxl").write_bytes(data)
        score_id = Path(row["metadata"]).stem  # id de la partitura en MuseScore
        pieces.append({
            "id": src["id"], "title": src["title"], "composer": src["composer"], "years": src["years"],
            "license": LICENSE_NAMES[row["license"]], "license_url": row["license_url"] or LICENSE_URLS[row["license"]],
            "source": "PDMX (MuseScore)", "source_url": f"https://musescore.com/score/{score_id}",
            "file": f"{src['id']}.mxl",
            "key": info["key"]["name_es"], "time_signature": info["time_signature"], "measures": info["measures"],
            "difficulty": {"score": info["difficulty"]["score"], "level": info["difficulty"]["level"]},
        })
    pieces.sort(key=lambda p: (p["difficulty"]["score"], p["title"]))
    (out / "index.json").write_text(json.dumps({"version": 1, "pieces": pieces}, ensure_ascii=False, indent=1), encoding="utf-8")

    lines = ["# Créditos y licencias del catálogo", "",
             "Todas las partituras vienen de PDMX (https://zenodo.org/records/15571083, dataset CC BY 4.0 de Phillip Long et al.),",
             "que reúne las partituras de MuseScore marcadas por quien las subió como dominio público o CC0. Las obras son de",
             "dominio público; cada transcripción está marcada con la licencia indicada. Generado por",
             "`backend/scripts/import_catalog.py`.", "", "| Pieza | Compositor | Licencia | Fuente |", "| --- | --- | --- | --- |"]
    for p in pieces:
        lines.append(f"| {p['title']} | {p['composer']} ({p['years']}) | [{p['license']}]({p['license_url']}) | [{p['source']}]({p['source_url']}) |")
    (out / "LICENSES.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    total = sum(f.stat().st_size for f in (out / "scores").iterdir())
    assert len(Catalog(out).pieces) == len(pieces)
    print(f"{len(pieces)} piezas, {total / 1e6:.2f} MB en {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
