import { describe, expect, it } from 'vitest'
import { buildProductHtml } from '../../export'
import { createProject, parseProject } from '../../project'
import { checkCustom, detectCustomPages } from './check'
import { customSchema, newCustom } from './schema'

describe('空白模板（自定义 HTML 引擎）', () => {
  it('默认空白模板通过 Schema、静态检查并正确注入 CSP 与 window.MPF 运行时', () => {
    const project = createProject('custom')
    project.info.name = '自定义互动测试'
    project.info.price = '9.9'
    project.info.originalPrice = '19.9'
    project.info.brand = '怪有用桌游社'

    const parsed = parseProject(JSON.parse(JSON.stringify(project)))
    expect(parsed.engineId).toBe('custom')
    expect(parsed.info.price).toBe('9.9')
    expect(parsed.info.originalPrice).toBe('19.9')

    const issues = checkCustom(project)
    expect(issues.filter(i => i.level === 'error')).toEqual([])

    const html = buildProductHtml(project, { live: { productId: project.id, origin: 'https://szcp.lfgm88.cn' } })
    expect(html).toContain('Content-Security-Policy')
    expect(html).toContain('connect-src https://szcp.lfgm88.cn;')
    expect(html).toContain('id="product-config"')
    expect(html).toContain('data-gyy-page="start"')
    expect(html).toContain('window.GYY')
    // Ensure config.html is not duplicated inside #product-config JSON
    const configMatch = html.match(/<script type="application\/json" id="product-config">([\s\S]*?)<\/script>/)
    expect(configMatch).toBeTruthy()
    const payload = JSON.parse(configMatch![1])
    expect(payload.config.html).toBeUndefined()
    expect(payload.live).toEqual({ productId: project.id, origin: 'https://szcp.lfgm88.cn' })
  })

  it('静态检查拦截外部 CDN/资源引用及缺失必需页面标记', () => {
    const project = createProject('custom')
    project.info.name = '外链检测'
    project.config = customSchema.parse({
      category: 'quiz',
      html: '<!doctype html><html><head><script src="https://cdn.example.com/lib.js"></script></head><body><div data-gyy-page="start">hi</div><script>alert(1)</script></body></html>',
    })
    const issues = checkCustom(project)
    expect(issues.some(i => i.level === 'error' && /外部网络资源/.test(i.message))).toBe(true)
    expect(issues.some(i => i.level === 'error' && /data-gyy-page="result"/.test(i.message))).toBe(true)
    expect(issues.some(i => i.level === 'warning' && /alert/.test(i.message))).toBe(true)
    expect(detectCustomPages(newCustom().html)).toMatchObject({ start: true, play: true, result: true, rules: true, hasGyy: true })
  })
})
