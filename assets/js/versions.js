const versionsGrid = document.getElementById("versions-grid");

loadData("versions")
  .then(versions => {
    versionsGrid.innerHTML = versions.map(versionCard).join("");
  })
  .catch(() => {
    versionsGrid.innerHTML = "<p>The version targets didn't load. Try refreshing the page.</p>";
  });

// Built from the mod list, so it always matches the cards on the mods page.
loadData("mods")
  .then(mods => {
    const targets = new Map();

    mods.filter(mod => !inDevelopment(mod)).forEach(mod => {
      const target = modTarget(mod);
      targets.set(target, [...(targets.get(target) || []), mod]);
    });

    document.getElementById("current-targets").innerHTML = [...targets]
      .map(([target, list]) => `
        <div>
          <dt>${escapeHTML(target)}</dt>
          <dd>${list.map(mod => `<a href="mods.html#${escapeHTML(mod.slug)}">${escapeHTML(mod.name)}</a>${mod.status === "Deprecated" ? " (deprecated)" : ""}`).join(", ")}</dd>
        </div>
      `)
      .join("");
    document.getElementById("current").hidden = false;
  })
  .catch(() => {});

function versionCard(version, index) {
  return `
    <article class="version${index ? "" : " primary"}">
      <div>
        <h3>${escapeHTML(version.target)}</h3>
        <div class="badges">
          ${version.priority ? `<span class="badge upcoming">${escapeHTML(version.stance)}</span>
          <span class="badge status">Priority: ${escapeHTML(version.priority)}</span>` : `<span class="badge status">${escapeHTML(version.stance)}</span>`}
        </div>
        <p>${escapeHTML(version.summary)}</p>
        <p class="muted">${escapeHTML(version.reason)}</p>
      </div>
      <div>
        <p><strong>Best fit</strong></p>
        <ul>${listItems(version.bestFor)}</ul>
      </div>
    </article>
  `;
}
