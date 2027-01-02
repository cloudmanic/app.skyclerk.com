//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { Link } from 'react-router'
import { useProjects } from '../../api/projects'
import { useTimeFormat } from '../../api/time'
import type { ProjectRow as Project } from '../../api/types'
import { Disclosure, RowGroup } from '../../design/groups'
import { ListRow, ROW_PRESS } from '../../design/rows'
import { SectionState } from '../../design/states'
import { cx } from '../../lib/cx'
import { formatDuration, type DurationFormat } from '../../lib/duration'
import { useCents } from '../../lib/money'
import { plural } from '../../lib/text'
import { TYPE_WORDS } from '../projects/projectText'

/**
 * The projects of a client on its page, with what can still be billed. The archived ones stay folded away.
 */
export function ClientProjects({ clientId }: { clientId: number }) {
  const active = useProjects({ client_id: clientId, status: 'active' })
  const archived = useProjects({ client_id: clientId, status: 'archived' })
  const hours = useTimeFormat()
  const [showsArchived, setShowsArchived] = useState(false)

  /** Loads the lists that did not load. */
  function retry() {
    for (const list of [active, archived]) if (list.isError) void list.refetch()
  }

  if (!active.data || !archived.data || hours.isPending) {
    return (
      <RowGroup title="Projects">
        <SectionState onRetry={active.isError || archived.isError ? retry : undefined} />
      </RowGroup>
    )
  }
  const [current, old] = [active.data.items, archived.data.items]
  return (
    <RowGroup title="Projects" detail={current.length > 0 ? String(current.length) : undefined}>
      {current.map((project) => (
        <ProjectRow key={project.id} project={project} timeFormat={hours.format} />
      ))}
      {old.length > 0 && (
        <Disclosure title={plural(old.length, 'archived project')} open={showsArchived} onToggle={() => setShowsArchived((was) => !was)}>
          {old.map((project) => (
            <ProjectRow key={project.id} project={project} timeFormat={hours.format} isArchived />
          ))}
        </Disclosure>
      )}
      {current.length + old.length === 0 && <ListRow title="No projects yet" subtitle="A project holds the work, the rate and the hours." />}
    </RowGroup>
  )
}

/**
 * One project, which opens its page. What can be billed is left out where nothing ever will be: on an archived
 * project, and on one that is not billed.
 */
function ProjectRow({ project, timeFormat, isArchived }: { project: Project; timeFormat: DurationFormat; isArchived?: boolean }) {
  const cents = useCents()
  const facts = [project.code, TYPE_WORDS[project.type], !isArchived && `${formatDuration(project.month_seconds, timeFormat)} hours this month`]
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
