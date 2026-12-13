import assert from 'node:assert/strict'
import { access, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { workspacePage } from './browser-nav.mjs'

const candidates = [
  process.env.CHROME_PATH,
  process.env.EDGE_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean)

let executablePath
for (const candidate of candidates) {
  try { await access(candidate); executablePath = candidate; break } catch { /* next */ }
}
assert.ok(executablePath, '找不到 Chrome/Edge，请设置 CHROME_PATH 或 EDGE_PATH。')

const reviewDir = join(process.cwd(), 'output', 'workbench-review')
await mkdir(reviewDir, { recursive: true })

const browser = await chromium.launch({ executablePath, headless: true })
let app
const errors = []

async function assertNoOverflow(page, label) {
  const size = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }))
  assert.ok(size.content <= size.width, `${label} 横向溢出：${size.content} > ${size.width}`)
}

try {
  app = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  const home = app.resolvedUrls.local[0]

  // 1. Desktop workbench pages & motion checks
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' })
  const page = await desktop.newPage()
  page.on('pageerror', error => errors.push(`desktop: ${error.message}`))
  await page.goto(home)
  await page.getByRole('heading', { name: '前世档案馆' }).waitFor()

  const dashAnims = await page.evaluate(() => ({
    desk: getComputedStyle(document.querySelector('.library-desk')).animationName,
    detail: getComputedStyle(document.querySelector('.library-detail-content')).animationName,
  }))
  assert.ok(dashAnims.desk.includes('wb-page-in'), `expected wb-page-in on desk, got ${dashAnims.desk}`)
  assert.ok(dashAnims.detail.includes('wb-detail-in'), `expected wb-detail-in on detail, got ${dashAnims.detail}`)

  await page.waitForTimeout(350)
  await assertNoOverflow(page, 'dashboard-desktop')
  await page.screenshot({ path: join(reviewDir, 'dashboard-desktop.png') })

  // CreateProduct
  await page.getByRole('button', { name: '新建产品' }).click()
  await page.getByRole('heading', { name: '新建产品' }).waitFor()
  const createAnim = await page.locator('.dashboard').evaluate(el => getComputedStyle(el).animationName)
  assert.ok(createAnim.includes('wb-page-in'), `expected wb-page-in on create, got ${createAnim}`)
  await page.waitForTimeout(350)
  await assertNoOverflow(page, 'create-desktop')
  await page.screenshot({ path: join(reviewDir, 'create-desktop.png') })
  assert.equal(await page.getByRole('button', { name: '生成并填充产品' }).isDisabled(), true)
  await page.getByRole('button', { name: '东方茶道人格测评' }).click()
  assert.equal(await page.getByRole('button', { name: '生成并填充产品' }).isDisabled(), false)

  // ThemeCenter
  await workspacePage(page, '视觉主题')
  await page.locator('.library-option .theme-thumbnail iframe').first().waitFor()
  await page.frameLocator('iframe[title="可交互产品预览"]').locator('body[data-visual-style]').waitFor()
  await page.waitForTimeout(450)
  await assertNoOverflow(page, 'theme-center-desktop')
  await page.screenshot({ path: join(reviewDir, 'theme-center-desktop.png') })

  // QA Laboratory
  await workspacePage(page, 'QA 实验室')
  await page.getByRole('heading', { name: 'QA 实验室' }).waitFor()
  const qaAnim = await page.locator('.ops-main').evaluate(el => getComputedStyle(el).animationName)
  assert.ok(qaAnim.includes('wb-page-in'), `expected wb-page-in on ops-main, got ${qaAnim}`)
  await page.getByRole('button', { name: '运行 QA', exact: true }).first().click()
  await page.locator('.ops-check').first().waitFor()
  assert.equal(await page.locator('.ops-alert[data-tone="success"]').count(), 1)
  assert.equal(await page.locator('.ops-status-pill[data-tone="passed"]').count(), 1)
  await page.waitForTimeout(400)
  await assertNoOverflow(page, 'qa-desktop')
  await page.screenshot({ path: join(reviewDir, 'qa-desktop.png') })

  // ProductEditor
  await workspacePage(page, '工作台')
  await page.getByRole('button', { name: '编辑 前世档案馆', exact: true }).click()
  const previewFrame = page.frameLocator('iframe[title="可交互产品预览"]')
  await previewFrame.getByRole('heading', { name: '前世档案馆' }).waitFor()
  const panelAnim = await page.locator('.editor-panels > *').first().evaluate(el => getComputedStyle(el).animationName)
  assert.ok(panelAnim.includes('wb-panel-in'), `expected wb-panel-in, got ${panelAnim}`)
  await page.waitForTimeout(400)
  await assertNoOverflow(page, 'editor-desktop')
  await page.screenshot({ path: join(reviewDir, 'editor-desktop.png') })

  await page.close()
  await desktop.close()

  // 2. Mobile workbench checks
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' })
  const mPage = await mobile.newPage()
  mPage.on('pageerror', error => errors.push(`mobile: ${error.message}`))
  await mPage.goto(home)
  await mPage.getByRole('button', { name: '前世档案馆' }).first().waitFor()
  await mPage.waitForTimeout(350)
  await assertNoOverflow(mPage, 'dashboard-mobile')
  await mPage.screenshot({ path: join(reviewDir, 'dashboard-mobile.png'), fullPage: true })
  await mPage.close()
  await mobile.close()

  // 3. Reduced motion compliance
  const reduced = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const rPage = await reduced.newPage()
  rPage.on('pageerror', error => errors.push(`reduced: ${error.message}`))
  await rPage.goto(home)
  await rPage.getByRole('heading', { name: '前世档案馆' }).waitFor()
  const reducedDurs = await rPage.evaluate(() => ({
    desk: getComputedStyle(document.querySelector('.library-desk')).animationDuration,
    detail: getComputedStyle(document.querySelector('.library-detail-content')).animationDuration,
  }))
  assert.equal(reducedDurs.desk, '0s')
  assert.equal(reducedDurs.detail, '0s')
  await rPage.close()
  await reduced.close()

  assert.deepEqual(errors, [])
  console.log(`工作台 UI 与动效浏览器检查通过！截图目录：${reviewDir}`)
} finally {
  if (app) await new Promise(resolve => app.httpServer.close(resolve))
  await browser.close()
}
