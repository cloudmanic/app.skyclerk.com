//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera, Minus, Plus } from 'lucide-react'
import { useShell } from '../../app/shell-context'
import { Pill } from '../../design/buttons'
import { SectionLabel } from '../../design/groups'
import { HandNote, Marked } from '../../design/pen'

/**
 * What the hero says to a business with nothing in its books yet.
 */
export function WelcomeHero() {
  return (
    <div className="mt-2 flex flex-col items-start gap-3">
      <span className="ml-2" data-testid="dashboard-headline">
        <Marked className="t-display text-on-sun">Hello.</Marked>
      </span>
      <h2 className="t-headline text-ink" data-testid="dashboard-welcome">
        Welcome to your new Skyclerk account!
      </h2>
      <HandNote turn={-1.5}>your books are ready when you are</HandNote>
    </div>
  )
}

/**
 * The three ways to put the first entry in the books: income, an expense, or a picture of a receipt.
 */
export function FirstSteps() {
  const shell = useShell()
  return (
    <section className="flex max-w-[560px] flex-col items-stretch gap-3.5" data-testid="first-steps">
      <SectionLabel>Start here</SectionLabel>
      <p className="t-body text-ink2">Let’s get started by adding some income or an expense.</p>
      <Pill size="big" icon={<Plus size={20} strokeWidth={2.6} />} onClick={() => shell.addEntry('income')} data-testid="welcome-add-income">
        Add income
      </Pill>
      <Pill size="big" icon={<Minus size={20} strokeWidth={2.6} />} onClick={() => shell.addEntry('expense')} data-testid="welcome-add-expense">
        Add expense
      </Pill>
      <p className="t-body mt-1.5 text-ink2">Or snap a receipt, and Snap!Clerk fills in the entry for you.</p>
      <Pill variant="main" size="big" icon={<Camera size={20} strokeWidth={2.4} />} onClick={shell.snapReceipt} data-testid="welcome-snap-receipt">
        Snap a receipt
      </Pill>
    </section>
  )
}
