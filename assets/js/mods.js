const modGrid = document.getElementById("mod-grid");
const resultCount = document.getElementById("result-count");
const searchInput = document.getElementById("search");
const loaderFilter = document.getElementById("loader-filter");
const versionFilter = document.getElementById("version-filter");
const statusFilter = document.getElementById("status-filter");

const groups = ["Available now", "In development", "Retired"];

let allMods = [];

loadData("mods")
  .then(mods => {
    allMods = mods;
    fillFilter(loaderFilter, mods.flatMap(mod => mod.loaders));
    fillFilter(versionFilter, mods.flatMap(mod => mod.minecraftVersions), newestFirst);
    fillFilter(statusFilter, mods.map(mod => mod.status));
    applyFilters();
    openLinkedMod();
  })
  .catch(() => {
    resultCount.textContent = "The mods didn't load. Try refreshing the page.";
  });

function newestFirst(a, b) {
  return b.localeCompare(a, "en", { numeric: true });
}

// A mod can support one version on Forge and another on NeoForge, so check them together.
function runsOn(mod, loader, version) {
  return modTargets(mod).some(target => {
    const [targetLoader, targetVersion] = target.split(" ");
    return (!loader || targetLoader === loader) && (!version || targetVersion === version);
  });
}

function fillFilter(select, values, order) {
  [...new Set(values)].sort(order).forEach(value => select.append(new Option(value, value)));
}

function applyFilters() {
  const query = searchInput.value.trim().toLowerCase();
  const loader = loaderFilter.value;
  const version = versionFilter.value;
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
      && runsOn(mod, loader, version)
      && (!status || mod.status === status);
  });

  modGrid.innerHTML = groups.map((name, index) => {
    const mods = shown.filter(mod => releaseGroup(mod) === index);

    return mods.length ? `
      <section class="mod-group">
        <h2>${name}</h2>
        <div class="mod-grid">${mods.map(mod => modCard(mod, { heading: "h3" })).join("")}</div>
      </section>
    ` : "";
  }).join("");
  resultCount.textContent = shown.length
    ? `${shown.length} mod${shown.length === 1 ? "" : "s"} shown`
    : "No mods match. Try a different search, loader, version or status.";
}

searchInput.addEventListener("input", applyFilters);
loaderFilter.addEventListener("change", applyFilters);
versionFilter.addEventListener("change", applyFilters);
statusFilter.addEventListener("change", applyFilters);
document.getElementById("filters").addEventListener("submit", event => event.preventDefault());
window.addEventListener("hashchange", () => {
  // A link to a mod that the filters are hiding clears them first
  if (!document.getElementById(location.hash.slice(1))) {
    document.getElementById("filters").reset();
    applyFilters();
  }
  openLinkedMod();
});
