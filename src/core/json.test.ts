import { describe, expect, it } from 'vitest'
import { parseModelJson, repairJsonText } from './json'

describe('JSON 容错提取与修复', () => {
  it('修复中文弯引号定界符、全角标点与尾随逗号', () => {
    const raw = `这是为您生成的配置：
{
  “name”：“城市漫游测验”，
  “items”：[“苹果”， “香蕉”， ]，
}`
    expect(parseModelJson(raw)).toEqual({ name: '城市漫游测验', items: ['苹果', '香蕉'] })
  })

  it('修复正文内未转义双引号、混合闭合引号与原始换行控制字符', () => {
    const raw = `好的！如下：
\`\`\`json
{
  "title": "测完"惊呆"了",
  "note": "她说“你好”",
  "mixed": "为什么这么准”,
  "quoteComma": "点击"这里",立刻开始",
  "body": "第一行\n第二行\t缩进"
}
\`\`\`
以上完毕。`
    const parsed = parseModelJson(raw) as Record<string, string>
    expect(parsed.title).toBe('测完"惊呆"了')
    expect(parsed.note).toBe('她说“你好”')
    expect(parsed.mixed).toBe('为什么这么准')
    expect(parsed.quoteComma).toBe('点击"这里",立刻开始')
    expect(parsed.body).toBe('第一行\n第二行\t缩进')
    expect(() => JSON.parse(repairJsonText(raw))).not.toThrow()
  })

  it('无效文本仍抛出 SyntaxError，超大内容返回大小限制错误', () => {
    expect(() => parseModelJson('这里没有任何配置对象')).toThrow(SyntaxError)
    expect(() => parseModelJson('x'.repeat(200), 100)).toThrow(/大小限制/)
  })
})
