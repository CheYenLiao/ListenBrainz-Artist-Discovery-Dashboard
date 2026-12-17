import {
  DEFAULT_FILTERS, defaultGenreSelection, genreLabelColor, genreSummaries,
} from "../../core.mjs";
import {
  $, $$, formatCount, formatRelative, loadDashboardModel, node, showDataError, visualNumber,
} from "../../shared/data.mjs";
import { createDetailPanel } from "../../shared/detail-panel.mjs";
import { initPageNavigation } from "../../shared/page-navigation.mjs";
import { createRecord, setTonearm } from "../../shared/record.mjs";
import { initOpeningSlider } from "./slider.mjs";

const state = {
  model: null,
  genreSummaries: [],
  showAllGenres: false,
  selectedGenreKey: "",
};

let detailPanel;
let genreObserver;
let genreResizeFrame;

function artistButton(artist, className = "artist-link") {
  const button = node("button", className, artist.name);
  button.type = "button";
  button.addEventListener("click", (event) => detailPanel.open(artist, event.currentTarget));
  return button;
}

function renderRanked() {
  const artists = state.model.artists
    .filter((artist) => artist.topTrackListeners >= DEFAULT_FILTERS.minAudience)
    .sort((a, b) => b.replayVsExpected - a.replayVsExpected || b.topTrackListeners - a.topTrackListeners);
  const render = (container, values, low = false) => {
    container.replaceChildren(...values.map((artist) => {
      const item = node("li");
      const button = artistButton(artist, `rank-button ${low ? "is-low" : "is-high"}`);
      button.append(node("span", "", formatRelative(artist.replayVsExpected)), node("span", "", `${formatCount(artist.topTrackListeners)} listeners`));
      item.append(button);
      return item;
    }));
  };
  render($("#most-list"), artists.slice(0, 10));
  render($("#least-list"), artists.slice(-10).reverse(), true);
}

function genreRows() {
  const eligible = state.genreSummaries.filter((genre) => genre.eligible);
  return state.showAllGenres ? eligible : defaultGenreSelection(eligible);
}

function drawGenreThread() {
  const wrap = $(".genre-story-wrap");
  const svg = $("#genre-thread");
  const path = $("path", svg);
  const rows = $$(".genre-record-row", wrap);
  if (!rows.length) return;
  const wrapBox = wrap.getBoundingClientRect();
  const points = rows.map((row) => {
    const box = $(".genre-record-button", row).getBoundingClientRect();
    return { x: box.left + box.width / 2 - wrapBox.left, y: box.top + box.height / 2 - wrapBox.top };
  });
  svg.setAttribute("viewBox", `0 0 ${wrapBox.width} ${wrap.scrollHeight}`);
  svg.style.height = `${wrap.scrollHeight}px`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const midY = (previous.y + current.y) / 2;
    d += ` C ${previous.x} ${midY}, ${current.x} ${midY}, ${current.x} ${current.y}`;
  }
  path.setAttribute("d", d);
  const length = path.getTotalLength();
  path.style.setProperty("--thread-length", `${length}px`);
  path.style.setProperty("--thread-offset", `${length}px`);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) path.style.setProperty("--thread-offset", "0px");
}

function updateThreadReveal() {
  const path = $("#genre-thread path");
  const rows = $$(".genre-record-row");
  if (!rows.length) return;
  const visible = rows.filter((row) => row.classList.contains("is-visible")).length / rows.length;
  const length = path.getTotalLength();
  path.style.setProperty("--thread-offset", `${length * (1 - visible)}px`);
}

function setupGenreReveal() {
  genreObserver?.disconnect();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !("IntersectionObserver" in window)) {
    $$(".genre-record-row").forEach((row) => row.classList.add("is-visible"));
    updateThreadReveal();
    return;
  }
  genreObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        genreObserver.unobserve(entry.target);
      }
    }
    updateThreadReveal();
  }, { threshold: .3 });
  $$(".genre-record-row").forEach((row) => genreObserver.observe(row));
}

function syncGenreSelection() {
  $$(".genre-record-row").forEach((row) => {
    const selected = row.dataset.key === state.selectedGenreKey;
    row.classList.toggle("is-selected", selected);
    $(".genre-record-button", row)?.setAttribute("aria-pressed", String(selected));
    const record = $(".record-component", row);
    if (record) setTonearm(record, selected);
  });
}

function renderGenres() {
  const rows = genreRows();
  const container = $("#genre-records");
  const maxCount = Math.max(...rows.map((row) => row.artistCount), 1);
  const styles = getComputedStyle(document.documentElement);
  const color = (token) => styles.getPropertyValue(token).trim();
  const palette = {
    highStart: color("--color-blue"), highEnd: color("--color-blue-text"),
    lowStart: color("--color-rose"), lowEnd: color("--color-ink"),
  };
  const maxSize = Math.min(
    container.clientWidth * visualNumber(styles, "--genre-width-ratio", .58),
    visualNumber(styles, "--genre-record-max", 440),
  );
  const elements = [];
  rows.forEach((genre, index) => {
    if (index > 0 && rows[index - 1].score >= 1 && genre.score < 1) {
      elements.push(node("div", "typical-line", "typical for their size (1.0×)"));
    }
    const size = maxSize * Math.sqrt(genre.artistCount / maxCount);
    const row = node("div", `genre-record-row ${index % 2 ? "record-right" : "record-left"}`);
    row.dataset.key = genre.key;
    row.style.setProperty("--record-size", `${size}px`);
    row.style.setProperty("--record-spin-period", `${7 / (genre.score ** 2)}s`);
    const button = node("button", "genre-record-button");
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", `${genre.label}, ${formatCount(genre.artistCount)} artists, ${formatRelative(genre.score)}`);
    button.append(createRecord({
      size,
      labelColor: genreLabelColor(genre.score, palette),
      labelText: genre.label,
      spin: true,
      genre: true,
    }));
    button.append(node("span", "record-orbit"));
    button.addEventListener("click", () => {
      state.selectedGenreKey = state.selectedGenreKey === genre.key ? "" : genre.key;
      syncGenreSelection();
    });
    const annotation = node("div", "record-annotation");
    annotation.append(
      node("strong", "", genre.label),
      node("span", "", `${formatCount(genre.artistCount)} artists, ${formatRelative(genre.score)}`),
      node("span", "selected-detail", `top song usually ${formatCount(Math.round(genre.medianTopTrackListeners))} listeners`),
    );
    annotation.append(Object.assign(node("a", "view-map", "Browse artists"), { href: "./artists.html" }));
    row.append(button, annotation);
    elements.push(row);
  });
  container.replaceChildren(...elements);
  $("#genre-table-body").replaceChildren(...rows.map((genre) => {
    const tr = node("tr");
    [genre.label, formatCount(genre.artistCount), formatRelative(genre.score), formatCount(Math.round(genre.medianTopTrackListeners))].forEach((value) => tr.append(node("td", "", value)));
    return tr;
  }));
  const eligibleCount = state.genreSummaries.filter((genre) => genre.eligible).length;
  $("#genre-count").textContent = `${formatCount(rows.length)} of ${formatCount(eligibleCount)} genres · at least 50 artists each`;
  requestAnimationFrame(() => { drawGenreThread(); setupGenreReveal(); syncGenreSelection(); });
}

function renderGenreKey() {
  const styles = getComputedStyle(document.documentElement);
  const palette = {
    highStart: styles.getPropertyValue("--color-blue").trim(),
    highEnd: styles.getPropertyValue("--color-blue-text").trim(),
    lowStart: styles.getPropertyValue("--color-rose").trim(),
    lowEnd: styles.getPropertyValue("--color-ink").trim(),
  };
  const container = $("#genre-visual-key");
  const sizeItem = node("div", "genre-key-item");
  const records = node("span", "genre-key-records");
  records.append(createRecord({ size: 20 }), createRecord({ size: 28 }));
  sizeItem.append(records, node("span", "", "bigger record = more artists"));

  const spinItem = node("div", "genre-key-item");
  const spinning = createRecord({ size: 28, spin: true, labelColor: genreLabelColor(1.2, palette) });
  spinning.style.setProperty("--record-spin-period", `${7 / (1.2 ** 2)}s`);
  spinItem.append(spinning, node("span", "", "faster spin = more replays"));

  const colorItem = node("div", "genre-key-item");
  colorItem.append(node("span", "", "label color:"));
  const samples = node("span", "genre-key-colors");
  for (const score of [.75, .9, 1, 1.1, 1.2]) {
    const sample = node("span", "genre-key-color");
    const circle = node("i");
    circle.style.backgroundColor = genreLabelColor(score, palette);
    sample.append(circle, node("small", "", `${score}×`));
    if (score === 1) sample.append(node("span", "", "typical"));
    samples.append(sample);
  }
  colorItem.append(samples);
  container.replaceChildren(sizeItem, spinItem, colorItem);
}

function refreshGenres() {
  state.genreSummaries = genreSummaries(state.model);
  renderGenres();
}

function bindIntro() {
  const toggle = $("#intro-toggle");
  const body = $("#intro-body");
  if (!toggle || !body) return;
  toggle.addEventListener("click", () => {
    const open = !body.classList.contains("is-open");
    body.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
}

async function init() {
  initPageNavigation("home");
  bindIntro();
  try {
    state.model = await loadDashboardModel();
    initOpeningSlider(state.model);
    detailPanel = createDetailPanel({
      model: state.model,
      dialog: $("#artist-dialog"),
      container: $("#artist-detail"),
      closeButton: $("#close-detail"),
      getThresholds: () => ({ reachLine: DEFAULT_FILTERS.reachLine, replayLine: DEFAULT_FILTERS.replayLine }),
      onTrackError: (error) => showDataError($("#load-error"), error, "Song details could not be loaded."),
    });
    renderGenreKey();
    refreshGenres();
    renderRanked();
    $("#show-all-genres").addEventListener("click", (event) => {
      state.showAllGenres = !state.showAllGenres;
      event.currentTarget.textContent = state.showAllGenres ? "Show default 12" : "Show all genres";
      renderGenres();
    });
    window.addEventListener("resize", () => {
      cancelAnimationFrame(genreResizeFrame);
      genreResizeFrame = requestAnimationFrame(renderGenres);
    });
    detailPanel.startTrackLoad();
  } catch (error) {
    showDataError($("#load-error"), error);
  }
}

init();
