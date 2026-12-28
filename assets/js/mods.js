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

  modGrid.innerHTML = shown.map(mod => modCard(mod)).join("");
  resultCount.textContent = shown.length
    ? `${shown.length} mod${shown.length === 1 ? "" : "s"} shown`
    : "No mods match. Try a different search, loader or status.";
}

searchInput.addEventListener("input", applyFilters);
loaderFilter.addEventListener("change", applyFilters);
statusFilter.addEventListener("change", applyFilters);
document.getElementById("filters").addEventListener("submit", event => event.preventDefault());
window.addEventListener("hashchange", openLinkedMod);
