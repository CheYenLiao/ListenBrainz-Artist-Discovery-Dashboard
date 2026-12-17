import { SEGMENT_LABELS, groupTrackVersions, segmentArtist } from "../core.mjs";
import {
  $, $$, formatCount, formatRelative, formatReplay, loadTrackIndex, node, visualNumber,
} from "./data.mjs";

function drawTrackScatter(canvas, tracks) {
  const box = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(box.width * ratio);
  canvas.height = Math.round(box.height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const styles = getComputedStyle(document.documentElement);
  const pad = visualNumber(styles, "--canvas-track-padding", 34);
  const canvasFontSize = styles.getPropertyValue("--canvas-font-size").trim();
  const pointRadius = visualNumber(styles, "--canvas-track-radius", 3);
  const labelWidth = visualNumber(styles, "--canvas-track-label-width", 85);
  const labelLeft = visualNumber(styles, "--canvas-track-label-left", 11);
  const labelOffset = visualNumber(styles, "--canvas-track-label-offset", 8);
  const log = (value) => Math.log10(Math.max(.1, value));
  const xMin = log(Math.min(...tracks.map((track) => track.listeners)));
  const xMax = log(Math.max(...tracks.map((track) => track.listeners)));
  const yMin = log(Math.min(...tracks.map((track) => track.replay)));
  const yMax = log(Math.max(...tracks.map((track) => track.replay)));
  const x = (value) => pad + ((log(value) - xMin) / Math.max(.001, xMax - xMin)) * (box.width - pad * 1.3);
  const y = (value) => box.height - pad - ((log(value) - yMin) / Math.max(.001, yMax - yMin)) * (box.height - pad * 1.3);
  ctx.fillStyle = styles.getPropertyValue("--color-surface");
  ctx.fillRect(0, 0, box.width, box.height);
  ctx.fillStyle = styles.getPropertyValue("--color-ink-muted");
  ctx.font = `${canvasFontSize} ${styles.getPropertyValue("--font-sans")}`;
  ctx.fillText("Listeners →", box.width - labelWidth, box.height - labelOffset);
  ctx.save();
  ctx.translate(labelLeft, labelWidth);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("Plays per listener →", 0, 0);
  ctx.restore();
  for (const track of tracks) {
    ctx.globalAlpha = track.listeners < 5 ? .18 : .72;
    ctx.fillStyle = styles.getPropertyValue("--color-high");
    ctx.beginPath();
    ctx.arc(x(track.listeners), y(track.replay), pointRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function renderTrackTable(container, tracks, sort = "listeners-desc") {
  const sorters = {
    "listeners-desc": (a, b) => Math.max(...b.tracks.map((track) => track.listeners)) - Math.max(...a.tracks.map((track) => track.listeners)),
    "plays-desc": (a, b) => Math.max(...b.tracks.map((track) => track.plays)) - Math.max(...a.tracks.map((track) => track.plays)),
    "replay-desc": (a, b) => Math.max(...b.tracks.map((track) => track.replay)) - Math.max(...a.tracks.map((track) => track.replay)),
    "name-asc": (a, b) => a.title.localeCompare(b.title),
  };
  const groups = groupTrackVersions(tracks).sort(sorters[sort]);
  const table = node("table", "track-table");
  const head = node("thead");
  const header = node("tr");
  [["name", "Song name"], ["listeners", "Listeners"], ["plays", "Plays"], ["replay", "Plays per listener"]].forEach(([key, label]) => {
    const th = node("th");
    th.scope = "col";
    const button = node("button", "", label);
    button.type = "button";
    button.dataset.trackSort = key;
    th.append(button);
    header.append(th);
  });
  head.append(header);
  const body = node("tbody");
  for (const group of groups) {
    if (group.versionCount > 1) {
      const row = node("tr", "version-row");
      const cell = node("td");
      cell.colSpan = 4;
      const details = node("details");
      details.append(node("summary", "", `${group.title} (${group.versionCount} versions)`));
      const nested = node("table", "track-table");
      const nestedBody = node("tbody");
      for (const track of group.tracks.sort((a, b) => b.listeners - a.listeners)) {
        const version = node("tr");
        version.append(
          node("td", "", track.name), node("td", "", formatCount(track.listeners)),
          node("td", "", formatCount(track.plays)), node("td", "", formatReplay(track.replay)),
        );
        nestedBody.append(version);
      }
      nested.append(nestedBody);
      details.append(nested);
      cell.append(details);
      row.append(cell);
      body.append(row);
    } else {
      const track = group.tracks[0];
      const row = node("tr");
      row.append(
        node("td", "", track.name), node("td", "", formatCount(track.listeners)),
        node("td", "", formatCount(track.plays)), node("td", "", formatReplay(track.replay)),
      );
      body.append(row);
    }
  }
  table.append(head, body);
  container.replaceChildren(table);
  $$("[data-track-sort]", table).forEach((button) => button.addEventListener("click", () => {
    renderTrackTable(container, tracks, button.dataset.trackSort === "name" ? "name-asc" : `${button.dataset.trackSort}-desc`);
  }));
}

export function createDetailPanel({ model, dialog, container, closeButton, getThresholds, onTrackError }) {
  let trigger = null;
  let artistId = "";
  let tracksState = "idle";
  let tracksError = null;

  function segmentLabel(artist) {
    const { reachLine, replayLine } = getThresholds();
    return SEGMENT_LABELS[segmentArtist(artist, reachLine, replayLine)];
  }

  function renderTracks(artist) {
    const status = $("#detail-track-status", container);
    if (!status) return;
    if (tracksState === "loading" || tracksState === "idle") { status.textContent = "Loading named song data…"; return; }
    if (tracksState === "error") { status.textContent = `Song data could not be loaded: ${tracksError.message}`; return; }
    const tracks = model.tracksByArtist.get(artist.id) ?? [];
    if (!tracks.length) {
      status.textContent = "No song names are available for this artist. Their artist-level numbers still apply.";
      return;
    }
    status.remove();
    const visual = $("#detail-track-visual", container);
    visual.hidden = false;
    drawTrackScatter($("#track-scatter", container), tracks);
    renderTrackTable($("#detail-track-table", container), tracks);
  }

  function open(artist, source) {
    trigger = source;
    artistId = artist.id;
    container.replaceChildren();
    const header = node("header", "detail-header");
    const title = node("h2", "", artist.name);
    title.id = "detail-name";
    const idRow = node("p", "detail-id", artist.id);
    const copy = node("button", "", "Copy MBID");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(artist.id);
      copy.textContent = "Copied";
    });
    idRow.append(copy);
    header.append(
      title,
      idRow,
      node("p", "", `Song names are available for ${formatCount(artist.namedRecordingCount)} of ${formatCount(artist.recordingCount)} songs.`),
    );
    const metrics = node("div", "detail-metrics");
    [
      [formatCount(artist.topTrackListeners), "Listeners on top song"],
      [formatReplay(artist.replay), "Plays per listener"],
      [formatRelative(artist.replayVsExpected), "vs. similar-size artists"],
      [segmentLabel(artist), "Segment"],
    ].forEach(([value, label]) => {
      const item = node("div");
      item.append(node("strong", "", value), node("span", "", label));
      metrics.append(item);
    });
    const status = node("p", "track-status", "Loading named song data…");
    status.id = "detail-track-status";
    const visual = node("section", "track-visual");
    visual.id = "detail-track-visual";
    visual.hidden = true;
    visual.append(node("h3", "", "Named songs"));
    const canvas = node("canvas");
    canvas.id = "track-scatter";
    canvas.setAttribute("aria-label", `${artist.name} named songs: listeners versus plays per listener`);
    visual.append(
      canvas,
      node("p", "track-note", "Songs with fewer than 5 listeners are faded. One person on repeat can make a small song look extreme."),
    );
    const table = node("div", "table-scroll");
    table.id = "detail-track-table";
    visual.append(table);
    container.append(header, metrics, status, visual);
    if (!dialog.open) dialog.showModal();
    renderTracks(artist);
  }

  async function startTrackLoad() {
    tracksState = "loading";
    try {
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      await loadTrackIndex(model);
      tracksState = "ready";
    } catch (error) {
      tracksState = "error";
      tracksError = error;
      onTrackError?.(error);
    }
    if (dialog.open) {
      const artist = model.artistsById.get(artistId);
      if (artist) renderTracks(artist);
    }
  }

  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => trigger?.focus());
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && dialog.open) dialog.close(); });
  return { open, startTrackLoad };
}
