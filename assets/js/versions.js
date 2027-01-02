const versionsGrid = document.getElementById("versions-grid");

// The lists come from the mod, mod pack and tool data, so they match the other pages.
const projects = Promise.all([loadData("mods"), loadData("modpacks")])
  .then(([mods, packs]) => [
    ...mods.map(mod => ({ ...mod, page: "mods.html" })),
    ...packs.map(pack => ({ ...pack, page: "modpacks.html", isPack: true }))
  ])
  .catch(() => []);

Promise.all([loadData("versions"), projects])
  .then(([versions, list]) => {
    versionsGrid.innerHTML = versions.map((version, index) => versionCard(version, index, list)).join("");
  })
  .catch(() => {
    versionsGrid.innerHTML = "<p>The version targets didn't load. Try refreshing the page.</p>";
  });

projects.then(list => {
  const targets = new Map();

  list.filter(project => !inDevelopment(project)).forEach(project => {
    projectTargets(project).forEach(target => {
      targets.set(target, [...(targets.get(target) || []), project]);
    });
  });

  if (!targets.size) return;

  document.getElementById("current-targets").innerHTML = [...targets]
    .map(([target, found]) => targetRow(target, found.map(projectLink).join(", ")))
    .join("");
  document.getElementById("current").hidden = false;
});

loadData("tools")
  .then(tools => {
    document.getElementById("tool-targets").innerHTML = tools
      .map(tool => targetRow(tool.name, `<a href="${escapeHTML(tool.page)}">${escapeHTML(tool.covers)}</a>`))
      .join("");
    document.getElementById("tool-versions").hidden = false;
  })
  .catch(() => {});

// "targets" in the data is for projects where each loader has its own Minecraft version.
function projectTargets(project) {
  return project.targets || [modTarget(project)];
}

function projectLink(project) {
  const note = project.isPack ? " (mod pack)" : project.status === "Deprecated" ? " (deprecated)" : "";
  return `<a href="${project.page}#${escapeHTML(project.slug)}">${escapeHTML(project.name)}</a>${note}`;
}

function targetRow(name, html) {
  return `
    <div>
      <dt>${escapeHTML(name)}</dt>
      <dd>${html}</dd>
    </div>
  `;
}

function versionCard(version, index, list) {
  const upcoming = list.filter(project => inDevelopment(project) && projectTargets(project).includes(version.target));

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
        ${upcoming.length ? `<p><strong>In progress:</strong> ${upcoming.map(projectLink).join(", ")}</p>` : ""}
      </div>
      <div>
        <p><strong>Best fit</strong></p>
        <ul>${listItems(version.bestFor)}</ul>
      </div>
    </article>
  `;
}
