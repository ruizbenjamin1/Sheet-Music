"""Catálogo de partituras libres (E6-02): lee `catalog/index.json` y sirve los MusicXML.

El id que llega por la URL solo se compara con los ids del índice; nunca se arma una ruta con él.
"""
from __future__ import annotations

import io
import json
import os
import unicodedata
import zipfile
from xml.etree import ElementTree as ET
from functools import lru_cache
from pathlib import Path

CATALOG_DIR = Path(os.environ.get("CATALOG_DIR") or Path(__file__).resolve().parents[2] / "catalog")
MAX_XML_BYTES = 5 * 1024 * 1024
LEVELS = ("fácil", "intermedia", "difícil")


def fold(text: str) -> str:
    """Minúsculas y sin tildes, para buscar sin importar cómo se escribió."""
    nfd = unicodedata.normalize("NFD", str(text or "").casefold())
    return "".join(c for c in nfd if not unicodedata.combining(c))


class Catalog:
    def __init__(self, folder: Path):
        self.folder = Path(folder)
        index = self.folder / "index.json"
        data = json.loads(index.read_text(encoding="utf-8")) if index.is_file() else {}
        self.pieces: list[dict] = list(data.get("pieces", []))
        self.by_id = {p["id"]: p for p in self.pieces}

    def search(self, q: str = "", level: str = "", composer: str = "") -> list[dict]:
        q, level, composer = fold(q).strip(), fold(level).strip(), fold(composer).strip()
        out = []
        for p in self.pieces:
            if level and fold(p.get("difficulty", {}).get("level", "")) != level:
                continue
            if composer and composer not in fold(p.get("composer", "")):
                continue
            if q and q not in fold(p.get("title", "") + " " + p.get("composer", "")):
                continue
            out.append(p)
        out.sort(key=lambda p: (p.get("difficulty", {}).get("score", 0), fold(p.get("title", ""))))
        return out

    def read(self, piece_id: str) -> bytes | None:
        """El MusicXML (texto XML, ya descomprimido si el archivo es .mxl) o None si el id no está en el índice."""
        piece = self.by_id.get(piece_id)
        if piece is None:
            return None
        path = self.folder / "scores" / Path(piece["file"]).name
        if not path.is_file():
            return None
        data = path.read_bytes()
        if path.suffix != ".mxl":
            return data
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            container = z.getinfo("META-INF/container.xml")
            if container.file_size > MAX_XML_BYTES:
                return None
            raw = z.read(container)
            if b"<!ENTITY" in raw:
                return None
            root = ET.fromstring(raw)
            name = next(r.get("full-path") for r in root.iter() if r.tag.endswith("rootfile"))
            info = z.getinfo(name)
            if info.file_size > MAX_XML_BYTES:
                return None
            xml = z.read(info)
        return None if b"<!ENTITY" in xml else xml


@lru_cache(maxsize=1)
def get_catalog() -> Catalog:
    return Catalog(CATALOG_DIR)
