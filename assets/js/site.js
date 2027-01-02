// Shared by every page that shows content from /data.

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function loadData(name) {
  const response = await fetch(`data/${name}.json`, { cache: "no-cache" });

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

function inDevelopment(mod) {
  return mod.status === "In development" || mod.status.startsWith("Planned Release");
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
function modLinks(mod, mainLabel) {
  const links = [
    ["CurseForge", mod.links.curseforge],
    ["Modrinth", mod.links.modrinth],
    ["GitHub", mod.links.github]
  ].filter(([, href]) => href);

  return links
    .map(([label, href], index) => `
      <a class="btn${index ? " secondary" : ""}" href="${escapeHTML(href)}">${escapeHTML(index || !mainLabel ? label : mainLabel)}</a>
    `)
    .join("");
}

// Cards on the mods and mod packs pages.
function modCard(mod, isPack = false) {
  const links = modLinks(mod, inDevelopment(mod) ? "Follow on GitHub" : "");
  const showcase = `showcase.html?${isPack ? "pack" : "mod"}=${encodeURIComponent(mod.slug)}`;

  return `
    <article class="mod-card${mod.icon ? "" : " no-logo"}" id="${escapeHTML(mod.slug)}">
      ${mod.preview ? `
        <a class="showcase-link large" href="${showcase}">
          <img src="${escapeHTML(mod.preview)}" alt="" width="960" height="540">
          <span>See inside the pack</span>
        </a>
      ` : ""}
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
          <summary>${isPack ? "What's in it" : "What it does"}</summary>
          <div>
            <p>${escapeHTML(mod.summary)}</p>
            ${mod.features.length ? `<ul>${listItems(mod.features)}</ul>` : ""}
            <p class="meta">Best for: ${escapeHTML(mod.bestFor)}</p>
            <p class="meta">Category: ${escapeHTML(mod.categories.join(", "))}</p>
          </div>
        </details>` : ""}
        ${mod.showcase && !mod.preview ? `<a class="showcase-link" href="${showcase}">
          <img src="${escapeHTML(mod.showcase)}" alt="" width="128" height="72" loading="lazy">
          <span>${isPack ? "See inside the pack" : `See ${escapeHTML(mod.name)} in action`}</span>
        </a>` : ""}
        <div class="actions">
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

// Showcase pages only open from a card. This covers browsers that hide the referrer.
document.addEventListener("click", event => {
  const link = event.target.closest(".mod-card .showcase-link");
  if (!link) return;

  try {
    sessionStorage.setItem(`showcase-${link.closest(".mod-card").id}`, "1");
  } catch {
    // Storage is blocked, so the referrer has to do
  }
});
