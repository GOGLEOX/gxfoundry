loadData("mods")
  .then(mods => {
    renderFeatured(mods.find(mod => mod.featured));
    renderCatalog(mods);
  })
  .catch(() => {
    document.getElementById("catalog-list").innerHTML =
      "<li>The list didn't load. Try refreshing the page.</li>";
  });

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
    .map(mod => `
      <li>
        <div>
          <a href="mods.html#${escapeHTML(mod.slug)}">${escapeHTML(mod.name)}</a>
          <span class="meta">${escapeHTML([modTarget(mod), mod.status].filter(Boolean).join(", "))}</span>
        </div>
        <p>${escapeHTML(mod.tagline || mod.notice)}</p>
      </li>
    `)
    .join("");
}
