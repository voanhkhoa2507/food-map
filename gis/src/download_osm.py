"""Download and cache Geofabrik OSM PBF data for a configured city."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

import requests

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT_DIR = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT_DIR / "data" / "raw"
MIN_VALID_BYTES = 250 * 1024 * 1024  # 250 MB sanity check for Vietnam extract


def download_pbf(pbf_url: str, dest_path: Path, force: bool = False) -> Path:
    """Download PBF file to a .part file (resumable via curl if available) and rename atomically."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if dest_path.exists() and not force:
        size = dest_path.stat().st_size
        if size >= MIN_VALID_BYTES:
            print(
                f"Cached PBF found: {dest_path} ({size / (1024 * 1024):.1f} MB). Skipping download.",
                flush=True,
            )
            return dest_path
        print(
            f"Existing file {dest_path} is too small ({size} bytes), re-downloading...",
            flush=True,
        )

    part_path = dest_path.with_suffix(dest_path.suffix + ".part")
    if force and part_path.exists():
        part_path.unlink()

    print(f"Downloading {pbf_url} -> {dest_path}", flush=True)
    curl_bin = shutil.which("curl.exe") or shutil.which("curl")
    if curl_bin:
        cmd = [
            curl_bin,
            "-L",
            "--fail",
            "--retry",
            "3",
            "-C",
            "-",
            "-A",
            "HueFoodMapGIS/1.0",
            "-o",
            str(part_path),
            pbf_url,
        ]
        subprocess.run(cmd, check=True)
    else:
        with requests.get(
            pbf_url,
            stream=True,
            timeout=(15, 120),
            headers={"User-Agent": "HueFoodMapGIS/1.0"},
        ) as resp:
            resp.raise_for_status()
            total = int(resp.headers.get("Content-Length", "0"))
            downloaded = 0
            next_report_mb = 25

            with open(part_path, "wb") as fh:
                for chunk in resp.iter_content(chunk_size=256 * 1024):
                    if not chunk:
                        continue
                    fh.write(chunk)
                    downloaded += len(chunk)
                    downloaded_mb = downloaded / (1024 * 1024)
                    if downloaded_mb >= next_report_mb:
                        if total > 0:
                            pct = (downloaded / total) * 100
                            print(
                                f"  Progress: {downloaded_mb:.1f} / {total / (1024 * 1024):.1f} MB ({pct:.1f}%)",
                                flush=True,
                            )
                        else:
                            print(f"  Progress: {downloaded_mb:.1f} MB", flush=True)
                        next_report_mb += 25

    final_size = part_path.stat().st_size
    if final_size < MIN_VALID_BYTES:
        raise RuntimeError(
            f"Downloaded file size ({final_size} bytes) is below minimum threshold ({MIN_VALID_BYTES} bytes)."
        )

    if dest_path.exists():
        dest_path.unlink()
    part_path.rename(dest_path)
    print(
        f"Download complete: {dest_path} ({final_size / (1024 * 1024):.1f} MB)"
    )
    return dest_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Download OSM PBF for city config.")
    parser.add_argument("--city", required=True, help="Path to city JSON config.")
    parser.add_argument(
        "--force", action="store_true", help="Force re-download even if cached."
    )
    args = parser.parse_args()

    city_path = Path(args.city)
    with open(city_path, "r", encoding="utf-8") as fh:
        city_cfg = json.load(fh)

    pbf_url = city_cfg["pbf_url"]
    pbf_filename = city_cfg["pbf_filename"]
    dest_path = RAW_DIR / pbf_filename
    download_pbf(pbf_url, dest_path, force=args.force)


if __name__ == "__main__":
    main()
