import csv
import json
import tempfile
import unittest
from pathlib import Path

from cleaning_script import clean_data, load_recordings


ARTIST_1 = "11111111-1111-1111-1111-111111111111"
ARTIST_2 = "22222222-2222-2222-2222-222222222222"
RECORDING_1 = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
RECORDING_2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
GENRE_1 = "cccccccc-cccc-cccc-cccc-cccccccccccc"


class CleanDataTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary_directory.name)
        self.input_dir = self.root / "input"
        self.output_dir = self.root / "processed"
        (self.input_dir / "popularity").mkdir(parents=True)
        (self.input_dir / "metadata").mkdir(parents=True)

    def tearDown(self):
        self.temporary_directory.cleanup()

    def write_jsonl(self, relative_path, records):
        path = self.input_dir / relative_path
        with path.open("w", encoding="utf-8") as destination:
            for record in records:
                destination.write(json.dumps(record) + "\n")
        return path

    def write_popularity(self, rows):
        path = self.input_dir / "popularity" / "top_recording.csv"
        with path.open("w", encoding="utf-8", newline="") as destination:
            writer = csv.DictWriter(
                destination,
                fieldnames=(
                    "artist_mbid",
                    "recording_mbid",
                    "total_listen_count",
                    "total_user_count",
                ),
            )
            writer.writeheader()
            writer.writerows(rows)
        return path

    def read_csv(self, relative_path):
        with (self.output_dir / relative_path).open(
            "r", encoding="utf-8", newline=""
        ) as source:
            return list(csv.DictReader(source))

    def make_fixture(self):
        self.write_popularity(
            [
                {
                    "artist_mbid": f" {ARTIST_1} ",
                    "recording_mbid": f" {RECORDING_1} ",
                    "total_listen_count": "10",
                    "total_user_count": "4",
                },
                {
                    "artist_mbid": ARTIST_2,
                    "recording_mbid": RECORDING_2,
                    "total_listen_count": "-1",
                    "total_user_count": "not-a-number",
                },
            ]
        )
        self.write_jsonl(
            "metadata/recordings_cache.jsonl",
            [
                {
                    "recording_mbid": RECORDING_1,
                    "recording_data": {"name": "Known Track"},
                    "artist_mbids": [ARTIST_2],
                }
            ],
        )
        self.write_jsonl(
            "metadata/artists_cache.jsonl",
            [
                {
                    "artist_mbid": ARTIST_1,
                    "artist_data": {"name": "Known Artist"},
                    "tag_data": {
                        "artist": [
                            {
                                "tag": " Rock ",
                                "count": 25,
                                "genre_mbid": GENRE_1,
                                "artist_mbid": ARTIST_2,
                            },
                            {"tag": "rock", "count": 1},
                            {"tag": "Rock Music", "count": 3},
                        ]
                    },
                }
            ],
        )

    def test_left_joins_preserve_rows_and_missing_metadata(self):
        self.make_fixture()

        report = clean_data(self.input_dir, self.output_dir)
        rows = self.read_csv("dashboard_popularity.csv")

        self.assertEqual(len(rows), 2)
        self.assertEqual(report["popularity"]["input_rows"], 2)
        self.assertEqual(report["popularity"]["output_rows"], 2)
        self.assertEqual(rows[0]["artist_mbid"], ARTIST_1)
        self.assertEqual(rows[0]["recording_mbid"], RECORDING_1)
        self.assertEqual(rows[0]["track_name"], "Known Track")
        self.assertEqual(rows[0]["artist_name"], "Known Artist")
        self.assertEqual(rows[1]["track_name"], "")
        self.assertEqual(rows[1]["artist_name"], "")
        self.assertEqual(report["popularity"]["track_name_matches"], 1)
        self.assertEqual(report["popularity"]["artist_name_matches"], 1)
        self.assertEqual(report["popularity"]["invalid_total_listen_count"], 1)
        self.assertEqual(report["popularity"]["invalid_total_user_count"], 1)

    def test_artist_tags_are_flattened_normalized_and_deduplicated(self):
        self.make_fixture()

        report = clean_data(self.input_dir, self.output_dir)
        rows = self.read_csv("artist_genres.csv")

        self.assertEqual(len(rows), 2)
        self.assertEqual([row["normalized_tag"] for row in rows], ["rock", "rock music"])
        self.assertEqual(rows[0]["tag"], " Rock ")
        self.assertEqual(rows[0]["artist_mbid"], ARTIST_1)
        self.assertEqual(rows[0]["genre_mbid"], GENRE_1)
        self.assertNotIn("count", rows[0])
        self.assertEqual(report["artists_cache"]["duplicate_artist_tag"], 1)
        # The parent cache ID, not a nested tag ID, owns the bridge row.
        self.assertNotIn(ARTIST_2, {row["artist_mbid"] for row in rows})

    def test_popularity_duplicate_pairs_are_reported_not_dropped(self):
        duplicate_row = {
            "artist_mbid": ARTIST_1,
            "recording_mbid": RECORDING_1,
            "total_listen_count": "1",
            "total_user_count": "1",
        }
        self.write_popularity([duplicate_row, duplicate_row])
        self.write_jsonl("metadata/recordings_cache.jsonl", [])
        self.write_jsonl("metadata/artists_cache.jsonl", [])

        report = clean_data(self.input_dir, self.output_dir)

        self.assertEqual(len(self.read_csv("dashboard_popularity.csv")), 2)
        self.assertEqual(
            report["popularity"]["duplicate_artist_recording_pairs"], 1
        )

    def test_duplicate_recording_lookup_key_fails_many_to_one_validation(self):
        path = self.write_jsonl(
            "metadata/recordings_cache.jsonl",
            [
                {"recording_mbid": RECORDING_1, "recording_data": {"name": "A"}},
                {
                    "recording_mbid": f" {RECORDING_1} ",
                    "recording_data": {"name": "B"},
                },
            ],
        )

        with self.assertRaisesRegex(ValueError, "many-to-one safe"):
            load_recordings(path)


if __name__ == "__main__":
    unittest.main()
