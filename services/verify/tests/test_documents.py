from fastapi.testclient import TestClient

from spector_verify.app import app

client = TestClient(app)

SCANNED_DETAIL = "This PDF has no text layer. Scanned documents aren't supported yet."


def _upload(name: str, data: bytes, content_type: str):
    return client.post("/v1/documents/text", files={"file": (name, data, content_type)})


def test_pdf_text_extracted(brief_pdf):
    r = _upload("brief.pdf", brief_pdf, "application/pdf")
    assert r.status_code == 200
    body = r.json()
    assert body["kind"] == "pdf"
    assert body["pages"] == 2
    assert "Brown v. Board of Education, 347 U.S. 483 (1954)." in body["text"]
    assert "inherently unequal" in body["text"]


def test_docx_text_extracted(brief_docx):
    r = _upload(
        "brief.docx",
        brief_docx,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert r.status_code == 200
    body = r.json()
    assert body["kind"] == "docx"
    assert body["pages"] is None
    assert "Brown v. Board of Education" in body["text"]
    assert "Table cell text" in body["text"]


def test_txt_text_extracted():
    r = _upload("brief.txt", "Plain “text” brief.".encode(), "text/plain")
    assert r.status_code == 200
    assert r.json() == {"text": "Plain “text” brief.", "pages": None, "kind": "txt"}


def test_scanned_pdf_is_422_with_message(scanned_pdf):
    r = _upload("scan.pdf", scanned_pdf, "application/pdf")
    assert r.status_code == 422
    assert r.json() == {"detail": SCANNED_DETAIL}


def test_unsupported_type_is_415():
    r = _upload("brief.png", b"\x89PNG\r\n", "image/png")
    assert r.status_code == 415


def test_corrupt_pdf_is_422_not_500():
    r = _upload("brief.pdf", b"not a pdf at all", "application/pdf")
    assert r.status_code == 422


def test_corrupt_docx_is_422_not_500():
    r = _upload("brief.docx", b"not a zip", "application/octet-stream")
    assert r.status_code == 422


def test_over_4mb_is_413():
    r = _upload("big.txt", b"a" * (4 * 1024 * 1024 + 1), "text/plain")
    assert r.status_code == 413


def test_exactly_4mb_is_accepted():
    r = _upload("ok.txt", b"a" * (4 * 1024 * 1024), "text/plain")
    assert r.status_code == 200


def test_internal_key_is_enforced(monkeypatch):
    monkeypatch.setenv("SPECTOR_VERIFY_KEY", "s3cret")
    r = _upload("brief.txt", b"hello", "text/plain")
    assert r.status_code == 401
