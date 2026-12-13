import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
  try { await access(candidate); executablePath = candidate; break } catch { /* check next */ }
}
assert.ok(executablePath, '找不到 Chrome/Edge，请设置 CHROME_PATH 或 EDGE_PATH。')

const reviewDir = join(process.cwd(), 'output', 'share-review')
await mkdir(reviewDir, { recursive: true })
const scratch = await mkdtemp(join(tmpdir(), 'mpf-share-bg-'))
const browser = await chromium.launch({ executablePath, headless: true })
const fixtures = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })

const errors = []
const externalRequests = []

function assertPng(buffer, width = 1080, height = 1440, label = 'PNG') {
  assert.equal(buffer.subarray(1, 4).toString(), 'PNG', `${label} 缺少 PNG 魔数`)
  assert.equal(buffer.readUint32BE(16), width, `${label} 宽度应为 ${width}`)
  assert.equal(buffer.readUint32BE(20), height, `${label} 高度应为 ${height}`)
}

async function makeSyntheticPng(page, width, height, mode) {
  return page.evaluate(({ width, height, mode }) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (mode === 'landscape-teal') {
      const grad = ctx.createLinearGradient(0, 0, width, height)
      grad.addColorStop(0, '#0c3b42')
      grad.addColorStop(1, '#146b75')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
      ctx.strokeStyle = 'rgba(134, 239, 172, 0.35)'
      ctx.lineWidth = 3
      for (let x = 60; x < width; x += 80) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke()
      }
      ctx.strokeStyle = '#a7f3d0'
      ctx.lineWidth = 6
      ctx.beginPath(); ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.25, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#ecfdf5'
      ctx.font = 'bold 44px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('LANDSCAPE 3:2', width / 2, height / 2)
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, '#4a1d1f')
      grad.addColorStop(0.5, '#8c3b2b')
      grad.addColorStop(1, '#261419')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, width, height)
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.35)'
      ctx.lineWidth = 3
      for (let y = 60; y < height; y += 80) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke()
      }
      ctx.strokeStyle = '#fde68a'
      ctx.lineWidth = 6
      ctx.beginPath(); ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.25, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#fef3c7'
      ctx.font = 'bold 44px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('PORTRAIT 2:3', width / 2, height / 2)
    }
    return canvas.toDataURL('image/png')
  }, { width, height, mode })
}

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

async function downloadResultPoster(context, html, engineId, outName) {
  const page = await openOffline(context, html, `${outName}.html`)
  if (engineId === 'quiz') {
    await page.getByRole('button', { name: '查看测试说明' }).click()
    await page.getByRole('button', { name: '开始答题' }).click()
    const total = await page.evaluate(() => JSON.parse(document.querySelector('#product-config').textContent).config.questions.length)
    for (let i = 0; i < total; i++) {
      await page.getByRole('radio').nth(i % 2).check()
      await page.getByRole('button', { name: i === total - 1 ? '提交并查看结果' : '下一题', exact: true }).click()
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '保存结果图片' }).click(),
    ])
    const dest = join(reviewDir, outName)
    await download.saveAs(dest)
    assertPng(await readFile(dest), 1080, 1440, outName)
  } else if (engineId === 'story') {
    await page.getByRole('button', { name: '进入剧情' }).click()
    await page.getByRole('button', { name: '继续剧情' }).click()
    await page.getByRole('button', { name: /自行点亮灯塔/ }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '保存结局图片' }).click(),
    ])
    const dest = join(reviewDir, outName)
    await download.saveAs(dest)
    assertPng(await readFile(dest), 1080, 1440, outName)
  } else {
    await page.getByRole('button', { name: '计算结果' }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '保存结果图片' }).click(),
    ])
    const dest = join(reviewDir, outName)
    await download.saveAs(dest)
    assertPng(await readFile(dest), 1080, 1440, outName)
  }
  await page.close()
}

try {
  const { themes } = await fixtures.ssrLoadModule('/src/data/themes/index.ts')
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

  const context = await browser.newContext({ offline: true, acceptDownloads: true, viewport: { width: 1280, height: 900 } })

  // 1. 10 themes × 3 engines = 30 real exported posters
  for (const theme of themes) {
    for (const [engineId, baseProduct] of Object.entries(samples)) {
      const html = buildProductHtml({ ...baseProduct, theme: structuredClone(theme) })
      await downloadResultPoster(context, html, engineId, `${theme.id}-${engineId}.png`)
    }
  }
  console.log('已生成 30 张 1080×1440 离线结果海报：output/share-review/<theme>-<engine>.png')

  // 2. Synthetic test images for edge cases & dual background checks
  const helperPage = await context.newPage()
  const landscapeImg = await makeSyntheticPng(helperPage, 1500, 1000, 'landscape-teal')
  const portraitImg = await makeSyntheticPng(helperPage, 1000, 1500, 'portrait-amber')
  await helperPage.close()

  // Edge case A: very long text + 4 metrics + 5 keywords
  const longQuiz = structuredClone(samples.quiz)
  longQuiz.theme = structuredClone(themes.find(t => t.id === 'editorial'))
  longQuiz.info.name = '一场跨越春夏秋冬的超长名称数字人格与生活节律深度档案测验'
  longQuiz.info.brand = '数字产品工坊 · 长文案极限排布验证出品'
  longQuiz.config.questions = [longQuiz.config.questions[0]]
  longQuiz.config.dimensions = longQuiz.config.dimensions.slice(0, 4).map((d, i) => ({
    ...d,
    name: `超长维度名称示例${i + 1}号用于检测截断`,
  }))
  longQuiz.config.results = longQuiz.config.results.map(r => ({
    ...r,
    name: '在潮湿夏夜里仍替陌生船只校准灯塔方向的守望旅人',
    subtitle: '一个同样非常长的副标题用来验证双行自动换行、字号缩放与不遮挡底部指标区',
    keywords: ['夜航守灯人', '慢节奏观察', '细微共鸣', '温和坚定', '长关键词不裁剪'],
  }))
  await downloadResultPoster(context, buildProductHtml(longQuiz), 'quiz', 'edge-long-text.png')

  // Edge case B: completely no images (tarot theme on story with long ending prose)
  const noImageStory = structuredClone(samples.story)
  noImageStory.theme = structuredClone(themes.find(t => t.id === 'tarot'))
  noImageStory.info.cover = ''
  noImageStory.theme.backgroundImage = ''
  noImageStory.theme.mobileBackgroundImage = ''
  noImageStory.config.nodes = noImageStory.config.nodes.map(n => ({ ...n, image: '' }))
  await downloadResultPoster(context, buildProductHtml(noImageStory), 'story', 'edge-no-image.png')

  // Edge case C: explicit landscape hero (1500x1000) & explicit portrait hero (1000x1500)
  const landscapeHeroQuiz = structuredClone(samples.quiz)
  landscapeHeroQuiz.theme = structuredClone(themes.find(t => t.id === 'cyber'))
  landscapeHeroQuiz.config.questions = [landscapeHeroQuiz.config.questions[0]]
  landscapeHeroQuiz.config.results = landscapeHeroQuiz.config.results.map(r => ({ ...r, image: landscapeImg }))
  await downloadResultPoster(context, buildProductHtml(landscapeHeroQuiz), 'quiz', 'edge-landscape-hero.png')

  const portraitHeroQuiz = structuredClone(samples.quiz)
  portraitHeroQuiz.theme = structuredClone(themes.find(t => t.id === 'kinfolk'))
  portraitHeroQuiz.config.questions = [portraitHeroQuiz.config.questions[0]]
  portraitHeroQuiz.config.results = portraitHeroQuiz.config.results.map(r => ({ ...r, image: portraitImg }))
  await downloadResultPoster(context, buildProductHtml(portraitHeroQuiz), 'quiz', 'edge-portrait-hero.png')

  // 3. Dual-orientation background verification in real browser
  const dualTheme = structuredClone(themes.find(t => t.id === 'archive'))
  dualTheme.backgroundImage = landscapeImg
  dualTheme.mobileBackgroundImage = portraitImg
  const dualHtml = buildProductHtml({ ...samples.story, theme: dualTheme })
  const bgPage = await openOffline(context, dualHtml, 'dual-bg-check.html')

  await bgPage.setViewportSize({ width: 1280, height: 800 })
  await bgPage.waitForTimeout(100)
  const desktopState = await bgPage.evaluate(() => ({
    bg: document.body.style.getPropertyValue('--background-image'),
    hasBg: document.body.dataset.hasBackground,
    orient: document.body.dataset.backgroundOrientation,
    bgSize: getComputedStyle(document.body).backgroundSize,
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }))
  assert.ok(desktopState.bg.includes(landscapeImg.slice(0, 64)), '横屏应加载横版背景')
  assert.equal(desktopState.hasBg, 'true')
  assert.equal(desktopState.orient, 'landscape')
  assert.equal(desktopState.bgSize, 'cover')
  assert.ok(desktopState.scrollW <= desktopState.innerW)
  await bgPage.screenshot({ path: join(reviewDir, 'bg-dual-desktop.png') })

  await bgPage.setViewportSize({ width: 390, height: 844 })
  await bgPage.waitForTimeout(100)
  const mobileState = await bgPage.evaluate(() => ({
    bg: document.body.style.getPropertyValue('--background-image'),
    orient: document.body.dataset.backgroundOrientation,
    bgSize: getComputedStyle(document.body).backgroundSize,
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }))
  assert.ok(mobileState.bg.includes(portraitImg.slice(0, 64)), '竖屏应切换至移动竖版背景')
  assert.equal(mobileState.orient, 'portrait')
  assert.equal(mobileState.bgSize, 'cover')
  assert.ok(mobileState.scrollW <= mobileState.innerW)
  await bgPage.screenshot({ path: join(reviewDir, 'bg-dual-mobile.png') })

  // Rotate back to landscape
  await bgPage.setViewportSize({ width: 844, height: 390 })
  await bgPage.waitForTimeout(100)
  const rotatedState = await bgPage.evaluate(() => ({
    bg: document.body.style.getPropertyValue('--background-image'),
    orient: document.body.dataset.backgroundOrientation,
  }))
  assert.ok(rotatedState.bg.includes(landscapeImg.slice(0, 64)), '横屏旋转后应切回横版背景')
  assert.equal(rotatedState.orient, 'landscape')
  await bgPage.close()

  // Single-image fallbacks
  const desktopOnlyTheme = structuredClone(themes.find(t => t.id === 'modern'))
  desktopOnlyTheme.backgroundImage = landscapeImg
  desktopOnlyTheme.mobileBackgroundImage = ''
  const desktopOnlyPage = await openOffline(context, buildProductHtml({ ...samples.utility, theme: desktopOnlyTheme }), 'desktop-only.html')
  await desktopOnlyPage.setViewportSize({ width: 390, height: 844 })
  await desktopOnlyPage.waitForTimeout(50)
  assert.ok((await desktopOnlyPage.evaluate(() => document.body.style.getPropertyValue('--background-image'))).includes(landscapeImg.slice(0, 64)))
  await desktopOnlyPage.close()

  const mobileOnlyTheme = structuredClone(themes.find(t => t.id === 'editorial'))
  mobileOnlyTheme.backgroundImage = ''
  mobileOnlyTheme.mobileBackgroundImage = portraitImg
  const mobileOnlyPage = await openOffline(context, buildProductHtml({ ...samples.story, theme: mobileOnlyTheme }), 'mobile-only.html')
  await mobileOnlyPage.setViewportSize({ width: 1280, height: 800 })
  await mobileOnlyPage.waitForTimeout(50)
  assert.ok((await mobileOnlyPage.evaluate(() => document.body.style.getPropertyValue('--background-image'))).includes(portraitImg.slice(0, 64)))

  // Also check transparent-screen readability on editorial at mobile portrait
  await mobileOnlyPage.setViewportSize({ width: 390, height: 844 })
  await mobileOnlyPage.waitForTimeout(50)
  const editorialScreenBg = await mobileOnlyPage.evaluate(() => getComputedStyle(document.querySelector('.screen')).backgroundColor)
  assert.notEqual(editorialScreenBg, 'rgba(0, 0, 0, 0)', '透明卡片母版叠加背景图时应启用半透明阅读底板')
  await mobileOnlyPage.screenshot({ path: join(reviewDir, 'bg-editorial-mobile-readability.png') })
  await mobileOnlyPage.close()

  // Zero-image texture preservation on cyber
  const noBgCyber = structuredClone(themes.find(t => t.id === 'cyber'))
  noBgCyber.backgroundImage = ''
  noBgCyber.mobileBackgroundImage = ''
  const noBgPage = await openOffline(context, buildProductHtml({ ...samples.utility, theme: noBgCyber }), 'no-bg-cyber.html')
  const noBgState = await noBgPage.evaluate(() => ({
    hasBg: document.body.dataset.hasBackground,
    bgVar: document.body.style.getPropertyValue('--background-image'),
    bgSize: getComputedStyle(document.body).backgroundSize,
  }))
  assert.equal(noBgState.hasBg, undefined)
  assert.equal(noBgState.bgVar, '')
  assert.match(noBgState.bgSize, /32px/, '无背景图时 cyber 应保留 32px 网格纹理')
  await noBgPage.close()

  assert.deepEqual(externalRequests, [])
  assert.deepEqual(errors, [])
  console.log(`分享海报(30+4张)与双方向背景图浏览器回归全部通过！审查目录：${reviewDir}`)
  await context.close()
} finally {
  await fixtures.close()
  await browser.close()
  await rm(scratch, { recursive: true, force: true })
}
