import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { assertThemeStyle } from './theme-style-assertions.mjs'

const id = process.argv[2]
const styleIds = ['archive','editorial','illustrated','modern','kinfolk','pixel','tarot','dopamine','botanical','cyber','tabletop','codex']
const allowed = ['base', ...styleIds, 'all']
if (!allowed.includes(id)) throw new Error(`请提供有效主题 ID：${allowed.join(', ')}`)

if (id === 'all') {
  const base = await readFile(new URL('../src/core/runtime/themes/base.css', import.meta.url), 'utf8')
  assertThemeStyle('base', base)
  for (const styleId of styleIds) {
    const source = await readFile(new URL(`../src/core/runtime/themes/${styleId}.css`, import.meta.url), 'utf8')
    assertThemeStyle(styleId, source)
  }
  const index = await readFile(new URL('../src/core/runtime/themes/index.ts', import.meta.url), 'utf8')
  for (const styleId of styleIds) assert.match(index, new RegExp(`import ${styleId} from './${styleId}\\.css\\?raw'`))
  const registered = index.match(/export const visualStyles = \[([^\]]+)\]/)?.[1]
    ?.split(',').map(value => value.trim())
  if (!registered) throw new Error('视觉母版未导出聚合 CSS。')
  assert.deepEqual(registered, ['base', ...styleIds], '所有 CSS 必须按 ID 列表顺序进入导出')
  console.log(`主题样式结构通过：base + ${styleIds.length} 套内置母版`)
} else {
  const source = await readFile(new URL(`../src/core/runtime/themes/${id}.css`, import.meta.url), 'utf8')
  assertThemeStyle(id, source)
  console.log(`主题样式结构通过：${id}`)
}
