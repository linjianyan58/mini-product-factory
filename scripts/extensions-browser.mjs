import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const outDir = resolve('output/extensions-review')
await mkdir(outDir, { recursive: true })
const scratch = await mkdtemp(join(tmpdir(), 'mpf-extensions-'))
const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })

const [{ buildProductHtml }, { migrateQuiz }, { sampleProduct }, { themePreset }, { budgetProduct }, { undercoverTeaPartyProduct }, { partyToolboxProduct }] = await Promise.all([
  vite.ssrLoadModule('/src/core/export.ts'),
  vite.ssrLoadModule('/src/core/project.ts'),
  vite.ssrLoadModule('/src/data/demo/index.ts'),
  vite.ssrLoadModule('/src/data/themes/index.ts'),
  vite.ssrLoadModule('/src/data/templates/utility.ts'),
  vite.ssrLoadModule('/src/data/templates/party.ts'),
  vite.ssrLoadModule('/src/data/templates/party-toolbox.ts'),
])

const browser = await chromium.launch({ executablePath: chrome, headless: true })

async function openOffline(name, html, viewport = { width: 430, height: 932 }) {
  const filePath = join(scratch, `${name}.html`)
  await writeFile(filePath, html, 'utf8')
  const context = await browser.newContext({ viewport, acceptDownloads: true })
  const page = await context.newPage()
  const externalRequests = []
  const errors = []
  page.on('request', req => {
    const url = req.url()
    if (!url.startsWith('file:') && !url.startsWith('data:') && !url.startsWith('blob:')) externalRequests.push(url)
  })
  page.on('pageerror', err => errors.push(err.message))
  await page.goto(pathToFileURL(filePath).href, { waitUntil: 'load' })
  return { context, page, externalRequests, errors }
}

async function verifyPngDownload(page, buttonLabel) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: buttonLabel }).click(),
  ])
  const pngPath = join(scratch, `${Date.now()}-${download.suggestedFilename()}`)
  await download.saveAs(pngPath)
  const buf = await readFile(pngPath)
  assert.equal(buf[0], 0x89, 'PNG signature byte 0')
  assert.equal(buf[1], 0x50, 'PNG signature byte 1')
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  assert.equal(width, 1080, 'Share poster width should be 1080')
  assert.equal(height, 1440, 'Share poster height should be 1440')
}

try {
  // 1. Quiz (前世档案馆) on codex theme: SVG Radar Chart + Story Fragment Composer + Offline PNG
  const archiveCodex = { ...migrateQuiz(sampleProduct()), theme: themePreset('codex') }
  const quizHtml = buildProductHtml(archiveCodex)
  const quizSession = await openOffline('archive-codex', quizHtml)
  const answerRun = async (q4OptionIndex, defaultOptionIndex) => {
    await quizSession.page.getByRole('button', { name: '查看测试说明' }).click()
    await quizSession.page.getByRole('button', { name: '开始答题' }).click()
    for (let i = 0; i < 12; i++) {
      const idx = i === 3 ? q4OptionIndex : defaultOptionIndex
      await quizSession.page.locator('.options input[type=radio]').nth(idx).check()
      const btnName = i === 11 ? '提交并查看结果' : '下一题'
      await quizSession.page.getByRole('button', { name: btnName }).click()
    }
    await quizSession.page.locator('.dimension-radar svg.radar-svg').waitFor()
    const radarPolygon = await quizSession.page.locator('.dimension-radar .radar-area').getAttribute('points')
    assert.ok(radarPolygon && radarPolygon.split(' ').length >= 5, 'Radar polygon should have 5 vertices')
    const fragmentTitles = await quizSession.page.locator('.composed-story .composed-fragment h3').allTextContents()
    assert.equal(fragmentTitles.length, 4, 'Should compose 4 story fragments')
    return fragmentTitles
  }

  const fragmentsA = await answerRun(2, 0) // q4 -> o3 (夹叶古图)
  assert.ok(fragmentsA.some(t => t.includes('夹叶古图')), `Expected 夹叶古图 in ${fragmentsA.join(', ')}`)
  await verifyPngDownload(quizSession.page, '保存结果图片')
  await quizSession.page.screenshot({ path: join(outDir, 'quiz-codex-result.png'), fullPage: true })

  await quizSession.page.getByRole('button', { name: '重新测试' }).click()
  const fragmentsB = await answerRun(1, 1) // q4 -> o2 (手抄医册)
  assert.ok(fragmentsB.some(t => t.includes('手抄医册')), `Expected 手抄医册 in ${fragmentsB.join(', ')}`)
  assert.notDeepEqual(fragmentsA, fragmentsB, 'Different answers must compose different story fragments')
  assert.deepEqual(quizSession.externalRequests, [], 'Quiz HTML must be strictly offline')
  assert.deepEqual(quizSession.errors, [], 'Quiz HTML must have zero runtime errors')
  await quizSession.context.close()
  console.log('✓ Quiz (前世档案馆 + codex 主题): SVG 雷达图、动态故事片段拼接、1080×1440 离线分享图通过')

  // 2. Utility (周末旅行预算) on modern theme: Real-Time Calculation + SVG Chart + Offline PNG
  const budgetModern = { ...budgetProduct(), theme: themePreset('modern') }
  const utilityHtml = buildProductHtml(budgetModern)
  const utilitySession = await openOffline('budget-modern', utilityHtml)
  await utilitySession.page.locator('.utility-total').waitFor()
  const initialTotal = (await utilitySession.page.locator('.utility-total').textContent())?.trim()
  assert.equal(initialTotal, '550 元', 'Live calculation should render initial result automatically')
  await utilitySession.page.locator('input[name="transport"]').fill('1000')
  const updatedTotal = (await utilitySession.page.locator('.utility-total').textContent())?.trim()
  assert.equal(updatedTotal, '150 元', 'Live calculation should update result immediately without clicking submit')
  const barCount = await utilitySession.page.locator('.utility-chart svg.utility-chart-svg .utility-bar-fill').count()
  assert.ok(barCount >= 2, 'Utility SVG comparison bar chart should render >= 2 bars')
  await verifyPngDownload(utilitySession.page, '保存结果图片')
  await utilitySession.page.screenshot({ path: join(outDir, 'utility-modern-live.png'), fullPage: true })
  assert.deepEqual(utilitySession.externalRequests, [], 'Utility HTML must be strictly offline')
  assert.deepEqual(utilitySession.errors, [], 'Utility HTML must have zero runtime errors')
  await utilitySession.context.close()
  console.log('✓ Utility (周末旅行预算 + modern 主题): 实时计算、SVG 对比柱状图、1080×1440 离线分享图通过')

  // 3. Party Game (茶席谁是卧底) on tabletop theme: Roles + Hidden Deal + Deck + Timer + Vote + Settlement + PNG
  const teaParty = undercoverTeaPartyProduct()
  const partyHtml = buildProductHtml(teaParty)
  const partySession = await openOffline('party-tabletop', partyHtml)
  await partySession.page.locator('.screen-intro').waitFor()
  await partySession.page.screenshot({ path: join(outDir, 'party-tabletop-intro.png'), fullPage: true })
  await partySession.page.getByRole('button', { name: '开始发牌' }).click()

  // Pass-the-phone deal for all 4 players
  for (let i = 0; i < 4; i++) {
    await partySession.page.getByRole('button', { name: '查看我的隐藏身份' }).click()
    const roleTitle = (await partySession.page.locator('.party-role-title').textContent())?.trim()
    assert.ok(roleTitle, `Player ${i + 1} should see assigned role`)
    if (i === 0) await partySession.page.screenshot({ path: join(outDir, 'party-tabletop-deal.png'), fullPage: true })
    await partySession.page.locator('button', { hasText: /^隐藏并/ }).click()
  }

  // Round phase: random prompt deck + skip + countdown timer
  await partySession.page.locator('.screen-round').waitFor()
  const promptBefore = (await partySession.page.locator('.party-prompt-text').textContent())?.trim()
  await partySession.page.getByRole('button', { name: '换一题' }).click()
  const promptAfter = (await partySession.page.locator('.party-prompt-text').textContent())?.trim()
  assert.notEqual(promptAfter, promptBefore, 'Skip prompt should draw a different card')

  const clockBefore = (await partySession.page.locator('.party-clock').textContent())?.trim()
  await partySession.page.getByRole('button', { name: '开始计时' }).click()
  await partySession.page.waitForTimeout(1250)
  const clockAfter = (await partySession.page.locator('.party-clock').textContent())?.trim()
  assert.notEqual(clockAfter, clockBefore, `Countdown timer should tick (${clockBefore} -> ${clockAfter})`)
  await partySession.page.getByRole('button', { name: '暂停计时' }).click()
  await partySession.page.screenshot({ path: join(outDir, 'party-tabletop-round.png'), fullPage: true })

  // Vote / settle to result screen
  await partySession.page.getByRole('button', { name: '提前结算' }).click()
  await partySession.page.locator('.screen-result').waitFor()
  const revealCards = await partySession.page.locator('.party-reveal-card').count()
  assert.equal(revealCards, 4, 'Result screen should reveal all 4 players hidden roles')
  await verifyPngDownload(partySession.page, '保存战报图片')
  await partySession.page.screenshot({ path: join(outDir, 'party-tabletop-result.png'), fullPage: true })
  assert.deepEqual(partySession.externalRequests, [], 'Party HTML must be strictly offline')
  assert.deepEqual(partySession.errors, [], 'Party HTML must have zero runtime errors')
  await partySession.context.close()
  console.log('✓ Party Game (茶席谁是卧底 + tabletop 主题): 发牌、隐藏身份、随机题库、倒计时、胜负结算与离线分享图通过')

  // 4. 4-in-1 Party Toolbox (聚会游戏百宝箱): All 4 sub-games in a single offline HTML
  const toolbox = partyToolboxProduct()
  const toolboxHtml = buildProductHtml(toolbox)
  const tbSession = await openOffline('party-toolbox-4in1', toolboxHtml)
  await tbSession.page.locator('.toolbox-grid .toolbox-card').first().waitFor()
  assert.equal(await tbSession.page.locator('.toolbox-grid .toolbox-card').count(), 4, 'Toolbox lobby should show 4 games')
  await tbSession.page.screenshot({ path: join(outDir, 'toolbox-lobby.png'), fullPage: true })

  // 4a. Truth or Dare
  await tbSession.page.locator('button[data-game="truth-dare"]').click()
  await tbSession.page.getByRole('button', { name: /抽真心话/ }).click()
  const tdPrompt = (await tbSession.page.locator('.party-prompt-text').textContent())?.trim()
  assert.ok(tdPrompt && tdPrompt.length > 4, 'Truth or Dare should draw a prompt')
  await tbSession.page.getByRole('button', { name: '挑战完成（+1 分）' }).click()
  await tbSession.page.getByRole('button', { name: '提前结算' }).click()
  await tbSession.page.locator('.screen-result').waitFor()
  await verifyPngDownload(tbSession.page, '保存战报图片')
  await tbSession.page.getByRole('button', { name: '返回百宝箱大厅' }).click()

  // 4b. Tacit Challenge
  await tbSession.page.locator('button[data-game="tacit"]').click()
  for (let i = 0; i < 4; i++) {
    await tbSession.page.locator('.toolbox-choice-list button').first().click()
  }
  await tbSession.page.getByText(/全员满分默契/).waitFor()
  await tbSession.page.screenshot({ path: join(outDir, 'toolbox-tacit-reveal.png'), fullPage: true })
  await tbSession.page.getByRole('button', { name: '返回百宝箱大厅' }).click()

  // 4c. Random Lottery
  await tbSession.page.locator('button[data-game="lottery"]').click()
  await tbSession.page.getByRole('button', { name: /双抽/ }).click()
  await tbSession.page.waitForTimeout(800)
  const lotteryText = (await tbSession.page.locator('.lottery-display').textContent())?.trim()
  assert.ok(lotteryText && lotteryText.includes('🎯'), `Lottery should lock a drawn result: ${lotteryText}`)
  await tbSession.page.screenshot({ path: join(outDir, 'toolbox-lottery.png'), fullPage: true })
  await tbSession.page.getByRole('button', { name: '返回百宝箱大厅' }).click()

  // 4d. Undercover (from 60 pairs)
  await tbSession.page.locator('button[data-game="undercover"]').click()
  for (let i = 0; i < 4; i++) {
    await tbSession.page.getByRole('button', { name: '查看我的隐藏身份' }).click()
    await tbSession.page.locator('button', { hasText: /^隐藏并/ }).click()
  }
  await tbSession.page.locator('.screen-round').waitFor()
  await tbSession.page.getByRole('button', { name: '提前结算' }).click()
  await tbSession.page.locator('.screen-result').waitFor()
  assert.deepEqual(tbSession.externalRequests, [], '4-in-1 Toolbox HTML must be strictly offline')
  assert.deepEqual(tbSession.errors, [], '4-in-1 Toolbox HTML must have zero runtime errors')
  await tbSession.context.close()
  console.log('✓ Party Toolbox (4合1 聚会游戏百宝箱): 真心话大冒险、谁是卧底、默契挑战、随机抽签及离线 PNG 全部通过')
} finally {
  await browser.close()
  await vite.close()
}
