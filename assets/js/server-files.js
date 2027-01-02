// Works out the advice and writes the files for the server setup builder. Nothing here touches the page.

function compareGame(a, b) {
  const [left, right] = [a, b].map(text => String(text).split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((left[i] || 0) !== (right[i] || 0)) return (left[i] || 0) - (right[i] || 0);
  return 0;
}

const from = (mc, version) => !version || compareGame(mc, version) >= 0;
const upTo = (mc, version) => !version || compareGame(mc, version) <= 0;
const clampTo = (value, low, high) => Math.min(high, Math.max(low, value));

function versionsFor(type) {
  const { since, missing = [] } = SERVER_TYPES[type];
  return SERVER_VERSIONS.filter(version => from(version, since) && !missing.includes(version));
}

// "best" is the Java to install, "least" is the oldest that starts, and "most" is the newest that works
function javaNeeds({ type, mc }) {
  if (from(mc, "26.1")) return { best: 25, least: 25 };
  if (from(mc, "1.20.5")) return { best: 21, least: 21 };
  if (type === "paper" && from(mc, "1.20")) return { best: 21, least: 17 };
  if (from(mc, "1.18")) return { best: 17, least: 17 };
  if (from(mc, "1.17")) return { best: 17, least: 16 };
  if (type === "forge") return { best: 8, least: 8, most: 8 };
  if (type === "paper" && from(mc, "1.12")) return { best: 11, least: 8, most: 16 };
  return { best: 8, least: 8 };
}

const isModded = type => ["fabric", "forge", "neoforge"].includes(type);

// Rough needs in GB. Real use depends on the mods and on how far players spread out.
function memoryPlan(setup) {
  const modded = isModded(setup.type);
  const need = (modded ? 3 : 2.5) + (modded ? setup.mods * 0.02 : 0) + setup.players * (modded ? 0.18 : 0.12) + Math.max(0, setup.view - 8) * 0.15;
  const advice = clampTo(Math.ceil(need), modded ? 4 : 3, 16);
  const system = setup.os === "linux" && !setup.playing ? 1 : 3;
  const game = setup.playing ? (modded && setup.mods > 50 ? 8 : 4) : 0;
  const overhead = 1;
  const room = Math.max(1, Math.floor(setup.ram - system - game - overhead));
  const server = setup.memory || Math.min(advice, setup.place === "host" ? advice : room);
  return { advice, system, game, overhead, room, server, free: setup.ram - system - game - overhead - server };
}

// Values for the builder's own choices. The rest of server.properties keeps the game's defaults.
function mainProperties(setup) {
  const { mc } = setup;
  const named = from(mc, "1.14");
  const shape = { normal: "default", flat: "flat", large: "largebiomes", amplified: "amplified" };
  const preset = { normal: "minecraft:normal", flat: "minecraft:flat", large: "minecraft:large_biomes", amplified: "minecraft:amplified" };
  const values = {
    "motd": [setup.line1, setup.line2].filter((line, i) => line || (i === 0 && setup.line2)).join("\n"),
    "server-port": setup.port,
    "max-players": setup.players,
    "white-list": setup.whitelist,
    "enforce-whitelist": setup.whitelist,
    "level-name": setup.world,
    "level-seed": setup.seed,
    "level-type": from(mc, "1.19") ? preset[setup.shape] : shape[setup.shape],
    "generate-structures": setup.structures,
    "gamemode": named ? setup.mode : ["survival", "creative", "adventure", "spectator"].indexOf(setup.mode),
    "difficulty": named ? setup.difficulty : ["peaceful", "easy", "normal", "hard"].indexOf(setup.difficulty),
    "hardcore": setup.hardcore,
    "pvp": setup.pvp,
    "allow-nether": setup.nether,
    "enable-command-block": setup.blocks,
    "allow-flight": setup.flight,
    "view-distance": setup.view,
    "simulation-distance": Math.min(setup.simulation, setup.view),
    "spawn-protection": setup.spawn,
    "player-idle-timeout": setup.idle
  };
  return values;
}

const propertyExists = (key, mc) => {
  const row = SERVER_PROPERTIES.find(([name]) => name === key);
  return !row || (from(mc, row[2]) && upTo(mc, row[3]));
};

function allProperties(setup) {
  const values = { ...mainProperties(setup), ...setup.extra };
  // A rented server's address and port belong to the host
  if (setup.place === "host") {
    delete values["server-port"];
    delete values["server-ip"];
  }
  return Object.fromEntries(Object.entries(values).filter(([key]) => propertyExists(key, setup.mc)).map(([key, value]) => [key, String(value)]));
}

// Java .properties text. Escaping everything outside plain ASCII reads the same in every version.
function propertyText(text, isKey) {
  return text.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\r", "").replace(/^ /, "\\ ").replace(isKey ? /[:= #!]/g : /(?!)/g, "\\$&")
    .replace(/[^\x20-\x7e]/g, char => `\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
}

function propertiesFile(setup) {
  const values = allProperties(setup);
  const note = setup.place === "host" ? "# Keep the server-port and server-ip lines your host already has." : "# The server adds every other setting with its default value on the first start.";
  return ["# Minecraft server properties", `# ${SERVER_TYPES[setup.type].name} ${setup.mc}, made with the GOGLEOX Foundry Server Setup Builder`, note,
    ...Object.keys(values).sort().map(key => `${propertyText(key, true)}=${propertyText(values[key])}`), ""].join("\n");
}

// Reads a server.properties file the way Java does
function readProperties(text) {
  const values = {};
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/^[ \t\f]+/, "");
    if (!line || line[0] === "#" || line[0] === "!") continue;
    while (/(^|[^\\])(\\\\)*\\$/.test(line) && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i].replace(/^[ \t\f]+/, "");
    const [, key, value] = line.match(/^((?:\\.|[^\\:= \t\f])*)[ \t\f]*[:=]?[ \t\f]*(.*)$/) || [];
    if (key === undefined) continue;
    const plain = part => part.replace(/\\(u[\da-fA-F]{4}|.)/g, (all, code) => code.length === 5 ? String.fromCharCode(parseInt(code.slice(1), 16)) : { n: "\n", t: "\t", r: "\r", f: "\f" }[code] || code);
    values[plain(key)] = plain(value);
  }
  return values;
}

// Turns a server.properties file into the builder's settings. Anything else is kept under "extra".
function setupFromProperties(values, setup) {
  const next = { ...setup, extra: {} };
  const flag = value => value.trim().toLowerCase() === "true";
  const number = (value, low, high, old) => /^-?\d+$/.test(value.trim()) ? clampTo(Number(value), low, high) : old;
  const pick = (value, list, old) => list[Number(value)] || (list.includes(value.trim().toLowerCase()) ? value.trim().toLowerCase() : old);
  const read = {
    "motd": value => { [next.line1, next.line2 = ""] = value.split("\n"); },
    "server-port": value => { next.port = number(value, 1, 65535, next.port); },
    "max-players": value => { next.players = number(value, 1, 500, next.players); },
    "white-list": value => { next.whitelist = flag(value); },
    "enforce-whitelist": () => {},
    "level-name": value => { next.world = cleanName(value, "world"); },
    "level-seed": value => { next.seed = value.trim(); },
    "level-type": value => { next.shape = /flat/i.test(value) ? "flat" : /large/i.test(value) ? "large" : /ampl/i.test(value) ? "amplified" : "normal"; },
    "generate-structures": value => { next.structures = flag(value); },
    "gamemode": value => { next.mode = pick(value, ["survival", "creative", "adventure", "spectator"], next.mode); },
    "difficulty": value => { next.difficulty = pick(value, ["peaceful", "easy", "normal", "hard"], next.difficulty); },
    "hardcore": value => { next.hardcore = flag(value); },
    "pvp": value => { next.pvp = flag(value); },
    "allow-nether": value => { next.nether = flag(value); },
    "enable-command-block": value => { next.blocks = flag(value); },
    "allow-flight": value => { next.flight = flag(value); },
    "view-distance": value => { next.view = number(value, 3, 32, next.view); },
    "simulation-distance": value => { next.simulation = number(value, 3, 32, next.simulation); },
    "spawn-protection": value => { next.spawn = number(value, 0, 1000, next.spawn); },
    "player-idle-timeout": value => { next.idle = number(value, 0, 1440, next.idle); }
  };
  for (const [key, value] of Object.entries(values)) {
    const row = SERVER_PROPERTIES.find(([name]) => name === key);
    if (read[key]) read[key](value);
    else if (!row || value !== row[1]) next.extra[key] = value;
  }
  return next;
}

// Names end up in folder names and scripts, so only safe characters are kept
function cleanName(text, fallback) {
  const clean = String(text || "").normalize("NFKD").replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return clean && !/^-/.test(clean) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? clean : fallback;
}

// Commands to type once the server is running

function consoleCommands(setup, names = {}) {
  const { mc } = setup;
  const rule = (name, value, plain = value) => {
    const [next, since] = SERVER_RULES[name];
    return from(mc, since) ? `gamerule ${from(mc, "1.21.11") ? next : name} ${from(mc, "1.21.11") ? plain : value}` : "";
  };
  const lines = [];
  for (const name of names.ops || []) lines.push(`op ${name}`);
  if (setup.whitelist) for (const name of [...(names.ops || []), ...(names.friends || [])]) lines.push(`whitelist add ${name}`);
  if (setup.keep) lines.push(rule("keepInventory", true));
  if (setup.sleep !== 100) lines.push(rule("playersSleepingPercentage", setup.sleep));
  if (!setup.griefing) lines.push(rule("mobGriefing", false));
  if (!setup.phantoms) lines.push(rule("doInsomnia", false));
  if (!setup.fire) lines.push(rule("doFireTick", false, 0));
  if (!setup.pvp) lines.push(rule("pvp", false));
  if (!setup.nether) lines.push(rule("allowEnteringNetherUsingPortals", false));
  if (!setup.blocks) lines.push(rule("commandBlocksEnabled", false));
  return [...new Set(lines.filter(Boolean))];
}

// Java options

function needsLogFix({ type, mc }) {
  if (type !== "vanilla") return "";
  if (from(mc, "1.18.1")) return "";
  return from(mc, "1.17") ? "flag" : from(mc, "1.12") ? "log4j2_112-116.xml" : "log4j2_17-111.xml";
}

function javaOptions(setup) {
  const { server } = memoryPlan(setup);
  const java = javaNeeds(setup);
  const options = [setup.tuned ? `-Xms${server}G` : `-Xms${Math.min(server, 2)}G`, `-Xmx${server}G`];
  if (setup.tuned) {
    options.push("-XX:+AlwaysPreTouch", "-XX:+DisableExplicitGC", "-XX:+ParallelRefProcEnabled", "-XX:+PerfDisableSharedMem", "-XX:+UnlockExperimentalVMOptions", "-XX:+UseG1GC", "-XX:G1HeapRegionSize=8M", "-XX:G1HeapWastePercent=5",
      "-XX:G1MaxNewSizePercent=40", "-XX:G1MixedGCCountTarget=4", "-XX:G1MixedGCLiveThresholdPercent=90", "-XX:G1NewSizePercent=30", "-XX:G1RSetUpdatingPauseTimePercent=5", "-XX:G1ReservePercent=20",
      "-XX:InitiatingHeapOccupancyPercent=15", "-XX:MaxGCPauseMillis=200", "-XX:MaxTenuringThreshold=1", "-XX:SurvivorRatio=32");
    if (java.least >= 25) options.push("-XX:+UseCompactObjectHeaders");
  }
  const fix = needsLogFix(setup);
  if (fix) options.push(fix === "flag" ? "-Dlog4j2.formatMsgNoLookups=true" : `-Dlog4j.configurationFile=${fix}`);
  return options;
}

// Forge and NeoForge from 1.17 start from a list of options the installer writes
const usesArgsFile = ({ type, mc }) => type === "neoforge" || (type === "forge" && from(mc, "1.17"));
const ARGS_FOLDER = { neoforge: ["net", "neoforged", "neoforge"], forge: ["net", "minecraftforge", "forge"] };

const JAR_NAMES = {
  vanilla: ["server*.jar", "minecraft_server*.jar"],
  paper: ["paper*.jar"],
  fabric: ["fabric-server-mc*.jar", "fabric-server-launch.jar"],
  forge: ["forge-*.jar"]
};

const jvmFile = setup => ["# Java options for this server. Xmx is the most memory it may use.", ...javaOptions(setup), ""].join("\n");

const javaProblem = ({ best, least, most }) => most === least ? `This server needs Java ${best} exactly.` : most ? `This server needs Java ${least} to ${most}.` : `This server needs Java ${least} or newer.`;

function startBat(setup) {
  const java = javaNeeds(setup);
  const args = usesArgsFile(setup);
  const title = cleanName(setup.name, "Minecraft server");
  const type = SERVER_TYPES[setup.type].name;
  const lines = [
    "@echo off",
    "setlocal",
    `title ${title}`,
    'cd /d "%~dp0"',
    "",
    "rem Check that the right Java is installed",
    "set \"MAJOR=\"",
    `for /f "tokens=2,3" %%u in ('java -version 2^>^&1') do if "%%u"=="version" if not defined MAJOR set "MAJOR=%%~v"`,
    "if not defined MAJOR goto nojava",
    'for /f "tokens=1 delims=.-_+" %%a in ("%MAJOR%") do set "FIRST=%%a"',
    'if "%FIRST%"=="1" for /f "tokens=2 delims=.-_+" %%a in ("%MAJOR%") do set "FIRST=%%a"',
    'set "MAJOR=%FIRST%"',
    `if %MAJOR% LSS ${java.least} goto wrongjava`,
    ...(java.most ? [`if %MAJOR% GTR ${java.most} goto wrongjava`] : []),
    ""
  ];
  const find = args ? [
    ":find",
    'set "ARGS="',
    `for /d %%D in (libraries\\${ARGS_FOLDER[setup.type].join("\\")}\\*) do if exist "%%D\\win_args.txt" set "ARGS=%%D\\win_args.txt"`,
    "if defined ARGS goto ready"
  ] : [
    ":find",
    'set "JAR="',
    ...JAR_NAMES[setup.type].map(name => `for %%J in (${name}) do if exist "%%~J" call :pick "%%~J"`),
    "if defined JAR goto ready"
  ];
  const install = args || setup.type === "forge" ? [
    "",
    `rem First start: run the ${type} installer that is in this folder`,
    "if defined TRIED goto missing",
    'set "TRIED=1"',
    `for %%I in (${setup.type}-*-installer.jar) do set "INSTALLER=%%~I"`,
    "if not defined INSTALLER goto missing",
    `echo Installing ${type}. This takes a few minutes.`,
    'java -jar "%INSTALLER%" --installServer',
    "goto find"
  ] : ["goto missing"];
  const run = args ? "java @user_jvm_args.txt @%ARGS% nogui" : setup.type === "forge" || java.least < 9 ? `java ${javaOptions(setup).join(" ")} -jar "%JAR%" nogui` : 'java @user_jvm_args.txt -jar "%JAR%" nogui';
  lines.push(...find, ...install, "", ":ready",
    ...(setup.backup ? ['if exist "backup.bat" call "backup.bat" auto', ""] : []),
    ":run", run,
    "if %ERRORLEVEL% EQU 0 goto stopped",
    ...(setup.restart ? ["echo.", "echo The server stopped with an error. Restarting in 15 seconds. Press Ctrl+C to cancel.", "timeout /t 15", "goto run"] : ["echo.", "echo The server stopped with an error. Look in the logs and crash-reports folders.", "pause", "exit /b 1"]),
    "",
    ":stopped", "echo.", "echo The server has stopped.", "pause", "exit /b 0",
    "",
    ":nojava", `echo Java isn't installed. Get Java ${java.best} from adoptium.net, then start this again.`, "pause", "exit /b 1",
    "",
    ":wrongjava", `echo You have Java %MAJOR%. ${javaProblem(java)}`, `echo Get Java ${java.best} from adoptium.net, then start this again.`, "pause", "exit /b 1",
    "",
    ":missing", `echo The ${type} ${args || setup.type === "forge" ? "installer" : "server file"} isn't in this folder.`, `echo Download it for Minecraft ${setup.mc} and put it next to start.bat.`, "pause", "exit /b 1", "",
    ...(args ? [] : [":pick", 'set "NAME=%~1"', 'if "%NAME:installer=%"=="%NAME%" set "JAR=%NAME%"', "exit /b 0", ""]));
  return lines.join("\r\n");
}

function startSh(setup) {
  const java = javaNeeds(setup);
  const args = usesArgsFile(setup);
  const type = SERVER_TYPES[setup.type].name;
  const install = args || setup.type === "forge";
  const inline = !args && java.least < 9;
  const run = args ? 'java @user_jvm_args.txt "@$ARGS" nogui' : inline ? `java ${javaOptions(setup).join(" ")} -jar "$JAR" nogui` : 'java @user_jvm_args.txt -jar "$JAR" nogui';
  const find = args
    ? ["find_server() {", '  ARGS=""', `  for file in libraries/${ARGS_FOLDER[setup.type].join("/")}/*/unix_args.txt; do`, '    if [ -f "$file" ]; then ARGS="$file"; fi', "  done", '  [ -n "$ARGS" ]', "}"]
    : ["find_server() {", '  JAR=""', `  for file in ${JAR_NAMES[setup.type].join(" ")}; do`, '    case "$file" in *installer*) continue ;; esac', '    if [ -f "$file" ]; then JAR="$file"; fi', "  done", '  [ -n "$JAR" ]', "}"];
  return [
    "#!/usr/bin/env bash",
    `# Starts ${cleanName(setup.name, "the Minecraft server")}. Add --once to skip the automatic restart.`,
    'cd "$(dirname "$0")" || exit 1',
    "",
    "# Check that the right Java is installed",
    "if ! command -v java >/dev/null 2>&1; then",
    `  echo "Java isn't installed. Get Java ${java.best} from adoptium.net, then start this again."`,
    "  exit 1",
    "fi",
    `MAJOR=$(java -version 2>&1 | sed -n 's/.* version "\\(1\\.\\)\\{0,1\\}\\([0-9]*\\).*/\\2/p' | head -n 1)`,
    `if [ "\${MAJOR:-0}" -lt ${java.least} ]${java.most ? ` || [ "\${MAJOR:-0}" -gt ${java.most} ]` : ""}; then`,
    `  echo "You have Java \${MAJOR:-unknown}. ${javaProblem(java)} Get Java ${java.best} from adoptium.net."`,
    "  exit 1",
    "fi",
    "",
    ...find,
    "",
    ...(install ? [
      "if ! find_server; then",
      `  for file in ${setup.type}-*-installer.jar; do`,
      '    if [ -f "$file" ]; then',
      `      echo "Installing ${type}. This takes a few minutes."`,
      '      java -jar "$file" --installServer',
      "    fi",
      "  done",
      "fi",
      ""
    ] : []),
    "if ! find_server; then",
    `  echo "The ${type} ${install ? "installer" : "server file"} for Minecraft ${setup.mc} isn't in this folder."`,
    "  exit 1",
    "fi",
    "",
    ...(setup.backup ? ["if [ -f backup.sh ]; then bash backup.sh auto; fi", ""] : []),
    "while true; do",
    `  ${run}`,
    "  CODE=$?",
    '  if [ "$CODE" -eq 0 ] || [ "$1" = "--once" ]; then exit "$CODE"; fi',
    ...(setup.restart ? ['  echo "The server stopped with an error. Restarting in 15 seconds. Press Ctrl+C to cancel."', "  sleep 15"] : ['  echo "The server stopped with an error. Look in the logs and crash-reports folders."', '  exit "$CODE"']),
    "done",
    ""
  ].join("\n");
}

// Backups hold every folder whose name starts with the world's name, which covers Paper's separate dimensions

function backupBat(setup) {
  const world = cleanName(setup.world, "world");
  return [
    "@echo off",
    "setlocal enabledelayedexpansion",
    "rem Copies the world into the backups folder. Stop the server before running this by hand.",
    'cd /d "%~dp0"',
    'set "WORLDS="',
    `for %%W in ("${world}" "${world}_nether" "${world}_the_end") do if exist "%%~W\\" set WORLDS=!WORLDS! "%%~W"`,
    "if not defined WORLDS goto none",
    'if not exist "backups" mkdir "backups"',
    `for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set "STAMP=%%T"`,
    "echo Backing up the world.",
    'tar -czf "backups\\backup-%STAMP%.tar.gz" %WORLDS%',
    "if errorlevel 1 goto failed",
    `for /f "skip=${setup.keepBackups} delims=" %%F in ('dir /b /o-n "backups\\backup-*.tar.gz"') do del "backups\\%%F"`,
    "echo Saved backups\\backup-%STAMP%.tar.gz",
    'if not "%~1"=="auto" pause',
    "exit /b 0",
    "",
    ":none",
    "echo There is no world to back up yet.",
    'if not "%~1"=="auto" pause',
    "exit /b 0",
    "",
    ":failed",
    "echo The backup didn't finish. Older backups were kept.",
    "pause",
    "exit /b 1",
    ""
  ].join("\r\n");
}

function backupSh(setup) {
  const world = cleanName(setup.world, "world");
  return [
    "#!/usr/bin/env bash",
    "# Copies the world into the backups folder. Stop the server before running this by hand.",
    'cd "$(dirname "$0")" || exit 1',
    "WORLDS=()",
    `for world in "${world}" "${world}_nether" "${world}_the_end"; do`,
    '  if [ -d "$world" ]; then WORLDS+=("$world"); fi',
    "done",
    'if [ "${#WORLDS[@]}" -eq 0 ]; then',
    '  echo "There is no world to back up yet."',
    "  exit 0",
    "fi",
    "mkdir -p backups",
    'FILE="backups/backup-$(date +%Y-%m-%d_%H-%M-%S).tar.gz"',
    'echo "Backing up the world."',
    'if ! tar -czf "$FILE" "${WORLDS[@]}"; then',
    '  echo "The backup didn\'t finish. Older backups were kept."',
    '  rm -f "$FILE"',
    "  exit 1",
    "fi",
    `ls -1 backups/backup-*.tar.gz | sort -r | tail -n +${setup.keepBackups + 1} | while IFS= read -r old; do rm -f "$old"; done`,
    'echo "Saved $FILE"',
    ""
  ].join("\n");
}

const serviceFile = setup => [
  "[Unit]", `Description=${cleanName(setup.name, "Minecraft server")}`, "After=network-online.target", "Wants=network-online.target", "",
  "[Service]", "User=minecraft", "WorkingDirectory=/opt/minecraft", "ExecStart=/usr/bin/env bash /opt/minecraft/start.sh --once",
  "# Java saves the world and exits with 143 when it is asked to stop", "SuccessExitStatus=143", "TimeoutStopSec=120", `Restart=${setup.restart ? "on-failure" : "no"}`, "RestartSec=15", "",
  "[Install]", "WantedBy=multi-user.target", ""
].join("\n");

// Advice shown next to the settings

function serverAdvice(setup, names = {}) {
  const list = [];
  const add = (level, text) => list.push({ level, text });
  const plan = memoryPlan(setup);
  const own = setup.place !== "host";
  const modded = isModded(setup.type);
  if (setup.extra["online-mode"] === "false") add("stop", "Online mode is off. Anyone can join under any name, including an operator's. Turn it back on unless a proxy handles logins.");
  if (own && plan.free < 0) add("stop", `This computer is about ${Math.ceil(-plan.free)} GB short. Lower the server's memory, or don't play on the same computer.`);
  else if (plan.server < plan.advice - 1) add("check", `${plan.server} GB is tight for this setup. About ${plan.advice} GB would be comfortable.`);
  else if (plan.server > plan.advice + 6) add("check", `${plan.server} GB is more than this setup is likely to need. Too much memory can cause longer pauses.`);
  if (setup.friends !== "home" && !setup.whitelist) add(setup.friends === "public" ? "check" : "stop", setup.friends === "public" ? "Without a whitelist, anyone who finds the address can join. Add protection plugins and keep backups on." : "The whitelist is off. Strangers scan the internet for open servers, so turn it on and add your friends.");
  if (setup.whitelist && !(names.ops || []).length && !(names.friends || []).length) add("check", "The whitelist is on but no names are listed. Nobody can join until you add them, including you.");
  if (setup.view > 12) add("check", `A view distance of ${setup.view} loads ${((setup.view * 2 + 1) ** 2).toLocaleString("en-US")} chunks for each player. 8 to 12 runs better.`);
  if (setup.type === "paper" && setup.mods) add("check", "Paper takes plugins, not Forge or Fabric mods.");
  if (modded && setup.mods && !setup.flight) add("check", "Turn on Allow flight. Jetpacks and some mounts get players kicked without it.");
  if (needsLogFix(setup)) add("check", `Minecraft ${setup.mc} has a serious security hole in its logging. The start file includes Mojang's fix${needsLogFix(setup) === "flag" ? "" : ", and the steps show the extra file it needs"}.`);
  else if (!from(setup.mc, "1.18.1")) add("check", `Minecraft ${setup.mc} was affected by the Log4j security hole. Use the newest ${SERVER_TYPES[setup.type].name} build for it, never an old one.`);
  if (setup.hardcore && setup.difficulty !== "hard") add("check", "Hardcore worlds are always on hard, whatever difficulty you pick.");
  if (setup.type === "neoforge" && compareGame(setup.mc, "1.21") < 0 && setup.mods) add("check", `Most ${setup.mc} packs are for Forge. Check that yours is made for NeoForge.`);
  return list;
}

// A .zip without compression. Scripts are marked as programs for Mac and Linux.

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function makeZip(files, date = new Date()) {
  const text = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts = [];
  const list = [];
  let at = 0;
  for (const file of files) {
    const name = text.encode(file.name);
    const body = typeof file.body === "string" ? text.encode(file.body) : file.body;
    let crc = 0xFFFFFFFF;
    for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xFFFFFFFF) >>> 0;
    const shared = [[20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2], [crc, 4], [body.length, 4], [body.length, 4], [name.length, 2], [0, 2]];
    const pack = fields => {
      const view = new DataView(new ArrayBuffer(fields.reduce((sum, [, size]) => sum + size, 0)));
      let i = 0;
      for (const [value, size] of fields) {
        size === 4 ? view.setUint32(i, value >>> 0, true) : view.setUint16(i, value, true);
        i += size;
      }
      return new Uint8Array(view.buffer);
    };
    const mode = ((0o100000 | (/\.sh$/.test(file.name) ? 0o755 : 0o644)) << 16) >>> 0;
    const head = pack([[0x04034B50, 4], ...shared]);
    list.push(pack([[0x02014B50, 4], [(3 << 8) | 20, 2], ...shared, [0, 2], [0, 2], [0, 2], [mode, 4], [at, 4]]), name);
    parts.push(head, name, body);
    at += head.length + name.length + body.length;
  }
  const size = list.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054B50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...list, new Uint8Array(end.buffer)], { type: "application/zip" });
}
