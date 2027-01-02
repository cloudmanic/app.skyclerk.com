//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { NavLink } from 'react-router'
import { Looped } from '../../design/pen'

const TABS = [
  { to: '/time', label: 'Timesheet' },
  { to: '/projects', label: 'Projects' },
]

/**
 * The two screens of the place Time, in the look of `WordTabs`. They are links and not tabs, because each one is a
 * page with an address of its own.
 */
export function TimeTabs() {
  return (
    <nav aria-label="Time" className="mt-2.5 -ml-[13px] flex items-center gap-0.5">
      {TABS.map((tab) => (
        <NavLink key={tab.to} to={tab.to} className="flex min-h-11 items-center whitespace-nowrap hover:opacity-80 active:opacity-55">
          {({ isActive }) => (
            <Looped on={isActive} className="t-body-strong h-[30px] px-[13px] text-ink">
              {tab.label}
            </Looped>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
