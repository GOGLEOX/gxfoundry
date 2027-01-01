const toolGrid = document.getElementById("tool-grid");
const toolCount = document.getElementById("result-count");

loadData("tools")
  .then(tools => {
    toolGrid.innerHTML = tools.map(toolCard).join("");
    toolCount.hidden = true;
  })
  .catch(() => {
    toolCount.textContent = "The tools didn't load. Try refreshing the page.";
  });

function toolCard(tool) {
  return `
    <article class="tool-card" id="${escapeHTML(tool.slug)}">
      <img class="tool-image" src="${escapeHTML(tool.image)}" alt="" width="1120" height="480">
      <div class="mod-body">
        <div class="tool-name">
          <img src="${escapeHTML(tool.icon)}" alt="" width="48" height="48">
          <h2>${escapeHTML(tool.name)}</h2>
        </div>
        <p>${escapeHTML(tool.tagline)}</p>
        <ul>${listItems(tool.features)}</ul>
        <div class="actions"><a class="btn" href="${escapeHTML(tool.page)}">Open ${escapeHTML(tool.name)}</a></div>
      </div>
    </article>
  `;
}
