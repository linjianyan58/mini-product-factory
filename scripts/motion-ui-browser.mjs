import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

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

const reviewDir = join(process.cwd(), 'output', 'motion-review')
await mkdir(reviewDir, { recursive: true })
const scratch = await mkdtemp(join(tmpdir(), 'mpf-motion-ui-'))
const browser = await chromium.launch({ executablePath, headless: true })
const fixtures = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })

const errors = []
const externalRequests = []

async function openOffline(context, html, filename) {
  const filePath = join(scratch, filename)
  await writeFile(filePath, html, 'utf8')
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`${filename}: ${error.message}`))
  page.on('request', request => {
    if (/^https?:/i.test(request.url())) externalRequests.push(`${filename}: ${request.url()}`)
  })
  await page.goto(pathToFileURL(filePath).href)
  return page
}

try {
  const { themes } = await fixtures.ssrLoadModule('/src/data/themes/index.ts')
  const { migrateQuiz } = await fixtures.ssrLoadModule('/src/core/project.ts')
  const { sampleProduct } = await fixtures.ssrLoadModule('/src/data/demo/index.ts')
  const { adventureProduct, cyberMysteryProduct } = await fixtures.ssrLoadModule('/src/data/templates/story.ts')
  const { bmiProduct } = await fixtures.ssrLoadModule('/src/data/templates/utility.ts')
  const { buildProductHtml } = await fixtures.ssrLoadModule('/src/core/export.ts')

  const phoneContext = await browser.newContext({
    offline: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
  })

  async function completeQuiz(page, optionChooser = i => i % 4) {
    await page.getByRole('button', { name: '查看测试说明' }).click()
    await page.getByRole('button', { name: '开始答题' }).click()
    const total = await page.evaluate(() => JSON.parse(document.querySelector('#product-config').textContent).config.questions.length)
    for (let i = 0; i < total; i++) {
      await page.getByRole('radio').nth(optionChooser(i)).check()
      await page.getByRole('button', { name: i === total - 1 ? '提交并查看结果' : '下一题', exact: true }).click()
    }
    return total
  }

  // 1. Quiz directional navigation, stagger, beat-2 count-up & save CTA checks (archive & dopamine)
  for (const themeId of ['archive', 'dopamine']) {
    const quiz = migrateQuiz(sampleProduct())
    quiz.theme = structuredClone(themes.find(t => t.id === themeId))
    const page = await openOffline(phoneContext, buildProductHtml(quiz), `quiz-${themeId}.html`)

    await page.getByRole('button', { name: '查看测试说明' }).click()
    await page.getByRole('button', { name: '开始答题' }).click()

    const staggerVals = await page.locator('.option').evaluateAll(els =>
      els.map(el => el.style.getPropertyValue('--stagger-index').trim()),
    )
    assert.deepEqual(staggerVals, ['0', '1', '2', '3'])
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))

    if (themeId === 'archive') {
      const startNav = await page.locator('.screen-question').evaluate(el => ({
        nav: el.dataset.nav,
        anim: getComputedStyle(el).animationName,
      }))
      assert.equal(startNav.nav, 'forward')
      assert.ok(startNav.anim.includes('page-forward'), `expected page-forward, got ${startNav.anim}`)

      await page.getByRole('radio').first().check()
      await page.getByRole('button', { name: '下一题', exact: true }).click()
      const nextNav = await page.locator('.screen-question').evaluate(el => ({
        nav: el.dataset.nav,
        anim: getComputedStyle(el).animationName,
      }))
      assert.equal(nextNav.nav, 'forward')
      assert.ok(nextNav.anim.includes('page-forward'), `expected page-forward, got ${nextNav.anim}`)

      await page.getByRole('button', { name: '上一题', exact: true }).click()
      const backNav = await page.locator('.screen-question').evaluate(el => ({
        nav: el.dataset.nav,
        anim: getComputedStyle(el).animationName,
      }))
      assert.equal(backNav.nav, 'back')
      assert.ok(backNav.anim.includes('page-back'), `expected page-back, got ${backNav.anim}`)
    }

    if (themeId === 'dopamine') {
      await page.waitForTimeout(450)
      await page.screenshot({ path: join(reviewDir, 'quiz-question-mobile.png') })
    }

    const total = await page.evaluate(() => JSON.parse(document.querySelector('#product-config').textContent).config.questions.length)
    for (let i = 0; i < total; i++) {
      await page.getByRole('radio').nth(i % 4).check()
      await page.getByRole('button', { name: i === total - 1 ? '提交并查看结果' : '下一题', exact: true }).click()
    }

    // Immediate DOM invariant check before animation ends
    const immediateScore = await page.locator('.report-match strong').textContent()
    assert.match(immediateScore, /^\d+\.\d$/)
    assert.equal(await page.locator('.save-cta').count(), 1)

    // Wait for count-up and bar-charge animations to complete cleanly
    await page.waitForFunction(() => document.querySelectorAll('.count-up, [data-count-display]').length === 0, null, { timeout: 2500 })
    await page.waitForTimeout(100)
    assert.equal(await page.locator('.count-up').count(), 0)
    assert.equal(await page.locator('[data-count-display]').count(), 0)
    assert.equal(await page.locator('.report-match strong').textContent(), immediateScore)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))

    if (themeId === 'archive') {
      await page.screenshot({ path: join(reviewDir, 'quiz-result-mobile.png'), fullPage: true })
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.waitForTimeout(100)
      await page.screenshot({ path: join(reviewDir, 'quiz-result-desktop.png'), fullPage: true })
    }
    await page.close()
  }

  // 2. Story HUD up/down stat deltas & ending CTA (adventureProduct on tarot & cyberMysteryProduct on cyber)
  const story = adventureProduct()
  story.theme = structuredClone(themes.find(t => t.id === 'tarot'))
  const storyPage = await openOffline(phoneContext, buildProductHtml(story), 'story-delta.html')
  await storyPage.getByRole('button', { name: '进入剧情' }).click()
  await storyPage.getByRole('button', { name: '继续剧情' }).click()
  assert.equal(await storyPage.locator('.story-stat-delta').count(), 0)
  await storyPage.getByRole('button', { name: /走高处旧栈道/ }).click()

  const deltas = await storyPage.locator('.story-stat[data-delta="up"] .story-stat-delta').allTextContents()
  assert.deepEqual(deltas, ['+1', '+5'])
  assert.ok(await storyPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await storyPage.waitForTimeout(550)
  await storyPage.screenshot({ path: join(reviewDir, 'story-delta-mobile.png') })

  await storyPage.getByRole('button', { name: /停下用草木灰替木盒除湿/ }).click()
  await storyPage.getByRole('button', { name: '继续剧情' }).click()
  assert.equal(await storyPage.locator('.screen-result.screen-ending').count(), 1)
  assert.equal(await storyPage.locator('.save-cta').count(), 1)
  await storyPage.close()

  const downStory = cyberMysteryProduct()
  downStory.theme = structuredClone(themes.find(t => t.id === 'cyber'))
  const downStoryPage = await openOffline(phoneContext, buildProductHtml(downStory), 'story-down-delta.html')
  await downStoryPage.getByRole('button', { name: '进入剧情' }).click()
  await downStoryPage.getByRole('button', { name: '继续剧情' }).click()
  await downStoryPage.getByRole('button', { name: /接入星盘读取棱镜表层索引/ }).click()
  assert.deepEqual(await downStoryPage.locator('.story-stat[data-delta="down"] .story-stat-delta').allTextContents(), ['-10'])
  assert.ok((await downStoryPage.locator('.story-stat[data-delta="down"]').evaluate(el => getComputedStyle(el).animationName)).includes('stat-shake'))
  await downStoryPage.close()

  // 3. Utility result unfold, count-up, meter sweep, save CTA & stale feedback (bmiProduct on cyber)
  const utility = bmiProduct()
  utility.theme = structuredClone(themes.find(t => t.id === 'cyber'))
  const utilityPage = await openOffline(phoneContext, buildProductHtml(utility), 'utility-cyber.html')
  await utilityPage.getByRole('button', { name: '计算结果' }).click()
  const immediateTotal = await utilityPage.locator('.utility-total').textContent()
  assert.match(immediateTotal, /^\d+\.\d$/)
  assert.equal(await utilityPage.locator('.utility-outcome').getAttribute('data-state'), 'ready')
  assert.equal(await utilityPage.locator('.save-cta').count(), 1)
  await utilityPage.waitForFunction(() => document.querySelectorAll('.count-up, [data-count-display]').length === 0, null, { timeout: 2500 })
  await utilityPage.waitForTimeout(100)
  assert.equal(await utilityPage.locator('.count-up').count(), 0)
  assert.equal(await utilityPage.locator('.utility-total').textContent(), immediateTotal)
  assert.ok(await utilityPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await utilityPage.screenshot({ path: join(reviewDir, 'utility-ready-mobile.png'), fullPage: true })

  await utilityPage.locator('input[name="weight"]').fill('72')
  assert.equal(await utilityPage.locator('.utility-outcome').getAttribute('data-state'), 'stale')
  assert.match(await utilityPage.locator('.utility-feedback').textContent(), /输入已修改/)
  await utilityPage.screenshot({ path: join(reviewDir, 'utility-stale-mobile.png'), fullPage: true })
  await utilityPage.close()

  // 4. Verify all 10 built-in themes display distinct kinetic signatures on the Quiz result page
  const themeSignatures = [
    {
      id: 'archive',
      motion: 'immersive',
      screenshot: false,
      check: m => m.badgeAnim.includes('archive-seal-stamp') && m.h1Anim.includes('archive-ink-reveal'),
    },
    {
      id: 'tarot',
      motion: 'immersive',
      screenshot: 'tarot-result-mobile.png',
      check: m => m.badgeAnim.includes('tarot-sigil-unveil') && m.frameAnim.includes('tarot-card-reveal'),
    },
    {
      id: 'pixel',
      motion: 'gentle',
      screenshot: 'pixel-result-mobile.png',
      check: m => m.badgeAnim.includes('pixel-badge-pop') && m.fillTiming.startsWith('steps('),
    },
    {
      id: 'cyber',
      motion: 'gentle',
      screenshot: 'cyber-result-mobile.png',
      check: m => m.badgeAnim.includes('cyber-lock-in') && m.h1AfterAnim.includes('cyber-cursor-blink') && m.fillTiming.startsWith('steps('),
    },
    {
      id: 'dopamine',
      motion: 'gentle',
      screenshot: 'dopamine-result-mobile.png',
      check: m => m.badgeAnim.includes('dopamine-sticker-slap') && m.chipAnim.includes('dopamine-chip-pop'),
    },
    {
      id: 'illustrated',
      motion: 'gentle',
      screenshot: false,
      check: m => m.badgeAnim.includes('illustrated-jelly-pop') && m.chipAnim.includes('illustrated-jelly-pop'),
    },
    {
      id: 'editorial',
      motion: 'gentle',
      screenshot: 'editorial-result-mobile.png',
      check: m => m.badgeAnim.includes('editorial-rule-in') && m.h1Anim.includes('editorial-type-reveal') && m.coverAnim.includes('editorial-curtain') && m.ctaAfterContent === 'none',
    },
    {
      id: 'kinfolk',
      motion: 'gentle',
      screenshot: false,
      check: m => m.coverAnim.includes('kinfolk-film-develop') && m.badgeDuration === '0.62s' && m.ctaAfterContent === 'none',
    },
    {
      id: 'botanical',
      motion: 'gentle',
      screenshot: 'botanical-result-mobile.png',
      check: m => m.badgeAnim.includes('botanical-dew-in') && m.frameAnim.includes('botanical-bloom'),
    },
    {
      id: 'modern',
      motion: 'gentle',
      screenshot: 'modern-result-mobile.png',
      check: m => m.badgeAnim.includes('modern-grid-snap') && m.chipAnim.includes('modern-grid-snap'),
    },
  ]

  let qLen = 0
  for (const spec of themeSignatures) {
    const quiz = migrateQuiz(sampleProduct())
    const preset = themes.find(t => t.id === spec.id)
    assert.ok(preset, `missing preset ${spec.id}`)
    assert.equal(preset.tokens.motion, spec.motion, `${spec.id} motion preset mismatch`)
    quiz.theme = structuredClone(preset)
    const page = await openOffline(phoneContext, buildProductHtml(quiz), `theme-${spec.id}.html`)
    qLen = await completeQuiz(page, () => 0)
    const meta = await page.evaluate(() => {
      const badge = document.querySelector('.report-match')
      const h1 = document.querySelector('.screen-result h1')
      const frame = document.querySelector('.screen-result .cover-frame')
      const cover = document.querySelector('.screen-result .cover')
      const fill = document.querySelector('.dimension-fill')
      const chip = document.querySelector('.keywords li')
      const cta = document.querySelector('.save-cta')
      return {
        visualStyle: document.body.dataset.visualStyle,
        motion: document.body.dataset.motion,
        badgeAnim: badge ? getComputedStyle(badge).animationName : '',
        badgeDuration: badge ? getComputedStyle(badge).animationDuration : '',
        h1Anim: h1 ? getComputedStyle(h1).animationName : '',
        h1AfterAnim: h1 ? getComputedStyle(h1, '::after').animationName : '',
        frameAnim: frame ? getComputedStyle(frame).animationName : '',
        coverAnim: cover ? getComputedStyle(cover).animationName : '',
        fillTiming: fill ? getComputedStyle(fill).animationTimingFunction : '',
        chipAnim: chip ? getComputedStyle(chip).animationName : '',
        ctaAfterContent: cta ? getComputedStyle(cta, '::after').content : '',
      }
    })
    assert.equal(meta.visualStyle, spec.id)
    assert.equal(meta.motion, spec.motion)
    assert.ok(spec.check(meta), `theme ${spec.id} signature check failed: ${JSON.stringify(meta)}`)
    await page.waitForFunction(() => document.querySelectorAll('.count-up, [data-count-display]').length === 0, null, { timeout: 2500 })
    await page.waitForTimeout(100)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${spec.id} overflowed`)
    if (spec.screenshot) {
      await page.screenshot({ path: join(reviewDir, spec.screenshot), fullPage: true })
    }
    await page.close()
  }

  // 5. Verify explicit motion: 'none' and prefers-reduced-motion: 'reduce' skip count-up and result badge animations
  const noMotionQuiz = migrateQuiz(sampleProduct())
  noMotionQuiz.theme = structuredClone(themes.find(t => t.id === 'pixel'))
  noMotionQuiz.theme.tokens.motion = 'none'
  const noMotionPage = await openOffline(phoneContext, buildProductHtml(noMotionQuiz), 'pixel-none.html')
  await completeQuiz(noMotionPage, () => 0)
  assert.equal(await noMotionPage.locator('.count-up, [data-count-display]').count(), 0)
  assert.equal(await noMotionPage.locator('.report-match').evaluate(el => getComputedStyle(el).animationName), 'none')
  await noMotionPage.close()
  await phoneContext.close()

  const reducedContext = await browser.newContext({
    offline: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  const archiveReduced = migrateQuiz(sampleProduct())
  const reducedPage = await openOffline(reducedContext, buildProductHtml(archiveReduced), 'reduced.html')
  await reducedPage.getByRole('button', { name: '查看测试说明' }).click()
  await reducedPage.getByRole('button', { name: '开始答题' }).click()
  for (let i = 0; i < qLen; i++) {
    await reducedPage.getByRole('radio').first().check()
    await reducedPage.getByRole('button', { name: i === qLen - 1 ? '提交并查看结果' : '下一题', exact: true }).click()
  }
  assert.equal(await reducedPage.locator('.count-up, [data-count-display]').count(), 0)
  await reducedPage.close()
  await reducedContext.close()

  assert.deepEqual(externalRequests, [])
  assert.deepEqual(errors, [])
  console.log(`动效与界面质感浏览器检查通过！审查目录：${reviewDir}`)
} finally {
  await fixtures.close()
  await browser.close()
  await rm(scratch, { recursive: true, force: true })
}
