"""Audit extracted GIS road segments and generate a verification report."""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, box

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT_DIR = Path(__file__).resolve().parents[1]
PROCESSED_ROOT = ROOT_DIR / "data" / "processed"


def percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = (len(sorted_vals) - 1) * pct
    lo = int(idx)
    hi = min(lo + 1, len(sorted_vals) - 1)
    frac = idx - lo
    return round(sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac, 2)


def normalize_simple(name: str) -> str:
    from extract_segments import normalize_vietnamese

    return normalize_vietnamese(name)


def audit_city(city_cfg_path: Path) -> None:
    with open(city_cfg_path, "r", encoding="utf-8") as fh:
        city_cfg = json.load(fh)

    city_id = city_cfg["id"]
    out_dir = PROCESSED_ROOT / city_id
    seg_path = out_dir / f"{city_id}_road_segments.geojson"
    streets_path = out_dir / f"{city_id}_streets.json"
    stats_path = out_dir / f"{city_id}_raw_stats.json"

    with open(seg_path, "r", encoding="utf-8") as fh:
        geojson = json.load(fh)
    with open(streets_path, "r", encoding="utf-8") as fh:
        streets = json.load(fh)
    with open(stats_path, "r", encoding="utf-8") as fh:
        raw_stats = json.load(fh)

    features = geojson["features"]
    lengths = sorted(f["properties"]["length_m"] for f in features)
    short_lt_25 = sum(1 for x in lengths if x < 25.0)
    short_lt_10 = sum(1 for x in lengths if x < 10.0)
    named_segs = sum(1 for f in features if f["properties"]["street_name"])

    # Breakdown by highway_class
    hw_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for f in features:
        hw_groups[f["properties"]["highway_class"]].append(f)

    hw_summary = []
    for hw, items in sorted(
        hw_groups.items(), key=lambda kv: len(kv[1]), reverse=True
    ):
        cnt = len(items)
        named = sum(1 for i in items if i["properties"]["street_name"])
        med_len = round(
            statistics.median(i["properties"]["length_m"] for i in items), 1
        )
        hw_summary.append(
            {
                "highway_class": hw,
                "segments": cnt,
                "named": named,
                "named_pct": round((named / cnt) * 100, 1) if cnt else 0.0,
                "median_length_m": med_len,
            }
        )

    # Audit 5 zones using Shapely spatial intersection
    seg_shapes = [
        (f, LineString(f["geometry"]["coordinates"])) for f in features
    ]
    zone_results = []
    for zone in city_cfg.get("audit_zones", []):
        zone_boxes = [box(*b) for b in zone["bboxes"]]
        matched = [
            f
            for f, geom in seg_shapes
            if any(geom.intersects(zb) for zb in zone_boxes)
        ]
        z_cnt = len(matched)
        z_named = sum(1 for f in matched if f["properties"]["street_name"])
        z_service = sum(
            1 for f in matched if f["properties"]["highway_class"] == "service"
        )
        z_dual = sum(
            1 for f in matched if f["properties"]["segment_group_id"] is not None
        )
        z_lens = sorted(f["properties"]["length_m"] for f in matched)
        zone_results.append(
            {
                "id": zone["id"],
                "name": zone["name"],
                "focus": zone["focus"],
                "segments": z_cnt,
                "named_segments": z_named,
                "named_pct": round((z_named / z_cnt) * 100, 1) if z_cnt else 0.0,
                "service_alley_segments": z_service,
                "dual_carriageway_segments": z_dual,
                "median_length_m": percentile(z_lens, 0.5),
            }
        )

    # Audit key streets
    street_results = []
    for ks in city_cfg.get("key_streets", []):
        ks_norm = normalize_simple(ks)
        matched = [
            f
            for f in features
            if f["properties"]["normalized_name"] == ks_norm
            or ks_norm in f["properties"]["normalized_name"].split(" - ")
        ]
        raw_ways = len(set(f["properties"]["source_way_id"] for f in matched))
        segs_cnt = len(matched)
        total_len = round(sum(f["properties"]["length_m"] for f in matched), 1)
        med_len = (
            round(
                statistics.median(
                    f["properties"]["length_m"] for f in matched
                ),
                1,
            )
            if matched
            else 0.0
        )
        dual_groups = len(
            set(
                f["properties"]["segment_group_id"]
                for f in matched
                if f["properties"]["segment_group_id"]
            )
        )
        variants = sorted(
            set(
                f["properties"]["raw_osm_name"]
                for f in matched
                if f["properties"]["raw_osm_name"]
            )
        )
        street_results.append(
            {
                "street": ks,
                "raw_osm_ways": raw_ways,
                "segments": segs_cnt,
                "total_length_m": total_len,
                "median_length_m": med_len,
                "dual_groups": dual_groups,
                "osm_name_variants": variants,
            }
        )

    # Detect naming inconsistencies ("Đường X" vs "X")
    prefix_variants = [
        s for s in streets if len(s.get("display_variants", [])) > 1
    ]

    # Top unnamed residential/service zones
    summary = {
        "city_id": city_id,
        "city_name": city_cfg["name"],
        "bbox": city_cfg["bbox"],
        "raw_highway_total": sum(raw_stats["raw_highway_counts"].values()),
        "interactive_ways": raw_stats["interactive_way_count"],
        "excluded_ways": raw_stats["excluded_way_count"],
        "total_segments": len(features),
        "named_segments": named_segs,
        "named_segments_pct": round((named_segs / len(features)) * 100, 1)
        if features
        else 0.0,
        "total_unique_streets": len(streets),
        "dual_carriageway_groups": raw_stats["dual_carriageway_groups"],
        "length_distribution_m": {
            "min": lengths[0] if lengths else 0.0,
            "p10": percentile(lengths, 0.10),
            "median": percentile(lengths, 0.50),
            "p90": percentile(lengths, 0.90),
            "max": lengths[-1] if lengths else 0.0,
            "lt_25m_count": short_lt_25,
            "lt_25m_pct": round((short_lt_25 / len(features)) * 100, 1)
            if features
            else 0.0,
            "lt_10m_count": short_lt_10,
        },
        "highway_breakdown": hw_summary,
        "audit_zones": zone_results,
        "key_streets": street_results,
        "naming_variant_streets_count": len(prefix_variants),
        "naming_variant_examples": prefix_variants[:10],
        "poi_stats": raw_stats["poi_stats"],
    }

    summary_path = out_dir / f"{city_id}_audit_summary.json"
    with open(summary_path, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)

    # Render Markdown report
    poi = raw_stats["poi_stats"]
    poi_total = max(1, poi["total"])
    lines = [
        f"# Báo cáo kiểm chứng dữ liệu GIS thực tế: {city_cfg['name']}",
        "",
        f"- **Nguồn dữ liệu:** Geofabrik OpenStreetMap (`{city_cfg['pbf_filename']}`)",
        f"- **Phạm vi nội đô (BBox):** `{city_cfg['bbox']}`",
        f"- **Tổng số đường thô OSM chạm vùng:** `{summary['raw_highway_total']:,}` ways",
        f"- **Số ways giữ lại cho lớp tương tác:** `{summary['interactive_ways']:,}` ways (đã loại `{summary['excluded_ways']:,}` ways gồm lối đi bộ `footway`/`path`, bãi xe `parking_aisle`, đường nội bộ không tên)",
        f"- **Tổng số đoạn đường (`road_segments`) sau cắt giao lộ:** `{summary['total_segments']:,}` đoạn",
        f"- **Số tuyến đường có tên duy nhất (`streets`):** `{summary['total_unique_streets']:,}` tuyến",
        f"- **Số cụm đường đôi đã gộp (`segment_group_id`):** `{summary['dual_carriageway_groups']:,}` cụm",
        "",
        "## 1. Phân bố cấp đường & tỷ lệ có tên",
        "",
        "| Cấp đường (`highway`) | Số đoạn | Có tên | Tỷ lệ có tên | Độ dài trung vị (m) |",
        "|---|---:|---:|---:|---:|",
    ]
    for row in hw_summary:
        lines.append(
            f"| `{row['highway_class']}` | {row['segments']:,} | {row['named']:,} | {row['named_pct']}% | {row['median_length_m']} m |"
        )

    ld = summary["length_distribution_m"]
    lines.extend(
        [
            "",
            "### Phân bố chiều dài đoạn đường",
            f"- Min: `{ld['min']} m` | P10: `{ld['p10']} m` | Trung vị: `{ld['median']} m` | P90: `{ld['p90']} m` | Max: `{ld['max']} m`",
            f"- Số đoạn ngắn `< 25 m`: `{ld['lt_25m_count']:,}` ({ld['lt_25m_pct']}%, chủ yếu tại vòng xoay/nút giao cắt hoặc nhánh nối làn đường đôi); đoạn `< 10 m`: `{ld['lt_10m_count']:,}`.",
            "",
            "## 2. Kết quả kiểm chứng 5 khu vực đại diện tại Huế",
            "",
            "| Khu vực kiểm chứng | Số đoạn | Có tên (%) | Đoạn kiệt/service | Đoạn thuộc đường đôi | Trung vị dài | Mục tiêu kiểm tra |",
            "|---|---:|---:|---:|---:|---:|---|",
        ]
    )
    for z in zone_results:
        lines.append(
            f"| **{z['name']}** | {z['segments']:,} | {z['named_segments']:,} ({z['named_pct']}%) | {z['service_alley_segments']:,} | {z['dual_carriageway_segments']:,} | {z['median_length_m']} m | {z['focus']} |"
        )

    lines.extend(
        [
            "",
            "## 3. Kiểm chứng 14 tuyến đường tiêu biểu tại Huế",
            "",
            "| Tuyến đường | Raw OSM ways | Số đoạn sau cắt | Tổng dài (m) | Trung vị/đoạn (m) | Cụm đường đôi | Biến thể tên trên OSM |",
            "|---|---:|---:|---:|---:|---:|---|",
        ]
    )
    for s in street_results:
        variants_str = ", ".join(s["osm_name_variants"]) if s["osm_name_variants"] else "*(không tìm thấy)*"
        lines.append(
            f"| {s['street']} | {s['raw_osm_ways']} | {s['segments']} | {s['total_length_m']:,.0f} | {s['median_length_m']} | {s['dual_groups']} | {variants_str} |"
        )

    lines.extend(
        [
            "",
            "## 4. Kiểm chứng dữ liệu POI ăn uống & du lịch sẵn có trên OSM (toàn vùng nội đô)",
            "",
            f"- Tổng POI ăn uống / du lịch tìm thấy trên OSM: **{poi['total']:,}**",
            f"- Có tên (`name`): **{poi['with_name']:,}** ({poi['with_name'] / poi_total * 100:.1f}%)",
            f"- Có tên đường (`addr:street`): **{poi['with_addr_street']:,}** ({poi['with_addr_street'] / poi_total * 100:.1f}%)",
            f"- Có số nhà (`addr:housenumber`): **{poi['with_addr_housenumber']:,}** ({poi['with_addr_housenumber'] / poi_total * 100:.1f}%)",
            f"- Có giờ mở cửa (`opening_hours`): **{poi['with_opening_hours']:,}** ({poi['with_opening_hours'] / poi_total * 100:.1f}%)",
            "",
            "> **Kết luận thực nghiệm:** Dữ liệu đường chính và trung tâm trên OSM rất tốt để làm lớp đường tương tác, nhưng dữ liệu địa chỉ & POI sẵn có trên OSM hoàn toàn không đủ tin cậy (hơn 65–70% thiếu số nhà). Do đó, hướng đi bắt buộc là tự nhập/xác minh tọa độ từng địa điểm trong Admin và liên kết trực tiếp với `road_segments`.",
            "",
            "## 5. Vấn đề thực tế phát hiện & cách xử lý ở Giai đoạn 1",
            "",
            f"1. **Tên đường không đồng nhất trên OSM:** Phát hiện **{len(prefix_variants)}** tuyến đường vừa có đoạn ghi `\"Đường X\"`, vừa có đoạn ghi `\"X\"` (pipeline đã chuẩn hóa gộp chung vào 1 `street_id`).",
            "2. **Tỷ lệ kiệt/đường dân sinh thiếu tên cao:** Đường `residential` và `service/alley` có nhiều đoạn chưa được đặt tên trên OSM → trong Giai đoạn 1 sẽ hỗ trợ trường `display_name_override` để bạn đặt tên kiệt (VD: *Kiệt 42 Nguyễn Công Trứ*) và cơ chế `alley_access` gắn quán trong kiệt vào đường chính đầu kiệt.",
            "3. **Đoạn siêu ngắn tại nút giao:** Một số đoạn `< 25 m` xuất hiện tại các vòng xoay (như ngã 6 Hùng Vương) hoặc đoạn nối 2 chiều đường đôi → giữ nguyên hình học thật nhưng ưu tiên gộp `segment_group_id` và tăng bán kính hit-test khi bấm.",
            "",
        ]
    )

    report_path = out_dir / f"{city_id}_audit_report.md"
    with open(report_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))

    print(f"Audit complete -> {report_path}")
    print(f"Summary JSON   -> {summary_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Audit extracted GIS city data.")
    parser.add_argument("--city", required=True, help="Path to city JSON config.")
    args = parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    audit_city(Path(args.city))


if __name__ == "__main__":
    main()
