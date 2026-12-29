//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ReceiptPicture } from './ReceiptPicture'
import { pendingReceipt, processedReceipt, receiptFile, rejectedReceipt } from './testing'

// Every test uses its own file id, because links are remembered per file for as long as the page lives.

describe('ReceiptPicture', () => {
  it('shows the thumbnail the server made', () => {
    const { container } = render(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(101) })} />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/101_thumb.jpg?sig=1')
  })

  it('keeps the link on screen when the list reloads with a newly signed one', () => {
    const { container, rerender } = render(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(102) })} />)
    rerender(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(102, { thumb_600_by_600_url: 'https://cdn.test/102_thumb.jpg?sig=2' }) })} />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/102_thumb.jpg?sig=1')
  })

  it('tries the newest link when the one on screen stops working', () => {
    const { container, rerender } = render(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(103) })} />)
    rerender(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(103, { thumb_600_by_600_url: 'https://cdn.test/103_thumb.jpg?sig=2' }) })} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/103_thumb.jpg?sig=2')
  })

  it('shows the reading stand-in for a pending receipt whose picture does not load', () => {
    const { container } = render(<ReceiptPicture receipt={pendingReceipt(1, { file: receiptFile(104) })} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('span')?.className).toContain('border-dashed')
  })

  it('shows the unreadable stand-in for a rejected receipt without a picture', () => {
    const { container } = render(<ReceiptPicture receipt={rejectedReceipt(1, { file: receiptFile(105, { thumb_600_by_600_url: '' }) })} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('span')?.className).toContain('bg-ink/75')
  })

  it('shows the plain stand-in for a filed receipt without a picture', () => {
    const { container } = render(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(106, { thumb_600_by_600_url: '' }) })} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('stops asking after two links of one file failed', () => {
    const { container, rerender } = render(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(107) })} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    rerender(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(107, { thumb_600_by_600_url: 'https://cdn.test/107_thumb.jpg?sig=2' }) })} />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    rerender(<ReceiptPicture receipt={processedReceipt(1, { file: receiptFile(107, { thumb_600_by_600_url: 'https://cdn.test/107_thumb.jpg?sig=3' }) })} />)
    expect(container.querySelector('img')).toBeNull()
  })

  it('survives a receipt without a file', () => {
    const receipt = { status: 'Pending', file: undefined as never }
    const { container } = render(<ReceiptPicture receipt={receipt} />)
    expect(container.querySelector('img')).toBeNull()
  })
})
