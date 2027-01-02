const params = new URLSearchParams(location.search);
const isPack = params.has("pack");
const slug = params.get(isPack ? "pack" : "mod") || "";
const listPage = isPack ? "modpacks.html" : "mods.html";
const listName = isPack ? "mod packs" : "mods";

// These pages open from the mod cards. Anyone arriving another way goes to the card first.
if (cameFromCard()) {
  Promise.all([loadData("mods"), loadData("showcase"), isPack ? loadData("modpacks") : []])
    .then(([mods, showcases, packs]) => {
      const mod = (isPack ? packs : mods).find(item => item.slug === slug);

      if (!mod || !Object.hasOwn(showcases, slug)) {
        location.replace(listPage);
        return;
      }

      renderShowcase(mod, showcases[slug], mods);
    })
    .catch(() => {
      document.getElementById("loading").textContent = "This page didn't load. Try refreshing it.";
    });
} else {
  location.replace(`${listPage}${slug ? `#${encodeURIComponent(slug)}` : ""}`);
}

function cameFromCard() {
  const key = `showcase-${slug}`;
  let opened = false;

  try {
    const from = new URL(document.referrer);
    opened = from.origin === location.origin && /\/(mods|modpacks)(\.html)?$/.test(from.pathname);
  } catch {
    // No referrer
  }

  try {
    if (opened) sessionStorage.setItem(key, "1");
    return opened || sessionStorage.getItem(key) === "1";
  } catch {
    return opened;
  }
}

function renderShowcase(mod, showcase, mods) {
  const main = document.getElementById("main");
  const buttons = modLinks(mod, inDevelopment(mod) ? "Follow on GitHub" : `Get ${mod.name}`);
  const [cover, ...pictures] = showcase.pictures;

  document.title = `${mod.name} | GOGLEOX Foundry`;

  main.innerHTML = `
    <section class="wrap page-head showcase-head">
      <a class="back" href="${listPage}#${escapeHTML(slug)}">All ${listName}</a>
      <div class="showcase-title">
        <div class="showcase-logo" style="background: ${escapeHTML(mod.iconBackground)}">
          <img src="${escapeHTML(mod.icon)}" alt="" width="120" height="120">
        </div>
        <div>
          <h1>${escapeHTML(mod.name)}</h1>
          <p class="lead">${escapeHTML(mod.tagline)}</p>
        </div>
      </div>
      ${modBadges(mod)}
      ${mod.notice ? `<p class="notice">${escapeHTML(mod.notice)}</p>` : ""}
      ${buttons ? `<div class="actions">${buttons}</div>` : ""}
    </section>

    <section class="wrap showcase-intro">
      ${picture(cover, 0)}
      <div class="showcase-copy">${showcase.intro.map(text => `<p>${escapeHTML(text)}</p>`).join("")}</div>
    </section>

    <section class="wrap">
      <h2>${isPack ? "Places in the pack" : "See it in game"}</h2>
      <div class="gallery">${pictures.map((item, index) => picture(item, index + 1)).join("")}</div>
      <p class="meta gallery-credit">${escapeHTML(showcase.credit)}</p>
    </section>

    <section class="wrap showcase-details">
      <div>
        <h2>${isPack ? "Getting started" : "How it works"}</h2>
        <ol>${listItems(showcase.steps)}</ol>
      </div>
      <div>
        <h2>Good to know</h2>
        <ul>${listItems(showcase.notes)}</ul>
      </div>
    </section>

    ${showcase.commands ? table("Commands", ["Command", "What it does"], showcase.commands) : ""}
    ${table(showcase.settingsTitle || "Main settings", showcase.settingsHead || ["Setting", "Default", "What it does"], showcase.settings)}
    ${showcase.foundryMods ? foundryMods(mods.filter(item => showcase.foundryMods.includes(item.slug))) : ""}

    <section class="wrap">
      <h2>${inDevelopment(mod) ? "What it will need" : "What you need"}</h2>
      <dl class="targets">
        <div><dt>Minecraft</dt><dd>${escapeHTML(mod.minecraftVersions.join(", "))}</dd></div>
        ${showcase.requirements.map(([name, value]) => `<div><dt>${escapeHTML(name)}</dt><dd>${escapeHTML(value)}</dd></div>`).join("")}
        ${mod.license ? `<div><dt>License</dt><dd>${escapeHTML(mod.license)}</dd></div>` : ""}
      </dl>
      <div class="actions showcase-end">${buttons}<a class="btn secondary" href="${listPage}#${escapeHTML(slug)}">Back to all ${listName}</a></div>
    </section>
  `;

  setUpViewer(showcase.pictures);
}

function foundryMods(mods) {
  return `
    <section class="wrap">
      <h2>Foundry mods in this pack</h2>
      <ul class="catalog-list pack-mods">
        ${mods.map(mod => `
          <li>
            <div class="entry-head"><a href="mods.html#${escapeHTML(mod.slug)}">${escapeHTML(mod.name)}</a></div>
            <p>${escapeHTML(mod.tagline)}</p>
          </li>
        `).join("")}
      </ul>
    </section>
  `;
}

function pictureFile(name, small) {
  return `assets/img/gallery/${encodeURIComponent(slug)}/${encodeURIComponent(name)}${small ? "-small" : ""}.webp`;
}

function picture(item, index) {
  const full = pictureFile(item.file);
  const small = pictureFile(item.file, true);
  const loading = index
    ? 'loading="lazy"'
    : `srcset="${small} 960w, ${full} 1920w" sizes="(max-width: 1200px) 100vw, 1120px"`;

  return `
    <figure>
      <a href="${full}" data-picture="${index}">
        <img src="${small}" ${loading} alt="${escapeHTML(item.alt)}" width="1920" height="1080">
      </a>
      <figcaption><strong>${escapeHTML(item.title)}</strong> ${escapeHTML(item.text)}</figcaption>
    </figure>
  `;
}

function table(title, head, rows) {
  return `
    <section class="wrap">
      <h2>${escapeHTML(title)}</h2>
      <table class="facts">
        <thead><tr>${head.map(text => `<th scope="col">${escapeHTML(text)}</th>`).join("")}</tr></thead>
        <tbody>
          ${rows.map(row => `
            <tr>${row.map((text, index) => index
              ? `<td data-label="${escapeHTML(head[index])}">${escapeHTML(text || "None")}</td>`
              : `<th scope="row">${escapeHTML(text)}</th>`).join("")}</tr>
          `).join("")}
        </tbody>
      </table>
    </section>
  `;
}

function setUpViewer(pictures) {
  const viewer = document.getElementById("viewer");
  const image = viewer.querySelector("img");
  const caption = viewer.querySelector("p");
  let current = 0;

  function show(index) {
    current = (index + pictures.length) % pictures.length;
    const item = pictures[current];
    image.src = pictureFile(item.file);
    image.alt = item.alt;
    caption.textContent = `${current + 1} of ${pictures.length}: ${item.title}`;
  }

  document.getElementById("main").addEventListener("click", event => {
    const link = event.target.closest("[data-picture]");
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;

    event.preventDefault();
    show(Number(link.dataset.picture));
    viewer.showModal();
  });

  viewer.addEventListener("click", event => {
    const step = event.target.closest("[data-step]");
    if (step) show(current + Number(step.dataset.step));
    else if (event.target === viewer || event.target.closest("[data-close]")) viewer.close();
  });

  viewer.addEventListener("keydown", event => {
    if (event.key === "ArrowRight") show(current + 1);
    if (event.key === "ArrowLeft") show(current - 1);
  });
}
