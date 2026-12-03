const { app } = require('electron')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const profile = mkdtempSync(join(tmpdir(), 'dsh-window-hosted-'))
app.setPath('userData', profile)
app.commandLine.appendSwitch('lang', 'en-US')
app.on('window-all-closed', () => {})
process.on('exit', () => {
  try {
    rmSync(profile, { recursive: true, force: true })
  } catch (error) {
    console.warn('实验用户目录清理失败', error.message)
  }
})
