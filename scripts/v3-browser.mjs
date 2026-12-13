import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'
import { workspacePage } from './browser-nav.mjs'

const candidates = [process.env.CHROME_PATH, process.env.EDGE_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean)
let executablePath
for (const path of candidates) {
  try { await access(path); executablePath = path; break } catch {}
}
if (!executablePath) throw new Error('请设置 CHROME_PATH 或 EDGE_PATH。')
const browser = await chromium.launch({ executablePath })
const fixtures = await createServer({ server:{ middlewareMode:true,ws:false },appType:'custom' })
const server = await preview({ preview:{ host:'127.0.0.1',port:0,strictPort:true } })
const page = await browser.newPage({ viewport:{width:1440,height:1000},acceptDownloads:true })
page.setDefaultTimeout(18_000)
const base = server.resolvedUrls.local[0]
const editor = (name, area=page) => area.getByRole('button',{name,exact:true})
const navigate = (name) => workspacePage(page, name)
async function fixture(product) {
  await page.getByRole('button',{name:/数字产品工厂/}).click()
  await page.locator('input[aria-label="导入 JSON"]').setInputFiles({ name:'fixture.json', mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(product)) })
  await page.getByLabel('产品名称',{exact:true}).waitFor()
}
async function download(name) {
  const [file] = await Promise.all([page.waitForEvent('download'),editor(name).click()])
  return readFile(await file.path())
}
async function supply(label,value,name='fixture.json',mimeType='application/json') {
  await page.locator('input[aria-label="'+label+'"]').setInputFiles({ name,mimeType,buffer:Buffer.from(value) })
}
function zipEntries(bytes) {
  const entries = new Map()
  let cursor = 0
  while (bytes.readUInt32LE(cursor) === 0x04034b50) {
    const size = bytes.readUInt32LE(cursor+18)
    const nameLength = bytes.readUInt16LE(cursor+26)
    const name = bytes.subarray(cursor+30,cursor+30+nameLength).toString()
    const start = cursor+30+nameLength+bytes.readUInt16LE(cursor+28)
    entries.set(name,bytes.subarray(start,start+size))
    cursor = start+size
  }
  assert.equal(bytes.readUInt32LE(cursor),0x02014b50)
  return entries
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const goHome = () => page.getByRole('button',{name:/数字产品工厂/}).click()
const mockAnswer = (route, value) => route.fulfill({ json:{ choices:[{message:{content:JSON.stringify(value)}}] } })
try {
  await page.goto(base)
  await page.getByRole('heading',{name:'工作台',exact:true}).waitFor()
  await page.getByRole('table',{name:'产品列表'}).waitFor()
  const { lanternProduct } = await fixtures.ssrLoadModule('/src/data/templates/story.ts')
  const { budgetProduct } = await fixtures.ssrLoadModule('/src/data/templates/utility.ts')
  const { werewolfProduct } = await fixtures.ssrLoadModule('/src/data/templates/party-werewolf.ts')
  const story = lanternProduct()
  const utility = budgetProduct()
  const werewolf = werewolfProduct()
  await fixture(story)
  await fixture(utility)
  await fixture(werewolf)
  await goHome()
  await navigate('QA 实验室')
  await page.getByLabel('全选产品').check()
  await editor('运行选中的 QA').click()
  await page.getByText('已完成 4/4 份报告。').waitFor()
  const rows = await page.locator('.ops-table tbody tr').allTextContents()
  assert.equal(rows.length,4)
  assert.ok(rows.every(row => /通过|存在警告/.test(row)), rows.join('\n'))
  const qa = JSON.parse((await download('导出 QA 报告')).toString())
  assert.ok(qa.checks.some(check => check.name === '播放器启动及网络隔离' && check.status === 'passed'))
  console.log('V3 四引擎 QA 和持久化报告通过')
  await navigate('营销素材')
  await page.getByLabel('商品名称',{exact:true}).fill('版本化测试商品')
  await editor('保存商品资料及文案').click()
  await page.getByText('商品素材已保存。').waitFor()
  await page.getByLabel('播放器截图页面').selectOption('result')
  await editor('捕捉真实播放器截图').click()
  await page.getByAltText('当前生成素材').waitFor()
  const screenshot = await download('下载 PNG')
  assert.equal(screenshot.subarray(1,4).toString(),'PNG')
  assert.equal(screenshot.readUInt32BE(16),1170)
  await editor('存入素材库').click()
  await page.locator('.ops-assets img').waitFor()
  await editor('生成宣传图预览').click()
  await page.getByLabel('素材名称').filter({visible:true}).waitFor()
  const poster = await download('下载 PNG')
  assert.equal(poster.readUInt32BE(16),1080)
  assert.equal(poster.readUInt32BE(20),1440)
  await editor('生成播放器结果卡片').click()
  await page.getByLabel('素材名称').filter({visible:true}).waitFor()
  const resultCard = await download('下载 PNG')
  assert.equal(resultCard.readUInt32BE(16),1080)
  assert.equal(resultCard.readUInt32BE(20),1440)
  console.log('V3 营销资料、真实结果页截图、素材保存与高清 PNG 通过')

  await goHome()
  await editor('编辑 前世档案馆').click()
  await editor('版本与交付').click()
  await page.getByLabel('版本名称').fill('V3 测试快照')
  await page.getByLabel('版本说明').fill('测试恢复')
  await editor('保存版本快照').click()
  await page.getByText('版本快照已保存。').waitFor()
  await editor('基础信息').click()
  await page.getByLabel('产品名称',{exact:true}).fill('短暂改名')
  await editor('版本与交付').click()
  await page.getByLabel('选定版本').selectOption({label:(await page.locator('label').filter({hasText:'选定版本'}).locator('option').nth(1).textContent())})
  await editor('比较版本').click()
  await page.locator('.ops-diff').getByText('短暂改名').waitFor()
  page.once('dialog',dialog => dialog.accept())
  await editor('恢复历史版本').click()
  await page.getByText('已恢复历史版本，恢复前的内容也已保存。').waitFor()
  await page.getByText('预览卖家 ZIP 内容',{exact:true}).click()
  await page.getByText('买家/前世档案馆.html',{exact:true}).waitFor()
  const pack = await download('导出卖家 ZIP')
  const parts = zipEntries(pack)
  assert.ok(parts.get('买家/前世档案馆.html')?.toString().includes('Content-Security-Policy'))
  assert.ok(!parts.get('买家/前世档案馆.html')?.toString().includes('window.mpfDiagnostic='))
  assert.ok(parts.has('产品配置.json'))
  assert.ok(parts.has('QA 报告.json'))
  assert.ok(parts.has('版本信息.json'))
  assert.ok([...parts.keys()].some(name => name.startsWith('宣传图片/')))
  await page.locator('summary').filter({hasText:'前世档案馆.zip'}).click()
  await page.locator('.ops-checksum').getByText(hash(pack),{exact:false}).waitFor()
  assert.deepEqual(await download('重新下载原文件'),pack)
  console.log('V3 命名快照、字段对比、恢复、卖家 ZIP 内容与 SHA-256 重下载通过')

  await goHome()
  await navigate('设置')
  await page.getByLabel('文字服务商').selectOption('custom')
  await page.getByLabel('API Endpoint',{exact:true}).fill(new URL('v1',base).href)
  await page.getByLabel('Model',{exact:true}).fill('fallback-test')
  await page.getByLabel('API Key',{exact:true}).fill('mock-only')
  await page.getByLabel('策划方案模型 ID',{exact:true}).fill('planning-test')
  await page.getByLabel('生成产品配置模型 ID',{exact:true}).fill('production-test')
  const samplePlan = { positioning:'短篇体验',audience:'通勤者',gameplay:'输入与选择',distinction:'独立的交互内容',
    amount:4,structure:'少量交互',outcomes:'有代表性结果',sharing:'图片' }
  const plans = [{ ...samplePlan,name:'试产剧情',engine:'story',themeId:story.theme.id },
    { ...samplePlan,name:'试产计算',engine:'utility',themeId:utility.theme.id }]
  let storyCalls = 0
  let planned = 0
  let attempted = 0
  let failOnce = true
  let pauseOnce = true
  let onHeld = () => {}
  let releaseRequest = () => {}
  const held = new Promise(resolve => { onHeld=resolve })
  const heldResponse = new Promise(resolve => { releaseRequest=resolve })
  await page.route('**/v1/chat/completions',async route => {
    const body = route.request().postDataJSON()
    if (body.model === 'planning-test') { planned++; return mockAnswer(route,{plans}) }
    assert.equal(body.model,'production-test')
    const isStory = body.messages[0].content.includes('产品名称：试产剧情')
    if (isStory) storyCalls++
    if (isStory && pauseOnce) {
      pauseOnce=false
      onHeld()
      await heldResponse
      await route.abort().catch(() => {})
      return
    }
    if (isStory && failOnce) {
      failOnce = false
      attempted++
      return route.fulfill({ status:503,body:'retry' })
    }
    return mockAnswer(route,isStory ? story : utility)
  })
  await navigate('产品系列')
  await editor('新建系列').click()
  await page.getByLabel('系列名称').fill('演示系列')
  await editor('保存系列').click()
  await page.getByText('系列已保存。').waitFor()
  await editor('规划系列产品').click()
  await page.getByLabel('产品方向').fill('围绕短篇体验分别制作剧情和工具')
  await page.getByLabel('目标产品数量').fill('2')
  await editor('AI 生成方案').click()
  await page.getByText('1. 试产剧情 · 互动剧情',{exact:true}).waitFor()
  assert.equal(planned,1)
  await editor('确认规划并保存任务').click()
  await editor('开始生成').click()
  await held
  await editor('暂停生成').click()
  await page.getByText(/已暂停 · 0\/2 已入库/).waitFor()
  releaseRequest()
  await editor('继续生成').click()
  await page.getByText(/部分失败 · 0\/2 已入库/).waitFor()
  assert.equal(attempted,1)
  await editor('重试失败项').click()
  await page.getByText(/待审核 · 0\/2 已入库/).waitFor()
  assert.equal(storyCalls,3)
  await navigate('产品管理')
  await navigate('批量生产')
  await page.getByText(/待审核 · 0\/2 已入库/).waitFor()
  await page.getByText('外部 AI / 手动导入配置',{exact:true}).click()
  await page.getByLabel('粘贴产品配置 JSON').fill(JSON.stringify(story))
  await editor('校验并预览草稿').click()
  await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading',{name:'试产剧情'}).waitFor()
  await editor('确认并保存为新草稿').click()
  await page.getByLabel('审核产品').selectOption({ label:'试产计算 · 待审核' })
  await page.frameLocator('iframe[title="可交互产品预览"]').getByRole('heading',{name:'试产计算'}).waitFor()
  await editor('确认并保存为新草稿').click()
  await page.getByText(/已完成 · 2\/2 已入库/).waitFor()
  await navigate('产品系列')
  await page.getByRole('button',{name:/演示系列.*2 款/}).click()
  assert.equal(await page.getByLabel('试产剧情',{exact:true}).isChecked(),true)
  const archive = zipEntries(await download('导出系列 ZIP'))
  assert.deepEqual(new Set(archive.keys()),new Set(['1-试产剧情.html','2-试产计算.html']))
  console.log('V3 系列、混合引擎策划、API 失败重试、重载后审核、外部 JSON 与系列 ZIP 通过')

  await navigate('经营数据')
  await page.getByRole('heading',{ name:'经营数据与远程运营', exact:true }).waitFor()
  await page.getByText('需要连接到服务器工作区',{ exact:true }).waitFor()
  console.log('V3 经营数据静态预览提示通过')

  await navigate('设置')
  const backup = await download('导出整库 JSON')
  const workspace = JSON.parse(backup)
  assert.equal(workspace.products.length,6)
  assert.equal(workspace.operations.metrics.length,0)
  assert.equal(workspace.operations.releases.length,3)
  assert.ok(!backup.toString().includes('mock-only'))
  await navigate('产品管理')
  await page.getByLabel('选择 试产剧情',{exact:true}).check()
  await editor('批量归档').click()
  await page.getByText('选中产品已归档。').waitFor()
  await navigate('设置')
  const afterArchive = JSON.parse((await download('导出整库 JSON')).toString())
  const released = afterArchive.products.find(p => p.info.name === '试产剧情')
  assert.equal(afterArchive.operations.metadata[released.id].archived,true)
  assert.deepEqual(afterArchive.operations.metrics,workspace.operations.metrics)
  console.log('V3 工作台归档和整库备份通过')

  const announcement = { name:'真实互动商品 · AI 包装', subtitle:'在浏览器打开就能体验',introduction:'完成选项并查看趣味结果。',
    selling:'支持独立 HTML 与结果图片',instructions:'下载 HTML 文件，打开后按提示选择。',scenarios:'休息时轻松体验',
    notices:'结果用于娱乐体验',delivery:'商品为一份离线 HTML 文件。',faq:'如何打开？下载 HTML 后双击。' }
  const artwork = Object.fromEntries(['cover','selling','features','tutorial','detail'].map(key => [key,{
    title:announcement.name,subtitle:'独立数字商品',body:'体验互动，保存结果。',prompt:'艺术插画，统一为深棕色配色。素材用途 ' + key,
  }]))
  const variants = ['好奇心型','结果悬念型','场景代入型','互动邀请型','产品介绍型'].map(angle => ({
    angle,title:angle+'示例文案',body:'浏览器中体验真实问答，查看结果。',selling:'结果可保存为图片。',
  }))
  let texts = 0
  const requests = []
  await page.route('**/api/models', route => route.fulfill({ json: { text: { deepseek: 'fixture-text' }, image: { agnes: 'fixture-images' } } }))
  await page.route('**/api/models/text', route => {
    const payload = route.request().postDataJSON()
    assert.equal(payload.provider, 'deepseek')
    assert.ok(payload.prompt.includes('完整营销套装'))
    texts++
    return mockAnswer(route, { packaging: announcement, variants, visuals: { template: 'magazine', ...artwork } })
  })
  await page.route('**/api/models/image', route => {
    requests.push(route.request().url())
    return route.fulfill({ status: 500, body: 'should-not-call-image-model' })
  })
  await page.reload()
  await navigate('营销素材')
  await page.getByText('视觉素材 · 真实界面自动捕捉与排版').waitFor()
  await editor('一键生成文字和图片').click()
  await page.getByText('已保存商品资料、文案和 7/7 张真实界面素材。', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('商品名称', { exact: true }).inputValue(), announcement.name)
  assert.equal(await page.getByText('产品介绍型 · 产品介绍型示例文案', { exact: true }).count(), 1)
  assert.equal(texts, 1)
  assert.equal(requests.length, 0)
  assert.equal(await page.locator('.ops-assets article').count(), 7)
  assert.ok((await page.locator('.ops-assets img[alt="商品详情长图"]').getAttribute('src')).startsWith('data:image/png;base64,'))

  const coverArticle = page.locator('.ops-assets article').filter({ has: page.getByAltText('商品封面', { exact: true }) })
  await coverArticle.getByText(/1080×1440 px/).waitFor()
  await coverArticle.getByText(/商品封面\.png/).waitFor()
  const [coverFile] = await Promise.all([page.waitForEvent('download'), editor('下载', coverArticle).click()])
  const coverBytes = await readFile(await coverFile.path())
  assert.equal(coverBytes.readUInt32BE(16), 1080)
  assert.equal(coverBytes.readUInt32BE(20), 1440)

  const resultArticle = page.locator('.ops-assets article').filter({ has: page.getByAltText('产品结果卡片', { exact: true }) })
  const [resultFile] = await Promise.all([page.waitForEvent('download'), editor('下载', resultArticle).click()])
  const resultBytes = await readFile(await resultFile.path())
  assert.equal(resultBytes.readUInt32BE(16), 1080)
  assert.equal(resultBytes.readUInt32BE(20), 1440)

  const detail = page.locator('.ops-assets article').filter({ has: page.getByAltText('商品详情长图', { exact: true }) })
  await detail.getByText(/1080×2400 px/).waitFor()
  const [detailFile] = await Promise.all([page.waitForEvent('download'), editor('下载', detail).click()])
  const detailBytes = await readFile(await detailFile.path())
  assert.equal(detailBytes.readUInt32BE(16), 1080)
  assert.equal(detailBytes.readUInt32BE(20), 2400)

  await editor('仅重新生成 7 张真实界面素材').click()
  await page.getByText('已保存商品资料、文案和 7/7 张真实界面素材。', { exact: true }).waitFor()
  assert.equal(texts, 1)
  assert.equal(requests.length, 0)
  assert.equal(await page.locator('.ops-assets article').count(), 7)
  if (process.env.FACTORY_MARKETING_SCREEN) await page.screenshot({ path: process.env.FACTORY_MARKETING_SCREEN })
  console.log('AI 营销套装文字生成、0 图片模型调用、7 张真实界面素材排版与详情 PNG 通过')

  const dirtyVariants = `如下为 5 版文案：\n{\n  “variants”: [\n${['好奇心型', '结果悬念型', '场景代入型', '互动邀请型', '产品介绍型'].map((angle, idx) => `    {\n      “angle”: “${angle}”,\n      “title”: “${angle}自动落盘验证${idx === 0 ? '🔥' : idx}”,\n      “body”: “第一行亮点\n第二行玩法说明 #小红书”,\n      “selling”: “离线即开即玩”\n    }`).join(',\n')}\n  ]\n}`
  await page.route('**/api/models/text', route => route.fulfill({ json: { choices: [{ message: { content: dirtyVariants } }] } }))
  await editor('AI 生成五种文案').click()
  await page.getByText('已生成并自动保存 5 版小红书文案。', { exact: true }).waitFor()
  await navigate('产品管理')
  await navigate('营销素材')
  await page.getByText('好奇心型 · 好奇心型自动落盘验证🔥', { exact: true }).waitFor()
  console.log('5 版文案容错 JSON 修复与生成后自动保存（切换重进保留）通过')
} finally {
  await browser.close()
  await fixtures.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
