const { app, Tray, Menu, nativeImage, BrowserWindow, screen, ipcMain } = require('electron');
const si = require('systeminformation');
const fs = require('fs');
const path = require('path');

let tray = null;
let win = null;
let prevRx = 0, prevTx = 0, lastTime = Date.now();

const htmlPath = path.join(app.getPath('temp'), 'speed-display.html');
const posPath = path.join(app.getPath('userData'), 'pos.json');

function getSavedPosition() {
  try {
    if (fs.existsSync(posPath)) {
      return JSON.parse(fs.readFileSync(posPath, 'utf8'));
    }
  } catch (e) {}
  return getPositionOnTaskbar();
}

function savePosition(x, y) {
  try {
    fs.writeFileSync(posPath, JSON.stringify({ x, y }));
  } catch (e) {}
}

function getPositionOnTaskbar() {
  const { bounds } = screen.getPrimaryDisplay();
  // Width: 90, Height: 38
  // Adjust '80' to move it left or right relative to the clock
  const x = bounds.width - 90 - 80; 
  const y = bounds.height - 38 - 4; 
  return { x, y };
}

const htmlContent = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
    * { margin: 0; padding: 0; box-sizing: border-box; user-select: none; }
    body {
      width: 100vw; height: 100vh;
      background-color: rgba(45, 45, 63, 0.9);
      font-family: 'Segoe UI', sans-serif;
      display: flex; flex-direction: column;
      align-items: flex-start; justify-content: center;
      border-radius: 6px; border: 1px solid rgba(0, 255, 204, 0.4);
      padding: 4px; overflow: hidden;
      -webkit-app-region: drag;
      cursor: move;
    }
    .speed-item { display: flex; align-items: center; gap: 2px; font-size: 10px; font-weight: bold; color: white; pointer-events: none; }
    .upload { color: #ffaa66; } .download { color: #66ffaa; }
    .value { font-family: monospace; min-width: 35px; }
  </style></head><body>
  <div class="speed-item download"><span>▼</span><span class="value" id="dV">0.0</span><span>KB/s</span></div>
  <div class="speed-item upload"><span>▲</span><span class="value" id="uV">0.0</span><span>KB/s</span></div>
  <script>
    const { ipcRenderer } = require('electron');
    ipcRenderer.on('speed', (e, dv, uv) => {
      document.getElementById('dV').innerText = dv; 
      document.getElementById('uV').innerText = uv;
    });
  </script></body></html>`;

function createWin() {
  fs.writeFileSync(htmlPath, htmlContent);
  
  win = new BrowserWindow({
    width: 90,
    height: 38,
    frame: false,
    transparent: true,
    alwaysOnTop: true, // Initial set
    skipTaskbar: false, 
    resizable: false,
    movable: true,
    focusable: true,
    type: 'toolbar',
    webPreferences: { nodeIntegration: true, contextIsolation: false }
  });

  win.loadFile(htmlPath);

  // Load saved position or default to taskbar area
  const pos = getSavedPosition();
  win.setPosition(pos.x, pos.y);

  win.on('move', () => {
    const [x, y] = win.getPosition();
    savePosition(x, y);
  });

  // THE ENFORCER: Every 100ms, force the window to the top-most system level.
  // This prevents it from ever staying "under" the taskbar for more than a fraction of a second.
  setInterval(() => {
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
  }, 100);
}

// Speed Update Logic
async function updateSpeed() {
  if (!win || win.isDestroyed()) return;
  try {
    const stats = await si.networkStats();
    let rx = 0, tx = 0;
    stats.forEach(s => { if (s.iface !== 'lo') { rx += s.rx_bytes; tx += s.tx_bytes; } });
    const now = Date.now();
    const delta = (now - lastTime) / 1000;
    if (prevRx !== 0 && delta > 0.1) {
      const dv = (Math.max(0, (rx - prevRx) / delta) / 1024).toFixed(1);
      const uv = (Math.max(0, (tx - prevTx) / delta) / 1024).toFixed(1);
      win.webContents.send('speed', dv, uv);
    }
    prevRx = rx; prevTx = tx; lastTime = now;
  } catch (e) {}
}

app.whenReady().then(() => {
  const icon = nativeImage.createEmpty(); 
  tray = new Tray(icon);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Quit', click: () => app.quit() }]));
  
  createWin();
  setInterval(updateSpeed, 1000);
});

app.on('window-all-closed', (e) => e.preventDefault());
app.on('before-quit', () => { if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath); });