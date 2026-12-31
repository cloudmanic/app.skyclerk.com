//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { FormEvent, ReactNode } from 'react'
import type { To } from 'react-router'
import { HandNote } from '../../design/pen'
import { Screen, ScreenEnvProvider } from '../../design/screen'

interface AuthLayoutProps {
  /** The plain name of the screen, for the browser tab. */
  title: string
  /** The sentence in the hero. */
  headline: string
  /** Where Back goes. Leave it out on the sign-in screen, which is the first one. */
  back?: To
  /** The word beside the Back arrow. */
  backLabel?: string
  /** What stands in the hero under the headline, after the brand's own line. */
  hero?: ReactNode
  /** The buttons at the foot of the screen. A button of type `submit` sends the form. */
  bottom?: ReactNode
  /** Runs when the form is sent, by its button or by Enter in a field. */
  onSubmit?: () => void
  children: ReactNode
}

/**
 * The frame of the signed-out screens: the brand and a headline in the hero, a form on the page.
 */
export function AuthLayout({ title, headline, back, backLabel, hero, bottom, onSubmit, children }: AuthLayoutProps) {
  /** Keeps the browser from reloading the page, then hands over to the screen. */
  function submit(event: FormEvent) {
    event.preventDefault()
    onSubmit?.()
  }
  // The form goes around the whole screen because the button that sends it sits at the foot, outside the fields.
  return (
    <form onSubmit={submit} noValidate>
      <ScreenEnvProvider businessName="Skyclerk" namesAlways>
        <Screen
          title={title}
          headline={headline}
          width="form"
          placement="side"
          back={back}
          backLabel={backLabel}
          bottom={bottom}
          hero={
            <>
              <HandNote turn={-1.5} className="mt-3 block">
                simple bookkeeping for small businesses
              </HandNote>
              {hero}
            </>
          }
        >
          {children}
        </Screen>
      </ScreenEnvProvider>
    </form>
  )
}
