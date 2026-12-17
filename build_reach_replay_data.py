#!/usr/bin/env python3
"""Build the reach vs. replay dashboard tables from the cleaned ListenBrainz CSVs.

Inputs (in --input-dir, default processed/):
  dashboard_popularity.csv  one row per artist-recording pair, named or not
  artist_genres.csv         one row per artist / normalized tag
  artist_tag_votes.csv      same pairs with a vote count (columns: artist_mbid,
                            genre, genre_mbid, count)

Outputs (in --output-dir, default processed/reach_replay/):
  artists.csv       one row per artist, metrics computed from ALL recordings
  tracks.csv        one row per artist-recording pair that has a track name
  tags.csv          one row per merged tag (spelling variants combined)
  artist_tags.csv   one row per artist / merged tag
  reach_curve.csv   typical replay for artists of similar reach
  coverage.json     what the sample does and does not include
  artist_extras.csv one row per artist: most-played song, its share of plays,
                    and shared-credit counts
  collabs.csv       one row per pair of artists credited on the same songs

Definitions
  listeners  total_user_count for one artist-recording row
  plays      total_listen_count for one artist-recording row
  replay     plays / listeners
  artist replay            sum(plays) / sum(listeners) over all the artist's
                           recordings (audience-weighted, so a one-listener
                           track barely moves it)
  top_track_listeners      max(listeners) over the artist's recordings. This is
                           a floor on the artist's unique audience, not a total.
  expected_replay          typical replay of artists with similar
                           top_track_listeners (see reach_curve.csv)
  replay_vs_expected       replay / expected_replay (1.0 = typical for size)
  top_song_share           plays of the artist's most-played song / all their
                           plays (ties: more listeners, then lower recording ID)
  placeholder artists      artists tagged "special purpose artist" or "special
                           purpose" (Various Artists, [unknown], ...). They stay
                           in every table but are left out of collabs.csv and of
                           top_song_shared_with.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
from collections import defaultdict
from pathlib import Path
from statistics import median

PROJECT_DIR = Path(__file__).resolve().parent
DEFAULT_INPUT_DIR = PROJECT_DIR / "processed"
DEFAULT_OUTPUT_DIR = DEFAULT_INPUT_DIR / "reach_replay"

POPULARITY_FILE = "dashboard_popularity.csv"
TAGS_FILE = "artist_genres.csv"
VOTES_FILE = "artist_tag_votes.csv"

POPULARITY_COLUMNS = {
    "artist_mbid",
    "recording_mbid",
    "total_listen_count",
    "total_user_count",
    "track_name",
    "artist_name",
}
TAG_COLUMNS = {"artist_mbid", "tag", "normalized_tag", "genre_mbid"}
VOTE_COLUMNS = {"artist_mbid", "genre", "genre_mbid", "count"}

ARTIST_COLUMNS = (
    "artist_mbid",
    "artist_name",
    "recording_count",
    "named_recording_count",
    "total_plays",
    "summed_track_listeners",
    "top_track_listeners",
    "replay",
    "expected_replay",
    "replay_vs_expected",
)
TRACK_COLUMNS = (
    "artist_mbid",
    "recording_mbid",
    "track_name",
    "listeners",
    "plays",
    "replay",
    "title_versions",
)
TAG_OUT_COLUMNS = ("tag_key", "label", "artist_count", "total_votes", "is_genre", "variants")
ARTIST_TAG_COLUMNS = ("artist_mbid", "tag_key", "votes")
CURVE_COLUMNS = ("point", "top_track_listeners", "expected_replay", "artists_in_bin")
EXTRA_COLUMNS = (
    "artist_mbid",
    "is_placeholder",
    "top_song_recording_mbid",
    "top_song_title",
    "top_song_plays",
    "top_song_share",
    "top_song_shared_with",
    "top_song_shared_with_count",
    "collaborator_count",
    "shared_song_count",
)
COLLAB_COLUMNS = ("artist_a_mbid", "artist_b_mbid", "shared_songs")
PLACEHOLDER_TAG_KEYS = {"specialpurposeartist", "specialpurpose"}
SHARED_WITH_NAMES = 3

CURVE_BINS = 20
DEFAULT_MIN_TOP_TRACK_LISTENERS = 20


# ---------------------------------------------------------------- helpers


def _reader(source, path: Path, required: set[str]) -> csv.DictReader:
    reader = csv.DictReader(source)
    missing = required.difference(reader.fieldnames or ())
    if missing:
        raise ValueError(f"{path} is missing required columns: {', '.join(sorted(missing))}")
    return reader


def _count(value: str, field: str, where: str) -> int:
    text = (value or "").strip()
    if not text.isdigit():
        raise ValueError(f"{where}: invalid {field}: {value!r}")
    return int(text)


def _write_csv(path: Path, columns: tuple[str, ...], rows: list[dict]) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)
    os.replace(tmp, path)


def _fmt(value: float, places: int = 6) -> str:
    return f"{value:.{places}f}"


def tag_key(normalized_tag: str) -> str:
    """Merge spelling variants: 'synth-pop', 'synthpop', 'synth pop' -> 'synthpop'.

    '&' and a standalone 'n' become 'and' ('r & b' = 'r&b', 'drum n bass' =
    'drum and bass'). Unicode letters are kept so non-English tags stay distinct.
    """
    text = normalized_tag.strip().casefold().replace("&", " and ")
    text = re.sub(r"\bn\b", " and ", text)
    return re.sub(r"[\W_]+", "", text)


def title_key(track_name: str) -> str:
    return " ".join(track_name.casefold().split())


# ---------------------------------------------------------------- reach curve


def build_reach_curve(artists: list[dict]) -> list[tuple[float, float, int]]:
    """Equal-count bins over top_track_listeners; median log-reach and median replay.

    Bins that share the same median reach (common at 1-2 listeners) are merged so
    the curve's x values strictly increase. Returns (log10_reach, replay, n).
    """
    ordered = sorted(artists, key=lambda a: (a["top_track_listeners"], a["artist_mbid"]))
    n = len(ordered)
    if n == 0:
        return []
    bins = CURVE_BINS if n >= CURVE_BINS else n
    groups: list[list[dict]] = [ordered[i * n // bins:(i + 1) * n // bins] for i in range(bins)]
    groups = [g for g in groups if g]

    merged: list[list[dict]] = []
    for group in groups:
        x = median(math.log10(a["top_track_listeners"]) for a in group)
        if merged:
            prev_x = median(math.log10(a["top_track_listeners"]) for a in merged[-1])
            if x <= prev_x + 1e-12:
                merged[-1] = merged[-1] + group
                continue
        merged.append(group)

    points = []
    for group in merged:
        x = median(math.log10(a["top_track_listeners"]) for a in group)
        y = median(a["replay"] for a in group)
        points.append((x, y, len(group)))
    # A merge can still leave equal x after recomputing medians; collapse again.
    collapsed: list[tuple[float, float, int]] = []
    for x, y, count in points:
        if collapsed and x <= collapsed[-1][0] + 1e-12:
            px, py, pc = collapsed[-1]
            collapsed[-1] = (px, (py * pc + y * count) / (pc + count), pc + count)
        else:
            collapsed.append((x, y, count))
    return collapsed


def expected_from_curve(curve: list[tuple[float, float, int]], listeners: int) -> float:
    x = math.log10(listeners)
    if x <= curve[0][0]:
        return curve[0][1]
    if x >= curve[-1][0]:
        return curve[-1][1]
    for (x0, y0, _), (x1, y1, _) in zip(curve, curve[1:]):
        if x0 <= x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return curve[-1][1]  # unreachable


# ---------------------------------------------------------------- main build


def build(input_dir: Path = DEFAULT_INPUT_DIR, output_dir: Path | None = None) -> dict:
    input_dir = input_dir.resolve()
    output_dir = (output_dir or input_dir / "reach_replay").resolve()
    paths = {name: input_dir / name for name in (POPULARITY_FILE, TAGS_FILE, VOTES_FILE)}
    missing = [str(p) for p in paths.values() if not p.is_file()]
    if missing:
        raise FileNotFoundError("Required input not found: " + ", ".join(missing))

    # ---- popularity rows (all of them, named or not)
    artist_names: dict[str, str] = {}
    stats: dict[str, dict] = {}
    track_rows: list[dict] = []
    recording_titles: dict[str, str] = {}
    seen_pairs: set[tuple[str, str]] = set()
    best_song: dict[str, tuple[int, int, str]] = {}  # artist -> (plays, listeners, recording)
    first_artist: dict[str, str] = {}  # recording -> first artist seen
    shared_recordings: dict[str, list[str]] = {}  # recording -> artists, if 2+
    total_rows = named_rows = 0
    plays_total = plays_named = 0

    pop_path = paths[POPULARITY_FILE]
    with pop_path.open("r", encoding="utf-8-sig", newline="") as source:
        for line, row in enumerate(_reader(source, pop_path, POPULARITY_COLUMNS), start=2):
            where = f"{pop_path}:{line}"
            artist_id = (row["artist_mbid"] or "").strip()
            recording_id = (row["recording_mbid"] or "").strip()
            artist_name = (row["artist_name"] or "").strip()
            track_name = (row["track_name"] or "").strip()
            if not artist_id or not recording_id or not artist_name:
                raise ValueError(f"{where}: missing artist ID, recording ID, or artist name")
            plays = _count(row["total_listen_count"], "total_listen_count", where)
            listeners = _count(row["total_user_count"], "total_user_count", where)
            if listeners <= 0:
                raise ValueError(f"{where}: total_user_count must be positive")
            if plays < listeners:
                raise ValueError(f"{where}: total_listen_count is lower than total_user_count")

            known = artist_names.setdefault(artist_id, artist_name)
            if known != artist_name:
                raise ValueError(f"{where}: artist {artist_id} has names {known!r} and {artist_name!r}")
            pair = (artist_id, recording_id)
            if pair in seen_pairs:
                raise ValueError(f"{where}: duplicate artist-recording pair {pair!r}")
            seen_pairs.add(pair)

            s = stats.setdefault(
                artist_id,
                {"recordings": 0, "named": 0, "plays": 0, "listeners": 0, "top": 0},
            )
            s["recordings"] += 1
            s["plays"] += plays
            s["listeners"] += listeners
            s["top"] = max(s["top"], listeners)
            total_rows += 1
            plays_total += plays

            current = best_song.get(artist_id)
            if (
                current is None
                or (plays, listeners) > current[:2]
                or ((plays, listeners) == current[:2] and recording_id < current[2])
            ):
                best_song[artist_id] = (plays, listeners, recording_id)
            if recording_id in first_artist:
                shared_recordings.setdefault(recording_id, [first_artist[recording_id]])
                shared_recordings[recording_id].append(artist_id)
            else:
                first_artist[recording_id] = artist_id

            if track_name:
                previous = recording_titles.setdefault(recording_id, track_name)
                if previous != track_name:
                    raise ValueError(
                        f"{where}: recording {recording_id} has names {previous!r} and {track_name!r}"
                    )
                s["named"] += 1
                named_rows += 1
                plays_named += plays
                track_rows.append(
                    {
                        "artist_mbid": artist_id,
                        "recording_mbid": recording_id,
                        "track_name": track_name,
                        "listeners": listeners,
                        "plays": plays,
                        "replay": _fmt(plays / listeners),
                        "title_versions": 0,
                    }
                )

    if not stats:
        raise ValueError(f"{pop_path} has no data rows")
    del first_artist

    # ---- artist metrics
    artists = [
        {
            "artist_mbid": artist_id,
            "top_track_listeners": s["top"],
            "replay": s["plays"] / s["listeners"],
        }
        for artist_id, s in stats.items()
    ]
    curve = build_reach_curve(artists)
    artist_rows = []
    for artist_id in sorted(stats):
        s = stats[artist_id]
        replay = s["plays"] / s["listeners"]
        expected = expected_from_curve(curve, s["top"])
        artist_rows.append(
            {
                "artist_mbid": artist_id,
                "artist_name": artist_names[artist_id],
                "recording_count": s["recordings"],
                "named_recording_count": s["named"],
                "total_plays": s["plays"],
                "summed_track_listeners": s["listeners"],
                "top_track_listeners": s["top"],
                "replay": _fmt(replay),
                "expected_replay": _fmt(expected),
                "replay_vs_expected": _fmt(replay / expected),
            }
        )

    # ---- version counts for repeated titles within an artist
    title_counts: dict[tuple[str, str], int] = defaultdict(int)
    for t in track_rows:
        title_counts[(t["artist_mbid"], title_key(t["track_name"]))] += 1
    for t in track_rows:
        t["title_versions"] = title_counts[(t["artist_mbid"], title_key(t["track_name"]))]
    track_rows.sort(key=lambda t: (t["artist_mbid"], -t["listeners"], t["recording_mbid"]))

    # ---- tags + votes
    votes: dict[tuple[str, str], int] = {}
    votes_path = paths[VOTES_FILE]
    with votes_path.open("r", encoding="utf-8-sig", newline="") as source:
        for line, row in enumerate(_reader(source, votes_path, VOTE_COLUMNS), start=2):
            artist_id = (row["artist_mbid"] or "").strip()
            tag = (row["genre"] or "").strip().casefold()
            if not artist_id or not tag:
                continue
            key = (artist_id, tag)
            if key in votes:
                raise ValueError(f"{votes_path}:{line}: duplicate artist-tag {key!r}")
            votes[key] = _count(row["count"], "count", f"{votes_path}:{line}")

    tags_path = paths[TAGS_FILE]
    variant_artists: dict[str, set[str]] = defaultdict(set)  # normalized tag -> artists
    variant_is_genre: dict[str, bool] = defaultdict(bool)
    merged_votes: dict[tuple[str, str], int] = defaultdict(int)  # (artist, key) -> votes
    key_variants: dict[str, set[str]] = defaultdict(set)
    seen_tag_pairs: set[tuple[str, str]] = set()
    dropped_no_popularity = 0
    missing_votes = []
    with tags_path.open("r", encoding="utf-8-sig", newline="") as source:
        for line, row in enumerate(_reader(source, tags_path, TAG_COLUMNS), start=2):
            artist_id = (row["artist_mbid"] or "").strip()
            normalized = (row["normalized_tag"] or "").strip()
            if not artist_id or not normalized:
                continue
            pair = (artist_id, normalized)
            if pair in seen_tag_pairs:
                raise ValueError(f"{tags_path}:{line}: duplicate artist-tag {pair!r}")
            seen_tag_pairs.add(pair)
            if artist_id not in stats:
                dropped_no_popularity += 1
                continue
            vote_key = (artist_id, normalized.casefold())
            if vote_key not in votes:
                missing_votes.append(f"{tags_path}:{line}")
                continue
            key = tag_key(normalized)
            if not key:
                continue
            variant_artists[normalized].add(artist_id)
            variant_is_genre[normalized] |= bool((row["genre_mbid"] or "").strip())
            merged_votes[(artist_id, key)] += votes[vote_key]
            key_variants[key].add(normalized)
    if missing_votes:
        raise ValueError(
            f"{len(missing_votes)} tag rows have no vote count in {votes_path} "
            f"(first: {missing_votes[0]}). Re-export both files from the same cleaner run."
        )

    key_artists: dict[str, set[str]] = defaultdict(set)
    key_votes: dict[str, int] = defaultdict(int)
    for (artist_id, key), vote_count in merged_votes.items():
        key_artists[key].add(artist_id)
        key_votes[key] += vote_count
    tag_rows = []
    for key in sorted(key_variants):
        variants = sorted(key_variants[key], key=lambda v: (-len(variant_artists[v]), v))
        tag_rows.append(
            {
                "tag_key": key,
                "label": variants[0],
                "artist_count": len(key_artists[key]),
                "total_votes": key_votes[key],
                "is_genre": str(any(variant_is_genre[v] for v in variants)).lower(),
                "variants": "|".join(variants),
            }
        )
    artist_tag_rows = [
        {"artist_mbid": a, "tag_key": k, "votes": v}
        for (a, k), v in sorted(merged_votes.items())
    ]

    # ---- placeholders, most-played song, shared credits
    placeholders = {a for (a, k) in merged_votes if k in PLACEHOLDER_TAG_KEYS}
    hit_rows = []
    for artist_id in sorted(stats):
        plays, _, recording_id = best_song[artist_id]
        others = [
            a
            for a in shared_recordings.get(recording_id, [])
            if a != artist_id and a not in placeholders
        ]
        others.sort(key=lambda a: (-stats[a]["top"], artist_names[a]))
        hit_rows.append(
            {
                "artist_mbid": artist_id,
                "is_placeholder": str(artist_id in placeholders).lower(),
                "top_song_recording_mbid": recording_id,
                "top_song_title": recording_titles.get(recording_id, ""),
                "top_song_plays": plays,
                "top_song_share": _fmt(plays / stats[artist_id]["plays"]),
                "top_song_shared_with": "|".join(artist_names[a] for a in others[:SHARED_WITH_NAMES]),
                "top_song_shared_with_count": len(others),
            }
        )
    pair_counts: dict[tuple[str, str], int] = defaultdict(int)
    shared_song_count: dict[str, int] = defaultdict(int)
    for artists_on_song in shared_recordings.values():
        credited = sorted({a for a in artists_on_song if a not in placeholders})
        if len(credited) > 1:
            for a in credited:
                shared_song_count[a] += 1
        for i, a in enumerate(credited):
            for b in credited[i + 1:]:
                pair_counts[(a, b)] += 1
    collaborators: dict[str, int] = defaultdict(int)
    for a, b in pair_counts:
        collaborators[a] += 1
        collaborators[b] += 1
    for row in hit_rows:
        row["collaborator_count"] = collaborators.get(row["artist_mbid"], 0)
        row["shared_song_count"] = shared_song_count.get(row["artist_mbid"], 0)
    collab_rows = [
        {"artist_a_mbid": a, "artist_b_mbid": b, "shared_songs": n}
        for (a, b), n in sorted(pair_counts.items())
    ]

    curve_rows = [
        {
            "point": i,
            "top_track_listeners": _fmt(10 ** x, 2),
            "expected_replay": _fmt(y),
            "artists_in_bin": count,
        }
        for i, (x, y, count) in enumerate(curve)
    ]

    tagged = {a for a, _ in merged_votes}
    named_artists = {a for a, s in stats.items() if s["named"] > 0}
    coverage = {
        "popularity_rows": total_rows,
        "named_rows": named_rows,
        "artists_total": len(stats),
        "artists_with_named_tracks": len(named_artists),
        "artist_credited_plays_total": plays_total,
        "artist_credited_plays_in_named_rows": plays_named,
        "tagged_artists": len(tagged),
        "untagged_artists": len(stats) - len(tagged),
        "distinct_tags_before_merge": len(variant_artists),
        "distinct_tags_after_merge": len(tag_rows),
        "tag_rows_without_popularity_artist": dropped_no_popularity,
        "placeholder_artists": len(placeholders),
        "collab_pairs": len(collab_rows),
        "default_min_top_track_listeners": DEFAULT_MIN_TOP_TRACK_LISTENERS,
        "artists_meeting_default_min": sum(
            1 for s in stats.values() if s["top"] >= DEFAULT_MIN_TOP_TRACK_LISTENERS
        ),
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    _write_csv(output_dir / "artists.csv", ARTIST_COLUMNS, artist_rows)
    _write_csv(output_dir / "tracks.csv", TRACK_COLUMNS, track_rows)
    _write_csv(output_dir / "tags.csv", TAG_OUT_COLUMNS, tag_rows)
    _write_csv(output_dir / "artist_tags.csv", ARTIST_TAG_COLUMNS, artist_tag_rows)
    _write_csv(output_dir / "reach_curve.csv", CURVE_COLUMNS, curve_rows)
    _write_csv(output_dir / "artist_extras.csv", EXTRA_COLUMNS, hit_rows)
    _write_csv(output_dir / "collabs.csv", COLLAB_COLUMNS, collab_rows)
    tmp = output_dir / "coverage.json.tmp"
    tmp.write_text(json.dumps(coverage, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, output_dir / "coverage.json")
    return coverage


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT_DIR)
    parser.add_argument("--output-dir", type=Path, default=None)
    args = parser.parse_args()
    report = build(args.input_dir, args.output_dir)
    for key, value in report.items():
        print(f"{key.replace('_', ' ')}: {value:,}" if isinstance(value, int) else f"{key}: {value}")
    out = (args.output_dir or args.input_dir / "reach_replay").resolve()
    print(f"Wrote dashboard files to {out}")


if __name__ == "__main__":
    main()
