//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fresh, TEAM } from './formTesting'
import { chooseBudget, chooseType } from './projectDraft'
import { useProjectForm } from './useProjectForm'

const UNREADABLE = 'Type an amount, such as 1,200.'

/** Opens a form for a new project that could be saved. */
function open(isLocked = false) {
  return renderHook(() => useProjectForm(() => fresh(TEAM), isLocked, 'decimal')).result
}

describe('useProjectForm', () => {
  it('gives each number field its value, and takes what is typed', () => {
    const form = open()
    expect(form.current.number('rate')).toMatchObject({ value: 9500, problem: null, disabled: false })
    expect(form.current.isChanged).toBe(false)
    act(() => form.current.number('rate').onChange(10500))
    expect(form.current.number('rate').value).toBe(10500)
    expect(form.current.isChanged).toBe(true)
  })

  it('shows a number that is too high at once, and a blank one only after a try to save', () => {
    const form = open()
    act(() => form.current.number('rate').onChange(-100))
    expect(form.current.number('rate').problem).toBe('The rate must be between 0 and 1,000,000.00.')
    act(() => form.current.number('rate').onChange(100))
    act(() => form.current.change((now) => chooseBudget(now, 'hours')))
    expect(form.current.number('hours').problem).toBeNull()
    act(() => void form.current.check())
    expect(form.current.number('hours').problem).toBe('Type how many hours the budget is.')
    act(() => form.current.number('hours').onChange(3600))
    expect(form.current.number('hours').problem).toBeNull()
  })

  it('knows of a wrong text before the screen is drawn again', () => {
    const form = open()
    act(() => {
      form.current.number('rate').onChange(null)
      form.current.number('rate').onProblem(UNREADABLE)
      expect(form.current.check()).toEqual({ ready: null, problems: { rate: UNREADABLE } })
    })
    expect(form.current.isChanged).toBe(true)
    // An empty field is right again, and the draft cannot tell it from a wrong one.
    act(() => form.current.number('rate').onProblem(null))
    expect(form.current.number('rate').problem).toBeNull()
  })

  it('puts a number back that could not be read when its field goes away', () => {
    const form = open()
    act(() => form.current.number('rate').onChange(null))
    act(() => form.current.number('rate').onProblem(UNREADABLE))
    act(() => form.current.change((now) => chooseType(now, 'fixed_fee')))
    act(() => form.current.change((now) => chooseType(now, 'time_materials')))
    expect(form.current.number('rate')).toMatchObject({ value: 9500, problem: null })
    expect(form.current.isChanged).toBe(false)
  })

  it('returns the project when nothing is wrong', () => {
    const form = open()
    act(() => form.current.change((now) => ({ ...now, code: 'WEB' })))
    act(() => expect(form.current.check()).toEqual({ ready: form.current.draft, problems: {} }))
  })

  it('keeps what the server said until that field changes', () => {
    const form = open()
    act(() => form.current.refuse({ name: 'This client already has an active project with this name.', client: 'This client is archived.' }))
    act(() => form.current.change((now) => ({ ...now, name: 'Other' })))
    expect(form.current.problemAt('name')).toBeNull()
    expect(form.current.problemAt('client')).toBe('This client is archived.')
  })

  it('is switched off for an archived project, and never asks before it is left', () => {
    const form = open(true)
    expect(form.current.number('rate').disabled).toBe(true)
    act(() => form.current.change((now) => ({ ...now, name: 'Other' })))
    expect(form.current.isChanged).toBe(false)
  })
})
