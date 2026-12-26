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
