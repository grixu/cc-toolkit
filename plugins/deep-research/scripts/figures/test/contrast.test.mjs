import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FIGURES_CSS, contrastRatio, mixOklab, oklabOf, readText, tokenColours } from './helpers.mjs'

const THEMES = ['light', 'dark']
const NON_TEXT_CONTRAST = 3

function mutedBarMix() {
  const rule = /--dr-chart-bar:\s*color-mix\(in oklab,\s*var\(--dr-text-muted\)\s+(\d+)%,\s*var\(--dr-surface\)\)/.exec(readText(FIGURES_CSS))
  return Number(rule[1]) / 100
}

test('muted bars reach 3:1 against the figure surface and the page canvas in both themes', () => {
  const [muted, surface, canvas] = ['dr-text-muted', 'dr-surface', 'dr-canvas'].map(tokenColours)

  for (const theme of THEMES) {
    const bar = mixOklab(muted[theme], surface[theme], mutedBarMix())

    assert.ok(contrastRatio(bar, oklabOf(surface[theme])) >= NON_TEXT_CONTRAST, theme + ' on surface')
    assert.ok(contrastRatio(bar, oklabOf(canvas[theme])) >= NON_TEXT_CONTRAST, theme + ' on canvas')
  }
})

test('the accent bar stays distinguishable from the muted bar in both themes', () => {
  const [muted, surface, accent] = ['dr-text-muted', 'dr-surface', 'dr-accent-strong'].map(tokenColours)

  for (const theme of THEMES) {
    const bar = mixOklab(muted[theme], surface[theme], mutedBarMix())

    assert.ok(contrastRatio(oklabOf(accent[theme]), bar) >= 2.5, theme)
  }
})

test('the border tokens the first draft used for muted bars stay below 3:1, so they are not an option', () => {
  const [border, surface] = ['dr-border-strong', 'dr-surface'].map(tokenColours)

  for (const theme of THEMES) assert.ok(contrastRatio(oklabOf(border[theme]), oklabOf(surface[theme])) < NON_TEXT_CONTRAST, theme)
})
