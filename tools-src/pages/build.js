// Writes a page for every mod and mod pack that has "page" set, plus feed.xml and
// their lines in sitemap.xml. Run it after changing mods.json, modpacks.json,
// showcase.json or news.json:
//
//   node tools-src/pages/build.js

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const top = path.join(__dirname, "../..");
const site = "https://gogleox.github.io/gxfoundry/";
const read = file => fs.readFileSync(path.join(top, file), "utf8").replace(/\r\n/g, "\n");
const data = name => JSON.parse(read(`data/${name}.json`));

// The same code draws the page here and in the browser.
const shared = vm.createContext({});
vm.runInContext(read("assets/js/site.js") + read("assets/js/showcase.js"), shared);
const { escapeHTML, showcaseHTML, modTargets, inDevelopment } = shared;

const mods = data("mods");
const packs = data("modpacks");
const showcases = data("showcase");
const news = data("news");
const template = read("showcase.html");

function swap(text, from, to) {
  if (!text.match(from)) throw new Error(`showcase.html has no ${from}`);
  return text.replace(from, () => to);
}

function build(mod, isPack) {
  const title = `${mod.name} | GOGLEOX Foundry`;
  const url = site + mod.page;
  const picture = `${site}assets/img/share/${isPack ? "pack" : "mod"}/${mod.slug}.jpg`;
  const targets = modTargets(mod).join(", ");
  const about = `${mod.tagline} A ${isPack ? "Minecraft mod pack" : "Minecraft mod"} for ${targets}${inDevelopment(mod) ? ", in development" : ""}.`;
  const list = isPack ? "modpacks.html" : "mods.html";

  if (!fs.existsSync(path.join(top, picture.slice(site.length)))) throw new Error(`Missing ${picture}`);

  let page = template
    .replace(/(href|src)="(?!https?:|#|data:|mailto:)([^"]+)"/g, '$1="../$2"');

  page = swap(page, '<html lang="en">', '<html lang="en" data-root="../">');
  page = swap(page, /<title>.*<\/title>/, `<title>${escapeHTML(title)}</title>`);
  page = swap(page, /<meta name="description".*>/, `<meta name="description" content="${escapeHTML(about)}">`);
  page = swap(page, /  <meta name="robots".*>\n/, "");
  page = swap(page, '  <link rel="icon"', `  <meta property="og:title" content="${escapeHTML(title)}">
  <meta property="og:description" content="${escapeHTML(about)}">
  <meta property="og:site_name" content="GOGLEOX Foundry">
  <meta property="og:url" content="${url}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${picture}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${escapeHTML(showcases[mod.slug].pictures[0]?.alt || mod.name)}">
  <meta name="twitter:card" content="summary_large_image">

  <link rel="canonical" href="${url}">
  <link rel="icon"`);
  page = swap(page, `<a href="../${list}">`, `<a href="../${list}" aria-current="true">`);
  page = swap(page, /<main id="main">[\s\S]*<\/main>/, `<main id="main" data-kind="${isPack ? "pack" : "mod"}" data-slug="${mod.slug}">${showcaseHTML(mod, showcases[mod.slug], { isPack, mods, packs, news })}</main>`);

  fs.mkdirSync(path.dirname(path.join(top, mod.page)), { recursive: true });
  fs.writeFileSync(path.join(top, mod.page), page.replace(/[ \t]+$/gm, ""));
}

const pages = [...mods.filter(mod => mod.page), ...packs.filter(pack => pack.page)];
mods.filter(mod => mod.page).forEach(mod => build(mod, false));
packs.filter(pack => pack.page).forEach(pack => build(pack, true));

// Feed. Every entry needs a full date, so it gets the day it was posted on the site.
// The release month is in the text. assets/css/feed.css styles it for browsers.
const xhtml = 'type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml">';

const entries = news.map(item => {
  const project = [...mods, ...packs].find(entry => entry.slug === item.slug);
  const link = escapeHTML(site + (project ? project.page || `mods.html#${project.slug}` : "tools.html"));
  const items = item.items ? `<ul>${item.items.map(line => `<li>${escapeHTML(line)}</li>`).join("")}</ul>` : "";

  return `  <entry>
    <id>${site}whats-new.html#${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}</id>
    <title>${escapeHTML(item.title)}</title>
    <link href="${link}"/>
    <updated>${item.posted}T12:00:00Z</updated>
    <content ${xhtml}<p>Released ${shared.newsMonth(item.month)}</p><p>${escapeHTML(item.text)}</p>${items}<p><a href="${link}">See ${escapeHTML(project ? project.name : "the tools")}</a></p></div></content>
  </entry>
`;
}).join("");

fs.writeFileSync(path.join(top, "feed.xml"), `<?xml version="1.0" encoding="utf-8"?>
<?xml-stylesheet type="text/css" href="assets/css/feed.css?v=1"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <id>${site}</id>
  <title>GOGLEOX Foundry updates</title>
  <subtitle ${xhtml}<p>New releases from the Foundry. This is an RSS feed: add its address to a feed reader to follow along.</p><p><a href="${site}whats-new.html">Back to What's New</a></p></div></subtitle>
  <link href="${site}whats-new.html"/>
  <link rel="self" href="${site}feed.xml"/>
  <updated>${news[0].posted}T12:00:00Z</updated>
  <author><name>GOGLEOX Foundry</name></author>
${entries}</feed>
`);

// Sitemap
const raw = fs.readFileSync(path.join(top, "sitemap.xml"), "utf8");
const sitemap = raw.replace(/\r\n/g, "\n")
  .replace(/  <url>\n    <loc>[^<]*\/gxfoundry\/(mod|pack)\/[\s\S]*?<\/url>\n\n?/g, "")
  .replace("</urlset>", `${pages.map(item => `  <url>
    <loc>${site}${item.page}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
`).join("")}\n</urlset>`);
fs.writeFileSync(path.join(top, "sitemap.xml"), raw.includes("\r\n") ? sitemap.replace(/\n/g, "\r\n") : sitemap);

console.log(`Wrote ${pages.length} pages, feed.xml and sitemap.xml`);
