import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { core } from './order'
import { lerp, smooth } from './motion'
import { shared } from './environment/uniforms'

type ReadToken = (name: string) => string
type Params = ConstructorParameters<typeof T.MeshStandardNodeMaterial>[0]

const HERO_ACCENT = '--primary'
const lineToken = (plugin: string) => `--line-${plugin}`

/** How strongly the accent washes over the page background. */
const WASH = { dark: 0.025, light: 0.1 }
const GLOW = { dark: 1, light: 0.3 }
const HAZE = { dark: 1, light: 0.55 }

/** Every colour in the scene is a CSS token, so the theme switch and the brand stay in one place. */
export function createPalette(readToken: ReadToken) {
  const colours = new Map<string, T.Color>()
  const accents = [HERO_ACCENT, ...core.map(lineToken)]
  const accent = shared.accent.value
  const background = new T.Color()

  const colour = (token: string) => {
    if (!colours.has(token)) colours.set(token, new T.Color(readToken(token)))
    return colours.get(token)!
  }

  const palette = {
    dark: true,
    accent,
    background,
    colour,

    /** A shader uniform that follows the token. */
    tone: (token: string) => uniform(colour(token)),

    material: (token: string, params: Params = {}) => {
      const material = new T.MeshStandardNodeMaterial({ roughness: 0.5, ...params })
      material.color = colour(token)
      return material
    },

    /** Re-reads the tokens after the theme has changed. */
    refresh: () => {
      palette.dark = getComputedStyle(document.documentElement).colorScheme === 'dark'
      const theme = palette.dark ? 'dark' : 'light'
      for (const [token, value] of colours) value.set(readToken(token))

      shared.wall.value.copy(colour('--shaft-wall'))
      core.forEach((plugin, i) => shared.lines[i].value.copy(colour(lineToken(plugin))))
      shared.glow.value = GLOW[theme]
      shared.haze.value = HAZE[theme]
    },

    /** Blends the accent between the two floors the camera is between. */
    tint: (floor: number) => {
      const below = Math.min(Math.floor(floor), accents.length - 1)
      const above = Math.min(below + 1, accents.length - 1)
      accent.copy(colour(accents[below])).lerp(colour(accents[above]), smooth(floor - below))

      const wash = palette.dark ? WASH.dark : WASH.light
      background.setRGB(
        lerp(colour('--canvas').r, accent.r, wash),
        lerp(colour('--canvas').g, accent.g, wash),
        lerp(colour('--canvas').b, accent.b, wash),
      )
    },
  }
  palette.refresh()
  return palette
}
export type Palette = ReturnType<typeof createPalette>
