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
    const scrolled = parseFloat(getComputedStyle(view).top) - track.getBoundingClientRect().top
    return stops.slice(1).reduce((floors, next, i) => {
      const { section, pin } = stops[i]
      const leaves = section.offsetTop + section.offsetHeight - pin.offsetHeight
      const arrives = next.section.offsetTop
      return floors + smooth(clamp((scrolled - leaves) / (arrives - leaves)))
    }, 0)
  }

  /** On a narrow screen the leaving copy passes in front of him, so it fades on the way. */
  const fadeCopy = (wide: boolean) => {
    for (const { copy } of stops.slice(0, -1)) {
      const bottom = copy.getBoundingClientRect().bottom / document.documentElement.clientHeight
      copy.style.opacity = wide ? '' : String(clamp((bottom - FADE.to) / (FADE.from - FADE.to)))
    }
  }

  const bands = () => stops.map(({ copy }) => (copy.offsetTop - FADE_IN) / FEET)
  return { position, fadeCopy, bands }
}
