//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera, Paperclip } from 'lucide-react'
import { useRef, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { Pill } from '../../design/buttons'
import { FILE_ACCEPT } from './receiptFile'

interface FileSourcesProps {
  onFiles: (files: File[]) => void
  /** Offers the camera, which only a phone or tablet opens from a web page. */
  camera: boolean
  /** Draws the small buttons for adding to a list that already has files. */
  more?: boolean
  disabled?: boolean
}

/**
 * The ways to bring a receipt in: the device's files, and on a phone its camera.
 */
export function FileSources({ onFiles, camera, more = false, disabled = false }: FileSourcesProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)

  /** Hands over what was picked and empties the input, so picking the same file again is noticed. */
  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length > 0) onFiles(files)
  }

  const size = more ? 'small' : 'regular'
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {camera && (
        <Pill
          variant={more ? 'plain' : 'main'}
          size={size}
          icon={<Camera size={more ? 15 : 18} strokeWidth={2.6} />}
          disabled={disabled}
          onClick={() => cameraInput.current?.click()}
          data-testid="snap-take-photo"
        >
          {more ? 'Take another' : 'Take a photo'}
        </Pill>
      )}
      <Pill
        variant={more || camera ? 'plain' : 'main'}
        size={size}
        icon={<Paperclip size={more ? 15 : 18} strokeWidth={2.6} />}
        disabled={disabled}
        onClick={() => fileInput.current?.click()}
        data-testid="snap-choose-files"
      >
        {more ? 'Add more' : 'Choose files'}
      </Pill>
      {/* The inputs live outside the sheet, so opening it does not put the keyboard on a field nobody sees. */}
      {createPortal(
        <>
          <input ref={fileInput} type="file" accept={FILE_ACCEPT} multiple hidden tabIndex={-1} aria-label="Receipt files" onChange={onPick} data-testid="snap-file-input" />
          {camera && (
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              tabIndex={-1}
              aria-label="Photo of a receipt"
              onChange={onPick}
              data-testid="snap-camera-input"
            />
          )}
        </>,
        document.body,
      )}
    </div>
  )
}
