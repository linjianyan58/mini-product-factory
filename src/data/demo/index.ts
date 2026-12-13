import archive from './archive.json'
import { parseConfig } from '../../core/schema'
import { themePreset } from '../themes'

const assets = import.meta.glob<string>('./*.jpg', { query: '?inline', import: 'default', eager: true })

export function sampleProduct() {
  const product = parseConfig({ ...archive, theme: themePreset(archive.theme.id) })
  const resolve = (value: string) => value.startsWith('@') ? assets[`./${value.slice(1)}.jpg`] ?? value : value
  product.info.cover = resolve(product.info.cover)
  product.results.forEach(result => { result.image = resolve(result.image) })
  return product
}
