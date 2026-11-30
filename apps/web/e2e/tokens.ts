import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

type TokenTree = { [key: string]: TokenTree | string }

const tokens = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../design/tokens/tokens.json', import.meta.url)), 'utf8'),
) as TokenTree

function lookup(path: string): string {
  let node: TokenTree | string = tokens
  for (const key of path.split('.')) {
    if (typeof node === 'string' || !(key in node)) throw new Error(`Unknown token ${path}`)
    node = node[key]
  }
  if (typeof node === 'string' || typeof node.$value !== 'string') throw new Error(`Token ${path} has no value`)
  const value = node.$value
  const alias = /^\{(.+)\}$/.exec(value)
  return alias ? lookup(alias[1]) : value
}

/** A theme color token from design/tokens/tokens.json, as the `rgb(r, g, b)` a browser computes. */
export function themeColor(theme: 'light' | 'dark', name: string): string {
  const hex = lookup(`${theme}.color.${name}`).replace('#', '')
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `rgb(${r}, ${g}, ${b})`
}
