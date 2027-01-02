// Facts for the server setup builder. Version numbers say when a setting or rule came and went.

const SERVER_VERSIONS = [
  "26.4.1", "26.4", "26.3", "26.2", "26.1.2", "26.1", "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.3", "1.21.2", "1.21.1", "1.21",
  "1.20.6", "1.20.5", "1.20.4", "1.20.3", "1.20.2", "1.20.1", "1.20", "1.19.4", "1.19.3", "1.19.2", "1.19.1", "1.19", "1.18.2", "1.18.1", "1.18", "1.17.1", "1.17",
  "1.16.5", "1.16.4", "1.16.3", "1.16.2", "1.16.1", "1.15.2", "1.14.4", "1.13.2", "1.12.2", "1.11.2", "1.10.2", "1.9.4", "1.8.9", "1.8.8", "1.7.10"
];

// "missing" lists versions in the range that never got a build
const SERVER_TYPES = {
  vanilla: { name: "Vanilla", about: "The server Mojang makes. No mods or plugins.", missing: ["1.8.8"] },
  paper: { name: "Paper", about: "Runs faster and takes plugins. Players join with the normal game.", missing: ["26.1", "1.21.2", "1.20.3", "1.8.9"] },
  fabric: { name: "Fabric", about: "For Fabric mods and modpacks.", since: "1.14.4" },
  neoforge: { name: "NeoForge", about: "For NeoForge mods, mostly 1.21 and newer.", since: "1.20.2" },
  forge: { name: "Forge", about: "For Forge mods, such as 1.20.1 and 1.12.2 packs.", missing: ["1.21.2", "1.20.5", "1.17"] }
};

// Every setting in server.properties: key, default, since, last version, kind, what it does.
// A kind is flag, text, number, or a list of choices.
const SERVER_PROPERTIES = [
  ["accepts-transfers", "false", "1.20.5", "", "flag", "Lets other servers send their players here."],
  ["allow-flight", "false", "", "", "flag", "Stops the server from kicking players who seem to fly. Many mods need it on."],
  ["allow-nether", "true", "", "1.21.8", "flag", "Lets players go to the Nether."],
  ["allowed-connection-ids", "", "26.4", "", "text", "Accepts only connections with one of these ids. Separate them with commas."],
  ["broadcast-console-to-ops", "true", "1.14", "", "flag", "Shows operators the results of console commands."],
  ["broadcast-rcon-to-ops", "true", "1.14", "", "flag", "Shows operators the results of remote console commands."],
  ["bug-report-link", "", "1.21", "", "text", "Where the Report Bug button in the pause menu leads."],
  ["chat-spam-threshold-seconds", "10", "26.2", "", "number", "How much chat counts as spam. 0 turns the kick off."],
  ["command-spam-threshold-seconds", "10", "26.2", "", "number", "How many commands count as spam. 0 turns the kick off."],
  ["difficulty", "easy", "", "", ["peaceful", "easy", "normal", "hard"], "How hard mobs hit, and whether hunger hurts."],
  ["enable-code-of-conduct", "false", "1.21.9", "", "flag", "Shows players the rules in the codeofconduct folder before they join."],
  ["enable-command-block", "false", "1.7", "1.21.8", "flag", "Lets command blocks run."],
  ["enable-jmx-monitoring", "false", "1.16", "", "flag", "Shares tick times with Java monitoring tools."],
  ["enable-legacy-status", "true", "26.4", "", "flag", "Answers server list checks from games older than 1.7."],
  ["enable-query", "false", "", "", "flag", "Lets server list websites read details about the server."],
  ["enable-rcon", "false", "", "", "flag", "Turns on the remote console. It isn't encrypted, so never open its port to the internet."],
  ["enable-status", "true", "1.16", "", "flag", "Shows the server as online in the server list."],
  ["enforce-secure-profile", "true", "1.19", "", "flag", "Only lets in players whose chat can be verified by Mojang."],
  ["enforce-whitelist", "false", "1.13", "", "flag", "Kicks players as soon as they come off the whitelist."],
  ["entity-broadcast-range-percentage", "100", "1.16", "", "number", "How far away mobs and items are visible, from 10 to 1000 percent. Lower is faster."],
  ["force-gamemode", "false", "", "", "flag", "Puts players back in the default game mode each time they join."],
  ["function-permission-level", "2", "1.14.4", "", "number", "The permission level of datapack functions, from 1 to 4."],
  ["gamemode", "survival", "", "", ["survival", "creative", "adventure", "spectator"], "The game mode new players start in."],
  ["generate-structures", "true", "", "", "flag", "Creates villages, temples, and other structures in new chunks."],
  ["generator-settings", "", "", "", "text", "Layers for a superflat world, or other world type options."],
  ["hardcore", "false", "", "", "flag", "Players who die can only watch."],
  ["hide-online-players", "false", "1.18", "", "flag", "Hides player names from the server list."],
  ["initial-disabled-packs", "", "1.19.3", "", "text", "Datapacks to leave off in a new world. Separate them with commas."],
  ["initial-enabled-packs", "vanilla", "1.19.3", "", "text", "Datapacks to turn on in a new world. Separate them with commas."],
  ["key-rotation-period-seconds", "60", "26.4", "", "number", "How often the server makes new encryption keys."],
  ["level-name", "world", "", "", "text", "The name of the world folder."],
  ["level-seed", "", "", "", "text", "The seed for a new world. Leave it empty for a random one."],
  ["level-type", "normal", "", "", "text", "The kind of world to generate."],
  ["log-ips", "true", "1.20.2", "", "flag", "Writes players' IP addresses to the log."],
  ["management-server-enabled", "false", "1.21.9", "", "flag", "Turns on the management service that control apps connect to."],
  ["management-server-host", "localhost", "1.21.9", "", "text", "The address the management service listens on."],
  ["management-server-port", "0", "1.21.9", "", "number", "The port for the management service. 0 picks a free one."],
  ["max-build-height", "256", "", "1.16.5", "number", "The highest block players can place."],
  ["max-chained-neighbor-updates", "1000000", "1.19", "", "number", "Limits how long one redstone chain reaction can run."],
  ["max-players", "20", "", "", "number", "How many players can be online at once."],
  ["max-tick-time", "60000", "1.8", "", "number", "Stops a frozen server after this many milliseconds. -1 turns it off, which helps some modpacks."],
  ["max-world-size", "29999984", "1.8", "", "number", "The farthest the world border can go, in blocks from the center."],
  ["motd", "A Minecraft Server", "", "", "text", "The message under the name in the server list."],
  ["network-compression-threshold", "256", "1.8", "", "number", "The packet size, in bytes, that gets compressed. -1 turns it off."],
  ["online-mode", "true", "", "", "flag", "Checks that every player owns the game. Turning it off lets anyone join under any name, including yours."],
  ["op-permission-level", "4", "1.7", "", "number", "What operators can do, from 1 to 4. 4 includes stopping the server."],
  ["pause-when-empty-seconds", "60", "1.21.2", "", "number", "Pauses the world after this long with nobody online. 0 never pauses."],
  ["player-idle-timeout", "0", "1.7", "", "number", "Kicks players who stand still for this many minutes. 0 never does."],
  ["prevent-proxy-connections", "false", "1.11", "", "flag", "Blocks some players who join through a VPN or proxy."],
  ["pvp", "true", "", "1.21.8", "flag", "Lets players hurt each other."],
  ["query.port", "25565", "", "", "number", "The port for server list websites."],
  ["rate-limit", "0", "1.16.2", "", "number", "Kicks players who send more packets a second than this. 0 turns it off."],
  ["rcon.password", "", "", "", "text", "The password for the remote console. Type it into the finished file instead of here."],
  ["rcon.port", "25575", "", "", "number", "The port for the remote console."],
  ["region-file-compression", "deflate", "1.20.5", "", ["deflate", "lz4", "none"], "How world files are packed. lz4 is faster and takes more space."],
  ["require-resource-pack", "false", "1.17", "", "flag", "Kicks players who turn down the resource pack."],
  ["resource-pack", "", "1.7", "", "text", "A direct download link to a resource pack .zip."],
  ["resource-pack-prompt", "", "1.17", "", "text", "The message players see when asked to take the resource pack."],
  ["resource-pack-sha1", "", "1.9", "", "text", "The pack's SHA-1 fingerprint, so players don't download it twice."],
  ["server-ip", "", "", "", "text", "Leave this empty unless your host tells you otherwise."],
  ["server-port", "25565", "", "", "number", "The port players connect to."],
  ["simulation-distance", "10", "1.18", "", "number", "How many chunks around each player keep running, from 3 to 32."],
  ["snooper-enabled", "true", "", "1.17.1", "flag", "Sends anonymous data to Mojang."],
  ["spawn-animals", "true", "", "1.21.1", "flag", "Lets animals spawn."],
  ["spawn-monsters", "true", "", "1.21.8", "flag", "Lets monsters spawn."],
  ["spawn-npcs", "true", "", "1.21.1", "flag", "Lets villagers spawn."],
  ["spawn-protection", "16", "", "", "number", "Only operators can build this close to the world spawn. 0 turns it off."],
  ["status-heartbeat-interval", "0", "1.21.9", "", "number", "How often the management service reports that the server is alive, in seconds."],
  ["sync-chunk-writes", "true", "1.16", "", "flag", "Saves chunks the safest way. Turning it off is faster but risks damage in a power cut."],
  ["use-native-transport", "true", "1.8", "", "flag", "Uses faster networking on Linux."],
  ["view-distance", "10", "", "", "number", "How many chunks around each player are sent, from 3 to 32."],
  ["white-list", "false", "", "", "flag", "Only lets in players you have added."]
];

// Game rules are typed in the console. Names changed in 1.21.11.
const SERVER_RULES = {
  keepInventory: ["keep_inventory", ""],
  mobGriefing: ["mob_griefing", ""],
  doInsomnia: ["spawn_phantoms", "1.15"],
  playersSleepingPercentage: ["players_sleeping_percentage", "1.17"],
  doFireTick: ["fire_spread_radius_around_player", ""],
  pvp: ["pvp", "1.21.9"],
  allowEnteringNetherUsingPortals: ["allow_entering_nether_using_portals", "1.21.9"],
  commandBlocksEnabled: ["command_blocks_work", "1.21.9"]
};

const TEXT_COLORS = [
  ["0", "Black", "#000000"], ["1", "Dark blue", "#0000aa"], ["2", "Dark green", "#00aa00"], ["3", "Dark aqua", "#00aaaa"], ["4", "Dark red", "#aa0000"], ["5", "Purple", "#aa00aa"], ["6", "Gold", "#ffaa00"], ["7", "Gray", "#aaaaaa"],
  ["8", "Dark gray", "#555555"], ["9", "Blue", "#5555ff"], ["a", "Green", "#55ff55"], ["b", "Aqua", "#55ffff"], ["c", "Red", "#ff5555"], ["d", "Pink", "#ff55ff"], ["e", "Yellow", "#ffff55"], ["f", "White", "#ffffff"]
];

const SERVER_DEFAULTS = {
  type: "paper", mc: "26.4.1", place: "home", os: "windows", ram: 16, playing: true, memory: 0, mods: 0, tuned: false,
  friends: "internet", players: 10, whitelist: true, port: 25565,
  name: "My Server", line1: "A Minecraft server", line2: "",
  world: "world", seed: "", shape: "normal", structures: true, mode: "survival", difficulty: "normal", hardcore: false, nether: true,
  pvp: true, keep: false, sleep: 100, griefing: true, phantoms: true, fire: true, blocks: false, flight: false,
  view: 10, simulation: 8, spawn: 0, idle: 0, restart: true, backup: true, keepBackups: 7, extra: {}
};

const SERVER_PRESETS = [
  { name: "Friends", about: "Relaxed survival for a few people you know", set: { type: "paper", friends: "internet", whitelist: true, players: 10, mode: "survival", difficulty: "normal", sleep: 1, view: 10, simulation: 8 } },
  { name: "Modpack", about: "A NeoForge or Forge pack with room to run", set: { type: "neoforge", mc: "1.21.1", mods: 200, flight: true, view: 8, simulation: 6, players: 8, difficulty: "normal", extra: { "max-tick-time": "-1" } } },
  { name: "Family", about: "Home network only, easy, nothing lost on death", set: { type: "vanilla", friends: "home", whitelist: false, players: 6, difficulty: "easy", keep: true, pvp: false, griefing: false, fire: false, phantoms: false, sleep: 1 } },
  { name: "Creative building", about: "Flat world, no monsters, no damage", set: { type: "paper", mode: "creative", difficulty: "peaceful", shape: "flat", structures: false, griefing: false, fire: false, blocks: true, flight: true, extra: { "force-gamemode": "true" } } },
  { name: "Hardcore", about: "One life each on hard difficulty", set: { type: "paper", mode: "survival", difficulty: "hard", hardcore: true, keep: false, phantoms: true, sleep: 100 } },
  { name: "Public", about: "Open to anyone, with stricter limits", set: { type: "paper", friends: "public", whitelist: false, players: 40, playing: false, tuned: true, view: 8, simulation: 6, idle: 20, spawn: 16, extra: { "prevent-proxy-connections": "true" } } }
];
