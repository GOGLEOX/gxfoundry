// Shared by every page that shows content from /data.

// Pages in a folder set data-root, so links and data still start from the top.
const ROOT = typeof document === "undefined" ? "../" : document.documentElement.dataset.root || "";

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function loadData(name) {
  const response = await fetch(`${ROOT}data/${name}.json`, { cache: "no-cache" });

  if (!response.ok) {
    throw new Error(`Could not load ${name}.json`);
  }

  return response.json();
}

function listItems(items) {
  return (items || []).map(item => `<li>${escapeHTML(item)}</li>`).join("");
}

function modTarget(mod) {
  return `${mod.loaders.join(" / ")} ${mod.minecraftVersions.join(", ")}`.trim();
}

// Each loader and Minecraft version pair. "targets" in the data is for projects
// where a loader doesn't support every version on the list.
function modTargets(mod) {
  return mod.targets || mod.loaders.flatMap(loader => mod.minecraftVersions.map(version => `${loader} ${version}`));
}

// Released first, then in development, then retired
function releaseGroup(mod) {
  if (mod.status === "Deprecated") return 2;
  return inDevelopment(mod) ? 1 : 0;
}

function byRelease(mods) {
  return [...mods].sort((a, b) => releaseGroup(a) - releaseGroup(b));
}

function inDevelopment(mod) {
  return mod.status === "In development" || mod.status.startsWith("Planned Release");
}

// Mods and mod packs without their own page yet use the shared one.
function projectPage(mod, isPack = false) {
  return ROOT + (mod.page || (mod.showcase ? `showcase.html?${isPack ? "pack" : "mod"}=${encodeURIComponent(mod.slug)}` : `mods.html#${mod.slug}`));
}

function modBadges(mod) {
  return `
    <div class="badges">
      ${[...mod.loaders, ...mod.minecraftVersions].map(text => `<span class="badge">${escapeHTML(text)}</span>`).join("")}
      <span class="badge status${inDevelopment(mod) ? " upcoming" : ""}">${escapeHTML(mod.status)}</span>
    </div>
  `;
}

// The first link becomes the main button. Missing links are left out.
function modLinks(mod) {
  const links = [
    ["Download on CurseForge", mod.links.curseforge],
    ["Download on Modrinth", mod.links.modrinth],
    [inDevelopment(mod) ? "Follow on GitHub" : "Source on GitHub", mod.links.github]
  ].filter(([, href]) => href);

  return links
    .map(([label, href], index) => `
      <a class="btn${index ? " secondary" : ""}" href="${escapeHTML(href)}">${escapeHTML(label)}</a>
    `)
    .join("");
}

// Cards on the mods and mod packs pages.
function modCard(mod, { isPack = false, heading = "h2" } = {}) {
  const links = modLinks(mod);

  return `
    <article class="mod-card${mod.icon ? "" : " no-logo"}" id="${escapeHTML(mod.slug)}">
      ${mod.preview ? `
        <a class="showcase-link" href="${escapeHTML(projectPage(mod, isPack))}">
          <img src="${escapeHTML(mod.preview)}" alt="" width="960" height="540" loading="lazy">
          <span>${isPack ? "See inside the pack" : `Pictures, setup and details`}</span>
        </a>
      ` : ""}
      ${mod.icon ? `
        <div class="mod-logo" style="background: ${escapeHTML(mod.iconBackground)}">
          <img src="${escapeHTML(mod.icon)}" alt="${escapeHTML(mod.name)} logo" width="160" height="160">
        </div>
      ` : ""}
      <div class="mod-body">
        <${heading}>${escapeHTML(mod.name)}</${heading}>
        ${mod.tagline ? `<p>${escapeHTML(mod.tagline)}</p>` : ""}
        ${modBadges(mod)}
        ${mod.notice ? `<p class="notice">${escapeHTML(mod.notice)}</p>` : ""}
        ${mod.summary ? `<details>
          <summary>${isPack ? "What's in it" : "What it does"}</summary>
          <div>
            <p>${escapeHTML(mod.summary)}</p>
            ${mod.features.length ? `<ul>${listItems(mod.features)}</ul>` : ""}
            <p class="meta">Best for: ${escapeHTML(mod.bestFor)}</p>
            <p class="meta">Category: ${escapeHTML(mod.categories.join(", "))}</p>
          </div>
        </details>` : ""}
        <div class="actions">
          ${mod.page && !mod.preview ? `<a class="btn secondary" href="${escapeHTML(projectPage(mod, isPack))}">See details</a>` : ""}
          ${links || `<span class="meta">${inDevelopment(mod) ? "Not released yet" : "No download available"}</span>`}
          ${mod.license ? `<span class="meta">License: ${escapeHTML(mod.license)}</span>` : ""}
        </div>
      </div>
    </article>
  `;
}

// Links such as mods.html#stacksmith open that card's details.
function openLinkedMod() {
  const card = location.hash && document.getElementById(location.hash.slice(1));

  if (card && card.classList.contains("mod-card")) {
    const details = card.querySelector("details");
    if (details) details.open = true;
    card.scrollIntoView();
  }
}

// Releases are listed by month
function newsMonth(month) {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
