//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useRouteError } from 'react-router'
import { Pill } from '../design/buttons'
import { Slip } from '../design/groups'
import { PenWord } from '../design/marks'

/**
 * Says whether an error came from a part of the app that could not be downloaded. That happens when a new
 * version went live while this tab was open: the old parts are gone from the server.
 */
export function isStaleBuild(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|Importing a module script failed|error loading dynamically|is not a valid JavaScript MIME type|Unable to preload CSS/i.test(message)
}

/**
 * What a screen shows when it broke. A reload fixes the common case, a new version of the app.
 */
export function RouteError() {
  const error = useRouteError()
  const stale = isStaleBuild(error)
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <Slip className="max-w-[440px]">
        <PenWord tone={stale ? 'blue' : 'red'}>{stale ? 'New version' : 'That did not work'}</PenWord>
        <p className="t-body mt-2.5 text-ink">{stale ? 'Skyclerk was updated while this page was open. Reload to get the new version.' : 'This screen ran into a problem. Reload the page to try again.'}</p>
        <Pill variant="main" size="small" className="mt-4" onClick={() => window.location.reload()}>
          Reload
        </Pill>
      </Slip>
    </div>
  )
}
