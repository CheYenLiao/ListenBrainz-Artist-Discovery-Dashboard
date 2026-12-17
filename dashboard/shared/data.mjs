import {
  buildArtistExtrasIndex, buildCollabIndex, buildModel, buildTrackIndex, formatScore,
  parseCsv, validateHeaders,
} from "../core.mjs";

export const DATA_ROOT = "../processed/reach_replay";
export const AUDIENCE_STEPS = [1, 5, 10, 20, 50, 100, 250, 500, 1000];
export const PAGE_SIZE = 50;
export const countFormat = new Intl.NumberFormat("en-US");
export const replayFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function formatCount(value) { return countFormat.format(value); }
export function formatReplay(value) { return replayFormat.format(value); }
export function formatRelative(value) { return formatScore(value); }
export function formatRelativeCell(value) { return formatScore(value, { withTypical: false }); }

export async function loadCsv(file) {
  const response = await fetch(`${DATA_ROOT}/${file}`);
  if (!response.ok) throw new Error(`${file} returned ${response.status} ${response.statusText}`);
  const parsed = parseCsv(await response.text());
  validateHeaders(file, parsed.headers);
  return parsed.records;
}

export async function loadJson(file) {
  const response = await fetch(`${DATA_ROOT}/${file}`);
  if (!response.ok) throw new Error(`${file} returned ${response.status} ${response.statusText}`);
  try { return await response.json(); } catch (_) { throw new Error(`${file} is not valid JSON`); }
}

export async function loadDashboardModel() {
  const [artists, tags, artistTags, curve, coverage] = await Promise.all([
    loadCsv("artists.csv"), loadCsv("tags.csv"), loadCsv("artist_tags.csv"), loadCsv("reach_curve.csv"), loadJson("coverage.json"),
  ]);
  return buildModel({ artists, tags, artistTags, curve, coverage });
}

export async function loadTrackIndex(model) {
  const tracks = await loadCsv("tracks.csv");
  model.tracksByArtist = buildTrackIndex(tracks, model.artistsById);
  return model.tracksByArtist;
}

export async function loadArtistExtras(model) {
  const rows = await loadCsv("artist_extras.csv");
  model.extrasByArtist = buildArtistExtrasIndex(rows, model.artistsById);
  return model.extrasByArtist;
}

export async function loadCollabs(model) {
  if (!model.extrasByArtist) await loadArtistExtras(model);
  const rows = await loadCsv("collabs.csv");
  model.collabsByArtist = buildCollabIndex(rows, model.artistsById, model.extrasByArtist);
  return model.collabsByArtist;
}

export function dataErrorMessage(error, lead = "The dashboard data could not be loaded.") {
  return {
    lead,
    detail: `${error.message}. Expected artists.csv, tracks.csv, tags.csv, artist_tags.csv, reach_curve.csv, artist_extras.csv, collabs.csv, and coverage.json in processed/reach_replay/. Run python3 build_reach_replay_data.py.`,
  };
}

export function showDataError(container, error, lead) {
  const message = dataErrorMessage(error, lead);
  container.hidden = false;
  container.replaceChildren(node("strong", "", message.lead), node("p", "", message.detail));
}

export function visualNumber(styles, token, fallback) {
  const value = Number.parseFloat(styles.getPropertyValue(token));
  return Number.isFinite(value) ? value : fallback;
}

export function visualList(styles, token, fallback) {
  const values = styles.getPropertyValue(token).trim().split(/\s+/).map(Number).filter(Number.isFinite);
  return values.length ? values : fallback;
}
