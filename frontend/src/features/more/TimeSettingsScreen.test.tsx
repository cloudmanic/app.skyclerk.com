//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { memberFixture, profileFixture, timeSettingsFixture } from '../../api/testing'
import type { TimeSettings } from '../../api/time'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../../test/server'
import { at, ME_MEMBER, meRoute, SAM_MEMBER } from './testData'
import { TimeSettingsScreen } from './TimeSettingsScreen'

const GET = `GET ${at('/time-settings')}`
const PUT = `PUT ${at('/time-settings')}`
const PROFILE = `GET ${at('/business-profile')}`
const MEMBERS = `GET ${at('/members')}`

const ROUNDED = ' Your timesheet still shows the exact time. A change here also applies to time you have not billed yet.'
const RANGE = 'Type a number from 1 to 23.'

/**
 * Opens the screen for the owner. The pretend server keeps what is saved, as the real one does, and says how many
 * entries a save rounded again.
 */
function renderSettings(settings: Partial<TimeSettings> = {}, { routes = {}, rounded = 0 }: { routes?: Record<string, Handler>; rounded?: number } = {}) {
  let stored = timeSettingsFixture(settings)
  const server = mockServer({
    ...meRoute(),
    [PROFILE]: json(profileFixture({ time_zone: 'America/Los_Angeles' })),
    [GET]: () => json(stored),
    [PUT]: ({ body }) => {
      stored = { ...stored, ...(body as Partial<TimeSettings>), updated_at: '2027-03-02T17:04:05Z' }
      return json({ ...stored, rounded_entries: rounded })
    },
    ...routes,
  })
  return { server, ...renderScreen(<TimeSettingsScreen />, { route: '/settings/time' }) }
}

/** Waits for the form and returns its save button. */
async function saveButton(): Promise<HTMLElement> {
  return screen.findByTestId('time-save')
}

/** Returns one answer of a question. */
function answer(name: string): HTMLElement {
  return screen.getByRole('radio', { name })
}

describe('TimeSettingsScreen', () => {
  it('shows the defaults on the first visit, in the order of the page, with nothing to save', async () => {
    renderSettings()
    expect(screen.getByRole('status', { name: 'Getting your time settings…' })).toBeInTheDocument()
    expect(await saveButton()).toBeDisabled()
    expect(screen.getByTestId('screen-title')).toHaveTextContent('How you count time.')
    expect(screen.getByText('Choose how hours look, how they round, and when to nudge you.')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['How hours look', 'Rounding', 'Forgotten timers', 'Your week'])
    expect(answer('1:30')).toBeChecked()
    expect(answer('Leave time as it is')).toBeChecked()
    expect(screen.getByRole('switch', { name: 'Tell me when a timer runs long' })).toBeChecked()
    expect(screen.getByLabelText('After')).toHaveValue('10')
    expect(screen.getByText('Your invoices use the exact time.')).toBeInTheDocument()
    const week = screen.getByText('Starts on Monday').closest('a')
    expect(week).toHaveAttribute('href', '/settings/business')
    expect(week).toHaveTextContent('Los Angeles time. Change it in Business profile.')
  })

  it('shows what is stored', async () => {
    renderSettings({ time_format: 'decimal', rounding_mode: 'up', rounding_minutes: 6, long_timer_hours: 4 }, { routes: { [PROFILE]: json(profileFixture({ week_start: 'sunday' })) } })
    await saveButton()
    expect(answer('1.50')).toBeChecked()
    expect(answer('Always up to the next step')).toBeChecked()
    expect(screen.getByRole('tab', { name: '6 min' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('After')).toHaveValue('4')
    expect(screen.getByText('Starts on Sunday')).toBeInTheDocument()
  })

  it('sends all five settings, also those that are hidden, and stays', async () => {
    const { user, server, location } = renderSettings({ rounding_minutes: 30, long_timer_hours: 12 })
    const save = await saveButton()
    await user.click(answer('1.50'))
    await user.click(screen.getByRole('switch'))
    await user.click(save)
    expect(await screen.findByTestId('toast')).toHaveTextContent('Your time settings are saved.')
    expect(server.calls(PUT)[0].body).toEqual({ time_format: 'decimal', rounding_mode: 'none', rounding_minutes: 30, long_timer_enabled: false, long_timer_hours: 12 })
    expect(location()).toBe('/settings/time')
    await waitFor(() => expect(save).toBeDisabled())
    expect(save).toHaveTextContent('Save changes')
    expect(answer('1.50')).toBeChecked()
    expect(screen.getByRole('switch')).not.toBeChecked()
  })

  it('turns the button off again when a change is taken back', async () => {
    const { user } = renderSettings()
    const save = await saveButton()
    await user.click(answer('1.50'))
    expect(save).toBeEnabled()
    await user.click(answer('1:30'))
    expect(save).toBeDisabled()
  })

  it.each([
    [1, 'Saved. 1 unbilled entry was rounded again.'],
    [42, 'Saved. 42 unbilled entries were rounded again.'],
    [1204, 'Saved. 1,204 unbilled entries were rounded again.'],
  ])('says that %i entries were rounded again', async (rounded, message) => {
    const { user } = renderSettings({}, { rounded })
    await saveButton()
    await user.click(answer('To the nearest step'))
    await user.click(screen.getByTestId('time-save'))
    expect(await screen.findByTestId('toast')).toHaveTextContent(message)
  })

  it('shows the step while time is rounded, and keeps it while it is not', async () => {
    const { user } = renderSettings()
    await saveButton()
    expect(screen.queryByRole('tablist', { name: 'Step' })).not.toBeInTheDocument()
    await user.click(answer('To the nearest step'))
    expect(screen.getByRole('tab', { name: '15 min' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: '30 min' }))
    await user.click(answer('Leave time as it is'))
    expect(screen.queryByRole('tablist', { name: 'Step' })).not.toBeInTheDocument()
    await user.click(answer('Always up to the next step'))
    expect(screen.getByRole('tab', { name: '30 min' })).toHaveAttribute('aria-selected', 'true')
  })

  it('explains the rounding with the chosen mode, step and way to show hours', async () => {
    const { user } = renderSettings()
    await saveButton()
    const examples: Array<[string, string, string]> = [
      ['6 min', '1:02 counts as 1:00, and 1:03 as 1:06.', '1:01 counts as 1:06.'],
      ['15 min', '1:07 counts as 1:00, and 1:08 as 1:15.', '1:01 counts as 1:15.'],
      ['30 min', '1:14 counts as 1:00, and 1:15 as 1:30.', '1:01 counts as 1:30.'],
    ]
    for (const [step, nearest, up] of examples) {
      await user.click(answer('To the nearest step'))
      await user.click(screen.getByRole('tab', { name: step }))
      expect(screen.getByText(nearest + ROUNDED)).toBeInTheDocument()
      await user.click(answer('Always up to the next step'))
      expect(screen.getByText(up + ROUNDED)).toBeInTheDocument()
    }
    await user.click(answer('1.50'))
    expect(screen.getByText('1.02 counts as 1.50.' + ROUNDED)).toBeInTheDocument()
  })

  it('hides the hours with the switch and brings them back', async () => {
    const { user } = renderSettings()
    await saveButton()
    await user.clear(screen.getByLabelText('After'))
    await user.type(screen.getByLabelText('After'), '5')
    await user.click(screen.getByRole('switch'))
    expect(screen.queryByLabelText('After')).not.toBeInTheDocument()
    await user.click(screen.getByRole('switch'))
    expect(screen.getByLabelText('After')).toHaveValue('5')
  })

  it.each(['0', '24', ''])('does not send %j hours, and gives the field the keyboard', async (typed) => {
    const { user, server } = renderSettings()
    const save = await saveButton()
    const field = screen.getByLabelText('After')
    await user.clear(field)
    if (typed) await user.type(field, typed)
    await user.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent(RANGE)
    expect(field).toHaveFocus()
    expect(server.calls(PUT)).toHaveLength(0)

    await user.clear(field)
    await user.type(field, '23{Enter}')
    expect(await screen.findByTestId('toast')).toBeInTheDocument()
    expect(server.calls(PUT)[0].body).toMatchObject({ long_timer_hours: 23 })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('goes back to the stored hours when the warning is turned off over hours that cannot be read', async () => {
    const { user, server } = renderSettings()
    const save = await saveButton()
    await user.clear(screen.getByLabelText('After'))
    await user.type(screen.getByLabelText('After'), '99')
    await user.click(save)
    await user.click(screen.getByRole('switch'))
    await user.click(save)
    expect(await screen.findByTestId('toast')).toBeInTheDocument()
    expect(server.calls(PUT)[0].body).toMatchObject({ long_timer_enabled: false, long_timer_hours: 10 })
    await user.click(screen.getByRole('switch'))
    expect(screen.getByLabelText('After')).toHaveValue('10')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('can be used with the keyboard alone', async () => {
    const { user, server } = renderSettings()
    await saveButton()
    answer('1:30').focus()
    await user.keyboard('{ArrowDown}')
    expect(answer('1.50')).toBeChecked()
    await user.tab()
    expect(answer('Leave time as it is')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(answer('To the nearest step')).toBeChecked()
    await user.tab()
    await user.keyboard('{Home}{Enter}')
    expect(screen.getByRole('tab', { name: '6 min' })).toHaveAttribute('aria-selected', 'true')
    screen.getByRole('switch').focus()
    await user.keyboard(' ')
    expect(screen.getByRole('switch')).not.toBeChecked()
    await user.keyboard(' ')
    await user.tab()
    expect(screen.getByLabelText('After')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(await screen.findByTestId('toast')).toBeInTheDocument()
    expect(server.calls(PUT)[0].body).toEqual({ time_format: 'decimal', rounding_mode: 'nearest', rounding_minutes: 6, long_timer_enabled: true, long_timer_hours: 10 })
  })

  it('shows the messages of the server under their fields and gives the first one the keyboard', async () => {
    const { user } = renderSettings({ rounding_mode: 'up' }, { routes: { [PUT]: failFields({ long_timer_hours: 'Too many hours.', rounding_minutes: 'Not that step.', time_format: 'Not that look.' }) } })
    const save = await saveButton()
    await user.click(answer('1.50'))
    await user.click(save)
    await waitFor(() => expect(screen.getAllByRole('alert').map((message) => message.textContent)).toEqual(['Not that look.', 'Not that step.', 'Too many hours.']))
    expect(answer('1.50')).toHaveFocus()
    expect(screen.getByLabelText('After')).toHaveAttribute('aria-invalid', 'true')

    await user.click(screen.getByRole('tab', { name: '6 min' }))
    expect(screen.queryByText('Not that step.')).not.toBeInTheDocument()
    expect(screen.getByText('Too many hours.')).toBeInTheDocument()
  })

  it('shows any other refusal above the button and keeps what was chosen', async () => {
    const { user } = renderSettings({}, { routes: { [PUT]: fail('The server is resting.', 500) } })
    const save = await saveButton()
    await user.click(answer('To the nearest step'))
    await user.click(save)
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is resting.')
    expect(save).toBeEnabled()
    expect(answer('To the nearest step')).toBeChecked()
  })

  it('shows a message about a hidden field above the button', async () => {
    const { user } = renderSettings({}, { routes: { [PUT]: failFields({ rounding_minutes: 'Choose 6, 15 or 30 minutes.' }) } })
    const save = await saveButton()
    await user.click(answer('1.50'))
    await user.click(save)
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose 6, 15 or 30 minutes.')
  })

  it('is busy while it saves, and keeps what is changed in the meantime', async () => {
    let finish: () => void = () => {}
    const { user } = renderSettings({}, { routes: { [PUT]: () => new Promise((resolve) => (finish = () => resolve(json({ ...timeSettingsFixture({ time_format: 'decimal' }), rounded_entries: 0 })))) } })
    const save = await saveButton()
    await user.click(answer('1.50'))
    await user.click(save)
    expect(save).toHaveAttribute('aria-busy', 'true')
    expect(save).toBeDisabled()
    await user.click(answer('To the nearest step'))
    finish()
    await screen.findByTestId('toast')
    expect(answer('To the nearest step')).toBeChecked()
    expect(save).toBeEnabled()
  })

  it('follows a save by somebody else, also after a choice that was taken back', async () => {
    const { user, server, client } = renderSettings()
    const save = await saveButton()
    await user.click(answer('1.50'))
    await user.click(answer('1:30'))
    server.on({ [GET]: json(timeSettingsFixture({ time_format: 'decimal' })) })
    await act(() => client.invalidateQueries({ queryKey: ['account', 1, 'time'] }))
    await waitFor(() => expect(answer('1.50')).toBeChecked())
    expect(save).toBeDisabled()
  })

  it('keeps a choice that is taken back during the save', async () => {
    let finish: () => void = () => {}
    const { user, server } = renderSettings({}, { routes: { [PUT]: () => new Promise((resolve) => (finish = () => resolve(json({ ...timeSettingsFixture({ time_format: 'decimal' }), rounded_entries: 0 })))) } })
    const save = await saveButton()
    await user.click(answer('1.50'))
    await user.click(save)
    await user.click(answer('1:30'))
    server.on({ [GET]: json(timeSettingsFixture({ time_format: 'decimal' })) })
    finish()
    await screen.findByTestId('toast')
    expect(answer('1:30')).toBeChecked()
    await waitFor(() => expect(save).toBeEnabled())
  })

  it('can still save when somebody else turned the warning off over hours that cannot be read', async () => {
    const { user, server, client } = renderSettings()
    const save = await saveButton()
    await user.clear(screen.getByLabelText('After'))
    await user.type(screen.getByLabelText('After'), '99')
    server.on({ [GET]: json(timeSettingsFixture({ long_timer_enabled: false, long_timer_hours: 8 })) })
    await act(() => client.invalidateQueries({ queryKey: ['account', 1, 'time'] }))
    await waitFor(() => expect(screen.queryByLabelText('After')).not.toBeInTheDocument())
    await user.click(save)
    expect(await screen.findByTestId('toast')).toBeInTheDocument()
    expect(server.calls(PUT)[0].body).toMatchObject({ long_timer_enabled: false, long_timer_hours: 8 })
  })

  it('asks before it is left with a change, and not when nothing changed', async () => {
    const { user, location } = renderSettings()
    await saveButton()
    await user.click(answer('1.50'))
    await user.click(screen.getByText('Starts on Monday'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Leave without saving?')
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(location()).toBe('/settings/time')
    await user.click(screen.getByTestId('time-save'))
    await screen.findByTestId('toast')
    await waitFor(() => expect(screen.getByTestId('time-save')).toBeDisabled())
    await user.click(screen.getByTestId('back'))
    expect(location()).toBe('/more')
  })

  it.each([
    ['settings', GET],
    ['business profile', PROFILE],
  ])('says why the %s did not load, and tries again', async (_name, route) => {
    const { user, server } = renderSettings({}, { routes: { [route]: fail('The server is resting.', 500) } })
    expect(await screen.findByText('The server is resting.')).toBeInTheDocument()
    server.on({ [route]: json(route === GET ? timeSettingsFixture() : profileFixture()) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await saveButton()).toBeInTheDocument()
  })

  it('lets an admin change them', async () => {
    renderSettings({}, { routes: { ...meRoute(ME_MEMBER), [MEMBERS]: json([{ ...SAM_MEMBER, role: 'owner' }, memberFixture({ role: 'admin' })]) } })
    expect(await saveButton()).toBeInTheDocument()
  })

  describe('as a member', () => {
    const routes = { ...meRoute(ME_MEMBER), [MEMBERS]: json([memberFixture({ role: 'member' })]) }

    /** Reads the facts as pairs of a label and a value. */
    function facts(): string[][] {
      return screen.getAllByRole('term').map((term) => [term.textContent ?? '', within(term.parentElement as HTMLElement).getByRole('definition').textContent ?? ''])
    }

    it('shows the facts and nothing to press', async () => {
      renderSettings({ rounding_mode: 'nearest', long_timer_hours: 1 }, { routes })
      expect(await screen.findByText('The owner or an admin can change this.')).toBeInTheDocument()
      expect(facts()).toEqual([
        ['Shown as', '1:30Hours and minutes'],
        ['Rounding', 'To the nearest step'],
        ['Step', '15 min'],
        ['Warning', 'After 1 hour'],
        ['Week starts', 'Monday'],
        ['Time zone', 'Los Angeles'],
      ])
      expect(screen.getByText('1:07 counts as 1:00, and 1:08 as 1:15. Your timesheet still shows the exact time.')).toBeInTheDocument()
      for (const role of ['button', 'radio', 'switch', 'textbox', 'tab']) expect(screen.queryByRole(role)).not.toBeInTheDocument()
      expect(screen.getAllByRole('link')).toEqual([screen.getByTestId('back')])
    })

    it('leaves the step out when time is not rounded', async () => {
      renderSettings({ long_timer_enabled: false }, { routes })
      await screen.findByText('The owner or an admin can change this.')
      expect(facts()).toContainEqual(['Rounding', 'Leave time as it is'])
      expect(facts()).toContainEqual(['Warning', 'Off'])
      expect(screen.queryByText('Step')).not.toBeInTheDocument()
    })
  })
})
