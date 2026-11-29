import type { TaskAttachment } from '../types'

const MAX_DIMENSION = 900

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read the file.'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not decode the image.'))
    image.src = src
  })
}

/**
 * Reads an image file and stores a compressed copy as a data URL so it can be
 * persisted with the task in localStorage. Animated and vector images are kept
 * as-is to avoid losing their format.
 */
export async function readImageAttachment(file: File): Promise<TaskAttachment> {
  const raw = await readAsDataUrl(file)
  let dataUrl = raw

  if (file.type !== 'image/gif' && file.type !== 'image/svg+xml') {
    const image = await loadImage(raw)
    const scale = Math.min(1, MAX_DIMENSION / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (context) {
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      dataUrl = canvas.toDataURL('image/webp', 0.82)
    }
  }

  return {
    id: `att-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`,
    name: file.name,
    type: file.type,
    dataUrl,
  }
}
