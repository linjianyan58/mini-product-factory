import { useMemo } from 'react'
import { buildProductHtml } from '../core/export'
import type { Project } from '../core/project'
import type { Theme } from '../core/schema'

export function ThemeThumbnail({ product, theme }: { product: Project; theme: Theme }) {
  const source = useMemo(() => buildProductHtml({ ...product, theme: structuredClone(theme) }), [product, theme])
  return <span className="theme-thumbnail" aria-hidden="true">
    <iframe srcDoc={source} title="" tabIndex={-1} loading="lazy" sandbox="allow-scripts allow-forms" />
  </span>
}
