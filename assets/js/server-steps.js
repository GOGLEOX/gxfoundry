// The instructions, written for the exact server someone picked. Each step is { title, text[], code?, links? }.
// Text is HTML written here. Anything a person typed is escaped.

const MOJANG_LOG_FILES = "https://www.minecraft.net/en-us/article/important-message--security-vulnerability-java-edition";

const DOWNLOAD_PAGES = {
  vanilla: () => "https://www.minecraft.net/en-us/download/server",
  paper: () => "https://papermc.io/downloads/paper",
  fabric: () => "https://fabricmc.net/use/server/",
  neoforge: () => "https://neoforged.net/",
  forge: mc => `https://files.minecraftforge.net/net/minecraftforge/forge/index_${mc}.html`
};

function serverSteps(setup, names, { eula = false, icon = false } = {}) {
  const { type, mc, os, place } = setup;
  const java = javaNeeds(setup);
  const label = SERVER_TYPES[type].name;
  const modded = isModded(type);
  const windows = os === "windows";
  const commands = consoleCommands(setup, names);
  const logFix = needsLogFix(setup);
  const installer = type === "forge" || type === "neoforge";
  const steps = [];
  const add = (title, text, more = {}) => steps.push({ title, text, ...more });
  const mods = modded ? [
    setup.mods ? "Copy the pack's <strong>mods</strong> and <strong>config</strong> folders into the server. Copy <strong>kubejs</strong>, <strong>defaultconfigs</strong>, and <strong>datapacks</strong> too, if the pack has them." : "Put your mods in the <strong>mods</strong> folder. The server makes the folder on its first start.",
    "Leave out mods that only run on a player's computer, such as shaders and minimaps that say client only. They can crash a server. The <a href=\"modpack-checker.html\">Modpack Checker</a> lists them when you switch it to For a server.",
    "Every player needs the same mods and the same loader version."
  ] : [];

  if (place === "host") {
    const plan = memoryPlan(setup);
    add("Pick a plan", [`Choose one with about ${plan.advice} GB of memory. Look for a location close to your players, daily backups, and file access over SFTP or a file manager.`]);
    add(`Set the host to ${label} ${mc}`, [`In your host's panel, open the version or software page and choose ${label} for Minecraft ${escapeHTML(mc)}. If it asks for a Java version, choose Java ${java.best}.`, modded ? "Many hosts can install a whole modpack for you. If yours can, use that and skip the step about mods." : "Most hosts install it with one click."]);
    add("Start it once, then stop it", ["Accept the Minecraft EULA when the panel asks. The first start creates the folders and settings. Wait for the word <strong>Done</strong> in the console, then stop the server."]);
    add("Upload your settings", ["Download the files from this page and unzip them.", "In the host's file manager, open <strong>server.properties</strong>. Write down its server-port and server-ip lines.", "Replace the file with yours, then add those two lines back exactly as they were. Without them, nobody can connect.", ...(icon ? ["Upload <strong>server-icon.png</strong> to the same folder."] : []), `If a world was already made, delete the <strong>${escapeHTML(setup.world)}</strong> folder so the new one uses your seed and world type. Skip this if the world has anything you want to keep.`]);
    if (mods.length) add("Add the mods", mods);
    add("Start it again", ["Wait for <strong>Done</strong> in the console."]);
  } else {
    const folder = windows ? "C:\\Minecraft Server" : os === "mac" ? "a folder named minecraft-server in your home folder" : "/opt/minecraft";
    if (place === "vps") add("Connect to your server", ["Sign in with SSH. Make a user for Minecraft, so the server never runs as root."], { code: "sudo adduser --system --group --home /opt/minecraft minecraft\nsudo apt update && sudo apt install -y unzip" });
    const javaLink = { name: `Get Java ${java.best}`, url: `https://adoptium.net/temurin/releases/?version=${java.best}` };
    add(`Install Java ${java.best}`, [
      windows ? "Download the .msi for Windows x64 and run it. Keep the default choices." : os === "mac" ? "Download the .pkg for macOS. Choose aarch64 for a Mac with an Apple chip, or x64 for an Intel Mac." : `On Debian and Ubuntu, try the command below. If the package isn't found, follow Adoptium's Linux instructions.`,
      `Open a ${windows ? "new Command Prompt" : "terminal"} and run <code>java -version</code>. It should say ${java.best}${java.most === java.least ? " (1.8)" : ""}.`,
      ...(java.most ? [`Newer Java versions won't work with ${label} ${escapeHTML(mc)}.`] : []),
      "The game comes with its own Java, but the server can't use that one."
    ], { links: [javaLink], ...(os === "linux" ? { code: `sudo apt install -y openjdk-${java.best}-jre-headless\njava -version` } : {}) });
    add("Make a folder and unzip your files", [
      windows ? `Make a folder such as <code>${folder}</code>. Avoid Downloads, the desktop, and anything OneDrive syncs, because syncing can damage the world.` : os === "mac" ? `Make ${folder}. Avoid Desktop and Documents if iCloud syncs them.` : `The files go in <code>${folder}</code>.`,
      place === "vps" ? "Download the files from this page, then send the .zip from your own computer and unzip it on the server." : "Download the files from this page and unzip them into it. The files should sit directly in the folder, not inside another one."
    ], { action: "download", ...(place === "vps" ? { code: "# on your own computer\nscp minecraft-server.zip you@your-server-address:/tmp/\n\n# on the server\nsudo unzip /tmp/minecraft-server.zip -d /opt/minecraft\nsudo chown -R minecraft:minecraft /opt/minecraft" } : {}) });
    add(`Download ${label} for ${mc}`, [
      type === "vanilla" ? "Save <strong>server.jar</strong> in the server folder." : installer ? `Get the <strong>installer</strong> .jar and put it in the server folder. Don't open it. The start file runs it for you the first time.` : `Save the .jar in the server folder. You don't need to rename it.`,
      ...(type === "forge" ? ["Choose the recommended build, unless your modpack names a different one."] : []),
      ...(type === "neoforge" && setup.mods ? ["If your modpack names a NeoForge version, use that one."] : []),
      ...(type === "fabric" ? [modded ? "Most Fabric mods also need <strong>Fabric API</strong> in the mods folder." : ""] : [])
    ].filter(Boolean), { action: "server", links: [{ name: `${label} download page`, url: DOWNLOAD_PAGES[type](mc) }] });
    if (logFix && logFix !== "flag") add("Add Mojang's security file", [`Minecraft ${escapeHTML(mc)} needs one extra file to be safe online. On Mojang's page, find the line for your version, download <strong>${logFix}</strong>, and save it in the server folder. The start file already uses it.`], { links: [{ name: "Mojang's instructions", url: MOJANG_LOG_FILES }] });
    if (mods.length) add("Add the mods", mods);
    if (type === "paper") add("Add plugins, if you want any", ["Put plugin .jar files in the <strong>plugins</strong> folder after the first start, then restart. Get them from Hangar or Modrinth, and check that they support your version."], { links: [{ name: "Hangar", url: "https://hangar.papermc.io/" }, { name: "Modrinth plugins", url: "https://modrinth.com/plugins" }] });
    if (!eula) add("Accept the Minecraft EULA", ["Start the server once. It stops right away and creates <strong>eula.txt</strong>.", "Read the EULA. If you agree, open the file, change <code>eula=false</code> to <code>eula=true</code>, and save."], { links: [{ name: "Minecraft EULA", url: "https://www.minecraft.net/en-us/eula" }] });
    add("Start the server", windows ? [
      "Double-click <strong>start.bat</strong>. If Windows says it protected your PC, choose More info, then Run anyway.",
      "If the firewall asks about Java, allow <strong>private networks</strong>.",
      "The first start takes a few minutes. It's ready when the window says <strong>Done</strong>."
    ] : os === "mac" ? [
      "Open Terminal. Type <code>bash </code> with a space after it, drag <strong>start.sh</strong> into the window, and press Return.",
      "If macOS asks about incoming connections, choose Allow.",
      "The first start takes a few minutes. It's ready when the window says <strong>Done</strong>."
    ] : ["The first start takes a few minutes. It's ready when the terminal says <strong>Done</strong>."], os === "linux" ? { code: place === "vps" ? "cd /opt/minecraft\nsudo -u minecraft bash start.sh" : "bash start.sh" } : {});
  }

  if (commands.length) add("Type these in the server's console", [`Enter them one at a time${place === "host" ? " in the host's console" : " in the window that says Done"}, without a slash.`, ...(setup.whitelist && !names.ops.length && !names.friends.length ? ["The whitelist is on, so also run <code>whitelist add</code> with each player's name."] : []), ...(names.ops.length ? ["An operator can use every command, so only trust people you know with it."] : [])], { code: commands.join("\n") });
  else if (setup.whitelist) add("Add your friends", ["The whitelist is on. In the console, run this for yourself and each friend, with their exact game names."], { code: "whitelist add PlayerName\nop YourName" });

  const port = setup.port === 25565 ? "" : `:${setup.port}`;
  if (place === "vps") {
    add("Open the port", [`Allow TCP port ${setup.port} in the server's own firewall. Many providers have a second firewall in their control panel, so allow it there too.`, "Never open port 25575. The remote console on it isn't encrypted."], { code: `sudo ufw allow OpenSSH\nsudo ufw allow ${setup.port}/tcp\nsudo ufw enable` });
  }
  if (place === "host" || place === "vps") {
    add("Join", [place === "host" ? "Copy the address from your host's panel, including the number after the colon. In the game, open Multiplayer and add it as a server." : `In the game, open Multiplayer and add a server with your machine's public address${port ? `, followed by <code>${port}</code>` : ""}.`]);
  } else {
    add("Join from your own network", [
      `On the same computer, open Multiplayer and add a server with the address <code>localhost${port}</code>.`,
      `On another device at home, use the server computer's local address, such as <code>192.168.1.50${port}</code>. ${windows ? "Run <code>ipconfig</code> in Command Prompt and look for IPv4 Address." : os === "mac" ? "Find it in System Settings, under Network." : "Run <code>hostname -I</code> to see it."}`
    ]);
  }
  if (place === "home" && setup.friends !== "home") {
    add("Let friends in from the internet", [
      "<strong>Easiest and most private: a private network app.</strong> Tools such as Tailscale or ZeroTier put your friends' computers on a shared private network. Nothing is opened to strangers. Everyone installs the app, and they join with the address it gives your computer.",
      `<strong>Port forwarding.</strong> Friends need nothing extra, but your home address becomes public. In your router's settings, reserve your computer's local address so it never changes. Then forward <strong>TCP port ${setup.port}</strong> to that address. Friends join with your public address, which any "what is my IP" site shows.`,
      "<strong>If forwarding doesn't work,</strong> compare the WAN address in your router with your public address. If they differ, your provider shares one address between homes and forwarding can't work. Use a private network app, a tunnel service, or a rented server.",
      "Only share the address with people you trust, and keep the whitelist on.",
      "Test from outside your home, for example with a friend or a phone hotspot. Many routers don't let you use your own public address from inside."
    ]);
  }
  if (os === "linux" && place !== "host") {
    add("Keep it running in the background", ["Stop the server first by typing <code>stop</code>. The included service file starts it when the machine boots and restarts it after a crash. It expects the files in <code>/opt/minecraft</code> and a user named minecraft.", "It has no console to type in. Run commands in the game as an operator, or stop the service and start it by hand."], { code: "sudo cp /opt/minecraft/minecraft.service /etc/systemd/system/\nsudo systemctl daemon-reload\nsudo systemctl enable --now minecraft\njournalctl -u minecraft -f" });
  }
  add("Stop, back up, and update safely", [
    place === "host" ? "Stop the server from the panel before you change files. Turn on your host's automatic backups, and download one yourself now and then." : "Always type <code>stop</code> in the console and wait. Closing the window can lose recent building.",
    ...(place !== "host" && setup.backup ? [`Each start saves a copy of the world in <strong>backups</strong> and keeps the newest ${setup.keepBackups}. Copy one to another drive sometimes. To restore, stop the server, move the world folder away, and unpack the backup in its place.`] : place !== "host" ? ["Copy the world folder somewhere safe while the server is stopped."] : []),
    "Back up before every update. A world opened in a newer version can't go back to an older one."
  ]);
  return steps;
}

const plainText = html => html.replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g, (all, url, text) => `${text} (${/^https?:/.test(url) ? url : `https://gogleox.github.io/gxfoundry/${url}`})`).replace(/<[^>]*>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#039;", "'").replaceAll("&amp;", "&");

function stepsText(setup, steps) {
  const lines = [`${setup.name}`, `${SERVER_TYPES[setup.type].name} ${setup.mc}`, "Made with the GOGLEOX Foundry Server Setup Builder", "https://gogleox.github.io/gxfoundry/server-setup.html", ""];
  steps.forEach((step, i) => {
    lines.push(`${i + 1}. ${step.title}`, ...step.text.map(text => `   - ${plainText(text)}`));
    for (const link of step.links || []) lines.push(`   - ${link.name}: ${link.url}`);
    if (step.code) lines.push("", ...step.code.split("\n").map(line => `     ${line}`));
    lines.push("");
  });
  return lines.join("\r\n");
}
