const SVG_NS = "http://www.w3.org/2000/svg";

export function genreRecordGeometry() {
  const center = Object.freeze({ x: 50, y: 50 });
  return Object.freeze({
    discCenter: center,
    labelCenter: center,
    spindleCenter: center,
    printedLine: Object.freeze({ x: 42, y: 56.8, width: 16, height: 1.3 }),
    nameBaseline: 47,
  });
}

function svgNode(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function wedgePath(share) {
  const end = -Math.PI / 2 + Math.PI * 2 * share;
  const x = 50 + Math.cos(end) * 48;
  const y = 50 + Math.sin(end) * 48;
  return `M 50 50 L 50 2 A 48 48 0 ${share > .5 ? 1 : 0} 1 ${x} ${y} Z`;
}

function labelTextColor(labelColor) {
  if (!/^#[0-9a-f]{6}$/i.test(labelColor)) return "var(--color-ink)";
  const channels = [1, 3, 5].map((index) => Number.parseInt(labelColor.slice(index, index + 2), 16) / 255);
  const luminance = channels.reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  return luminance < .43 ? "var(--color-paper)" : "var(--color-ink)";
}

function createTonearm(genre = false) {
  const arm = svgNode("g", { class: "record-tonearm" });
  arm.append(svgNode("rect", { class: "record-counterweight", x: 91, y: 12, width: 12, height: 7, rx: 2 }));
  arm.append(svgNode("path", { class: "record-arm", d: genre ? "M 96 23 L 88 39 L 79 58" : "M 94 26 L 84 42 L 70 64" }));
  arm.append(svgNode("rect", genre
    ? { class: "record-headshell", x: 74, y: 55, width: 10, height: 6, rx: 1, transform: "rotate(-22 79 58)" }
    : { class: "record-headshell", x: 65, y: 61, width: 11, height: 6, rx: 1 }));
  arm.append(svgNode("circle", { class: "record-pivot", cx: 96, cy: 23, r: 8 }));
  return arm;
}

export function createRecord({
  size = 64,
  labelColor = "var(--color-blue)",
  labelText = "",
  spin = false,
  tonearm = false,
  tonearmOn = false,
  wedge = null,
  genre = false,
  className = "",
} = {}) {
  const root = document.createElement("span");
  root.className = `record-component${spin ? " is-spinning" : ""}${genre ? " is-genre-record" : ""}${className ? ` ${className}` : ""}`;
  root.style.setProperty("--record-component-size", `${size}px`);
  root.style.setProperty("--record-label-color", labelColor);
  root.style.setProperty("--record-label-text-color", labelTextColor(labelColor));
  if (tonearmOn) root.classList.add("has-tonearm-on");

  const svg = svgNode("svg", { viewBox: "0 0 120 120", "aria-hidden": "true", focusable: "false" });
  const geometry = genreRecordGeometry();
  if (genre) {
    svg.append(svgNode("ellipse", { class: "record-flat-shadow", cx: 62, cy: 66, rx: 48, ry: 30 }));
    svg.append(svgNode("ellipse", { class: "record-edge", cx: 50, cy: 54, rx: 48, ry: 30 }));
  }
  const rotor = svgNode("g", { class: "record-rotor" });
  rotor.append(svgNode("circle", { class: "record-disc", cx: geometry.discCenter.x, cy: geometry.discCenter.y, r: 48 }));
  if (wedge !== null && Number(wedge) > 0) {
    const share = Math.min(1, Math.max(0, Number(wedge)));
    rotor.append(share >= 1
      ? svgNode("circle", { class: "record-wedge", cx: 50, cy: 50, r: 48 })
      : svgNode("path", { class: "record-wedge", d: wedgePath(share) }));
  }
  const grooveRadii = genre
    ? Array.from({ length: 35 }, (_, index) => 46.56 - index * .768).filter((radius) => radius >= 20.16)
    : [44, 40, 36, 32, 28, 24];
  for (const radius of grooveRadii) rotor.append(svgNode("circle", { class: "record-groove", cx: 50, cy: 50, r: radius }));
  if (genre) for (const radius of [42.24, 36.96, 31.68, 25.92]) rotor.append(svgNode("circle", { class: "record-song-gap", cx: 50, cy: 50, r: radius }));
  rotor.append(svgNode("circle", { class: "record-label-ring", cx: geometry.labelCenter.x, cy: geometry.labelCenter.y, r: 17 }));
  rotor.append(svgNode("circle", { class: "record-label", cx: geometry.labelCenter.x, cy: geometry.labelCenter.y, r: 15.8 }));
  if (genre) {
    const line = geometry.printedLine;
    rotor.append(svgNode("rect", {
      class: "record-label-line", x: line.x, y: line.y, width: line.width, height: line.height, rx: .65,
    }));
  } else rotor.append(svgNode("circle", { class: "record-spin-mark", cx: 50, cy: 39, r: 1.8 }));
  if (labelText) {
    const text = svgNode("text", {
      class: "record-label-text", x: geometry.labelCenter.x, y: genre ? geometry.nameBaseline : 48, "text-anchor": "middle",
    });
    const words = labelText.split(/\s+/);
    const first = words.slice(0, Math.ceil(words.length / 2)).join(" ");
    const second = words.slice(Math.ceil(words.length / 2)).join(" ");
    const line = svgNode("tspan", { x: 50, dy: genre ? (second ? 0 : 5) : (second ? -1 : 3) });
    line.textContent = first;
    text.append(line);
    if (second) {
      const next = svgNode("tspan", { x: 50, dy: genre ? 6 : 7 });
      next.textContent = second;
      text.append(next);
    }
    rotor.append(text);
  }
  rotor.append(svgNode("circle", { class: "record-spindle", cx: geometry.spindleCenter.x, cy: geometry.spindleCenter.y, r: 2.2 }));
  svg.append(rotor);
  svg.append(svgNode("path", { class: "record-shine record-shine-one", d: "M 20 30 A 38 38 0 0 1 48 13" }));
  svg.append(svgNode("path", { class: "record-shine record-shine-two", d: "M 73 85 A 38 38 0 0 1 88 61" }));
  if (genre) svg.append(svgNode("ellipse", { class: "record-rim-highlight", cx: 50, cy: 50, rx: 48, ry: 48 }));

  if (tonearm) svg.append(createTonearm(genre));
  root.append(svg);
  return root;
}

export function setTonearm(record, on) {
  const svg = record.querySelector("svg");
  let arm = record.querySelector(".record-tonearm");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (on) {
    if (!arm) {
      arm = createTonearm(record.classList.contains("is-genre-record"));
      svg?.append(arm);
    }
    if (reduced) record.classList.add("has-tonearm-on");
    else requestAnimationFrame(() => record.classList.add("has-tonearm-on"));
    return;
  }
  record.classList.remove("has-tonearm-on");
  if (!arm || !record.classList.contains("is-genre-record")) return;
  if (reduced) arm.remove();
  else arm.addEventListener("transitionend", () => arm.remove(), { once: true });
}
