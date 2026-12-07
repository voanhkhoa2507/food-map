"""Extract and normalize junction-split road segments from an OSM PBF file."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import time
import unicodedata
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any

import osmium

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT_DIR = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT_DIR / "data" / "raw"
PROCESSED_ROOT = ROOT_DIR / "data" / "processed"

UUID_NAMESPACE = uuid.UUID("7f3b5c42-1d8a-4e20-9a12-6f4a8b0c9d11")

MAIN_HIGHWAY_CLASSES = {
    "trunk",
    "trunk_link",
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "unclassified",
    "residential",
    "living_street",
    "pedestrian",
}

DUAL_CARRIAGEWAY_CLASSES = {"trunk", "primary", "secondary", "tertiary"}

FOOD_AMENITIES = {
    "restaurant",
    "cafe",
    "fast_food",
    "bar",
    "pub",
    "food_court",
    "ice_cream",
}

TOURISM_TYPES = {
    "attraction",
    "museum",
    "viewpoint",
    "gallery",
    "artwork",
    "theme_park",
}

EARTH_RADIUS_M = 6_371_000.0
PREFIX_STRIP_RE = re.compile(r"^(?:đường|phố)\s+", re.IGNORECASE)
WHITESPACE_RE = re.compile(r"\s+")


def normalize_vietnamese(text: str) -> str:
    """Lowercase and strip Vietnamese diacritics for accent-insensitive matching."""
    if not text:
        return ""
    cleaned = WHITESPACE_RE.sub(" ", text.strip()).lower()
    cleaned = cleaned.replace("đ", "d")
    decomposed = unicodedata.normalize("NFKD", cleaned)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return stripped


def canonicalize_street_name(raw_name: str) -> tuple[str, str, str]:
    """Return (display_name, canonical_name, normalized_name)."""
    display = WHITESPACE_RE.sub(" ", raw_name.strip()) if raw_name else ""
    if not display:
        return "", "", ""
    canonical = PREFIX_STRIP_RE.sub("", display).strip()
    if not canonical:
        canonical = display
    normalized = normalize_vietnamese(canonical)
    return display, canonical, normalized


def make_street_id(city_id: str, normalized_name: str) -> str:
    return str(uuid.uuid5(UUID_NAMESPACE, f"{city_id}:street:{normalized_name}"))


def make_segment_id(
    city_id: str, way_id: int, start_node: int, end_node: int
) -> str:
    return str(
        uuid.uuid5(
            UUID_NAMESPACE, f"{city_id}:osm:{way_id}:{start_node}:{end_node}"
        )
    )


def haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def polyline_length_m(coords: list[list[float]]) -> float:
    total = 0.0
    for i in range(len(coords) - 1):
        total += haversine_m(
            coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]
        )
    return round(total, 2)


def compute_geom_hash(coords: list[list[float]]) -> str:
    rounded = [[round(pt[0], 6), round(pt[1], 6)] for pt in coords]
    payload = json.dumps(rounded, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def point_in_bbox(lon: float, lat: float, bbox: list[float]) -> bool:
    return bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]


class Pass1Collector(osmium.SimpleHandler):
    """Pass 1: collect nodes within buffered bbox and audit POIs within core bbox."""

    def __init__(self, core_bbox: list[float], buffer_deg: float = 0.01) -> None:
        super().__init__()
        self.core_bbox = core_bbox
        self.buf_bbox = [
            core_bbox[0] - buffer_deg,
            core_bbox[1] - buffer_deg,
            core_bbox[2] + buffer_deg,
            core_bbox[3] + buffer_deg,
        ]
        self.nodes: dict[int, tuple[float, float]] = {}
        self.poi_stats: dict[str, Any] = {
            "total": 0,
            "with_name": 0,
            "with_addr_street": 0,
            "with_addr_housenumber": 0,
            "with_opening_hours": 0,
            "by_type": defaultdict(int),
        }

    def _record_poi(self, tags: osmium.osm.TagList, lon: float, lat: float) -> None:
        if not point_in_bbox(lon, lat, self.core_bbox):
            return
        amenity = tags.get("amenity")
        tourism = tags.get("tourism")
        poi_type = None
        if amenity in FOOD_AMENITIES:
            poi_type = f"amenity:{amenity}"
        elif tourism in TOURISM_TYPES:
            poi_type = f"tourism:{tourism}"
        if not poi_type:
            return

        self.poi_stats["total"] += 1
        self.poi_stats["by_type"][poi_type] += 1
        if tags.get("name"):
            self.poi_stats["with_name"] += 1
        if tags.get("addr:street"):
            self.poi_stats["with_addr_street"] += 1
        if tags.get("addr:housenumber"):
            self.poi_stats["with_addr_housenumber"] += 1
        if tags.get("opening_hours"):
            self.poi_stats["with_opening_hours"] += 1

    def node(self, n: osmium.osm.Node) -> None:
        if not n.location.valid():
            return
        lon = n.location.lon
        lat = n.location.lat
        if point_in_bbox(lon, lat, self.buf_bbox):
            self.nodes[n.id] = (round(lon, 7), round(lat, 7))
            self._record_poi(n.tags, lon, lat)


class Pass2WayCollector(osmium.SimpleHandler):
    """Pass 2: collect highway ways touching buffered bbox and count way-based POIs."""

    def __init__(
        self,
        nodes: dict[int, tuple[float, float]],
        core_bbox: list[float],
        poi_stats: dict[str, Any],
    ) -> None:
        super().__init__()
        self.nodes = nodes
        self.core_bbox = core_bbox
        self.poi_stats = poi_stats
        self.raw_highway_counts: dict[str, int] = defaultdict(int)
        self.raw_highway_named_counts: dict[str, int] = defaultdict(int)
        self.interactive_ways: list[dict[str, Any]] = []
        self.excluded_ways: list[dict[str, Any]] = []

    def _maybe_record_way_poi(
        self, w: osmium.osm.Way, coords: list[tuple[float, float]]
    ) -> None:
        if not coords:
            return
        amenity = w.tags.get("amenity")
        tourism = w.tags.get("tourism")
        poi_type = None
        if amenity in FOOD_AMENITIES:
            poi_type = f"amenity:{amenity}"
        elif tourism in TOURISM_TYPES:
            poi_type = f"tourism:{tourism}"
        if not poi_type:
            return

        avg_lon = sum(c[0] for c in coords) / len(coords)
        avg_lat = sum(c[1] for c in coords) / len(coords)
        if not point_in_bbox(avg_lon, avg_lat, self.core_bbox):
            return

        self.poi_stats["total"] += 1
        self.poi_stats["by_type"][poi_type] += 1
        if w.tags.get("name"):
            self.poi_stats["with_name"] += 1
        if w.tags.get("addr:street"):
            self.poi_stats["with_addr_street"] += 1
        if w.tags.get("addr:housenumber"):
            self.poi_stats["with_addr_housenumber"] += 1
        if w.tags.get("opening_hours"):
            self.poi_stats["with_opening_hours"] += 1

    def way(self, w: osmium.osm.Way) -> None:
        node_refs = [nd.ref for nd in w.nodes if nd.ref in self.nodes]
        if not node_refs:
            return

        # Record way-based POIs (buildings tagged as restaurant/museum)
        if w.tags.get("amenity") or w.tags.get("tourism"):
            self._maybe_record_way_poi(w, [self.nodes[nid] for nid in node_refs])

        hw = w.tags.get("highway")
        if not hw:
            return
        if w.tags.get("area") == "yes":
            return
        if len(node_refs) < 2:
            return

        # Require all nodes of the way to exist in self.nodes and at least one inside core_bbox
        full_refs = [nd.ref for nd in w.nodes]
        if any(nid not in self.nodes for nid in full_refs):
            return
        if not any(
            point_in_bbox(self.nodes[nid][0], self.nodes[nid][1], self.core_bbox)
            for nid in full_refs
        ):
            return

        name = w.tags.get("name", "").strip()
        self.raw_highway_counts[hw] += 1
        if name:
            self.raw_highway_named_counts[hw] += 1

        service_sub = w.tags.get("service", "")
        keep = False
        if hw in MAIN_HIGHWAY_CLASSES:
            keep = True
        elif hw == "service":
            if name or service_sub == "alley":
                keep = True

        way_record = {
            "way_id": w.id,
            "highway": hw,
            "service_subtype": service_sub,
            "name": name,
            "oneway": w.tags.get("oneway", ""),
            "layer": w.tags.get("layer", "0"),
            "bridge": w.tags.get("bridge", ""),
            "nodes": full_refs,
        }
        if keep:
            self.interactive_ways.append(way_record)
        else:
            self.excluded_ways.append(way_record)


def to_local_xy(
    lon: float, lat: float, ref_lon: float, ref_lat: float
) -> tuple[float, float]:
    cos_lat = math.cos(math.radians(ref_lat))
    x = math.radians(lon - ref_lon) * EARTH_RADIUS_M * cos_lat
    y = math.radians(lat - ref_lat) * EARTH_RADIUS_M
    return x, y


def group_dual_carriageways(segments: list[dict[str, Any]]) -> int:
    """Detect parallel oneway segments with same normalized street name and assign segment_group_id."""
    buckets: dict[str, list[int]] = defaultdict(list)
    for idx, seg in enumerate(segments):
        props = seg["properties"]
        if (
            props["normalized_name"]
            and props["highway_class"] in DUAL_CARRIAGEWAY_CLASSES
            and props["oneway"] in ("yes", "1", "-1")
            and props["length_m"] >= 15.0
        ):
            buckets[props["normalized_name"]].append(idx)

    parent = list(range(len(segments)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for _norm_name, idxs in buckets.items():
        if len(idxs) < 2:
            continue
        for i_pos in range(len(idxs)):
            idx_a = idxs[i_pos]
            coords_a = segments[idx_a]["geometry"]["coordinates"]
            len_a = segments[idx_a]["properties"]["length_m"]
            a0, a1 = coords_a[0], coords_a[-1]
            mid_a = coords_a[len(coords_a) // 2]

            for j_pos in range(i_pos + 1, len(idxs)):
                idx_b = idxs[j_pos]
                coords_b = segments[idx_b]["geometry"]["coordinates"]
                len_b = segments[idx_b]["properties"]["length_m"]
                b0, b1 = coords_b[0], coords_b[-1]
                mid_b = coords_b[len(coords_b) // 2]

                # Quick bounding filter (< ~500m between midpoints)
                if (
                    abs(mid_a[0] - mid_b[0]) > 0.006
                    or abs(mid_a[1] - mid_b[1]) > 0.006
                ):
                    continue

                # Make A the longer segment, B the shorter segment
                if len_b > len_a:
                    la0, la1, l_len = b0, b1, len_b
                    sb0, sb1, s_mid, s_len = a0, a1, mid_a, len_a
                else:
                    la0, la1, l_len = a0, a1, len_a
                    sb0, sb1, s_mid, s_len = b0, b1, mid_b, len_b

                ref_lon, ref_lat = la0[0], la0[1]
                ax0, ay0 = 0.0, 0.0
                ax1, ay1 = to_local_xy(la1[0], la1[1], ref_lon, ref_lat)
                dx, dy = ax1 - ax0, ay1 - ay0
                norm_vec = math.hypot(dx, dy)
                if norm_vec < 10.0:
                    continue
                ux, uy = dx / norm_vec, dy / norm_vec

                bx0, by0 = to_local_xy(sb0[0], sb0[1], ref_lon, ref_lat)
                bx1, by1 = to_local_xy(sb1[0], sb1[1], ref_lon, ref_lat)
                bdx, bdy = bx1 - bx0, by1 - by0
                b_vec = math.hypot(bdx, bdy)
                if b_vec < 10.0:
                    continue

                # 1. Angle check mod 180 deg (< 25 deg)
                dot = abs((ux * (bdx / b_vec)) + (uy * (bdy / b_vec)))
                dot = min(1.0, max(-1.0, dot))
                angle_deg = math.degrees(math.acos(dot))
                if angle_deg >= 25.0:
                    continue

                # 2. Perpendicular distance from shorter midpoint to longer line (< 40 m)
                mx, my = to_local_xy(s_mid[0], s_mid[1], ref_lon, ref_lat)
                perp_dist = abs(ux * my - uy * mx)
                if perp_dist >= 40.0 or perp_dist < 2.5:
                    continue

                # 3. Longitudinal overlap >= 35% of shorter segment
                proj_b0 = ux * bx0 + uy * by0
                proj_b1 = ux * bx1 + uy * by1
                b_min, b_max = min(proj_b0, proj_b1), max(proj_b0, proj_b1)
                overlap = min(norm_vec, b_max) - max(0.0, b_min)
                shorter_span = max(1.0, min(b_max - b_min, s_len))
                if overlap / shorter_span >= 0.35:
                    union(idx_a, idx_b)

    groups: dict[int, list[int]] = defaultdict(list)
    for idx in range(len(segments)):
        groups[find(idx)].append(idx)

    group_count = 0
    for _root, members in groups.items():
        if len(members) >= 2:
            group_count += 1
            member_ids = sorted(segments[m]["id"] for m in members)
            group_uuid = str(
                uuid.uuid5(UUID_NAMESPACE, "group:" + "|".join(member_ids))
            )
            for m in members:
                segments[m]["properties"]["segment_group_id"] = group_uuid
    return group_count


def extract_city(city_cfg_path: Path) -> None:
    t0 = time.time()
    with open(city_cfg_path, "r", encoding="utf-8") as fh:
        city_cfg = json.load(fh)

    city_id: str = city_cfg["id"]
    bbox: list[float] = city_cfg["bbox"]
    pbf_path = RAW_DIR / city_cfg["pbf_filename"]
    if not pbf_path.exists():
        raise FileNotFoundError(
            f"Missing PBF file: {pbf_path}. Run download_osm.py first."
        )

    out_dir = PROCESSED_ROOT / city_id
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"[1/4] Pass 1 scanning nodes & POIs in {pbf_path.name} for {city_id}...")
    pass1 = Pass1Collector(core_bbox=bbox, buffer_deg=0.01)
    pass1.apply_file(str(pbf_path), locations=True)
    print(f"      Collected {len(pass1.nodes):,} nodes inside buffered bbox.")

    print("[2/4] Pass 2 collecting highway ways...")
    pass2 = Pass2WayCollector(
        nodes=pass1.nodes, core_bbox=bbox, poi_stats=pass1.poi_stats
    )
    pass2.apply_file(str(pbf_path), locations=False)
    print(
        f"      Raw highway ways touching core bbox: {sum(pass2.raw_highway_counts.values()):,}"
    )
    print(
        f"      Interactive ways kept: {len(pass2.interactive_ways):,} | Excluded: {len(pass2.excluded_ways):,}"
    )

    print("[3/4] Splitting ways at main street intersections...")
    main_node_ways: dict[int, set[int]] = defaultdict(set)
    for w in pass2.interactive_ways:
        if w["highway"] in MAIN_HIGHWAY_CLASSES:
            for nid in w["nodes"]:
                main_node_ways[nid].add(w["way_id"])

    streets_map: dict[str, dict[str, Any]] = {}
    features: list[dict[str, Any]] = []

    for w in pass2.interactive_ways:
        nds = w["nodes"]
        split_indices = [0]
        for i in range(1, len(nds) - 1):
            if len(main_node_ways[nds[i]]) >= 2:
                split_indices.append(i)
        split_indices.append(len(nds) - 1)

        display_name, canonical_name, norm_name = canonicalize_street_name(
            w["name"]
        )
        street_id = make_street_id(city_id, norm_name) if norm_name else None

        if street_id:
            if street_id not in streets_map:
                streets_map[street_id] = {
                    "id": street_id,
                    "city_id": city_id,
                    "name": canonical_name,
                    "display_variants": [display_name],
                    "normalized_name": norm_name,
                    "segment_count": 0,
                    "total_length_m": 0.0,
                }
            elif display_name not in streets_map[street_id]["display_variants"]:
                streets_map[street_id]["display_variants"].append(display_name)

        for k in range(len(split_indices) - 1):
            i0 = split_indices[k]
            i1 = split_indices[k + 1]
            sub_nodes = nds[i0 : i1 + 1]
            if len(sub_nodes) < 2:
                continue

            coords = [
                [pass1.nodes[nid][0], pass1.nodes[nid][1]] for nid in sub_nodes
            ]
            # Keep segment only if at least one point is inside core bbox
            if not any(point_in_bbox(c[0], c[1], bbox) for c in coords):
                continue

            length_m = polyline_length_m(coords)
            if length_m <= 0.0:
                continue

            start_node = sub_nodes[0]
            end_node = sub_nodes[-1]
            seg_id = make_segment_id(city_id, w["way_id"], start_node, end_node)
            lons = [c[0] for c in coords]
            lats = [c[1] for c in coords]

            feat = {
                "type": "Feature",
                "id": seg_id,
                "geometry": {
                    "type": "LineString",
                    "coordinates": coords,
                },
                "properties": {
                    "id": seg_id,
                    "city_id": city_id,
                    "street_id": street_id,
                    "segment_group_id": None,
                    "street_name": canonical_name if canonical_name else None,
                    "raw_osm_name": display_name if display_name else None,
                    "normalized_name": norm_name,
                    "highway_class": w["highway"],
                    "service_subtype": w["service_subtype"] or None,
                    "oneway": w["oneway"] or None,
                    "bridge": w["bridge"] or None,
                    "layer": w["layer"],
                    "length_m": length_m,
                    "min_lng": min(lons),
                    "min_lat": min(lats),
                    "max_lng": max(lons),
                    "max_lat": max(lats),
                    "source": "osm",
                    "source_way_id": w["way_id"],
                    "source_start_node": start_node,
                    "source_end_node": end_node,
                    "geom_hash": compute_geom_hash(coords),
                    "status": "active",
                },
            }
            features.append(feat)
            if street_id:
                streets_map[street_id]["segment_count"] += 1
                streets_map[street_id]["total_length_m"] = round(
                    streets_map[street_id]["total_length_m"] + length_m, 2
                )

    print("[4/4] Grouping dual-carriageway parallel segments...")
    dual_groups = group_dual_carriageways(features)
    print(f"      Dual-carriageway groups detected: {dual_groups}")

    geojson_out = {
        "type": "FeatureCollection",
        "metadata": {
            "city_id": city_id,
            "city_name": city_cfg["name"],
            "source": "Geofabrik OpenStreetMap PBF",
            "bbox": bbox,
            "total_segments": len(features),
            "total_streets": len(streets_map),
            "dual_carriageway_groups": dual_groups,
        },
        "features": features,
    }

    seg_path = out_dir / f"{city_id}_road_segments.geojson"
    with open(seg_path, "w", encoding="utf-8") as fh:
        json.dump(geojson_out, fh, ensure_ascii=False)

    streets_list = sorted(
        streets_map.values(), key=lambda s: s["normalized_name"]
    )
    streets_path = out_dir / f"{city_id}_streets.json"
    with open(streets_path, "w", encoding="utf-8") as fh:
        json.dump(streets_list, fh, ensure_ascii=False, indent=2)

    poi_stats = dict(pass2.poi_stats)
    poi_stats["by_type"] = dict(poi_stats["by_type"])
    raw_stats = {
        "city_id": city_id,
        "bbox": bbox,
        "raw_highway_counts": dict(pass2.raw_highway_counts),
        "raw_highway_named_counts": dict(pass2.raw_highway_named_counts),
        "interactive_way_count": len(pass2.interactive_ways),
        "excluded_way_count": len(pass2.excluded_ways),
        "total_segments": len(features),
        "total_streets": len(streets_list),
        "dual_carriageway_groups": dual_groups,
        "poi_stats": poi_stats,
    }
    stats_path = out_dir / f"{city_id}_raw_stats.json"
    with open(stats_path, "w", encoding="utf-8") as fh:
        json.dump(raw_stats, fh, ensure_ascii=False, indent=2)

    elapsed = time.time() - t0
    print(
        f"Done in {elapsed:.1f}s -> {seg_path} ({len(features):,} segments, {len(streets_list):,} streets)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Extract road segments from OSM PBF for a city."
    )
    parser.add_argument("--city", required=True, help="Path to city JSON config.")
    args = parser.parse_args()
    extract_city(Path(args.city))


if __name__ == "__main__":
    main()
