//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect } from 'react'

/**
 * The invoice a client opens from a link. No link leads here yet, so it only says that there is nothing to see. It does
 * not use `Screen`, because a client sees the business and not Skyclerk, also in the name of the browser tab.
 */
export function PublicInvoiceScreen() {
  useEffect(() => {
    document.title = 'Invoice'
  }, [])
  return (
    <main className="mx-auto w-full max-w-[608px] px-6 pt-[22vh] pb-10">
      <h1 className="t-title text-balance text-ink">Nothing to see yet.</h1>
      <p className="t-body mt-3.5 text-ink">This link does not lead to an invoice.</p>
    </main>
  )
}
