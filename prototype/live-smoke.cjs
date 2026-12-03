const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require('../../apps/web/node_modules/playwright')

async function main() {
  const log = readFileSync(join(__dirname, 'live-host.local.log'), 'utf8')
  const launchUrl = [...log.matchAll(/^dsh web: (http:\/\/127\.0\.0\.1:\d{1,5}\/\?token=[A-Za-z0-9_-]+)\r?$/gm)].at(-1)?.[1]
  assert.ok(launchUrl, '尚未在 live-host.local.log 找到本地测试 Host 的启动地址')
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ locale: 'en-US' })
    const primary = await context.newPage()
    await primary.goto(launchUrl).catch(() => { throw new Error('测试 Host 登录失败') })
    assert.ok(new URL(primary.url()).search === '', '测试 Host 登录后仍带查询参数')
    const first = await context.newPage()
    const second = await context.newPage()
    await Promise.all([first, second].map(async (page) => {
      const url = new URL(primary.url())
      url.hash = 'taskWindow=' + require('node:crypto').randomUUID()
      const list = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/list')
      await page.goto(url.href)
      assert.equal((await list).ok(), true)
      await page.locator('#root').waitFor()
    }))
    console.log('真实 DSH 启动器已登录，两个同源页面均获取了会话列表。')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
