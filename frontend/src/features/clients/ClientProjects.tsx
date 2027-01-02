//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { Link } from 'react-router'
import { getPage } from '../../api/normalize'
import { useAccountQuery } from '../../api/query'
import { Disclosure, RowGroup } from '../../design/groups'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { SectionState } from '../../design/states'
import { cx } from '../../lib/cx'
import { formatDuration } from '../../lib/duration'
import { useCents } from '../../lib/money'
import { plural } from '../../lib/text'

/** What a row needs to know about a project. */
export interface ClientProject {
  id: number
  name: string
  code: string
  type: 'time_materials' | 'fixed_fee' | 'non_billable'
  /** The time of everybody on it in this month. */
  month_seconds: number
  unbilled_cents: number
}

/** How each type of project is billed, in a word. */
const TYPE_WORDS: Record<ClientProject['type'], string> = { time_materials: 'Hourly', fixed_fee: 'Fixed fee', non_billable: 'Not billed' }

/**
 * Reads the projects of a client: the ones that run, or the archived ones.
 */
function useClientProjects(clientId: number, status: 'active' | 'archived') {
  return useAccountQuery(['projects', 'client', clientId, status], async () => (await getPage<ClientProject>('/projects', { client_id: clientId, status, limit: 500 })).items)
}

/**
 * The projects of a client on its page, with what can still be billed. The archived ones stay folded away.
 */
export function ClientProjects({ clientId }: { clientId: number }) {
  const active = useClientProjects(clientId, 'active')
  const archived = useClientProjects(clientId, 'archived')
  const [showsArchived, setShowsArchived] = useState(false)

  /** Loads the lists that did not load. */
  function retry() {
    for (const list of [active, archived]) if (list.isError) void list.refetch()
  }

  if (!active.data || !archived.data) {
    return (
      <RowGroup title="Projects">
        <SectionState onRetry={active.isError || archived.isError ? retry : undefined} />
      </RowGroup>
    )
  }
  const isEmpty = active.data.length + archived.data.length === 0
  return (
    <RowGroup title="Projects" detail={active.data.length > 0 ? String(active.data.length) : undefined}>
      {active.data.map((project) => (
        <ProjectRow key={project.id} project={project} />
      ))}
      {archived.data.length > 0 && (
        <Disclosure title={plural(archived.data.length, 'archived project')} open={showsArchived} onToggle={() => setShowsArchived((was) => !was)}>
          {archived.data.map((project) => (
            <ProjectRow key={project.id} project={project} isArchived />
          ))}
        </Disclosure>
      )}
      {isEmpty && <ListRow title="No projects yet" subtitle="A project holds the work, the rate and the hours." />}
    </RowGroup>
  )
}

/**
 * One project, which opens its page. What can be billed is left out where nothing ever will be: on an archived
 * project, and on one that is not billed.
 */
function ProjectRow({ project, isArchived }: { project: ClientProject; isArchived?: boolean }) {
  const cents = useCents()
  const facts = [project.code, TYPE_WORDS[project.type], !isArchived && `${formatDuration(project.month_seconds, 'decimal')} hours this month`]
  return (
    <Link to={`/projects/${project.id}`} className={ROW_PRESS}>
      <ListRow
        title={isArchived ? <span className="text-ink2">{project.name}</span> : project.name}
        subtitle={facts.filter(Boolean).join(' · ')}
        trailing={
          !isArchived &&
          project.type !== 'non_billable' && (
            <span className="shrink-0 text-right">
              <span className={cx('t-money block', project.unbilled_cents === 0 ? 'text-ink2' : 'text-ink')}>{cents(project.unbilled_cents)}</span>
              <span className="t-meta mt-1 block text-ink2">unbilled</span>
            </span>
          )
        }
      />
    </Link>
  )
}
