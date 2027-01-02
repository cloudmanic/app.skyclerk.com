//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useRef, useState } from 'react'
import type { DurationFormat } from '../../lib/duration'
import { checkProject, hasChanges, keepProblems, numberAt, numberProblem, settle, withNumber, type FieldKey, type FormState, type NumberKey, type Problems, type ProjectDraft } from './projectDraft'

/** What every field for a number needs. */
export interface NumberFieldState {
  value: number | null
  onChange: (value: number | null) => void
  onProblem: (problem: string | null) => void
  problem: string | null
  disabled: boolean
}

/** A project while it is typed, as all parts of the form share it. */
export interface ProjectForm {
  /** The form as it was opened. */
  start: ProjectDraft
  draft: ProjectDraft
  /** What the number fields say about text that they cannot read. */
  unreadable: Problems
  /** How the business writes hours. */
  timeFormat: DurationFormat
  /** True for an archived project, which can be looked at and not changed. */
  isLocked: boolean
  /** True when leaving would lose something. */
  isChanged: boolean
  /** Changes the project. The newest version is passed in, so that a late answer never undoes what was typed since. */
  change: (next: (now: ProjectDraft) => ProjectDraft) => void
  /** Returns the props of the field for a number. */
  number: (key: NumberKey) => NumberFieldState
  /** Returns what is wrong with a field that holds no number. */
  problemAt: (key: FieldKey) => string | null
  /** Checks everything and shows what is wrong. `ready` is the project to save, when nothing is. */
  check: () => { ready: ProjectDraft | null; problems: Problems }
  /** Shows what the server found wrong. */
  refuse: (problems: Problems) => void
}

/**
 * Keeps what is typed about a project, with what is wrong with it.
 */
export function useProjectForm(begin: () => ProjectDraft, isLocked: boolean, timeFormat: DurationFormat): ProjectForm {
  const [start] = useState(begin)
  const [shown, setShown] = useState<FormState>({ draft: start, unreadable: {}, problems: {} })
  // Enter tells of a problem and sends the form in one press, before React draws again. The save then reads it here.
  const latest = useRef(shown)

  /** Keeps a new version, for the screen and for whatever asks for it before the screen is drawn. */
  function put(next: FormState) {
    latest.current = next
    setShown(next)
  }

  /** Changes the project, and cleans up after the fields that went away with it. */
  function change(next: (now: ProjectDraft) => ProjectDraft) {
    const { draft, unreadable, problems } = latest.current
    const settled = settle(draft, next(draft), start, unreadable)
    put({ ...settled, problems: keepProblems(problems, draft, settled.draft) })
  }

  /** Remembers that a field holds text that is no number, or that it does not any more. Both are blank to the draft. */
  function setUnreadable(key: NumberKey, problem: string | null) {
    const { draft, unreadable, problems } = latest.current
    const without = (all: Problems) => Object.fromEntries(Object.entries(all).filter(([each]) => each !== key))
    put({ draft, unreadable: problem ? { ...unreadable, [key]: problem } : without(unreadable), problems: without(problems) })
  }

  const { draft, unreadable, problems } = shown
  return {
    start,
    draft,
    unreadable,
    timeFormat,
    isLocked,
    isChanged: !isLocked && hasChanges(start, draft, unreadable),
    change,
    number: (key) => ({
      value: numberAt(draft, key),
      onChange: (value) => change((now) => withNumber(now, key, value)),
      onProblem: (problem) => setUnreadable(key, problem),
      problem: numberProblem(draft, key, unreadable) ?? problems[key] ?? null,
      disabled: isLocked,
    }),
    problemAt: (key) => problems[key] ?? null,
    check() {
      const now = latest.current
      const found = checkProject(now.draft, start, now.unreadable)
      put({ ...now, problems: found })
      return { ready: Object.keys(found).length > 0 ? null : now.draft, problems: found }
    },
    refuse: (found) => put({ ...latest.current, problems: found }),
  }
}
