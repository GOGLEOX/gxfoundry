// Draws the page for one mod or mod pack. The pages in /mod and /pack already hold
// this content, from tools-src/pages/build.js, and it's only redrawn if the data changed.
// showcase.html does the same for older links and for projects without a page.

if (typeof document !== "undefined") startShowcase();

async function startShowcase() {
  const main = document.getElementById("main");
  const params = new URLSearchParams(location.search);
  const isPack = main.dataset.slug ? main.dataset.kind === "pack" : params.has("pack");
  const slug = main.dataset.slug || params.get(isPack ? "pack" : "mod") || "";

  try {
    const [mods, packs, showcases, news] = await Promise.all(["mods", "modpacks", "showcase", "news"].map(loadData));
    const mod = (isPack ? packs : mods).find(item => item.slug === slug);

    if (!mod || !Object.hasOwn(showcases, slug)) {
      location.replace(`${ROOT}${isPack ? "modpacks.html" : "mods.html"}`);
      return;
    }

    if (!main.dataset.slug && mod.page) {
      location.replace(ROOT + mod.page);
      return;
    }

    const fresh = document.createElement("template");
    fresh.innerHTML = showcaseHTML(mod, showcases[slug], { isPack, mods, packs, news });
    if (squash(fresh.innerHTML) !== squash(main.innerHTML)) main.replaceChildren(fresh.content);
    document.title = `${mod.name} | GOGLEOX Foundry`;
    setUpViewer(slug, showcases[slug].pictures);
  } catch {
    const loading = document.getElementById("loading");
    if (loading) loading.textContent = "This page didn't load. Try refreshing it.";
  }
}

function squash(html) {
  return html.replace(/\s+/g, " ").trim();
}

function showcaseHTML(mod, showcase, { isPack, mods, packs, news }) {
  const slug = mod.slug;
  const listPage = `${ROOT}${isPack ? "modpacks.html" : "mods.html"}`;
  const listName = isPack ? "mod packs" : "mods";
  const changes = news.filter(item => item.slug === slug);
  const buttons = modLinks(mod);
  const [cover, ...pictures] = showcase.pictures;

  return `
    <section class="wrap page-head showcase-head">
      <a class="back" href="${listPage}#${escapeHTML(slug)}">All ${listName}</a>
      <div class="showcase-title">
        ${mod.icon ? `<div class="showcase-logo" style="background: ${escapeHTML(mod.iconBackground)}">
          <img src="${ROOT}${escapeHTML(mod.icon)}" alt="" width="120" height="120">
        </div>` : ""}
        <div>
          <h1>${escapeHTML(mod.name)}</h1>
          <p class="lead">${escapeHTML(mod.tagline)}</p>
        </div>
      </div>
      ${modBadges(mod)}
      ${mod.notice ? `<p class="notice">${escapeHTML(mod.notice)}</p>` : ""}
      ${buttons ? `<div class="actions">${buttons}${!isPack && !inDevelopment(mod) ? '<a class="btn secondary" href="#install">How to install</a>' : ""}</div>` : ""}
    </section>

    <section class="wrap showcase-intro">
      ${cover ? picture(slug, cover, 0) : ""}
      <div class="showcase-copy">${showcase.intro.map(text => `<p>${escapeHTML(text)}</p>`).join("")}</div>
    </section>

    ${showcase.video ? video(slug, showcase.video) : ""}

    ${pictures.length ? `<section class="wrap">
      <h2>${isPack ? "Places in the pack" : "See it in game"}</h2>
      <div class="gallery">${pictures.map((item, index) => picture(slug, item, index + 1)).join("")}</div>
      <p class="meta gallery-credit">${escapeHTML(showcase.credit)}</p>
    </section>` : ""}

    <section class="wrap showcase-details">
      ${showcase.steps ? `<div>
        <h2>${isPack ? "Getting started" : "How it works"}</h2>
        <ol>${listItems(showcase.steps)}</ol>
      </div>` : ""}
      <div>
        <h2>Good to know</h2>
        <ul>${listItems(showcase.notes)}</ul>
      </div>
    </section>

    ${showcase.commands ? table("Commands", ["Command", "What it does"], showcase.commands) : ""}
    ${!showcase.settings ? "" : table(showcase.settingsTitle || "Main settings", showcase.settingsHead || ["Setting", "Default", "What it does"], showcase.settings)}
    ${showcase.foundryMods ? projectList("Foundry mods in this pack", mods.filter(item => showcase.foundryMods.includes(item.slug))) : ""}
    ${showcase.related ? projectList(showcase.relatedTitle || "Goes well with", [...mods, ...packs].filter(item => showcase.related.includes(item.slug)), packs) : ""}

    ${!isPack && !inDevelopment(mod) ? installSteps(mod, showcase.side) : ""}

    <section class="wrap">
      <h2>${inDevelopment(mod) ? "What it will need" : "What you need"}</h2>
      <dl class="targets">
        <div><dt>Minecraft</dt><dd>${escapeHTML(mod.minecraftVersions.join(", "))}</dd></div>
        ${showcase.requirements.map(([name, value]) => `<div><dt>${escapeHTML(name)}</dt><dd>${escapeHTML(value)}</dd></div>`).join("")}
        ${mod.license ? `<div><dt>License</dt><dd>${escapeHTML(mod.license)}</dd></div>` : ""}
      </dl>
    </section>

    ${changes.length ? `
      <section class="wrap">
        <h2>What's changed</h2>
        <dl class="targets">${changes.map(item => `<div><dt>${escapeHTML(item.title)}</dt><dd>${escapeHTML(newsMonth(item.month))}. ${escapeHTML(item.text)}${item.items ? `<ul>${listItems(item.items)}</ul>` : ""}</dd></div>`).join("")}</dl>
      </section>
    ` : ""}

    <section class="wrap">
      <div class="actions">${buttons}${mod.links.github ? `<a class="btn secondary" href="${escapeHTML(mod.links.github)}/issues">Report a bug</a>` : ""}<a class="btn secondary" href="${listPage}#${escapeHTML(slug)}">Back to all ${listName}</a></div>
    </section>
  `;
}

const loaderSites = {
  Forge: "https://files.minecraftforge.net/",
  NeoForge: "https://neoforged.net/"
};

const sideSteps = {
  "both": "Playing on a server? The same file goes in the server's <code>mods</code> folder, and every player needs it too.",
  "server only": "Playing on a server? Only the server needs the file, in its own <code>mods</code> folder.",
  "server": "Playing on a server? The file goes in the server's <code>mods</code> folder."
};

function installSteps(mod, side) {
  const targets = modTargets(mod).map(target => target.split(" "));

  return `
    <section class="wrap" id="install">
      <h2>How to install</h2>
      <ol class="install">
        <li>Install ${targets.map(([loader, version]) => `<a href="${loaderSites[loader]}">${loader}</a> for Minecraft ${escapeHTML(version)}`).join(", or ")}.</li>
        <li>Download ${escapeHTML(mod.name)} from <a href="${escapeHTML(mod.links.curseforge)}">CurseForge</a>.${targets.length > 1 ? " Pick the file that matches your loader and Minecraft version." : ""}</li>
        <li>Put the file in your <code>mods</code> folder. <a href="${ROOT}modpack-checker.html#guide-heading">Find your mods folder</a>.</li>
        ${sideSteps[side] ? `<li>${sideSteps[side]}</li>` : ""}
      </ol>
    </section>
  `;
}

function projectList(title, items, packs = []) {
  return `
    <section class="wrap">
      <h2>${escapeHTML(title)}</h2>
      <ul class="catalog-list pack-mods">
        ${items.map(mod => `
          <li>
            <div class="entry-head"><a href="${escapeHTML(projectPage(mod, packs.includes(mod)))}">${escapeHTML(mod.name)}</a>${packs.includes(mod) ? ' <span class="meta">Mod pack</span>' : ""}</div>
            <p>${escapeHTML(mod.tagline)}</p>
          </li>
        `).join("")}
      </ul>
    </section>
  `;
}

function pictureFile(slug, name, small) {
  return `${ROOT}assets/img/gallery/${encodeURIComponent(slug)}/${encodeURIComponent(name)}${small ? "-small" : ""}.webp`;
}

function picture(slug, item, index) {
  const full = pictureFile(slug, item.file);
  const small = pictureFile(slug, item.file, true);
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

// Nothing downloads until someone presses play
function video(slug, item) {
  return `
    <section class="wrap">
      <h2>${escapeHTML(item.title)}</h2>
      <p class="section-note">${escapeHTML(item.text)}</p>
      <video class="showcase-video" controls preload="none" playsinline width="1280" height="720" poster="${pictureFile(slug, "video")}" aria-label="${escapeHTML(item.title)}">
        <source src="${ROOT}assets/video/${encodeURIComponent(item.file)}" type="video/mp4">
      </video>
      <p class="section-note">${escapeHTML(item.note)}</p>
    </section>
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

function setUpViewer(slug, pictures) {
  const viewer = document.getElementById("viewer");
  const image = viewer.querySelector("img");
  const caption = viewer.querySelector("p");
  let current = 0;

  function show(index) {
    current = (index + pictures.length) % pictures.length;
    const item = pictures[current];
    image.src = pictureFile(slug, item.file);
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
