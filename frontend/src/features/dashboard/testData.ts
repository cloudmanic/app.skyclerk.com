//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { entryFixture } from '../../api/testing'
import type { Activity } from '../../api/types'

/**
 * Builds a line of the log for a test: Jane adding an expense at Home Depot, unless told otherwise.
 */
export function makeActivity(over: Partial<Activity> = {}): Activity {
  return {
    id: 4410,
    name: 'Home Depot',
    action: 'expense',
    sub_action: 'create',
    message: 'Jane created an expense ledger entry of -84.12 from Home Depot.',
    amount: -84.12,
    user: { id: 7, first_name: 'Jane', last_name: 'Wells', email: 'jane@example.com' },
    ledger: entryFixture(),
    ledger_id: 912,
    contact_id: 0,
    label_id: 0,
    category_id: 0,
    snapclerk_id: 0,
    created_at: '2026-12-14T16:03:22.118Z',
    ...over,
  }
}
