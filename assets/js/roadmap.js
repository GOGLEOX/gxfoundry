const roadmapGrid = document.getElementById("roadmap-grid");

loadData("roadmap")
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
