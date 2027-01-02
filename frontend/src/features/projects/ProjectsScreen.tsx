//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { Folder } from 'lucide-react'
import { Screen } from '../../design/screen'
import { EmptyState } from '../../design/states'
import { TimeTabs } from '../time/TimeTabs'

/**
 * The projects of the business. They belong to the place Time and stand beside the timesheet.
 */
export function ProjectsScreen() {
  return (
    <Screen title="Projects" headline="Every project, on the clock." width="wide" back="/more" backOnlyNarrow hero={<TimeTabs />}>
      <EmptyState icon={<Folder size={24} strokeWidth={2.4} aria-hidden="true" />} title="No projects yet" message="Projects hold the work you do for a client." />
    </Screen>
  )
}
