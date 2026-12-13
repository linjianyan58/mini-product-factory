import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { workspacePage } from './browser-nav.mjs'

const scratch = await mkdtemp(join(tmpdir(), 'mini-factory-e2e-'))
const externalOutput = process.env.FACTORY_EXAMPLE
const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean)
const edge = [process.env.EDGE_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/microsoft-edge'].filter(Boolean)

async function browserPath(candidates) {
  for (const candidate of candidates) {
    try { await access(candidate); return candidate } catch { /* check the next installation */ }
  }
}

async function runQuiz(page, choices) {
  await page.getByRole('button', { name: '查看测试说明' }).click()
  await page.getByRole('button', { name: '开始答题' }).click()
  for (const [index, choice] of choices.entries()) {
    const next = page.getByRole('button', { name: index === choices.length - 1 ? '提交并查看结果' : '下一题', exact: true })
    assert.equal(await next.isDisabled(), true)
    await page.getByRole('radio').nth(choice).check()
    if (index === 1) {
      await page.getByRole('button', { name: '上一题' }).click()
      assert.equal(await page.getByRole('radio').nth(choices[0]).isChecked(), true)
      await page.getByRole('button', { name: '下一题', exact: true }).click()
      assert.equal(await page.getByRole('radio').nth(choice).isChecked(), true)
    }
    await next.click()
  }
  await page.getByRole('button', { name: '保存结果图片' }).waitFor()
  return {
    title: await page.getByRole('heading', { level: 1 }).textContent(),
    score: await page.locator('.screen-result .meta').textContent(),
  }
}

async function clickDownload(page, control, file) {
  const [download] = await Promise.all([page.waitForEvent('download'), control.click()])
  await download.saveAs(file)
  return download.suggestedFilename()
}

async function verifyOffline(browser, file, choices, expected, pngName) {
  const context = await browser.newContext({ offline: true, acceptDownloads: true })
  const page = await context.newPage()
  const requests = []
  const errors = []
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()) })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(pathToFileURL(file).href)
  assert.deepEqual(await runQuiz(page, choices), expected)
  const pngPath = join(scratch, pngName)
  assert.match(await clickDownload(page, page.getByRole('button', { name: '保存结果图片' }), pngPath), /\.png$/)
  const png = await readFile(pngPath)
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.equal(png.readUint32BE(16), 1080)
  assert.equal(png.readUint32BE(20), 1440)
  await page.getByRole('button', { name: '重新测试' }).click()
  await page.getByRole('button', { name: '查看测试说明' }).waitFor()
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  await context.close()
}

const executablePath = await browserPath(chrome) || await browserPath(edge)
if (!executablePath) throw new Error('找不到浏览器。请设置 CHROME_PATH 或 EDGE_PATH。')
const browser = await chromium.launch({ executablePath, headless: true })
let server
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  const home = server.resolvedUrls.local[0]
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(home)
  await page.getByRole('heading', { name: '前世档案馆' }).waitFor()
  await page.screenshot({ path: join(scratch, 'desktop-library.png') })
  const search = page.getByRole('searchbox', { name: '搜索产品' })
  await search.fill('不存在的测试')
  await page.getByRole('heading', { name: '没有找到匹配的产品' }).waitFor()
  await page.getByRole('button', { name: '清空搜索' }).click()
  await page.getByRole('button', { name: '编辑 前世档案馆', exact: true }).click()
  const frame = page.frameLocator('iframe[title="可交互产品预览"]')
  await frame.getByRole('heading', { name: '前世档案馆' }).waitFor()
  await frame.locator('.cover').evaluate(cover => cover.decode())
  await page.screenshot({ path: join(scratch, 'desktop-editor.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '视觉主题', exact: true }).click()
  await page.getByRole('button', { name: '杂志编辑设计风' }).click()
  await frame.locator('body[data-button="outline"]').waitFor()
  await page.getByRole('button', { name: '桌面预览' }).click()
  await page.locator('.device-desktop iframe').waitFor()
  assert.equal(await frame.locator('body').evaluate(() => innerWidth), 1024)
  await page.getByRole('button', { name: '手机预览' }).click()
  await page.getByRole('button', { name: '东方复古神秘风' }).click()
  await frame.locator('body[data-button="solid"]').waitFor()
  await page.getByRole('button', { name: '快速看结果' }).click()
  await frame.getByRole('button', { name: '保存结果图片' }).waitFor()
  await page.getByRole('button', { name: '重新开始' }).click()
  const sampleChoices = Array.from({ length: 12 }, (_, index) => index % 4)
  const report = await runQuiz(frame, sampleChoices)
  await page.getByRole('button', { name: '前往导出' }).click()
  await page.getByText('检查通过，可以导出 HTML。').waitFor()
  await page.getByRole('button', { name: '生成随机答案' }).click()
  assert.equal(await page.locator('.ratings li').count(), 8)
  const sample = externalOutput ? resolve(externalOutput) : join(scratch, 'archive.html')
  if (externalOutput) await mkdir(resolve(sample, '..'), { recursive: true })
  assert.equal(await clickDownload(page, page.getByRole('button', { name: '导出 HTML', exact: true }), sample), '前世档案馆.html')
  await verifyOffline(browser, sample, sampleChoices, report, 'archive-chrome.png')
  const edgePath = await browserPath(edge)
  if (edgePath && edgePath !== executablePath) {
    const second = await chromium.launch({ executablePath: edgePath, headless: true })
    try { await verifyOffline(second, sample, sampleChoices, report, 'archive-edge.png') }
    finally { await second.close() }
  }

  const navigate = (name) => page.getByRole('navigation', { name: '产品配置' }).getByRole('button', { name, exact: true }).click()
  const homeButton = page.getByRole('button', { name: /数字产品工厂/ })
  await homeButton.click()
  await page.getByRole('button', { name: '新建产品', exact: true }).click()
  await page.getByRole('button', { name: '新建测试' }).click()
  await navigate('测试与导出')
  assert.equal(await page.getByRole('button', { name: '导出 HTML' }).isDisabled(), true)
  await page.getByRole('button', { name: /请填写产品介绍/ }).click()
  await page.getByLabel('产品名称', { exact: true }).fill('城市漫游测验')
  await page.getByLabel('产品介绍', { exact: true }).fill('用一道题选择你的城市散步路线。')
  await page.locator('#info-cover input[type=file]').setInputFiles('src/data/demo/moon-gate.jpg')
  await page.getByRole('button', { name: '移除产品封面' }).waitFor()
  await page.getByLabel('故事标题', { exact: true }).fill('路线推荐')
  await navigate('评分维度')
  await page.getByRole('button', { name: '新增评分维度' }).click()
  await page.getByLabel('维度名称').fill('步速')
  await navigate('测试题目')
  await page.getByRole('button', { name: '新增题目' }).click()
  await page.getByLabel('题目标题').fill('从哪里出发？')
  await page.getByLabel('选项文字').nth(0).fill('小巷')
  await page.getByLabel('选项文字').nth(1).fill('广场')
  await page.getByLabel('步速', { exact: true }).nth(0).fill('-2.5')
  await page.getByLabel('步速', { exact: true }).nth(1).fill('4.5')
  await page.getByRole('button', { name: '复制题目' }).click()
  await page.getByLabel('题目标题').fill('临时题目')
  const handles = page.locator('.drag-handle')
  await handles.nth(1).dragTo(page.locator('.list-card-head').first())
  assert.match(await page.locator('.list-card-head').first().innerText(), /临时题目/)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '删除题目' }).first().click()
  await navigate('结果类型')
  for (const [name, score, story] of [['小巷访客', '0', '沿着小巷寻找仍在营业的老店。'], ['广场过客', '100', '穿过广场，沿主街走向开放的市场。']]) {
    await page.getByRole('button', { name: '新增结果' }).click()
    await page.getByLabel('结果名称').fill(name)
    await page.getByLabel('副标题', { exact: true }).fill('一条适合你步速的路线')
    await page.getByLabel('路线推荐', { exact: true }).fill(story)
    await page.getByLabel(/步速 · 画像/).fill(score)
    await page.getByLabel(/步速 · 权重/).fill('1.5')
  }
  await navigate('视觉主题')
  await page.getByRole('button', { name: '可爱插画风' }).click()
  await frame.locator('body[data-card="soft"]').waitFor()
  await page.getByRole('status').getByText('仅限当前预览').waitFor()
  await homeButton.click()
  await page.getByRole('button', { name: '编辑 城市漫游测验' }).click()
  assert.equal(await page.getByLabel('产品名称', { exact: true }).inputValue(), '城市漫游测验')
  const customReport = await runQuiz(frame, [1])
  assert.equal(customReport.title, '广场过客')
  await frame.getByRole('heading', { name: '路线推荐' }).waitFor()
  await navigate('测试与导出')
  await page.getByText('检查通过，可以导出 HTML。').waitFor()
  const custom = join(scratch, 'city.html')
  await clickDownload(page, page.getByRole('button', { name: '导出 HTML' }), custom)
  await verifyOffline(browser, custom, [1], customReport, 'city.png')
  const json = join(scratch, 'city.json')
  await clickDownload(page, page.getByRole('button', { name: '备份 JSON' }), json)
  const config = JSON.parse(await readFile(json, 'utf8'))
  assert.equal(config.config.reportLabels.story, '路线推荐')
  assert.equal(config.theme.card, 'soft')
  assert.match(config.info.cover, /^data:image\/jpeg;base64,/)
  assert.deepEqual([config.config.questions.length, config.config.dimensions.length, config.config.results.length], [1,1,2])

  await homeButton.click()
  await workspacePage(page, '产品管理')
  await page.getByRole('button', { name: '城市漫游测验', exact: true }).click()
  await page.getByRole('button', { name: '复制 城市漫游测验', exact: true }).click()
  assert.equal(await page.getByLabel('产品名称', { exact: true }).inputValue(), '城市漫游测验（副本）')
  await homeButton.click()
  await workspacePage(page, '产品管理')
  await page.getByRole('button', { name: '城市漫游测验（副本）', exact: true }).click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '删除 城市漫游测验（副本）', exact: true }).click()
  await page.locator('input[aria-label="导入 JSON"]').setInputFiles(json)
  await page.getByLabel('产品名称', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('故事标题', { exact: true }).inputValue(), '路线推荐')
  await homeButton.click()
  assert.equal(await page.getByRole('button', { name: '编辑 城市漫游测验', exact: true }).count(), 2)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: join(scratch, 'mobile-library.png') })
  await page.getByRole('button', { name: '编辑 前世档案馆', exact: true }).click()
  await frame.getByRole('heading', { name: '前世档案馆' }).waitFor()
  await frame.locator('.cover').evaluate(cover => cover.decode())
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.screenshot({ path: join(scratch, 'mobile-editor.png'), animations: 'disabled' })
  await page.getByRole('link', { name: '查看实时预览' }).click()
  await frame.getByRole('button', { name: '查看测试说明' }).click()
  await frame.getByRole('button', { name: '开始答题' }).waitFor()
  await page.getByRole('button', { name: '重新开始' }).click()
  await frame.getByRole('heading', { name: '前世档案馆' }).waitFor()
  await frame.locator('.cover').evaluate(cover => cover.decode())
  await page.screenshot({ path: join(scratch, 'mobile-preview.png'), animations: 'disabled' })
  assert.deepEqual(errors, [])
  console.log(`工作台、两套配置、JSON 恢复、HTML 双端一致与离线 PNG 通过（${edgePath ? '含 Edge' : '单浏览器'}）。截图与临时文件：${scratch}`)
} finally {
  await browser.close()
  if (server) await new Promise(resolve => server.httpServer.close(resolve))
}
