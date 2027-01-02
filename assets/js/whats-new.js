const newsList = document.getElementById("news-list");

Promise.all(["news", "mods", "modpacks"].map(loadData))
  .then(([news, mods, packs]) => {
    const projects = new Map([...mods, ...packs.map(pack => ({ ...pack, isPack: true }))].map(item => [item.slug, item]));
    const months = new Map();

    for (const item of news) {
      const month = newsMonth(item.date);
      months.set(month, [...(months.get(month) || []), item]);
    }

    newsList.innerHTML = [...months].map(([month, items]) => `
      <article class="phase">
        <div class="phase-name"><h2>${escapeHTML(month)}</h2></div>
        <ul class="news">${items.map(item => newsRow(item, projects.get(item.slug))).join("")}</ul>
      </article>
    `).join("");

    const upcoming = [...projects.values()].filter(inDevelopment);
    document.getElementById("upcoming-list").innerHTML = upcoming.map(project => `
      <li>
        <img src="${escapeHTML(project.showcase)}" alt="" width="112" height="63">
        <div>
          <div class="entry-head">
            <a href="${escapeHTML(projectPage(project, project.isPack))}">${escapeHTML(project.name)}</a>
            <span class="meta">${escapeHTML(project.status)}</span>
          </div>
          <p>${escapeHTML(project.tagline)}</p>
        </div>
      </li>
    `).join("");
    document.getElementById("upcoming").hidden = !upcoming.length;
  })
  .catch(() => {
    newsList.innerHTML = "<p>The list didn't load. Try refreshing the page.</p>";
  });

function newsRow(item, project) {
  const href = project ? projectPage(project, project.isPack) : "tools.html";
  const picture = project ? project.showcase : "assets/img/tools/world-viewer.webp";

  return `
    <li>
      <img src="${escapeHTML(picture)}" alt="" width="112" height="63" loading="lazy">
      <div>
        <h3><a href="${escapeHTML(href)}">${escapeHTML(item.title)}</a></h3>
        <p>${escapeHTML(item.text)}</p>
        ${item.items ? `<ul>${listItems(item.items)}</ul>` : ""}
      </div>
    </li>
  `;
}
