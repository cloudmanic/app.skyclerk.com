//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { Clock } from 'lucide-react'
import { useState } from 'react'
import { Screen } from '../../design/screen'
import { EmptyState } from '../../design/states'
import { formatDayShort } from '../../lib/dates'
import { TimeTabs } from './TimeTabs'

/**
 * The first screen of Time: the hours of a day.
 */
export function TimeScreen() {
  const [today] = useState(() => new Date())
  return (
    <Screen title="Time" headline="Every hour, accounted for." trailing={formatDayShort(today)} back="/more" backOnlyNarrow hero={<TimeTabs />}>
      <EmptyState icon={<Clock size={24} strokeWidth={2.4} aria-hidden="true" />} title="No time yet" message="The hours you track will show up here, day by day." />
    </Screen>
  )
}
