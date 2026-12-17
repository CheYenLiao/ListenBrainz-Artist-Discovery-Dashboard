import {
  HIT_TRY_ARTISTS, buildArtistExtrasIndex, buildCollabIndex, buildCollabNetworkLinks, buildHitBands,
  buildModel, defaultGenreSelection, filterArtists, formatScore, genreSummaries, parseCsv,
  quadrantCounts, segmentCounts, slideFourGenres, slideOneBands, sliderGenreOptions, validateHeaders,
} from "./core.mjs";

const root = "processed/reach_replay";
let artistsText;
try { artistsText = readFile(`${root}/artists.csv`); } catch (_) {
  print("SKIP: processed/reach_replay/ is missing; run python3 build_reach_replay_data.py to enable real-data acceptance checks.");
}

if (artistsText !== undefined) {
  let failures = 0;
  function assert(condition, message) {
    if (condition) print(`PASS: ${message}`);
    else { failures += 1; print(`FAIL: ${message}`); }
  }
  function table(file, existingText) {
    const parsed = parseCsv(existingText ?? readFile(`${root}/${file}`));
    validateHeaders(file, parsed.headers);
    return parsed.records;
  }

  const artists = table("artists.csv", artistsText);
  const tags = table("tags.csv");
  const artistTags = table("artist_tags.csv");
  const curve = table("reach_curve.csv");
  const tracks = table("tracks.csv");
  const extras = table("artist_extras.csv");
  const collabs = table("collabs.csv");
  const coverage = JSON.parse(readFile(`${root}/coverage.json`));
  const model = buildModel({ artists, tags, artistTags, curve, coverage });
  const defaults = filterArtists(model);
  const extrasByArtist = buildArtistExtrasIndex(extras, model.artistsById);
  const collabsByArtist = buildCollabIndex(collabs, model.artistsById, extrasByArtist);

  assert(coverage.popularity_rows === 1124225 && coverage.named_rows === 117444, "coverage has expected recording row counts");
  assert(coverage.artists_total === 5228 && coverage.artists_with_named_tracks === 3628 && coverage.tagged_artists === 3282, "coverage has expected artist counts");
  assert(defaults.artists.length === 4272, "default minimum audience keeps 4,272 artists");
  assert(tracks.length === 117444, "all 117,444 named artist-recording rows load");
  const openingBands = slideOneBands(defaults.artists);
  assert(openingBands.map((band) => band.count).join("/") === "940/1207/939/1186", "slide one audience-band counts match the real data");
  assert(openingBands.map((band) => band.medianReplay.toFixed(2)).join("/") === "2.96/3.42/3.99/4.91", "slide one medians match the real data");
  const quadrants = quadrantCounts(defaults.artists);
  assert(
    quadrants.find((item) => item.key === "broad-high").count === 1057
      && quadrants.find((item) => item.key === "broad-low").count === 1068
      && quadrants.find((item) => item.key === "niche-high").count === 1074
      && quadrants.find((item) => item.key === "niche-low").count === 1073,
    "slide five quadrant counts match the real data",
  );

  const defaultGenres = defaultGenreSelection(genreSummaries(model));
  assert(sliderGenreOptions(model).length === 53, "slide two offers all 53 genres with at least 50 qualifying artists");
  const expectedGenres = [
    ["electropop", "1.20×"], ["alternative r&b", "1.20×"], ["trap", "1.16×"], ["indie pop", "1.16×"],
    ["pop", "1.04×"], ["hip hop", "1.02×"], ["electronic", "0.98×"], ["rock", "0.92×"],
    ["classical", "0.80×"], ["jazz", "0.79×"], ["funk", "0.75×"], ["blues", "0.71×"],
  ];
  assert(defaultGenres.map((genre) => genre.label).join("|") === expectedGenres.map(([label]) => label).join("|"), "default genre records match the expected order");
  assert(defaultGenres.every((genre, index) => formatScore(genre.score, { withTypical: false }) === expectedGenres[index][1]), "default genre scores format to the expected two decimals");
  const hipHopSummary = defaultGenres.find((genre) => genre.label === "hip hop");
  assert(hipHopSummary?.artistCount === 824 && Math.max(...defaultGenres.map((genre) => genre.artistCount)) === 824, "hip hop is the largest default record with 824 qualifying artists");
  const replayGenres = slideFourGenres(model);
  assert(
    replayGenres[0]?.label === "electropop" && replayGenres[0].medianReplay.toFixed(2) === "5.68"
      && replayGenres.at(-1)?.label === "blues" && replayGenres.at(-1).medianReplay.toFixed(2) === "3.21",
    "slide four replay medians range from electropop 5.68 to blues 3.21",
  );
  const firstBelowTypical = defaultGenres.findIndex((genre) => genre.score < 1);
  assert(defaultGenres[firstBelowTypical - 1]?.label === "hip hop" && defaultGenres[firstBelowTypical]?.label === "electronic", "the typical split falls between hip hop and electronic");

  const named = new Map(model.artists.map((artist) => [artist.name, artist]));
  const beatles = named.get("The Beatles");
  const bts = named.get("BTS");
  const muddy = named.get("Muddy Waters");
  assert(beatles?.topTrackListeners === 6568 && Math.abs(beatles.replay - 5.4) < .05 && Math.abs(beatles.replayVsExpected - .94) < .01, "The Beatles acceptance metrics match");
  assert(formatScore(beatles?.replayVsExpected, { withTypical: false }) === "0.94×", "The Beatles score formats as 0.94×");
  assert(bts?.topTrackListeners === 1902 && Math.abs(bts.replay - 17.7) < .05 && Math.abs(bts.replayVsExpected - 3.71) < .01, "BTS acceptance metrics match");
  assert(muddy?.topTrackListeners === 1909 && Math.abs(muddy.replay - 2.7) < .05 && Math.abs(muddy.replayVsExpected - .56) < .01, "Muddy Waters acceptance metrics match");
  const ahaMatches = filterArtists(model, { search: "a-ha" }).artists;
  assert(ahaMatches.some((artist) => artist.name === "a‐ha" && formatScore(artist.replayVsExpected, { withTypical: false }) === "1.04×"), "ASCII-hyphen search finds a‐ha and its score rounds to 1.04×");
  assert(formatScore(named.get("Michael Jackson")?.replayVsExpected, { withTypical: false }) === "0.96×", "Michael Jackson formats as 0.96×");
  assert(formatScore(named.get("Pharrell Williams")?.replayVsExpected, { withTypical: false }) === "0.99×", "Pharrell Williams formats as 0.99×");
  const hipHop = model.tagsByKey.get("hiphop");
  assert(hipHop?.label === "hip hop" && hipHop.artistCount === 873 && hipHop.variants.includes("hip-hop") && hipHop.variants.includes("hiphop"), "hip hop variants merge into one option");

  const bands = buildHitBands(model.artists, extrasByArtist);
  assert(bands.reduce((sum, band) => sum + band.artists.length, 0) === 3930, "Hits includes 3,930 eligible artists");
  assert(bands.map((band) => band.artists.length).join("/") === "1524/1132/528/311/158/113/72/43/31/18", "Hits band counts match the real data");
  const hitCase = (name) => { const artist = named.get(name); return { artist, extra: extrasByArtist.get(artist?.id) }; };
  const taylor = hitCase("Taylor Swift");
  const icona = hitCase("Icona Pop");
  const nirvana = hitCase("Nirvana");
  const rick = hitCase("Rick Astley");
  const vanilla = hitCase("Vanilla Ice");
  const kylaArtist = model.artists.find((artist) => artist.name === "Kyla" && Math.round(extrasByArtist.get(artist.id).topSongShare * 100) === 94);
  const kyla = { artist: kylaArtist, extra: extrasByArtist.get(kylaArtist.id) };
  const falcon = hitCase("DJ Falcon");
  assert(HIT_TRY_ARTISTS.join("|") === "Taylor Swift|Icona Pop|Kyla", "Hits Try artists match the approved list");
  assert(Math.round(taylor.extra.topSongShare * 100) === 2 && taylor.extra.topSongTitle === "Blank Space", "Taylor Swift Try result is 2% and Blank Space");
  assert(Math.round(icona.extra.topSongShare * 100) === 28 && icona.extra.topSongTitle === "I Love It" && icona.extra.topSongSharedWith.join("|") === "Charli xcx", "Icona Pop Try result is 28%, I Love It, shared with Charli xcx");
  assert(Math.round(nirvana.extra.topSongShare * 100) === 7 && nirvana.extra.topSongTitle === "Smells Like Teen Spirit", "Nirvana hit share and title match");
  assert(Math.round(rick.extra.topSongShare * 100) === 42 && rick.extra.topSongTitle === "", "Rick Astley hit share has no sampled title");
  assert(Math.round(vanilla.extra.topSongShare * 100) === 59 && vanilla.extra.topSongSharedWith.length === 0, "Vanilla Ice has no Shared with line");
  assert(Math.round(kyla.extra.topSongShare * 100) === 94 && kyla.extra.topSongTitle === "One Dance" && kyla.extra.topSongSharedWith.join("|") === "Drake|Wizkid", "Kyla Try result is 94%, One Dance, shared with Drake and Wizkid");
  assert(Math.round(falcon.extra.topSongShare * 100) === 96 && falcon.extra.topSongTitle === "Contact" && falcon.extra.topSongSharedWith.includes("Daft Punk"), "DJ Falcon hit and shared credit match");

  const snoop = named.get("Snoop Dogg");
  const snoopExtra = extrasByArtist.get(snoop.id);
  const snoopTop = (collabsByArtist.get(snoop.id) ?? []).slice(0, 10).map((link) => `${model.artistsById.get(link.artistId).name} ${link.sharedSongs}`).join("|");
  assert(snoopExtra.collaboratorCount === 397 && snoopExtra.sharedSongCount === 1518, "Snoop Dogg collaboration totals match");
  assert(snoopTop === "Dr. Dre 177|Nate Dogg 117|Daz Dillinger 97|Tha Dogg Pound 82|Kurupt 81|Wiz Khalifa 58|Pharrell Williams 53|Charlie Wilson 48|2Pac 41|Soopafly 38", "Snoop Dogg top 10 collaborators match");
  const snoopLinks = buildCollabNetworkLinks(model.artistsById, collabsByArtist, snoop.id);
  const daz = model.artists.find((artist) => artist.name === "Daz Dillinger");
  const kurupt = model.artists.find((artist) => artist.name === "Kurupt");
  assert(snoopLinks.some((link) => !link.isCenter
    && new Set([link.artistAId, link.artistBId]).has(daz.id)
    && new Set([link.artistAId, link.artistBId]).has(kurupt.id)
    && link.sharedSongs === 100), "collab network includes collaborator links such as Daz Dillinger and Kurupt");
  const various = named.get("Various Artists");
  assert(!(collabsByArtist.get(various.id)?.length), "Various Artists appears in no collaboration pair");

  const groups = segmentCounts(defaults.artists, 400, 1);
  assert(groups["broad-high"] === 1057 && groups["broad-low"] === 1068 && groups["niche-high"] === 1074 && groups["niche-low"] === 1073, "default story group counts match");
  const ranked = [...defaults.artists].sort((a, b) => b.replayVsExpected - a.replayVsExpected || b.topTrackListeners - a.topTrackListeners);
  assert(ranked[0].name === "RM" && formatScore(ranked[0].replayVsExpected, { withTypical: false }) === "9.39×", "most replayed list starts with RM");
  assert(ranked.at(-1).name === "Dirty Pop" && formatScore(ranked.at(-1).replayVsExpected, { withTypical: false }) === "0.42×", "least replayed list starts with Dirty Pop");

  if (failures) throw new Error(`${failures} real-data acceptance checks failed`);
}
