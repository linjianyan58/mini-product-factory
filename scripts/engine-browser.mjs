import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'
import { workspacePage } from './browser-nav.mjs'

const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const scratch = await mkdtemp(join(tmpdir(), 'mini-factory-engines-'))
const fixtures = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
let app
const browsers = []

async function launch(path) {
  try { await access(path) } catch { return }
  const browser = await chromium.launch({ executablePath: path, headless: true })
  browsers.push(browser)
  return browser
}
function engineCode(html) {
  const end = html.lastIndexOf('</script>')
  const start = html.lastIndexOf('<script>', end)
  assert.ok(start > 0 && end > start, '导出 HTML 缺少引擎脚本')
  return html.slice(start, end)
}
async function importProject(page, project) {
  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  await page.locator('input[aria-label="导入 JSON"]').setInputFiles({
    name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  })
  await page.getByLabel('产品名称', { exact: true }).waitFor()
}
async function publish(page, name, example = false) {
  await page.getByRole('button', { name: '前往导出' }).click()
  const control = page.getByRole('button', { name: '导出 HTML', exact: true })
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === '导出 HTML')
    return button && !button.disabled
  })
  const [download] = await Promise.all([page.waitForEvent('download'), control.click()])
  const path = example && process.env.FACTORY_OUTPUT ? resolve(process.env.FACTORY_OUTPUT, name + '.html') : join(scratch, name + '.html')
  await mkdir(dirname(path), { recursive: true })
  await download.saveAs(path)
  return path
}
async function checkOffline(browser, path, run) {
  const context = await browser.newContext({ offline: true, acceptDownloads: true })
  try {
    const page = await context.newPage()
    const requests = []
    const errors = []
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()) })
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(pathToFileURL(path).href)
    await run(page)
    assert.deepEqual(requests, [])
    assert.deepEqual(errors, [])
  } finally { await context.close() }
}
async function storyRoute(surface, choice, ending) {
  await surface.getByRole('button', { name: '进入剧情' }).click()
  await surface.getByRole('button', { name: '继续剧情' }).click()
  await surface.getByRole('button', { name: new RegExp(choice) }).click()
  await surface.getByRole('heading', { name: ending }).waitFor()
}
async function png(page, label) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()])
  const data = await readFile(await file.path())
  assert.equal(data.subarray(1, 4).toString(), 'PNG')
  assert.equal(data.readUInt32BE(16), 1080)
  assert.equal(data.readUInt32BE(20), 1440)
}

try {
  const main = await launch(chrome) || await launch(edge)
  if (!main) throw new Error('请设置 CHROME_PATH 或 EDGE_PATH。')
  if (edge !== chrome && browsers.length === 1) await launch(edge)
  app = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  const home = app.resolvedUrls.local[0]
  const page = await main.newPage({ viewport: { width: 1440, height: 940 }, acceptDownloads: true })
  await page.goto(home)
  await page.getByRole('heading', { name: '工作台', exact: true }).waitFor()
  await page.getByRole('table', { name: '产品列表' }).waitFor()

  const { lanternProduct } = await fixtures.ssrLoadModule('/src/data/templates/story.ts')
  const story = lanternProduct()
  await importProject(page, story)
  await page.getByRole('button', { name: '剧情流程', exact: true }).click()
  const graph = page.getByRole('region', { name: '剧情画布' })
  await graph.getByRole('button', { name: '适配全部节点' }).click()
  const start = graph.locator('[data-kind=start]')
  const original = await start.evaluate(element => element.style.left)
  const grip = start.locator('.graph-grip')
  const box = await grip.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 45, box.y + 15, { steps: 5 })
  await page.mouse.up()
  assert.notEqual(await start.evaluate(element => element.style.left), original)
  await page.getByRole('button', { name: '连线：后续节点' }).click()
  await graph.getByRole('button', { name: /灯塔的讯号/ }).click()
  assert.equal(await page.getByRole('combobox', { name: '后续节点' }).inputValue(), 'choice')
  await page.screenshot({ path: join(scratch, 'story-graph.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '基础信息', exact: true }).click()
  const player = page.frameLocator('iframe[title="可交互产品预览"]')
  await storyRoute(player, '自行点亮灯塔', '归航的光')
  assert.equal(await player.locator('dd').innerText(), '15')
  await page.getByRole('button', { name: '前往导出' }).click()
  await page.getByRole('button', { name: '模拟剧情路径' }).click()
  await page.getByText('已找到 2 个可达结局。').waitFor()
  const storyFile = await publish(page, story.info.name, true)
  const storyHtml = await readFile(storyFile, 'utf8')
  const storyRuntime = engineCode(storyHtml)
  assert.ok(storyRuntime.includes('story-choices') && !storyRuntime.includes('utility-form') && !storyRuntime.includes('提交并查看结果'))
  for (const browser of browsers) await checkOffline(browser, storyFile, async offline => {
    await storyRoute(offline, '自行点亮灯塔', '归航的光')
    await png(offline, '保存结局图片')
    await offline.getByRole('button', { name: '重新开始' }).click()
    await storyRoute(offline, '向老船工求助', '岸边的约定')
  })

  const { budgetProduct } = await fixtures.ssrLoadModule('/src/data/templates/utility.ts')
  const budget = budgetProduct()
  await importProject(page, budget)
  await page.getByRole('button', { name: '输入字段', exact: true }).click()
  await page.getByLabel('字段说明', { exact: true }).first().fill('含往返交通。')
  await page.getByRole('button', { name: '计算规则', exact: true }).click()
  await page.getByLabel('表达式', { exact: true }).first().waitFor()
  const tool = page.frameLocator('iframe[title="可交互产品预览"]')
  await tool.getByText('含往返交通。', { exact: true }).waitFor()
  const budgetRoute = async (surface) => {
    await surface.getByRole('button', { name: '计算结果', exact: true }).click()
    assert.equal(await surface.locator('.utility-total').innerText(), '550 元')
    await surface.getByRole('spinbutton', { name: /目标预算/ }).fill('1500')
    await surface.getByRole('button', { name: '计算结果', exact: true }).click()
    assert.equal(await surface.locator('.utility-total').innerText(), '-450 元')
    await surface.getByText('超出预算', { exact: true }).waitFor()
    assert.equal(await surface.locator('meter').count(), 1)
  }
  await budgetRoute(tool)
  await page.getByRole('button', { name: '前往导出' }).click()
  await page.getByRole('button', { name: '试算默认配置' }).click()
  await page.getByText('预算余额 · 550 元 · 预算内').waitFor()
  const utilityFile = await publish(page, budget.info.name, true)
  const utilityHtml = await readFile(utilityFile, 'utf8')
  const utilityRuntime = engineCode(utilityHtml)
  assert.ok(utilityRuntime.includes('utility-form') && !utilityRuntime.includes('story-choices') &&
    !utilityRuntime.includes('提交并查看结果') && !utilityRuntime.includes('进入剧情'))
  for (const browser of browsers) await checkOffline(browser, utilityFile, async offline => {
    await budgetRoute(offline)
    await png(offline, '保存结果图片')
  })

  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  await workspacePage(page, '视觉主题')
  await page.getByRole('button', { name: '复古游戏像素风' }).click()
  await page.getByRole('button', { name: '复制', exact: true }).click()
  await page.getByLabel('主题名称', { exact: true }).fill('故事像素主题')
  await page.getByRole('button', { name: '保存主题', exact: true }).click()
  for (const [engine, title] of [['story','雾港最后一盏灯'],['utility','周末旅行预算'],['quiz','前世档案馆']]) {
    await page.getByLabel('预览引擎').selectOption(engine)
    await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading', { name: title }).waitFor()
    await page.frameLocator('iframe[title="可交互产品预览"]').locator('body[data-texture="tiles"]').waitFor()
  }
  await page.getByRole('button', { name: '结果', exact: true }).click()
  await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('button', { name: '保存结果图片' }).waitFor()
  await page.screenshot({ path: join(scratch, 'theme-center.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '设为默认' }).click()
  const [themeDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出主题', exact: true }).click()])
  const themeJson = await readFile(await themeDownload.path())
  assert.equal(JSON.parse(themeJson).name, '故事像素主题')
  await page.locator('input[aria-label="导入主题"]').setInputFiles({ name: 'theme.json', mimeType: 'application/json', buffer: themeJson })
  await page.getByText('主题已导入。').waitFor()
  await workspacePage(page, '产品管理')
  await page.getByRole('button', { name: '新建产品', exact: true }).click()
  await page.getByRole('button', { name: '新建剧情' }).click()
    await page.frameLocator('iframe[title="可交互产品预览"]').locator('body[data-texture="tiles"]').waitFor()

  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  await workspacePage(page, '产品模板')
  await page.getByRole('button', { name: /多结局互动故事/ }).waitFor()
  assert.equal(await page.getByRole('complementary', { name: '模板列表' }).getByRole('button').count(), 13)
  await page.getByLabel('引擎筛选').selectOption('story')
  assert.equal(await page.getByRole('complementary', { name: '模板列表' }).getByRole('button').count(), 3)
  await page.getByRole('button', { name: /分支选择冒险/ }).click()
    await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading', { name: '送往山谷的种子' }).waitFor()
  const [templateDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出模板', exact: true }).click()])
  const templateJson = await readFile(await templateDownload.path())
  await page.getByRole('button', { name: '使用模板创建' }).click()
  assert.equal(await page.getByLabel('产品名称', { exact: true }).inputValue(), '送往山谷的种子')
  await page.getByRole('button', { name: '保存为模板' }).click()
  await page.getByText('已保存到产品模板。').waitFor()
  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  await workspacePage(page, '产品模板')
  await page.getByRole('button', { name: /送往山谷的种子.*互动剧情/ }).click()
  await page.getByRole('button', { name: '编辑模板配置' }).click()
  await page.getByLabel('产品副标题').fill('为模板增加一句说明')
  await page.getByRole('status').getByText('模板已保存').waitFor()
  await page.getByRole('button', { name: '产品模板', exact: true }).click()
  await page.locator('input[aria-label="导入模板"]').setInputFiles({name:'template.json', mimeType:'application/json', buffer:templateJson})
  await page.getByText('模板已导入。').waitFor()
  await page.screenshot({ path: join(scratch, 'template-center.png'), animations: 'disabled' })

  await workspacePage(page, 'AI 配置助手')
  await page.getByLabel('用一句话描述产品').fill('做一个互动剧情冒险，选择影响结局')
  await page.getByRole('button', { name: '生成结构化提示词' }).click()
  assert.match(await page.getByLabel('结构化提示词').inputValue(), /JSON Schema/)
  const incoming = lanternProduct()
  incoming.info.name = 'AI 候选剧情'
  const aiDraft = { engineId: incoming.engineId, themeId: 'pixel', info: incoming.info, config: incoming.config }
  const raw = page.getByLabel('生成的 JSON')
  await raw.fill('{bad JSON}')
  await page.getByRole('button', { name: '校验并预览' }).click()
  await page.getByText(/无法解析 JSON/).waitFor()
  await raw.fill(JSON.stringify({ ...aiDraft, config: { ...aiDraft.config, startId: 'missing' } }))
  await page.getByRole('button', { name: '校验并预览' }).click()
  await page.getByText(/有效的开始节点/).waitFor()
  await raw.fill(JSON.stringify(aiDraft))
  await page.getByRole('button', { name: '校验并预览' }).click()
    await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading', { name: 'AI 候选剧情' }).waitFor()
  await page.getByLabel('写入目标').selectOption({ label: story.info.name })
  await page.getByLabel('基础信息', { exact: true }).uncheck()
  await page.getByLabel('剧情节点和状态变量', { exact: true }).uncheck()
  await page.getByLabel('结局内容', { exact: true }).uncheck()
    await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading', { name: story.info.name }).waitFor()
    await page.frameLocator('iframe[title="可交互产品预览"]').locator('body[data-texture="tiles"]').waitFor()
  await page.screenshot({ path: join(scratch, 'configuration-assistant.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '确认写入现有产品' }).click()
  assert.equal(await page.getByLabel('产品名称', {exact:true}).inputValue(), story.info.name)
    await page.frameLocator('iframe[title="可交互产品预览"]').locator('body[data-texture="tiles"]').waitFor()
  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  assert.equal(await page.getByRole('heading', { name: 'AI 候选剧情' }).count(), 0)

  await workspacePage(page, '设置')
  assert.equal(await page.getByLabel('文字服务商').inputValue(), 'agnes')
  assert.equal(await page.getByLabel('Model', { exact:true }).inputValue(), 'agnes-3.0-flash')
  assert.equal(await page.getByLabel('图片 Model', { exact:true }).inputValue(), 'agnes-image-2.5-flash')
  await page.getByLabel('API Key', { exact:true }).fill('test-agnes-key')
  await page.getByRole('button', { name: '使用 Agnes 文字密钥' }).click()
  assert.equal(await page.getByLabel('图片 API Key', { exact:true }).inputValue(), 'test-agnes-key')
  await page.getByLabel('文字服务商').selectOption('deepseek')
  assert.equal(await page.getByLabel('Model', { exact:true }).inputValue(), 'deepseek-flash')
  assert.equal(await page.getByLabel('API Key', { exact:true }).inputValue(), '')
  await page.getByLabel('文字服务商').selectOption('mimo')
  assert.equal(await page.getByLabel('Model', { exact:true }).inputValue(), 'mimo-v2.6-flash')
  await page.getByLabel('文字服务商').selectOption('agnes')
  assert.equal(await page.getByLabel('API Key', { exact:true }).inputValue(), 'test-agnes-key')
  await page.getByLabel('文字服务商').selectOption('custom')
  const localMockUrl = new URL('mock-api/chat/completions', home).href
  await page.getByLabel('API Endpoint', { exact:true }).fill(localMockUrl)
  await page.getByLabel('API Key', { exact:true }).fill('mock-session-only-key')
  await page.getByLabel('Model', { exact: true }).fill('mock-model')
  await page.route(localMockUrl, async route => {
    const post = route.request()
    assert.equal(post.method(), 'POST')
    assert.equal(post.headers().authorization, 'Bearer mock-session-only-key')
    assert.match(post.postDataJSON().messages[0].content, /JSON Schema/)
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(aiDraft) } }] } })
  })
  await workspacePage(page, 'AI 配置助手')
  await page.getByLabel('用一句话描述产品').fill('做一个互动剧情冒险，选择影响结局')
  await page.getByRole('button', { name: '通过 API 生成' }).click()
    await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading', { name: 'AI 候选剧情' }).waitFor()
  await page.getByRole('button', { name: '确认创建产品' }).click()
  assert.equal(await page.getByLabel('产品名称', {exact:true}).inputValue(), 'AI 候选剧情')
  const aiHtml = await readFile(await publish(page, 'AI 候选剧情'), 'utf8')
  assert.ok(!aiHtml.includes('mock-session-only-key') && !aiHtml.includes('mock-api'))
  await page.reload()
  await workspacePage(page, '设置')
  assert.equal(await page.getByLabel('API Key', { exact:true }).inputValue(), '')

  await workspacePage(page, '产品管理')
  await page.getByRole('button', { name: '新建产品', exact: true }).click()
  await page.getByLabel('用一句话描述产品').fill('做一款让用户探索雾港的互动产品')
  await page.screenshot({ path: join(scratch, 'create-product.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '生成并填充产品' }).click()
  const creationEndpoint = new URL('create-model/chat/completions', home).href
  const coverEndpoint = new URL('cover-model/images/generations', home).href
  const generatedName = '一句话创建的雾港'
  const generatedPrompt = '3:2 横版，雾里蓝灰色灯塔照向海面上的铜色小船，主体居中，不含文字。'
  const creationDraft = { ...aiDraft, info: { ...aiDraft.info, name: generatedName }, coverPrompt: generatedPrompt }
  let completionCalls = 0
  await page.route(creationEndpoint, async route => {
    const body = route.request().postDataJSON()
    assert.equal(body.model, 'mock-create-model')
    assert.equal(route.request().headers().authorization, 'Bearer mock-create-key')
    const prompt = body.messages[0].content
    completionCalls += 1
    if (completionCalls === 1) {
      assert.match(prompt, /"const":"story"/)
      assert.match(prompt, /"const":"utility"/)
    } else {
      assert.match(prompt, /有效的开始节点/)
    }
    const candidate = completionCalls === 1 ? { ...creationDraft, config: { ...creationDraft.config, startId: 'missing' } } : creationDraft
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(candidate) } }] } })
  })
  await page.locator('.creation-brief .model-settings > details > summary').click()
  await page.getByLabel('API Endpoint', { exact: true }).fill(creationEndpoint)
  await page.getByLabel('Model', { exact: true }).fill('mock-create-model')
  await page.getByLabel('API Key', { exact: true }).fill('mock-create-key')
  await page.getByRole('button', { name: '生成并填充产品' }).click()
  try {
    await page.getByLabel('封面图片提示词', { exact: true }).waitFor({timeout: 12000})
  } catch (error) {
    throw new Error(`创建请求数：${completionCalls}；页面反馈：${await page.locator('.creation-brief [role="alert"]').allTextContents()}`, { cause: error })
  }
  assert.equal(await page.getByLabel('产品名称', { exact: true }).inputValue(), generatedName)
  assert.equal(await page.getByLabel('封面图片提示词', { exact: true }).inputValue(), generatedPrompt)
  assert.equal(completionCalls, 2)
  await page.getByRole('button', { name: '状态变量', exact: true }).click()
  assert.equal(await page.getByLabel('变量名称', { exact: true }).inputValue(), '勇气')
  await page.getByRole('button', { name: '基础信息', exact: true }).click()
  await page.getByRole('button', { name: '生成并插入封面' }).click()
  await page.locator('.cover-tools .model-settings > details > summary').click()
  const coverSettings = page.locator('.cover-tools')
  await coverSettings.getByLabel('图片 API Endpoint', { exact: true }).fill(coverEndpoint)
  await coverSettings.getByLabel('图片 Model', { exact: true }).fill('mock-image-model')
  await coverSettings.getByLabel('图片 API Key', { exact: true }).fill('mock-cover-key')
  const coverData = (await readFile('src/data/demo/moon-gate.jpg')).toString('base64')
  await page.route(coverEndpoint, async route => {
    assert.equal(route.request().headers().authorization, 'Bearer mock-cover-key')
    assert.deepEqual(route.request().postDataJSON(), { model: 'mock-image-model', prompt: generatedPrompt, size: '1K', ratio: '3:2', return_base64: true })
    await route.fulfill({ json: { data: [{ b64_json: coverData }] } })
  })
  await page.getByRole('button', { name: '生成并插入封面' }).click()
  await page.getByText('已将生成的图片设为产品封面。').waitFor()
  const generatedCover = page.frameLocator('iframe[title="可交互产品预览"]').locator('.cover')
  await generatedCover.evaluate(element => element.decode())
  assert.equal(await generatedCover.getAttribute('src'), 'data:image/jpeg;base64,' + coverData)
  const generatedFile = await publish(page, generatedName)
  const generatedHtml = await readFile(generatedFile, 'utf8')
  assert.ok(generatedHtml.includes(coverData) && !generatedHtml.includes(generatedPrompt) &&
    !generatedHtml.includes('mock-cover-key') && !generatedHtml.includes('mock-create-key'))
  await checkOffline(main, generatedFile, async offline => {
    await offline.locator('.cover').evaluate(element => element.decode())
    await storyRoute(offline, '自行点亮灯塔', '归航的光')
  })
  await page.getByRole('button', { name: '基础信息', exact: true }).click()
  const batch = page.getByRole('region', { name: '批量补图' })
  await batch.getByText(/还有 6 个空白图片位置/).waitFor()
  let unblock
  const waitForNavigation = new Promise(resolve => { unblock = resolve })
  const prompts = []
  const ratios = []
  let failed = false
  await page.route(coverEndpoint, async route => {
    const payload = route.request().postDataJSON()
    const prompt = payload.prompt
    prompts.push(prompt)
    ratios.push({ prompt, ratio: payload.ratio })
    if (prompts.length === 1) await waitForNavigation
    if (!failed && prompt.includes('剧情配图 · 灯塔的讯号')) {
      failed = true
      await route.fulfill({ status: 500 })
      return
    }
    await route.fulfill({ json: { data: [{ b64_json: coverData }] } })
  })
  const firstCall = page.waitForRequest(request => request.url() === coverEndpoint, { timeout: 12000 })
  await batch.getByRole('button', { name: '一键补图', exact: true }).click()
  await firstCall
  await page.getByRole('button', { name: '状态变量', exact: true }).click()
  await batch.getByRole('progressbar', { name: '补图进度' }).waitFor()
  await page.getByRole('button', { name: '基础信息', exact: true }).click()
  unblock()
  await batch.getByText('本轮处理完成 · 已补 5 张 · 失败 1 张').waitFor()
  assert.equal(prompts.length, 6)
  assert.equal(new Set(prompts).size, 6)
  assert.equal(ratios.find(entry => entry.prompt.includes('页面背景 · 移动竖版'))?.ratio, '2:3')
  assert.equal(ratios.find(entry => entry.prompt.includes('页面背景 · 横版'))?.ratio, '3:2')
  await batch.getByText('失败的图片（1）', { exact: true }).click()
  await batch.getByRole('button', { name: '重试 剧情配图 · 灯塔的讯号' }).click()
  await batch.getByText('当前可展示的图片位置都已填写。').waitFor()
  assert.equal(prompts.length, 7)
  assert.equal(await generatedCover.getAttribute('src'), 'data:image/jpeg;base64,' + coverData)
  const batchFile = await publish(page, generatedName + ' - 批量配图')
  await checkOffline(main, batchFile, async offline => {
    assert.match(await offline.locator('body').getAttribute('style'), /--background-image/)
    await offline.getByRole('button', { name: '进入剧情' }).click()
    await offline.locator('.screen-story .cover').evaluate(element => element.decode())
    await offline.getByRole('button', { name: '继续剧情' }).click()
    await offline.locator('.screen-story .cover').evaluate(element => element.decode())
  })
  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  await page.getByRole('button', { name: '编辑 ' + generatedName, exact: true }).click()
  assert.equal(await page.getByLabel('封面图片提示词', { exact: true }).inputValue(), generatedPrompt)
  await page.getByRole('button', { name: /数字产品工厂/ }).click()
  await page.getByRole('button', { name: '新建产品', exact: true }).click()
  await page.getByText('使用外部 AI 或已有配置 JSON', { exact: true }).click()
  const externalName = '外部生成的雾港'
  await page.getByLabel('生成的配置 JSON', { exact: true }).fill(JSON.stringify({ ...aiDraft, info: { ...aiDraft.info, name: externalName } }))
  await page.getByRole('button', { name: '校验并填充产品' }).click()
  assert.match(await page.getByLabel('封面图片提示词', { exact: true }).inputValue(), new RegExp(externalName))

  console.log(`剧情、工具、主题、模板、一句话配置、封面与批量补图通过。截图及临时文件：${scratch}`)
} finally {
  await Promise.all(browsers.map(browser => browser.close()))
  await fixtures.close()
  if (app) await new Promise(resolve => app.httpServer.close(resolve))
}
