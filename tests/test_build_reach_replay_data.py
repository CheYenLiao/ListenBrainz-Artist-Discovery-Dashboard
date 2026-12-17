import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import build_reach_replay_data as builder  # noqa: E402

POP_HEADER = "artist_mbid,recording_mbid,total_listen_count,total_user_count,track_name,artist_name\n"
TAG_HEADER = "artist_mbid,tag,normalized_tag,genre_mbid\n"
VOTE_HEADER = "artist_mbid,genre,genre_mbid,count\n"

POP_ROWS = (
    # artist A: one named track, one unnamed track
    "a,r1,50,10,Hit,Artist A\n"
    "a,r2,90,90,,Artist A\n"
    # artist B: one listener on repeat
    "b,r3,200,1,Loop,Artist B\n"
    # artist C: same title twice (versions), plus a recording shared with A
    "c,r4,6,3,Song,Artist C\n"
    "c,r5,4,2,song ,Artist C\n"
    "c,r1,8,4,Hit,Artist C\n"
)
TAG_ROWS = (
    "a,synth-pop,synth-pop,g1\n"
    "a,synthpop,synthpop,\n"
    "c,synthpop,synthpop,\n"
    "c,british,british,\n"
    "z,rock,rock,g2\n"  # artist with no popularity rows
    "c,,,\n"  # blank tag row is ignored
)
VOTE_ROWS = (
    "a,synth-pop,g1,3\n"
    "a,synthpop,,1\n"
    "c,synthpop,,2\n"
    "c,british,,1\n"
    "z,rock,g2,5\n"
)


def read_csv(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, pop=POP_HEADER + POP_ROWS, tags=TAG_HEADER + TAG_ROWS, votes=VOTE_HEADER + VOTE_ROWS):
        if pop is not None:
            (self.dir / builder.POPULARITY_FILE).write_text(pop, encoding="utf-8")
        if tags is not None:
            (self.dir / builder.TAGS_FILE).write_text(tags, encoding="utf-8")
        if votes is not None:
            (self.dir / builder.VOTES_FILE).write_text(votes, encoding="utf-8")

    def build(self):
        report = builder.build(self.dir)
        out = self.dir / "reach_replay"
        return report, out

    def test_artist_metrics_use_all_recordings_and_are_audience_weighted(self):
        self.write()
        _, out = self.build()
        artists = {r["artist_mbid"]: r for r in read_csv(out / "artists.csv")}
        a = artists["a"]
        self.assertEqual(a["recording_count"], "2")
        self.assertEqual(a["named_recording_count"], "1")
        self.assertEqual(a["total_plays"], "140")
        self.assertEqual(a["top_track_listeners"], "90")
        # (50 + 90) / (10 + 90) = 1.4, not the median of 5.0 and 1.0
        self.assertAlmostEqual(float(a["replay"]), 1.4)
        self.assertEqual(len(artists), 3)

    def test_tracks_file_only_has_named_rows_at_artist_track_grain(self):
        self.write()
        _, out = self.build()
        tracks = read_csv(out / "tracks.csv")
        self.assertEqual(len(tracks), 5)
        self.assertNotIn("r2", {t["recording_mbid"] for t in tracks})
        shared = [t for t in tracks if t["recording_mbid"] == "r1"]
        self.assertEqual(sorted((t["artist_mbid"], t["plays"]) for t in shared), [("a", "50"), ("c", "8")])

    def test_title_versions_group_case_and_space_variants(self):
        self.write()
        _, out = self.build()
        versions = {t["recording_mbid"]: t["title_versions"] for t in read_csv(out / "tracks.csv")}
        self.assertEqual(versions["r4"], "2")
        self.assertEqual(versions["r5"], "2")
        self.assertEqual(versions["r3"], "1")

    def test_tag_variants_merge_without_duplicating_artists(self):
        self.write()
        report, out = self.build()
        tags = {t["tag_key"]: t for t in read_csv(out / "tags.csv")}
        synth = tags["synthpop"]
        self.assertEqual(synth["label"], "synthpop")  # used by 2 artists vs 1
        self.assertEqual(synth["artist_count"], "2")
        self.assertEqual(synth["total_votes"], "6")
        self.assertEqual(synth["is_genre"], "true")
        self.assertEqual(tags["british"]["is_genre"], "false")
        self.assertNotIn("rock", tags)  # artist z has no popularity rows
        links = read_csv(out / "artist_tags.csv")
        keys = [(r["artist_mbid"], r["tag_key"]) for r in links]
        self.assertEqual(len(keys), len(set(keys)))
        votes = {(r["artist_mbid"], r["tag_key"]): r["votes"] for r in links}
        self.assertEqual(votes[("a", "synthpop")], "4")
        self.assertEqual(report["tag_rows_without_popularity_artist"], 1)
        self.assertEqual(report["tagged_artists"], 2)
        self.assertEqual(report["untagged_artists"], 1)

    def test_coverage_counts(self):
        self.write()
        report, out = self.build()
        saved = json.loads((out / "coverage.json").read_text(encoding="utf-8"))
        self.assertEqual(saved, report)
        self.assertEqual(report["popularity_rows"], 6)
        self.assertEqual(report["named_rows"], 5)
        self.assertEqual(report["artists_total"], 3)
        self.assertEqual(report["artists_with_named_tracks"], 3)
        self.assertEqual(report["artist_credited_plays_total"], 358)

    def test_reach_curve_increases_and_expected_is_clamped(self):
        artists = [
            {"artist_mbid": str(i), "top_track_listeners": listeners, "replay": replay}
            for i, (listeners, replay) in enumerate(
                [(1, 1.0)] * 30 + [(10, 2.0)] * 30 + [(100, 3.0)] * 30 + [(1000, 4.0)] * 30
            )
        ]
        curve = builder.build_reach_curve(artists)
        xs = [x for x, _, _ in curve]
        self.assertEqual(xs, sorted(set(xs)))
        self.assertEqual(sum(n for _, _, n in curve), 120)
        self.assertAlmostEqual(builder.expected_from_curve(curve, 1), 1.0)
        self.assertAlmostEqual(builder.expected_from_curve(curve, 100000), 4.0)

    def test_tag_key(self):
        self.assertEqual(builder.tag_key("Synth-Pop"), builder.tag_key("synth pop"))
        self.assertEqual(builder.tag_key("r & b"), builder.tag_key("r&b"))
        self.assertEqual(builder.tag_key("drum n bass"), builder.tag_key("drum and bass"))
        self.assertEqual(builder.tag_key("rock 'n' roll"), builder.tag_key("rock and roll"))
        self.assertNotEqual(builder.tag_key("música popular"), builder.tag_key("msica popular"))

    def test_missing_input_file_is_named(self):
        self.write(votes=None)
        with self.assertRaisesRegex(FileNotFoundError, "artist_tag_votes.csv"):
            builder.build(self.dir)

    def test_missing_column_is_reported(self):
        self.write(pop="artist_mbid,recording_mbid,total_listen_count,track_name,artist_name\na,r1,1,x,A\n")
        with self.assertRaisesRegex(ValueError, "total_user_count"):
            builder.build(self.dir)

    def test_duplicate_artist_recording_pair_fails(self):
        self.write(pop=POP_HEADER + "a,r1,5,1,Hit,Artist A\na,r1,6,2,Hit,Artist A\n")
        with self.assertRaisesRegex(ValueError, "duplicate artist-recording"):
            builder.build(self.dir)

    def test_invalid_counts_fail(self):
        for bad in ("a,r1,x,1,Hit,A\n", "a,r1,5,0,Hit,A\n", "a,r1,1,5,Hit,A\n", "a,r1,1.5,1,Hit,A\n"):
            with self.subTest(row=bad):
                self.write(pop=POP_HEADER + bad)
                with self.assertRaises(ValueError):
                    builder.build(self.dir)

    def test_empty_popularity_file_fails(self):
        self.write(pop=POP_HEADER)
        with self.assertRaisesRegex(ValueError, "no data rows"):
            builder.build(self.dir)

    def test_tag_without_vote_count_fails(self):
        self.write(votes=VOTE_HEADER + "a,synth-pop,g1,3\n")
        with self.assertRaisesRegex(ValueError, "no vote count"):
            builder.build(self.dir)


if __name__ == "__main__":
    unittest.main()


EXTRA_POP = (
    POP_HEADER
    # artist a: top song r2 (unnamed) is also credited to b; r1 shared with b and placeholder v
    + "a,r1,50,10,Hit,Artist A\n"
    + "a,r2,90,30,,Artist A\n"
    + "b,r1,40,12,Hit,Artist B\n"
    + "b,r2,10,5,,Artist B\n"
    + "b,r3,10,10,Solo,Artist B\n"
    # placeholder v shares r1 and r4
    + "v,r1,5,5,Hit,Various Artists\n"
    + "v,r4,9,3,Comp,Various Artists\n"
    # artist c: two songs tied on plays and listeners
    + "c,r6,7,7,Bee,Artist C\n"
    + "c,r5,7,7,Ay,Artist C\n"
    + "c,r4,2,1,Comp,Artist C\n"
)
EXTRA_TAGS = TAG_HEADER + "v,special purpose artist,special purpose artist,\na,rock,rock,g1\n"
EXTRA_VOTES = VOTE_HEADER + "v,special purpose artist,,9\na,rock,g1,2\n"


class ExtrasTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        (self.dir / builder.POPULARITY_FILE).write_text(EXTRA_POP, encoding="utf-8")
        (self.dir / builder.TAGS_FILE).write_text(EXTRA_TAGS, encoding="utf-8")
        (self.dir / builder.VOTES_FILE).write_text(EXTRA_VOTES, encoding="utf-8")
        self.report = builder.build(self.dir)
        out = self.dir / "reach_replay"
        self.extras = {r["artist_mbid"]: r for r in read_csv(out / "artist_extras.csv")}
        self.collabs = read_csv(out / "collabs.csv")

    def tearDown(self):
        self.tmp.cleanup()

    def test_top_song_and_share(self):
        a = self.extras["a"]
        self.assertEqual(a["top_song_recording_mbid"], "r2")
        self.assertEqual(a["top_song_title"], "")
        self.assertEqual(a["top_song_plays"], "90")
        self.assertAlmostEqual(float(a["top_song_share"]), 90 / 140, places=5)
        b = self.extras["b"]
        self.assertEqual(b["top_song_recording_mbid"], "r1")
        self.assertEqual(b["top_song_title"], "Hit")
        self.assertAlmostEqual(float(b["top_song_share"]), 40 / 60, places=5)

    def test_top_song_tie_breaks_on_lower_recording_id(self):
        self.assertEqual(self.extras["c"]["top_song_recording_mbid"], "r5")

    def test_placeholders_are_flagged_and_left_out_of_shared_credits(self):
        self.assertEqual(self.extras["v"]["is_placeholder"], "true")
        self.assertEqual(self.extras["a"]["is_placeholder"], "false")
        self.assertEqual(self.report["placeholder_artists"], 1)
        self.assertEqual(self.extras["b"]["top_song_shared_with"], "Artist A")
        self.assertEqual(self.extras["b"]["top_song_shared_with_count"], "1")
        for row in self.collabs:
            self.assertNotIn("v", (row["artist_a_mbid"], row["artist_b_mbid"]))

    def test_collab_pairs_and_counts(self):
        pairs = {(r["artist_a_mbid"], r["artist_b_mbid"]): r["shared_songs"] for r in self.collabs}
        self.assertEqual(pairs, {("a", "b"): "2"})
        self.assertEqual(self.report["collab_pairs"], 1)
        self.assertEqual(self.extras["a"]["collaborator_count"], "1")
        self.assertEqual(self.extras["a"]["shared_song_count"], "2")
        self.assertEqual(self.extras["c"]["collaborator_count"], "0")
        self.assertEqual(self.extras["c"]["shared_song_count"], "0")
