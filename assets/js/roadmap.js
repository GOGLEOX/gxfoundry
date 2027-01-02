const roadmapGrid = document.getElementById("roadmap-grid");
const versionsGrid = document.getElementById("versions-grid");

const phasesReady = loadData("roadmap")
  .then(phases => {
    roadmapGrid.innerHTML = phases.map(phaseRow).join("");
  })
  .catch(() => {
    roadmapGrid.innerHTML = "<p>The roadmap didn't load. Try refreshing the page.</p>";
  });

function phaseRow(phase) {
  return `
    <article class="phase${phase.phase === "Now" ? " current" : ""}">
      <div class="phase-name">
        <h2>${escapeHTML(phase.phase)}</h2>
        <span class="badge status">${escapeHTML(phase.status)}</span>
      </div>
      <div class="phase-body">
        <h3>${escapeHTML(phase.title)}</h3>
        <p>${escapeHTML(phase.description)}</p>
        <ul>${listItems(phase.items)}</ul>
      </div>
    </article>
  `;
}

// The lists come from the mod, mod pack and tool data, so they match the other pages.
const projects = Promise.all([loadData("mods"), loadData("modpacks")])
  .then(([mods, packs]) => [
    ...mods,
    ...packs.map(pack => ({ ...pack, isPack: true }))
  ])
  .catch(() => []);

const versionsReady = Promise.all([loadData("versions"), projects])
  .then(([versions, list]) => {
    const targets = versions.filter(version => version.priority);
    const names = targets.map(version => version.target);
    const others = [...new Set(list.flatMap(modTargets))].filter(target => !names.includes(target));

    versionsGrid.innerHTML = targets.map((version, index) => versionCard(version, index, list)).join("");
    document.getElementById("version-rules").innerHTML = versions.filter(version => !version.priority).map(ruleCard).join("");

    if (others.length) {
      const also = document.getElementById("also-out");
      also.innerHTML = `Also out for ${others.map(target => `${escapeHTML(target)}: ${projectsFor(list, target, false)}`).join("; ")}.`;
      also.hidden = false;
    }
  })
  .catch(() => {
    versionsGrid.innerHTML = "<p>The version list didn't load. Try refreshing the page.</p>";
  });

// The phases above push the versions down as they load, so go back to them.
Promise.all([phasesReady, versionsReady]).then(() => {
  if (location.hash === "#versions") document.getElementById("versions").scrollIntoView();
});

loadData("tools")
  .then(tools => {
    document.getElementById("tool-targets").innerHTML = tools
      .map(tool => targetRow(tool.name, `<a href="${escapeHTML(tool.page)}">${escapeHTML(tool.covers)}</a>`))
      .join("");
    document.getElementById("tool-versions").hidden = false;
  })
  .catch(() => {});

function projectLink(project) {
  const note = project.isPack ? " (mod pack)" : project.status === "Deprecated" ? " (deprecated)" : "";
  return `<a href="${escapeHTML(projectPage(project, project.isPack))}">${escapeHTML(project.name)}</a>${note}`;
}

function targetRow(name, html) {
  return `
    <div>
      <dt>${escapeHTML(name)}</dt>
      <dd>${html}</dd>
    </div>
  `;
}

function projectsFor(list, target, upcoming) {
  return list
    .filter(project => releaseGroup(project) === (upcoming ? 1 : 0) && modTargets(project).includes(target))
    .map(projectLink)
    .join(", ");
}

function versionCard(version, index, list) {
  const out = projectsFor(list, version.target, false);
  const upcoming = projectsFor(list, version.target, true);

  return `
    <article class="version${index ? "" : " primary"}">
      <div>
        <h3>${escapeHTML(version.target)}</h3>
        <div class="badges">
          <span class="badge upcoming">${escapeHTML(version.stance)}</span>
          <span class="badge status">Priority: ${escapeHTML(version.priority)}</span>
        </div>
        <p>${escapeHTML(version.summary)}</p>
        <p class="muted">${escapeHTML(version.reason)}</p>
      </div>
      <div>
        <p><strong>Out now:</strong> ${out || "nothing yet"}</p>
        ${upcoming ? `<p><strong>In progress:</strong> ${upcoming}</p>` : ""}
        <p><strong>Best fit:</strong> ${escapeHTML(version.bestFor.join(", "))}</p>
      </div>
    </article>
  `;
}

function ruleCard(version) {
  return `
    <article class="version">
      <div>
        <h3>${escapeHTML(version.target)}</h3>
        <span class="badge status">${escapeHTML(version.stance)}</span>
        <p>${escapeHTML(version.summary)}</p>
        <p class="muted">${escapeHTML(version.reason)}</p>
      </div>
    </article>
  `;
}
