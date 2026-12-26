import { build } from 'esbuild'
import { chmodSync } from 'node:fs'
const options = {
  entryPoints: ['src/widget.ts'],
  bundle: true,
  minify: true,
  target: 'es2020',
  platform: 'browser',
}
await build({ ...options, format: 'esm', outfile: 'dist/widget.mjs' })
await build({
  ...options,
  format: 'iife',
  globalName: 'SieblySpreadSparklineWidget',
  outfile: 'dist/widget.js',
  footer: {
    js: 'window.SieblySpreadSparklineWidget = SieblySpreadSparklineWidget; SieblySpreadSparklineWidget.autoMount();',
  },
})
chmodSync('dist/cli.js', 0o755)
