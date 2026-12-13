import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright-core'
import { createServer as viteServer } from 'vite'
import { createWorkbenchServer } from './serve.mjs'

const env = {
  FACTORY_ADMIN_PASSWORD: 'server-test-access',
  AGNES_API_KEY: 'server-test-agnes',
  DEEPSEEK_API_KEY: 'server-test-deepseek',
  MIMO_API_KEY: 'server-test-mimo',
}
const auth = 'Basic ' + Buffer.from('factory:' + env.FACTORY_ADMIN_PASSWORD).toString('base64')
const prefix = '/api/models'
const cover = (await readFile(new URL('../src/data/demo/moon-gate.jpg', import.meta.url))).toString('base64')
const fixtures = await viteServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
const { lanternProduct } = await fixtures.ssrLoadModule('/src/data/templates/story.ts')
const story = lanternProduct()
const project = {
  engineId: story.engineId, themeId: story.theme.id, info: { ...story.info, name: '服务器生成的雾港' },
  config: story.config, coverPrompt: '3:2 横版，雾港灯塔照亮海面。',
}
const requests = []
const ideaPlan = (name,engine='quiz') => ({name,positioning:'短时互动',audience:'下班通勤人群',gameplay:'选择当天感受',
  engine,distinction:'根据填写内容匹配不同结果',themeId:story.theme.id,amount:4,structure:'四项输入',outcomes:'通勤偏好',sharing:'结果卡片'})
const idea = (name,plans) => ({name,kind:plans.length>1?'series':'single',description:'把通勤体验做成可以分享的轻互动。保留示例标点 ",}"。',
  category:'通勤',themeId:story.theme.id,audience:'工作日通勤人群',hook:'你是哪一种通勤人？',opportunity:'与日常经历有关，结果便于交流。',
  validation:'发一组封面样式，记录收藏和点击比例后决定是否批量制作。',risk:'相似主题较多。',plans})
const ideas = { ideas:[idea('通勤互动企划',[ideaPlan('通勤测验'),ideaPlan('路线抉择','story')]),
  idea('午休自评',[ideaPlan('午休自评')]),idea('下班收尾',[ideaPlan('下班收尾')])] }
async function mockUpstream(url, request) {
  const body = JSON.parse(request.body)
  requests.push({ url, body, authorization: request.headers.Authorization })
  if (url.endsWith('/images/generations')) return Response.json({ data: [{ b64_json: cover }] })
  if (body.messages?.[0].content === '测试拒绝') return new Response(env.AGNES_API_KEY, { status: 401 })
  if (body.messages?.[0].content.includes('产品系列单品规划。')) {
    const json = JSON.stringify({plans:[ideaPlan('夜班回程','story'),ideaPlan('通勤预算','utility')]})
    return Response.json({choices:[{message:{content:json.slice(0,-1)+',}'}}]})
  }
  if (body.messages?.[0].content.includes('灵感模式：')) {
    const repair = body.messages[0].content.includes('修复上一份灵感方案')
    const json = JSON.stringify(ideas)
    const content = repair ? json.slice(0,-1) + ',}' : json.replace('"ideas":','ideas:')
    return Response.json({choices:[{message:{content}}]})
  }
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(project) } }] })
}
async function openServer(port = 0, settings = env) {
  const server = createWorkbenchServer({ env:settings, fetchUpstream:mockUpstream })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return server
}
async function closeServer(server) {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}

let server
let browser
let scratch
try {
  assert.throws(() => createWorkbenchServer({ env: { AGNES_API_KEY: 'test-only' } }), /FACTORY_ADMIN_PASSWORD/)
  server = await openServer()
  const port = server.address().port
  const home = `http://127.0.0.1:${port}`
  assert.equal((await fetch(home)).status, 401)
  assert.equal((await fetch(home + prefix)).status, 401)
  assert.equal((await fetch(home + '/.env.server', { headers: { Authorization: auth } })).status, 404)
  const listing = await (await fetch(home + prefix, { headers: { Authorization: auth } })).text()
  assert.deepEqual(JSON.parse(listing), {
    text: { agnes: 'agnes-3.0-flash', deepseek: 'deepseek-flash', mimo: 'mimo-v2.6-flash' },
    image: { agnes: 'agnes-image-2.5-flash' },
  })
  for (const secret of Object.values(env)) assert.ok(!listing.includes(secret))

  const post = (kind, body, extra = {}) => fetch(home + prefix + '/' + kind, {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body),
  })
  assert.equal((await post('text', { provider: 'agnes', prompt: '测试' }, { Origin: 'https://invalid.invalid' })).status, 403)
  assert.equal((await post('text', { provider: 'custom', prompt: '测试' })).status, 503)
  const refused = await post('text', { provider: 'agnes', prompt: '测试拒绝' })
  assert.equal(refused.status, 401)
  assert.ok(!(await refused.text()).includes(env.AGNES_API_KEY))
  const candidate = await post('text', { provider: 'deepseek', prompt: '测试', model: 'wrong', key: 'wrong', endpoint: 'https://invalid.invalid' })
  assert.equal(candidate.status, 200)
  assert.deepEqual(requests.at(-1), {
    url: 'https://api.deepseek.com/chat/completions',
    authorization: 'Bearer ' + env.DEEPSEEK_API_KEY,
    body: { model: 'deepseek-flash', stream: false, messages: [{ role: 'user', content:'测试' }], response_format: {type:'json_object'},
      thinking: {type:'disabled'}, max_tokens: 16384 },
  })
  assert.equal((await post('image', { provider: 'agnes', prompt: '竖版背景请求', orientation: 'portrait' })).status, 200)
  assert.deepEqual(requests.at(-1).body, { model: 'agnes-image-2.5-flash', prompt: '竖版背景请求', size: '1K', ratio: '2:3', return_base64: true })
  assert.equal((await post('image', { provider: 'agnes', prompt: '异常方向回退', orientation: '9:16', size: '8K' })).status, 200)
  assert.deepEqual(requests.at(-1).body, { model: 'agnes-image-2.5-flash', prompt: '异常方向回退', size: '1K', ratio: '3:2', return_base64: true })

  const locations = [process.env.CHROME_PATH, process.env.EDGE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
  ].filter(Boolean)
  let executablePath
  for (const path of locations) {
    try { await access(path); executablePath = path; break } catch {}
  }
  assert.ok(executablePath, '请设置 CHROME_PATH 或 EDGE_PATH。')
  browser = await chromium.launch({ executablePath })
  const context = await browser.newContext({ httpCredentials: { username: 'factory', password: env.FACTORY_ADMIN_PASSWORD }, acceptDownloads: true })
  const page = await context.newPage()
  await page.goto(home)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByText('服务器已配置密钥。刷新或切换服务商后可继续使用。', { exact: true }).first().waitFor()
  assert.equal(await page.getByLabel('API Key', { exact: true }).count(), 0)
  await page.getByLabel('文字服务商').selectOption('mimo')
  assert.equal(await page.getByLabel('Model', { exact: true }).inputValue(), 'mimo-v2.6-flash')

  await closeServer(server)
  server = await openServer(port)
  await page.reload()
  await page.getByRole('button', { name: '新建产品', exact: true }).click()
  await page.getByLabel('用一句话描述产品').fill('用雾港灯塔做一个互动选择故事')
  await page.getByRole('button', { name: '生成并填充产品' }).click()
  await page.getByLabel('封面图片提示词', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('产品名称', { exact: true }).inputValue(), project.info.name)
  assert.equal(requests.at(-1).authorization, 'Bearer ' + env.AGNES_API_KEY)
  await page.getByRole('button', { name: '生成并插入封面' }).click()
  await page.getByText('已将生成的图片设为产品封面。').waitFor()
  assert.equal(requests.at(-1).authorization, 'Bearer ' + env.AGNES_API_KEY)
  assert.equal(requests.at(-1).body.return_base64, true)
  assert.equal(requests.at(-1).url, 'https://api.agnes-ai.cn/v1/images/generations')
  await page.getByRole('button', { name: '前往导出' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 HTML', exact: true }).click()])
  const html = await readFile(await download.path(), 'utf8')
  assert.ok(html.includes(cover))
  for (const secret of Object.values(env)) assert.ok(!html.includes(secret))
  await context.close()
  console.log('服务端密钥、访问保护、固定模型、服务重启后生成及封面导出通过。')

  await closeServer(server)
  scratch = await mkdtemp(join(tmpdir(),'mpf-model-settings-'))
  const state = join(scratch,'model-settings.json')
  const setup = 'mock-workbench-initialization-code'
  const password = 'mock-workbench-private-login'
  const nextEnv = { FACTORY_MODEL_STATE_PATH:state,FACTORY_MODEL_SETUP_CODE:setup }
  const credential = 'Basic ' + Buffer.from('factory:' + password).toString('base64')
  server = await openServer(0,nextEnv)
  const authPort = server.address().port
  const origin = `http://127.0.0.1:${authPort}`
  const settingsEndpoint = origin + '/api/models/settings'
  const save = (data, headers = {}) => fetch(settingsEndpoint,{
    method:'PUT',headers:{ 'Content-Type':'application/json',Origin:origin,...headers },body:JSON.stringify(data),
  })
  const firstKey = 'mock-agnes-web-key'
  assert.equal((await save({keys:{agnes:firstKey},setupCode:'invalid',password})).status,403)
  assert.equal((await save({keys:{agnes:firstKey},setupCode:setup,password},{Origin:'https://invalid.invalid'})).status,403)
  const adminContext = await browser.newContext({ httpCredentials:{username:'factory',password} })
  const adminPage = await adminContext.newPage()
  await adminPage.goto(origin)
  await adminPage.getByRole('button',{name:'设置',exact:true}).click()
  await adminPage.getByLabel('服务器初始化码').fill(setup)
  await adminPage.getByLabel('工作台登录密码').fill(password)
  await adminPage.getByLabel('Agnes API Key',{exact:true}).fill(firstKey)
  await adminPage.getByRole('button',{name:'保存到服务器',exact:true}).click()
  await adminPage.getByText('API Key 已保存在服务器。请用刚设置的密码登录工作台。',{exact:true}).waitFor()
  assert.equal((await fetch(origin + '/api/models')).status,401)
  assert.equal((await save({keys:{agnes:'unauthorized'},setupCode:setup,password})).status,401)
  await adminPage.getByRole('button',{name:'登录工作台',exact:true}).click()
  await adminPage.getByRole('button',{name:'设置',exact:true}).click()
  const input = adminPage.getByLabel('Agnes API Key',{exact:true})
  assert.equal(await input.inputValue(),'')
  assert.match(await input.getAttribute('placeholder'),/已配置/)
  await adminPage.getByLabel('DeepSeek API Key',{exact:true}).fill('mock-deepseek-web-key')
  await adminPage.getByRole('button',{name:'保存到服务器',exact:true}).click()
  await adminPage.getByText('API Key 已保存到服务器并生效。',{exact:true}).waitFor()
  const persisted = JSON.parse(await readFile(state,'utf8'))
  assert.equal(persisted.keys.agnes,firstKey)
  assert.equal(persisted.keys.deepseek,'mock-deepseek-web-key')
  assert.notEqual(persisted.admin,password)
  await closeServer(server)
  server = await openServer(0,nextEnv)
  const restoredOrigin = `http://127.0.0.1:${server.address().port}`
  assert.equal((await fetch(restoredOrigin + '/api/models/settings')).status,401)
  const publicConfig = await (await fetch(restoredOrigin + '/api/models/settings',{headers:{Authorization:credential}})).text()
  assert.ok(!publicConfig.includes(firstKey))
  assert.equal(JSON.parse(publicConfig).configured.agnes,true)
  const restored = await fetch(restoredOrigin + '/api/models/text',{method:'POST',
    headers:{ Authorization:credential,Origin:restoredOrigin,'Content-Type':'application/json' },
    body:JSON.stringify({ provider:'agnes',prompt:'网页保存后验证重启' }) })
  assert.equal(restored.status,200)
  assert.equal(requests.at(-1).authorization,'Bearer ' + firstKey)
  await adminContext.close()
  console.log('网页首次设密、管理员保存、保留旧密钥、重启持久化和密钥不回显通过。')

  await closeServer(server)
  const workspaceEnv = { FACTORY_ADMIN_PASSWORD:'ab83RtP5', FACTORY_WORKSPACE_PATH:join(scratch,'work.sqlite'), FACTORY_MODEL_STATE_PATH:state }
  const legacyDb = new DatabaseSync(workspaceEnv.FACTORY_WORKSPACE_PATH)
  legacyDb.exec('CREATE TABLE workspace (slot TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY(slot,key))')
  legacyDb.close()
  server = await openServer(0,workspaceEnv)
  const url = `http://127.0.0.1:${server.address().port}`
  const name = '跨设备保存验证'
  const { sampleProduct } = await fixtures.ssrLoadModule('/src/data/demo/index.ts')
  const legacy = sampleProduct()
  const tablet = await browser.newContext()
  const desktop = await browser.newContext()
  const pageA = await desktop.newPage()
  const pageB = await tablet.newPage()
  await pageA.route(url+'/old',route => route.fulfill({body:'<!doctype html>',contentType:'text/html'}))
  await pageA.goto(url+'/old')
  await pageA.evaluate(project => new Promise((resolve,reject) => {
    const opening = indexedDB.open('mini-product-factory',1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('workspace')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const transaction = db.transaction('workspace','readwrite')
      transaction.objectStore('workspace').put([project],'products')
      transaction.oncomplete = () => { db.close();resolve() }
      transaction.onerror = () => reject(transaction.error)
    }
  }),legacy)
  assert.equal((await fetch(url+'/api/workspace')).status,401)
  async function signIn(page, origin = url, password = workspaceEnv.FACTORY_ADMIN_PASSWORD) {
    await page.goto(origin)
    assert.equal(await page.getByLabel('用户名',{ exact:true }).inputValue(),'admin')
    await page.getByLabel('密码',{ exact:true }).fill(password)
    await page.getByRole('button',{name:'登录',exact:true}).click()
    await page.getByRole('button',{name:'工作台',exact:true}).waitFor()
  }
  async function openWorkspace(page, name, group) {
    const target = page.getByRole('button',{name,exact:true})
    const section = page.getByRole('button',{name:group,exact:true})
    if (!await target.isVisible() && await section.isVisible()) await section.click()
    await target.click()
  }
  await signIn(pageA)
  await pageA.getByRole('alert').filter({hasText:'已保存当前浏览器的旧工作区到服务器。'}).waitFor()
  await pageA.getByRole('button',{name:'编辑 '+legacy.info.name,exact:true}).click()
  await pageA.getByLabel('产品名称',{exact:true}).fill(name)
  await pageA.getByText('已保存到服务器',{exact:true}).waitFor()
  await signIn(pageB)
  await pageB.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor()
  assert.deepEqual(await pageB.evaluate(async () => ({
    storage: localStorage.length,
    databases: (await indexedDB.databases()).map(db => db.name).sort(),
  })), { storage: 0, databases: ['mpf-workspace-cache-v1'] })
  await pageB.getByRole('button',{name:'设置',exact:true}).click()
  await pageB.getByRole('heading',{name:'服务器 API Key',exact:true}).waitFor()
  assert.equal(await pageB.getByLabel('API Key',{exact:true}).count(),0)
  await pageB.getByLabel('小米 MiMo API Key',{exact:true}).fill('mock-workspace-mi')
  await pageB.getByRole('button',{name:'保存到服务器',exact:true}).click()
  await pageB.getByText('API Key 已保存到服务器并生效。',{exact:true}).waitFor()
  await openWorkspace(pageB,'灵感策划','制作')
  await pageB.getByLabel('主题或已有想法').fill('通勤和下班后互动')
  await pageB.getByRole('button',{name:'AI 生成灵感',exact:true}).click()
  await pageB.getByText('已生成并保存 3 个方向。',{exact:true}).waitFor()
  const ideaRequests = requests.filter(entry => entry.body.messages?.[0].content.includes('灵感模式：'))
  assert.equal(ideaRequests.length,2)
  assert.ok(ideaRequests[1].body.messages[0].content.includes('模型返回的 JSON 无法解析'))
  await pageB.getByText(ideas.ideas[0].description,{exact:true}).waitFor()
  await pageB.getByRole('button',{name:'一键创建系列',exact:true}).click()
  assert.equal(await pageB.getByLabel('系列名称',{exact:true}).inputValue(),ideas.ideas[0].name)
  await openWorkspace(pageB,'灵感策划','制作')
  await pageB.getByRole('button',{name:'发到批量生产',exact:true}).click()
  await pageB.getByText('关联系列 · 通勤互动企划',{exact:true}).waitFor()
  await pageB.getByText('查看生产方案',{exact:true}).click()
  await pageB.getByText('路线抉择',{exact:true}).waitFor()
  assert.equal(await pageB.getByRole('button',{name:'开始生成',exact:true}).isEnabled(),true)
  await openWorkspace(pageB,'灵感策划','制作')
  await pageB.getByRole('button',{name:'查看批量生产任务',exact:true}).click()
  await pageB.getByText('关联系列 · 通勤互动企划',{exact:true}).waitFor()
  await openWorkspace(pageB,'产品系列','产品')
  await pageB.getByRole('button',{name:/通勤互动企划.*草稿/}).click()
  await pageB.getByLabel('单品数量',{exact:true}).fill('2')
  await pageB.getByRole('button',{name:'AI 规划单品',exact:true}).click()
  await pageB.getByText('已为此系列保存 2 个单品方案。',{exact:true}).waitFor()
  const seriesPrompt = requests.at(-1).body.messages[0].content
  assert.ok(seriesPrompt.includes('把通勤体验做成可以分享的轻互动'))
  assert.ok(seriesPrompt.includes('通勤测验') && seriesPrompt.includes('路线抉择'))
  await pageB.getByRole('button',{name:'转入批量生产',exact:true}).click()
  await pageB.getByRole('heading',{name:'通勤互动企划 · 单品规划',exact:true}).waitFor()
  await pageB.getByText('关联系列 · 通勤互动企划',{exact:true}).waitFor()
  await pageB.getByRole('button',{name:'设置',exact:true}).click()
  const authCookies = (await tablet.cookies()).map(item => item.name+'='+item.value).join('; ')
  const headers = { Cookie:authCookies,Origin:url,'Content-Type':'application/json' }
  const recordUrl = url + '/api/workspace/record?key=products'
  const loadedRecord = await fetch(recordUrl,{headers})
  const etag = loadedRecord.headers.get('etag')
  assert.ok(etag)
  assert.match(loadedRecord.headers.get('cache-control'),/private, no-cache/)
  const saved = await loadedRecord.json()
  assert.equal(saved.value[0].info.name,name)
  assert.equal(saved.value[0].info.cover,legacy.info.cover)
  const catalogUrl = url + '/api/workspace/catalog'
  const catalogResponse = await fetch(catalogUrl,{headers})
  const catalogTag = catalogResponse.headers.get('etag')
  assert.ok(catalogTag && catalogTag !== etag)
  const catalog = await catalogResponse.json()
  assert.deepEqual(catalog.value,[{id:saved.value[0].id,engineId:'quiz',updatedAt:saved.value[0].updatedAt,info:{name}}])
  assert.equal((await fetch(catalogUrl,{headers:{...headers,'If-None-Match':catalogTag}})).status,304)
  assert.equal((await fetch(catalogUrl,{headers:{'If-None-Match':catalogTag}})).status,401)
  const slowContext = await browser.newContext({ storageState: await tablet.storageState() })
  const slow = await slowContext.newPage()
  const batchUrl = url + '/api/workspace/products/batch'
  let abortBatch
  const stalled = new Promise(resolve => { abortBatch = resolve })
  await slow.route(batchUrl, async route => { await stalled;await route.abort('timedout') })
  await slow.goto(url+'/#series-ai-planning')
  await slow.getByRole('heading',{name:'AI 单品策划',exact:true}).waitFor({timeout:5000})
  await slow.getByRole('button',{name:'设置',exact:true}).click()
  await slow.getByRole('heading',{name:'服务器 API Key',exact:true}).waitFor({timeout:5000})
  await slow.getByRole('button',{name:'工作台',exact:true}).click()
  await slow.getByRole('button',{name,exact:true}).waitFor({timeout:5000})
  assert.equal(await slow.getByRole('button',{name:'重试读取',exact:true}).count(),0)
  abortBatch()
  await slow.getByRole('button',{name:'重试读取',exact:true}).waitFor({timeout:5000})
  await slow.unroute(batchUrl)
  await slow.getByRole('button',{name:'重试读取',exact:true}).click()
  await slow.getByText('正在同步产品详情和发布状态…',{exact:true}).waitFor({state:'hidden',timeout:5000})
  await slow.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor({timeout:5000})
  await slowContext.close()
  const crossSite = await fetch(recordUrl,{method:'PUT',headers:{...headers,Origin:'https://invalid.invalid'},body:JSON.stringify(saved)})
  assert.equal(crossSite.status,403)
  const conflict = await fetch(recordUrl,{method:'PUT',headers,body:JSON.stringify({revision:0,value:[]})})
  assert.equal(conflict.status,409)
  const conditional = { ...headers,'If-None-Match':etag }
  const unchanged = await fetch(recordUrl,{headers:conditional})
  assert.equal(unchanged.status,304)
  assert.equal(await unchanged.text(),'')
  assert.equal((await fetch(recordUrl,{headers:{'If-None-Match':etag}})).status,401)
  assert.equal((await fetch(url+'/api/models',{headers})).status,200)
  const full = await (await fetch(url+'/api/workspace',{headers})).json()
  assert.ok(['products','operations-v3','theme-library','template-library','task-models'].every(key => Object.hasOwn(full.records,key)))
  const ops = full.records['operations-v3']
  assert.equal(ops.inspirationRuns.length,1)
  assert.equal(ops.series.length,1)
  assert.equal(ops.tasks.length,2)
  assert.equal(ops.tasks[0].seriesId,ops.series[0].id)
  assert.deepEqual(ops.tasks[0].items.map(item => item.state),['pending','pending'])
  assert.equal(ops.series[0].planning.taskId,ops.tasks[1].id)
  assert.equal(ops.tasks[1].seriesId,ops.series[0].id)
  assert.deepEqual(ops.tasks[1].items.map(item => item.name),['夜班回程','通勤预算'])
  const preferences = { marketing:{provider:'mimo',model:''} }
  const replace = await fetch(url+'/api/workspace',{method:'PUT',headers,body:JSON.stringify({
    ...full,records:{ ...full.records,'task-models':preferences },
  })})
  assert.equal(replace.status,200)
  const changed = await fetch(recordUrl,{headers:conditional})
  assert.equal(changed.status,200)
  assert.notEqual(changed.headers.get('etag'),etag)
  await changed.body.cancel()
  const backup = await (await fetch(url+'/api/workspace?previous=1',{headers})).json()
  assert.deepEqual(backup.records,full.records)
  const current = await (await fetch(url+'/api/workspace',{headers})).json()
  assert.deepEqual(current.records['task-models'],preferences)
  const passwordEndpoint = url+'/api/password'
  const newPassword = 'z7W8cY5n'
  const changeBody = JSON.stringify({ currentPassword:workspaceEnv.FACTORY_ADMIN_PASSWORD,newPassword })
  assert.equal((await fetch(passwordEndpoint,{method:'POST',headers:{ Origin:url,'Content-Type':'application/json' },body:changeBody})).status,401)
  assert.equal((await fetch(passwordEndpoint,{method:'POST',headers:{ ...headers,Origin:'https://invalid.invalid' },body:changeBody})).status,403)
  await pageB.getByLabel('当前密码',{exact:true}).fill('invalid-password')
  await pageB.getByLabel('新密码',{exact:true}).fill(newPassword)
  await pageB.getByLabel('确认新密码',{exact:true}).fill(newPassword)
  await pageB.getByRole('button',{name:'保存新密码',exact:true}).click()
  await pageB.getByText('当前密码错误。',{exact:true}).waitFor()
  await pageB.getByLabel('当前密码',{exact:true}).fill(workspaceEnv.FACTORY_ADMIN_PASSWORD)
  await pageB.getByRole('button',{name:'保存新密码',exact:true}).click()
  await pageB.getByText('密码已更新。',{exact:true}).waitFor()
  assert.equal(await pageB.getByLabel('当前密码',{exact:true}).inputValue(),'')
  assert.equal((await pageA.request.get(url+'/api/workspace')).status(),401)
  assert.equal((await pageB.request.get(url+'/api/workspace')).status(),200)
  const browserTraffic = []
  const batchPayloads = []
  server.on('request',request => {
    if (request.url?.startsWith('/api/workspace')) browserTraffic.push(request.url)
  })
  await pageB.route(url + '/api/workspace/products/batch', async route => {
    batchPayloads.push(route.request().postDataJSON())
    await route.continue()
  })

  await pageB.reload()
  await pageB.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor()
  await pageB.waitForTimeout(300)
  browserTraffic.length = 0
  batchPayloads.length = 0

  // 无任何变更再次刷新：应只发 1 次 manifest，不重复下载 batch 与 record
  await pageB.reload()
  await pageB.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor()
  await pageB.waitForTimeout(300)
  assert.equal(browserTraffic.filter(path => path === '/api/workspace/manifest').length, 1)
  assert.equal(browserTraffic.filter(path => path === '/api/workspace/products/batch').length, 0)
  assert.equal(browserTraffic.filter(path => path.startsWith('/api/workspace/record')).length, 0)

  // 验证 manifest 与增量 sync（新增第二个产品、验证 403/409、只修改其中一个产品）
  const activeCookies = (await tablet.cookies()).map(item => item.name+'='+item.value).join('; ')
  const activeHeaders = { Cookie: activeCookies, Origin: url, 'Content-Type': 'application/json' }
  const manifestRes = await fetch(url + '/api/workspace/manifest', { headers: activeHeaders })
  assert.equal(manifestRes.status, 200)
  const manifestData = await manifestRes.json()
  assert.equal(manifestData.products.length, 1)

  const secondProduct = { ...saved.value[0], id: 'sync-second-product', info: { ...saved.value[0].info, name: '第二个同步产品' } }
  const crossSync = await fetch(url + '/api/workspace/products/sync', {
    method: 'POST', headers: { ...activeHeaders, Origin: 'https://invalid.invalid' },
    body: JSON.stringify({ revision: manifestData.records.products.revision, upserts: [secondProduct], deletes: [], order: [saved.value[0].id, secondProduct.id] }),
  })
  assert.equal(crossSync.status, 403)
  const staleSync = await fetch(url + '/api/workspace/products/sync', {
    method: 'POST', headers: activeHeaders,
    body: JSON.stringify({ revision: 0, upserts: [secondProduct], deletes: [], order: [saved.value[0].id, secondProduct.id] }),
  })
  assert.equal(staleSync.status, 409)

  const addSyncRes = await fetch(url + '/api/workspace/products/sync', {
    method: 'POST', headers: activeHeaders,
    body: JSON.stringify({ revision: manifestData.records.products.revision, upserts: [secondProduct], deletes: [], order: [saved.value[0].id, secondProduct.id] }),
  })
  assert.equal(addSyncRes.status, 200)
  const addSyncJson = await addSyncRes.json()
  assert.equal(addSyncJson.revision, manifestData.records.products.revision + 1)

  // 刷新 pageB：仅新增的 1 个产品应当通过 batch 拉取，原产品直接命中本地 IndexedDB 缓存
  browserTraffic.length = 0
  batchPayloads.length = 0
  await pageB.reload()
  await pageB.getByRole('button',{name:'编辑 第二个同步产品',exact:true}).waitFor()
  await pageB.getByText('正在同步产品详情和发布状态…',{exact:true}).waitFor({state:'hidden',timeout:5000})
  await pageB.waitForTimeout(300)
  assert.deepEqual(batchPayloads, [{ ids: [secondProduct.id] }])
  assert.equal(browserTraffic.filter(path => path === '/api/workspace/record?key=products').length, 0)

  // 仅修改第二个产品，再次刷新：仅拉取被改动的第二个产品
  const editedSecond = { ...secondProduct, info: { ...secondProduct.info, name: '第二个已增量更新' } }
  const editSyncRes = await fetch(url + '/api/workspace/products/sync', {
    method: 'POST', headers: activeHeaders,
    body: JSON.stringify({ revision: addSyncJson.revision, upserts: [editedSecond], deletes: [], order: [saved.value[0].id, secondProduct.id] }),
  })
  assert.equal(editSyncRes.status, 200)
  batchPayloads.length = 0
  await pageB.reload()
  await pageB.getByRole('button',{name:'编辑 第二个已增量更新',exact:true}).waitFor()
  await pageB.getByText('正在同步产品详情和发布状态…',{exact:true}).waitFor({state:'hidden',timeout:5000})
  await pageB.waitForTimeout(300)
  assert.deepEqual(batchPayloads, [{ ids: [secondProduct.id] }])
  await pageB.unroute(url + '/api/workspace/products/batch')

  const credentials = await readFile(state,'utf8')
  assert.ok(!credentials.includes(newPassword) && !credentials.includes(workspaceEnv.FACTORY_ADMIN_PASSWORD))
  assert.equal(JSON.parse(credentials).keys.mimo,'mock-workspace-mi')
  await desktop.close()
  await closeServer(server)
  server = await openServer(0,workspaceEnv)
  const restarted = await browser.newPage()
  const restartedUrl = `http://127.0.0.1:${server.address().port}`
  await pageB.goto(restartedUrl)
  await pageB.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor()
  assert.equal((await fetch(restartedUrl+'/api/workspace',{headers:{Cookie:activeCookies}})).status,200)
  assert.equal((await fetch(restartedUrl+'/api/workspace',{headers:{Cookie:authCookies}})).status,401)
  await pageB.getByRole('button',{name:'设置',exact:true}).click()
  await pageB.getByRole('button',{name:'退出登录',exact:true}).click()
  await pageB.getByRole('button',{name:'登录',exact:true}).waitFor()
  const cacheCleared = await pageB.evaluate(() => new Promise(resolve => {
    const req = indexedDB.open('mpf-workspace-cache-v1')
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('products')) { db.close(); resolve(true); return }
      const tx = db.transaction('products', 'readonly')
      const countReq = tx.objectStore('products').count()
      countReq.onsuccess = () => { db.close(); resolve(countReq.result === 0) }
      countReq.onerror = () => { db.close(); resolve(false) }
    }
    req.onerror = () => resolve(false)
  }))
  assert.equal(cacheCleared, true)
  assert.equal((await fetch(restartedUrl+'/api/workspace',{headers:{Cookie:activeCookies}})).status,401)
  await tablet.close()
  assert.equal((await fetch(restartedUrl+'/api/login',{method:'POST',headers:{ Origin:restartedUrl,'Content-Type':'application/json' },
    body:JSON.stringify({ username:'admin',password:workspaceEnv.FACTORY_ADMIN_PASSWORD })})).status,401)
  await signIn(restarted,restartedUrl,newPassword)
  await restarted.getByRole('button',{name:'编辑 '+name,exact:true}).waitFor()
  await openWorkspace(restarted,'灵感策划','制作')
  await restarted.getByRole('button',{name:'查看已建系列',exact:true}).waitFor()
  await restarted.getByRole('button',{name:'查看已建系列',exact:true}).click()
  await restarted.getByText('夜班回程 · 互动剧情',{exact:true}).waitFor()

  // 验证实时统计上报、远程文案/公告、经营数据新页面及公开产品展示馆 /shop
  const openRes1 = await fetch(restartedUrl + `/api/public/products/${saved.value[0].id}/event`, {
    method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'open', visitorId: 'visitor-alpha' }),
  })
  assert.equal(openRes1.status, 200)
  assert.equal(openRes1.headers.get('access-control-allow-origin'), '*')
  assert.equal((await fetch(restartedUrl + `/api/public/products/${saved.value[0].id}/event`, {
    method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'open', visitorId: 'visitor-alpha' }),
  })).status, 200)
  assert.equal((await fetch(restartedUrl + `/api/public/products/${saved.value[0].id}/event`, {
    method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'complete', visitorId: 'visitor-alpha' }),
  })).status, 200)

  const liveCookies = (await restarted.context().cookies()).map(item => item.name + '=' + item.value).join('; ')
  const liveHeaders = { Cookie: liveCookies, Origin: restartedUrl, 'Content-Type': 'application/json' }
  assert.equal((await fetch(restartedUrl + '/api/workspace/live/summary')).status, 401)
  const summaryRes = await fetch(restartedUrl + '/api/workspace/live/summary', { headers: liveHeaders })
  assert.equal(summaryRes.status, 200)
  const summaryJson = await summaryRes.json()
  assert.equal(summaryJson.stats[saved.value[0].id].total.openPv, 2)
  assert.equal(summaryJson.stats[saved.value[0].id].total.openUv, 1)
  assert.equal(summaryJson.stats[saved.value[0].id].total.completePv, 1)

  const opsRecordRes = await fetch(restartedUrl + '/api/workspace/record?key=operations-v3', { headers: liveHeaders })
  assert.equal(opsRecordRes.status, 200)
  const opsRecord = await opsRecordRes.json()
  const baseOps = opsRecord.value ?? {}
  const targetProductId = saved.value[0].id
  const opsPutRes = await fetch(restartedUrl + '/api/workspace/record?key=operations-v3', {
    method: 'PUT',
    headers: liveHeaders,
    body: JSON.stringify({
      revision: opsRecord.revision,
      value: {
        ...baseOps,
        marketing: {
          ...(baseOps.marketing ?? {}),
          [targetProductId]: {
            schemaVersion: 1,
            id: targetProductId,
            name: '',
            subtitle: '',
            introduction: '来自营销素材的详细简介',
            selling: '来自营销素材的核心卖点',
            instructions: '',
            scenarios: '朋友聚会 / 线上破冰',
            notices: '',
            delivery: '购买后获得独立 HTML 文件',
            faq: '',
            cover: '',
            preview: '',
            copy: [],
            assets: [],
          },
        },
      },
    }),
  })
  assert.equal(opsPutRes.status, 200)
  const opsPutJson = await opsPutRes.json()

  const bootstrapRes = await fetch(restartedUrl + '/api/workspace/operations/bootstrap', { headers: liveHeaders })
  assert.equal(bootstrapRes.status, 200)
  const bootstrapJson = await bootstrapRes.json()
  assert.equal(bootstrapJson.marketingManifest[targetProductId].summary.introduction, '来自营销素材的详细简介')
  assert.equal(bootstrapJson.marketingManifest[targetProductId].summary.cover, '')
  assert.deepEqual(bootstrapJson.marketingManifest[targetProductId].summary.assets, [])

  const detailsRes = await fetch(restartedUrl + '/api/workspace/operations/details', {
    method: 'POST',
    headers: liveHeaders,
    body: JSON.stringify({ marketingIds: [targetProductId] }),
  })
  assert.equal(detailsRes.status, 200)
  const detailsJson = await detailsRes.json()
  assert.equal(detailsJson.marketing[0].value.introduction, '来自营销素材的详细简介')

  const opsSyncRes = await fetch(restartedUrl + '/api/workspace/operations/sync', {
    method: 'POST',
    headers: liveHeaders,
    body: JSON.stringify({
      revision: opsPutJson.revisions['operations-v3'],
      core: {
        ...bootstrapJson.core,
        reports: [{ schemaVersion: 1, id: 'qa-smoke-1', productId: targetProductId, projectFingerprint: 'fp-1', createdAt: new Date().toISOString(), checks: [] }],
      },
    }),
  })
  assert.equal(opsSyncRes.status, 200)
  const opsAfterSyncRes = await fetch(restartedUrl + '/api/workspace/record?key=operations-v3', { headers: liveHeaders })
  const opsAfterSync = await opsAfterSyncRes.json()
  assert.equal(opsAfterSync.value.marketing[targetProductId].introduction, '来自营销素材的详细简介')
  assert.equal(opsAfterSync.value.reports.some(r => r.id === 'qa-smoke-1'), true)

  const shopConfigRes = await fetch(restartedUrl + `/api/workspace/live/product/${targetProductId}`, {
    method: 'PUT', headers: liveHeaders,
    body: JSON.stringify({
      announcementMode: 'custom',
      announcement: { enabled: true, badge: '限时推荐', title: '点我逛更多测试', body: '更多精选内容都在展示馆', ctaLabel: '进馆看看', ctaUrl: '', copyLabel: '', copyText: '' },
      overrides: { subtitle: '远程同步后的新副标题' },
      shop: { listed: true, price: '19.9', originalPrice: '29.9', badge: '爆款', buyUrl: 'https://www.xiaohongshu.com/explore/demo', buyLabel: '去小红书下单', order: 1 },
    }),
  })
  assert.equal(shopConfigRes.status, 200)

  const livePublicRes = await fetch(restartedUrl + `/api/public/products/${targetProductId}/live`)
  assert.equal(livePublicRes.status, 200)
  const livePublic = await livePublicRes.json()
  assert.equal(livePublic.overrides.subtitle, '远程同步后的新副标题')
  assert.equal(livePublic.announcement.title, '点我逛更多测试')
  assert.equal(livePublic.announcement.ctaUrl, restartedUrl + '/shop')

  const shopApiRes = await fetch(restartedUrl + '/api/public/shop')
  assert.equal(shopApiRes.status, 200)
  const shopApi = await shopApiRes.json()
  assert.equal(shopApi.items.length, 1)
  assert.equal(shopApi.items[0].name, name)
  assert.equal(shopApi.items[0].subtitle, '远程同步后的新副标题')
  assert.equal(shopApi.items[0].description, '来自营销素材的详细简介')
  assert.equal(shopApi.items[0].selling, '来自营销素材的核心卖点')
  assert.equal(shopApi.items[0].scenarios, '朋友聚会 / 线上破冰')
  assert.equal(shopApi.items[0].delivery, '购买后获得独立 HTML 文件')
  assert.equal(shopApi.items[0].questions, undefined)

  await openWorkspace(restarted, '经营数据', '运营')
  await restarted.getByRole('heading', { name: '经营数据与远程运营', exact: true }).waitFor()
  await restarted.getByText('保存上架与公告配置', { exact: true }).waitFor()
  await restarted.getByText('保存全局设置', { exact: true }).waitFor()
  assert.equal(await restarted.getByText('远程覆写展示文案（留空则继续显示 HTML 原有文案）', { exact: true }).count(), 0)

  const shopContext = await browser.newContext()
  const shopPage = await shopContext.newPage()
  await shopPage.goto(restartedUrl + '/shop')
  await shopPage.getByRole('heading', { name: '数字产品展示馆', exact: true }).waitFor()
  await shopPage.getByRole('heading', { name, exact: true }).waitFor()
  await shopPage.getByRole('button', { name: '查看 / 获取', exact: true }).click()
  await shopPage.getByRole('link', { name: '去小红书下单', exact: true }).waitFor()
  await shopPage.getByText('来自营销素材的详细简介', { exact: true }).waitFor()
  await shopPage.getByRole('heading', { name: '核心卖点', exact: true }).waitFor()
  await shopPage.getByText('来自营销素材的核心卖点', { exact: true }).waitFor()
  await shopPage.getByText('朋友聚会 / 线上破冰', { exact: true }).waitFor()
  assert.equal(await shopPage.getByRole('button', { name: /在线支付直购/ }).isDisabled(), true)
  assert.equal(await shopPage.getByRole('button', { name: /观看 2 个广告免费解锁/ }).isDisabled(), true)
  await shopContext.close()

  // 验证聚会多人实时联机房间（建房、CORS、扫码链接 /room、密词隔离、匿名投票结算与百宝箱默契挑战）
  const { undercoverTeaPartyProduct } = await fixtures.ssrLoadModule('/src/data/templates/party.ts')
  const { partyToolboxProduct } = await fixtures.ssrLoadModule('/src/data/templates/party-toolbox.ts')
  const partyDemo = undercoverTeaPartyProduct()
  const toolboxDemo = partyToolboxProduct()

  const createRoomRes = await fetch(restartedUrl + '/api/public/rooms', {
    method: 'POST',
    headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostName: '茶主', title: partyDemo.info.name, subtitle: partyDemo.info.subtitle, productId: saved.value[0].id, config: partyDemo.config }),
  })
  assert.equal(createRoomRes.status, 200)
  assert.equal(createRoomRes.headers.get('access-control-allow-origin'), '*')
  const hostRoom = await createRoomRes.json()
  assert.match(hostRoom.code, /^\d{4}$/)

  const joinB = await (await fetch(restartedUrl + `/api/public/rooms/${hostRoom.code}/join`, {
    method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '阿茶' }),
  })).json()
  const joinC = await (await fetch(restartedUrl + `/api/public/rooms/${hostRoom.code}/join`, {
    method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '小乌' }),
  })).json()

  // 在真实 Chromium 打开免登录扫码进房页面 /room?code=XXXX 加入第 4 位玩家
  const roomContext = await browser.newContext()
  const roomPage = await roomContext.newPage()
  await roomPage.goto(restartedUrl + `/room?code=${hostRoom.code}`)
  await roomPage.getByLabel('你的昵称', { exact: true }).fill('扫码嘉宾')
  await roomPage.getByRole('button', { name: '进入房间', exact: true }).click()
  await roomPage.getByText('等待房主开启游戏').waitFor()
  await roomPage.getByText('房间成员（4/8）').waitFor()

  // 房主开始谁是卧底，验证各自只收到自己的秘密词且房间界面实时同步
  const startedRoom = await (await fetch(restartedUrl + `/api/public/rooms/${hostRoom.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: hostRoom.playerId, token: hostRoom.token, type: 'start-game', game: 'undercover' }),
  })).json()
  assert.equal(startedRoom.phase, 'playing')
  assert.ok(startedRoom.me.secret.secretWord)
  assert.ok(startedRoom.players.every(p => p.secretWord === undefined))
  await roomPage.getByRole('heading', { name: /第 1 \/ 3 回合 · 谁是卧底/ }).waitFor()

  // 房主开启投票，全员投向同一个卧底/平民直到进入结算
  await fetch(restartedUrl + `/api/public/rooms/${hostRoom.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: hostRoom.playerId, token: hostRoom.token, type: 'start-vote' }),
  })
  const settleRes = await (await fetch(restartedUrl + `/api/public/rooms/${hostRoom.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: hostRoom.playerId, token: hostRoom.token, type: 'settle' }),
  })).json()
  assert.equal(settleRes.phase, 'result')
  assert.ok(settleRes.players.every(p => typeof p.secretWord === 'string' && p.secretWord.length > 0))
  assert.equal(settleRes.players.some(p => p.team === 'spy' && p.score === 1), true)
  assert.equal(settleRes.players.filter(p => p.team !== 'spy').every(p => p.score === 0), true)
  await roomPage.getByText('全员身份与积分揭晓').waitFor()
  await roomContext.close()

  // 验证聚会百宝箱默契挑战联机盲答与积分
  const tbRoom = await (await fetch(restartedUrl + '/api/public/rooms', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostName: '主机', title: toolboxDemo.info.name, config: toolboxDemo.config }),
  })).json()
  const tbP2 = await (await fetch(restartedUrl + `/api/public/rooms/${tbRoom.code}/join`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '队友' }),
  })).json()
  await fetch(restartedUrl + `/api/public/rooms/${tbRoom.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: tbRoom.playerId, token: tbRoom.token, type: 'start-game', game: 'tacit' }),
  })
  await fetch(restartedUrl + `/api/public/rooms/${tbRoom.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: tbRoom.playerId, token: tbRoom.token, type: 'tacit-submit', optionIndex: 0 }),
  })
  const tacitAfter = await (await fetch(restartedUrl + `/api/public/rooms/${tbRoom.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: tbP2.playerId, token: tbP2.token, type: 'tacit-submit', optionIndex: 0 }),
  })).json()
  assert.equal(tacitAfter.game.revealed, true)
  assert.equal(tacitAfter.players.every(p => p.score === 1), true)
  assert.ok(joinB.playerId && joinC.playerId)

  // 验证独立模板「月夜狼人杀（免法官全自动联机）」昼夜技能流转
  const { werewolfProduct } = await fixtures.ssrLoadModule('/src/data/templates/party-werewolf.ts')
  const wwDemo = werewolfProduct()
  const wwHost = await (await fetch(restartedUrl + '/api/public/rooms', {
    method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostName: '房主', title: wwDemo.info.name, config: wwDemo.config }),
  })).json()
  assert.equal(wwHost.state.isWerewolf, true)
  const wwSessions = [{ playerId: wwHost.playerId, token: wwHost.token }]
  for (const name of ['二号', '三号', '四号']) {
    const joined = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/join`, {
      method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
    })).json()
    wwSessions.push({ playerId: joined.playerId, token: joined.token })
  }
  await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: wwHost.playerId, token: wwHost.token, type: 'start-game', game: 'werewolf' }),
  })
  const wwViews = await Promise.all(wwSessions.map(async s => {
    const st = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/state?playerId=${s.playerId}&token=${s.token}`)).json()
    return { ...s, state: st }
  }))
  const wolf = wwViews.find(v => v.state.me.secret.ability === 'wolf')
  const seer = wwViews.find(v => v.state.me.secret.ability === 'seer')
  const witch = wwViews.find(v => v.state.me.secret.ability === 'witch')
  const villager = wwViews.find(v => v.state.me.secret.ability === 'none')
  assert.ok(wolf && seer && witch && villager)
  assert.equal(wolf.state.game.wolfMates.length, 1)
  assert.equal(villager.state.game.wolfMates.length, 0)

  await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: wolf.playerId, token: wolf.token, type: 'ww-night-action', action: 'kill', targetId: villager.playerId }),
  })
  const afterSeer = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: seer.playerId, token: seer.token, type: 'ww-night-action', action: 'check', targetId: wolf.playerId }),
  })).json()
  assert.equal(afterSeer.game.seerLogs[0].isWolf, true)
  assert.equal(afterSeer.game.nightStep, 'witch')

  const afterWitch = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: witch.playerId, token: witch.token, type: 'ww-witch-action', choice: 'heal' }),
  })).json()
  assert.equal(afterWitch.game.subPhase, 'day')
  assert.match(afterWitch.game.dawnMessage, /平安夜/)
  assert.equal(Array.isArray(afterWitch.game.judgeLogs), true)
  assert.equal(afterWitch.game.judgeLogs.some(item => item.kind === 'night' && /第 1 夜/.test(item.title)), true)
  assert.equal(afterWitch.game.judgeLogs.some(item => item.kind === 'dawn' && /平安夜/.test(item.text)), true)

  const afterStartVote = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: wwHost.playerId, token: wwHost.token, type: 'start-vote' }),
  })).json()
  assert.equal(afterStartVote.game.judgeLogs.some(item => item.kind === 'vote' && /开启放逐投票/.test(item.title)), true)

  let afterDayVote = afterStartVote
  for (const s of wwSessions) {
    afterDayVote = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: s.playerId, token: s.token, type: 'vote', targetId: villager.playerId }),
    })).json()
  }
  assert.equal(afterDayVote.game.subPhase, 'night')
  assert.equal(afterDayVote.game.day, 2)
  assert.match(afterDayVote.game.lastVoteResult?.detail || '', /票型：/)
  assert.equal(
    afterDayVote.game.judgeLogs.some(item => item.kind === 'vote' && /放逐投票结果/.test(item.title) && /被投票放逐出局/.test(item.text) && /票型：/.test(item.detail || '')),
    true,
  )
  assert.equal(afterDayVote.game.judgeLogs.some(item => item.kind === 'night' && item.day === 2 && /第 2 夜/.test(item.title)), true)

  // 推进第 2 夜进入第 2 天并投出狼人，验证好人阵营获胜时全员 +1 分
  await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: wwHost.playerId, token: wwHost.token, type: 'ww-advance' }),
  })
  const day2Dawn = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: wwHost.playerId, token: wwHost.token, type: 'ww-advance' }),
  })).json()
  assert.equal(day2Dawn.game.subPhase, 'day')
  assert.equal(day2Dawn.game.day, 2)

  await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: wwHost.playerId, token: wwHost.token, type: 'start-vote' }),
  })
  let wwFinished = day2Dawn
  for (const s of [wolf, seer, witch]) {
    wwFinished = await (await fetch(restartedUrl + `/api/public/rooms/${wwHost.code}/action`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: s.playerId, token: s.token, type: 'vote', targetId: wolf.playerId }),
    })).json()
  }
  assert.equal(wwFinished.phase, 'result')
  assert.equal(wwFinished.game.outcome.winner, 'civilian')
  assert.equal(wwFinished.game.outcome.scoreDelta, 1)
  assert.equal(wwFinished.game.outcome.winnerIds.length, 3)
  assert.equal(wwFinished.game.outcome.winnerIds.includes(wolf.playerId), false)
  assert.equal(wwFinished.players.find(p => p.id === seer.playerId)?.score, 1)
  assert.equal(wwFinished.players.find(p => p.id === witch.playerId)?.score, 1)
  assert.equal(wwFinished.players.find(p => p.id === villager.playerId)?.score, 1)
  assert.equal(wwFinished.players.find(p => p.id === wolf.playerId)?.score, 0)
  assert.equal(wwFinished.game.judgeLogs.some(item => item.kind === 'result' && /\+1 分/.test(item.text)), true)

  await restarted.close()
  console.log('工作台登录、旧产品和图片迁移、换设备、重启、并发保护及移除浏览器保存通过。')
  console.log('修改密码权限检查、旧会话失效、当前会话保留、重启后新密码和 API Key 通过。')
  console.log('AI 灵感 JSON 自动修复、合法文案保留、系列创建、生产任务关联和重启后读取通过。')
  console.log('系列介绍转单品策划、读取已占用名称、方案保存及系列关联的待开始任务通过。')
  console.log('刷新与重启会话保留、退出撤销、产品库 304 缓存复用及变更失效通过。')
  console.log('产品详情读取失败时仍可进入系列策划、设置、产品列表，重试恢复通过。')
} finally {
  await browser?.close()
  if (server) await closeServer(server)
  await fixtures.close()
  if (scratch) {
    for (const filename of ['model-settings.json','work.sqlite','work.sqlite-wal','work.sqlite-shm']) await unlink(join(scratch,filename)).catch(() => {})
    await rmdir(scratch)
  }
}
