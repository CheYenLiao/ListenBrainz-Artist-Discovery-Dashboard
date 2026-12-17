import {
  DEFAULT_FILTERS, quadrantCounts, scoreColor, slideFourGenres, slideOneBands,
  sliderCounter, sliderGenreArtists, sliderGenreOptions, moveSlider,
} from "../../core.mjs";
import { formatCount, formatReplay } from "../../shared/data.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const INK = "#5B0015";
const MUTED = "#7A4A52";
const HIGH = "#2F5F9E";
const LOW = "#B05468";

function svgNode(name, attributes = {}, parent = null, text = null) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== null) element.textContent = text;
  parent?.append(element);
  return element;
}

function text(svg, x, y, value, attributes = {}) {
  return svgNode("text", { x, y, fill: MUTED, "font-size": 12, ...attributes }, svg, value);
}

function makeSvg(holder, height, label) {
  return svgNode("svg", {
    viewBox: `0 0 680 ${height}`,
    width: "100%",
    role: "img",
    "aria-label": label,
  }, holder);
}

function medianBars(artists, holder) {
  const bands = slideOneBands(artists);
  const svg = makeSvg(holder, 390, "Median plays per listener across four audience-size bands");
  const L = 100, R = 642, T = 46, B = 294;
  const max = Math.max(...bands.map((band) => band.medianReplay ?? 0), 1);
  text(svg, 24, (T + B) / 2, "Plays per listener", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
    transform: `rotate(-90 24 ${(T + B) / 2})`,
  });
  for (const tick of [0, 2, 4, 6, 8].filter((value) => value <= max + 1)) {
    const y = B - (tick / Math.max(8, max * 1.15)) * (B - T);
    svgNode("line", { x1: L, x2: R, y1: y, y2: y, stroke: INK, "stroke-opacity": .1 }, svg);
    text(svg, L - 12, y + 4, String(tick), { "text-anchor": "end" });
  }
  const slot = (R - L) / bands.length;
  bands.forEach((band, index) => {
    const value = band.medianReplay ?? 0;
    const height = value / Math.max(8, max * 1.15) * (B - T);
    const x = L + slot * index + slot * .24;
    const y = B - height;
    svgNode("rect", { x, y, width: slot * .52, height, rx: 2, fill: INK }, svg);
    text(svg, x + slot * .26, y - 9, formatReplay(value), { fill: INK, "font-weight": 600, "text-anchor": "middle" });
    text(svg, x + slot * .26, B + 22, band.label, { fill: INK, "text-anchor": "middle" });
    text(svg, x + slot * .26, B + 40, `${formatCount(band.count)} artists`, { "text-anchor": "middle", "font-size": 11 });
  });
  svgNode("line", { x1: L, x2: R, y1: B, y2: B, stroke: INK, "stroke-width": 1 }, svg);
  text(svg, (L + R) / 2, B + 68, "Listeners on their top song", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
  });
  const note = document.createElement("p");
  note.className = "slide-footnote";
  note.textContent = "Grouped into 4 bands here for readability; the dashboard uses 20 groups.";
  holder.append(note);
}

function scatter(groups, artists, holder, quadrants = []) {
  const W = 680, H = groups ? 520 : 430;
  const svg = makeSvg(holder, H, groups ? "Artists split into four groups" : "Typical replay by top-song listeners");
  const L = 104, R = 630, top = groups ? 70 : 58, B = groups ? 382 : 316;
  const X = (logListeners) => L + (logListeners - 1.25) / 2.75 * (R - L);
  const Y = (score) => {
    const logScore = Math.log2(Math.min(6, Math.max(.45, score)));
    return top + (2.6 - logScore) / 3.75 * (B - top);
  };
  const reachLine = X(Math.log10(400));
  const midY = (top + B) / 2;
  const plotText = (x, y, value, attributes = {}) => text(svg, x, y, value, { "font-size": 12.5, ...attributes });
  if (groups) {
    [
      [L, top, reachLine, Y(1), HIGH, .07],
      [reachLine, top, R, Y(1), HIGH, .15],
      [L, Y(1), reachLine, B, LOW, .07],
      [reachLine, Y(1), R, B, LOW, .15],
    ].forEach(([x1, y1, x2, y2, color, opacity]) => svgNode("rect", {
      x: x1, y: y1, width: x2 - x1, height: y2 - y1, fill: color, "fill-opacity": opacity,
    }, svg));
  }
  const clipId = groups ? "quadrant-scatter-clip" : "genre-scatter-clip";
  const defs = svgNode("defs", {}, svg);
  const clip = svgNode("clipPath", { id: clipId }, defs);
  svgNode("rect", { x: L, y: top, width: R - L, height: B - top }, clip);
  const dots = svgNode("g", { "clip-path": `url(#${clipId})` }, svg);

  plotText(26, midY, "Typical replay", {
    fill: INK, "font-weight": 600, "text-anchor": "middle", transform: `rotate(-90 26 ${midY})`,
  });
  [[1.301, "20"], [2, "100"], [3, "1,000"], [3.699, "5,000"]].forEach(([log, label]) => {
    const x = X(log);
    svgNode("line", { x1: x, x2: x, y1: top, y2: B, stroke: INK, "stroke-opacity": .08 }, svg);
    plotText(x, B + 24, label, { "text-anchor": "middle" });
  });
  [[.5, "0.5×"], [1, "1×"], [2, "2×"], [4, "4×"]].forEach(([value, label]) => {
    const y = Y(value);
    if (value !== 1) svgNode("line", { x1: L, x2: R, y1: y, y2: y, stroke: INK, "stroke-opacity": .08 }, svg);
    plotText(L - 10, y + 4, label, {
      "text-anchor": "end", fill: value === 1 ? INK : MUTED, "font-weight": value === 1 ? 600 : 400,
    });
  });
  svgNode("line", {
    x1: L, x2: R, y1: Y(1), y2: Y(1), stroke: INK, "stroke-width": 1.4, "stroke-dasharray": "6 4",
  }, svg);
  if (groups) {
    svgNode("line", {
      x1: reachLine, x2: reachLine, y1: top, y2: B, stroke: INK, "stroke-width": 1.4, "stroke-dasharray": "6 4",
    }, svg);
    plotText(reachLine, top - 10, "400 listeners", { "text-anchor": "middle", "font-size": 12, fill: INK });
  }
  const tip = plotText(L, top - 36, "", { fill: INK, "font-weight": 600, "font-size": 13 });
  function draw(rows) {
    dots.replaceChildren();
    rows.forEach((artist) => {
      const circle = svgNode("circle", {
        cx: X(Math.log10(artist.topTrackListeners)),
        cy: Y(artist.replayVsExpected),
        r: 2.2,
        fill: scoreColor(artist.replayVsExpected),
        "fill-opacity": .34,
        tabindex: 0,
        role: "img",
        "aria-label": `${artist.name}, ${formatCount(artist.topTrackListeners)} listeners, ${artist.replayVsExpected.toFixed(2)}× typical`,
        style: "cursor:pointer",
      }, dots);
      const showTip = () => {
        circle.setAttribute("r", "5.5");
        circle.setAttribute("fill-opacity", ".95");
        tip.textContent = `${artist.name} · ${formatCount(artist.topTrackListeners)} listeners · ${artist.replayVsExpected.toFixed(2)}× typical`;
      };
      const hideTip = () => {
        circle.setAttribute("r", "2.2");
        circle.setAttribute("fill-opacity", ".34");
        tip.textContent = "";
      };
      circle.addEventListener("mouseenter", showTip);
      circle.addEventListener("mouseleave", hideTip);
      circle.addEventListener("focus", showTip);
      circle.addEventListener("blur", hideTip);
    });
  }
  draw(artists);
  if (groups) {
    const summary = document.createElement("div");
    summary.className = "quadrant-summary";
    quadrants.forEach((quadrant) => {
      const item = document.createElement("div");
      item.className = "quadrant-summary-item";
      const label = document.createElement("strong");
      label.textContent = quadrant.label;
      const count = document.createElement("span");
      count.textContent = `${formatCount(quadrant.count)} artists · ${Math.round(quadrant.share * 100)}%`;
      item.append(label, count);
      summary.append(item);
    });
    holder.append(summary);
  }
  plotText((L + R) / 2, groups ? B + 50 : B + 52, "Listeners on their top song", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
  });
  plotText((L + R) / 2, groups ? B + 68 : B + 70, "Each dot is one artist", {
    "text-anchor": "middle", "font-size": 11,
  });
  return draw;
}

function replayBars(artistsByName, holder) {
  const names = ["BTS", "Muddy Waters"];
  const artists = names.map((name) => {
    const artist = artistsByName.get(name);
    if (!artist) throw new Error(`The slide requires ${name} in the loaded artist data`);
    return artist;
  });
  const typical = artists.reduce((sum, artist) => sum + artist.expectedReplay, 0) / artists.length;
  const svg = makeSvg(holder, 278, "Two artists with similar reach and different replay");
  const L = 150, R = 632, top = 72, B = 210;
  const X = (value) => L + (value / 20) * (R - L);
  text(svg, 25, (top + B) / 2, "Plays per listener", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
    transform: `rotate(-90 25 ${(top + B) / 2})`,
  });
  svgNode("line", { x1: X(typical), x2: X(typical), y1: top - 14, y2: B + 2, stroke: INK, "stroke-width": 1.4, "stroke-dasharray": "6 4" }, svg);
  text(svg, X(typical), top - 23, `typical at this size: ${formatReplay(typical)}`, {
    fill: INK, "font-size": 12, "font-weight": 600, "text-anchor": "middle",
  });
  artists.forEach((artist, index) => {
    const y = top + index * 64;
    text(svg, L - 14, y + 20, artist.name, { fill: INK, "text-anchor": "end", "font-weight": 600 });
    svgNode("rect", {
      x: L, y, width: Math.max(1, X(artist.replay) - L), height: 30, rx: 2,
      fill: scoreColor(artist.replayVsExpected),
    }, svg);
    text(svg, Math.min(X(artist.replay) + 8, R - 4), y + 20, formatReplay(artist.replay), {
      fill: INK, "font-weight": 600,
    });
  });
  for (const tick of [0, 5, 10, 15, 20]) {
    const x = X(tick);
    svgNode("line", { x1: x, x2: x, y1: top - 4, y2: B, stroke: INK, "stroke-opacity": .08 }, svg);
    text(svg, x, B + 20, String(tick), { "text-anchor": "middle" });
  }
  svgNode("line", { x1: L, x2: R, y1: B, y2: B, stroke: INK }, svg);
  text(svg, (L + R) / 2, B + 46, "Listeners on their top song", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
  });
}

function genreBars(model, holder) {
  const genres = slideFourGenres(model);
  const svg = makeSvg(holder, 520, "Median plays per listener for ten genres at similar audience sizes");
  const L = 182, R = 640, top = 36, row = 39, B = top + row * genres.length;
  const max = Math.ceil(Math.max(...genres.map((genre) => genre.medianReplay), 1));
  const X = (value) => L + (value / max) * (R - L);
  text(svg, 22, (top + B) / 2, "Plays per listener", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
    transform: `rotate(-90 22 ${(top + B) / 2})`,
  });
  genres.forEach((genre, index) => {
    const y = top + index * row;
    text(svg, L - 12, y + 20, genre.label, {
      fill: INK, "text-anchor": "end", "font-size": 12, "font-weight": 600,
    });
    svgNode("rect", {
      x: L, y: y + 3, width: Math.max(1, X(genre.medianReplay) - L), height: 22, rx: 2,
      fill: scoreColor(genre.score),
    }, svg);
    text(svg, Math.min(X(genre.medianReplay) + 7, R - 2), y + 20, formatReplay(genre.medianReplay), {
      fill: INK, "font-size": 11, "font-weight": 600,
    });
  });
  for (let tick = 0; tick <= max; tick += 1) {
    const x = X(tick);
    svgNode("line", { x1: x, x2: x, y1: top, y2: B, stroke: INK, "stroke-opacity": .08 }, svg);
    text(svg, x, B + 19, String(tick), { "text-anchor": "middle" });
  }
  text(svg, (L + R) / 2, B + 46, "Listeners on their top song (1,000–3,000)", {
    fill: INK, "font-size": 13, "font-weight": 600, "text-anchor": "middle",
  });
  return genres;
}

function makeSlide(index, headline, description) {
  const article = document.createElement("article");
  article.className = "slider-slide";
  article.dataset.index = String(index);
  const heading = document.createElement("h3");
  heading.textContent = headline;
  const line = document.createElement("p");
  line.textContent = description;
  const panel = document.createElement("div");
  panel.className = "slide-chart-panel";
  article.append(heading, line, panel);
  return { article, panel };
}

function addSliderDots(container, count, onChange) {
  container.replaceChildren(...Array.from({ length: count }, (_, index) => {
    const button = document.createElement("button");
    button.className = "slider-dot";
    button.type = "button";
    button.setAttribute("aria-label", `Go to slide ${index + 1}`);
    button.addEventListener("click", () => onChange(index));
    return button;
  }));
}

function addSlideTwoLegend(panel) {
  const legend = document.createElement("div");
  legend.className = "slide-legend";
  legend.append(
    Object.assign(document.createElement("span"), { textContent: "Blue: replayed more than typical" }),
    Object.assign(document.createElement("span"), { textContent: "Rose: replayed less than typical" }),
  );
  panel.append(legend);
}

export function initOpeningSlider(model) {
  const viewport = document.querySelector("#slider-viewport");
  const track = document.querySelector("#slider-track");
  const counter = document.querySelector("#slider-counter");
  const progress = document.querySelector("#slider-progress-fill");
  const progressBar = document.querySelector(".slider-progress");
  const dots = document.querySelector("#slider-dots");
  const previous = document.querySelector("#slider-previous");
  const next = document.querySelector("#slider-next");
  const slides = [];
  let activeIndex = 0;

  const artists = model.artists.filter((artist) => artist.topTrackListeners >= DEFAULT_FILTERS.minAudience);
  const byName = new Map(artists.map((artist) => [artist.name, artist]));
  const descriptions = [
    ["Bigger audiences get replayed more", "Artists with more listeners are played more times each. That is why we never compare an artist with the whole dataset."],
    ["Typical replay vs. top-song listeners", "Above the dashed line: played more times per listener than artists with a similar audience."],
    ["Same audience, very different habits", "Both artists have about 1,900 listeners on their top song."],
    ["Newer genres get replayed more", "Compared at the same audience size."],
    ["Four kinds of artists", `The dashed lines split the ${formatCount(artists.length)} artists into four even groups. The dashboard below lets you move them.`],
  ];
  descriptions.forEach(([headline, description], index) => {
    const slide = makeSlide(index, headline, description);
    slides.push(slide);
    track.append(slide.article);
  });

  medianBars(artists, slides[0].panel);
  const scatterData = (rows) => rows.filter((artist) => artist.topTrackListeners > 0);
  const drawGenreScatter = scatter(false, scatterData(artists), slides[1].panel);
  addSlideTwoLegend(slides[1].panel);
  const genreControl = document.createElement("label");
  genreControl.className = "slider-genre-control";
  genreControl.append(Object.assign(document.createElement("span"), { textContent: "Genre" }));
  const genreSelect = document.createElement("select");
  genreSelect.setAttribute("aria-label", "Filter slide two by genre");
  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "All qualifying artists";
  genreSelect.append(allOption, ...sliderGenreOptions(model).map((genre) => {
    const option = document.createElement("option");
    option.value = genre.key;
    option.textContent = `${genre.label} (${formatCount(genre.artistCount)})`;
    return option;
  }));
  genreSelect.addEventListener("change", () => {
    drawGenreScatter(genreSelect.value ? sliderGenreArtists(model, genreSelect.value) : scatterData(artists));
  });
  genreControl.append(genreSelect);
  slides[1].panel.append(genreControl);

  replayBars(byName, slides[2].panel);
  const legend = document.createElement("div");
  legend.className = "slide-legend";
  legend.textContent = "Blue: above typical · Rose: below typical";
  slides[3].panel.append(legend);
  genreBars(model, slides[3].panel);
  const quadrants = quadrantCounts(artists);
  slides[4].article.classList.add("slider-slide-quadrants");
  scatter(true, artists, slides[4].panel, quadrants);

  addSliderDots(dots, slides.length, setIndex);
  function setIndex(index) {
    activeIndex = Math.max(0, Math.min(slides.length - 1, index));
    counter.textContent = sliderCounter(activeIndex);
    progress.style.width = `${((activeIndex + 1) / slides.length) * 100}%`;
    progressBar.setAttribute("aria-valuenow", String(activeIndex + 1));
    const offset = slides[activeIndex].article.offsetLeft - slides[0].article.offsetLeft;
    track.style.transform = `translateX(-${offset}px)`;
    slides.forEach((slide, slideIndex) => {
      const active = slideIndex === activeIndex;
      slide.article.classList.toggle("is-active", active);
      slide.article.setAttribute("aria-hidden", String(!active));
      slide.article.style.opacity = active ? "1" : ".35";
      slide.article.style.cursor = active ? "default" : "pointer";
    });
    [...dots.children].forEach((dot, dotIndex) => {
      const active = dotIndex === activeIndex;
      dot.classList.toggle("is-active", active);
      if (active) dot.setAttribute("aria-current", "step");
      else dot.removeAttribute("aria-current");
    });
    previous.hidden = activeIndex === 0;
    next.hidden = activeIndex === slides.length - 1;
    viewport.setAttribute("aria-label", `Slide ${activeIndex + 1} of ${slides.length}`);
  }
  previous.addEventListener("click", () => setIndex(moveSlider(activeIndex, "previous")));
  next.addEventListener("click", () => setIndex(moveSlider(activeIndex, "next")));
  window.addEventListener("resize", () => setIndex(activeIndex));
  slides.forEach((slide, index) => slide.article.addEventListener("click", (event) => {
    if (index !== activeIndex && !event.target.closest("button, select, a, input")) setIndex(index);
  }));
  viewport.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setIndex(moveSlider(activeIndex, "previous"));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setIndex(moveSlider(activeIndex, "next"));
    }
  });
  let pointerStart = null;
  viewport.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button, select, a, input")) return;
    pointerStart = event.clientX;
  });
  viewport.addEventListener("pointerup", (event) => {
    if (pointerStart === null) return;
    const delta = event.clientX - pointerStart;
    pointerStart = null;
    if (Math.abs(delta) < 48) return;
    setIndex(moveSlider(activeIndex, delta < 0 ? "next" : "previous"));
  });
  viewport.addEventListener("pointercancel", () => { pointerStart = null; });
  setIndex(0);
}
