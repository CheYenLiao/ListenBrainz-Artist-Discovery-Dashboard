# ListenBrainz Cleaning Rules Contract

## Purpose and scope

This contract documents how the raw ListenBrainz files are transformed into
analysis-ready tables. Cleaning prepares the data for later aggregation and
dashboard work; it does not calculate final artist popularity scores, rankings,
or genre-level summaries.

The two prepared outputs are:

- `processed/dashboard_popularity.csv`: one row for every source
  artist/recording popularity row, with track and artist names where available.
- `processed/artist_genres.csv`: one row for every distinct normalized
  artist/tag relationship.

## Cleaning rules

| Area | Cleaning rule | How it is handled | Reason |
|---|---|---|---|
| Source protection | Never overwrite or edit original data files. | All inputs are opened read-only. New files are written under `processed/`; temporary files are atomically renamed when complete. | Preserves source data for audit, reruns, and recovery from interrupted writes. |
| Base-table grain | Use `top_recording.csv` as the base table, with one row per `(artist_mbid, recording_mbid)`. | Every popularity row is written to `dashboard_popularity.csv`; metadata never determines whether a row is retained. | Keeps the output aligned with the source popularity data and its row meaning. |
| Source columns | Retain all four popularity fields. | The output keeps `artist_mbid`, `recording_mbid`, `total_listen_count`, and `total_user_count`, then adds `track_name` and `artist_name`. | Preserves source measures and IDs needed for analysis and dashboard display. |
| Popularity duplicates | Do not silently remove duplicate popularity rows. | Duplicate `(artist_mbid, recording_mbid)` pairs are counted and reported, but all rows remain in the output. | Avoids silently changing totals or discarding source evidence. |
| Recording lookup duplicates | Recording lookup keys must be unique for a many-to-one join. | Duplicate `recording_mbid` values after whitespace trimming raise an error instead of producing an ambiguous join. | Prevents metadata duplicates from multiplying rows or selecting an arbitrary title. |
| Artist lookup duplicates | Artist lookup keys must be unique for a many-to-one join. | Duplicate `artist_mbid` values after whitespace trimming raise an error. | Prevents ambiguous artist names and row multiplication. |
| Join type | Preserve popularity rows that have no cached metadata. | Both metadata joins are left joins. Unmatched names become empty CSV fields; rows are never dropped. | Metadata caches cover only part of the popularity data, so inner joins would discard many records. |
| Recording join key | Join track names using `recording_mbid`. | Only `recording_mbid` and `recording_data.name` are extracted from `recordings_cache.jsonl`. | `recording_mbid` identifies recordings across these sources. |
| Artist join key | Use the artist ID from `top_recording.csv`, not the recording cache's artist list. | `top_recording.artist_mbid` is joined directly to `artists_cache.artist_mbid`. The recording cache's `artist_mbids` field is ignored. | Keeps the popularity row's artist attribution authoritative and avoids known cross-source discrepancies. |
| Join validation | Validate lookups as many-to-one and ensure the base-table grain is unchanged. | Lookup-key uniqueness is checked, and the script asserts that output popularity rows equal input popularity rows. | Detects bad joins before they inflate or shrink the dashboard dataset. |
| Track-name mismatch | Most recording IDs will not have a cached name. | Missing track names are left blank and match coverage is printed. | Makes limited title coverage visible without losing popularity data. |
| Artist-name mismatch | Preserve rows even if no artist name is available. | Missing or non-string artist names produce an empty output field. Artist-name coverage is reported. | Keeps the fact table complete while showing metadata coverage. |
| Missing names | Do not invent readable names. | Missing, blank, or non-string names are reported and written as empty cells rather than placeholders such as `Unknown`. | Prevents fabricated values from being mistaken for source metadata. |
| ID data type | Keep MusicBrainz IDs as strings. | CSV IDs remain strings. JSON ID values are converted to strings only for consistent validation and lookup handling. | IDs are labels, not quantities; numeric conversion could corrupt them. |
| ID whitespace | Trim surrounding whitespace only in the cleaned output. | Leading and trailing whitespace is removed from artist, recording, and genre MBIDs. Original files remain unchanged. | Enables consistent matching while preserving raw sources. |
| ID validation | Validate ID format. | IDs are checked against the UUID-shaped MusicBrainz format. Invalid IDs are reported rather than causing popularity rows to be dropped. | Catches malformed join keys without silently losing rows. |
| Count conversion | Check that listen and user counts are numeric. | Counts are parsed temporarily with `Decimal` for validation. The original CSV text is retained in the output; values are not rounded or reformatted. | Verifies count values without unintended precision or formatting changes. |
| Negative counts | Listen and user counts must be nonnegative. | Negative values are reported as invalid but remain in the output for auditability. | Negative listening or user totals are invalid, but retaining them supports investigation. |
| Zero counts | Zero is a valid nonnegative count. | `0` passes validation and remains `0` in the output. Zero is not treated as missing or replaced. | Zero is a valid measurement and differs from an unknown value. |
| Missing counts | Do not silently convert missing counts to zero. | Blank counts fail validation, are reported, and remain blank. No zero imputation is performed. | Prevents unknown counts from being misrepresented as no listens or users. |
| Non-finite counts | Values such as `NaN` and infinity are not valid counts. | Count validation requires a finite `Decimal`; non-finite values are reported as invalid. | Such values cannot represent meaningful finite totals. |
| Invalid popularity values | Report invalid rows instead of silently discarding them. | Invalid ID/count counters are printed. Popularity rows remain in the generated table. | Preserves source evidence while surfacing data-quality problems. |
| JSONL processing | Stream JSONL line by line and extract only required fields. | Both metadata files are read one line at a time. Large nested release and relationship structures are not retained. | Keeps memory use manageable and limits processing to dashboard needs. |
| Malformed JSON | Report malformed JSON rather than silently accepting it. | Blank, malformed, and non-object JSONL lines are counted. Malformed objects cannot be joined and are skipped from the lookup. | Makes unusable metadata visible while preventing parse failures from corrupting joins. |
| Artist-tag source | Use only `tag_data.artist[]`. | Recording and release-group tag arrays are ignored. Each artist-level tag becomes a candidate bridge row. | The dashboard needs artist-level genres, not track- or release-level genres. |
| Tag ownership | Key tags by the artist cache record's `artist_mbid`. | Nested `tag_data.artist[].artist_mbid` values are not used as the bridge key. | Ensures each tag is associated with its containing artist record. |
| Empty tag lists | Some artists legitimately have no tags. | Empty tag lists produce no `artist_genres.csv` rows and do not affect popularity rows. | Avoids inventing genres or excluding otherwise valid artists. |
| Raw tag preservation | Preserve original tag text. | The `tag` column keeps the source tag exactly, including original case and surrounding whitespace. | Retains provenance and allows review of the original label. |
| Tag normalization | Add a normalized filter value by trimming and case-normalizing. | `normalized_tag` uses `tag.strip().casefold()`. For example, ` Rock ` becomes `rock`. | Provides a consistent basic filter key without changing the source label. |
| Tag synonyms | Do not merge similar but distinct tags without an explicit mapping. | `rock` and `rock music` remain separate filter values. No stemming, synonym mapping, or fuzzy matching is applied. | Avoids unsupported assumptions about genre equivalence. |
| Tag duplicates | Deduplicate only the artist/tag bridge. | `artist_genres.csv` is deduplicated by `(artist_mbid, normalized_tag)`. Popularity rows are not affected. | Removes duplicate filter relationships without changing popularity measurements. |
| Duplicate tag representation | Preserve a deterministic raw label when normalized tags collide. | The first raw tag text is retained. If it lacks `genre_mbid` and a duplicate supplies one, the missing genre ID is filled. | Produces reproducible output while retaining available metadata. |
| Conflicting genre IDs | Report conflicting genre IDs for the same normalized artist/tag key. | Conflicts are counted; the first nonempty genre ID is retained. | Makes inconsistent reference metadata visible and resolves output deterministically. |
| Optional genre ID | `genre_mbid` is optional. | Missing genre IDs are written as empty cells. Present IDs are whitespace-trimmed and validated. | Keeps tags usable even when no standardized genre identifier exists. |
| Tag `count` | Keep it only if useful, explain it, and never treat it as popularity. | It is omitted. It represents tag metadata evidence or usage, not listens or listeners. | Avoids confusing tag evidence with ListenBrainz popularity metrics. |
| Genre-table separation | Do not attach multiple artist tags directly to popularity rows. | Tags are written to `artist_genres.csv`, preventing listening counts from being duplicated once per tag. | Keeps popularity totals at their original grain when the dashboard filters by genre. |
| Release-group exclusion | Do not use release-group data. | Release-group cache fields and tables are never read or extracted. | Release details are outside the agreed dashboard scope. |
| Date/year exclusion | Do not use release dates or years. | No date or year fields are extracted. | Release chronology is not needed for the agreed dashboard. |
| Location exclusion | Do not use artist locations. | Artist area/location fields are ignored. | Location is outside the agreed dashboard scope. |
| Parquet exclusion | Do not use `release_group_genre.parquet`. | The script only opens the three explicitly approved CSV/JSONL inputs. | Avoids relying on an unapproved, recording-level genre source. |
| Output location | Write generated data into a separate `processed/` directory. | Outputs are `dashboard_popularity.csv` and `artist_genres.csv`. | Separates derived data from the original inputs. |
| Configurable paths | Use project-relative defaults and support alternate directories. | The script resolves defaults relative to `clean_data.py` and provides `--input-dir` and `--output-dir`. | Makes the script portable and reproducible across machines. |
| Reporting | Print row counts, duplicates, invalid values, and join coverage. | The run summary reports input/output counts, lookup counts, duplicate checks, invalid values, missing names, tag issues, and name coverage. | Allows users to verify what the script did and spot data issues. |
| Testing | Tests must not require the full data dump. | Temporary CSV/JSONL fixtures exercise row preservation, missing metadata, left joins, whitespace trimming, invalid counts, tag flattening, tag deduplication, and duplicate lookup rejection. | Keeps tests fast and reproducible while covering important behavior. |

## Validation checks: expected and actual outcomes

Actual full-data outcomes below are from running `python3 clean_data.py` on the
workspace data. Fixture outcomes are from running
`python3 -m unittest discover -s tests -v`.

| Check | Expected outcome | Actual outcome | Status |
|---|---|---|---|
| Popularity input row count | 1,124,225 data rows. | 1,124,225 rows read. | Pass |
| Popularity output row preservation | Output row count must exactly equal input row count. | 1,124,225 rows written; difference: 0. | Pass |
| Popularity key duplicates | Report duplicates and retain rows; known source expectation is 0 duplicate `(artist_mbid, recording_mbid)` pairs. | 0 duplicate pairs. | Pass |
| Popularity artist MBID validity | All values should be UUID-shaped after trimming. | 0 invalid artist MBIDs. | Pass |
| Popularity recording MBID validity | All values should be UUID-shaped after trimming. | 0 invalid recording MBIDs. | Pass |
| Listen-count validity | Values must be finite, numeric, and nonnegative; invalid values must be reported rather than dropped. | 0 invalid listen counts. | Pass |
| User-count validity | Values must be finite, numeric, and nonnegative; invalid values must be reported rather than dropped. | 0 invalid user counts. | Pass |
| Zero handling | Zero must be accepted as nonnegative and must not be interpreted as missing. | The validator uses `value >= 0`; the full run had 0 invalid counts. Exact zero frequency was not separately profiled. | Pass |
| Missing-count handling | Blank values must be invalid and must not be converted to zero. | Implemented by numeric validation; the fixture test confirms invalid count values are reported without row loss. | Pass |
| Recording-cache object count | 450,279 JSON objects. | 450,279 objects read. | Pass |
| Recording-cache key uniqueness | `recording_mbid` must be unique after trimming. | 0 duplicate recording MBIDs. | Pass |
| Recording-cache MBID validity | All recording lookup IDs should be UUID-shaped. | 0 invalid recording-cache MBIDs. | Pass |
| Recording-cache names | Missing/non-string names must be counted and represented as blanks. | 0 missing recording names within cache objects. | Pass |
| Recording-cache JSON validity | Invalid or non-object lines must be reported. | 0 invalid JSON lines and 0 non-object lines. | Pass |
| Artist-cache object count | 5,549 JSON objects. | 5,549 objects read. | Pass |
| Artist-cache key uniqueness | `artist_mbid` must be unique after trimming. | 0 duplicate artist MBIDs. | Pass |
| Artist-cache MBID validity | All artist lookup IDs should be UUID-shaped. | 0 invalid artist-cache MBIDs. | Pass |
| Artist-cache names | Missing/non-string names must be counted and represented as blanks. | 0 missing artist names within cache objects. | Pass |
| Artist-cache JSON validity | Invalid or non-object lines must be reported. | 0 invalid JSON lines and 0 non-object lines. | Pass |
| Recording join cardinality | Join must be many-to-one and must not add or remove popularity rows. | Lookup was unique and all 1,124,225 popularity rows were preserved. | Pass |
| Recording-name coverage | Known expectation is approximately 117,444 matched popularity rows, about 10.4%; unmatched rows must remain. | 117,444 of 1,124,225 rows matched, or 10.45%; unmatched rows contain blank `track_name`. | Pass |
| Artist join key | Use the popularity table's `artist_mbid`; ignore the recording cache's artist list. | Implemented and exercised by a fixture whose recording artist list intentionally disagrees. | Pass |
| Artist join cardinality | Join must be many-to-one and must not add or remove popularity rows. | Lookup was unique and all 1,124,225 popularity rows were preserved. | Pass |
| Artist-name coverage | Coverage must be reported and unmatched rows must remain; no fixed percentage is required. | 1,124,225 of 1,124,225 rows matched, or 100.00%. | Pass |
| ID whitespace handling | Join keys must be trimmed in cleaned output without changing source files. | Fixture with whitespace-padded IDs joined correctly and produced trimmed output IDs. | Pass |
| Left-join missing metadata behavior | A missing recording or artist lookup must produce blank names without dropping the popularity row. | Fixture retained both rows and left unmatched name fields blank. | Pass |
| Duplicate lookup rejection | Duplicate lookup IDs after trimming must fail many-to-one validation. | Fixture with duplicate trimmed recording IDs raised the expected validation error. | Pass |
| Artist tag rows read | Every valid `tag_data.artist[]` entry should be considered. | 16,382 tag entries read. | Pass |
| Artist tag bridge output | Produce one row per distinct `(artist_mbid, normalized_tag)`. | 16,382 rows written. | Pass |
| Normalized artist-tag duplicates | Duplicates must be collapsed and counted. | 0 duplicates in the full data; fixture collapsed ` Rock ` and `rock` into one relationship. | Pass |
| Invalid tag entries | Invalid or empty tag entries must be reported and omitted from the bridge. | 0 invalid tag entries. | Pass |
| Genre MBID validity | Present genre IDs must be UUID-shaped; missing IDs are allowed. | 0 invalid genre MBIDs. | Pass |
| Conflicting genre IDs | Conflicts for the same artist/normalized-tag key must be reported. | 0 conflicting genre MBIDs. | Pass |
| Synonym separation | Similar labels must remain distinct without an explicit mapping. | Fixture retained `rock` and `rock music` as separate normalized tags. | Pass |
| Tag-count exclusion | Tag `count` must not appear in the bridge or be interpreted as listening popularity. | `artist_genres.csv` has only `artist_mbid`, `tag`, `normalized_tag`, and `genre_mbid`. | Pass |
| Output separation | Popularity and genre relationships must remain separate to prevent tag-driven count duplication. | Two separate CSV outputs were produced under `processed/`. | Pass |
| Automated fixture tests | All small tests must pass without the full dump. | 4 of 4 tests passed. | Pass |

## Downstream aggregation boundary

The cleaning outputs preserve recording-level popularity. Artist-level totals,
popularity rankings, and filtered dashboard summaries are intentionally
calculated after cleaning. When genre filtering is added, it should use
`artist_mbid` as a filter or semi-join rather than permanently expanding every
popularity row once per artist tag.
