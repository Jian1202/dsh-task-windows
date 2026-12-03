import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { BrowserContext, Page } from '../../apps/web/node_modules/playwright/index.d.ts'
import { expect, it, onTestFinished } from 'vitest'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { launchWebScaffold, readPersistedEvents, seedSession, watchConsole, type WebScaffold } from '../../apps/web/tests/scaffold.ts'
import { writeComposerDraft } from '../../apps/web/tests/support.ts'

const requireWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { chromium, _electron }: typeof import('../../apps/web/node_modules/playwright/index.d.ts') = requireWeb('playwright')
const wait = { timeout: 30_000 }
const current = 'dsh.sessions.current'

function composer(page: Page) {
  return page.locator('[data-composer-input][contenteditable="true"]').first()
}

function selected(page: Page) {
  return page.evaluate(key => {
    const id = new URLSearchParams(location.hash.slice(1)).get('taskWindow')
    return JSON.parse(localStorage.getItem(id === null ? key : `${key}.${id}`) ?? '{}').sessionId
  }, current)
}

async function expectDraft(page: Page, id: string, draft: string) {
  await expect.poll(() => selected(page), wait).toBe(id)
  await composer(page).waitFor(wait)
  await expect.poll(() => composer(page).textContent(), wait).toBe(draft)
}

async function createSession(
  host: WebScaffold,
  target: { workspaceId: string; blankWindowId?: string },
  page?: Page,
): Promise<string> {
  const request = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: randomUUID(),
      method: 'session/create',
      payload: { args: { request: target } },
    }),
  }
  const reply = page === undefined
    ? await (await host.hostFetch('api/session/create', request)).json()
    : await page.evaluate(async init => {
      const response = await fetch(new URL('api/session/create', document.baseURI), init)
      return response.json()
    }, request)
  const { result } = reply
  expect(result.ok, JSON.stringify(result.error)).toBe(true)
  return result.value.sessionId
}

async function waitStream(gate: Promise<void>, signal: AbortSignal | undefined) {
  if (signal === undefined) return gate
  signal.throwIfAborted()
  let abort!: () => void
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    await Promise.race([gate, cancelled])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

async function* modelStream(label: string, gate: Promise<void>, signal: AbortSignal | undefined): AsyncIterable<StreamChunk> {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text: label }
  await waitStream(gate, signal)
  yield { type: 'text-delta', index: 0, text: ' 已完成' }
  yield { type: 'block-end', index: 0, block: { type: 'text', text: label + ' 已完成' } }
  yield { type: 'usage', usage: { inputTokens: 20, outputTokens: 8 } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

async function makeContext() {
  if (process.env.DSH_WINDOW_ELECTRON !== undefined) {
    const app = await _electron.launch({
      executablePath: process.env.DSH_WINDOW_ELECTRON,
      args: [fileURLToPath(new URL('./hosted-electron.cjs', import.meta.url))],
    })
    onTestFinished(() => app.close())
    const context = app.context()
    context.newPage = async () => {
      const opened = app.waitForEvent('window')
      await app.evaluate(async ({ BrowserWindow }) => {
        const window = new BrowserWindow({ width: 1400, height: 900, webPreferences: { sandbox: true } })
        await window.loadURL('data:text/html;charset=utf-8,DSH')
      })
      return opened
    }
    return context
  }
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  return browser.newContext({ locale: 'en-US', viewport: { width: 1500, height: 950 } })
}

async function installStartupProbe(context: BrowserContext, baseUrl: string) {
  // 为实验窗口指定首个会话，后续导航和刷新使用 DSH 的窗口选择存储。
  await context.addInitScript(({ key, origin, pathname }) => {
    if (window.top !== window || location.origin !== origin || location.pathname !== pathname) return
    const intent = new URLSearchParams(window.location.hash.slice(1))
    const isolatedId = intent.get('fixture-task-window')
    const windowId = intent.get('taskWindow')
    if (isolatedId === null || windowId === null) return
    localStorage.setItem(`${key}.${windowId}`, JSON.stringify({ sessionId: isolatedId }))
    intent.delete('fixture-task-window')
    history.replaceState(null, '', `${location.pathname}${location.search}#${intent}`)
  }, { key: current, origin: new URL(baseUrl).origin, pathname: new URL(baseUrl).pathname })
}

async function openPopup(source: Page, id: string, windowId: string) {
  await source.evaluate(({ targetId, windowId }) => {
    const url = new URL(location.href)
    url.hash = new URLSearchParams({ 'fixture-task-window': targetId, taskWindow: windowId }).toString()
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '实验：新建任务窗口'
    Object.assign(button.style, { position: 'fixed', bottom: '0', right: '0', zIndex: '2147483647' })
    button.addEventListener('click', () => {
      window.open(url, '_blank', 'popup,noopener,width=1000,height=750')
      button.remove()
    }, { once: true })
    document.body.append(button)
  }, { targetId: id, windowId })
  const [popup] = await Promise.all([
    source.context().waitForEvent('page', wait),
    source.getByRole('button', { name: '实验：新建任务窗口', exact: true }).click(),
  ])
  return popup
}

it('复现普通同源页面恢复同一会话和草稿', async () => {
  const host = await launchWebScaffold({})
  onTestFinished(() => host.close())
  const workspace = await host.ctx.workspaceRegistry.create(host.workspaceCwd)
  const id = await createSession(host, { workspaceId: workspace.id })
  const context = await makeContext()
  const first = await context.newPage()
  await first.goto(host.authenticatedUrl)
  await expectDraft(first, id, '')
  await writeComposerDraft(first, composer(first), 'A 的第一份草稿')

  const second = await context.newPage()
  await second.goto(first.url())
  await expectDraft(second, id, 'A 的第一份草稿')
  await writeComposerDraft(second, composer(second), 'B 覆盖后的草稿')

  await first.reload()
  await expectDraft(first, id, 'B 覆盖后的草稿')
  expect(workspace.sessionIds).toEqual([id])
}, 120_000)

it('验证两个弹出页分别刷新，主窗新会话避开弹出页草稿', async () => {
  const host = await launchWebScaffold({ publicMount: { prefix: '/dsh-window-probe/' } })
  onTestFinished(() => host.close())
  const workspace = await host.ctx.workspaceRegistry.create(host.workspaceCwd)
  const history = await readFile(new URL('../../snapshots/web/navigation-panes/session.v3.jsonl', import.meta.url), 'utf8')
  const mainId = await seedSession(host, history, 'window-probe-main')
  await workspace.attachSession(mainId)

  const context = await makeContext()
  await installStartupProbe(context, host.baseUrl)
  const main = await context.newPage()
  await main.addInitScript(({ key, sessionId }) => {
    if (sessionStorage.getItem('fixture-main-started') !== null) return
    localStorage.setItem(key, JSON.stringify({ sessionId }))
    sessionStorage.setItem('fixture-main-started', '1')
  }, { key: current, sessionId: mainId })
  await main.goto(host.authenticatedUrl)
  await expectDraft(main, mainId, '')

  const firstWindow = randomUUID()
  const firstId = await createSession(host, { workspaceId: workspace.id, blankWindowId: firstWindow }, main)
  const first = await openPopup(main, firstId, firstWindow)
  const firstLog = watchConsole(first)
  await expectDraft(first, firstId, '')
  await writeComposerDraft(first, composer(first), 'B 独立任务草稿')
  await expectDraft(main, mainId, '')

  expect(workspace.sessionIds).toContain(firstId)
  const reply = main.waitForResponse('**/api/session/create', wait)
  const newSession = main.getByRole('button', { name: 'New session', exact: true }).filter({ hasText: 'New Session' })
  await newSession.click()
  const creation = await (await reply).json()
  expect(creation.result.ok).toBe(true)
  const newMainId = creation.result.value.sessionId
  expect(newMainId).not.toBe(firstId)
  await expectDraft(main, newMainId, '')
  await expectDraft(first, firstId, 'B 独立任务草稿')

  const secondWindow = randomUUID()
  const secondId = await createSession(host, { workspaceId: workspace.id, blankWindowId: secondWindow }, main)
  expect(secondId).not.toBe(firstId)
  const second = await openPopup(main, secondId, secondWindow)
  const secondLog = watchConsole(second)
  await expectDraft(second, secondId, '')
  await writeComposerDraft(second, composer(second), 'C 独立任务草稿')
  expect(new URL(second.url()).pathname).toBe('/dsh-window-probe/')
  expect(new URL(second.url()).search).toBe('')
  expect(new URL(second.url()).hash).toBe(`#taskWindow=${secondWindow}`)
  expect(await second.evaluate(() => window.opener === null)).toBe(true)

  await Promise.all([first.reload(), second.reload()])
  await expectDraft(first, firstId, 'B 独立任务草稿')
  await expectDraft(second, secondId, 'C 独立任务草稿')

  // 控制两个模型输出的结束时机，观察同一 Host 上的并发、停止和持久记录。
  const firstGate = Promise.withResolvers<void>()
  const secondGate = Promise.withResolvers<void>()
  const active = new Set<string>()
  const stopFake = host.ctx.on('llm/stream', (request, next) => {
    if (request.sessionId === firstId) {
      active.add(firstId)
      return modelStream('B 输出开始', firstGate.promise, request.signal)
    }
    if (request.sessionId === secondId) {
      active.add(secondId)
      return modelStream('C 输出开始', secondGate.promise, request.signal)
    }
    return next()
  })
  onTestFinished(() => {
    firstGate.resolve()
    secondGate.resolve()
    stopFake()
  })
  await composer(first).press('Enter')
  await composer(second).press('Enter')
  await expect.poll(() => active.size, wait).toBe(2)
  await first.getByText('B 输出开始', { exact: true }).waitFor(wait)
  await second.getByText('C 输出开始', { exact: true }).waitFor(wait)
  await first.getByRole('button', { name: 'Stop generating', exact: true }).click()
  await expect.poll(() => host.ctx.agents.get(SessionId(firstId))?.status, wait).toBe('idle')
  expect(host.ctx.agents.get(SessionId(secondId))?.status).toBe('running')
  await first.close()
  secondGate.resolve()
  await second.getByText('C 输出开始 已完成', { exact: true }).waitFor(wait)
  await expect.poll(() => host.ctx.agents.get(SessionId(secondId))?.status, wait).toBe('idle')
  const [firstEvents, secondEvents] = await Promise.all(
    [firstId, secondId].map(id => readPersistedEvents(host, SessionId(id))),
  )
  expect(firstEvents.filter(event => event.type === 'turn/end').map(event => event.data.reason.kind)).toEqual(['aborted'])
  expect(secondEvents.filter(event => event.type === 'turn/end').map(event => event.data.reason.kind)).toEqual(['completed'])
  await writeComposerDraft(second, composer(second), '关闭 B 以后继续编辑 C')
  await second.reload()
  await expectDraft(second, secondId, '关闭 B 以后继续编辑 C')
  expect(firstLog.pageErrors).toEqual([])
  expect(secondLog.pageErrors).toEqual([])
}, 120_000)
