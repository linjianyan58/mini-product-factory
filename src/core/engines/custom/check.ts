import type { Issue } from '../../validation'
import type { RuntimeProduct } from '../definition'
import type { CustomConfig } from './schema'

const externalAttrPattern = /\b(?:src|href|poster)\s*=\s*["']\s*(https?:\/\/[^"'\s>]+|\/\/[^"'\s>]+)["']/gi
const externalCssUrlPattern = /@import\s+(?:url\()?\s*["']?(https?:\/\/[^"')\s]+|\/\/[^"')\s]+)|url\(\s*["']?(https?:\/\/[^"')\s]+|\/\/[^"')\s]+)["']?\s*\)/gi
const alertPromptPattern = /\b(?:window\.)?(?:alert|prompt)\s*\(/

export function detectCustomPages(html: string) {
  const has = (name: string) => new RegExp(`data-gyy-page\\s*=\\s*["']${name}["']`, 'i').test(html)
  return {
    start: has('start'),
    play: has('play'),
    result: has('result'),
    rules: has('rules'),
    hasGyy: /\b(?:window\.)?GYY\s*=/.test(html),
  }
}

export function checkCustom(project: RuntimeProduct<CustomConfig>): Issue[] {
  const { info, config } = project
  const issues: Issue[] = []
  const html = config.html || ''

  if (!info.name.trim()) {
    issues.push({ level: 'error', message: '请填写产品名称。', section: 'info', target: 'name' })
  }
  if (!html.trim()) {
    issues.push({ level: 'error', message: '请粘贴或上传单文件 HTML 代码。', section: 'custom-code' })
    return issues
  }

  const byteSize = new TextEncoder().encode(html).length
  if (byteSize > 3 * 1024 * 1024) {
    issues.push({
      level: 'warning',
      message: `自定义 HTML 体积约 ${(byteSize / (1024 * 1024)).toFixed(2)} MB，建议控制在 3 MB 以内以保证手机快速打开。`,
      section: 'custom-code',
    })
  }

  const externalUrls = new Set<string>()
  for (const match of html.matchAll(externalAttrPattern)) {
    const url = match[1]
    if (url && !/^https?:\/\/(?:www\.)?w3\.org\//i.test(url)) externalUrls.add(url)
  }
  for (const match of html.matchAll(externalCssUrlPattern)) {
    const url = match[1] || match[2]
    if (url) externalUrls.add(url)
  }
  if (externalUrls.size > 0) {
    issues.push({
      level: 'error',
      message: `检测到外部网络资源引用（${[...externalUrls].slice(0, 2).join('、')}），请将 CSS/JS/图片/字体全部内联以确保离线可用。`,
      section: 'custom-code',
    })
  }

  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) {
    issues.push({
      level: 'warning',
      message: '建议在 <head> 中添加 <meta name="viewport" content="width=device-width, initial-scale=1"> 以适配手机屏幕。',
      section: 'custom-code',
    })
  }

  const pages = detectCustomPages(html)
  if (!pages.start) {
    issues.push({
      level: 'error',
      message: '缺少必需的开始页标记 data-gyy-page="start"（用于自动截图与 QA 检查）。',
      section: 'custom-code',
    })
  }
  if (config.category === 'quiz' && !pages.result) {
    issues.push({
      level: 'error',
      message: '互动测试类自定义 HTML 必须包含结果页标记 data-gyy-page="result"。',
      section: 'custom-code',
    })
  }

  if (alertPromptPattern.test(html)) {
    issues.push({
      level: 'warning',
      message: '检测到 alert() 或 prompt() 调用，在自动截图和部分手机浏览器中可能异常，建议改用页面内弹窗。',
      section: 'custom-code',
    })
  }

  if (!html.includes('怪有用桌游社') && !info.brand.includes('怪有用桌游社')) {
    issues.push({
      level: 'warning',
      message: '页面与品牌标识中未检测到「怪有用桌游社」，建议按规范补充品牌署名。',
      section: 'custom-code',
    })
  }

  if (config.category === 'quiz' && info.showDisclaimer !== false && !/免责|娱乐/.test(html) && !/免责|娱乐/.test(info.disclaimer)) {
    issues.push({
      level: 'warning',
      message: '测试类作品建议在页面内包含娱乐免责声明。',
      section: 'custom-code',
    })
  }

  return issues
}
