// Drawing, wording, and seed helpers shared by the seed map and the seed finder.

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const biomeRGB = Object.fromEntries(Object.entries(SEED_BIOMES).map(([id, [, colour]]) => [id, rgb(colour)]));
const WATER = rgb("#3f78b8");

const biomeName = id => (SEED_BIOMES[id] || ["Unknown"])[0];

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function renderTile({ biomes, heights }, step, shaded, across = 128, down = across) {
  const tile = document.createElement("canvas");
  tile.width = across;
  tile.height = down;
  const context = tile.getContext("2d");
  const image = context.createImageData(across, down);
  const wide = across + 2;

  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      const at = (j + 1) * wide + i + 1;
      const biome = biomes[at];
      let [r, g, b] = biomeRGB[biome] || [40, 40, 40];
      let light = 1;

      if (heights && shaded) {
        const height = heights[at];
        const slope = (heights[at + 1] + heights[at + wide] - heights[at - 1] - heights[at - wide]) / (step * 2);
        light = clamp(1 + slope * 0.42, 0.66, 1.34);

        if (SEED_OCEANS.has(biome)) {
          light = clamp(1 + slope * 0.12, 0.9, 1.1) * clamp(1.04 - (60 - height) / 130, 0.7, 1.06);
        } else if (height < 60) {
          r = (r + WATER[0]) / 2;
          g = (g + WATER[1]) / 2;
          b = (b + WATER[2]) / 2;
          light = 1;
        } else {
          light *= clamp(1 + (height - 75) / 700, 0.97, 1.14);
        }
      }

      if (biomes[at - 1] !== biome || biomes[at - wide] !== biome) light *= shaded ? 0.94 : 0.82;

      const out = (j * across + i) * 4;
      image.data[out] = r * light;
      image.data[out + 1] = g * light;
      image.data[out + 2] = b * light;
      image.data[out + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  return tile;
}

const icons = {};

function iconImage(key) {
  if (icons[key]) return icons[key];
  const image = document.createElement("canvas");
  image.width = image.height = 11;
  const context = image.getContext("2d");
  SEED_ICONS[key].forEach((row, y) => {
    [...row].forEach((letter, x) => {
      if (!ICON_COLOURS[letter]) return;
      context.fillStyle = ICON_COLOURS[letter];
      context.fillRect(x, y, 1, 1);
    });
  });
  return icons[key] = image;
}

function fillIcons(root) {
  root.querySelectorAll("canvas[data-icon]").forEach(image => {
    image.getContext("2d").drawImage(iconImage(image.dataset.icon), 0, 0);
  });
}

const blocksText = value => `${Math.round(value).toLocaleString("en-US")} blocks`;

function direction(dx, dz) {
  const names = ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"];
  return names[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
}

function villageStyle(biome) {
  return { 1: "plains", 2: "desert", 35: "savanna", 5: "taiga", 12: "snowy", 177: "plains", 30: "taiga" }[biome] || "";
}

// Same rule as the game: whole numbers are used as they are, anything else is hashed.
function readSeed(text) {
  const value = text.trim();
  if (/^[+-]?\d{1,20}$/.test(value)) {
    const number = BigInt(value.replace("+", ""));
    if (number === BigInt.asIntN(64, number)) return String(number);
  }
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (Math.imul(hash, 31) + value.charCodeAt(i)) | 0;
  return String(hash);
}

function randomSeed() {
  return String(crypto.getRandomValues(new BigInt64Array(1))[0]);
}

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;
  const label = button.textContent;
  if (label === "Copied") return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    button.textContent = "Copied";
  } catch {
    button.textContent = button.dataset.copy;
  }
  setTimeout(() => { button.textContent = label; }, 1800);
});

// The Foundry's own mod versions come first
function fillVersions(select, own) {
  const group = (label, versions, exact) => {
    const box = document.createElement("optgroup");
    box.label = label;
    versions.forEach(version => box.append(new Option(exact ? version.id : version.label, version.id)));
    select.append(box);
  };
  group("Foundry mod versions", own.map(id => SEED_VERSIONS.find(version => version.id === id)), true);
  group("Other Java versions", SEED_VERSIONS.filter(version => !own.includes(version.id)));
}
