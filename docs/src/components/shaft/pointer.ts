import { clamp } from './motion'

/** Follows the mouse or a finger over the canvas, as -1 to 1 from its middle. */
export function trackPointer(canvas: HTMLCanvasElement) {
  const look = { x: 0, y: 0 }
  const passive = { passive: true }

  const follow = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const { left, top, width, height } = canvas.getBoundingClientRect()
    look.x = clamp(((clientX - left) / width) * 2 - 1, -1, 1)
    look.y = clamp(1 - ((clientY - top) / height) * 2, -1, 1)
  }
  const release = () => {
    look.x = look.y = 0
  }

  // Pointer events stop once the browser takes a touch over for scrolling; touch events keep coming
  addEventListener('pointermove', (event) => event.pointerType !== 'touch' && follow(event), passive)
  addEventListener('touchstart', (event) => follow(event.touches[0]), passive)
  addEventListener('touchmove', (event) => follow(event.touches[0]), passive)
  addEventListener('touchend', release, passive)
  addEventListener('touchcancel', release, passive)
  return look
}
