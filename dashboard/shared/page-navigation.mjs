import {
  PAGE_METADATA, floatingMenuClickState, floatingMenuVisible, shelfInitiallyOpen,
} from "../core.mjs";
import { createRecord } from "./record.mjs";

function element(name, className, text) {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeTrigger(page, floating = false) {
  const button = element("button", floating ? "floating-menu-record" : "corner-record-button");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "page-shelf");
  button.setAttribute("aria-label", floating ? "Menu: open the page shelf" : `Browse pages. Current page: ${page.name}`);
  if (floating) button.append(element("span", "floating-menu-pill", "Menu"));
  button.append(createRecord({ size: floating ? 52 : 60, labelColor: page.labelColor, spin: true }));
  if (!floating) {
    const copy = element("span", "corner-record-copy");
    copy.append(element("strong", "", page.name), element("small", "", "Browse pages"));
    button.append(copy);
  }
  return button;
}

function makeShelf(currentKey) {
  const fold = element("nav", "record-shelf-fold");
  fold.id = "page-shelf";
  fold.setAttribute("aria-label", "Dashboard pages");
  const clipping = element("div", "record-shelf-clipping");
  const shelf = element("div", "record-shelf");
  const stage = element("div", "record-shelf-stage");
  const row = element("div", "record-shelf-row");
  for (const page of Object.values(PAGE_METADATA).filter((item) => item.onShelf)) {
    const link = element("a", `record-sleeve page-${page.key}${page.key === currentKey ? " is-current-page" : ""}`);
    link.href = page.href;
    if (page.key === currentKey) link.setAttribute("aria-current", "page");
    link.style.setProperty("--sleeve-color", page.labelColor);
    link.append(createRecord({ size: 120, labelColor: page.labelColor, spin: page.key === currentKey, tonearm: page.key === currentKey }));
    link.append(element("span", "sleeve-title", page.name));
    row.append(link);
  }
  stage.append(row, element("i", "shelf-strip"));
  shelf.append(stage);
  clipping.append(shelf);
  fold.append(clipping);
  return fold;
}

function motionMilliseconds(token, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  if (value.endsWith("ms")) return Number.parseFloat(value) || fallback;
  if (value.endsWith("s")) return (Number.parseFloat(value) || fallback / 1000) * 1000;
  return fallback;
}

export function initPageNavigation(pageKey) {
  const mount = document.querySelector("#page-navigation");
  const page = PAGE_METADATA[pageKey];
  if (!mount || !page) return null;
  const corner = makeTrigger(page);
  const shelf = makeShelf(pageKey);
  const floating = makeTrigger(page, true);
  floating.hidden = true;
  mount.replaceChildren(corner, shelf);
  document.body.append(floating);

  const timers = new Set();
  const current = shelf.querySelector('[aria-current="page"]');
  const currentRecord = current?.querySelector(".record-component");
  let open = false;

  function later(callback, delay) {
    const timer = window.setTimeout(() => { timers.delete(timer); callback(); }, delay);
    timers.add(timer);
  }

  function clearAnimation() {
    for (const timer of timers) window.clearTimeout(timer);
    timers.clear();
    current?.classList.remove("is-lifting", "is-picked-front");
    currentRecord?.classList.remove("has-tonearm-on");
  }

  function animatePickedRecord() {
    if (!current || !currentRecord) return;
    clearAnimation();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.classList.add("is-picked-front");
      currentRecord.classList.add("has-tonearm-on");
      return;
    }
    const openDelay = motionMilliseconds("--transition-shelf-open-delay", 450);
    const slide = motionMilliseconds("--transition-shelf-record", 350);
    const armDelay = motionMilliseconds("--transition-shelf-arm-delay", 300);
    later(() => current.classList.add("is-lifting"), openDelay);
    later(() => {
      current.classList.remove("is-lifting");
      current.classList.add("is-picked-front");
    }, openDelay + slide);
    later(() => currentRecord.classList.add("has-tonearm-on"), openDelay + slide + armDelay);
  }

  function setOpen(nextOpen, { focusCorner = false } = {}) {
    open = Boolean(nextOpen);
    shelf.classList.toggle("is-open", open);
    corner.setAttribute("aria-expanded", String(open));
    floating.setAttribute("aria-expanded", String(open));
    if (open) animatePickedRecord(); else clearAnimation();
    if (focusCorner) corner.focus({ preventScroll: true });
  }

  corner.addEventListener("click", () => setOpen(!open));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false, { focusCorner: true });
    }
  });

  const observer = new IntersectionObserver(([entry]) => {
    floating.hidden = false;
    floating.classList.toggle("is-visible", floatingMenuVisible(entry.isIntersecting));
  }, { threshold: 0 });
  observer.observe(corner);

  floating.addEventListener("click", () => {
    const action = floatingMenuClickState();
    const finish = () => setOpen(action.openShelf, { focusCorner: action.focusCorner });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || window.scrollY < 4) {
      window.scrollTo(0, action.scrollTop);
      finish();
      return;
    }
    let finished = false;
    const afterScroll = () => {
      if (finished || window.scrollY >= 4) return;
      finished = true;
      window.removeEventListener("scroll", afterScroll);
      finish();
    };
    window.addEventListener("scroll", afterScroll, { passive: true });
    window.scrollTo({ top: action.scrollTop, behavior: "smooth" });
    later(() => {
      if (finished) return;
      finished = true;
      window.removeEventListener("scroll", afterScroll);
      finish();
    }, motionMilliseconds("--transition-scroll-fallback", 900));
  });

  setOpen(shelfInitiallyOpen(pageKey));

  return { corner, floating, shelf, close: () => setOpen(false, { focusCorner: true }) };
}
