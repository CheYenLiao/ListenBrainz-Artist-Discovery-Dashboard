export const DATA_FILES = [
  "artists.csv", "tags.csv", "artist_tags.csv", "reach_curve.csv", "coverage.json", "tracks.csv",
];

export const FILE_SCHEMAS = {
  "artists.csv": [
    "artist_mbid", "artist_name", "recording_count", "named_recording_count", "total_plays",
    "summed_track_listeners", "top_track_listeners", "replay", "expected_replay", "replay_vs_expected",
  ],
  "tracks.csv": [
    "artist_mbid", "recording_mbid", "track_name", "listeners", "plays", "replay", "title_versions",
  ],
  "tags.csv": ["tag_key", "label", "artist_count", "total_votes", "is_genre", "variants"],
  "artist_tags.csv": ["artist_mbid", "tag_key", "votes"],
  "reach_curve.csv": ["top_track_listeners", "expected_replay"],
  "artist_extras.csv": [
    "artist_mbid", "is_placeholder", "top_song_recording_mbid", "top_song_title",
    "top_song_plays", "top_song_share", "top_song_shared_with",
    "top_song_shared_with_count", "collaborator_count", "shared_song_count",
  ],
  "collabs.csv": ["artist_a_mbid", "artist_b_mbid", "shared_songs"],
};

export const COVERAGE_FIELDS = [
  "popularity_rows", "named_rows", "artists_total", "artists_with_named_tracks", "tagged_artists",
  "placeholder_artists", "collab_pairs", "default_min_top_track_listeners", "artists_meeting_default_min",
];

export const DEFAULT_FILTERS = Object.freeze({
  tag: "", genresOnly: true, showRareTags: false, minTagVotes: 1, minAudience: 20,
  reachLine: 400, replayLine: 1, yMode: "relative", sort: "reach-desc",
});

export const PAGE_METADATA = Object.freeze({
  home: Object.freeze({ key: "home", name: "Home", href: "./", labelColor: "var(--color-home-label)", onShelf: true }),
  hits: Object.freeze({ key: "hits", name: "Hits vs. catalog", href: "./hits.html", labelColor: "var(--color-hits-label)", onShelf: true }),
  collab: Object.freeze({ key: "collab", name: "Collab map", href: "./collab.html", labelColor: "var(--color-collab-label)", onShelf: true }),
  numbers: Object.freeze({ key: "numbers", name: "How the numbers work", href: "./numbers.html", labelColor: "var(--color-numbers-label)", onShelf: true }),
  artists: Object.freeze({ key: "artists", name: "Artists", href: "./artists.html", labelColor: "var(--color-artists-label)", onShelf: false }),
});

export const STORY_LAST_STEP = 6;
export const SLIDER_SLIDE_COUNT = 5;
export const HIT_TRY_ARTISTS = Object.freeze(["Taylor Swift", "Icona Pop", "Kyla"]);

export function clampSliderIndex(index) {
  return Math.min(SLIDER_SLIDE_COUNT - 1, Math.max(0, Math.trunc(Number(index) || 0)));
}

export function sliderCounter(index) {
  return `${clampSliderIndex(index) + 1} of ${SLIDER_SLIDE_COUNT}`;
}

export function moveSlider(index, action, target = index) {
  const current = clampSliderIndex(index);
  if (action === "previous") return clampSliderIndex(current - 1);
  if (action === "next") return clampSliderIndex(current + 1);
  if (action === "dot") return clampSliderIndex(target);
  throw new Error(`Unknown slider action: ${action}`);
}

export function shelfInitiallyOpen(pageKey) {
  return pageKey === "home";
}

export function floatingMenuVisible(cornerInView) {
  return !Boolean(cornerInView);
}

export function floatingMenuClickState() {
  return Object.freeze({ scrollTop: 0, openShelf: true, focusCorner: true });
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { value += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else value += character;
    } else if (character === '"') {
      if (value) throw new Error("Malformed CSV: quote appears inside an unquoted field");
      quoted = true;
    } else if (character === ",") {
      row.push(value);
      value = "";
    } else if (character === "\n") {
      row.push(value.replace(/\r$/, ""));
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      value = "";
    } else value += character;
  }
  if (quoted) throw new Error("Malformed CSV: an opening quote is not closed");
  if (value || row.length) {
    row.push(value.replace(/\r$/, ""));
    rows.push(row);
  }
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows.shift().map((header) => header.replace(/^\uFEFF/, "").trim());
  if (new Set(headers).size !== headers.length) throw new Error("Malformed CSV: duplicate header names");
  const records = rows.map((cells, index) => {
    if (cells.length !== headers.length) {
      throw new Error(`Malformed CSV row ${index + 2}: expected ${headers.length} fields, found ${cells.length}`);
    }
    return Object.fromEntries(headers.map((header, column) => [header, cells[column]]));
  });
  return { headers, records };
}

export function validateHeaders(file, headers, required = FILE_SCHEMAS[file]) {
  if (!required) throw new Error(`No schema is defined for ${file}`);
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`${file} is missing required columns: ${missing.join(", ")}`);
}

export function validateDataFiles(files) {
  const names = files instanceof Map ? new Set(files.keys()) : new Set(Object.keys(files));
  const missing = DATA_FILES.filter((file) => !names.has(file));
  if (missing.length) {
    throw new Error(`Missing dashboard data: ${missing.join(", ")}. Run python3 build_reach_replay_data.py.`);
  }
  return true;
}

function numberValue(value, context, { integer = false, positive = false } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) throw new Error(`Invalid number in ${context}: blank value`);
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 0 || (positive && number <= 0) || (integer && !Number.isInteger(number))) {
    throw new Error(`Invalid number in ${context}: ${value}`);
  }
  return number;
}

function booleanValue(value, context) {
  const normalized = String(value).trim().toLowerCase();
  if (normalized !== "true" && normalized !== "false") throw new Error(`Invalid boolean in ${context}: ${value}`);
  return normalized === "true";
}

function uniqueId(row, field, file, seen) {
  const id = String(row[field] ?? "").trim();
  if (!id) throw new Error(`${file} contains a blank ${field}`);
  if (seen.has(id)) throw new Error(`${file} contains duplicate ${field} ${id}`);
  seen.add(id);
  return id;
}

export function validateCoverage(coverage) {
  for (const field of COVERAGE_FIELDS) numberValue(coverage?.[field], `coverage.json ${field}`, { integer: true });
  return coverage;
}

export function buildModel({ artists, tags, artistTags, curve, coverage }) {
  validateCoverage(coverage);
  const artistsById = new Map();
  const artistIds = new Set();
  for (const row of artists) {
    const id = uniqueId(row, "artist_mbid", "artists.csv", artistIds);
    const name = String(row.artist_name ?? "").trim();
    if (!name) throw new Error(`artists.csv contains a blank artist_name for ${id}`);
    const artist = {
      id, name,
      recordingCount: numberValue(row.recording_count, `recording_count for ${id}`, { integer: true }),
      namedRecordingCount: numberValue(row.named_recording_count, `named_recording_count for ${id}`, { integer: true }),
      totalPlays: numberValue(row.total_plays, `total_plays for ${id}`, { integer: true }),
      topTrackListeners: numberValue(row.top_track_listeners, `top_track_listeners for ${id}`, { integer: true, positive: true }),
      replay: numberValue(row.replay, `replay for ${id}`, { positive: true }),
      expectedReplay: numberValue(row.expected_replay, `expected_replay for ${id}`, { positive: true }),
      replayVsExpected: numberValue(row.replay_vs_expected, `replay_vs_expected for ${id}`, { positive: true }),
    };
    if (artist.namedRecordingCount > artist.recordingCount) {
      throw new Error(`artists.csv named_recording_count exceeds recording_count for ${id}`);
    }
    artistsById.set(id, artist);
  }

  const tagsByKey = new Map();
  const tagKeys = new Set();
  for (const row of tags) {
    const key = uniqueId(row, "tag_key", "tags.csv", tagKeys);
    const label = String(row.label ?? "").trim();
    if (!label) throw new Error(`tags.csv contains a blank label for ${key}`);
    tagsByKey.set(key, {
      key, label,
      artistCount: numberValue(row.artist_count, `artist_count for ${key}`, { integer: true }),
      totalVotes: numberValue(row.total_votes, `total_votes for ${key}`, { integer: true }),
      isGenre: booleanValue(row.is_genre, `is_genre for ${key}`),
      variants: String(row.variants ?? "").split("|").map((variant) => variant.trim()).filter(Boolean),
    });
  }

  const tagsByArtist = new Map();
  const artistsByTag = new Map();
  const seenLinks = new Set();
  for (const row of artistTags) {
    const artistId = String(row.artist_mbid ?? "").trim();
    const tagKey = String(row.tag_key ?? "").trim();
    const linkKey = `${artistId}\u0000${tagKey}`;
    if (!artistsById.has(artistId)) throw new Error(`artist_tags.csv references unknown artist ${artistId}`);
    if (!tagsByKey.has(tagKey)) throw new Error(`artist_tags.csv references unknown tag ${tagKey}`);
    if (seenLinks.has(linkKey)) throw new Error(`artist_tags.csv contains duplicate artist/tag ${artistId}/${tagKey}`);
    seenLinks.add(linkKey);
    const link = { artistId, tagKey, votes: numberValue(row.votes, `votes for ${linkKey}`, { integer: true, positive: true }) };
    if (!tagsByArtist.has(artistId)) tagsByArtist.set(artistId, []);
    if (!artistsByTag.has(tagKey)) artistsByTag.set(tagKey, new Map());
    tagsByArtist.get(artistId).push(link);
    artistsByTag.get(tagKey).set(artistId, link.votes);
  }
  for (const links of tagsByArtist.values()) links.sort((a, b) => b.votes - a.votes || a.tagKey.localeCompare(b.tagKey));

  const reachCurve = curve.map((row, index) => ({
    listeners: numberValue(row.top_track_listeners, `reach_curve.csv row ${index + 2} listeners`, { positive: true }),
    expectedReplay: numberValue(row.expected_replay, `reach_curve.csv row ${index + 2} expected_replay`, { positive: true }),
  })).sort((a, b) => a.listeners - b.listeners);
  if (!reachCurve.length) throw new Error("reach_curve.csv has no data rows");

  return {
    artists: [...artistsById.values()], artistsById, tags: [...tagsByKey.values()], tagsByKey,
    tagsByArtist, artistsByTag, reachCurve, coverage: { ...coverage }, tracksByArtist: null,
  };
}

export function buildTrackIndex(rows, artistsById) {
  const tracksByArtist = new Map();
  const seen = new Set();
  for (const row of rows) {
    const artistId = String(row.artist_mbid ?? "").trim();
    const recordingId = String(row.recording_mbid ?? "").trim();
    const key = `${artistId}\u0000${recordingId}`;
    if (!artistsById.has(artistId)) throw new Error(`tracks.csv references unknown artist ${artistId}`);
    if (!recordingId) throw new Error(`tracks.csv contains a blank recording_mbid for ${artistId}`);
    if (seen.has(key)) throw new Error(`tracks.csv contains duplicate artist-recording pair ${key}`);
    seen.add(key);
    const track = {
      artistId, recordingId, name: String(row.track_name ?? "").trim(),
      listeners: numberValue(row.listeners, `listeners for ${key}`, { integer: true, positive: true }),
      plays: numberValue(row.plays, `plays for ${key}`, { integer: true, positive: true }),
      replay: numberValue(row.replay, `replay for ${key}`, { positive: true }),
      titleVersions: numberValue(row.title_versions, `title_versions for ${key}`, { integer: true, positive: true }),
    };
    if (!track.name) throw new Error(`tracks.csv contains a blank track_name for ${key}`);
    if (!tracksByArtist.has(artistId)) tracksByArtist.set(artistId, []);
    tracksByArtist.get(artistId).push(track);
  }
  return tracksByArtist;
}

export function buildArtistExtrasIndex(rows, artistsById) {
  const extrasByArtist = new Map();
  for (const row of rows) {
    const artistId = String(row.artist_mbid ?? "").trim();
    if (!artistsById.has(artistId)) throw new Error(`artist_extras.csv references unknown artist ${artistId}`);
    if (extrasByArtist.has(artistId)) throw new Error(`artist_extras.csv contains duplicate artist_mbid ${artistId}`);
    const sharedWith = String(row.top_song_shared_with ?? "").split("|").map((name) => name.trim()).filter(Boolean);
    extrasByArtist.set(artistId, {
      artistId,
      isPlaceholder: booleanValue(row.is_placeholder, `is_placeholder for ${artistId}`),
      topSongRecordingId: String(row.top_song_recording_mbid ?? "").trim(),
      topSongTitle: String(row.top_song_title ?? "").trim(),
      topSongPlays: numberValue(row.top_song_plays, `top_song_plays for ${artistId}`, { integer: true }),
      topSongShare: numberValue(row.top_song_share, `top_song_share for ${artistId}`),
      topSongSharedWith: sharedWith,
      topSongSharedWithCount: numberValue(row.top_song_shared_with_count, `top_song_shared_with_count for ${artistId}`, { integer: true }),
      collaboratorCount: numberValue(row.collaborator_count, `collaborator_count for ${artistId}`, { integer: true }),
      sharedSongCount: numberValue(row.shared_song_count, `shared_song_count for ${artistId}`, { integer: true }),
    });
    if (extrasByArtist.get(artistId).topSongShare > 1) throw new Error(`top_song_share for ${artistId} is greater than 1`);
  }
  return extrasByArtist;
}

export function buildCollabIndex(rows, artistsById, extrasByArtist = new Map()) {
  const collabsByArtist = new Map();
  const seen = new Set();
  for (const row of rows) {
    const artistA = String(row.artist_a_mbid ?? "").trim();
    const artistB = String(row.artist_b_mbid ?? "").trim();
    if (!artistsById.has(artistA) || !artistsById.has(artistB)) throw new Error(`collabs.csv references an unknown artist: ${artistA}, ${artistB}`);
    if (!artistA || !artistB || artistA >= artistB) throw new Error(`collabs.csv pair is not sorted: ${artistA}, ${artistB}`);
    const key = `${artistA}\u0000${artistB}`;
    if (seen.has(key)) throw new Error(`collabs.csv contains duplicate pair ${artistA}/${artistB}`);
    if (extrasByArtist.get(artistA)?.isPlaceholder || extrasByArtist.get(artistB)?.isPlaceholder) {
      throw new Error(`collabs.csv contains placeholder artist ${artistA}/${artistB}`);
    }
    seen.add(key);
    const sharedSongs = numberValue(row.shared_songs, `shared_songs for ${artistA}/${artistB}`, { integer: true, positive: true });
    if (!collabsByArtist.has(artistA)) collabsByArtist.set(artistA, []);
    if (!collabsByArtist.has(artistB)) collabsByArtist.set(artistB, []);
    collabsByArtist.get(artistA).push({ artistId: artistB, sharedSongs });
    collabsByArtist.get(artistB).push({ artistId: artistA, sharedSongs });
  }
  for (const links of collabsByArtist.values()) links.sort((a, b) => b.sharedSongs - a.sharedSongs || artistsById.get(a.artistId).name.localeCompare(artistsById.get(b.artistId).name));
  return collabsByArtist;
}

export function filterArtists(model, filters = {}) {
  const selected = { ...DEFAULT_FILTERS, ...filters };
  const allowedByTag = selected.tag ? model.artistsByTag.get(selected.tag) ?? new Map() : null;
  const allowedSegments = selected.segments ? new Set(selected.segments) : null;
  const search = normalizeSearch(selected.search ?? "");
  let hiddenByAudience = 0;
  const artists = [];
  for (const artist of model.artists) {
    if (artist.topTrackListeners < selected.minAudience) { hiddenByAudience += 1; continue; }
    if (allowedByTag && (allowedByTag.get(artist.id) ?? 0) < selected.minTagVotes) continue;
    if (allowedSegments && !allowedSegments.has(segmentArtist(artist, selected.reachLine, selected.replayLine))) continue;
    if (search && !normalizeSearch(artist.name).includes(search)) continue;
    artists.push(artist);
  }
  return { artists, hiddenByAudience, untaggedHiddenByTag: selected.tag ? model.coverage.untagged_artists ?? 0 : 0 };
}

export function segmentArtist(artist, reachLine = DEFAULT_FILTERS.reachLine, replayLine = DEFAULT_FILTERS.replayLine) {
  const broad = artist.topTrackListeners >= reachLine;
  const high = artist.replayVsExpected >= replayLine;
  if (broad && high) return "broad-high";
  if (broad) return "broad-low";
  if (high) return "niche-high";
  return "niche-low";
}

export const SEGMENT_LABELS = Object.freeze({
  "broad-high": "Broad reach, high replay", "broad-low": "Broad reach, low replay",
  "niche-high": "Niche, high replay", "niche-low": "Niche, low replay",
});

export function segmentCounts(artists, reachLine, replayLine) {
  const counts = Object.fromEntries(Object.keys(SEGMENT_LABELS).map((key) => [key, 0]));
  for (const artist of artists) counts[segmentArtist(artist, reachLine, replayLine)] += 1;
  return counts;
}

const artistSorters = {
  "name-asc": (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  "name-desc": (a, b) => b.name.localeCompare(a.name) || b.id.localeCompare(a.id),
  "reach-asc": (a, b) => a.topTrackListeners - b.topTrackListeners || a.name.localeCompare(b.name),
  "reach-desc": (a, b) => b.topTrackListeners - a.topTrackListeners || a.name.localeCompare(b.name),
  "replay-asc": (a, b) => a.replay - b.replay || a.name.localeCompare(b.name),
  "replay-desc": (a, b) => b.replay - a.replay || a.name.localeCompare(b.name),
  "relative-asc": (a, b) => a.replayVsExpected - b.replayVsExpected || a.name.localeCompare(b.name),
  "relative-desc": (a, b) => b.replayVsExpected - a.replayVsExpected || a.name.localeCompare(b.name),
  "recordings-asc": (a, b) => a.recordingCount - b.recordingCount || a.name.localeCompare(b.name),
  "recordings-desc": (a, b) => b.recordingCount - a.recordingCount || a.name.localeCompare(b.name),
};

export function sortArtists(artists, sort = DEFAULT_FILTERS.sort) {
  return [...artists].sort(artistSorters[sort] ?? artistSorters[DEFAULT_FILTERS.sort]);
}

export function topTagsForArtist(model, artistId, limit = 3) {
  return (model.tagsByArtist.get(artistId) ?? []).slice(0, limit).map((link) => ({ ...model.tagsByKey.get(link.tagKey), votes: link.votes }));
}

export function availableTagOptions(model, { genresOnly = true, showRareTags = false, query = "" } = {}) {
  const needle = normalizeSearch(query.trim());
  return model.tags.filter((tag) => (
    (!genresOnly || tag.isGenre) && (showRareTags || tag.artistCount >= 3)
    && (!needle || normalizeSearch(tag.label).includes(needle) || normalizeSearch(tag.key).includes(needle)
      || tag.variants.some((variant) => normalizeSearch(variant).includes(needle)))
  )).sort((a, b) => b.artistCount - a.artistCount || a.label.localeCompare(b.label));
}

export function normalizeSearch(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .toLocaleLowerCase();
}

export function formatScore(value, { withTypical = true } = {}) {
  const formatted = `${Number(value).toFixed(2)}×`;
  return withTypical ? `${formatted} typical` : formatted;
}

function quantile(sorted, fraction) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function genreSummaries(model, { minAudience = DEFAULT_FILTERS.minAudience, minimumArtists = 50 } = {}) {
  return model.tags.filter((tag) => tag.isGenre).map((tag) => {
    const artists = [...(model.artistsByTag.get(tag.key) ?? new Map()).keys()]
      .map((id) => model.artistsById.get(id))
      .filter((artist) => artist && artist.topTrackListeners >= minAudience);
    const scores = artists.map((artist) => artist.replayVsExpected).sort((a, b) => a - b);
    const reaches = artists.map((artist) => artist.topTrackListeners).sort((a, b) => a - b);
    return {
      key: tag.key,
      label: tag.label,
      artistCount: artists.length,
      score: quantile(scores, .5),
      medianTopTrackListeners: quantile(reaches, .5),
      eligible: artists.length >= minimumArtists,
    };
  }).sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity) || b.artistCount - a.artistCount || a.label.localeCompare(b.label));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function slideOneBands(artists, minAudience = DEFAULT_FILTERS.minAudience) {
  const bands = [
    { label: "20–99", min: minAudience, max: 100 },
    { label: "100–399", min: 100, max: 400 },
    { label: "400–999", min: 400, max: 1000 },
    { label: "1,000+", min: 1000, max: Infinity },
  ];
  return bands.map((band) => {
    const members = artists.filter((artist) => artist.topTrackListeners >= band.min && artist.topTrackListeners < band.max);
    return { ...band, count: members.length, medianReplay: median(members.map((artist) => artist.replay)) };
  });
}

export function sliderGenreOptions(model, { minAudience = DEFAULT_FILTERS.minAudience, minimumArtists = 50 } = {}) {
  return genreSummaries(model, { minAudience, minimumArtists })
    .filter((genre) => genre.eligible)
    .sort((a, b) => b.artistCount - a.artistCount || a.label.localeCompare(b.label));
}

export function sliderGenreArtists(model, genreKey, minAudience = DEFAULT_FILTERS.minAudience) {
  const artistsByTag = model.artistsByTag.get(genreKey);
  if (!artistsByTag) return [];
  return [...artistsByTag.keys()]
    .map((artistId) => model.artistsById.get(artistId))
    .filter((artist) => artist && artist.topTrackListeners >= minAudience);
}

export function slideFourGenres(model, {
  minAudience = DEFAULT_FILTERS.minAudience,
  minListeners = 1000,
  maxListeners = 3000,
  limit = 10,
} = {}) {
  const eligible = genreSummaries(model, { minAudience }).filter((genre) => genre.eligible);
  const high = [...eligible]
    .sort((a, b) => b.score - a.score || b.artistCount - a.artistCount || a.label.localeCompare(b.label))
    .slice(0, 4);
  const low = [...eligible]
    .sort((a, b) => a.score - b.score || b.artistCount - a.artistCount || a.label.localeCompare(b.label))
    .slice(0, 4);
  const selected = new Map([...high, ...low].map((genre) => [genre.key, genre]));
  for (const genre of [...eligible].sort((a, b) => b.artistCount - a.artistCount || b.score - a.score || a.label.localeCompare(b.label))) {
    if (selected.size >= limit) break;
    if (!selected.has(genre.key)) selected.set(genre.key, genre);
  }
  const selectedKeys = new Set(selected.keys());
  return model.tags.filter((tag) => tag.isGenre && selectedKeys.has(tag.key)).map((tag) => {
    const artists = [...(model.artistsByTag.get(tag.key) ?? new Map()).keys()]
      .map((artistId) => model.artistsById.get(artistId))
      .filter((artist) => artist
        && artist.topTrackListeners >= minAudience
        && artist.topTrackListeners >= minListeners
        && artist.topTrackListeners <= maxListeners);
    return {
      key: tag.key,
      label: tag.label,
      artistCount: artists.length,
      medianReplay: median(artists.map((artist) => artist.replay)),
      score: median(artists.map((artist) => artist.replayVsExpected)),
    };
  })
    .filter((genre) => genre.artistCount)
    .sort((a, b) => b.medianReplay - a.medianReplay || b.artistCount - a.artistCount || a.label.localeCompare(b.label))
    .slice(0, limit);
}

export function quadrantCounts(artists, reachLine = 400, replayLine = 1) {
  const segments = [
    { key: "niche-high", label: "Niche + replayed a lot" },
    { key: "broad-high", label: "Broad + replayed a lot" },
    { key: "niche-low", label: "Niche + replayed less" },
    { key: "broad-low", label: "Broad + replayed less" },
  ];
  const counts = segmentCounts(artists, reachLine, replayLine);
  return segments.map((segment) => {
    const count = counts[segment.key];
    return { ...segment, count, share: artists.length ? count / artists.length : 0 };
  });
}

export function defaultGenreSelection(summaries) {
  const eligible = summaries.filter((summary) => summary.eligible);
  const highest = [...eligible].sort((a, b) => b.score - a.score || b.artistCount - a.artistCount || a.label.localeCompare(b.label)).slice(0, 4);
  const lowest = [...eligible].sort((a, b) => a.score - b.score || b.artistCount - a.artistCount || a.label.localeCompare(b.label)).slice(0, 4);
  const chosen = new Map([...highest, ...lowest].map((summary) => [summary.key, summary]));
  for (const summary of [...eligible].sort((a, b) => b.artistCount - a.artistCount || b.score - a.score || a.label.localeCompare(b.label))) {
    if (chosen.size >= 12) break;
    if (!chosen.has(summary.key)) chosen.set(summary.key, summary);
  }
  return [...chosen.values()].sort((a, b) => b.score - a.score || b.artistCount - a.artistCount || a.label.localeCompare(b.label));
}

function mixHex(start, end, amount) {
  const channels = (hex) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  const left = channels(start);
  const right = channels(end);
  return `#${left.map((value, index) => Math.round(value + (right[index] - value) * amount).toString(16).padStart(2, "0")).join("")}`;
}

export function heatScale(score, stops) {
  const value = Number(score);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`Invalid heat score: ${score}`);
  if (!Array.isArray(stops) || stops.length < 2) throw new Error("Heat scale requires at least two color stops");
  const ordered = [...stops].sort((a, b) => a.score - b.score);
  if (value <= ordered[0].score) return { core: ordered[0].core, band: ordered[0].band, rim: ordered[0].rim };
  if (value >= ordered.at(-1).score) {
    const last = ordered.at(-1);
    return { core: last.core, band: last.band, rim: last.rim };
  }
  const x = Math.log2(value);
  for (let index = 1; index < ordered.length; index += 1) {
    if (value > ordered[index].score) continue;
    const leftStop = ordered[index - 1];
    const rightStop = ordered[index];
    const amount = (x - Math.log2(leftStop.score)) / (Math.log2(rightStop.score) - Math.log2(leftStop.score));
    return {
      core: mixHex(leftStop.core, rightStop.core, amount),
      band: mixHex(leftStop.band, rightStop.band, amount),
      rim: mixHex(leftStop.rim, rightStop.rim, amount),
    };
  }
  const last = ordered.at(-1);
  return { core: last.core, band: last.band, rim: last.rim };
}

export function genreLabelColor(score, palette) {
  if (!palette?.highStart || !palette?.highEnd || !palette?.lowStart || !palette?.lowEnd) {
    throw new Error("Genre label colors require a complete palette");
  }
  const value = Number(score);
  if (value >= 1) return mixHex(palette.highStart, palette.highEnd, Math.min(1, (value - 1) / .22));
  return mixHex(palette.lowStart, palette.lowEnd, Math.min(1, (1 - value) / .30));
}

export function scoreColor(score) {
  return genreLabelColor(score, {
    highStart: "#80aee8",
    highEnd: "#2f5f9e",
    lowStart: "#c47a86",
    lowEnd: "#5b0015",
  });
}

export function nodeColor(score, topSongListeners) {
  return topSongListeners < 20 ? "#c9bfae" : scoreColor(score);
}

export function hasActiveStoryFilter(filters = {}, selectionCount = 0) {
  const selected = { ...DEFAULT_FILTERS, ...filters };
  return Boolean(
    selected.tag || selected.minTagVotes !== DEFAULT_FILTERS.minTagVotes
    || selected.minAudience !== DEFAULT_FILTERS.minAudience
    || selected.genresOnly !== DEFAULT_FILTERS.genresOnly
    || selected.showRareTags !== DEFAULT_FILTERS.showRareTags
    || selected.reachLine !== DEFAULT_FILTERS.reachLine
    || selected.replayLine !== DEFAULT_FILTERS.replayLine
    || selected.yMode !== DEFAULT_FILTERS.yMode
    || selectionCount
  );
}

export function storyStepForFilters(step, filters = {}, selectionCount = 0) {
  return hasActiveStoryFilter(filters, selectionCount) ? STORY_LAST_STEP : Math.min(STORY_LAST_STEP, Math.max(1, Number(step) || 1));
}

export function storySettings(step, filters = DEFAULT_FILTERS) {
  const current = storyStepForFilters(step, filters);
  if (current === STORY_LAST_STEP) return { ...DEFAULT_FILTERS, ...filters, step: current, interactive: true };
  return {
    ...DEFAULT_FILTERS,
    tag: "",
    minTagVotes: 1,
    minAudience: 20,
    yMode: current <= 2 ? "replay" : "relative",
    step: current,
    interactive: false,
  };
}

export function hitEligibility(artist, extra) {
  if (!artist || !extra) return { eligible: false, reason: "Not included: song-share data is unavailable" };
  if (artist.recordingCount < 10) return { eligible: false, reason: "Not included: fewer than 10 songs in the sample" };
  if (artist.topTrackListeners < 20) return { eligible: false, reason: "Not included: fewer than 20 listeners on their top song" };
  return { eligible: true, reason: "" };
}

export function hitBandIndex(share) {
  const value = Number(share);
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`Invalid top song share: ${share}`);
  return Math.min(9, Math.floor(value * 10));
}

export function buildHitBands(artists, extrasByArtist) {
  const bands = Array.from({ length: 10 }, (_, index) => ({ index, lower: index / 10, upper: (index + 1) / 10, artists: [], bestKnown: [] }));
  for (const artist of artists) {
    const extra = extrasByArtist.get(artist.id);
    if (!hitEligibility(artist, extra).eligible) continue;
    bands[hitBandIndex(extra.topSongShare)].artists.push({ artist, extra });
  }
  for (const band of bands) {
    band.bestKnown = [...band.artists]
      .sort((a, b) => b.artist.topTrackListeners - a.artist.topTrackListeners || a.artist.name.localeCompare(b.artist.name))
      .slice(0, 3);
  }
  return bands;
}

export function collabNetwork(artistsById, collabsByArtist, centerId, limit = 10) {
  const center = artistsById.get(centerId);
  if (!center) return { center: null, collaborators: [], totalCollaborators: 0 };
  const links = collabsByArtist.get(centerId) ?? [];
  return {
    center,
    totalCollaborators: links.length,
    collaborators: links.slice(0, limit).map((link) => ({ ...link, artist: artistsById.get(link.artistId) })),
  };
}

export function buildCollabNetworkLinks(artistsById, collabsByArtist, centerId, limit = 10) {
  const network = collabNetwork(artistsById, collabsByArtist, centerId, limit);
  if (!network.center) return [];
  const collaborators = network.collaborators;
  const links = collaborators.map((collaborator) => ({
    artistAId: centerId,
    artistBId: collaborator.artistId,
    sharedSongs: collaborator.sharedSongs,
    isCenter: true,
  }));
  for (let left = 0; left < collaborators.length; left += 1) {
    const a = collaborators[left];
    const shared = new Map((collabsByArtist.get(a.artistId) ?? []).map((link) => [link.artistId, link.sharedSongs]));
    for (let right = left + 1; right < collaborators.length; right += 1) {
      const b = collaborators[right];
      const sharedSongs = shared.get(b.artistId);
      if (sharedSongs) {
        links.push({
          artistAId: a.artistId,
          artistBId: b.artistId,
          sharedSongs,
          isCenter: false,
        });
      }
    }
  }
  return links;
}

export function pinDraggedNode(node, x, y) {
  node.x = x;
  node.y = y;
  node.vx = 0;
  node.vy = 0;
  node.fixed = true;
  return node;
}

export function resetPinnedNodes(nodes) {
  for (const node of nodes) {
    node.fixed = false;
    node.vx = 0;
    node.vy = 0;
  }
  return nodes;
}

function normalizedTitle(name) { return name.trim().toLocaleLowerCase().replace(/\s+/g, " "); }

export function groupTrackVersions(tracks) {
  const distinct = new Map();
  for (const track of tracks) if (!distinct.has(track.recordingId)) distinct.set(track.recordingId, track);
  const groups = new Map();
  for (const track of distinct.values()) {
    const key = normalizedTitle(track.name);
    if (!groups.has(key)) groups.set(key, { title: track.name.trim(), tracks: [] });
    groups.get(key).tracks.push(track);
  }
  return [...groups.values()].map((group) => ({ ...group, versionCount: group.tracks.length }));
}

export function emptyStateReason(filters) {
  if (filters.tag && filters.minTagVotes > 1) return "No artists match this genre / tag at the selected minimum votes.";
  if (filters.tag) return "No artists match the selected genre / tag and audience threshold.";
  return "No artists meet the minimum audience. Try lowering it.";
}
