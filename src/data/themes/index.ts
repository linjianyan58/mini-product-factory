import presets from './presets.json'
import { themeSchema } from '../../core/schema'
export const themes = themeSchema.array().nonempty().parse(presets)
export const defaultTheme = themes.find(theme => theme.id === 'modern') ?? themes[0]
export const themePreset = (id: string) => themes.find(theme => theme.id === id) ?? defaultTheme
