import { clamp, smooth } from './motion'

/** How far down its frame he stands. */
const FEET = 0.8
/** Room between his feet and the copy below him, where the gradient behind the copy begins. */
const FADE_IN = 36
const FADE = { from: 0.85, to: 0.6 }

/** Reads the ride from the page: the copy of each floor is pinned for as long as the board hovers there. */
export function createScroll(track: HTMLElement, view: HTMLElement) {
  const stops = [...track.querySelectorAll<HTMLElement>('[data-floor]')].map((section) => ({
    section,
    pin: section.querySelector<HTMLElement>('.shaft-pin')!,
    copy: section.querySelector<HTMLElement>('.shaft-copy')!,
  }))

  /** Scroll position in floors, 0 at the hero. */
  const position = () => {
    // The still layout has no `top`, and a single NaN would stay in the ride for good
    const scrolled = (parseFloat(getComputedStyle(view).top) || 0) - track.getBoundingClientRect().top
    return stops.slice(1).reduce((floors, next, i) => {
      const { section, pin } = stops[i]
      const leaves = section.offsetTop + section.offsetHeight - pin.offsetHeight
      const arrives = next.section.offsetTop
      return floors + smooth(clamp((scrolled - leaves) / (arrives - leaves)))
    }, 0)
  }

  /** The leaving copy fades on its way past him. Only the narrow live layout reads `--fade`, so no other layout can lose its text. */
  const fadeCopy = () => {
    for (const { copy } of stops.slice(0, -1)) {
      const bottom = copy.getBoundingClientRect().bottom / document.documentElement.clientHeight
      copy.style.setProperty('--fade', String(clamp((bottom - FADE.to) / (FADE.from - FADE.to))))
    }
  }

  const bands = () => stops.map(({ copy }) => (copy.offsetTop - FADE_IN) / FEET)
  return { position, fadeCopy, bands }
}
