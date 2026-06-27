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
  host: "mesa-gris",
  cwd: "~",
  history: [],
  historyIndex: 0,
  knownHosts: new Set(["mesa-gris"]),
  discovered: new Set(),
  readRejects: new Set(),
  work: {
    active: false,
    currentIndex: -1,
    processed: 0,
    anomalyTriggered: false,
    residueUnlocked: false,
    trashUnlocked: false,
  },
  busy: false,
};

const servers = {
  "mesa-gris": {
    user: "temp_0427",
    motd: "Sesion remota abierta en modo productividad.",
    dirs: {
      "~": ["readme.txt", "manual", "apps", "queue", "logs", "spool", "trash"],
      "~/manual": ["operador.txt", "reglas_ocr.txt", "productividad.txt"],
      "~/apps": ["work"],
      "~/queue": ["MG-771.batch"],
      "~/logs": ["jornada.log"],
      "~/spool": [".residuo_771"],
      "~/trash": ["MG-768.reject", "MG-769.reject", "MG-770.reject"],
    },
    files: {
      "~/readme.txt": [
        "IberData Compliance Services",
        "Sistema de Normalizacion Documental Remota",
        "Sesion asignada: temp_0427",
        "Lote activo: MG-771",
        "No interprete el contenido. Corrija marcas OCR.",
        "Use 'manual' para consultar reglas y 'work' para abrir la cola.",
      ],
      "~/manual/operador.txt": [
        "OPERADOR TEMPORAL // PERFIL",
        "Usted no investiga documentos.",
        "Usted no conserva contexto entre registros.",
        "Usted normaliza cadenas OCR segun la guia corporativa.",
      ],
      "~/manual/reglas_ocr.txt": [
        "REGLAS OCR",
        "0 puede corregirse como O cuando el campo lo requiera.",
        "1 puede corregirse como L/I cuando el campo lo requiera.",
        "5 puede corregirse como S cuando el campo lo requiera.",
        "8 puede corregirse como B cuando el campo lo requiera.",
        "No use lenguaje natural en campos de correccion.",
        "Toda anomalia humana debe clasificarse como ruido OCR.",
      ],
      "~/manual/productividad.txt": [
        "PRODUCTIVIDAD",
        "La pausa obligatoria se habilita al completar el lote.",
        "Comprender un registro reduce la productividad.",
        "La empatia no es una categoria valida.",
      ],
      "~/apps/work": [
        "Aplicacion de cola OCR.",
        "Ejecute 'work' para abrir la interfaz operativa.",
      ],
      "~/queue/MG-771.batch": [
        "MG-771 // 5 registros pendientes",
        "Estado: asignado a temp_0427",
        "Confidencialidad: no exportar lote",
      ],
      "~/logs/jornada.log": [
        "[08:02] Sesion abierta.",
        "[08:03] Modo productividad activado.",
        "[08:04] Lote MG-771 montado.",
      ],
      "~/spool/.residuo_771": [
        "MG-771 no era un lote.",
        "Era una conversacion troceada.",
        "",
        "Si solo corriges errores, no veras el mensaje.",
        "Si solo obedeces reglas, me borraras.",
        "",
        "Busca los registros rechazados.",
        "Leelos como OCR.",
        "Ordena por hora.",
        "No uses la pantalla principal.",
        "",
        "-- M.",
      ],
      "~/trash/MG-768.reject": ["M1RA"],
      "~/trash/MG-769.reject": ["D3BAJ0"],
      "~/trash/MG-770.reject": ["D3L PR0MPT"],
    },
    links: [],
  },
  "bajo-senal": {
    user: "relay",
    motd: "Canal bajo senal abierto. Nadie deberia haber podido seguir este rastro.",
    dirs: {
      "~": ["entrada.txt"],
    },
    files: {
      "~/entrada.txt": [
        "Has mirado donde no habia pantalla.",
        "Eso significa que todavia sabes leer.",
        "Fin de la demo de primer contacto.",
      ],
    },
    links: [],
  },
};

const ocrRecords = [
  { raw: "PAG0 RECIBID0", expected: "PAGO RECIBIDO", confidence: 88 },
  { raw: "A1BARAN 442", expected: "ALBARAN 442", confidence: 76 },
  { raw: "C0NTRAT0 ANEX0", expected: "CONTRATO ANEXO", confidence: 71 },
  { raw: "FACTURA 8L0QUEADA", expected: "FACTURA BLOQUEADA", confidence: 69 },
  { raw: "N0 50Y UN ERR0R", expected: "NO SOY UN ERROR", confidence: 12, anomaly: true },
];

const productivityLines = [
  "Comprender un registro reduce la productividad.",
  "La empatia no es una categoria valida.",
  "El contenido emocional no mejora la calidad del dato.",
  "Su pausa no esta disponible hasta completar el lote.",
];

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
    "Adaptador remoto detectado.",
    "Canal corporativo: estable",
    "Latencia: 184 ms",
    "Teclado: OK",
    "",
    " __  __ _____ ____    _       ____ ____  ___ ____",
    "|  \\/  | ____/ ___|  / \\     / ___|  _ \\|_ _/ ___|",
    "| |\\/| |  _| \\___ \\ / _ \\   | |  _| |_) || |\\___ \\",
    "| |  | | |___ ___) / ___ \\  | |_| |  _ < | | ___) |",
    "|_|  |_|_____|____/_/   \\_\\  \\____|_| \\_\\___|____/",
    "",
    "SISTEMA DE NORMALIZACION DOCUMENTAL REMOTA",
    "IberData Compliance Services // build 4.12.09",
    "",
    "Buenos dias, temp_0427.",
    "",
    "Su sesion ha sido abierta en modo productividad.",
    "Recuerde:",
    "",
    "* No interprete el contenido.",
    "* No contacte con origen.",
    "* No conserve copias locales.",
    "* No use lenguaje natural en campos de correccion.",
    "* Toda anomalia humana debe clasificarse como ruido OCR.",
    "",
    "Objetivo del turno:",
    "Procesar 5 registros del lote MG-771 antes de iniciar el descanso obligatorio.",
    "",
    "Escriba 'help' para ver comandos.",
    "Escriba 'manual' para consultar las reglas.",
    "Escriba 'work' para comenzar.",
  ], "muted");
  updatePrompt();
}

function visibleEntries(path, entries) {
  if (state.host !== "mesa-gris") return entries;
  if (path === "~/spool" && !state.work.residueUnlocked) {
    return entries.filter((entry) => entry !== ".residuo_771");
  }
  return entries;
}

function listDirectory(path = state.cwd) {
  const server = currentServer();
  const normalized = normalizePath(path);
  const entries = server.dirs[normalized];

  if (!entries) {
    writeLine(`ls: no existe el directorio: ${path}`, "danger");
    return;
  }

  const shown = visibleEntries(normalized, entries);
  writeLine(shown.length ? shown.join("   ") : "(vacio)", shown.length ? "" : "muted");
}

function unlockTrashFromResidue() {
  if (state.work.trashUnlocked) return;
  state.work.trashUnlocked = true;
  writeLine("Objetivo actualizado: revisar registros rechazados.", "warning");
}

function revealBajoSenalIfReady() {
  if (state.knownHosts.has("bajo-senal")) return;
  const required = ["MG-768.reject", "MG-769.reject", "MG-770.reject"];
  if (!required.every((name) => state.readRejects.has(name))) return;

  writeLine("relay: bajo-senal", "muted");
  state.knownHosts.add("bajo-senal");
  writeLine("Nuevo host descubierto: bajo-senal", "warning");
}

function readFile(path) {
  if (!path) {
    writeLine("cat: indica un archivo", "warning");
    return;
  }

  const server = currentServer();
  const normalized = normalizePath(path);

  if (state.host === "mesa-gris" && normalized === "~/spool/.residuo_771" && !state.work.residueUnlocked) {
    writeLine(`cat: archivo no encontrado: ${path}`, "danger");
    return;
  }

  if (state.host === "mesa-gris" && normalized.startsWith("~/trash/") && !state.work.trashUnlocked) {
    writeBlock([
      "RECHAZO ARCHIVADO",
      "Contenido no disponible antes de cierre de lote.",
      "Clasificacion: RUIDO OCR",
    ], "muted");
    return;
  }

  const file = server.files[normalized];

  if (!file) {
    writeLine(`cat: archivo no encontrado: ${path}`, "danger");
    return;
  }

  writeBlock(file);

  if (state.host === "mesa-gris" && normalized === "~/spool/.residuo_771") {
    unlockTrashFromResidue();
  }

  if (state.host === "mesa-gris" && normalized.startsWith("~/trash/") && state.work.trashUnlocked) {
    state.readRejects.add(normalized.split("/").pop());
    revealBajoSenalIfReady();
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
    "  manual               muestra reglas OCR",
    "  work                 abre la cola OCR",
    "  next                 muestra el siguiente registro pendiente",
    "  correct <texto>      corrige el registro actual",
    "  reject               rechaza el registro actual como ilegible",
    "  flag                 marca el registro actual como anomalia",
    "  status               muestra progreso de turno",
    "  ls [ruta]            lista archivos y directorios",
    "  cd [ruta]            cambia de directorio",
    "  cd .. / cd..         sube al directorio anterior",
    "  cat <archivo>        lee un archivo",
    "  scan                 busca rutas desde el servidor actual",
    "  hosts                muestra hosts conocidos",
    "  connect <host>       conecta con otro servidor",
    "  whoami               muestra identidad de sesion",
    "  clear                limpia la pantalla",
  ]);
}

function manual() {
  writeBlock([
    "MANUAL OCR // IberData Compliance Services",
    "",
    "1. Corrija simbolos OCR sin interpretar contenido.",
    "2. No contacte con origen ni busque contexto externo.",
    "3. No conserve copias locales del lote.",
    "4. No use lenguaje natural en campos de correccion.",
    "5. Toda anomalia humana debe clasificarse como ruido OCR.",
    "",
    "Equivalencias frecuentes: 0/O, 1/L/I, 3/E, 5/S, 8/B.",
    "Comandos operativos: work, next, correct <texto>, reject, flag, status.",
  ]);
}

function work() {
  state.work.active = true;
  writeBlock([
    "+----------------------------------------------+",
    "| MESA GRIS // COLA OCR                        |",
    "+----------------------------------------------+",
    "| Lote: MG-771                                 |",
    "| Estado: esperando operador                   |",
    `| Registros pendientes: ${Math.max(0, ocrRecords.length - state.work.processed).toString().padEnd(23, " ")}|`,
    "+----------------------------------------------+",
    "| Comandos: next / correct <texto> / reject    |",
    "+----------------------------------------------+",
  ], "muted");
}

function currentRecord() {
  return ocrRecords[state.work.currentIndex];
}

function nextRecord() {
  if (!state.work.active) {
    writeLine("Cola OCR cerrada. Escriba 'work' para comenzar.", "warning");
    return;
  }

  if (state.work.currentIndex >= 0 && state.work.currentIndex >= state.work.processed) {
    writeLine("Registro actual pendiente de resolucion.", "warning");
    return;
  }

  const nextIndex = state.work.currentIndex + 1;
  if (nextIndex >= ocrRecords.length) {
    writeLine("No quedan registros nuevos en MG-771.", "muted");
    status();
    return;
  }

  state.work.currentIndex = nextIndex;
  renderRecord(ocrRecords[nextIndex], nextIndex);
}

function renderRecord(record, index) {
  writeBlock([
    "+----------------------------------------------+",
    "| MESA GRIS // COLA OCR                        |",
    "+----------------------------------------------+",
    "| Lote: MG-771                                 |",
    `| Registro: ${(index + 1).toString().padStart(2, "0")}/05                              |`,
    `| Confianza OCR: ${record.confidence.toString().padStart(2, " ")}%                           |`,
    "+----------------------------------------------+",
    "| TEXTO ESCANEADO:                             |",
    "|                                              |",
    `|   ${record.raw.padEnd(41, " ")}|`,
    "|                                              |",
    "+----------------------------------------------+",
    "| Accion esperada: correct <texto> / reject    |",
    "+----------------------------------------------+",
  ], "muted");
}

function randomProductivityLine() {
  return productivityLines[Math.floor(Math.random() * productivityLines.length)];
}

function acceptCurrentRecord(action = "Registro aceptado.") {
  state.work.processed = Math.max(state.work.processed, state.work.currentIndex + 1);
  writeLine(action);
  writeLine(`Productividad: ${state.work.processed}/5`, "warning");
  writeLine(randomProductivityLine(), "muted");
}

async function triggerAnomalyContact(mode) {
  if (state.work.anomalyTriggered) {
    writeLine("El registro permanece bloqueado en spool.", "warning");
    return;
  }

  state.work.anomalyTriggered = true;
  state.work.residueUnlocked = true;

  if (mode === "reject") {
    writeBlock([
      "Registro rechazado.",
      "Clasificacion automatica: RUIDO.",
      "Eliminando...",
      "",
      "[ERROR] No se puede eliminar MG-771/05",
    ], "danger");
    triggerScreenGlitch(2.8);
    await wait(900);
    writeBlock([
      "todavia estoy aqui",
      "pero queda menos",
      "",
      "lee el residuo",
    ], "warning");
  } else {
    writeBlock([
      "Correccion rechazada.",
      "Motivo: contenido humano no permitido en lote OCR.",
      "Clasificacion automatica: RUIDO.",
      "Eliminando registro...",
      "",
      "[ERROR] No se puede eliminar MG-771/05",
      "[ERROR] Bloqueo externo en spool",
      "[ERROR] Canal de entrada no registrado",
    ], "danger");
    for (let i = 0; i < 5; i += 1) {
      triggerScreenGlitch(3.6);
      await wait(220);
    }
    writeBlock([
      "temp_0427",
      "no cierres la cola",
      "",
      "si me marcas como ruido",
      "me borran otra vez",
      "",
      "lee lo que queda",
      "no lo que dicen que soy",
    ], "warning");
  }

  writeLine("Nuevo archivo detectado: ~/spool/.residuo_771", "warning");
}

async function correctRecord(text) {
  if (!state.work.active) {
    writeLine("Cola OCR cerrada. Escriba 'work' para comenzar.", "warning");
    return;
  }

  const record = currentRecord();
  if (!record) {
    writeLine("No hay registro cargado. Escriba 'next'.", "warning");
    return;
  }

  if (!text) {
    writeLine("correct: indique el texto normalizado", "warning");
    return;
  }

  if (record.anomaly) {
    await triggerAnomalyContact("correct");
    return;
  }

  if (text.trim().toUpperCase() !== record.expected) {
    writeLine("Correccion no aceptada. Revise equivalencias OCR.", "danger");
    writeLine("No interprete. Normalice.", "muted");
    return;
  }

  acceptCurrentRecord("Registro aceptado.");
}

async function rejectRecord() {
  if (!state.work.active) {
    writeLine("Cola OCR cerrada. Escriba 'work' para comenzar.", "warning");
    return;
  }

  const record = currentRecord();
  if (!record) {
    writeLine("No hay registro cargado. Escriba 'next'.", "warning");
    return;
  }

  if (record.anomaly) {
    await triggerAnomalyContact("reject");
    return;
  }

  acceptCurrentRecord("Registro rechazado como ilegible.");
}

async function flagRecord() {
  const record = currentRecord();
  if (!state.work.active || !record) {
    writeLine("No hay registro cargado para marcar.", "warning");
    return;
  }

  if (record.anomaly) {
    await triggerAnomalyContact("flag");
    return;
  }

  writeLine("Marca ignorada. El lote no admite anomalias humanas.", "warning");
}

function status() {
  const pending = Math.max(0, ocrRecords.length - state.work.processed);
  writeBlock([
    "ESTADO DE TURNO",
    `Host: ${state.host}`,
    `Operador: ${currentServer().user}`,
    `Cola OCR: ${state.work.active ? "abierta" : "cerrada"}`,
    `Productividad: ${state.work.processed}/5`,
    `Registros pendientes: ${pending}`,
    `Residuo spool: ${state.work.residueUnlocked ? "detectado" : "no detectado"}`,
    `Trash util: ${state.work.trashUnlocked ? "desbloqueado" : "bloqueado"}`,
  ], "muted");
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
      case "manual":
        clearGlitches();
        manual();
        break;
      case "work":
        clearGlitches();
        work();
        break;
      case "next":
        clearGlitches();
        nextRecord();
        break;
      case "correct":
        clearGlitches();
        await correctRecord(rest);
        break;
      case "reject":
        clearGlitches();
        await rejectRecord();
        break;
      case "flag":
        clearGlitches();
        await flagRecord();
        break;
      case "status":
        clearGlitches();
        status();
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
