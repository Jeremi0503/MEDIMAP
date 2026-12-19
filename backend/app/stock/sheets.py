"""Bounded, single-sheet interchange. Reject workbook features outside a plain table."""

import csv
from io import BytesIO, StringIO
from zipfile import ZipFile

from fastapi import HTTPException
from openpyxl import Workbook, load_workbook  # type: ignore[import-untyped]
from openpyxl.xml import DEFUSEDXML  # type: ignore[import-untyped]

MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def read_excel(data: bytes) -> bytes:
    try:
        with ZipFile(BytesIO(data)) as archive:
            files = archive.infolist()
            if (
                not DEFUSEDXML
                or len(files) > 40
                or sum(f.file_size for f in files) > 3000000
                or len({f.filename for f in files}) != len(files)
            ):
                raise ValueError
            for f in files:
                if not f.filename.endswith((".xml", ".rels")) or f.filename.startswith(
                    ("xl/externalLinks", "xl/embeddings")
                ):
                    raise ValueError
        book = load_workbook(BytesIO(data), read_only=True, keep_links=False)
        try:
            if len(book.sheetnames) != 1:
                raise ValueError
            sheet = book.worksheets[0]
            sheet.reset_dimensions()
            result = StringIO(newline="")
            writer = csv.writer(result)
            for idx, line in enumerate(sheet.rows):
                if idx > 500 or len(line) > 5 or any(c.data_type in ("f", "e") for c in line):
                    raise ValueError
                writer.writerow(
                    [str(c.value).lower() if isinstance(c.value, bool) else c.value for c in line]
                    + [None] * (5 - len(line))
                )
            return result.getvalue().encode()
        finally:
            book.close()
    except Exception as exc:
        raise HTTPException(
            422, "Use one plain XLSX sheet with five columns, at most 500 rows and no formulas"
        ) from exc


def write_excel(data: list[list[str]]) -> bytes:
    book = Workbook(write_only=True)
    sheet = book.create_sheet("MedicineMap")
    for row in data:
        sheet.append(["'" + v if v.lstrip().startswith(("=", "+", "-", "@")) else v for v in row])
    output = BytesIO()
    book.save(output)
    return output.getvalue()
