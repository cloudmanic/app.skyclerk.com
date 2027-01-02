//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ReactNode } from 'react'
import { projectFixture } from '../../api/testing'
import type { Project } from '../../api/types'
import type { DurationFormat } from '../../lib/duration'
import { renderScreen } from '../../test/render'
import { JANE_MEMBER, PRIYA_MEMBER, SAM_MEMBER } from '../more/testData'
import { draftOf, newProject, type ProjectDraft } from './projectDraft'
import { ADVICE, CONSULTING, DESIGN, TRAVEL } from './testData'
import { useProjectForm, type ProjectForm } from './useProjectForm'

/** A business with one person, and one with three. */
export const SOLO = [JANE_MEMBER]
export const TEAM = [JANE_MEMBER, SAM_MEMBER, PRIYA_MEMBER]

/** The active tasks of the test business. Two of them go on every new project. */
export const TASK_LIST = [TRAVEL, DESIGN, CONSULTING, ADVICE]

/** A new project with a client and a name, which could be saved as it is. */
export function fresh(members = SOLO): ProjectDraft {
  return { ...newProject(members, TASK_LIST, { id: 12, name: 'Acme Studio' }), name: 'Website refresh' }
}

/** A saved project in the form. */
export function saved(project: Partial<Project> = {}, members = SOLO): ProjectDraft {
  return draftOf(projectFixture(project), members, TASK_LIST)
}

interface HeldProps {
  start: ProjectDraft
  isLocked: boolean
  timeFormat: DurationFormat
  keep: (form: ProjectForm) => void
  children: (form: ProjectForm) => ReactNode
}

/** Holds a form the way the screen does. */
function Held({ start, isLocked, timeFormat, keep, children }: HeldProps) {
  const form = useProjectForm(() => start, isLocked, timeFormat)
  keep(form)
  return children(form)
}

/**
 * Draws a part of the form with a project in it. `form()` is the form as it is now.
 */
export function renderPart(start: ProjectDraft, draw: (form: ProjectForm) => ReactNode, { isLocked = false, timeFormat = 'decimal' }: { isLocked?: boolean; timeFormat?: DurationFormat } = {}) {
  let now: ProjectForm | undefined
  const view = renderScreen(
    <Held start={start} isLocked={isLocked} timeFormat={timeFormat} keep={(form) => (now = form)}>
      {draw}
    </Held>,
    { route: '/projects/new' },
  )
  return { ...view, form: () => now as ProjectForm }
}
