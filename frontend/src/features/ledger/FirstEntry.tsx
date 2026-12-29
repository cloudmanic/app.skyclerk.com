//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useShell } from '../../app/shell-context'
import { Pill } from '../../design/buttons'
import { Screen } from '../../design/screen'

/**
 * The ledger of a business with no entries yet: a blank page of the book and the two ways to write its
 * first line.
 */
export function FirstEntry() {
  const shell = useShell()
  return (
    <Screen
      title="Ledger"
      headline={
        <>
          Your books
          <br />
          start here.
        </>
      }
      trailing="Page one"
      bottom={
        <>
          <Pill variant="main" size="big" fills={false} className="flex-1" onClick={() => shell.addEntry('income')} data-testid="first-income">
            Add income
          </Pill>
          <Pill size="big" fills={false} className="flex-1" onClick={() => shell.addEntry('expense')} data-testid="first-expense">
            Add expense
          </Pill>
        </>
      }
    >
      <p className="t-body max-w-prose text-ink2" data-testid="first-entry">
        Every dollar in and out gets a line. Begin with the last thing you paid for, or the last time someone paid you.
      </p>
      <div aria-hidden="true" className="border-t-[1.5px] border-rule2">
        {[0, 1, 2, 3, 4].map((line) => (
          <div key={line} className="h-[58px] border-b border-dashed border-(--dashed)" />
        ))}
      </div>
    </Screen>
  )
}
