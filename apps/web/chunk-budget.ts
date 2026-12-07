import type { Plugin } from 'vite'

/** The largest a JavaScript file in `dist/assets/` may be, minified and before compression: Vite's own warning size. */
export const CHUNK_BUDGET_BYTES = 500_000

export type BuiltFile = { fileName: string; size: number }

/** The JavaScript files over `limit` bytes (AC-002-67). CSS, fonts and other assets don't count. */
export function oversizedChunks(files: BuiltFile[], limit = CHUNK_BUDGET_BYTES): BuiltFile[] {
  return files.filter((file) => /\.m?js$/.test(file.fileName) && file.size > limit)
}

/** The build error, naming each oversized file and its size in kB. */
export function budgetMessage(oversized: BuiltFile[], limit = CHUNK_BUDGET_BYTES): string {
  const lines = oversized.map((file) => `  ${file.fileName}: ${(file.size / 1000).toFixed(1)} kB`)
  return [`JavaScript files over the ${limit / 1000} kB limit (AC-002-67):`, ...lines].join('\n')
}

const encoder = new TextEncoder()

/** Fails the build when a JavaScript file it writes is over the limit (AC-002-67). */
export function chunkBudget(limit = CHUNK_BUDGET_BYTES): Plugin {
  return {
    name: 'chunk-budget',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.values(bundle).map((output) => ({
        fileName: output.fileName,
        size:
          output.type === 'chunk'
            ? encoder.encode(output.code).length
            : typeof output.source === 'string'
              ? encoder.encode(output.source).length
              : output.source.length,
      }))
      const oversized = oversizedChunks(files, limit)
      if (oversized.length > 0) this.error(budgetMessage(oversized, limit))
    },
  }
}
