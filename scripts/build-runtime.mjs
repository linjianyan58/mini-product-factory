import { build } from 'esbuild'
import { readdir } from 'node:fs/promises'
const dir = 'src/core/runtime'
const players = ['player.ts', ...(await readdir(dir)).filter(name => name.endsWith('.entry.ts'))]
await build({
  entryPoints: Object.fromEntries(players.map(name => [name.replace(/\.ts$/, '.generated'), dir + '/' + name])),
  outdir: dir,
  format: 'iife',
  bundle: true,
  minify: true,
  legalComments: 'none',
  charset: 'utf8',
  target: 'es2022',
})
