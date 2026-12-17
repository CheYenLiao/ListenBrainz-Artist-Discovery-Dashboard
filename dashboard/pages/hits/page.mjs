import { HIT_TRY_ARTISTS, buildHitBands, hitBandIndex, hitEligibility, normalizeSearch } from "../../core.mjs";
import { $, formatCount, loadArtistExtras, loadDashboardModel, node, showDataError } from "../../shared/data.mjs";
import { initPageNavigation } from "../../shared/page-navigation.mjs";
import { createRecord } from "../../shared/record.mjs";

const state = { model: null, bands: [], selectedBand: null, pinned: null };

function percent(value) { return `${Math.round(value * 100)}%`; }

function noteText(label, text) {
  return [node("p", "note-label", label), node("p", "", text)];
}

function renderNote({ share = 0, result = null, includeExplanations = true } = {}) {
  const note = $("#hit-note");
  const record = createRecord({
    size: 104,
    labelColor: "var(--color-paper)",
    wedge: share,
    className: "sliced-record",
  });
  const resultLine = node("p", "hit-result");
  if (result instanceof Node) resultLine.append(result);
  else resultLine.textContent = result || "Click a bar or pin an artist.";
  const contents = [
    node("p", "note-kicker", "Hits vs. catalog"),
    record,
    resultLine,
  ];
  if (includeExplanations) {
    contents.push(
      ...noteText("What you're seeing", "How much of an artist's listening comes from their single biggest song. Only artists with 10 or more songs are included."),
      ...noteText("Why it matters", "Some artists rely on one song, while others have many songs pulling weight."),
    );
  }
  note.replaceChildren(...contents);
}

function renderBandNote(band) {
  const lower = Math.round(band.lower * 100);
  const upper = Math.round(band.upper * 100);
  const best = band.bestKnown.map(({ artist, extra }) => `${artist.name} (${percent(extra.topSongShare)})`).join(", ") || "none";
  renderNote({ result: `${formatCount(band.artists.length)} artists get ${lower}% to ${upper}% of their plays from one song. Best known: ${best}.` });
}

function renderPinnedNote(artist) {
  const extra = state.model.extrasByArtist.get(artist.id);
  const eligibility = hitEligibility(artist, extra);
  const result = node("span");
  const title = extra?.topSongTitle || "title not in sample";
  result.append(node("strong", "", artist.name), `: ${percent(extra?.topSongShare ?? 0)} of plays come from one song (${title}).`);
  if (!eligibility.eligible) result.append(document.createElement("br"), node("span", "note-highlight", eligibility.reason));
  if (extra?.topSongSharedWith.length) {
    result.append(document.createElement("br"), `Shared with: ${extra.topSongSharedWith.join(", ")}. `);
    const link = node("a", "", "See their collabs");
    link.href = `./collab.html?artist=${encodeURIComponent(artist.id)}`;
    result.append(link);
  }
  renderNote({ share: extra?.topSongShare ?? 0, result, includeExplanations: false });
}

function renderBars() {
  const maxCount = Math.max(...state.bands.map((band) => band.artists.length), 1);
  $("#hit-bars").replaceChildren(...state.bands.map((band) => {
    const button = node("button", "hit-band");
    button.type = "button";
    button.setAttribute("aria-pressed", String(state.selectedBand === band.index));
    button.setAttribute("aria-label", `${formatCount(band.artists.length)} artists from ${Math.round(band.lower * 100)}% to ${Math.round(band.upper * 100)}%`);
    button.style.setProperty("--bar-height", `${(band.artists.length / maxCount) * 70}%`);
    button.style.setProperty("--bar-opacity", state.selectedBand === band.index ? "1" : ".75");
    button.append(node("span", "hit-bar-fill"), node("span", "hit-count", formatCount(band.artists.length)));
    const pinnedExtra = state.pinned ? state.model.extrasByArtist.get(state.pinned.id) : null;
    if (state.pinned && hitEligibility(state.pinned, pinnedExtra).eligible && hitBandIndex(pinnedExtra.topSongShare) === band.index) {
      button.append(node("span", "hit-pin", state.pinned.name));
    }
    button.addEventListener("click", () => {
      state.selectedBand = state.selectedBand === band.index ? null : band.index;
      state.pinned = null;
      $("#hit-search").value = "";
      syncTryChips();
      renderBars();
      if (state.selectedBand === null) renderNote(); else renderBandNote(band);
    });
    return button;
  }));
}

function syncTryChips() {
  document.querySelectorAll(".hit-chip").forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.artistId === state.pinned?.id);
  });
}

function findArtist(value) {
  const query = normalizeSearch(value).trim();
  if (!query) return null;
  return state.model.artists.find((artist) => normalizeSearch(artist.name) === query)
    ?? state.model.artists.find((artist) => normalizeSearch(artist.name).startsWith(query))
    ?? state.model.artists.find((artist) => normalizeSearch(artist.name).includes(query));
}

function pinArtist(artist) {
  state.pinned = artist;
  state.selectedBand = null;
  $("#hit-search").value = artist.name;
  syncTryChips();
  renderBars();
  renderPinnedNote(artist);
}

function pinFromSearch() {
  const artist = findArtist($("#hit-search").value);
  if (artist) pinArtist(artist);
}

function buildTryChips() {
  const container = $("#hit-chips");
  for (const name of HIT_TRY_ARTISTS) {
    const artist = findArtist(name);
    if (!artist) continue;
    const chip = node("button", "hit-chip", name);
    chip.type = "button";
    chip.dataset.artistId = artist.id;
    chip.addEventListener("click", () => pinArtist(artist));
    container.append(chip);
  }
}

async function init() {
  initPageNavigation("hits");
  renderNote();
  try {
    state.model = await loadDashboardModel();
    await loadArtistExtras(state.model);
    state.bands = buildHitBands(state.model.artists, state.model.extrasByArtist);
    buildTryChips();
    $("#hit-options").replaceChildren(...state.model.artists.map((artist) => {
      const option = document.createElement("option");
      option.value = artist.name;
      return option;
    }));
    $("#hit-search").addEventListener("change", pinFromSearch);
    $("#hit-search").addEventListener("search", () => {
      if ($("#hit-search").value) pinFromSearch();
      else { state.pinned = null; syncTryChips(); renderBars(); renderNote(); }
    });
    renderBars();
  } catch (error) {
    showDataError($("#load-error"), error, "Hits vs. catalog could not be loaded.");
  }
}

init();
