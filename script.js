const terminal = document.querySelector("#terminal");
const form = document.querySelector("#commandForm");
const input = document.querySelector("#commandInput");
const promptLabel = document.querySelector("#prompt");
const cursorMeasure = document.querySelector("#cursorMeasure");
const blockCursor = document.querySelector("#blockCursor");
const glitchLayer = document.querySelector("#glitchLayer");

let audioContext;
let keySounds;
let pulseFrame;

const state = {
  host: "localhost",
  cwd: "~",
  history: [],
  historyIndex: 0,
  knownHosts: new Set(["localhost"]),
  discovered: new Set(),
  busy: false,
};

const servers = {
  localhost: {
    user: "guest",
    motd: "Sesión local abierta. Hay trazas antiguas en /notes.",
    dirs: {
      "~": ["readme.txt", "notes", "bin"],
      "~/notes": ["primer_contacto.log", "objetivo.txt"],
      "~/bin": ["scan", "connect"],
    },
    files: {
      "~/readme.txt": [
        "PHOSPHOR-80 // interfaz de recuperación",
        "Comandos: help, ls, cd, cat, scan, connect, clear, whoami. Usa cd .. para subir.",
        "Empieza con: cat notes/primer_contacto.log",
      ],
      "~/notes/primer_contacto.log": [
        "[23:18] Portadora detectada en nodo BBS-17.",
        "[23:19] El handshake devolvió una frase: 'mira bajo /vault'.",
        "[23:20] Host añadido al mapa: bbs-17",
      ],
      "~/notes/objetivo.txt": [
        "Encuentra el origen de la señal HALCYON.",
        "No borres nada. Mira, conecta, lee, recuerda.",
      ],
    },
    links: ["bbs-17"],
  },
  "bbs-17": {
    user: "dialup",
    motd: "Conexión ruidosa establecida. El servidor responde como si llevara años esperando.",
    dirs: {
      "~": ["welcome.msg", "vault", "users"],
      "~/vault": ["manifest.enc", "halcyon.key"],
      "~/users": ["sysop.profile"],
    },
    files: {
      "~/welcome.msg": [
        "BBS-17 // nodo abandonado",
        "Los tablones públicos están vacíos. El vault no.",
      ],
      "~/vault/manifest.enc": [
        "Bloque cifrado parcialmente legible:",
        "HALCYON no es un archivo. Es una ruta.",
        "Siguiente salto visible: archive-echo",
      ],
      "~/vault/halcyon.key": [
        "KEY FRAGMENT 1/3: CROWN-SIGNAL",
        "El fragmento queda memorizado en sesión.",
      ],
      "~/users/sysop.profile": [
        "sysop: Mara V.",
        "último acceso: hace 11 años",
        "nota: 'si alguien llama desde fósforo verde, déjale pasar'.",
      ],
    },
    links: ["archive-echo"],
  },
  "archive-echo": {
    user: "visitor",
    motd: "Archivo espejo montado. La latencia parece demasiado regular para una máquina muerta.",
    dirs: {
      "~": ["index.txt", "blackbox"],
      "~/blackbox": ["voiceprint.dat", "fragment_2.txt"],
    },
    files: {
      "~/index.txt": [
        "ARCHIVE-ECHO // espejo de incidentes",
        "Una caja negra conserva algo parecido a una voz.",
      ],
      "~/blackbox/voiceprint.dat": [
        "Forma de onda reconstruida:",
        "'Si lees esto, ya estás dentro del mapa.'",
      ],
      "~/blackbox/fragment_2.txt": [
        "KEY FRAGMENT 2/3: GHOST-LINE",
        "Fin de la demo inicial. Queda sitio para más servidores.",
      ],
    },
    links: [],
  },
};

function currentServer() {
  return servers[state.host];
}

function normalizePath(rawPath = "") {
  if (!rawPath || rawPath === ".") return state.cwd;
  let path = rawPath.startsWith("~")
    ? rawPath
    : rawPath.startsWith("/")
      ? `~${rawPath}`
      : `${state.cwd}/${rawPath}`;
  const parts = [];

  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > 1) parts.pop();
      continue;
    }
    parts.push(part);
  }

  return parts.join("/").replace(/^~?/, "~");
}

function writeLine(text = "", type = "") {
  const line = document.createElement("p");
  line.className = `line ${type}`.trim();
  line.textContent = text;
  terminal.appendChild(line);
  terminal.scrollTop = terminal.scrollHeight;
  return line;
}

function writeBlock(lines, type = "") {
  lines.forEach((line) => writeLine(line, type));
}

function updatePrompt() {
  const server = currentServer();
  promptLabel.textContent = `${server.user}@${state.host}:${state.cwd}$`;
}

function createToneDataUrl(frequency, duration, volume) {
  const sampleRate = 8000;
  const samples = Math.floor(sampleRate * duration);
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);

  function writeText(offset, text) {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  }

  writeText(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  writeText(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, samples * 2, true);

  for (let i = 0; i < samples; i += 1) {
    const fade = 1 - i / samples;
    const wave = Math.sign(Math.sin((2 * Math.PI * frequency * i) / sampleRate));
    view.setInt16(44 + i * 2, wave * 32767 * volume * fade, true);
  }

  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return `data:audio/wav;base64,${btoa(binary)}`;
}

function playFallbackKeySound(key) {
  keySounds ||= {
    key: new Audio(createToneDataUrl(245, 0.035, 0.22)),
    enter: new Audio(createToneDataUrl(105, 0.08, 0.28)),
  };

  const source = key === "Enter" ? keySounds.enter : keySounds.key;
  const sound = source.cloneNode();
  sound.volume = 0.28;
  sound.play().catch(() => {});
}

function playKeySound(key) {
  if (key === "Shift" || key === "Control" || key === "Alt" || key === "Meta") return;

  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) {
    playFallbackKeySound(key);
    return;
  }

  audioContext ||= new AudioContext();
  if (audioContext.state === "suspended") audioContext.resume();

  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;
  const isReturn = key === "Enter";

  oscillator.type = "square";
  oscillator.frequency.setValueAtTime(isReturn ? 105 : 230 + Math.random() * 45, now);
  gain.gain.setValueAtTime(isReturn ? 0.055 : 0.034, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + (isReturn ? 0.085 : 0.045));

  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + (isReturn ? 0.08 : 0.04));
}

function updateBlockCursor() {
  const caretPosition = input.selectionStart ?? input.value.length;
  cursorMeasure.textContent = input.value.slice(0, caretPosition);
  const cursorX = cursorMeasure.offsetWidth - input.scrollLeft;
  blockCursor.style.transform = `translate(${Math.max(0, cursorX)}px, -50%)`;
}

function setBusy(isBusy) {
  state.busy = isBusy;
  input.disabled = isBusy;
  form.classList.toggle("is-busy", isBusy);
  if (!isBusy) input.focus();
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function triggerScreenGlitch(intensity = 1) {
  const screen = document.querySelector(".screen");
  screen.classList.add("signal-glitch");
  setTimeout(() => screen.classList.remove("signal-glitch"), 360);

  const bandCount = Math.max(1, Math.round(1 + intensity + Math.random() * intensity));
  for (let i = 0; i < bandCount; i += 1) {
    const band = document.createElement("span");
    band.className = "glitch-band";
    band.style.top = `${Math.random() * 96}%`;
    band.style.setProperty("--band-height", `${1 + Math.round(Math.random() * 5)}px`);
    band.style.setProperty("--band-start", `${-6 + Math.random() * 4}%`);
    band.style.setProperty("--band-mid", `${-2 + Math.random() * 7}%`);
    band.style.setProperty("--band-end", `${1 + Math.random() * 7}%`);
    glitchLayer.appendChild(band);
    setTimeout(() => band.remove(), 980);
  }

  const blockCount = Math.max(1, Math.floor(intensity));
  for (let i = 0; i < blockCount; i += 1) {
    const block = document.createElement("span");
    block.className = "glitch-block";
    block.style.left = `${Math.random() * 86}%`;
    block.style.top = `${Math.random() * 88}%`;
    block.style.setProperty("--block-width", `${50 + Math.random() * 170}px`);
    block.style.setProperty("--block-height", `${12 + Math.random() * 34}px`);
    glitchLayer.appendChild(block);
    setTimeout(() => block.remove(), 1300);
  }

  if (Math.random() < 0.48 * intensity) {
    const scan = document.createElement("span");
    scan.className = "glitch-scan";
    scan.style.top = `${Math.random() * 86}%`;
    glitchLayer.appendChild(scan);
    setTimeout(() => scan.remove(), 1450);
  }
}

async function commandInterferenceDelay() {
  const duration = 500 + Math.random() * 700;
  const startedAt = Date.now();

  while (Date.now() - startedAt < duration) {
    triggerScreenGlitch(0.85 + Math.random() * 0.75);
    await wait(180 + Math.random() * 220);
  }
}

function clearGlitches() {
  glitchLayer.textContent = "";
  document.querySelector(".screen").classList.remove("signal-glitch");
}

function startCrtPulse() {
  let cycleDuration = 2;
  let targetCycleDuration = 2;
  let nextDriftAt = 0;
  let phase = Math.random() * Math.PI * 2;
  let lastTime;

  const pulse = (time) => {
    if (lastTime === undefined) lastTime = time;
    const deltaSeconds = Math.min(0.05, (time - lastTime) / 1000);
    lastTime = time;

    if (time > nextDriftAt) {
      targetCycleDuration = 1 + Math.random() * 2;
      nextDriftAt = time + 1800 + Math.random() * 2600;
    }

    cycleDuration += (targetCycleDuration - cycleDuration) * 0.012;
    const frequency = 1 / cycleDuration;
    phase += frequency * deltaSeconds * Math.PI * 2;

    const slowWave = Math.sin(phase);
    const warmWave = Math.sin(phase * 0.39 + 1.8);
    const shimmer = Math.sin(phase * 2.15 + 0.4);
    const brightness = 1.18 + slowWave * 0.075 + warmWave * 0.035;
    const glow = 1.6 + slowWave * 0.2 + warmWave * 0.08;
    const phosphorAlpha = 0.965 + slowWave * 0.025 + warmWave * 0.015;
    const phosphorStrong = 1.41 + slowWave * 0.1 + warmWave * 0.04 + shimmer * 0.015;

    document.documentElement.style.setProperty("--crt-brightness", brightness.toFixed(3));
    document.documentElement.style.setProperty("--crt-glow", glow.toFixed(3));
    document.documentElement.style.setProperty("--phosphor-alpha", Math.max(0.76, Math.min(1, phosphorAlpha)).toFixed(3));
    document.documentElement.style.setProperty("--phosphor-strong", Math.max(0.52, Math.min(1.55, phosphorStrong)).toFixed(3));
    pulseFrame = requestAnimationFrame(pulse);
  };

  pulseFrame = requestAnimationFrame(pulse);
}

function renderProgressBar(progress, width = 24) {
  const filled = Math.round(progress * width);
  const cursor = progress >= 1 ? "" : ">";
  const rest = Math.max(0, width - filled - cursor.length);
  return `[${"=".repeat(filled)}${cursor}${".".repeat(rest)}] ${Math.round(progress * 100).toString().padStart(3, " ")}%`;
}

function boot() {
  writeBlock([
    "PHOSPHOR-80 BIOS v1.7",
    "Memoria: 640K OK     Tubo CRT: estable",
    "Cargando interfaz de recuperación...",
    "",
    "Bienvenido. Escribe 'help' para ver comandos.",
  ], "muted");
  updatePrompt();
}

function listDirectory(path = state.cwd) {
  const server = currentServer();
  const normalized = normalizePath(path);
  const entries = server.dirs[normalized];

  if (!entries) {
    writeLine(`ls: no existe el directorio: ${path}`, "danger");
    return;
  }

  writeLine(entries.join("   "));
}

function readFile(path) {
  if (!path) {
    writeLine("cat: indica un archivo", "warning");
    return;
  }

  const server = currentServer();
  const normalized = normalizePath(path);
  const file = server.files[normalized];

  if (!file) {
    writeLine(`cat: archivo no encontrado: ${path}`, "danger");
    return;
  }

  writeBlock(file);

  if (normalized.endsWith("primer_contacto.log")) {
    state.knownHosts.add("bbs-17");
    writeLine("Nuevo host descubierto: bbs-17", "warning");
  }

  if (normalized.endsWith("manifest.enc")) {
    state.knownHosts.add("archive-echo");
    writeLine("Nuevo host descubierto: archive-echo", "warning");
  }
}

function changeDirectory(path = "~") {
  const normalized = normalizePath(path);
  if (!currentServer().dirs[normalized]) {
    writeLine(`cd: no existe el directorio: ${path}`, "danger");
    return;
  }
  state.cwd = normalized;
  updatePrompt();
}

function scan() {
  const links = currentServer().links;
  if (!links.length) {
    writeLine("scan: sin rutas visibles desde este nodo", "warning");
    return;
  }

  links.forEach((host) => state.knownHosts.add(host));
  writeLine("Rutas detectadas:");
  links.forEach((host) => writeLine(`- ${host}`));
}

async function connect(host) {
  if (!host) {
    writeLine("connect: indica un host", "warning");
    return;
  }

  if (!servers[host]) {
    writeLine(`connect: host desconocido: ${host}`, "danger");
    return;
  }

  if (!state.knownHosts.has(host)) {
    writeLine(`connect: ${host} no aparece en el mapa. Prueba con scan o revisa archivos.`, "warning");
    return;
  }

  setBusy(true);
  writeLine(`Conectando a ${host}...`, "muted");
  const phases = [
    "marcando ruta",
    "negociando portadora",
    "sincronizando reloj remoto",
    "montando sesion",
    "abriendo canal",
  ];
  const progressLine = writeLine(`${renderProgressBar(0)} ${phases[0]}`, "muted");
  const startedAt = Date.now();
  const duration = 5000;

  while (Date.now() - startedAt < duration) {
    const elapsed = Date.now() - startedAt;
    const progress = Math.min(1, elapsed / duration);
    const phase = phases[Math.min(phases.length - 1, Math.floor(progress * phases.length))];
    progressLine.textContent = `${renderProgressBar(progress)} ${phase}`;
    terminal.scrollTop = terminal.scrollHeight;
    if (Math.random() < 0.62) triggerScreenGlitch(1.15);
    await wait(170 + Math.random() * 150);
  }

  progressLine.textContent = `${renderProgressBar(1)} enlace estable`;
  state.host = host;
  state.cwd = "~";
  triggerScreenGlitch(2);
  updatePrompt();
  writeLine(currentServer().motd, "warning");
  setBusy(false);
  updateBlockCursor();
}

function help() {
  writeBlock([
    "Comandos disponibles:",
    "  help                 muestra esta ayuda",
    "  ls [ruta]            lista archivos y directorios",
    "  cd [ruta]            cambia de directorio",
    "  cd .. / cd..         sube al directorio anterior",
    "  cat <archivo>        lee un archivo",
    "  scan                 busca rutas desde el servidor actual",
    "  hosts                muestra hosts conocidos",
    "  connect <host>       conecta con otro servidor",
    "  whoami               muestra identidad de sesión",
    "  clear                limpia la pantalla",
  ]);
}

async function runCommand(rawCommand) {
  if (state.busy) return;
  const trimmed = rawCommand.trim();
  if (!trimmed) return;

  writeLine(`${promptLabel.textContent} ${trimmed}`, "command");
  state.history.push(trimmed);
  state.historyIndex = state.history.length;

  const commandLine = trimmed.replace(/^cd\.\.(?=$|\s)/i, "cd ..");
  const [command, ...args] = commandLine.split(/\s+/);
  const rest = args.join(" ");

  setBusy(true);

  try {
    await commandInterferenceDelay();

    switch (command.toLowerCase()) {
      case "help":
        clearGlitches();
        help();
        break;
      case "ls":
        clearGlitches();
        listDirectory(rest || state.cwd);
        break;
      case "cd":
        clearGlitches();
        changeDirectory(rest || "~");
        break;
      case "cat":
        clearGlitches();
        readFile(rest);
        break;
      case "scan":
        clearGlitches();
        scan();
        break;
      case "hosts":
        clearGlitches();
        writeLine([...state.knownHosts].join("   "));
        break;
      case "connect":
        clearGlitches();
        await connect(rest);
        break;
      case "whoami":
        clearGlitches();
        writeLine(`${currentServer().user}@${state.host}`);
        break;
      case "clear":
        clearGlitches();
        terminal.textContent = "";
        break;
      default:
        clearGlitches();
        writeLine(`${command}: comando no reconocido`, "danger");
        writeLine("Escribe 'help' para ver opciones.", "muted");
    }
  } finally {
    setBusy(false);
    updateBlockCursor();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  runCommand(input.value);
  input.value = "";
  updateBlockCursor();
});

input.addEventListener("keydown", (event) => {
  playKeySound(event.key);

  if (event.key === "Enter") {
    event.preventDefault();
    runCommand(input.value);
    input.value = "";
    updateBlockCursor();
    return;
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();
    state.historyIndex = Math.max(0, state.historyIndex - 1);
    input.value = state.history[state.historyIndex] || "";
    requestAnimationFrame(updateBlockCursor);
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    state.historyIndex = Math.min(state.history.length, state.historyIndex + 1);
    input.value = state.history[state.historyIndex] || "";
    requestAnimationFrame(updateBlockCursor);
  }
});

document.addEventListener("click", () => input.focus());
input.addEventListener("input", updateBlockCursor);
input.addEventListener("click", updateBlockCursor);
input.addEventListener("keyup", updateBlockCursor);
input.addEventListener("scroll", updateBlockCursor);

boot();
updateBlockCursor();
startCrtPulse();
