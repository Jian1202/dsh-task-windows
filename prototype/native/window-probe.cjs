'use strict'

const assert = require('node:assert/strict')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow, Menu, screen } = require('electron')

const runRoot = process.env.DSH_TASK_WINDOW_PROBE_DIR
assert.ok(runRoot, '请通过 run.ps1 启动原生窗口实验')
const resultPath = join(runRoot, 'result.json')
app.name = 'DSH 独立任务窗口实验'
for (const name of ['appData', 'userData', 'sessionData', 'crashDumps']) {
  const path = join(runRoot, name)
  mkdirSync(path, { recursive: true })
  app.setPath(name, path)
}
app.setAppLogsPath(join(runRoot, 'logs'))

const result = {
  electron: process.versions.electron,
  platform: process.platform,
  mainPid: process.pid,
  windows: [],
}
const pageUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  body { font: 16px system-ui; background: #f4f7fb; color: #17304d; margin: 36px; }
  label { display: block; margin-bottom: 12px; }
  textarea { color: inherit; font: inherit; box-sizing: border-box; width: 100%; resize: vertical; padding: 12px; }
</style>
</head>
<body><label for="draft">任务草稿</label><textarea id="draft" rows="6"></textarea></body>
</html>`)
const windows = new Map()

async function openTaskWindow() {
  const number = windows.size + 1
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea
  const windowWidth = Math.min(540, Math.floor(width * 0.45))
  const window = new BrowserWindow({
    title: `任务 ${number} · DSH 原生窗口实验`,
    x: x + 30 + (number - 1) * windowWidth,
    y: y + 60,
    width: windowWidth,
    height: Math.min(420, height - 90),
    show: false,
    skipTaskbar: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  windows.set(number, window)
  window.once('closed', () => windows.delete(number))
  await window.loadURL(pageUrl)
  window.show()
  window.focus()
  assert.equal(window.getParentWindow(), null)
  result.windows.push({
    id: window.id,
    nativeHandle: window.getNativeWindowHandle().toString('hex'),
    bounds: window.getBounds(),
  })
  return window
}

async function focus(window) {
  window.focus()
  for (let attempt = 0; attempt < 30; attempt++) {
    if (BrowserWindow.getFocusedWindow() === window) return
    await delay(40)
  }
  throw new Error(`窗口 ${window.id} 未获得原生焦点`)
}

async function typeDraft(window, text) {
  await focus(window)
  await window.webContents.executeJavaScript("document.getElementById('draft').focus()")
  await window.webContents.insertText(text)
}

function readDraft(window) {
  return window.webContents.executeJavaScript("document.getElementById('draft').value")
}

async function run() {
  const mainWindow = await openTaskWindow()
  await typeDraft(mainWindow, 'A 的草稿')
  let creation
  const menu = Menu.buildFromTemplate([{
    label: '文件',
    submenu: [{
      id: 'new-task-window',
      label: '新建窗口',
      click: () => { creation = openTaskWindow() },
    }],
  }])
  Menu.setApplicationMenu(menu)
  menu.getMenuItemById('new-task-window').click()
  const secondWindow = await creation
  assert.ok(secondWindow)
  assert.equal(BrowserWindow.getAllWindows().length, 2)
  assert.notEqual(result.windows[0].nativeHandle, result.windows[1].nativeHandle)
  assert.equal(await readDraft(secondWindow), '')
  await typeDraft(secondWindow, 'B 的草稿')
  assert.equal(await readDraft(mainWindow), 'A 的草稿')
  assert.equal(await readDraft(secondWindow), 'B 的草稿')
  result.independentDrafts = true

  const closed = new Promise(resolve => mainWindow.once('closed', resolve))
  mainWindow.close()
  await closed
  assert.equal(windows.size, 1)
  assert.equal(mainWindow.isDestroyed(), true)
  assert.equal(secondWindow.isDestroyed(), false)
  await typeDraft(secondWindow, '，A 关窗后仍可输入')
  assert.equal(await readDraft(secondWindow), 'B 的草稿，A 关窗后仍可输入')
  result.secondWindowUsableAfterClosingFirst = true
  writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n')
  app.exit(0)
}

app.whenReady().then(run).catch(error => {
  result.error = error.stack ?? String(error)
  writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n')
  app.exit(1)
})
