import {
  DEFAULT_FILTERS, SEGMENT_LABELS, filterArtists, segmentArtist, sortArtists, topTagsForArtist,
} from "../../core.mjs";
import {
  $, $$, AUDIENCE_STEPS, PAGE_SIZE, formatCount, formatRelativeCell, formatReplay,
  loadDashboardModel, node, showDataError,
} from "../../shared/data.mjs";
import { createDetailPanel } from "../../shared/detail-panel.mjs";
import { createTagCombobox, renderFilterChips } from "../../shared/filter-controls.mjs";
import { initPageNavigation } from "../../shared/page-navigation.mjs";

const ALL_SEGMENTS = Object.keys(SEGMENT_LABELS);
const state = {
  model: null,
  filters: { ...DEFAULT_FILTERS, segments: [...ALL_SEGMENTS], search: "" },
  artists: [],
  page: 1,
  sort: "reach-desc",
};
let detailPanel;
let tagCombobox;

function resetState() {
  state.filters = { ...DEFAULT_FILTERS, segments: [...ALL_SEGMENTS], search: "" };
  state.page = 1;
  state.sort = "reach-desc";
}

function segmentInfo(artist) {
  const key = segmentArtist(artist, state.filters.reachLine, state.filters.replayLine);
  return { key, label: SEGMENT_LABELS[key] };
}

function artistButton(artist) {
  const button = node("button", "artist-link", artist.name);
  button.type = "button";
  button.addEventListener("click", (event) => detailPanel.open(artist, event.currentTarget));
  return button;
}

function renderCoverage() {
  const coverage = state.model.coverage;
  const items = [
    ["Songs with names", coverage.named_rows, coverage.popularity_rows],
    ["Artists with song names", coverage.artists_with_named_tracks, coverage.artists_total],
    ["Artists with tags", coverage.tagged_artists, coverage.artists_total],
  ];
  $("#coverage-bars").replaceChildren(...items.map(([label, value, total]) => {
    const item = node("div", "coverage-item");
    const copy = node("p");
    copy.append(node("strong", "", label), node("span", "", `${formatCount(value)} of ${formatCount(total)}`));
    const bar = node("div", "proportion");
    const fill = node("i");
    fill.style.width = `${(value / total) * 100}%`;
    bar.append(fill);
    item.append(copy, bar);
    return item;
  }));
}

function renderTable() {
  const sorted = sortArtists(state.artists, state.sort);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  state.page = Math.min(state.page, pages);
  const body = $("#artist-rows");
  body.replaceChildren();
  for (const artist of sorted.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE)) {
    const row = node("tr");
    const nameCell = node("td"); nameCell.append(artistButton(artist));
    const segment = segmentInfo(artist);
    const segmentCell = node("td", "segment-cell");
    segmentCell.append(node("i", `segment-marker ${segment.key.includes("high") ? "is-high" : "is-low"} ${segment.key.includes("broad") ? "is-broad" : "is-niche"}`), node("span", "", segment.label));
    row.append(
      nameCell,
      node("td", "", formatCount(artist.topTrackListeners)),
      node("td", "", formatReplay(artist.replay)),
      node("td", "", formatRelativeCell(artist.replayVsExpected)),
      segmentCell,
      node("td", "", `${formatCount(artist.namedRecordingCount)} of ${formatCount(artist.recordingCount)}`),
      node("td", "", topTagsForArtist(state.model, artist.id).map((tag) => tag.label).join(", ") || "—"),
    );
    body.append(row);
  }
  if (!sorted.length) {
    const row = node("tr"); const cell = node("td", "", "No artists match these filters. Try removing a filter or changing the search.");
    cell.colSpan = 7; row.append(cell); body.append(row);
  }
  $("#table-summary").textContent = `${formatCount(sorted.length)} artists`;
  $("#showing-count").textContent = `Showing ${formatCount(sorted.length)} of ${formatCount(state.model.coverage.artists_total)} artists`;
  $("#page-status").textContent = `Page ${state.page} of ${pages}`;
  $("#previous-page").disabled = state.page === 1;
  $("#next-page").disabled = state.page === pages;
}

function renderChips() {
  const chips = [];
  if (state.filters.tag) chips.push({ label: `Genre / tag: ${state.model.tagsByKey.get(state.filters.tag)?.label}`, remove: () => { state.filters.tag = ""; tagCombobox.sync(); update(); } });
  if (state.filters.minTagVotes !== 1) chips.push({ label: `At least ${state.filters.minTagVotes} tag votes`, remove: () => { state.filters.minTagVotes = 1; $("#min-votes").value = "1"; update(); } });
  if (state.filters.minAudience !== 20) chips.push({ label: `Minimum audience: ${formatCount(state.filters.minAudience)}`, remove: () => { state.filters.minAudience = 20; $("#min-audience").value = "3"; update(); } });
  if (!state.filters.genresOnly) chips.push({ label: "Including free-form tags", remove: () => { state.filters.genresOnly = true; $("#genres-only").checked = true; update(); } });
  if (state.filters.showRareTags) chips.push({ label: "Rare tags shown", remove: () => { state.filters.showRareTags = false; $("#rare-tags").checked = false; update(); } });
  const omitted = ALL_SEGMENTS.filter((segment) => !state.filters.segments.includes(segment));
  for (const segment of omitted) chips.push({ label: `Hide ${SEGMENT_LABELS[segment]}`, remove: () => { state.filters.segments.push(segment); $(`[name="segment"][value="${segment}"]`).checked = true; update(); } });
  renderFilterChips($("#active-filters"), chips);
}

function update() {
  const result = filterArtists(state.model, state.filters);
  state.artists = result.artists;
  state.page = 1;
  $("#audience-value").value = formatCount(state.filters.minAudience);
  $("#audience-hidden").textContent = `${formatCount(result.hiddenByAudience)} artists hidden as too small to judge`;
  renderChips(); renderTable();
}

function syncSortHeaders() {
  $$(".artist-table th").forEach((th) => th.setAttribute("aria-sort", "none"));
  $$(".artist-table th button[data-sort]").forEach((button) => {
    button.textContent = button.textContent.replace(/ [↑↓]$/, "");
    if (button.dataset.sort === state.sort.split("-")[0]) {
      const ascending = state.sort.endsWith("asc");
      button.closest("th").setAttribute("aria-sort", ascending ? "ascending" : "descending");
      button.textContent += ` ${ascending ? "↑" : "↓"}`;
    }
  });
}

function syncInputs() {
  $("#tag-search").value = ""; $("#genres-only").checked = true; $("#rare-tags").checked = false;
  $("#min-votes").value = "1"; $("#min-audience").value = "3"; $("#artist-table-search").value = "";
  $$('[name="segment"]').forEach((input) => { input.checked = true; });
  tagCombobox.sync(); syncSortHeaders();
}

function bindControls() {
  tagCombobox = createTagCombobox({
    model: state.model, input: $("#tag-search"), list: $("#tag-options"), clearButton: $("#tag-clear"),
    getFilters: () => state.filters, onSelect: (key) => { state.filters.tag = key; update(); },
  });
  $("#filters-button").addEventListener("click", (event) => {
    const panel = $("#filters-panel"); panel.hidden = !panel.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
  });
  $("#genres-only").addEventListener("change", (event) => {
    state.filters.genresOnly = event.target.checked;
    if (state.filters.tag && state.filters.genresOnly && !state.model.tagsByKey.get(state.filters.tag).isGenre) { state.filters.tag = ""; tagCombobox.sync(); }
    update();
  });
  $("#rare-tags").addEventListener("change", (event) => { state.filters.showRareTags = event.target.checked; update(); });
  $("#min-votes").addEventListener("change", (event) => { state.filters.minTagVotes = Number(event.target.value); update(); });
  $("#min-audience").addEventListener("input", (event) => { state.filters.minAudience = AUDIENCE_STEPS[Number(event.target.value)]; update(); });
  $$('[name="segment"]').forEach((input) => input.addEventListener("change", () => {
    state.filters.segments = $$('[name="segment"]:checked').map((item) => item.value); update();
  }));
  $("#artist-table-search").addEventListener("input", (event) => { state.filters.search = event.target.value; update(); });
  $("#reset-filters").addEventListener("click", () => { resetState(); syncInputs(); update(); });
  $$(".artist-table th button[data-sort]").forEach((button) => button.addEventListener("click", () => {
    const key = button.dataset.sort; const current = state.sort.split("-")[0];
    const direction = current === key && state.sort.endsWith("desc") ? "asc" : "desc";
    state.sort = key === "name" ? `name-${current === "name" && state.sort.endsWith("asc") ? "desc" : "asc"}` : `${key}-${direction}`;
    syncSortHeaders(); renderTable();
  }));
  $("#previous-page").addEventListener("click", () => { state.page -= 1; renderTable(); });
  $("#next-page").addEventListener("click", () => { state.page += 1; renderTable(); });
}

async function initialize() {
  initPageNavigation("artists");
  try {
    state.model = await loadDashboardModel();
    renderCoverage();
    detailPanel = createDetailPanel({
      model: state.model, dialog: $("#artist-dialog"), container: $("#artist-detail"), closeButton: $("#close-detail"),
      getThresholds: () => state.filters,
      onTrackError: (error) => showDataError($("#load-error"), error, "Named song data could not be loaded."),
    });
    bindControls(); syncSortHeaders(); update(); detailPanel.startTrackLoad();
  } catch (error) {
    showDataError($("#load-error"), error);
    $("#main").classList.add("has-load-error");
  }
}

initialize();
