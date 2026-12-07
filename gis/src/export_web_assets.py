"""Export lightweight browser-ready GeoJSON and JSON assets for the web app."""

from __future__ import annotations

import argparse
import gzip
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

GIS_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = GIS_ROOT.parent
PROCESSED_ROOT = GIS_ROOT / "data" / "processed"
WEB_GIS_ROOT = REPO_ROOT / "web" / "public" / "gis"


def round_coords(coords: list[list[float]]) -> list[list[float]]:
    return [[round(pt[0], 6), round(pt[1], 6)] for pt in coords]


def export_city_web_assets(city_cfg_path: Path) -> None:
    with open(city_cfg_path, "r", encoding="utf-8") as fh:
        city_cfg = json.load(fh)

    city_id: str = city_cfg["id"]
    in_dir = PROCESSED_ROOT / city_id
    seg_in_path = in_dir / f"{city_id}_road_segments.geojson"
    streets_in_path = in_dir / f"{city_id}_streets.json"

    with open(seg_in_path, "r", encoding="utf-8") as fh:
        seg_geojson = json.load(fh)
    with open(streets_in_path, "r", encoding="utf-8") as fh:
        streets_raw = json.load(fh)

    out_city_dir = WEB_GIS_ROOT / city_id
    out_city_dir.mkdir(parents=True, exist_ok=True)

    # Track street bounding boxes from actual segments
    street_bboxes: dict[str, list[float]] = {}
    compact_features: list[dict[str, Any]] = []

    for feat in seg_geojson["features"]:
        props = feat["properties"]
        coords = round_coords(feat["geometry"]["coordinates"])
        sid = props.get("street_id")

        compact_props: dict[str, Any] = {
            "id": props["id"],
            "sid": sid,
            "gid": props.get("segment_group_id"),
            "n": props.get("street_name"),
            "nn": props.get("normalized_name") or "",
            "hw": props["highway_class"],
            "len": props["length_m"],
            "ow": props.get("oneway"),
            "br": props.get("bridge"),
        }
        compact_features.append(
            {
                "type": "Feature",
                "id": props["id"],
                "geometry": {
                    "type": "LineString",
                    "coordinates": coords,
                },
                "properties": compact_props,
            }
        )

        if sid:
            min_lng = props["min_lng"]
            min_lat = props["min_lat"]
            max_lng = props["max_lng"]
            max_lat = props["max_lat"]
            if sid not in street_bboxes:
                street_bboxes[sid] = [min_lng, min_lat, max_lng, max_lat]
            else:
                bb = street_bboxes[sid]
                bb[0] = min(bb[0], min_lng)
                bb[1] = min(bb[1], min_lat)
                bb[2] = max(bb[2], max_lng)
                bb[3] = max(bb[3], max_lat)

    compact_geojson = {
        "type": "FeatureCollection",
        "features": compact_features,
    }
    seg_out_path = out_city_dir / "segments.geojson"
    seg_bytes = json.dumps(
        compact_geojson, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    seg_out_path.write_bytes(seg_bytes)
    gz_bytes = gzip.compress(seg_bytes, compresslevel=6)

    compact_streets: list[dict[str, Any]] = []
    for st in streets_raw:
        sid = st["id"]
        bb = street_bboxes.get(sid)
        if not bb:
            continue
        compact_streets.append(
            {
                "id": sid,
                "n": st["name"],
                "nn": st["normalized_name"],
                "cnt": st["segment_count"],
                "len": st["total_length_m"],
                "bbox": [round(x, 6) for x in bb],
            }
        )

    streets_out_path = out_city_dir / "streets.json"
    streets_bytes = json.dumps(
        compact_streets, ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")
    streets_out_path.write_bytes(streets_bytes)

    # Update multi-city manifest web/public/gis/cities.json
    cities_manifest_path = WEB_GIS_ROOT / "cities.json"
    if cities_manifest_path.exists():
        with open(cities_manifest_path, "r", encoding="utf-8") as fh:
            manifest = json.load(fh)
    else:
        manifest = []

    city_entry = {
        "id": city_id,
        "name": city_cfg["name"],
        "center": city_cfg["center"],
        "default_zoom": city_cfg["default_zoom"],
        "bbox": city_cfg["bbox"],
        "segments_count": len(compact_features),
        "streets_count": len(compact_streets),
    }
    manifest = [c for c in manifest if c["id"] != city_id]
    manifest.append(city_entry)
    manifest.sort(key=lambda c: c["id"])

    with open(cities_manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)

    print(
        f"Exported {city_id}: segments.geojson raw={len(seg_bytes)/1024/1024:.2f} MB, "
        f"gzip={len(gz_bytes)/1024/1024:.2f} MB | streets.json={len(streets_bytes)/1024:.1f} KB "
        f"({len(compact_features):,} segments, {len(compact_streets):,} streets)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export web-optimized GIS assets for a city."
    )
    parser.add_argument("--city", required=True, help="Path to city JSON config.")
    args = parser.parse_args()
    export_city_web_assets(Path(args.city))


if __name__ == "__main__":
    main()
