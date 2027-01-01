//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactElement } from 'react'
import { PenWord, type PenTone } from './marks'

/** The things that have a status. */
export type Kind = 'invoice' | 'estimate' | 'payment' | 'timer'

/** How a status is written: the word and its ink. */
type Word = [word: string, tone: PenTone]

// Every status word of the app is in this table, so that one status never has two names. The keys are the server's.
const WORDS: Record<Kind, Record<string, Word>> = {
  invoice: {
    draft: ['Draft', 'quiet'],
    sent: ['Sent', 'blue'],
    viewed: ['Viewed', 'blue'],
    partial: ['Partial', 'blue'],
    paid: ['Paid', 'green'],
    late: ['Late', 'red'],
    written_off: ['Written off', 'red'],
  },
  estimate: {
    draft: ['Draft', 'quiet'],
    sent: ['Sent', 'blue'],
    accepted: ['Accepted', 'green'],
    declined: ['Declined', 'red'],
    expired: ['Expired', 'red'],
  },
  payment: {
    pending: ['Pending', 'blue'],
    succeeded: ['Received', 'green'],
    failed: ['Failed', 'red'],
    partially_refunded: ['Partly refunded', 'blue'],
    refunded: ['Refunded', 'blue'],
    disputed: ['Disputed', 'red'],
  },
  timer: {
    running: ['Running', 'green'],
  },
}

/**
 * Looks up a status. One that is not in the table keeps its own text, so that a page that was opened before the
 * server learned a new status still says something true.
 */
function wordOf(kind: Kind, status: string): Word {
  return Object.hasOwn(WORDS[kind], status) ? WORDS[kind][status] : [status, 'quiet']
}

/**
 * Returns the word for a status without its ink, for a list, a filter or a screen reader.
 */
export function statusLabel(kind: Kind, status: string): string {
  return wordOf(kind, status)[0]
}

/**
 * The status of an invoice, an estimate, a payment or a timer, written in pen. `lands` makes the word land, for a
 * status that just changed.
 */
export function StatusWord({ kind, status, lands }: { kind: Kind; status: string; lands?: boolean }): ReactElement | null {
  const [word, tone] = wordOf(kind, status)
  if (!word) return null
  return (
    <PenWord tone={tone} lands={lands}>
      {word}
    </PenWord>
  )
}
