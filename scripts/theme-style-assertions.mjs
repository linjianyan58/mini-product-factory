import assert from 'node:assert/strict'

export function assertThemeStyle(id, source) {
  if (id === 'base') {
    assert.match(source, /--visual-signature\s*:/, '基础母版必须定义视觉签名')
    assert.match(source, /prefers-reduced-motion\s*:\s*reduce/, '基础母版必须支持减少动态效果')
  } else {
    assert.match(source, new RegExp(`body\\[data-visual-style=${id}\\]`), `${id} 必须使用专属作用域`)
    assert.match(source, new RegExp(`--visual-signature\\s*:\\s*["']${id}["']`), `${id} 必须声明签名`)
    assert.match(source, /\.screen\b/, `${id} 必须设计页面容器`)
    assert.match(source, /\bbutton\b/, `${id} 必须设计按钮`)
    assert.match(source, /\.option\b/, `${id} 必须设计选项`)
  }
  assert.doesNotMatch(source, /url\(\s*["']?https?:/i, '主题样式不得引用在线资源')
  assert.doesNotMatch(source, /@import\b/i, '主题样式不得导入外部 CSS')
}
