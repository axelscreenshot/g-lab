import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Grid3X3, Minus, Plus, RotateCcw } from 'lucide-react'
import { Modal } from './ui'

const VIEWPORT = 256
const OUTPUT = 512
const MAX_ZOOM = 3

export function ImageCropModal({
  src,
  title,
  fileName = 'profile-photo.jpg',
  onCancel,
  onCrop,
}: {
  src: string
  title: string
  fileName?: string
  onCancel: () => void
  onCrop: (file: File) => void
}) {
  const imageRef = useRef<HTMLImageElement>(null)
  const dragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [showGrid, setShowGrid] = useState(true)
  const [busy, setBusy] = useState(false)

  const baseScale = size.width
    ? Math.max(VIEWPORT / size.width, VIEWPORT / size.height)
    : 1
  const scale = baseScale * zoom
  const renderedWidth = size.width * scale
  const renderedHeight = size.height * scale

  function clampOffset(next: { x: number; y: number }, nextZoom = zoom) {
    const nextScale = baseScale * nextZoom
    const maxX = Math.max(0, (size.width * nextScale - VIEWPORT) / 2)
    const maxY = Math.max(0, (size.height * nextScale - VIEWPORT) / 2)
    return {
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    }
  }

  useEffect(() => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    setSize({ width: 0, height: 0 })
  }, [src])

  function changeZoom(value: number) {
    setZoom(value)
    setOffset((current) => clampOffset(current, value))
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag) return
    setOffset(
      clampOffset({
        x: drag.offsetX + event.clientX - drag.x,
        y: drag.offsetY + event.clientY - drag.y,
      }),
    )
  }

  function handlePointerUp() {
    dragRef.current = null
  }

  function exportCrop() {
    const image = imageRef.current
    if (!image || !size.width || !size.height || busy) return
    setBusy(true)
    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT
    canvas.height = OUTPUT
    const context = canvas.getContext('2d')
    if (!context) {
      setBusy(false)
      return
    }

    // The viewport is a window onto the image. Convert its top-left corner and
    // width into source-image coordinates before drawing the final square.
    const sourceX = (-(VIEWPORT - renderedWidth) / 2 - offset.x) / scale
    const sourceY = (-(VIEWPORT - renderedHeight) / 2 - offset.y) / scale
    const sourceSize = VIEWPORT / scale
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      image,
      sourceX,
      sourceY,
      sourceSize,
      sourceSize,
      0,
      0,
      OUTPUT,
      OUTPUT,
    )
    canvas.toBlob(
      (blob) => {
        setBusy(false)
        if (!blob) return
        onCrop(new File([blob], fileName, { type: 'image/jpeg' }))
      },
      'image/jpeg',
      0.9,
    )
  }

  return (
    <Modal
      title={title}
      subtitle="Drag to reposition, then zoom until the framing feels right."
      width="md"
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={onCancel} className="secondary-btn">
            Cancel
          </button>
          <button
            type="button"
            onClick={exportCrop}
            disabled={!size.width || busy}
            className="primary-btn"
          >
            {busy ? 'Preparing…' : 'Use photo'}
          </button>
        </>
      }
    >
      <div className="flex flex-col items-center">
        <div
          role="application"
          aria-label="Image crop area"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="profile-avatar relative touch-none overflow-hidden bg-slate-900 select-none"
          style={{ width: VIEWPORT, height: VIEWPORT, cursor: 'grab' }}
        >
          <img
            ref={imageRef}
            src={src}
            alt="Crop preview"
            draggable={false}
            onLoad={(event) =>
              setSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
            className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
            style={{
              width: renderedWidth || undefined,
              height: renderedHeight || undefined,
              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
            }}
          />

          {showGrid && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <span className="absolute inset-y-0 left-1/3 w-px bg-white/80 shadow-[0_0_0_1px_rgba(15,23,42,0.35)]" />
              <span className="absolute inset-y-0 left-2/3 w-px bg-white/80 shadow-[0_0_0_1px_rgba(15,23,42,0.35)]" />
              <span className="absolute inset-x-0 top-1/3 h-px bg-white/80 shadow-[0_0_0_1px_rgba(15,23,42,0.35)]" />
              <span className="absolute inset-x-0 top-2/3 h-px bg-white/80 shadow-[0_0_0_1px_rgba(15,23,42,0.35)]" />
            </div>
          )}
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${VIEWPORT} ${VIEWPORT}`}
            className="pointer-events-none absolute inset-0 size-full"
          >
            <circle
              cx={VIEWPORT / 2}
              cy={VIEWPORT / 2}
              r={VIEWPORT / 2 - 2}
              fill="none"
              stroke="white"
              strokeOpacity="0.9"
              strokeWidth="3"
            />
          </svg>
        </div>

        <div className="mt-4 flex w-full max-w-sm items-center gap-2">
          <button
            type="button"
            onClick={() => changeZoom(Math.max(1, zoom - 0.1))}
            aria-label="Zoom out"
            className="grid size-8 shrink-0 place-items-center border border-slate-200 text-slate-500 transition hover:bg-slate-50"
          >
            <Minus size={13} />
          </button>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(event) => changeZoom(Number(event.target.value))}
            aria-label="Zoom"
            className="h-1.5 flex-1 cursor-pointer accent-teal-600"
          />
          <button
            type="button"
            onClick={() => changeZoom(Math.min(MAX_ZOOM, zoom + 0.1))}
            aria-label="Zoom in"
            className="grid size-8 shrink-0 place-items-center border border-slate-200 text-slate-500 transition hover:bg-slate-50"
          >
            <Plus size={13} />
          </button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGrid((value) => !value)}
            aria-pressed={showGrid}
            className={`secondary-btn ${showGrid ? 'border-teal-300 text-teal-700' : ''}`}
          >
            <Grid3X3 size={13} />
            Grid lines
          </button>
          <button
            type="button"
            onClick={() => {
              changeZoom(1)
              setOffset({ x: 0, y: 0 })
            }}
            className="secondary-btn"
          >
            <RotateCcw size={13} />
            Reset
          </button>
        </div>
      </div>
    </Modal>
  )
}