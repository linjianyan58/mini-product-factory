import { buildProductHtml } from '../core/export'
import { normalizeLiveOrigin } from '../core/live'
import { asQuiz } from '../core/engines/registry'
import { advanceStory, mapNodes, startStory, type StoryState } from '../core/engines/story/run'
import type { StoryConfig } from '../core/engines/story/schema'
import { computeUtility, initialInputs, previewInputs, UtilityInputError } from '../core/engines/utility/run'
import type { RawInputs, UtilityConfig } from '../core/engines/utility/schema'
import { runtimeProduct, type Project, type ProjectFor } from '../core/project'
import { checkProject } from '../core/qa'
import { quizWitnesses } from '../core/validation'
import { now, recordId, type QACheck, type Report } from './model'
import { openPlayerFrame, until, type PlayerFrame } from './player-frame'

export async function sha256(value: string | Blob) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : await value.arrayBuffer()
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte => byte.toString(16).padStart(2,'0')).join('')
}
const fingerprints = new WeakMap<Project,Promise<string>>()
export function fingerprint(project:Project) {
  const saved = fingerprints.get(project)
  if (saved) return saved
  const digest = sha256(buildProductHtml(project))
  fingerprints.set(project,digest)
  return digest
}

function record(name: string,status: QACheck['status'], details: string, reproduction = '打开 QA 实验室，对这份产品配置重新运行检查。', impact = '', fix = ''): QACheck {
  return { name,status,details,reproduction,impact,fix }
}
export const hasErrors = (report: Report) => report.checks.some(check => check.status === 'error')
export const fullCheck = (report: Report) => !hasErrors(report) &&
  report.checks.some(check => check.name === '播放器启动及网络隔离' && check.status === 'passed')

function assert(condition: unknown, message: string) { if (!condition) throw new Error(message) }
const heading = (doc: Document) => doc.querySelector('#app h1')?.textContent
function button(doc: Document, label: string) {
  const target = [...doc.querySelectorAll('button')].find(item => item.textContent === label)
  if (!target || target.disabled) throw new Error('无法执行操作：' + label)
  target.click()
}
function choose<T extends HTMLElement>(doc: Document, selector: string, index: number) {
  const control = doc.querySelectorAll<T>(selector)[index]
  if (!control) throw new Error('找不到选项或输入控件。')
  return control
}
async function assertPng(player: PlayerFrame, label: string) {
  const prior = player.diagnostics.images.length
  button(player.doc,label)
  await until(() => player.diagnostics.images.length > prior,'没有生成 PNG 结果卡片。',5000)
  assert(player.diagnostics.images.slice(prior).some(image => image.type === 'image/png' && image.bytes > 1000),'结果卡片内容不完整。')
}

async function quizPlayback(player: PlayerFrame, project: ProjectFor<'quiz'>) {
  const { doc } = player
  const quiz = asQuiz(project)
  const { winners, exact } = quizWitnesses(quiz)
  let runs = 0
  for (const [id,answers] of [...winners].slice(0,24)) {
    button(doc,'查看测试说明')
    button(doc,'开始答题')
    assert(!doc.querySelector('input:checked'),'重新测试时出现上次选择。')
    for (const [index,question] of quiz.questions.entries()) {
      const option = question.options.findIndex(item => item.id === answers[question.id])
      choose<HTMLInputElement>(doc,'input[type=radio]',option).click()
      button(doc,index === quiz.questions.length-1 ? '提交并查看结果' : '下一题')
      if (runs || index) continue
      if (quiz.questions.length > 1) button(doc,'上一题')
      else break
      assert(choose<HTMLInputElement>(doc,'input[type=radio]',option).checked,'返回上一题时答案丢失。')
      button(doc,'下一题')
    }
    assert(heading(doc) === quiz.results.find(result => result.id === id)?.name,'答题后结果与评分引擎预期不同。')
    if (!runs) await assertPng(player,'保存结果图片')
    button(doc,'重新测试')
    runs++
  }
  assert(runs > 0,'没有可执行的结果路径。')
  return record('答题、回退、重置和结果 PNG',runs < quiz.results.length ? 'warning' : 'passed',
    `播放器执行 ${runs} 条结果路径，评分引擎找到 ${winners.size}/${quiz.results.length} 个结果见证。${exact ? '使用组合枚举。' : '使用固定种子抽样。'}单次最多回放 24 条。`)
}

export function storyScenarios(config: StoryConfig) {
  const nodes = mapNodes(config)
  const queue: { state: StoryState; clicks: number[] }[] = [{ state:startStory(config),clicks:[] }]
  const tested = new Set<string>()
  const branches = new Set<string>()
  const covered = new Set<string>()
  const scenarios: typeof queue = []
  let i = 0
  for (; i<queue.length && i<2600; i++) {
    const sample = queue[i]
    const { state,clicks } = sample
    const node = nodes.get(state.id)
    const key = JSON.stringify([state.id,state.values])
    if (state.error || !node) { if (state.error && scenarios.length < 32 && !scenarios.some(item => item.state.error === state.error)) scenarios.push(sample); continue }
    if (node.type === 'ending') {
      if (!tested.has(key) && (!scenarios.some(item => item.state.id === state.id) || scenarios.length < 12)) scenarios.push(sample)
      tested.add(key); continue
    }
    if (tested.has(key) || clicks.length > 180) continue
    tested.add(key)
    const choices = node.type === 'choice' ? node.options.map(item => item.id) : [undefined]
    for (const [index,option] of choices.entries()) {
      const next = { state:advanceStory(config,state,option,nodes), clicks:[...clicks,index] }
      if (option) {
        branches.add(node.id + ':' + option)
        if (!covered.has(node.id + ':' + option) && covered.size < 16) {
          covered.add(node.id + ':' + option); scenarios.push(next)
        }
      }
      queue.push(next)
    }
    if (queue.length > 10000) break
  }
  const terminal = scenarios.filter(item => nodes.get(item.state.id)?.type === 'ending')
  const others = scenarios.filter(item => nodes.get(item.state.id)?.type !== 'ending')
  return { scenarios:[...terminal,...others].slice(0,32), branches:branches.size, complete:i === queue.length && branches.size === covered.size }
}
async function storyPlayback(player: PlayerFrame, project: ProjectFor<'story'>) {
  const { doc } = player
  const { scenarios,branches,complete } = storyScenarios(project.config)
  const nodes = mapNodes(project.config)
  const endings = new Set<string>()
  let shared = false
  for (const { state,clicks } of scenarios) {
    button(doc,'进入剧情')
    for (const index of clicks) choose<HTMLButtonElement>(doc,'#app .actions button',index).click()
    if (state.error) assert(heading(doc) === '剧情暂停','异常分支未停在安全页面。')
    else {
      assert(heading(doc) === nodes.get(state.id)?.name,'分支所到达的节点和引擎预期不同。')
      if (nodes.get(state.id)?.type === 'ending') {
        endings.add(state.id)
        const values = [...doc.querySelectorAll('.details dd')].map(node => node.textContent)
        assert(project.config.variables.every((variable,index) => String(state.values[variable.id]) === values[index]),'结局状态变量与路径预期不同。')
        if (!shared) { await assertPng(player,'保存结局图片'); shared = true }
        button(doc,'重新开始')
        assert(!!doc.querySelector('.screen-intro'),'剧情重置未回到首页。')
        continue
      }
    }
    player.win.postMessage('mpf:reset','*')
    // Use a message sent from the workbench, exactly like live preview.
    await until(() => Boolean(doc.querySelector('.screen-intro')),'无法从被测分支返回首页。')
  }
  assert(endings.size > 0,'未执行到可验证结局。')
  const total = project.config.nodes.filter(node => node.type === 'ending').length
  return record('剧情分支、条件、状态与重置',complete && endings.size === total ? 'passed' : 'warning',
    `回放 ${scenarios.length} 条路径，探索 ${branches} 个可达行动，验证 ${endings.size}/${total} 个结局。大规模状态空间以引擎检查和有界回放覆盖。`)
}

function cases(config: UtilityConfig) {
  const baseline = previewInputs(config)
  const result = [{ label:'正常示例', input:baseline },{ label:'默认配置',input:initialInputs(config) }]
  for (const field of config.fields) {
    const variants: [string,RawInputs[string]][] = []
    if (field.kind === 'number' || field.kind === 'range') {
      const min = field.min ?? -1e12
      const max = field.max ?? 1e12
      const step = field.kind === 'range' ? field.step : 0.01
      const top = field.kind === 'range' ? Math.min(max,min + Math.floor((max-min)/step)*step) : max
      variants.push(['下限',String(min)],['上限',String(top)])
      if (min <= 0 && max >= 0) variants.push(['零值',String(field.kind === 'range' ? Math.max(min,min + Math.floor(-min/step)*step) : 0)])
      if (field.kind === 'number') variants.push(['越界',String(max+1)],['空值',''],['非法数字','非数字'])
    } else if (field.kind === 'switch') variants.push(['开',true],['关',false])
    else if (field.kind === 'single') variants.push(...field.options.slice(0,5).map(option => ['选项',option.id] as [string,string]))
    else if (field.kind === 'multi') variants.push(['多选',field.options.map(option => option.id)],['空值',[]])
    else variants.push(['空值',''])
    for (const [label,value] of variants) result.push({ label:field.label+' '+label,input:{ ...baseline,[field.id]:value } })
  }
  return result
}
async function utilityPlayback(player: PlayerFrame, project: ProjectFor<'utility'>) {
  const { doc,win } = player
  const config = project.config
  const all = cases(config)
  let successes = 0
  let errors = 0
  for (const { label,input } of all.slice(0,80)) {
    const fields = doc.querySelectorAll('.utility-form > .utility-field-wrap')
    const actual: RawInputs = Object.create(null)
    config.fields.forEach((field,index) => {
      const elements = [...fields[index].querySelectorAll<HTMLInputElement>('input')]
      const raw = input[field.id]
      if (field.kind === 'multi' || field.kind === 'single') {
        for (const element of elements) { element.checked = raw === element.value || Array.isArray(raw) && raw.includes(element.value) }
        if (field.kind === 'multi') elements[0]?.dispatchEvent(new win.Event('change'))
        else elements.find(element => element.checked)?.dispatchEvent(new win.Event('change'))
        actual[field.id] = raw
      } else {
        const control = elements[0]
        if (field.kind === 'switch') control.checked = raw === true
        else control.value = String(raw)
        control.dispatchEvent(new win.Event('input'))
        actual[field.id] = field.kind === 'switch' ? control.checked : control.value
      }
    })
    let expected: ReturnType<typeof computeUtility> | undefined
    let problem: string | undefined
    try { expected = computeUtility(config,actual) }
    catch (cause) { problem = cause instanceof UtilityInputError ? cause.detail : (cause as Error).message }
    const submit = doc.querySelector<HTMLButtonElement>('button[type=submit]')
    if (!submit || submit.disabled) throw new Error('无法提交计算表单。')
    submit.click()
    if (problem) {
      errors++
      assert(doc.querySelector('.utility-field-error:not(:empty), .utility-error')?.textContent === problem,'错误输入未得到预期提示：' + label)
    } else if (expected) {
      const formatted = expected.value.toFixed(config.output.digits) + (config.output.unit ? ' ' + config.output.unit : '')
      assert(doc.querySelector('.utility-total')?.textContent === formatted,'计算值不一致：' + label)
      assert(doc.querySelector('.utility-grade')?.textContent === expected.category?.label,'结果分级不一致：' + label)
      if (!successes) await assertPng(player,'保存结果图片')
      successes++
    }
    button(doc,'重置输入')
    assert(!doc.querySelector('.utility-outcome')?.textContent,'重置未清除结果。')
  }
  assert(successes > 0,'正常与边界输入中没有任何一次可成功计算。')
  return record('工具输入、公式、分类、重置和 PNG',all.length > 80 ? 'warning' : 'passed',
    `验证 ${successes} 个成功计算、${errors} 个受控错误（最多 80 用例）。非法表达式、除零与越界提示参照引擎计算检查。`)
}

async function partyPlayback(player: PlayerFrame, project: ProjectFor<'party'>) {
  const { doc } = player
  const undercoverCard = doc.querySelector<HTMLButtonElement>('button[data-game="undercover"]')
  const truthDareCard = doc.querySelector<HTMLButtonElement>('button[data-game="truth-dare"]')
  const tacitCard = doc.querySelector<HTMLButtonElement>('button[data-game="tacit"]')
  const lotteryCard = doc.querySelector<HTMLButtonElement>('button[data-game="lottery"]')

  if (!undercoverCard && truthDareCard) {
    truthDareCard.click()
    assert(Boolean(doc.querySelector('.screen-truth-dare')), '点击真心话大冒险后未进入抽题界面。')
    button(doc, '💬 抽真心话')
    assert(doc.querySelector('.party-prompt-text')?.textContent?.trim(), '抽取真心话后未展示题目内容。')
    button(doc, '挑战完成（+1 分）')
    button(doc, '提前结算')
    assert(Boolean(doc.querySelector('.screen-result')), '结算后未进入聚会战报页。')
    await assertPng(player, '保存战报图片')
    button(doc, '返回百宝箱大厅')
    assert(Boolean(doc.querySelector('.screen-intro')), '返回后未回到首页。')
    return record('聚会真心话大冒险、抽题与战报 PNG', 'passed', '完成真心话大冒险抽题、计分结算、战报 PNG 生成及返回大厅校验。')
  }

  if (!undercoverCard && tacitCard) {
    tacitCard.click()
    assert(Boolean(doc.querySelector('.screen-tacit')), '点击默契挑战后未进入作答界面。')
    const firstOpt = doc.querySelector<HTMLButtonElement>('.toolbox-choice-list button')
    if (!firstOpt || firstOpt.disabled) throw new Error('默契挑战缺少可点击选项。')
    firstOpt.click()
    button(doc, '提前结算')
    assert(Boolean(doc.querySelector('.screen-result')), '结算后未进入聚会战报页。')
    await assertPng(player, '保存战报图片')
    button(doc, '返回百宝箱大厅')
    assert(Boolean(doc.querySelector('.screen-intro')), '返回后未回到首页。')
    return record('聚会默契挑战、作答与战报 PNG', 'passed', '完成默契挑战选项作答、结算、战报 PNG 生成及返回大厅校验。')
  }

  if (!undercoverCard && lotteryCard) {
    lotteryCard.click()
    assert(Boolean(doc.querySelector('.screen-lottery')), '点击随机抽签后未进入抽签界面。')
    button(doc, '🎯 抽幸运玩家')
    assert(doc.querySelector('.lottery-display')?.textContent?.trim(), '随机抽签界面缺少结果展示区。')
    button(doc, '返回百宝箱大厅')
    assert(Boolean(doc.querySelector('.screen-intro')), '返回后未回到首页。')
    return record('聚会随机抽签与大厅返回', 'passed', '完成随机抽签启动、抽选交互及返回大厅校验。')
  }

  if (undercoverCard) undercoverCard.click()
  else {
    const startBtn = doc.querySelector<HTMLButtonElement>('button[data-action="start-deal"]')
      ?? [...doc.querySelectorAll<HTMLButtonElement>('button')].find(item => /^(?:开始发牌|线下单机发牌)/.test(item.textContent ?? ''))
    if (!startBtn || startBtn.disabled) throw new Error('无法执行操作：开始发牌')
    startBtn.click()
  }
  let dealt = 0
  while (doc.querySelector('.screen-deal') && dealt < project.config.maxPlayers + 2) {
    button(doc, '查看我的隐藏身份')
    assert(doc.querySelector('.party-role-title')?.textContent?.trim(), '隐藏身份卡片未展示角色。')
    const nextBtn = [...doc.querySelectorAll<HTMLButtonElement>('button')].find(item => !item.disabled && /^隐藏并/.test(item.textContent ?? ''))
    if (!nextBtn) throw new Error('缺少隐藏并传递给下一位按钮。')
    nextBtn.click()
    dealt++
  }
  assert(Boolean(doc.querySelector('.screen-round')), '完成发牌后未进入回合界面。')
  assert(Boolean(doc.querySelector('.party-clock')?.textContent?.trim()), '回合界面缺少倒计时显示。')
  button(doc, '提前结算')
  assert(Boolean(doc.querySelector('.screen-result')), '结算后未进入聚会战报页。')
  await assertPng(player, '保存战报图片')
  const backBtn = [...doc.querySelectorAll<HTMLButtonElement>('button')].find(item => !item.disabled && /^(?:调整人数|返回百宝箱大厅)$/.test(item.textContent ?? ''))
  if (!backBtn) throw new Error('缺少返回首页/大厅按钮。')
  backBtn.click()
  assert(Boolean(doc.querySelector('.screen-intro')), '返回后未回到首页。')
  return record('聚会发牌、隐藏身份、回合与战报 PNG', 'passed', `完成 ${dealt} 位玩家传阅发牌、回合展示、胜负结算及战报 PNG 生成。`)
}

async function customPlayback(player: PlayerFrame, project: ProjectFor<'custom'>) {
  const { doc, win } = player
  const startEl = doc.querySelector<HTMLElement>('[data-gyy-page="start"]')
  assert(Boolean(startEl), '自定义 HTML 缺少开始页标记 data-gyy-page="start"。')
  assert(typeof (win as unknown as { MPF?: unknown }).MPF === 'object', '工厂运行时 window.MPF 未正确注入。')
  const overflowStart = doc.documentElement.scrollWidth - win.innerWidth
  assert(overflowStart <= 4, `手机端（${win.innerWidth}px）开始页存在横向溢出（超出 ${overflowStart}px）。`)

  const hasResult = Boolean(doc.querySelector('[data-gyy-page="result"]'))
  if (project.config.category === 'quiz') {
    assert(hasResult, '互动测试类自定义 HTML 必须包含结果页标记 data-gyy-page="result"。')
  }
  if (hasResult) {
    win.postMessage('mpf:result', '*')
    await new Promise(resolve => setTimeout(resolve, 120))
    const overflowResult = doc.documentElement.scrollWidth - win.innerWidth
    assert(overflowResult <= 4, `手机端（${win.innerWidth}px）结果页存在横向溢出（超出 ${overflowResult}px）。`)
  }
  win.postMessage('mpf:reset', '*')
  await new Promise(resolve => setTimeout(resolve, 60))
  const kb = Math.max(1, Math.round(new TextEncoder().encode(project.config.html).length / 1024))
  return record(
    '自定义 HTML 沙盒运行、页面标记与手机适配',
    'passed',
    `单文件体积 ${kb} KB，断网 CSP 下无 JS 报错，已验证 start${hasResult ? '/result' : ''} 页面切换且手机视口无横向溢出。`,
  )
}

export function supplementalChecks(project: Project, html: string) {
  const checks: QACheck[] = []
  const seen = new Map<string,string>()
  const walk = (value: unknown, path: string) => {
    if (typeof value === 'string') {
      if (path.endsWith('.id') && (!value.trim() || /[\s\x00-\x1f]/.test(value))) checks.push(record('ID 格式','warning',path + ' 含空白或控制字符。',path,'配置引用','统一使用简洁、稳定的 ID，再核对关联。'))
      if (value.startsWith('data:')) return
      if (/(?:javascript|vbscript)\s*:/i.test(value)) checks.push(record('链接安全','warning',path + ' 包含脚本协议文本。',path,'产品文案','删除或改写为正常说明。'))
      for (const url of value.match(/https?:\/\/[^\s"'，。<>]+/gi) ?? []) {
        try { const parsed = new URL(url); if (!parsed.hostname.includes('.')) throw new Error() }
        catch { checks.push(record('链接格式','warning',path + ' 疑似无效链接。',path,'文案中的链接','检查链接的拼写。')) }
      }
      if (/\.(?:title|story|text|label|name)$/.test(path) && (path.includes('questions.') || path.includes('results.') || path.includes('nodes.'))) {
        const short = value.normalize('NFKC').replace(/[\p{P}\p{Z}\s]/gu,'').toLowerCase()
        const key = path.split('.').at(-1) + ':' + short
        if (short.length >= 5 && seen.has(key)) checks.push(record('内容重复','warning',path + ' 与 ' + seen.get(key) + ' 重复。',path,'内容区分度','改写重复内容，或确认复用确有必要。'))
        if (short.length >= 5) seen.set(key,path)
      }
    } else if (value && typeof value === 'object') for (const [key,entry] of Object.entries(value)) walk(entry,path+'.'+key)
  }
  walk(runtimeProduct<Project['config']>(project),'产品')
  const doc = new DOMParser().parseFromString(html,'text/html')
  const styles = [...doc.querySelectorAll('style')].map(sheet => sheet.textContent).join('\n')
  const csp = doc.querySelector('meta[http-equiv=Content-Security-Policy]')?.getAttribute('content') ?? ''
  const resourceProblem = [...doc.querySelectorAll('[src],link[href],[srcset],[poster],object,embed,iframe,base')].some(node => {
    const url = node.getAttribute('src') ?? node.getAttribute('href')
    return !url?.startsWith('data:') || Boolean(node.getAttribute('srcset'))
  }) || /@import\b|url\(\s*["']?(?!data:|#|["'])[^)]+\)/i.test(styles)
  const configRaw = doc.querySelector('#product-config[type="application/json"]')?.textContent
  let liveOrigin = ''
  if (configRaw) {
    try {
      const parsed = JSON.parse(configRaw) as { live?: { origin?: string } }
      liveOrigin = normalizeLiveOrigin(parsed?.live?.origin)
    } catch { liveOrigin = '' }
  }
  const connectDirectives = csp.split(';').map(part => part.trim()).filter(part => /^connect-src\b/i.test(part))
  const connectValid = connectDirectives.length === 0 || (
    Boolean(liveOrigin) &&
    connectDirectives.length === 1 &&
    connectDirectives[0] === `connect-src ${liveOrigin}`
  )
  const hasEntry = project.engineId === 'custom'
    ? Boolean(doc.body && doc.body.children.length > 0)
    : Boolean(doc.querySelector('#app'))
  const offline = !resourceProblem && csp.includes("default-src 'none'") && connectValid &&
    Boolean(doc.querySelector('#product-config[type="application/json"]')) && hasEntry &&
    [...doc.scripts].some(script => !script.type && script.textContent?.trim())
  checks.unshift(record('离线 HTML 依赖',offline ? 'passed' : 'error',
    offline ? '运行时、样式及配置均内嵌，CSP 禁止外部网络依赖。' : '外部引用、CSP 或必需入口未通过检查。',
    '检查导出文件的 script、style、资源地址和 CSP。','买家 HTML','使用同一导出器重建文件，移除外部依赖。'))
  return checks
}

export async function runQuality(project: Project): Promise<Report> {
  const html = buildProductHtml(project)
  const [issues,projectFingerprint] = await Promise.all([checkProject(project),sha256(html)])
  const checks = supplementalChecks(project,html)
  const report = { ...recordId(),productId:project.id,projectFingerprint,createdAt:now(),checks }
  checks.push(record('引擎配置及图片',issues.some(issue => issue.level === 'error') ? 'error' : issues.length ? 'warning' : 'passed',
    issues.length ? `记录 ${issues.length} 项引擎或资源问题。` : 'Schema、引擎规则、资源引用及图片解码均通过。'))
  for (const issue of issues) checks.push(record(issue.section,issue.level,issue.message,
    '编辑器 → ' + issue.section + (issue.target ? ' → ' + issue.target : ''),issue.section,'按问题说明修正对应字段，再运行 QA。'))
  if (hasErrors(report)) {
    checks.push(record('播放器启动及网络隔离','skipped','请修复阻断性问题后重新检查。'))
    return report
  }
  let player: PlayerFrame | undefined
  try {
    player = await openPlayerFrame(project,html)
    if (project.engineId !== 'custom') assert(heading(player.doc),'导出播放器未渲染首页。')
    const check = project.engineId === 'quiz' ? await quizPlayback(player,project) :
      project.engineId === 'story' ? await storyPlayback(player,project) :
      project.engineId === 'party' ? await partyPlayback(player,project) :
      project.engineId === 'custom' ? await customPlayback(player,project) : await utilityPlayback(player,project)
    checks.push(check)
    assert(!player.diagnostics.faults.length,player.diagnostics.faults.join('；'))
    checks.push(record('播放器启动及网络隔离','passed','真实播放器在断网 CSP 的本地 iframe 完成交互，未观察到脚本或资源错误。正式 file:// 回归由浏览器测试执行。'))
  } catch (cause) {
    checks.push(record('播放器启动及网络隔离','error',(cause as Error).message,
      '打开播放器预览，重复相同答题、剧情分支或表单操作。','买家交互与离线使用','检查配置对应路径，查看浏览器控制台后重新检查。'))
  } finally { player?.close() }
  return report
}
