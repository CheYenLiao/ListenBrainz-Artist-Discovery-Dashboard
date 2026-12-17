import {
  DATA_FILES, DEFAULT_FILTERS, HIT_TRY_ARTISTS, PAGE_METADATA, availableTagOptions, buildCollabIndex,
  buildCollabNetworkLinks, buildHitBands, buildModel, buildTrackIndex, clampSliderIndex,
  collabNetwork, defaultGenreSelection, emptyStateReason, filterArtists, floatingMenuClickState,
  floatingMenuVisible, formatScore, genreLabelColor, genreSummaries, groupTrackVersions, heatScale,
  hitBandIndex, hitEligibility, moveSlider, nodeColor, normalizeSearch, parseCsv, pinDraggedNode,
  quadrantCounts, resetPinnedNodes, scoreColor, segmentArtist, shelfInitiallyOpen, slideOneBands,
  sliderCounter, sliderGenreArtists, sliderGenreOptions, sortArtists, storySettings,
  storyStepForFilters, validateDataFiles, validateHeaders,
} from "./core.mjs";
import { genreRecordGeometry } from "./shared/record.mjs";

let failures = 0;
function assert(condition, message) {
  if (condition) print(`PASS: ${message}`);
  else { failures += 1; print(`FAIL: ${message}`); }
}
function throws(fn, pattern) {
  try { fn(); return false; } catch (error) { return pattern.test(error.message); }
}

const quoted = parseCsv('name,note\n"Björk, Guðmundsdóttir","said ""hello"""\n');
assert(quoted.records[0].name === "Björk, Guðmundsdóttir", "CSV parser preserves commas and Unicode");
assert(quoted.records[0].note === 'said "hello"', "CSV parser handles escaped quotes");
assert(throws(() => parseCsv("a,b\n1\n"), /row 2/), "CSV parser rejects malformed row lengths");
assert(throws(() => validateHeaders("artists.csv", ["artist_mbid"]), /missing required columns/), "missing columns produce a clear error");
assert(validateDataFiles(Object.fromEntries(DATA_FILES.map((file) => [file, true]))), "all six data files are recognised");
assert(throws(() => validateDataFiles({ "artists.csv": true }), /Run python3 build_reach_replay_data.py/), "missing files name the build command");

const rows = {
  artists: [
    { artist_mbid: "a1", artist_name: "Alpha", recording_count: "3", named_recording_count: "2", total_plays: "100", summed_track_listeners: "50", top_track_listeners: "500", replay: "2", expected_replay: "2", replay_vs_expected: "1" },
    { artist_mbid: "a2", artist_name: "Beta", recording_count: "2", named_recording_count: "2", total_plays: "180", summed_track_listeners: "30", top_track_listeners: "19", replay: "6", expected_replay: "3", replay_vs_expected: "2" },
    { artist_mbid: "a3", artist_name: "Gamma", recording_count: "1", named_recording_count: "0", total_plays: "20", summed_track_listeners: "10", top_track_listeners: "100", replay: "2", expected_replay: "4", replay_vs_expected: ".5" },
  ],
  tags: [
    { tag_key: "hiphop", label: "hip hop", artist_count: "2", total_votes: "7", is_genre: "true", variants: "hip hop|hip-hop|hiphop" },
    { tag_key: "british", label: "british", artist_count: "1", total_votes: "1", is_genre: "false", variants: "british" },
  ],
  artistTags: [
    { artist_mbid: "a1", tag_key: "hiphop", votes: "5" },
    { artist_mbid: "a1", tag_key: "british", votes: "1" },
    { artist_mbid: "a2", tag_key: "hiphop", votes: "2" },
  ],
  curve: [{ top_track_listeners: "1", expected_replay: "1.5" }, { top_track_listeners: "500", expected_replay: "2" }],
  coverage: { popularity_rows: 6, named_rows: 4, artists_total: 3, artists_with_named_tracks: 2, tagged_artists: 2, untagged_artists: 1, placeholder_artists: 0, collab_pairs: 0, default_min_top_track_listeners: 20, artists_meeting_default_min: 2 },
};
const model = buildModel(rows);

assert(filterArtists(model, { tag: "hiphop", minAudience: 1 }).artists.length === 2, "tag filter matches exact tag_key only");
assert(filterArtists(model, { tag: "hip", minAudience: 1 }).artists.length === 0, "tag filter rejects partial tag keys");
assert(filterArtists(model, { tag: "hiphop", minTagVotes: 3, minAudience: 1 }).artists[0].id === "a1", "tag filter respects minimum votes");
const audience = filterArtists(model, { minAudience: 20 });
assert(audience.artists.length === 2 && audience.hiddenByAudience === 1, "minimum audience filters and reports hidden artists");
const combined = filterArtists(model, { tag: "hiphop", minTagVotes: 3, minAudience: 400 });
assert(combined.artists.length === 1 && combined.artists[0].id === "a1", "filters combine with AND");
assert(new Set(filterArtists(model, { minAudience: 1 }).artists.map((artist) => artist.id)).size === 3, "each artist appears once with several tags");

const segmentFixture = (reach, relative) => ({ topTrackListeners: reach, replayVsExpected: relative });
assert(segmentArtist(segmentFixture(400, 1), 400, 1) === "broad-high", "segment includes artists exactly on both thresholds");
assert(segmentArtist(segmentFixture(401, .9), 400, 1) === "broad-low", "segment handles above reach and below replay");
assert(segmentArtist(segmentFixture(399, 1.1), 400, 1) === "niche-high", "segment handles below reach and above replay");
assert(segmentArtist(segmentFixture(399, .9), 400, 1) === "niche-low", "segment handles below both thresholds");
assert(filterArtists(model, { minAudience: 1, segments: ["broad-high"] }).artists.map((artist) => artist.id).join("") === "a1", "artist filters can include selected segments only");

const trackRows = [
  { artist_mbid: "a1", recording_mbid: "r1", track_name: "A Song", listeners: "10", plays: "20", replay: "2", title_versions: "2" },
  { artist_mbid: "a1", recording_mbid: "r2", track_name: "a  song", listeners: "5", plays: "15", replay: "3", title_versions: "2" },
  { artist_mbid: "a1", recording_mbid: "r3", track_name: "Other", listeners: "2", plays: "2", replay: "1", title_versions: "1" },
];
const index = buildTrackIndex(trackRows, model.artistsById);
assert(index.get("a1").length === 3, "named recordings are counted by recording_mbid");
const grouped = groupTrackVersions([...index.get("a1"), index.get("a1")[0]]);
assert(grouped.length === 2 && grouped.find((group) => group.title === "A Song").versionCount === 2, "title versions group case and spacing variants without duplicate recordings");
assert(throws(() => buildTrackIndex([...trackRows, trackRows[0]], model.artistsById), /duplicate artist-recording/), "duplicate recording rows fail visibly");
assert(sortArtists(model.artists, "reach-desc")[0].id === "a1", "numeric artist sorting is deterministic");
assert(sortArtists(model.artists, "name-desc")[0].name === "Gamma", "artist names sort in both directions");
assert(/minimum votes/.test(emptyStateReason({ tag: "hiphop", minTagVotes: 3 })), "empty filter combinations return a useful state");

assert(formatScore(1.039) === "1.04× typical", "scores format to two decimals with context");
assert(formatScore(.964, { withTypical: false }) === "0.96×", "table scores format to two decimals without repeated context");
assert(normalizeSearch("Beyoncé") === "beyonce", "search normalization removes combining marks");
assert(normalizeSearch("a‐ha") === "a-ha", "search normalization maps U+2010 to an ASCII hyphen");
assert(normalizeSearch("D’Angelo") === "d'angelo", "search normalization maps curly apostrophes");
const lookalikeArtists = filterArtists(model, { minAudience: 1, search: "gámma" });
assert(lookalikeArtists.artists.length === 1 && lookalikeArtists.artists[0].name === "Gamma", "artist filtering uses normalized search");
assert(availableTagOptions(model, { genresOnly: true, showRareTags: true, query: "hip‐hop" })[0].key === "hiphop", "tag search uses look-alike normalization");

const genreArtists = Array.from({ length: 140 }, (_, index) => ({
  id: `g${index}`,
  name: `Genre artist ${index}`,
  topTrackListeners: index < 5 ? 10 : 100 + index,
  replayVsExpected: index + 1,
}));
const genreModel = {
  tags: [
    { key: "genre-a", label: "Genre A", isGenre: true },
    { key: "genre-b", label: "Genre B", isGenre: true },
    { key: "not-genre", label: "Not genre", isGenre: false },
  ],
  artistsById: new Map(genreArtists.map((artist) => [artist.id, artist])),
  artistsByTag: new Map([
    ["genre-a", new Map(genreArtists.slice(0, 60).map((artist) => [artist.id, 1]))],
    ["genre-b", new Map(genreArtists.slice(60, 109).map((artist) => [artist.id, 5]))],
    ["not-genre", new Map(genreArtists.slice(0, 100).map((artist) => [artist.id, 1]))],
  ]),
};
const genreRows = genreSummaries(genreModel, { minAudience: 20, tag: "not-genre", minTagVotes: 5 });
const genreA = genreRows.find((row) => row.key === "genre-a");
const genreB = genreRows.find((row) => row.key === "genre-b");
assert(genreRows.length === 2, "genre summaries use only is_genre tags");
assert(genreA.artistCount === 55 && genreA.score === 33 && genreA.medianTopTrackListeners === 132, "genre summaries use qualifying artist counts and medians");
assert(genreA.eligible && !genreB.eligible, "genre eligibility starts at 50 qualifying artists");
const ignoredFilterGenreA = genreSummaries(genreModel, { minAudience: 20, tag: "genre-b", minTagVotes: 99 }).find((row) => row.key === "genre-a");
assert(genreA.artistCount === ignoredFilterGenreA.artistCount, "genre summaries ignore tag and minimum-vote filters");
assert(sliderGenreOptions(genreModel, { minimumArtists: 40 }).map((genre) => genre.key).join("|") === "genre-a|genre-b", "slider genre options include eligible genres ordered by artist count");
assert(sliderGenreArtists(genreModel, "genre-a").length === 55, "slider genre selection filters its artist dots at the minimum audience");
const recordGeometry = genreRecordGeometry();
assert(recordGeometry.labelCenter === recordGeometry.discCenter, "genre-record label center matches the disc center");
assert(recordGeometry.spindleCenter === recordGeometry.discCenter
  && recordGeometry.printedLine.x >= 50 - 15.8
  && recordGeometry.printedLine.x + recordGeometry.printedLine.width <= 50 + 15.8,
"genre-record spindle and printed line stay inside the rotating label");

assert(sliderCounter(2) === "3 of 5" && !sliderCounter(2).includes("title"), "slider counter contains only the position and total");
assert(clampSliderIndex(-1) === 0 && clampSliderIndex(8) === 4, "slider index stays within its five slides");
assert(moveSlider(2, "previous") === 1 && moveSlider(2, "next") === 3, "slider arrows move one slide in either direction");
assert(moveSlider(2, "dot", 4) === 4, "slider dots navigate directly to their selected slide");
assert(shelfInitiallyOpen("home") && !["hits", "collab", "artists", "numbers"].some(shelfInitiallyOpen), "the shelf starts open only on Home");
const bandRows = slideOneBands([
  { topTrackListeners: 20, replay: 2 },
  { topTrackListeners: 99, replay: 4 },
  { topTrackListeners: 100, replay: 6 },
  { topTrackListeners: 400, replay: 8 },
]);
assert(bandRows.map((band) => band.count).join("/") === "2/1/1/0" && bandRows[0].medianReplay === 3, "slide one bands derive counts and medians from artists");
const quadrants = quadrantCounts([
  { topTrackListeners: 200, replayVsExpected: 1.2 },
  { topTrackListeners: 500, replayVsExpected: 1 },
  { topTrackListeners: 200, replayVsExpected: .8 },
  { topTrackListeners: 500, replayVsExpected: .8 },
]);
assert(quadrants.map((item) => item.count).join("/") === "1/1/1/1" && quadrants.every((item) => item.share === .25), "slide five quadrant counts and shares derive from the map thresholds");

const selectionFixture = Array.from({ length: 15 }, (_, index) => ({
  key: `s${index}`,
  label: `Selection ${index}`,
  score: 2 - index * .1,
  artistCount: index === 7 ? 1000 : 100 + index,
  eligible: index !== 14,
}));
const selectedGenres = defaultGenreSelection(selectionFixture);
assert(selectedGenres.length === 12, "default genre selection contains 12 eligible genres");
assert(selectedGenres.every((row, index, rows) => index === 0 || rows[index - 1].score >= row.score), "default genre records are ordered by score");
assert(selectedGenres.some((row) => row.key === "s7"), "default genre selection adds the largest remaining genre");
assert(selectedGenres.slice(0, 4).map((row) => row.key).join(",") === "s0,s1,s2,s3", "default genre selection includes the four highest scores");
assert(selectedGenres.slice(-4).map((row) => row.key).join(",") === "s10,s11,s12,s13", "default genre selection includes the four lowest eligible scores");

const genrePalette = { highStart: "#80aee8", highEnd: "#2f5f9e", lowStart: "#c47a86", lowEnd: "#5b0015" };
assert(genreLabelColor(.71, genrePalette) === "#5e0419", "genre color deepens low score 0.71 toward bordeaux");
assert(genreLabelColor(.98, genrePalette) === "#bd727e", "genre color keeps 0.98 near rose");
assert(genreLabelColor(1.02, genrePalette) === "#79a7e1", "genre color keeps 1.02 near light blue");
assert(genreLabelColor(1.20, genrePalette) === "#3666a5", "genre color deepens 1.20 toward dark blue");
assert(scoreColor(.5) === "#5b0015", "score ramp reaches ink by 0.5×");
assert(scoreColor(.71) === "#5e0419", "score ramp matches the low endpoint at 0.71×");
assert(scoreColor(.98) === "#bd727e", "score ramp keeps 0.98× near light rose");
assert(scoreColor(1) === "#80aee8", "score ramp begins at light blue at 1×");
assert(scoreColor(1.02) === "#79a7e1", "score ramp keeps 1.02× near light blue");
assert(scoreColor(1.2) === "#3666a5" && scoreColor(2) === "#2f5f9e", "score ramp deepens and clamps high scores");
assert(nodeColor(1.4, 19) === "#c9bfae" && nodeColor(1.4, 20) === scoreColor(1.4), "collab nodes are neutral only below 20 listeners");

const earlyStory = storySettings(2, DEFAULT_FILTERS);
assert(earlyStory.minAudience === 20 && earlyStory.tag === "" && earlyStory.yMode === "replay" && !earlyStory.interactive, "story steps 1–2 force default filters and replay axis");
assert(storySettings(4, DEFAULT_FILTERS).yMode === "relative", "story steps 3–5 force the relative axis");
assert(storyStepForFilters(2, { ...DEFAULT_FILTERS, tag: "hiphop" }) === 6, "a tag filter jumps the story to step 6");
assert(storyStepForFilters(4, { ...DEFAULT_FILTERS, minAudience: 50 }) === 6, "an audience filter jumps the story to step 6");
assert(storyStepForFilters(3, DEFAULT_FILTERS, 2) === 6, "a brushed selection jumps the story to step 6");
assert(storyStepForFilters(2, { ...DEFAULT_FILTERS, showRareTags: true }) === 6, "any tag-option filter jumps the story to step 6");
assert(storyStepForFilters(2, { ...DEFAULT_FILTERS, reachLine: 600 }) === 6, "a moved map threshold keeps the story on step 6");

const hitArtists = [
  { id: "h1", name: "Known", recordingCount: 10, topTrackListeners: 200 },
  { id: "h2", name: "Few songs", recordingCount: 9, topTrackListeners: 200 },
  { id: "h3", name: "Tiny", recordingCount: 10, topTrackListeners: 19 },
  { id: "h4", name: "Biggest", recordingCount: 20, topTrackListeners: 500 },
];
const hitExtras = new Map([
  ["h1", { topSongShare: .05, isPlaceholder: false }],
  ["h2", { topSongShare: .25, isPlaceholder: false }],
  ["h3", { topSongShare: .35, isPlaceholder: false }],
  ["h4", { topSongShare: 1, isPlaceholder: false }],
]);
assert(hitEligibility(hitArtists[0], hitExtras.get("h1")).eligible, "hits eligibility includes artists meeting both thresholds");
assert(hitEligibility(hitArtists[0], { ...hitExtras.get("h1"), isPlaceholder: true }).eligible, "Hits keeps placeholder artists that meet both thresholds");
assert(/fewer than 10 songs/.test(hitEligibility(hitArtists[1], hitExtras.get("h2")).reason), "hits eligibility explains the song-count exclusion");
assert(/fewer than 20 listeners/.test(hitEligibility(hitArtists[2], hitExtras.get("h3")).reason), "hits eligibility explains the audience exclusion");
assert(hitBandIndex(.999) === 9 && hitBandIndex(1) === 9, "0.999 and 1.0 shares both enter the final hits band");
const hitBands = buildHitBands(hitArtists, hitExtras);
assert(hitBands.reduce((sum, band) => sum + band.artists.length, 0) === 2, "hits bands include only eligible artists");
assert(hitBands[9].bestKnown[0].artist.name === "Biggest", "hits bands select best-known artists by reach");
assert(HIT_TRY_ARTISTS.join("|") === "Taylor Swift|Icona Pop|Kyla", "Hits exposes the approved Try chip list in order");

const collabArtists = new Map([
  ["c", { id: "c", name: "Center" }], ["a", { id: "a", name: "Alpha" }],
  ["b", { id: "b", name: "Beta" }], ["z", { id: "z", name: "Zero" }],
]);
const collabLinks = new Map([
  ["c", [{ artistId: "b", sharedSongs: 2 }, { artistId: "a", sharedSongs: 1 }]],
  ["a", [{ artistId: "c", sharedSongs: 1 }, { artistId: "b", sharedSongs: 3 }]],
  ["b", [{ artistId: "c", sharedSongs: 2 }, { artistId: "a", sharedSongs: 3 }]],
]);
assert(collabNetwork(collabArtists, collabLinks, "c", 1).collaborators[0].artist.name === "Beta", "collab network returns the requested top N links");
assert(collabNetwork(collabArtists, collabLinks, "a").center.name === "Alpha", "collab network can re-centre on a collaborator");
assert(collabNetwork(collabArtists, collabLinks, "z").collaborators.length === 0, "collab network handles an artist with no shared credits");
assert(collabNetwork(collabArtists, collabLinks, "missing").center === null, "collab network handles an unknown centre");
const networkLinks = buildCollabNetworkLinks(collabArtists, collabLinks, "c");
assert(networkLinks.filter((link) => link.isCenter).length === 2, "network link builder retains all center-to-collaborator links");
assert(networkLinks.some((link) => !link.isCenter && link.artistAId === "b" && link.artistBId === "a" && link.sharedSongs === 3), "network link builder includes collaborator-to-collaborator links");
const draggedNode = pinDraggedNode({ x: 1, y: 2, vx: 4, vy: -3, fixed: false }, 22, 33);
assert(draggedNode.fixed && draggedNode.x === 22 && draggedNode.y === 33 && draggedNode.vx === 0 && draggedNode.vy === 0, "dragged network nodes stay pinned at their drop position");
resetPinnedNodes([draggedNode]);
assert(!draggedNode.fixed, "reset layout releases pinned network nodes");
assert(throws(() => buildCollabIndex(
  [{ artist_a_mbid: "a", artist_b_mbid: "b", shared_songs: "1" }],
  collabArtists,
  new Map([["a", { isPlaceholder: true }], ["b", { isPlaceholder: false }]]),
), /placeholder artist/), "collab index rejects placeholder pairs");

const heatStops = [
  { score: .6, core: "#f2603f", band: "#ff9eb0", rim: "#ffd45e" },
  { score: .8, core: "#ff8f5e", band: "#ffc1a6", rim: "#ffd45e" },
  { score: 1, core: "#ffc93c", band: "#ffe9a3", rim: "#ff9f6e" },
  { score: 1.25, core: "#4cc3f0", band: "#b8ecff", rim: "#7fe3c4" },
  { score: 1.52, core: "#2c6fe8", band: "#8fc2ff", rim: "#6fe0d0" },
];
assert(heatScale(.5, heatStops).core === "#f2603f", "heat scale clamps scores below 0.60 to coral");
assert(heatScale(.8, heatStops).core === "#ff8f5e", "heat scale returns the 0.80 orange stop");
assert(heatScale(1, heatStops).core === "#ffc93c", "heat scale returns gold at typical replay");
assert(heatScale(1.07, heatStops).core === "#c9c773", "heat scale interpolates 1.07 between gold and sky blue");
assert(heatScale(1.25, heatStops).core === "#4cc3f0", "heat scale returns sky blue at 1.25");
assert(heatScale(2, heatStops).core === "#2c6fe8", "heat scale clamps high scores to blue");

assert(PAGE_METADATA.home.name === "Home" && PAGE_METADATA.home.labelColor === "var(--color-home-label)", "home page metadata is defined");
assert(PAGE_METADATA.hits.name === "Hits vs. catalog" && PAGE_METADATA.hits.onShelf, "hits page metadata is defined");
assert(PAGE_METADATA.artists.labelColor === "var(--color-artists-label)" && !PAGE_METADATA.artists.onShelf, "Artists has corner-record metadata but is not on the shelf");
assert(Object.values(PAGE_METADATA).every((page) => page.name && page.labelColor && page.href), "every page has a name, label color, and address");

assert(!floatingMenuVisible(true) && floatingMenuVisible(false), "floating Menu is shown only while the corner button is out of view");
const floatingAction = floatingMenuClickState();
assert(floatingAction.scrollTop === 0 && floatingAction.openShelf && floatingAction.focusCorner, "floating Menu scrolls to the top before opening the shelf and focusing the corner button");

if (failures) throw new Error(`${failures} dashboard core tests failed`);
