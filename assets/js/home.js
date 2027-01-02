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
      .map(pack => `
        <article class="tool-card">
          <img class="tool-image" src="${escapeHTML(pack.preview)}" alt="" width="960" height="540" loading="lazy">
          <div class="mod-body">
            <h3>${escapeHTML(pack.name)}</h3>
            <p>${escapeHTML(pack.tagline)}</p>
            ${modBadges(pack)}
            <div class="actions"><a class="btn secondary" href="${escapeHTML(projectPage(pack, true))}">See ${escapeHTML(pack.name)}</a></div>
          </div>
        </article>
      `)
      .join("");
    document.getElementById("packs").hidden = false;
  })
  .catch(() => {});

loadData("tools")
  .then(tools => {
    document.getElementById("tool-list").innerHTML = tools
      .map(tool => catalogItem(tool, tool.page, tool.covers, tool.image))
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
        <div class="actions">${modLinks(mod)}</div>
      </div>
    </div>
  `;
  section.hidden = false;
}

function renderCatalog(mods) {
  document.getElementById("all-mods").textContent = `See all ${mods.length} mods`;
  document.getElementById("catalog-list").innerHTML = mods
    .filter(mod => !mod.featured && releaseGroup(mod) === 0)
    .slice(0, 6)
    .map(mod => catalogItem(mod, projectPage(mod), [modTarget(mod), mod.status].filter(Boolean).join(", "), mod.showcase))
    .join("");
}

function catalogItem(item, href, meta, picture) {
  return `
    <li>
      ${picture ? `<img src="${escapeHTML(picture)}" alt="" width="112" height="63" loading="lazy">` : ""}
      <div${picture ? "" : ' class="no-picture"'}>
      <div class="entry-head">
        <a href="${escapeHTML(href)}">${escapeHTML(item.name)}</a>
        <span class="meta">${escapeHTML(meta)}</span>
      </div>
      <p>${escapeHTML(item.tagline || item.notice)}</p>
      </div>
    </li>
  `;
}
