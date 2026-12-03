import type { Rectangle } from 'electron'

export function overlayBounds(
  area: Rectangle,
  count: number,
  requestedHeight: number,
  preview: boolean
): Rectangle {
  const width = Math.min(
    area.width,
    Math.max(Math.min(680, area.width), Math.round(area.height * 0.34 * count))
  )
  // The first card title starts around 35% of the game height. Keep even an expanded
  // panel above it and leave the reroll controls below each card visible.
  const top = preview ? 0 : Math.min(6, Math.floor(area.height * 0.01))
  const availableHeight = preview ? area.height : Math.max(1, Math.floor(area.height * 0.34) - top)
  const height = Math.min(requestedHeight, availableHeight)
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: area.y + (preview ? Math.round(Math.min(area.height - height, area.height * 0.18)) : top),
    width,
    height
  }
}
