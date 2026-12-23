const STORAGE_KEY = 'shaft-paused'

/** The pause button, whose choice is remembered between visits. */
export function createPause(button: HTMLButtonElement) {
  const state = { paused: localStorage.getItem(STORAGE_KEY) === '1' }

  const show = () => {
    button.setAttribute('aria-label', (state.paused ? button.dataset.play : button.dataset.pause)!)
    button.toggleAttribute('data-paused', state.paused)
  }
  button.addEventListener('click', () => {
    state.paused = !state.paused
    localStorage.setItem(STORAGE_KEY, state.paused ? '1' : '0')
    show()
  })
  show()
  return state
}
