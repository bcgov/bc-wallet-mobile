import { readFileSync } from 'node:fs'

import { compileControlPageStyle, OUTPUT, styleModule } from '../../../../scripts/control-page-style.js'

describe('the control page style', () => {
  it('is the current compile of control-page.css: run `yarn style:generate` when this fails', () => {
    expect(readFileSync(OUTPUT, 'utf8')).toBe(styleModule(compileControlPageStyle()))
  }, 30_000)
})
