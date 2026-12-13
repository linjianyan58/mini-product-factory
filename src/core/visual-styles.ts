export const visualStyleIds = [
  'archive', 'editorial', 'illustrated', 'modern', 'kinfolk',
  'pixel', 'tarot', 'dopamine', 'botanical', 'cyber',
  'tabletop', 'codex',
] as const

export type VisualStyleId = typeof visualStyleIds[number]

export function visualStyleFor(theme: { id: string; styleId?: VisualStyleId }): VisualStyleId | 'custom' {
  const candidate = theme.styleId ?? theme.id
  return (visualStyleIds as readonly string[]).includes(candidate) ? candidate as VisualStyleId : 'custom'
}
