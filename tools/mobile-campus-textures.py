"""Repack the large J01 texture block for phones without changing its geometry."""
import hashlib
import json
import struct
import subprocess
from pathlib import Path


BLOCKS = Path(__file__).resolve().parents[1] / "models" / "campus-blocks"


def resize_texture(data, image_format):
    return subprocess.run(
        ["magick", "-", "-resize", "512x512>", "-strip", "-quality", "82", f"{image_format}:-"],
        input=data, stdout=subprocess.PIPE, check=True,
    ).stdout


def aligned(data, pad=b"\0"):
    return data + pad * (-len(data) % 4)


def repack(source):
    with source.open("rb") as file:
        magic, version, _ = struct.unpack("<4sII", file.read(12))
        assert (magic, version) == (b"glTF", 2)
        length, kind = struct.unpack("<I4s", file.read(8))
        assert kind == b"JSON"
        model = json.loads(file.read(length))
        length, kind = struct.unpack("<I4s", file.read(8))
        assert kind == b"BIN\0"
        binary = file.read(length)
    formats = {
        image["bufferView"]: {"image/png": "png", "image/jpeg": "jpeg"}[image["mimeType"]]
        for image in model["images"] if "bufferView" in image
    }
    assert len(model["buffers"]) == 1
    output = bytearray()
    for index, view in enumerate(model["bufferViews"]):
        start = view.get("byteOffset", 0)
        data = binary[start : start + view["byteLength"]]
        if index in formats:
            data = resize_texture(data, formats[index])
        view["byteOffset"] = len(output)
        view["byteLength"] = len(data)
        output.extend(aligned(data))
    model["buffers"][0]["byteLength"] = len(output)
    raw = aligned(json.dumps(model, ensure_ascii=False, separators=(",", ":")).encode(), b" ")
    return (
        struct.pack("<4sII", b"glTF", 2, 28 + len(raw) + len(output))
        + struct.pack("<I4s", len(raw), b"JSON") + raw
        + struct.pack("<I4s", len(output), b"BIN\0") + output
    )


if __name__ == "__main__":
    block = repack(BLOCKS / "block-17.glb")
    (BLOCKS / "block-17-mobile.glb").write_bytes(block)
    exterior = BLOCKS / "textures/003f542483893aa373e2.jpg"
    exterior.with_stem(f"{exterior.stem}-mobile").write_bytes(resize_texture(exterior.read_bytes(), "jpeg"))
    print(f"block-17-mobile.glb: {len(block)} bytes, revision {hashlib.sha256(block).hexdigest()[:16]}")
