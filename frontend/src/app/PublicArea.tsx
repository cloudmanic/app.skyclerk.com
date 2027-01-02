//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { Outlet, ScrollRestoration } from 'react-router'

/**
 * What sits around every page that a client opens from a link, without a Skyclerk account. It stands beside the app
 * and not inside it, because the app checks in with the server, asks for a sign-in and sends a business that has to
 * pay to the paywall. Money on these pages is in US dollars until the page sets `MoneyFormatContext` itself.
 */
export function PublicArea() {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  )
}
