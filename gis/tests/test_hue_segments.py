"""Automated GIS quality tests for extracted Huế road segments."""

from __future__ import annotations

import json
import math
import statistics
import sys
import unittest
from pathlib import Path

from shapely.geometry import LineString, box

GIS_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(GIS_ROOT / "src"))

from extract_segments import (  # noqa: E402
    canonicalize_street_name,
    make_segment_id,
    make_street_id,
)

CITY_CFG_PATH = GIS_ROOT / "cities" / "hue.json"
SEGMENTS_PATH = GIS_ROOT / "data" / "processed" / "hue" / "hue_road_segments.geojson"
STREETS_PATH = GIS_ROOT / "data" / "processed" / "hue" / "hue_streets.json"


class TestHueSegments(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with open(CITY_CFG_PATH, "r", encoding="utf-8") as fh:
            cls.city_cfg = json.load(fh)
        with open(SEGMENTS_PATH, "r", encoding="utf-8") as fh:
            cls.geojson = json.load(fh)
        with open(STREETS_PATH, "r", encoding="utf-8") as fh:
            cls.streets = json.load(fh)
        cls.features = cls.geojson["features"]

    def test_valid_feature_collection(self) -> None:
        self.assertEqual(self.geojson["type"], "FeatureCollection")
        self.assertGreater(len(self.features), 1000)

        bbox = self.city_cfg["bbox"]
        buf = 0.015
        min_lon, min_lat, max_lon, max_lat = (
            bbox[0] - buf,
            bbox[1] - buf,
            bbox[2] + buf,
            bbox[3] + buf,
        )

        seen_ids: set[str] = set()
        for feat in self.features:
            self.assertEqual(feat["type"], "Feature")
            geom = feat["geometry"]
            props = feat["properties"]

            self.assertEqual(geom["type"], "LineString")
            coords = geom["coordinates"]
            self.assertGreaterEqual(len(coords), 2)

            for lon, lat in coords:
                self.assertFalse(math.isnan(lon) or math.isnan(lat))
                self.assertGreaterEqual(lon, min_lon)
                self.assertLessEqual(lon, max_lon)
                self.assertGreaterEqual(lat, min_lat)
                self.assertLessEqual(lat, max_lat)

            seg_id = props["id"]
            self.assertEqual(feat["id"], seg_id)
            self.assertNotIn(seg_id, seen_ids, f"Duplicate segment id: {seg_id}")
            seen_ids.add(seg_id)

            self.assertGreater(props["length_m"], 0.0)
            self.assertEqual(len(props["geom_hash"]), 64)
            self.assertGreater(props["source_way_id"], 0)
            self.assertNotIn(
                props["highway_class"],
                {"footway", "path", "steps", "cycleway", "track"},
            )

    def test_key_streets_and_median_length(self) -> None:
        required_norms = [
            "le loi",
            "hung vuong",
            "nguyen hue",
            "dinh tien hoang",
            "tran hung dao",
            "pham ngu lao",
        ]
        by_norm: dict[str, list[dict]] = {k: [] for k in required_norms}
        for feat in self.features:
            norm = feat["properties"]["normalized_name"]
            if norm in by_norm:
                by_norm[norm].append(feat)

        for name, items in by_norm.items():
            self.assertGreater(len(items), 0, f"Missing key street: {name}")
            med = statistics.median(i["properties"]["length_m"] for i in items)
            self.assertGreaterEqual(
                med, 30.0, f"Median segment length too short for {name}: {med}"
            )
            self.assertLessEqual(
                med, 500.0, f"Median segment length too long for {name}: {med}"
            )

    def test_dual_carriageway_grouping(self) -> None:
        grouped = [
            f
            for f in self.features
            if f["properties"]["segment_group_id"] is not None
        ]
        self.assertGreater(
            len(grouped), 0, "Expected dual-carriageway groups in central Huế"
        )
        # Ensure dual groups exist on major boulevards
        grouped_names = {f["properties"]["normalized_name"] for f in grouped}
        self.assertTrue(
            any(n in grouped_names for n in ("le loi", "hung vuong", "ha noi")),
            f"Expected dual groups on major avenues, got: {sorted(grouped_names)}",
        )

    def test_all_five_audit_zones_covered(self) -> None:
        seg_lines = [LineString(f["geometry"]["coordinates"]) for f in self.features]
        for zone in self.city_cfg["audit_zones"]:
            z_boxes = [box(*b) for b in zone["bboxes"]]
            count = sum(
                1 for line in seg_lines if any(line.intersects(zb) for zb in z_boxes)
            )
            self.assertGreater(
                count, 0, f"Audit zone {zone['id']} has no segments"
            )

    def test_deterministic_ids_and_normalization(self) -> None:
        d1, c1, n1 = canonicalize_street_name("Đường Lê Lợi")
        d2, c2, n2 = canonicalize_street_name("Lê Lợi")
        self.assertEqual((d1, c1, n1), ("Đường Lê Lợi", "Lê Lợi", "le loi"))
        self.assertEqual((d2, c2, n2), ("Lê Lợi", "Lê Lợi", "le loi"))
        self.assertEqual(make_street_id("hue", n1), make_street_id("hue", n2))

        # Keep Kiệt prefix distinct from main street
        _, c_kiet, n_kiet = canonicalize_street_name("Kiệt 42 Nguyễn Công Trứ")
        self.assertEqual(c_kiet, "Kiệt 42 Nguyễn Công Trứ")
        self.assertEqual(n_kiet, "kiet 42 nguyen cong tru")

        sample = self.features[0]["properties"]
        expected_id = make_segment_id(
            "hue",
            sample["source_way_id"],
            sample["source_start_node"],
            sample["source_end_node"],
        )
        self.assertEqual(sample["id"], expected_id)


if __name__ == "__main__":
    unittest.main()
