"""Round-trip and layout coverage for the additional barcode formats."""

import json
from io import BytesIO
from xml.etree import ElementTree

import pytest
import zxingcpp
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader
from reportlab.lib.units import mm

from qrcode_web.app import create_app


@pytest.mark.parametrize(
    ("symbol_type", "barcode_format", "quiet_zone"),
    [
        ("data_matrix", zxingcpp.BarcodeFormat.DataMatrix, 1),
        ("pdf417", zxingcpp.BarcodeFormat.PDF417, 2),
        ("aztec", zxingcpp.BarcodeFormat.Aztec, 1),
    ],
)
def test_barcode_preview_and_exports(
    monkeypatch: pytest.MonkeyPatch,
    symbol_type: str,
    barcode_format: zxingcpp.BarcodeFormat,
    quiet_zone: int,
) -> None:
    """Preserve payloads, quiet zones, rectangular geometry, and token binding."""
    monkeypatch.setenv("QR_RENDER_TOKEN_SECRET", "a" * 32)
    content = "Inventory café 世界"
    state = {
        "symbol_type": symbol_type,
        "payload_type": "text",
        "payload": {"text": content},
        "digital_scale": "compact",
    }
    native_height, native_width = (
        zxingcpp.create_barcode(content, barcode_format)
        .to_image(add_quiet_zones=False)
        .shape
    )
    width = native_width + 2 * quiet_zone
    height = native_height + 2 * quiet_zone
    if symbol_type == "pdf417":
        assert native_height % 3 == 0 and native_width > native_height

    with TestClient(create_app()) as client:
        for output in ("png", "jpg", "svg", "pdf"):
            form = {"request": json.dumps(dict(state, output_format=output))}
            preview = client.post("/api/preview", data=form)
            assert preview.status_code == 200, preview.text
            token = preview.headers["X-Render-Token"]
            with Image.open(BytesIO(preview.content)) as image:
                assert image.size == (width * 8, height * 8)
                bounds = image.convert("L").point(lambda value: 255 - value).getbbox()
                assert bounds == (
                    quiet_zone * 8,
                    quiet_zone * 8,
                    (width - quiet_zone) * 8,
                    (height - quiet_zone) * 8,
                )
                result = zxingcpp.read_barcode(image)
                assert result is not None
                assert (result.format, result.text) == (barcode_format, content)

            download = client.post("/api/download", data=dict(form, render_token=token))
            assert download.status_code == 200
            prefix = symbol_type.replace("_", "-")
            assert f"{prefix}-text.{output}" in download.headers["Content-Disposition"]
            if output in {"png", "jpg"}:
                with Image.open(BytesIO(download.content)) as image:
                    assert image.size == (width * 8, height * 8)
                    result = zxingcpp.read_barcode(image)
                    assert result is not None
                    assert (result.format, result.text) == (barcode_format, content)
            elif output == "svg":
                root = ElementTree.fromstring(download.content)
                assert root.get("viewBox") == f"0 0 {width} {height}"
            else:
                page = PdfReader(BytesIO(download.content)).pages[0]
                stream = page.get_contents()
                assert stream is not None
                rectangles = [args for args, op in stream.operations if op == b"re"]
                step = 100 * mm / max(width, height)
                assert list(map(float, rectangles[0][2:])) == pytest.approx(
                    [width * step, height * step]
                )
                assert list(map(float, rectangles[1][2:])) == pytest.approx(
                    [step, step]
                )

        other = "aztec" if symbol_type == "pdf417" else "pdf417"
        changed = client.post(
            "/api/download",
            data={
                "request": json.dumps(
                    dict(state, symbol_type=other, output_format="pdf")
                ),
                "render_token": token,
            },
        )
        assert changed.status_code == 409


@pytest.mark.parametrize(
    ("settings", "path"),
    [
        ({"payload_type": "vcard"}, "payload_type"),
        ({"error_correction": "H"}, "error_correction"),
        ({"module_style": "dot"}, "module_style"),
        ({"visual": {"border_type": "solid"}}, "visual"),
        ({"visual": {"transparent": True}}, "visual"),
        ({"payload": {"url": "https://example.com/" + "x" * 1000}}, "payload"),
        ({"output_format": "pdf", "pdf": {"symbol_size_mm": 50}}, "pdf.symbol_size_mm"),
    ],
)
def test_pdf417_rejects_unsupported_settings(
    monkeypatch: pytest.MonkeyPatch, settings: dict[str, object], path: str
) -> None:
    """Reject QR-specific and undersized print options before issuing a token."""
    monkeypatch.setenv("QR_RENDER_TOKEN_SECRET", "a" * 32)
    state = {
        "symbol_type": "pdf417",
        "payload_type": "url",
        "payload": {"url": "example.com"},
        **settings,
    }
    with TestClient(create_app()) as client:
        response = client.post("/api/preview", data={"request": json.dumps(state)})
    assert response.status_code == 422
    assert response.json()["issues"][0]["path"] == path
    assert "X-Render-Token" not in response.headers
