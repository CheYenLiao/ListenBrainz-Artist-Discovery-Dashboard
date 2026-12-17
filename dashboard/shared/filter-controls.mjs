import { availableTagOptions } from "../core.mjs";
import { $$, formatCount, node } from "./data.mjs";

export function createTagCombobox({ model, input, list, clearButton, getFilters, onSelect }) {
  let activeIndex = -1;

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    activeIndex = -1;
  }

  function selectedLabel() {
    const key = getFilters().tag;
    return key ? model.tagsByKey.get(key)?.label ?? "" : "";
  }

  function render(query = "") {
    const filters = getFilters();
    const options = availableTagOptions(model, {
      genresOnly: filters.genresOnly,
      showRareTags: filters.showRareTags,
      query,
    }).slice(0, 100);
    list.replaceChildren();
    const all = node("button", "tag-option");
    all.type = "button";
    all.dataset.key = "";
    all.setAttribute("role", "option");
    all.setAttribute("aria-selected", String(!filters.tag));
    all.append(node("strong", "", "All tags"));
    list.append(all);
    for (const tag of options) {
      const button = node("button", "tag-option");
      button.type = "button";
      button.dataset.key = tag.key;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(tag.key === filters.tag));
      const variants = tag.variants.filter((variant) => variant !== tag.label);
      button.append(
        node("strong", "", `${tag.label} · ${formatCount(tag.artistCount)} artists`),
        node("small", "", variants.length ? `also: ${variants.join(", ")}` : tag.isGenre ? "MusicBrainz genre" : "free-form tag"),
      );
      list.append(button);
    }
    activeIndex = -1;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  function select(key) {
    input.value = key ? model.tagsByKey.get(key)?.label ?? "" : "";
    close();
    onSelect(key);
  }

  input.addEventListener("focus", () => render(input.value));
  input.addEventListener("input", () => render(input.value));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { close(); input.value = selectedLabel(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) render(input.value);
      const options = $$(".tag-option", list);
      activeIndex = Math.max(0, Math.min(options.length - 1, activeIndex + (event.key === "ArrowDown" ? 1 : -1)));
      options.forEach((option, index) => option.setAttribute("aria-selected", String(index === activeIndex)));
      options[activeIndex]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      const option = $$(".tag-option", list)[activeIndex];
      if (option) { event.preventDefault(); select(option.dataset.key); }
    }
  });
  input.addEventListener("blur", () => setTimeout(() => { close(); input.value = selectedLabel(); }, 120));
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => { const option = event.target.closest(".tag-option"); if (option) select(option.dataset.key); });
  clearButton.addEventListener("click", () => select(""));
  return { close, render, select, sync: () => { input.value = selectedLabel(); } };
}

export function renderFilterChips(container, chips) {
  container.replaceChildren();
  for (const { label, remove } of chips) {
    const chip = node("span", "chip", label);
    const button = node("button", "", "×");
    button.type = "button";
    button.setAttribute("aria-label", `Remove ${label}`);
    button.addEventListener("click", remove);
    chip.append(button);
    container.append(chip);
  }
}
