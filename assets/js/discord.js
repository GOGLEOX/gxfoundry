// The Discord card on the home page. The address in data/discord.json is the Foundry bot's feed.
// The card stays hidden until that address is set and the feed answers.

const DISCORD_REFRESH = 60 * 1000;
const discordSection = document.getElementById("discord");

// Only links to these sites can be clicked. Anyone can post in the channel.
const DISCORD_LINKS = ["gogleox.github.io", "github.com", "curseforge.com", "modrinth.com", "roblox.com", "youtube.com", "youtu.be"];

function discordLink(address, label = address) {
  try {
    const { protocol, hostname } = new URL(address.replaceAll("&amp;", "&"));
    const known = DISCORD_LINKS.some(site => hostname === site || hostname.endsWith(`.${site}`));
    if (protocol === "https:" && known) return `<a href="${address}" rel="nofollow ugc noopener">${label}</a>`;
    return label === address ? label : `${label} (${escapeHTML(hostname)})`;
  } catch {
    return label;
  }
}

// Text is escaped first, so the only tags on the page are the ones added here
function discordText(text) {
  const kept = [];
  const keep = html => `\u0001${kept.push(html) - 1}\u0001`;

  return escapeHTML(text.replaceAll("\u0001", ""))
    .replace(/`([^`\n]+)`/g, (all, code) => keep(`<code>${code}</code>`))
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (all, label, address) => keep(discordLink(address, label)))
    .replace(/https?:\/\/[^\s\u0001]+[^\s\u0001.,!?)]/g, address => keep(discordLink(address)))
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?![\w*])/gm, "$1<em>$2</em>")
    .replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/gm, "$1<em>$2</em>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/\u0001(\d+)\u0001/g, (all, place) => kept[place])
    .replaceAll("\n", "<br>");
}

function discordTime(time) {
  const minutes = Math.floor((Date.now() - new Date(time)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function discordMessage(message) {
  return `
    <li${message.featured ? ' class="featured"' : ""}>
      <img src="${escapeHTML(message.avatar)}" alt="" width="40" height="40" loading="lazy">
      <div>
        <p class="chat-name"><strong>${escapeHTML(message.name)}</strong>${message.bot ? '<span class="chat-bot">Bot</span>' : ""}
          <time class="meta" datetime="${escapeHTML(message.time)}">${discordTime(message.time)}</time></p>
        ${message.text ? `<p>${discordText(message.text)}</p>` : ""}
        ${message.extras.length ? `<p class="meta">Sent ${escapeHTML(message.extras.join(" and "))}</p>` : ""}
      </div>
    </li>
  `;
}

function drawDiscord({ server, channel, link, invite, messages, featured, forge }) {
  const shown = featured ? [featured, ...messages] : messages;

  discordSection.innerHTML = `
    <div class="section-head">
      <h2>Live from the Discord</h2>
      ${server.online ? `<p class="chat-online">${server.online.toLocaleString("en-US")} online now</p>` : ""}
    </div>
    <div class="chat">
      <div class="chat-log">
        <h3>#${escapeHTML(channel)}</h3>
        ${shown.length ? `<ul>${shown.map(discordMessage).join("")}</ul>` : "<p>It's quiet right now. Be the first to say something.</p>"}
      </div>
      <div class="chat-side">
        <div>
          <h3>The Great Forge</h3>
          <p>Everyone in the Discord mines ore and feeds the same fire.</p>
        </div>
        <div class="heat">
          <p><strong>Level ${forge.level}</strong><span>${forge.percent}% to level ${forge.level + 1}</span></p>
          <div class="heat-bar" role="progressbar" aria-label="Great Forge heat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${forge.percent}"><span style="width: ${forge.percent}%"></span></div>
          <p class="meta">${forge.smiths ? `${forge.smiths} ${forge.smiths === 1 ? "smith has" : "smiths have"} fed it this level` : "Nobody has fed it this level yet"}</p>
        </div>
        <div class="actions"><a class="btn" href="${escapeHTML(invite || link)}">${invite ? "Join the Discord" : "Open Discord"}</a></div>
      </div>
    </div>
  `;
  discordSection.hidden = false;
}

loadData("discord")
  .then(({ feed }) => {
    if (!feed) return;
    let last = "";
    let checked = 0;

    const refresh = async () => {
      if (document.hidden || Date.now() - checked < DISCORD_REFRESH - 1000) return;
      checked = Date.now();
      try {
        const response = await fetch(feed);
        // The channel was switched off or made private, so nothing from it should stay up
        if (response.status === 503) discordSection.hidden = true;
        if (!response.ok) return;
        const text = await response.text();
        // Redrawing takes keyboard focus away, so wait if someone is using the card
        if (text === last && !discordSection.hidden) {
          discordSection.querySelectorAll("time").forEach(time => { time.textContent = discordTime(time.dateTime); });
        } else if (discordSection.hidden || !discordSection.contains(document.activeElement)) {
          drawDiscord(JSON.parse(text));
          last = text;
        }
      } catch {
        // Offline. The next check will try again.
      }
    };

    refresh();
    setInterval(refresh, DISCORD_REFRESH);
    document.addEventListener("visibilitychange", refresh);
  })
  .catch(() => {});
