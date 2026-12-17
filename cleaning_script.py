#!/usr/bin/env python3
"""Build dashboard-ready ListenBrainz popularity and artist-genre tables.

The cleaner treats the supplied dump as read-only. It streams both JSONL
lookups, keeps every popularity row, and writes derived CSVs to a separate
output directory.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
from collections.abc import Iterator
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any


PROJECT_DIR = Path(__file__).resolve().parent
DEFAULT_INPUT_DIR = (
    PROJECT_DIR / "listenbrainz-sample-dump-20250610-094311" / "lbdump"
)
DEFAULT_OUTPUT_DIR = PROJECT_DIR / "processed"

POPULARITY_COLUMNS = (
    "artist_mbid",
    "recording_mbid",
    "total_listen_count",
    "total_user_count",
)
POPULARITY_OUTPUT_COLUMNS = (*POPULARITY_COLUMNS, "track_name", "artist_name")
GENRE_OUTPUT_COLUMNS = ("artist_mbid", "tag", "normalized_tag", "genre_mbid")

MBID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


def is_valid_mbid(value: str) -> bool:
    """Return whether *value* has the UUID-shaped MusicBrainz ID format."""

    return bool(MBID_RE.fullmatch(value))


def normalize_tag(tag: str) -> str:
    """Make a filter key without attempting to merge tag synonyms."""

    return tag.strip().casefold()


def is_nonnegative_number(value: str) -> bool:
    """Validate a finite, nonnegative numeric string without changing it."""

    try:
        number = Decimal(value.strip())
    except (InvalidOperation, AttributeError):
        return False
    return number.is_finite() and number >= 0


def iter_jsonl(path: Path, stats: dict[str, int]) -> Iterator[tuple[int, dict[str, Any]]]:
    """Yield JSON objects from *path*, recording blank and malformed lines."""

    with path.open("r", encoding="utf-8") as source:
        for line_number, line in enumerate(source, start=1):
            stats["lines"] += 1
            if not line.strip():
                stats["blank_lines"] += 1
                continue
            try:
                value = json.loads(line)
            except (json.JSONDecodeError, UnicodeDecodeError):
                stats["invalid_json_lines"] += 1
                continue
            if not isinstance(value, dict):
                stats["non_object_lines"] += 1
                continue
            stats["objects"] += 1
            yield line_number, value


def _jsonl_stats() -> dict[str, int]:
    return {
        "lines": 0,
        "blank_lines": 0,
        "invalid_json_lines": 0,
        "non_object_lines": 0,
        "objects": 0,
        "invalid_mbid": 0,
        "missing_name": 0,
        "duplicate_mbid": 0,
    }


def load_recordings(path: Path) -> tuple[dict[str, str], dict[str, int]]:
    """Stream the recording cache and return recording MBID -> track name."""

    stats = _jsonl_stats()
    recordings: dict[str, str] = {}

    for line_number, record in iter_jsonl(path, stats):
        recording_mbid = str(record.get("recording_mbid") or "").strip()
        if not is_valid_mbid(recording_mbid):
            stats["invalid_mbid"] += 1

        if recording_mbid in recordings:
            stats["duplicate_mbid"] += 1
            raise ValueError(
                f"{path}:{line_number}: duplicate recording_mbid after trimming: "
                f"{recording_mbid!r}; recording lookup is not many-to-one safe"
            )

        recording_data = record.get("recording_data")
        name = recording_data.get("name") if isinstance(recording_data, dict) else None
        track_name = name if isinstance(name, str) else ""
        if not track_name.strip():
            stats["missing_name"] += 1
        recordings[recording_mbid] = track_name

    return recordings, stats


def _merge_genre_row(
    genres: dict[tuple[str, str], dict[str, str]],
    row: dict[str, str],
    stats: dict[str, int],
) -> None:
    key = (row["artist_mbid"], row["normalized_tag"])
    existing = genres.get(key)
    if existing is None:
        genres[key] = row
        return

    stats["duplicate_artist_tag"] += 1
    old_genre = existing["genre_mbid"]
    new_genre = row["genre_mbid"]
    if not old_genre and new_genre:
        existing["genre_mbid"] = new_genre
    elif old_genre and new_genre and old_genre != new_genre:
        stats["conflicting_genre_mbid"] += 1


def load_artists(
    path: Path,
) -> tuple[dict[str, str], list[dict[str, str]], dict[str, int]]:
    """Stream artist names and flatten only artist-level tags."""

    stats = _jsonl_stats()
    stats.update(
        {
            "artist_tag_rows_seen": 0,
            "empty_or_invalid_tags": 0,
            "duplicate_artist_tag": 0,
            "conflicting_genre_mbid": 0,
            "invalid_genre_mbid": 0,
        }
    )
    artists: dict[str, str] = {}
    genres: dict[tuple[str, str], dict[str, str]] = {}

    for line_number, record in iter_jsonl(path, stats):
        artist_mbid = str(record.get("artist_mbid") or "").strip()
        if not is_valid_mbid(artist_mbid):
            stats["invalid_mbid"] += 1

        if artist_mbid in artists:
            stats["duplicate_mbid"] += 1
            raise ValueError(
                f"{path}:{line_number}: duplicate artist_mbid after trimming: "
                f"{artist_mbid!r}; artist lookup is not many-to-one safe"
            )

        artist_data = record.get("artist_data")
        name = artist_data.get("name") if isinstance(artist_data, dict) else None
        artist_name = name if isinstance(name, str) else ""
        if not artist_name.strip():
            stats["missing_name"] += 1
        artists[artist_mbid] = artist_name

        tag_data = record.get("tag_data")
        tag_items = tag_data.get("artist", []) if isinstance(tag_data, dict) else []
        if not isinstance(tag_items, list):
            stats["empty_or_invalid_tags"] += 1
            continue

        for tag_item in tag_items:
            stats["artist_tag_rows_seen"] += 1
            if not isinstance(tag_item, dict) or not isinstance(tag_item.get("tag"), str):
                stats["empty_or_invalid_tags"] += 1
                continue

            raw_tag = tag_item["tag"]
            normalized_tag = normalize_tag(raw_tag)
            if not normalized_tag:
                stats["empty_or_invalid_tags"] += 1
                continue

            raw_genre_mbid = tag_item.get("genre_mbid")
            genre_mbid = (
                raw_genre_mbid.strip() if isinstance(raw_genre_mbid, str) else ""
            )
            if genre_mbid and not is_valid_mbid(genre_mbid):
                stats["invalid_genre_mbid"] += 1

            _merge_genre_row(
                genres,
                {
                    "artist_mbid": artist_mbid,
                    "tag": raw_tag,
                    "normalized_tag": normalized_tag,
                    "genre_mbid": genre_mbid,
                },
                stats,
            )

    genre_rows = sorted(
        genres.values(), key=lambda row: (row["artist_mbid"], row["normalized_tag"])
    )
    stats["artist_tag_rows_output"] = len(genre_rows)
    return artists, genre_rows, stats


def write_artist_genres(path: Path, genre_rows: list[dict[str, str]]) -> None:
    """Write the deduplicated artist/tag bridge atomically."""

    temporary_path = path.with_suffix(path.suffix + ".tmp")
    with temporary_path.open("w", encoding="utf-8", newline="") as destination:
        writer = csv.DictWriter(destination, fieldnames=GENRE_OUTPUT_COLUMNS)
        writer.writeheader()
        writer.writerows(genre_rows)
    os.replace(temporary_path, path)


def write_dashboard_popularity(
    source_path: Path,
    output_path: Path,
    recordings: dict[str, str],
    artists: dict[str, str],
) -> dict[str, int]:
    """Left-join names onto every popularity row and return validation totals."""

    stats = {
        "input_rows": 0,
        "output_rows": 0,
        "duplicate_artist_recording_pairs": 0,
        "invalid_artist_mbid": 0,
        "invalid_recording_mbid": 0,
        "invalid_total_listen_count": 0,
        "invalid_total_user_count": 0,
        "track_name_matches": 0,
        "artist_name_matches": 0,
    }
    seen_pairs: set[tuple[str, str]] = set()
    temporary_path = output_path.with_suffix(output_path.suffix + ".tmp")

    with source_path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        missing_columns = set(POPULARITY_COLUMNS).difference(reader.fieldnames or ())
        if missing_columns:
            raise ValueError(
                f"{source_path} is missing required columns: "
                f"{', '.join(sorted(missing_columns))}"
            )

        with temporary_path.open("w", encoding="utf-8", newline="") as destination:
            writer = csv.DictWriter(destination, fieldnames=POPULARITY_OUTPUT_COLUMNS)
            writer.writeheader()

            for row in reader:
                stats["input_rows"] += 1
                artist_mbid = (row.get("artist_mbid") or "").strip()
                recording_mbid = (row.get("recording_mbid") or "").strip()
                listen_count = row.get("total_listen_count") or ""
                user_count = row.get("total_user_count") or ""

                if not is_valid_mbid(artist_mbid):
                    stats["invalid_artist_mbid"] += 1
                if not is_valid_mbid(recording_mbid):
                    stats["invalid_recording_mbid"] += 1
                if not is_nonnegative_number(listen_count):
                    stats["invalid_total_listen_count"] += 1
                if not is_nonnegative_number(user_count):
                    stats["invalid_total_user_count"] += 1

                pair = (artist_mbid, recording_mbid)
                if pair in seen_pairs:
                    stats["duplicate_artist_recording_pairs"] += 1
                else:
                    seen_pairs.add(pair)

                track_name = recordings.get(recording_mbid, "")
                artist_name = artists.get(artist_mbid, "")
                if track_name.strip():
                    stats["track_name_matches"] += 1
                if artist_name.strip():
                    stats["artist_name_matches"] += 1

                writer.writerow(
                    {
                        "artist_mbid": artist_mbid,
                        "recording_mbid": recording_mbid,
                        "total_listen_count": listen_count,
                        "total_user_count": user_count,
                        "track_name": track_name,
                        "artist_name": artist_name,
                    }
                )
                stats["output_rows"] += 1

    if stats["output_rows"] != stats["input_rows"]:
        raise AssertionError(
            "Popularity row count changed during joins: "
            f"input={stats['input_rows']}, output={stats['output_rows']}"
        )
    os.replace(temporary_path, output_path)
    return stats


def _coverage(matches: int, total: int) -> str:
    percentage = (100 * matches / total) if total else math.nan
    return f"{matches:,}/{total:,} ({percentage:.2f}%)"


def print_report(report: dict[str, dict[str, int]]) -> None:
    """Print the required validation and join summary."""

    recording = report["recordings_cache"]
    artist = report["artists_cache"]
    popularity = report["popularity"]

    print("Validation summary")
    print(
        "  recordings_cache: "
        f"{recording['objects']:,} objects, {recording['duplicate_mbid']:,} duplicate IDs, "
        f"{recording['invalid_mbid']:,} invalid IDs, "
        f"{recording['missing_name']:,} missing names, "
        f"{recording['invalid_json_lines']:,} invalid JSON lines, "
        f"{recording['non_object_lines']:,} non-object lines"
    )
    print(
        "  artists_cache: "
        f"{artist['objects']:,} objects, {artist['duplicate_mbid']:,} duplicate IDs, "
        f"{artist['invalid_mbid']:,} invalid IDs, "
        f"{artist['missing_name']:,} missing names, "
        f"{artist['invalid_json_lines']:,} invalid JSON lines, "
        f"{artist['non_object_lines']:,} non-object lines"
    )
    print(
        "  artist_genres: "
        f"{artist['artist_tag_rows_seen']:,} tag rows seen, "
        f"{artist['artist_tag_rows_output']:,} rows written, "
        f"{artist['duplicate_artist_tag']:,} normalized duplicates removed, "
        f"{artist['empty_or_invalid_tags']:,} invalid tag entries, "
        f"{artist['invalid_genre_mbid']:,} invalid genre IDs, "
        f"{artist['conflicting_genre_mbid']:,} conflicting genre IDs"
    )
    print(
        "  popularity: "
        f"{popularity['input_rows']:,} input rows, "
        f"{popularity['output_rows']:,} output rows, "
        f"{popularity['duplicate_artist_recording_pairs']:,} duplicate key pairs"
    )
    print(
        "  popularity invalid values: "
        f"artist IDs={popularity['invalid_artist_mbid']:,}, "
        f"recording IDs={popularity['invalid_recording_mbid']:,}, "
        f"listen counts={popularity['invalid_total_listen_count']:,}, "
        f"user counts={popularity['invalid_total_user_count']:,}"
    )
    print(
        "  track-name coverage: "
        + _coverage(popularity["track_name_matches"], popularity["input_rows"])
    )
    print(
        "  artist-name coverage: "
        + _coverage(popularity["artist_name_matches"], popularity["input_rows"])
    )


def clean_data(input_dir: Path, output_dir: Path) -> dict[str, dict[str, int]]:
    """Run the complete cleaning pipeline and return its validation report."""

    input_dir = input_dir.resolve()
    output_dir = output_dir.resolve()
    popularity_path = input_dir / "popularity" / "top_recording.csv"
    recordings_path = input_dir / "metadata" / "recordings_cache.jsonl"
    artists_path = input_dir / "metadata" / "artists_cache.jsonl"

    for path in (popularity_path, recordings_path, artists_path):
        if not path.is_file():
            raise FileNotFoundError(f"Required input file not found: {path}")

    output_dir.mkdir(parents=True, exist_ok=True)
    dashboard_path = output_dir / "dashboard_popularity.csv"
    genres_path = output_dir / "artist_genres.csv"

    recordings, recording_stats = load_recordings(recordings_path)
    artists, genre_rows, artist_stats = load_artists(artists_path)
    write_artist_genres(genres_path, genre_rows)
    popularity_stats = write_dashboard_popularity(
        popularity_path, dashboard_path, recordings, artists
    )

    report = {
        "recordings_cache": recording_stats,
        "artists_cache": artist_stats,
        "popularity": popularity_stats,
    }
    print_report(report)
    print(f"Wrote {dashboard_path}")
    print(f"Wrote {genres_path}")
    return report


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Create dashboard-ready ListenBrainz CSVs without changing source data."
    )
    parser.add_argument(
        "--input-dir",
        type=Path,
        default=DEFAULT_INPUT_DIR,
        help=(
            "Directory containing popularity/ and metadata/ "
            f"(default: {DEFAULT_INPUT_DIR})"
        ),
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=f"Directory for generated CSVs (default: {DEFAULT_OUTPUT_DIR})",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    clean_data(args.input_dir, args.output_dir)


if __name__ == "__main__":
    main()
