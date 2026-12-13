import assert from 'node:assert/strict'
import { access, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'
import { workspacePage } from './browser-nav.mjs'
import { assertThemeStyle } from './theme-style-assertions.mjs'

const candidates = [process.env.CHROME_PATH, process.env.EDGE_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean)
let executablePath
for (const candidate of candidates) {
  try { await access(candidate); executablePath = candidate; break } catch {}
}
assert.ok(executablePath, '找不到 Chrome/Edge，请设置 CHROME_PATH 或 EDGE_PATH。')

const browser = await chromium.launch({ executablePath, headless: true })
const fixtures = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
let app
const reviewDir = process.env.FACTORY_THEME_REVIEW || join(process.cwd(), 'output', 'theme-review')
await mkdir(reviewDir, { recursive: true })
const errors = []
const externalRequests = []
async function loadThumbnails(page, selector) {
  const frames = page.locator(selector)
  const count = await frames.count()
  assert.ok(count > 0, `没有找到缩略 iframe：${selector}`)
  for (let index = 0; index < count; index += 1) {
    const element = frames.nth(index)
    await element.scrollIntoViewIfNeeded()
    const handle = await element.elementHandle()
    const frame = await handle?.contentFrame()
    assert.ok(frame, `缩略 iframe 未创建：${selector} #${index}`)
    await frame.waitForSelector('body[data-visual-style]')
  }
  await frames.first().scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(250)
}
const styleIds = ['archive', 'editorial', 'illustrated', 'modern', 'kinfolk', 'pixel', 'tarot', 'dopamine', 'botanical', 'cyber', 'tabletop', 'codex']

try {
  const { themes } = await fixtures.ssrLoadModule('/src/data/themes/index.ts')
  const themeIndex = await readFile(new URL('../src/core/runtime/themes/index.ts', import.meta.url), 'utf8')
  assert.equal(themes.length, styleIds.length, '必须有十二套内置主题')
  for (const styleId of styleIds) {
    const source = await readFile(new URL(`../src/core/runtime/themes/${styleId}.css`, import.meta.url), 'utf8')
    assertThemeStyle(styleId, source)
    assert.match(themeIndex, new RegExp(`import ${styleId} from './${styleId}\\.css\\?raw'`))
  }
  const { migrateQuiz } = await fixtures.ssrLoadModule('/src/core/project.ts')
  const { sampleProduct } = await fixtures.ssrLoadModule('/src/data/demo/index.ts')
  const { lanternProduct } = await fixtures.ssrLoadModule('/src/data/templates/story.ts')
  const { budgetProduct } = await fixtures.ssrLoadModule('/src/data/templates/utility.ts')
  const { buildProductHtml } = await fixtures.ssrLoadModule('/src/core/export.ts')
  const samples = {
    quiz: migrateQuiz(sampleProduct()),
    story: lanternProduct(),
    utility: budgetProduct(),
  }
  const stateCommands = {
    quiz: [['intro', 'mpf:reset', '.screen-intro'], ['start', 'mpf:content', '.screen-start'],
      ['question', 'mpf:choice', '.screen-question'], ['result', 'mpf:result', '.screen-result']],
    story: [['intro', 'mpf:reset', '.screen-intro'], ['content', 'mpf:content', '.screen-story'],
      ['choice', 'mpf:choice', '.story-choices'], ['result', 'mpf:result', '.screen-result']],
    utility: [['input', 'mpf:reset', '.utility-form'], ['result', 'mpf:result', '.utility-outcome[data-state=ready]']],
  }
  const detailed = process.env.FACTORY_THEME_FULL === '1'

  for (const [device, viewport] of Object.entries({
    phone: { width: 360, height: 800 },
    desktop: { width: 1280, height: 900 },
  })) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' })
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (/^https?:/i.test(request.url())) externalRequests.push(request.url()) })

    for (const theme of themes) {
      for (const [engineId, product] of Object.entries(samples)) {
        await page.setContent('<style>html,body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe id="stage"></iframe>')
        const html = buildProductHtml({ ...product, theme: structuredClone(theme) })
        await page.locator('#stage').evaluate((frame, source) => { frame.srcdoc = source }, html)
        const frame = page.frames().find(item => item !== page.mainFrame())
        assert.ok(frame, `${theme.id}/${engineId}/${device} 没有播放器 iframe`)
        await frame.waitForSelector(`body[data-visual-style="${theme.styleId}"]`)
        const signature = await frame.evaluate(() => getComputedStyle(document.body).getPropertyValue('--visual-signature').trim().replaceAll('"', ''))
        assert.equal(signature, theme.styleId, `${theme.id}/${engineId}/${device} 未加载对应母版 CSS`)
        const states = detailed || ['archive', 'dopamine', 'cyber'].includes(theme.id)
          ? stateCommands[engineId] : [stateCommands[engineId][0]]

        for (const [stage, command, selector] of states) {
          await page.evaluate(value => document.querySelector('#stage').contentWindow.postMessage(value, '*'), command)
          await frame.waitForSelector(selector)
          await frame.evaluate(async () => {
            await document.fonts.ready
            await Promise.all([...document.images].map(image => image.complete
              ? Promise.resolve() : new Promise(resolve => { image.onload = image.onerror = resolve })))
          })
          const size = await frame.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }))
          assert.ok(size.content <= size.viewport,
            `${theme.id}/${engineId}/${device}/${stage} 横向溢出：${size.content}>${size.viewport}`)
          const documentHeight = await frame.evaluate(() =>
            Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))
          await frame.evaluate(() => window.scrollTo(0, 0))
          await page.locator('#stage').evaluate((iframe, height) => { iframe.style.height = `${height}px` }, documentHeight)
          await page.screenshot({
            path: join(reviewDir, `${theme.id}-${engineId}-${device}-${stage}.png`),
            animations: 'disabled',
            fullPage: true,
          })
        }
      }
    }
    await page.close()
  }

  app = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  const home = app.resolvedUrls.local[0]
  const workbench = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  workbench.on('pageerror', error => errors.push(error.message))
  await workbench.goto(home)
  await workspacePage(workbench, '视觉主题')
  await workbench.locator('.library-option .theme-thumbnail iframe').first().waitFor()
  assert.equal(await workbench.locator('.library-option').count(), 12)
  assert.equal(await workbench.locator('.library-option .theme-thumbnail iframe').count(), 12)
  assert.equal(await workbench.locator('.library-swatches').count(), 0)
  await loadThumbnails(workbench, '.library-option .theme-thumbnail iframe')
  await workbench.locator('.library-option').nth(1).focus()
  await workbench.keyboard.press('Enter')
  const previewFrame = workbench.frameLocator('iframe[title="可交互产品预览"]')
  await previewFrame.locator('body[data-visual-style="editorial"]').waitFor()
  assert.equal(await workbench.locator('.library-option[aria-pressed=true]').count(), 1)
  for (let index = 0; index < 3; index += 1) {
    await workbench.keyboard.press('Tab')
    assert.equal(await workbench.evaluate(() => Boolean(document.activeElement?.closest('.theme-thumbnail'))), false,
      '键盘 Tab 不应进入主题缩略 iframe')
  }
  await workbench.screenshot({
    path: join(reviewDir, 'workbench-theme-center.png'),
    fullPage: true,
    animations: 'disabled',
  })

  await workspacePage(workbench, '产品管理')
  await workbench.getByRole('button', { name: '编辑 前世档案馆', exact: true }).click()
  await workbench.getByRole('button', { name: '视觉主题', exact: true }).click()
  await workbench.locator('.preset .theme-thumbnail iframe').first().waitFor()
  assert.ok(await workbench.locator('.preset .theme-thumbnail iframe').count() >= 10)
  assert.equal(await workbench.locator('.preset-colors').count(), 0)
  await loadThumbnails(workbench, '.preset .theme-thumbnail iframe')
  await workbench.screenshot({
    path: join(reviewDir, 'workbench-product-presets.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await workbench.close()

  assert.deepEqual(errors, [])
  assert.deepEqual(externalRequests, [])
  console.log(`主题视觉浏览器回归通过，截图目录：${reviewDir}`)
} finally {
  if (app) await new Promise(resolve => app.httpServer.close(resolve))
  await fixtures.close()
  await browser.close()
}
