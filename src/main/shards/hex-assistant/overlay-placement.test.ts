import { describe, expect, it } from 'vitest'

import { overlayBounds } from './overlay-placement'

// Approximate top edges of the controls measured in the aramgg_client augment-ocr screenshots.
const frames = [
  { file: 'full-three-cards.png', width: 1920, height: 1080, count: 3, rerollY: 726, centerY: 823 },
  { file: 'pbe-four-cards.jpg', width: 816, height: 450, count: 4, rerollY: 315, centerY: 351 }
]

describe('automatic augment overlay placement', () => {
  it.each(frames)('leaves the rerolls, center button and card titles clear on $file', (frame) => {
    for (const scale of [1, 1.25, 1.5, 2]) {
      const game = {
        x: -1700,
        y: 97,
        width: Math.round(frame.width / scale),
        height: Math.round(frame.height / scale)
      }
      for (const requestedHeight of [66, 150, 330, 540]) {
        const bounds = overlayBounds(game, frame.count, requestedHeight, false)
        const bottomInFrame = (bounds.y + bounds.height - game.y) * scale
        expect(bottomInFrame).toBeLessThan(frame.rerollY)
        expect(bottomInFrame).toBeLessThan(frame.centerY)
        expect(bottomInFrame).toBeLessThan(frame.height * 0.35)
        expect(bounds.x).toBeGreaterThanOrEqual(game.x)
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(game.x + game.width)
        expect(bounds.y).toBeGreaterThanOrEqual(game.y)
        expect(bounds.height).toBeGreaterThan(0)
      }
    }
  })

  it('uses the requested reading height for the offline preview', () => {
    const game = { x: -1920, y: 80, width: 1920, height: 1080 }
    const bounds = overlayBounds(game, 3, 540, true)
    expect(bounds.height).toBe(540)
    expect(bounds.y).toBe(game.y + Math.round(game.height * 0.18))
  })
})
