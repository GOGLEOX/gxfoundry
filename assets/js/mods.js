const modGrid = document.getElementById("mod-grid");
const resultCount = document.getElementById("result-count");
const searchInput = document.getElementById("search");
const loaderFilter = document.getElementById("loader-filter");
const statusFilter = document.getElementById("status-filter");

let allMods = [];

loadData("mods")
  .then(mods => {
    allMods = mods;
    fillFilter(loaderFilter, mods.flatMap(mod => mod.loaders));
    fillFilter(statusFilter, mods.map(mod => mod.status));
    applyFilters();
    openLinkedMod();
  })
  .catch(() => {
    resultCount.textContent = "The mods didn't load. Try refreshing the page.";
  });

function fillFilter(select, values) {
  [...new Set(values)].sort().forEach(value => select.append(new Option(value, value)));
}

function applyFilters() {
  const query = searchInput.value.trim().toLowerCase();
  const loader = loaderFilter.value;
  const status = statusFilter.value;

  const shown = allMods.filter(mod => {
    const text = [
      mod.name,
      mod.status,
      mod.license,
      mod.tagline,
      mod.summary,
      mod.bestFor,
      ...mod.loaders,
      ...mod.minecraftVersions,
      ...mod.categories,
      ...mod.features
    ].join(" ").toLowerCase();

    return text.includes(query)
      && (!loader || mod.loaders.includes(loader))
      && (!status || mod.status === status);
  });

  modGrid.innerHTML = shown.map(modCard).join("");
  resultCount.textContent = shown.length
    ? `${shown.length} mod${shown.length === 1 ? "" : "s"} shown`
    : "No mods match. Try a different search, loader or status.";
}

function modCard(mod) {
  const links = modLinks(mod, inDevelopment(mod) ? "Follow on GitHub" : "");

  return `
    <article class="mod-card${mod.icon ? "" : " no-logo"}" id="${escapeHTML(mod.slug)}">
      ${mod.icon ? `
        <div class="mod-logo" style="background: ${escapeHTML(mod.iconBackground)}">
          <img src="${escapeHTML(mod.icon)}" alt="${escapeHTML(mod.name)} logo" width="160" height="160">
        </div>
      ` : ""}
      <div class="mod-body">
        <h2>${escapeHTML(mod.name)}</h2>
        ${mod.tagline ? `<p>${escapeHTML(mod.tagline)}</p>` : ""}
        ${modBadges(mod)}
        ${mod.notice ? `<p class="notice">${escapeHTML(mod.notice)}</p>` : ""}
        ${mod.summary ? `<details>
          <summary>What it does</summary>
          <div>
            <p>${escapeHTML(mod.summary)}</p>
            ${mod.features.length ? `<ul>${listItems(mod.features)}</ul>` : ""}
            <p class="meta">Best for: ${escapeHTML(mod.bestFor)}</p>
            <p class="meta">Category: ${escapeHTML(mod.categories.join(", "))}</p>
          </div>
        </details>` : ""}
        ${mod.showcase ? `<a class="showcase-link" href="showcase.html?mod=${encodeURIComponent(mod.slug)}">
          <img src="${escapeHTML(mod.showcase)}" alt="" width="128" height="72" loading="lazy">
          <span>See ${escapeHTML(mod.name)} in action</span>
        </a>` : ""}
        <div class="actions">
          ${links || `<span class="meta">${inDevelopment(mod) ? "Not released yet" : "No download available"}</span>`}
          ${mod.license ? `<span class="meta">License: ${escapeHTML(mod.license)}</span>` : ""}
        </div>
      </div>
    </article>
  `;
}

// Links such as mods.html#stacksmith open that mod's details.
function openLinkedMod() {
  const card = location.hash && document.getElementById(location.hash.slice(1));

  if (card && card.classList.contains("mod-card")) {
    const details = card.querySelector("details");
    if (details) details.open = true;
    card.scrollIntoView();
  }
}

// Showcase pages only open from a card. This covers browsers that hide the referrer.
modGrid.addEventListener("click", event => {
  const link = event.target.closest(".showcase-link");
  if (!link) return;

  try {
    sessionStorage.setItem(`showcase-${link.closest(".mod-card").id}`, "1");
  } catch {
    // Storage is blocked, so the referrer has to do
  }
});

searchInput.addEventListener("input", applyFilters);
loaderFilter.addEventListener("change", applyFilters);
statusFilter.addEventListener("change", applyFilters);
document.getElementById("filters").addEventListener("submit", event => event.preventDefault());
window.addEventListener("hashchange", openLinkedMod);
