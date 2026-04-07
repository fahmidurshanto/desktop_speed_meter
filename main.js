const { app, Tray, Menu, nativeImage, BrowserWindow, screen } = require('electron');
const si = require('systeminformation');
const fs = require('fs');
const path = require('path');

let tray = null;
let win = null;
let prevRx = 0;
let prevTx = 0;
let lastTime = Date.now();

// Helper: get the bottom-right position above the taskbar/panel
function getPositionAboveTaskbar(windowWidth, windowHeight) {
  const display = screen.getPrimaryDisplay();
  const { workArea } = display; // area excluding taskbar/panel
  // Position at bottom-right corner of work area
  const x = workArea.x + workArea.width - windowWidth - 5;
  const y = workArea.y + workArea.height - windowHeight - 2;
  return { x, y };
}

const htmlPath = path.join(app.getPath('temp'), 'speed-display.html');
const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
      user-select: none;
    }
    body {
      width: 100vw;
      height: 100vh;
      background: #1e1e2e;
      font-family: 'Segoe UI', 'Arial', sans-serif;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      justify-content: center;
      border-radius: 6px;
      border: 1px solid #00ffcc;
      background-color: #2d2d3f;
      -webkit-app-region: drag;
      cursor: grab;
      padding: 4px 6px;
      position: relative;
    }
    body:active {
      cursor: grabbing;
    }
    .speed-item {
      display: flex;
      align-items: center;
      gap: 2px;
      font-size: 10px;
      font-weight: bold;
      line-height: 1.2;
      -webkit-app-region: no-drag;
      white-space: nowrap;
    }
    .upload { color: #ffaa66; }
    .download { color: #66ffaa; }
    .value {
      font-family: monospace;
      min-width: 35px;
      text-align: left;
    }
    .unit {
      font-family: monospace;
      margin-left: 2px;
    }
    .pin-btn {
      position: absolute;
      top: 2px;
      right: 6px;
      font-size: 10px;
      cursor: pointer;
      background: none;
      border: none;
      color: #aaa;
      -webkit-app-region: no-drag;
      z-index: 10;
      padding: 0;
      line-height: 1;
    }
    .pin-btn:hover {
      color: #00ffcc;
    }
  </style>
</head>
<body>
  <button class="pin-btn" id="pinBtn">📌</button>
  <div class="speed-item upload">
    <span>▲</span>
    <span class="value" id="upload">0.0</span>
    <span class="unit">MB/s</span>
  </div>
  <div class="speed-item download">
    <span>▼</span>
    <span class="value" id="download">0.0</span>
    <span class="unit">MB/s</span>
  </div>
  <script>
    const { ipcRenderer } = require('electron');
    ipcRenderer.on('speed', (event, upMB, downMB) => {
      document.getElementById('upload').innerText = upMB;
      document.getElementById('download').innerText = downMB;
    });
    document.getElementById('pinBtn').addEventListener('click', () => {
      ipcRenderer.send('pin-to-taskbar');
    });
  </script>
</body>
</html>`;

async function updateSpeed() {
  if (!win) return;

  try {
    const stats = await si.networkStats();
    let totalRx = 0, totalTx = 0;
    for (const iface of stats) {
      if (iface.iface === 'lo' || iface.iface === 'Loopback') continue;
      totalRx += iface.rx_bytes;
      totalTx += iface.tx_bytes;
    }

    const now = Date.now();
    const deltaSec = (now - lastTime) / 1000;

    if (prevRx !== 0 && deltaSec > 0.1) {
      const rxBytesPerSec = (totalRx - prevRx) / deltaSec;
      const txBytesPerSec = (totalTx - prevTx) / deltaSec;
      const downMBps = Math.max(0, rxBytesPerSec / (1024 * 1024)).toFixed(1);
      const upMBps   = Math.max(0, txBytesPerSec / (1024 * 1024)).toFixed(1);

      tray.setToolTip(`▲ ${upMBps} MB/s\n▼ ${downMBps} MB/s`);
      win.webContents.send('speed', upMBps, downMBps);
    }

    prevRx = totalRx;
    prevTx = totalTx;
    lastTime = now;
  } catch (err) {
    console.error('Speed update error:', err);
  }
}

function createTray() {
  const iconDataURL = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAADCSURBVDhPrZLNDYIwGEY/3YAJuIETuIETuIETuIETuIETuIETuIETuAETMAFuYALqx/daEg0xJvAlL2m/tG/fS0MJwzAMwzAMwzAMwzAM4x9IqYuUOqLwYq21pZQnIUT7vj8FQfCmlIqstVZK+TAMI3zfV1LKZBRFz3men0opb0mStO/7bxgGMs/zP03T/TAMhDFNEyml8jzPq2nafhAE6nmeG0VRZW1G0zQqpdI8zz+Z53l9Xdd/EXVdP7Ms+6Sua+o8z38iDMMwDMMwDMMwDMP4ARhMGDYRtC/tAAAAAElFTkSuQmCC`;
  const icon = nativeImage.createFromDataURL(iconDataURL);
  tray = new Tray(icon);
  tray.setToolTip('Internet Speed Meter');
  const contextMenu = Menu.buildFromTemplate([
    { label: 'Quit', click: () => app.quit() }
  ]);
  tray.setContextMenu(contextMenu);
}

function pinToTaskbar() {
  if (!win) return;
  const bounds = win.getBounds();
  const { x, y } = getPositionAboveTaskbar(bounds.width, bounds.height);
  win.setPosition(x, y);
}

function createFloatingWindow() {
  if (win) return;

  fs.writeFileSync(htmlPath, htmlContent);

  win = new BrowserWindow({
    width: 105,
    height: 44,
    frame: false,
    transparent: false,
    backgroundColor: '#2d2d3f',
    alwaysOnTop: true,
    skipTaskbar: true,
    movable: true,
    resizable: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  win.setVisibleOnAllWorkspaces(true);
  win.loadFile(htmlPath).catch(err => console.error('Failed to load HTML:', err));

  // Initial position above taskbar
  const { x, y } = getPositionAboveTaskbar(105, 44);
  win.setPosition(x, y);

  win.on('closed', () => {
    win = null;
  });
}

app.whenReady().then(() => {
  createTray();
  createFloatingWindow();
  setInterval(updateSpeed, 1000);
  updateSpeed();
});

const { ipcMain } = require('electron');
ipcMain.on('pin-to-taskbar', () => {
  pinToTaskbar();
});

app.on('window-all-closed', (e) => e.preventDefault());
app.on('before-quit', () => {
  if (win) win.destroy();
  if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath);
});