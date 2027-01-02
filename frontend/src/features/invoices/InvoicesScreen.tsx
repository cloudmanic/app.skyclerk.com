//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { FileText, Lock } from 'lucide-react'
import { useRefresh } from '../../api/core'
import { useMembers, useRole } from '../../api/members'
import { Screen } from '../../design/screen'
import { EmptyState, ErrorState, LoadingState } from '../../design/states'

/**
 * The invoices of the business, for the owner and admins. It waits for the role, so that a member never sees the
 * list go away and an admin never sees the closed state.
 */
export function InvoicesScreen() {
  const { role, canManage, isLoading } = useRole()
  const refresh = useRefresh()
  return (
    <Screen title="Invoices" headline="Send it. Get paid." width="wide" back="/more" backOnlyNarrow>
      {canManage ? (
        <EmptyState
          icon={<FileText size={24} strokeWidth={2.4} aria-hidden="true" />}
          title="No invoices yet"
          message="The invoices you send will show up here, with what is paid and what is still owed."
        />
      ) : role ? (
        <ClosedToMembers />
      ) : isLoading ? (
        <LoadingState />
      ) : (
        <ErrorState message="We could not load your invoices. Please try again." onRetry={() => void refresh('members')} />
      )}
    </Screen>
  )
}

/**
 * What a member sees in place of the invoices. It names the owner, so the member knows whom to ask.
 */
function ClosedToMembers() {
  const { data: people } = useMembers()
  const owner = people?.find((person) => person.role === 'owner')
  return <EmptyState icon={<Lock size={22} strokeWidth={2.4} aria-hidden="true" />} title="For the owner and admins" message={`Ask ${owner?.name ?? 'the owner'} if you need to see an invoice.`} />
}
