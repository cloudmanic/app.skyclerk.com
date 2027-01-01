//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PenWord, type PenTone } from './marks'
import { statusLabel, StatusWord, type Kind } from './status'

/** Returns the classes of a word in an ink. */
function inkOf(tone: PenTone): string {
  const { container, unmount } = render(<PenWord tone={tone}>word</PenWord>)
  const classes = (container.firstElementChild as HTMLElement).className
  unmount()
  return classes
}

describe('StatusWord', () => {
  it.each<[kind: Kind, status: string, word: string, tone: PenTone]>([
    ['invoice', 'draft', 'Draft', 'quiet'],
    ['invoice', 'sent', 'Sent', 'blue'],
    ['invoice', 'viewed', 'Viewed', 'blue'],
    ['invoice', 'partial', 'Partial', 'blue'],
    ['invoice', 'paid', 'Paid', 'green'],
    ['invoice', 'late', 'Late', 'red'],
    ['invoice', 'written_off', 'Written off', 'red'],
    ['estimate', 'draft', 'Draft', 'quiet'],
    ['estimate', 'sent', 'Sent', 'blue'],
    ['estimate', 'accepted', 'Accepted', 'green'],
    ['estimate', 'declined', 'Declined', 'red'],
    ['estimate', 'expired', 'Expired', 'red'],
    ['payment', 'pending', 'Pending', 'blue'],
    ['payment', 'succeeded', 'Received', 'green'],
    ['payment', 'failed', 'Failed', 'red'],
    ['payment', 'partially_refunded', 'Partly refunded', 'blue'],
    ['payment', 'refunded', 'Refunded', 'blue'],
    ['payment', 'disputed', 'Disputed', 'red'],
    ['timer', 'running', 'Running', 'green'],
  ])('writes the %s status %s as %s in %s', (kind, status, word, tone) => {
    render(<StatusWord kind={kind} status={status} />)
    expect(screen.getByText(word).className).toBe(inkOf(tone))
    expect(statusLabel(kind, status)).toBe(word)
  })

  it.each(['archived', 'constructor'])('writes a status it does not know, such as %s, as it is', (status) => {
    render(<StatusWord kind="invoice" status={status} />)
    expect(screen.getByText(status).className).toBe(inkOf('quiet'))
    expect(statusLabel('invoice', status)).toBe(status)
  })

  it('draws nothing for no status', () => {
    const { container } = render(<StatusWord kind="invoice" status="" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lands when its status just changed', () => {
    render(<StatusWord kind="invoice" status="paid" lands />)
    expect(screen.getByText('Paid')).toHaveClass('animate-land')
  })
})
