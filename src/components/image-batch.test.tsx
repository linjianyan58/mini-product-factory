import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ImageBatch } from './image-batch'
import { personalityProduct } from '../data/templates/quiz'
import { lanternProduct } from '../data/templates/story'

const emptyImageModel = {
  api: { provider: 'agnes' as const, endpoint: 'https://example.invalid/v1', model: 'mock-image', key: '' },
  change: () => {},
}

describe('ImageBatch 智能补图清单', () => {
  it('测试产品默认跳过普通选项，展示可勾选清单与 AI 规划状态', () => {
    const product = personalityProduct()
    const withoutTextModel = renderToStaticMarkup(createElement(ImageBatch, {
      product,
      edit: () => {},
      imageModel: emptyImageModel,
      visible: true,
    }))
    expect(withoutTextModel).toContain('一键补图')
    expect(withoutTextModel).toContain('自动跳过')
    expect(withoutTextModel).toContain('补图清单')
    expect(withoutTextModel).toContain('普通选项默认跳过')
    expect(withoutTextModel).toContain('配置文字模型后可用「AI 智能规划」')
    expect(withoutTextModel).not.toContain('AI 智能规划</button>')

    const withTextModel = renderToStaticMarkup(createElement(ImageBatch, {
      product,
      edit: () => {},
      imageModel: emptyImageModel,
      textApi: { provider: 'deepseek', endpoint: 'https://example.invalid/v1', model: 'mock-text', key: 'test-key' },
      visible: true,
    }))
    expect(withTextModel).toContain('AI 智能规划')
  })

  it('剧情产品保留全部空白提示格式，兼容浏览器回归契约', () => {
    const story = lanternProduct()
    story.info.cover = 'data:image/png;base64,existing'
    const markup = renderToStaticMarkup(createElement(ImageBatch, {
      product: story,
      edit: () => {},
      imageModel: emptyImageModel,
      visible: true,
    }))
    expect(markup).toContain('还有 6 个空白图片位置')
    expect(markup).toContain('已选中 6 张')
    expect(markup).toContain('一键补图')
  })
})
