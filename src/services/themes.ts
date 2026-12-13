import { z } from 'zod'
import { imagePattern, themeSchema, type Theme } from '../core/schema'
import { defaultTheme, themes as builtins } from '../data/themes'

const schema = z.object({ defaultId: z.string(), custom: z.array(themeSchema) })
export type ThemeLibrary = z.infer<typeof schema>
export const initialThemes = (): ThemeLibrary => ({ defaultId: defaultTheme.id, custom: [] })
export const parseThemeLibrary = (raw: unknown): ThemeLibrary => schema.parse(raw)
export const availableThemes = (library: ThemeLibrary): Theme[] => [...builtins, ...library.custom]
export const libraryDefault = (library: ThemeLibrary): Theme =>
  availableThemes(library).find(theme => theme.id === library.defaultId) ?? defaultTheme

export async function importTheme(file: File): Promise<Theme> {
  const parsed = themeSchema.safeParse(JSON.parse(await file.text()))
  if (!parsed.success) throw new Error(`主题格式无效：${parsed.error.issues[0].path.join('.') || 'JSON'}`)
  if (!parsed.data.name.trim()) throw new Error('主题需要名称。')
  for (const [source, label] of [
    [parsed.data.backgroundImage, '主题横版背景'],
    [parsed.data.mobileBackgroundImage, '主题移动竖版背景'],
  ] as const) {
    if (!source) continue
    if (!imagePattern.test(source)) throw new Error(`${label}必须是本地内嵌位图。`)
    const image = new Image()
    image.src = source
    try { await image.decode() } catch { throw new Error(`${label}图片无法解码。`) }
  }
  return parsed.data
}
