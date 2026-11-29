"""Encode additional two-dimensional barcodes for the shared renderers."""

from dataclasses import dataclass

import zxingcpp
from PIL import Image, ImageOps
from segno.consts import TYPE_DATA_DARK

from qrcode_web.errors import RequestValidationError, ValidationIssue

BARCODE_FORMATS = {
    "data_matrix": zxingcpp.BarcodeFormat.DataMatrix,
    "pdf417": zxingcpp.BarcodeFormat.PDF417,
    "aztec": zxingcpp.BarcodeFormat.Aztec,
}


@dataclass(frozen=True, slots=True)
class Barcode:
    """A rectangular grid including quiet zones and PDF417 row height."""

    rows: list[tuple[int, ...]]


def encode_barcode(content: str, symbol_type: str) -> Barcode:
    """Encode text with the format's native geometry and error correction.

    Parameters
    ----------
    content : str
        Normalized URL or plain text.
    symbol_type : str
        Key in the supported barcode format mapping.

    Returns
    -------
    Barcode
        Grid of light and dark cells at unit scale.

    Raises
    ------
    RequestValidationError
        If the encoder cannot fit the content.
    """
    barcode_format = BARCODE_FORMATS[symbol_type]
    try:
        barcode = zxingcpp.create_barcode(content, barcode_format)
    except (ValueError, RuntimeError) as error:
        raise RequestValidationError(
            [
                ValidationIssue(
                    "payload",
                    "capacity",
                    f"This payload could not be encoded as {barcode_format}.",
                )
            ]
        ) from error
    image = Image.fromarray(barcode.to_image())
    if symbol_type == "aztec":
        image = ImageOps.expand(image, border=1, fill=255)
    pixels = image.tobytes()
    return Barcode(
        [
            tuple(TYPE_DATA_DARK if pixel == 0 else 0 for pixel in row)
            for row in (
                pixels[start : start + image.width]
                for start in range(0, len(pixels), image.width)
            )
        ]
    )
