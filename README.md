# GOGLEOX Foundry

> Forged in fire, crafted for utility.

Lightweight Minecraft mods built for Forge and NeoForge.

GOGLEOX Foundry is an independent Minecraft mod workshop focused on practical gameplay improvements, survival utility, multiplayer usability, and long-term maintainability. Projects are intentionally designed around controlled scope, lightweight architecture, and compatibility-conscious development.

## Philosophy

GOGLEOX Foundry prioritizes:

- Utility-focused gameplay
- Lightweight implementation
- Server-friendly behavior
- Modpack compatibility
- Maintainable long-term support
- Controlled feature scope

Projects avoid unnecessary bloat, oversized systems, excessive GUI complexity, and maintenance-heavy mechanics whenever possible.

## Current Focus

Current development focuses primarily on:

- Inventory utility
- Survival realism
- Multiplayer quality-of-life
- Lightweight automation
- Practical server utilities

Mods are in active development for Forge 1.20.1 and NeoForge 1.21.1 (essential), Forge 1.19.2 (high), Forge 1.16.5 (moderate), and Forge 1.12.2 (legacy).

## Website Structure

```text
/
├─ index.html
├─ mods.html
├─ modpacks.html
├─ showcase.html
├─ tools.html
├─ seed-map.html
├─ seed-finder.html
├─ modpack-checker.html
├─ server-setup.html
├─ world-viewer.html
├─ roadmap.html
├─ whats-new.html
├─ feed.xml
├─ mod/, pack/
├─ 404.html
│
├─ assets/
│  ├─ css/
│  ├─ js/
│  ├─ img/
│  ├─ wasm/
│  └─ icons/
│
├─ data/
│  ├─ discord.json
│  ├─ modpacks.json
│  ├─ mods.json
│  ├─ news.json
│  ├─ roadmap.json
│  ├─ seeds.json
│  ├─ showcase.json
│  ├─ tools.json
│  └─ versions.json
│
├─ tools-src/
│
└─ docs/
```

## Data-Driven Architecture

The website uses a lightweight static architecture:

- HTML for structure
- CSS for branding and presentation
- JavaScript for rendering and interactivity
- JSON for content management

This allows the catalog, roadmap, and updates to remain maintainable without requiring backend infrastructure or framework dependencies.

## Public Pages

- Home
- Mod Catalog
- Mod Packs
- A page for each mod and mod pack
- Tools
- Seed Map, Seed Finder, Modpack Checker, Server Setup Builder, and World Viewer, opened from Tools
- Roadmap and Minecraft versions
- What's New

## Tools

Each entry in `data/tools.json` adds a card to `tools.html` and a row to the Tools menu in the header. Give it a name, page, icon, a 1120 by 480 image, and `covers`, the versions or loaders it works with. The home page and roadmap show that text.

## Mod Pages and Updates

Each mod and mod pack has a page in `mod/` or `pack/`. After a change to `mods.json`, `modpacks.json`, `showcase.json` or `news.json`, run `node tools-src/pages/build.js`. It writes those pages, `feed.xml` and the sitemap.

To add a page, set `page` in `mods.json` or `modpacks.json`, add the details to `showcase.json`, and put a 1200 by 630 picture in `assets/img/share/mod/` or `assets/img/share/pack/`. To show a video, put an MP4 in `assets/video/` and add `video` to the entry in `showcase.json`, with a 1280 by 720 `video.webp` in its gallery folder. Keep it under 30 MB.

Without `page`, the card opens `showcase.html` instead.

To announce a release, add it to the top of `data/news.json`, with the release `month` and the day you `posted` it. It shows on What's New, on the mod's own page and in the feed.

## Discord Card

The home page shows the latest messages from one public Discord channel. `assets/js/discord.js` draws it from the address in `data/discord.json`, which is the Foundry bot's feed. With no address, or while the feed is off, the card stays hidden. The channel is chosen in Discord with the bot's `/setup` command. The bot also posts changes to this project in the server's dev log.

## Preview Pictures

`showcase` in `data/mods.json` and `data/modpacks.json` is the small picture on the cards and the home page. `preview` is the large one across the top of a card. `assets/img/share/` holds the 1200 by 630 pictures that show up when a page is shared. A new page needs its own, plus the `og:` tags in its head.

## Seed Map

The seed map on `seed-map.html` runs [cubiomes](https://github.com/xpple/cubiomes) (MIT) in the browser. `tools-src/seed-map/build.sh` rebuilds `assets/wasm/seedmap.wasm` after a change to `seedmap.c` or a newer cubiomes commit. The picked seeds are in `data/seeds.json`. In the 3D view, `seed-mesh.js` turns heights and biomes into blocks inside the worker, and `seed-solid.js` draws them with WebGL 2. The buildings are in `seed-models.js`.

## Seed Finder

The seed finder on `seed-finder.html` uses the same engine. The search itself is in `tools-src/seed-map/seedfind.c`, and the quick starts are at the top of `assets/js/seed-finder.js`.

## Modpack Checker

The checker on `modpack-checker.html` runs in the browser. `assets/js/checker-read.js` opens the mod files in a worker, `checker-rules.js` decides what is wrong, and `modpack-checker.js` runs the page. Mod names, client-only mods, libraries, and known conflicts are in `checker-known.js`. Modrinth is only contacted when someone presses a button for it.

## Server Setup Builder

The builder on `server-setup.html` makes every file in the browser. `assets/js/server-data.js` lists Minecraft versions, settings, and game rules, with the version each came and went. Add new Minecraft releases there. `server-files.js` writes the files, `server-steps.js` writes the instructions, and `server-setup.js` runs the page.

## World Viewer

The viewer on `world-viewer.html` opens Java saves in the browser. `world-read.js` reads region files, `world-build.js` lights them and makes the blocks in workers, `world-shapes.js` gives each block its shape, `world-looks.js` draws the textures and opens packs and mods, and `world-draw.js` draws with WebGL 2. The preview world is GX Foundry Showcase, packed into `assets/world/showcase/`. Its viewpoints are at the top of `world-viewer.js`.

## Internal Documentation

The `/docs` directory contains internal operational documentation used for:

- Release workflows
- Branding consistency
- Content standards
- Studio governance

These files are not considered public-facing content.

## Licensing

The website and branding are protected under an All Rights Reserved license unless otherwise stated.

Individual mods and software projects may use separate licenses depending on project goals and distribution strategy.

## External Platforms

- CurseForge
- GitHub
- Modrinth (select projects)

## Disclaimer

GOGLEOX Foundry is an independent project and is not affiliated with Mojang Studios, Microsoft, or Minecraft.