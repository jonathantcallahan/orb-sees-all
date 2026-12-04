"""
Makes Gaia's model (src/assets/earth.glb) from an Earth glTF binary: the same mesh, with its color
map scaled to 2048 pixels wide as a JPEG and its normal map to 1024 as a PNG. The orb only ever
shows the Earth about 300 pixels across, so the full-size maps would only cost memory.

Given a night map too (NASA Earth Observatory's Black Marble 2016, the 3600x1800 color map: a
longitude-latitude map, north up, from 180 west), it makes her city lights (src/assets/earth-lights.jpg)
from it, 2048 pixels wide.

    python3 scripts/earth-orb.py Earth_1_12756.glb src/assets/earth.glb [BlackMarble_2016_01deg.jpg src/assets/earth-lights.jpg]

Uses only the standard library and macOS's sips.
"""
import json
import os
import struct
import subprocess
import sys
import tempfile

# The width each map is scaled to, and what it's saved as, by its material slot.
SIZES = {"baseColorTexture": (2048, "jpeg"), "normalTexture": (1024, "png")}


def read_glb(path):
    data = open(path, "rb").read()
    magic, _, _ = struct.unpack("<4sII", data[:12])
    assert magic == b"glTF", "not a glTF binary"
    json_len, _ = struct.unpack("<II", data[12:20])
    gltf = json.loads(data[20 : 20 + json_len])
    bin_len, _ = struct.unpack("<II", data[20 + json_len : 28 + json_len])
    return gltf, data[28 + json_len : 28 + json_len + bin_len]


def image_slots(gltf):
    """Which material slot each image fills: {image index: slot name}."""
    slots = {}
    for material in gltf.get("materials", []):
        for slot in ("normalTexture",):
            if slot in material:
                slots[gltf["textures"][material[slot]["index"]]["source"]] = slot
        pbr = material.get("pbrMetallicRoughness", {})
        if "baseColorTexture" in pbr:
            slots[gltf["textures"][pbr["baseColorTexture"]["index"]]["source"]] = "baseColorTexture"
    return slots


def shrink(raw, width, fmt, tmp, name):
    src = os.path.join(tmp, name + ".src")
    out = os.path.join(tmp, name + "." + fmt)
    open(src, "wb").write(raw)
    options = ["--setProperty", "formatOptions", "88"] if fmt == "jpeg" else []
    subprocess.run(["sips", "--resampleWidth", str(width), "-s", "format", fmt, *options, src, "--out", out], check=True, capture_output=True)
    return open(out, "rb").read()


def main(source, target):
    gltf, blob = read_glb(source)
    views = gltf["bufferViews"]
    slots = image_slots(gltf)
    replaced = {}
    with tempfile.TemporaryDirectory() as tmp:
        for i, image in enumerate(gltf["images"]):
            view = views[image["bufferView"]]
            raw = blob[view.get("byteOffset", 0) : view.get("byteOffset", 0) + view["byteLength"]]
            width, fmt = SIZES[slots[i]]
            replaced[image["bufferView"]] = shrink(raw, width, fmt, tmp, f"image{i}")
            image["mimeType"] = "image/" + fmt
            image["name"] = slots[i]
    # The buffer again, each view 4-byte aligned, the images' views holding their new bytes.
    out = bytearray()
    for i, view in enumerate(views):
        start = view.get("byteOffset", 0)
        chunk = replaced.get(i, blob[start : start + view["byteLength"]])
        out += b"\0" * (-len(out) % 4)
        view["byteOffset"] = len(out)
        view["byteLength"] = len(chunk)
        out += chunk
    out += b"\0" * (-len(out) % 4)
    gltf["buffers"] = [{"byteLength": len(out)}]
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    length = 12 + 8 + len(text) + 8 + len(out)
    with open(target, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, length))
        f.write(struct.pack("<II", len(text), 0x4E4F534A))
        f.write(text)
        f.write(struct.pack("<II", len(out), 0x004E4942))
        f.write(out)
    print(f"{target}: {length / 1e6:.2f} MB")


def lights(source, target):
    subprocess.run(["sips", "--resampleWidth", "2048", "-s", "format", "jpeg", "--setProperty", "formatOptions", "90", source, "--out", target], check=True, capture_output=True)
    print(f"{target}: {os.path.getsize(target) / 1e6:.2f} MB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
    if len(sys.argv) > 4:
        lights(sys.argv[3], sys.argv[4])
