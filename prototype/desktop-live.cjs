const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtempSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { chromium } = require('../../apps/web/node_modules/playwright')

async function main() {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:19222', { timeout: 8000 })
  const context = browser.contexts()[0]
  const mainPage = context.pages().find(page => page.url() === 'dsh-app://app/')
  assert.ok(mainPage, '找不到测试主窗口')
  if (process.argv[2] === 'check' || process.argv[2] === 'check-shell') {
    const shellOnly = process.argv[2] === 'check-shell'
    const peers = context.pages().filter(page => page.url().startsWith('dsh-app://app/#taskWindow='))
    assert.ok(peers.length >= 2, '应用菜单尚未打开两个任务窗口')
    const ids = []
    for (const page of peers) {
      await page.getByRole('tree', { name: '会话', exact: true }).waitFor({ timeout: 15000 })
      const selected = () => page.evaluate(() => {
        const windowId = new URLSearchParams(location.hash.slice(1)).get('taskWindow')
        return JSON.parse(localStorage.getItem('dsh.sessions.current.' + windowId) ?? '{}').sessionId
      })
      const id = await selected()
      if (!shellOnly) assert.ok(id, '任务窗口尚未选中会话')
      const launchUrl = page.url()
      await page.reload()
      await page.getByRole('tree', { name: '会话', exact: true }).waitFor({ timeout: 15000 })
      assert.equal(page.url(), launchUrl)
      assert.equal(await selected(), id)
      ids.push(id)
    }
    if (!shellOnly) assert.equal(new Set(ids).size, ids.length, '任务窗口选中了同一个会话')
    console.log(shellOnly
      ? '真实 DSH Desktop 已从应用菜单打开两个窗口，两个窗口均能刷新并重新显示工作台。'
      : '真实 DSH Desktop 已从应用菜单打开两个窗口，窗口会话各不相同且刷新后保留。')
    return
  }
  const path = mkdtempSync(join(tmpdir(), 'dsh-task-project-'))
  const log = readFileSync(join(__dirname, 'desktop4.stdout.local.log'), 'utf8')
  const match = log.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?[^\s]+)/)
  assert.ok(match, '桌面 Host 尚未写入临时登录地址')
  const login = await fetch(match[1], { redirect: 'manual', signal: AbortSignal.timeout(7000) })
    .catch(() => { throw new Error('桌面 Host 的独立 HTTP 登录在 7 秒内未响应') })
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie, '桌面 Host 没有发出登录 Cookie')
  async function rpc(method, request) {
    const response = await fetch(new URL('/api/' + method, match[1]), {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: { args: { request } } }),
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new Error(method + ' 在 7 秒内未响应') })
    const { result } = await response.json()
    if (!result.ok) throw new Error(method + ' 返回 ' + result.error.code)
    return result.value
  }
  const { workspace } = await rpc('workspace/create', { path })
  const session = await rpc('session/create', { workspaceId: workspace.workspaceId })
  await mainPage.evaluate(sessionId => {
    localStorage.setItem('dsh.sessions.current', JSON.stringify({ sessionId }))
  }, session.sessionId)
  await mainPage.reload()
  await mainPage.getByRole('menuitem', { name: '应用', exact: true }).waitFor({ timeout: 15000 })
  console.log('真实 DSH Desktop 已准备临时工作区和会话。')
}

main().then(() => process.exit(0), (error) => {
  console.error(error.message)
  process.exit(1)
})
