import {
  buildCollabNetworkLinks, collabNetwork, nodeColor, normalizeSearch, pinDraggedNode,
} from "../../core.mjs";
import {
  $, formatCount, loadCollabs, loadDashboardModel, node, showDataError,
} from "../../shared/data.mjs";
import { initPageNavigation } from "../../shared/page-navigation.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const W = 1040;
const H = 580;
const CX = 470;
const CY = 288;
const CHIP_ARTISTS = ["Snoop Dogg", "Daft Punk", "Hans Zimmer", "Bruce Springsteen"];
const state = {
  model: null,
  centerId: "",
  limit: 10,
  nodes: [],
  links: [],
  nodeById: new Map(),
  frame: 0,
  panelPinned: false,
  panelHovered: false,
  panelFocused: false,
  centerPointer: false,
  centerFocus: false,
  hoveredId: "",
  drag: null,
};

function svgNode(name, attributes = {}, parent = null, text = null) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== null) element.textContent = text;
  parent?.append(element);
  return element;
}

function mixHex(start, end, amount) {
  const channels = (hex) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  const left = channels(start);
  const right = channels(end);
  return `#${left.map((value, index) => Math.round(value + (right[index] - value) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function addGradient(defs, id, type, attributes, stops) {
  const gradient = svgNode(type, { id, ...attributes }, defs);
  for (const [offset, color, opacity] of stops) {
    svgNode("stop", { offset, "stop-color": color, "stop-opacity": opacity }, gradient);
  }
}

function drawMarble(group, radius, color, id) {
  const pale = mixHex(color, "#ffffff", .72);
  const deep = mixHex(color, "#5b0015", .5);
  const defs = $("#collab-defs");
  addGradient(defs, `${id}-body`, "radialGradient", { cx: ".34", cy: ".28", r: ".92" }, [
    ["0", "#ffffff", .92], [".18", pale, .8], [".58", color, .72], [".88", deep, .62], ["1", deep, .45],
  ]);
  addGradient(defs, `${id}-rim`, "radialGradient", { cx: ".66", cy: ".74", r: ".55" }, [
    [".55", pale, 0], ["1", "#ffffff", .75],
  ]);
  addGradient(defs, `${id}-glow`, "radialGradient", {}, [
    [".45", color, .34], ["1", color, 0],
  ]);
  svgNode("ellipse", {
    cx: radius * .2, cy: radius * .5, rx: radius * 1.25, ry: radius * .75,
    fill: `url(#${id}-glow)`, "pointer-events": "none",
  }, group);
  svgNode("ellipse", {
    cx: radius * .18, cy: radius * .42, rx: radius * .8, ry: radius * .3,
    fill: "#5b0015", "fill-opacity": .16, "pointer-events": "none",
  }, group);
  svgNode("circle", {
    class: "marble-body", r: radius, fill: `url(#${id}-body)`, stroke: deep,
    "stroke-opacity": .45, "stroke-width": 1,
  }, group);
  svgNode("circle", { r: radius, fill: `url(#${id}-rim)`, "pointer-events": "none" }, group);
  svgNode("ellipse", {
    cx: -radius * .34, cy: -radius * .38, rx: radius * .3, ry: radius * .19,
    fill: "#ffffff", "fill-opacity": .92,
    transform: `rotate(-32 ${-radius * .34} ${-radius * .38})`, "pointer-events": "none",
  }, group);
  svgNode("circle", {
    cx: -radius * .13, cy: -radius * .55, r: radius * .07,
    fill: "#ffffff", "fill-opacity": .8, "pointer-events": "none",
  }, group);
  svgNode("path", {
    d: `M${-radius * .72} ${radius * .42} A${radius * .84} ${radius * .84} 0 0 0 ${radius * .2} ${radius * .8}`,
    fill: "none", stroke: "#ffffff", "stroke-opacity": .5,
    "stroke-width": Math.max(1, radius * .07), "stroke-linecap": "round", "pointer-events": "none",
  }, group);
}

function addNode(nodeData, layer) {
  const group = svgNode("g", {
    class: "network-node",
    tabindex: 0,
    role: "button",
    "data-node-id": nodeData.id,
    "aria-label": nodeData.i === 0
      ? `${nodeData.artist.name}, center artist, ${nodeData.artist.replayVsExpected.toFixed(2)}× typical replay`
      : `${nodeData.artist.name}, ${formatCount(nodeData.sharedWithCenter)} shared songs`,
  }, layer);
  nodeData.element = group;
  const color = nodeColor(nodeData.artist.replayVsExpected, nodeData.artist.topTrackListeners);
  drawMarble(group, nodeData.R, color, `marble-${nodeData.i}`);
  const name = svgNode("text", {
    class: `network-node-label network-node-name${nodeData.i === 0 ? " network-center-name" : ""}`,
    y: nodeData.R + (nodeData.i === 0 ? 23 : 21),
  }, group, nodeData.artist.name);
  if (nodeData.i === 0) name.setAttribute("font-weight", "700");
  svgNode("text", {
    class: `network-node-label network-node-metric${nodeData.i === 0 ? " network-center-metric" : ""}`,
    y: nodeData.R + (nodeData.i === 0 ? 41 : 36),
  }, group, nodeData.i === 0
    ? `${nodeData.artist.replayVsExpected.toFixed(2)}× typical`
    : `${formatCount(nodeData.sharedWithCenter)} shared songs`);

  group.addEventListener("pointerenter", () => {
    state.hoveredId = nodeData.id;
    if (nodeData.i === 0) state.centerPointer = true;
    updateFocus();
    renderSpotlight();
  });
  group.addEventListener("pointerleave", () => {
    if (state.hoveredId === nodeData.id) state.hoveredId = "";
    if (nodeData.i === 0) state.centerPointer = false;
    updateFocus();
    renderSpotlight();
  });
  group.addEventListener("focus", () => {
    state.hoveredId = nodeData.id;
    if (nodeData.i === 0) state.centerFocus = true;
    updateFocus();
    renderSpotlight();
  });
  group.addEventListener("blur", (event) => {
    if (state.hoveredId === nodeData.id) state.hoveredId = "";
    if (nodeData.i === 0) state.centerFocus = false;
    updateFocus();
    renderSpotlight();
  });
  group.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    activateNode(nodeData);
  });
  if (nodeData.i === 0) group.addEventListener("click", () => activateNode(nodeData));
}

function drawLink(link, index, maxShared) {
  const a = state.nodeById.get(link.artistAId);
  const b = state.nodeById.get(link.artistBId);
  if (!a || !b) return null;
  const width = 1 + 6 * Math.sqrt(link.sharedSongs / Math.max(1, maxShared));
  const group = svgNode("g", {
    class: `network-link-group ${link.isCenter ? "is-center-link" : "is-collaborator-link"}`,
    "data-a": a.id,
    "data-b": b.id,
  }, $("#collab-links"));
  const path = svgNode("path", {
    class: `network-link ${link.isCenter ? "is-center-link" : "is-collaborator-link"}`,
    "stroke-width": width,
  }, group);
  link.element = path;
  link.badge = null;
  link.a = a;
  link.b = b;
  link.width = width;
  link.bend = index % 2 ? 1 : -1;
  if (link.isCenter || link.sharedSongs >= 25) {
    const badge = svgNode("g", { class: "network-link-badge", "aria-hidden": "true" }, group);
    const label = String(link.sharedSongs);
    const badgeWidth = Math.max(30, label.length * 7 + 14);
    svgNode("rect", { x: -badgeWidth / 2, y: -9, width: badgeWidth, height: 18, rx: 9 }, badge);
    svgNode("text", { x: 0, y: 1 }, badge, label);
    link.badge = badge;
  }
  link.element.parentElement.dataset.opacity = link.isCenter ? ".42" : ".18";
  return link;
}

function drawLinkPath(link) {
  const { a, b } = link;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const mx = (a.x + b.x) / 2 - dy / length * length * .1 * link.bend;
  const my = (a.y + b.y) / 2 + dx / length * length * .1 * link.bend;
  link.element.setAttribute("d", `M${a.x} ${a.y} Q${mx} ${my} ${b.x} ${b.y}`);
  if (link.badge) {
    link.badge.setAttribute("transform", `translate(${(a.x + b.x) / 4 + mx / 2} ${(a.y + b.y) / 4 + my / 2})`);
  }
}

function tick(heat) {
  for (let i = 0; i < state.nodes.length; i += 1) {
    for (let j = i + 1; j < state.nodes.length; j += 1) {
      const a = state.nodes[i];
      const b = state.nodes[j];
      let dx = (b.x - a.x) * .72;
      let dy = b.y - a.y;
      const distanceSquared = dx * dx + dy * dy + .01;
      const distance = Math.sqrt(distanceSquared);
      let force = 5200 / distanceSquared;
      const minimum = a.R + b.R + 62;
      if (distance < minimum) force += (minimum - distance) * .6;
      dx /= distance;
      dy /= distance;
      if (!a.fixed) { a.vx -= dx * force * heat; a.vy -= dy * force * heat; }
      if (!b.fixed) { b.vx += dx * force * heat; b.vy += dy * force * heat; }
    }
  }
  state.links.forEach((link) => {
    const { a, b } = link;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const distance = Math.hypot(dx, dy) || 1;
    const centerLink = a.i === 0 || b.i === 0;
    const length = centerLink ? 250 : 215;
    const spring = (centerLink ? .026 : .004) * Math.min(1, Math.sqrt(link.sharedSongs) / 6 + .2);
    const force = (distance - length) * spring * heat;
    if (!a.fixed) { a.vx += dx / distance * force; a.vy += dy / distance * force; }
    if (!b.fixed) { b.vx -= dx / distance * force; b.vy -= dy / distance * force; }
  });
  state.nodes.forEach((item) => {
    if (item.fixed) { item.vx = 0; item.vy = 0; return; }
    item.vy += (CY - item.y) * .0022 * heat;
    item.vx *= .84;
    item.vy *= .84;
    item.x = Math.max(item.R + 80, Math.min(W - item.R - 96, item.x + item.vx));
    item.y = Math.max(item.R + 18, Math.min(H - item.R - 40, item.y + item.vy));
  });
}

function draw() {
  for (const link of state.links) drawLinkPath(link);
  for (const item of state.nodes) item.element.setAttribute("transform", `translate(${item.x} ${item.y})`);
  updateFocus();
}

function clientPoint(event) {
  const svg = $("#collab-network");
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  return point.matrixTransform(svg.getScreenCTM().inverse());
}

function updateFocus() {
  const focusId = state.hoveredId;
  if (!focusId) {
    for (const item of state.nodes) item.element.style.opacity = "1";
    for (const link of state.links) link.element.style.opacity = link.isCenter ? ".42" : ".18";
    return;
  }
  const related = new Set([focusId]);
  for (const link of state.links) {
    if (link.artistAId === focusId) related.add(link.artistBId);
    if (link.artistBId === focusId) related.add(link.artistAId);
  }
  for (const item of state.nodes) item.element.style.opacity = related.has(item.id) ? "1" : ".18";
  for (const link of state.links) {
    link.element.style.opacity = link.artistAId === focusId || link.artistBId === focusId ? ".9" : ".08";
  }
}

function topCollaboratorName(artistId) {
  const first = state.model.collabsByArtist.get(artistId)?.find((link) => link.artistId !== state.centerId);
  if (!first) return "—";
  const artist = state.model.artistsById.get(first.artistId);
  return `${artist.name} (${formatCount(first.sharedSongs)})`;
}

function setSpotlightOpen(open) {
  const panel = $("#spotlight");
  const tab = $("#spotlight-tab");
  panel.classList.toggle("is-open", open);
  tab.setAttribute("aria-expanded", String(open));
}

function renderSpotlight() {
  const network = collabNetwork(state.model.artistsById, state.model.collabsByArtist, state.centerId, state.limit);
  if (!network.center) return;
  const center = network.center;
  const extra = state.model.extrasByArtist.get(center.id);
  const hovered = state.nodeById.get(state.hoveredId);
  const connection = hovered && hovered.i !== 0 ? hovered : null;
  const content = $("#spotlight-content");
  const kicker = node("p", "spotlight-kicker", "Connection spotlight");
  const heading = node("h2", "", `${center.name}'s shared credits`);
  const total = node("p", "spotlight-total", formatCount(extra.collaboratorCount));
  const totalLabel = node("p", "spotlight-total-label", `collaborators · ${formatCount(extra.sharedSongCount)} shared songs`);
  const label = node("p", "spotlight-connection-label", connection ? "Highlighted connection" : "Most shared songs");
  const box = node("div", "spotlight-connection");
  if (connection) {
    const replay = connection.artist.topTrackListeners < 20
      ? "Too few listeners to judge replay."
      : `${connection.artist.replayVsExpected.toFixed(2)}× typical replay for their size`;
    box.append(
      node("strong", "", connection.artist.name),
      node("span", "", `${formatCount(connection.sharedWithCenter)} songs shared with ${center.name}`),
      node("span", "", replay),
      node("span", "", `Most songs with: ${topCollaboratorName(connection.id)}`),
    );
  } else {
    box.append(
      node("strong", "", center.name),
      node("span", "", `${formatCount(extra.sharedSongCount)} shared songs`),
      node("span", "", center.topTrackListeners < 20
        ? "Too few listeners to judge replay."
        : `${center.replayVsExpected.toFixed(2)}× typical replay for their size`),
      node("span", "", `Most songs with: ${topCollaboratorName(center.id)}`),
    );
  }
  const strongest = node("h3", "spotlight-strongest", "Strongest links");
  const links = node("div", "spotlight-links");
  for (const collaborator of network.collaborators.slice(0, 3)) {
    const button = node("button", "spotlight-link");
    button.type = "button";
    button.append(
      node("span", "", collaborator.artist.name),
      node("span", "", formatCount(collaborator.sharedSongs)),
    );
    button.addEventListener("click", () => selectArtist(collaborator.artistId));
    links.append(button);
  }
  content.replaceChildren(kicker, heading, total, totalLabel, label, box, strongest, links);
  setSpotlightOpen(state.panelPinned || state.centerPointer || state.centerFocus || state.panelHovered || state.panelFocused);
}

function activateNode(item) {
  if (item.i === 0) {
    state.panelPinned = !state.panelPinned;
    renderSpotlight();
    return;
  }
  selectArtist(item.id);
}

function buildNetwork() {
  window.cancelAnimationFrame(state.frame);
  const network = collabNetwork(state.model.artistsById, state.model.collabsByArtist, state.centerId, state.limit);
  if (!network.center) return;
  const defs = $("#collab-defs");
  const linksLayer = $("#collab-links");
  const nodesLayer = $("#collab-nodes");
  defs.replaceChildren();
  linksLayer.replaceChildren();
  nodesLayer.replaceChildren();
  state.hoveredId = "";
  state.centerPointer = false;
  state.centerFocus = false;
  state.panelPinned = false;
  state.nodes = [];
  state.nodeById = new Map();
  const maxShared = Math.max(1, ...network.collaborators.map((item) => item.sharedSongs));
  state.nodes.push({
    id: network.center.id,
    artist: network.center,
    i: 0,
    R: 34,
    x: CX,
    y: CY,
    vx: 0,
    vy: 0,
    fixed: true,
    sharedWithCenter: 0,
  });
  network.collaborators.forEach((collaborator, index) => {
    const angle = -Math.PI / 2 + Math.PI * 2 * index / Math.max(1, network.collaborators.length);
    const radiusScale = Math.sqrt(collaborator.sharedSongs / maxShared);
    const nodeRadius = 13 + 18 * radiusScale;
    state.nodes.push({
      id: collaborator.artistId,
      artist: collaborator.artist,
      i: index + 1,
      R: nodeRadius,
      x: CX + 205 * Math.cos(angle),
      y: CY + 205 * Math.sin(angle),
      vx: 0,
      vy: 0,
      fixed: false,
      sharedWithCenter: collaborator.sharedSongs,
    });
  });
  state.nodeById = new Map(state.nodes.map((item) => [item.id, item]));
  const linkRows = buildCollabNetworkLinks(state.model.artistsById, state.model.collabsByArtist, state.centerId, state.limit);
  const maxLinkShared = Math.max(1, ...linkRows.map((link) => link.sharedSongs));
  state.links = linkRows.map((link, index) => drawLink(link, index, maxLinkShared)).filter(Boolean);
  state.nodes.forEach((item) => addNode(item, nodesLayer));
  document.querySelectorAll(".collab-chip").forEach((chip) => chip.classList.toggle("is-active", chip.dataset.artistId === network.center.id));
  $("#collab-search").value = network.center.name;
  $("#show-more-collabs").hidden = network.totalCollaborators <= 10;
  $("#show-more-collabs").textContent = state.limit === 10 ? "Show more" : "Show top 10";
  renderSpotlight();

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    for (let step = 0; step < 500; step += 1) tick(1);
    draw();
    return;
  }
  let heat = 1;
  const animate = () => {
    tick(heat);
    draw();
    heat *= .94;
    if (heat > .025) state.frame = window.requestAnimationFrame(animate);
  };
  state.frame = window.requestAnimationFrame(animate);
}

function selectArtist(artistId, { updateUrl = true } = {}) {
  if (!state.model.artistsById.has(artistId) || state.model.extrasByArtist.get(artistId)?.isPlaceholder) {
    $("#collab-search-status").textContent = "Choose a listed artist with shared song credits.";
    return;
  }
  $("#collab-search-status").textContent = "";
  state.centerId = artistId;
  state.limit = 10;
  if (updateUrl) history.replaceState(null, "", `?artist=${encodeURIComponent(artistId)}`);
  buildNetwork();
}

function eligibleArtists() {
  return state.model.artists.filter((artist) => !state.model.extrasByArtist.get(artist.id)?.isPlaceholder);
}

function findArtist(value) {
  const query = normalizeSearch(value).trim();
  if (!query) return null;
  const artists = eligibleArtists();
  return artists.find((artist) => normalizeSearch(artist.name) === query)
    ?? artists.find((artist) => normalizeSearch(artist.name).startsWith(query))
    ?? artists.find((artist) => normalizeSearch(artist.name).includes(query));
}

function buildChips() {
  const container = $("#collab-chips");
  for (const name of CHIP_ARTISTS) {
    const artist = state.model.artists.find((item) => item.name === name);
    if (!artist) continue;
    const chip = node("button", "collab-chip", name);
    chip.type = "button";
    chip.dataset.artistId = artist.id;
    chip.addEventListener("click", () => selectArtist(artist.id));
    container.append(chip);
  }
}

function bindSpotlight() {
  const panel = $("#spotlight");
  const tab = $("#spotlight-tab");
  panel.addEventListener("pointerenter", () => {
    state.panelHovered = true;
    setSpotlightOpen(true);
  });
  panel.addEventListener("pointerleave", () => {
    state.panelHovered = false;
    setSpotlightOpen(state.panelPinned || state.centerPointer || state.centerFocus || state.panelFocused);
  });
  panel.addEventListener("focusin", () => {
    state.panelFocused = true;
    setSpotlightOpen(true);
  });
  panel.addEventListener("focusout", (event) => {
    if (!panel.contains(event.relatedTarget)) {
      state.panelFocused = false;
      setSpotlightOpen(state.panelPinned || state.centerPointer || state.centerFocus || state.panelHovered);
    }
  });
  tab.addEventListener("click", () => {
    state.panelPinned = !state.panelPinned;
    renderSpotlight();
  });
}

function bindNetworkPointer() {
  const svg = $("#collab-network");
  svg.addEventListener("pointerdown", (event) => {
    const group = event.target.closest(".network-node");
    if (!group) return;
    const item = state.nodeById.get(group.dataset.nodeId);
    if (!item || item.i === 0) return;
    const point = clientPoint(event);
    pinDraggedNode(item, item.x, item.y);
    state.drag = { item, pointerId: event.pointerId, startX: point.x, startY: point.y, moved: false };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", (event) => {
    if (!state.drag || state.drag.pointerId !== event.pointerId) return;
    const point = clientPoint(event);
    if (Math.hypot(point.x - state.drag.startX, point.y - state.drag.startY) >= 4) state.drag.moved = true;
    if (!state.drag.moved) return;
    pinDraggedNode(state.drag.item, point.x, point.y);
    draw();
  });
  const finish = (event) => {
    if (!state.drag || state.drag.pointerId !== event.pointerId) return;
    const { item, moved } = state.drag;
    state.drag = null;
    svg.releasePointerCapture(event.pointerId);
    if (!moved) {
      item.fixed = false;
      activateNode(item);
    }
    draw();
  };
  svg.addEventListener("pointerup", finish);
  svg.addEventListener("pointercancel", (event) => {
    if (state.drag?.pointerId === event.pointerId) {
      state.drag = null;
      svg.releasePointerCapture(event.pointerId);
      draw();
    }
  });
}

async function init() {
  initPageNavigation("collab");
  bindSpotlight();
  bindNetworkPointer();
  try {
    state.model = await loadDashboardModel();
    await loadCollabs(state.model);
    const artists = eligibleArtists();
    $("#collab-options").replaceChildren(...artists.map((artist) => {
      const option = document.createElement("option");
      option.value = artist.name;
      return option;
    }));
    buildChips();
    const requested = new URLSearchParams(location.search).get("artist");
    const fallback = state.model.artists.find((artist) => artist.name === "Snoop Dogg");
    state.centerId = state.model.artistsById.has(requested)
      && !state.model.extrasByArtist.get(requested)?.isPlaceholder ? requested : fallback.id;
    $("#collab-search").addEventListener("change", () => {
      const artist = findArtist($("#collab-search").value);
      if (artist) selectArtist(artist.id);
      else $("#collab-search-status").textContent = "No matching artist was found.";
    });
    $("#show-more-collabs").addEventListener("click", () => {
      state.limit = state.limit === 10 ? 20 : 10;
      buildNetwork();
    });
    $("#reset-layout").addEventListener("click", buildNetwork);
    buildNetwork();
  } catch (error) {
    showDataError($("#load-error"), error, "Shared song credits could not be loaded.");
  }
}

init();
