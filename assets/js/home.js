loadData("mods")
  .then(mods => {
    renderFeatured(mods.find(mod => mod.featured));
    renderCatalog(mods);
  })
  .catch(() => {
    document.getElementById("catalog-list").innerHTML =
      "<li>The list didn't load. Try refreshing the page.</li>";
  });

loadData("modpacks")
  .then(packs => {
    document.getElementById("pack-list").innerHTML = packs
      .map(pack => catalogItem(pack, `modpacks.html#${pack.slug}`, [modTarget(pack), pack.status].join(", ")))
      .join("");
    document.getElementById("packs").hidden = false;
  })
  .catch(() => {});

loadData("tools")
  .then(tools => {
    document.getElementById("tool-list").innerHTML = tools
      .map(tool => catalogItem(tool, tool.page, tool.covers))
      .join("");
    document.getElementById("tools").hidden = false;
  })
  .catch(() => {});

function renderFeatured(mod) {
  if (!mod) return;

  const section = document.getElementById("featured");

  section.innerHTML = `
    <div class="feature">
      <div class="feature-art" style="background: ${escapeHTML(mod.iconBackground)}">
        <img src="${escapeHTML(mod.icon)}" alt="${escapeHTML(mod.name)} logo" width="360" height="360">
      </div>
      <div class="feature-body">
        <h2>${escapeHTML(mod.tagline.replace(/\.$/, ""))}</h2>
        <p>${escapeHTML(`${mod.name} ${mod.summary.charAt(0).toLowerCase()}${mod.summary.slice(1)}`)}</p>
        ${modBadges(mod)}
        <div class="actions">${modLinks(mod, `Get ${mod.name}`)}</div>
      </div>
    </div>
  `;
  section.hidden = false;
}

function renderCatalog(mods) {
  document.getElementById("catalog-list").innerHTML = mods
    .map(mod => catalogItem(mod, `mods.html#${mod.slug}`, [modTarget(mod), mod.status].filter(Boolean).join(", ")))
    .join("");
}

function catalogItem(item, href, meta) {
  return `
    <li>
      <div>
        <a href="${escapeHTML(href)}">${escapeHTML(item.name)}</a>
        <span class="meta">${escapeHTML(meta)}</span>
      </div>
      <p>${escapeHTML(item.tagline || item.notice)}</p>
    </li>
  `;
}
