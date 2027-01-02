//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Member } from '../../api/members'
import type { Me } from '../../api/types'
import type { MoneyFormat } from '../../lib/money'
import { renderScreen, TEST_ME } from '../../test/render'
import { fail, failFields, json, mockServer, NO_CONTENT, type Handler, type SeenRequest } from '../../test/server'
import { at, JANE, JANE_MEMBER, LEE_MEMBER, ME_MEMBER, meRoute, PAT_INVITE, PRIYA_MEMBER, SAM, SAM_MEMBER, SAM_OWNS } from './testData'
import { UsersScreen } from './UsersScreen'

const USERS = `GET ${at('/users')}`
const INVITES = `GET ${at('/users/invite')}`
const MEMBERS = `GET ${at('/members')}`

/** Everybody of a team, in the order of the server, which goes by name alone. */
const TEAM: Member[] = [{ ...JANE_MEMBER, name: 'Zoe Baker', first_name: 'Zoe' }, LEE_MEMBER, PRIYA_MEMBER, SAM_MEMBER].sort((a, b) => a.name.localeCompare(b.name))

/** Answers a save the way the server does: with the person as they are now. */
function savedFrom(people: Member[]): Handler {
  return (request: SeenRequest) => {
    const person = people.find((member) => request.path.endsWith(`/members/${member.id}`)) as Member
    const { archived, ...changes } = request.body as { archived: boolean }
    return json({ ...person, ...changes, archived_at: archived ? '2026-12-30T12:00:00Z' : null })
  }
}

interface Options {
  me?: Me
  people?: Member[]
  money?: MoneyFormat
  routes?: Record<string, Handler>
}

/** Draws the People screen. */
function renderPeople({ me = TEST_ME, people = TEAM, money, routes = {} }: Options = {}) {
  const server = mockServer({
    ...meRoute(me),
    [MEMBERS]: json(people),
    [INVITES]: json([]),
    [USERS]: json([JANE, SAM]),
    ...Object.fromEntries(people.map((person) => [`PUT ${at(`/members/${person.id}`)}`, savedFrom(people)])),
    ...routes,
  })
  return { server, ...renderScreen(<UsersScreen />, { route: '/settings/users', money }) }
}

/** Draws the screen of somebody who works alone, once their rate is there. */
async function renderAlone(options: Options = {}) {
  const rendered = renderPeople({ people: [JANE_MEMBER], ...options })
  await screen.findByRole('textbox', { name: 'Your hourly rate' })
  return rendered
}

/** Draws the screen of a team, once the table is there. */
async function renderTeam(options: Options = {}) {
  const rendered = renderPeople(options)
  await screen.findByRole('table', { name: 'People' })
  return rendered
}

/** Returns the row of a person in the table. */
function rowOf(id: number): HTMLElement {
  return screen.getByTestId(`person-${id}`).closest('tr') as HTMLElement
}

/** Gives the test a window as wide as a computer's, or as narrow as a phone's. */
function setWide(isWide: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: isWide, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
}

beforeEach(() => setWide(true))

describe('the People screen of one person', () => {
  it('leads with the rate and offers an invite, without a table', async () => {
    await renderAlone()
    expect(document.title).toContain('People')
    expect(screen.getByText('Just you, for now.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your hourly rate' })).toHaveValue('95.00')
    expect(screen.getByText('an hour')).toBeInTheDocument()
    expect(screen.getByText('What you charge for an hour, unless a project or a task says otherwise.')).toBeInTheDocument()
    expect(screen.getByText('Jane Baker (you)')).toBeInTheDocument()
    expect(screen.getByText('Owner')).toBeInTheDocument()
    expect(screen.getByTestId('invite')).toHaveAttribute('href', '/settings/users/add')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByTestId('rate-save')).toBeDisabled()
  })

  it('saves a new rate in cents with everything else as it was, and says so', async () => {
    const { server, user } = await renderAlone({ people: [{ ...JANE_MEMBER, cost_rate_cents: 3000 }] })
    const field = screen.getByRole('textbox', { name: 'Your hourly rate' })
    await user.clear(field)
    await user.type(field, '120.5')
    await user.click(screen.getByTestId('rate-save'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Your rate is saved.')
    expect(server.calls(`PUT ${at('/members/101')}`).map((call) => call.body)).toEqual([{ role: 'owner', default_rate_cents: 12050, cost_rate_cents: 3000, archived: false }])
  })

  it('shows the saved rate, and has nothing left to save', async () => {
    const { server, user } = await renderAlone()
    const field = screen.getByRole('textbox', { name: 'Your hourly rate' })
    await user.clear(field)
    await user.type(field, '120.5')
    server.on({ [MEMBERS]: json([{ ...JANE_MEMBER, default_rate_cents: 12050 }]) })
    await user.keyboard('{Enter}')
    await waitFor(() => expect(field).toHaveValue('120.50'))
    expect(screen.getByTestId('rate-save')).toBeDisabled()
  })

  it('asks for a first rate with an empty figure', async () => {
    await renderAlone({ people: [{ ...JANE_MEMBER, default_rate_cents: 0 }] })
    const field = screen.getByRole('textbox', { name: 'Your hourly rate' })
    expect(field).toHaveValue('')
    expect(field).toHaveAttribute('placeholder', '0.00')
    expect(screen.getByText('Set what an hour of your work costs. You can change it any time.')).toBeInTheDocument()
    expect(screen.getByTestId('rate-save')).toBeDisabled()
  })

  it('takes a rate away when the figure is cleared', async () => {
    const { server, user } = await renderAlone()
    await user.clear(screen.getByRole('textbox', { name: 'Your hourly rate' }))
    await user.click(screen.getByTestId('rate-save'))
    await screen.findByTestId('toast')
    expect(server.calls(`PUT ${at('/members/101')}`)[0].body).toMatchObject({ default_rate_cents: 0 })
  })

  it('reads and writes the rate in the money of the business', async () => {
    const { server, user } = await renderAlone({ money: { currency: 'EUR', locale: 'de-DE' } })
    const field = screen.getByRole('textbox', { name: 'Your hourly rate' })
    expect(field).toHaveValue('95,00')
    expect(screen.getByText('€')).toBeInTheDocument()
    await user.clear(field)
    await user.type(field, '1.200,5')
    await user.click(screen.getByTestId('rate-save'))
    await screen.findByTestId('toast')
    expect(server.calls(`PUT ${at('/members/101')}`)[0].body).toMatchObject({ default_rate_cents: 120050 })
  })

  it('does not save a text that is no amount', async () => {
    const { server, user } = await renderAlone()
    await user.type(screen.getByRole('textbox', { name: 'Your hourly rate' }), 'k')
    await user.click(screen.getByTestId('rate-save'))
    expect(screen.getByRole('alert')).toHaveTextContent('Type an amount, such as 1,200.')
    expect(server.calls(`PUT ${at('/members/101')}`)).toHaveLength(0)
  })

  it('puts the server’s word about the rate under it and keeps what was typed', async () => {
    const { server, user } = await renderAlone({ routes: { [`PUT ${at('/members/101')}`]: failFields({ default_rate_cents: 'The rate must be between 0 and 1,000,000.00.' }) } })
    const field = screen.getByRole('textbox', { name: 'Your hourly rate' })
    await user.clear(field)
    await user.type(field, '2000000')
    await user.click(screen.getByTestId('rate-save'))
    expect(await screen.findByText('The rate must be between 0 and 1,000,000.00.')).toBeInTheDocument()
    expect(field).toHaveAccessibleDescription('an hour The rate must be between 0 and 1,000,000.00.')
    expect(field).toHaveValue('2000000')

    server.on({ [`PUT ${at('/members/101')}`]: fail('Something broke.', 500) })
    await user.click(screen.getByTestId('rate-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('Something broke.')
    expect(field).toHaveValue('2000000')
  })
})

describe('which view the People screen shows', () => {
  it('shows the team to one person with an open invite', async () => {
    await renderTeam({ people: [JANE_MEMBER], routes: { [INVITES]: json([PAT_INVITE]) } })
    expect(screen.getByText('Who does the work.')).toBeInTheDocument()
    expect(screen.getByText('1 person can open Hilltop Bakery.')).toBeInTheDocument()
    expect(screen.queryByText('Archived')).not.toBeInTheDocument()
  })

  it('shows the team to one person with somebody archived', async () => {
    await renderTeam({ people: [JANE_MEMBER, LEE_MEMBER] })
    expect(screen.getByTestId('archived-104')).toBeInTheDocument()
    expect(screen.queryByText('Invited')).not.toBeInTheDocument()
  })

  it.each([
    ['people', MEMBERS, json([JANE_MEMBER])],
    ['invites', INVITES, json([])],
  ])('shows neither view before the %s are in', async (_name, route, reply) => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const { server } = renderPeople({ people: [JANE_MEMBER], routes: { [route]: () => new Promise((resolve) => (answer = resolve)) } })
    await waitFor(() => expect(server.calls(MEMBERS).length + server.calls(INVITES).length).toBe(2))
    // The list that is not held back has been drawn by then, if it were going to be.
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(screen.getByText('Getting everyone…')).toBeInTheDocument()
    expect(screen.queryByText('Just you, for now.')).not.toBeInTheDocument()
    expect(screen.queryByText('Who does the work.')).not.toBeInTheDocument()
    answer(reply)
    expect(await screen.findByText('Just you, for now.')).toBeInTheDocument()
  })

  it('offers a retry when the people do not load', async () => {
    const { server, user } = renderPeople({ people: [], routes: { [MEMBERS]: fail('The people are away.', 500) } })
    expect(await screen.findByText('The people are away.')).toBeInTheDocument()
    server.on({ [MEMBERS]: json([JANE_MEMBER]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Just you, for now.')).toBeInTheDocument()
  })

  it('shows the people when only the invites do not load', async () => {
    const { server, user } = await renderTeam({ people: [JANE_MEMBER], routes: { [INVITES]: fail('No invites today.', 500) } })
    const group = screen.getByRole('heading', { name: 'Invited' }).closest('section') as HTMLElement
    expect(within(group).getByText('No invites today.')).toBeInTheDocument()
    server.on({ [INVITES]: json([PAT_INVITE]) })
    await user.click(within(group).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('invite-5')).toBeInTheDocument()
  })

  it('keeps the table and an open sheet while the invites are tried again', async () => {
    const { server, user, client } = await renderTeam({ routes: { [INVITES]: fail('No invites today.', 500) } })
    await user.click(screen.getByRole('button', { name: 'Edit Priya Shah' }))
    await user.type(screen.getByLabelText('Hourly rate'), '70')
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const asked = server.calls(INVITES).length
    server.on({ [INVITES]: () => new Promise((resolve) => (answer = resolve)) })
    act(() => void client.invalidateQueries({ queryKey: ['account', 1, 'users'] }))
    await waitFor(() => expect(server.calls(INVITES).length).toBeGreaterThan(asked))
    expect(await screen.findByText('Getting the invites…')).toBeInTheDocument()
    expect(screen.queryByText('Getting everyone…')).not.toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'People' })).toBeInTheDocument()
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('70')
    await act(async () => answer(json([PAT_INVITE])))
    expect(await screen.findByTestId('invite-5')).toBeInTheDocument()
    expect(screen.getByLabelText('Hourly rate')).toHaveValue('70')
  })

  it('does not call two people alone when the invited one joined a moment ago', async () => {
    const { server, user } = await renderTeam({ people: [JANE_MEMBER], routes: { [INVITES]: json([PAT_INVITE]), [`DELETE ${at('/user-invite/5')}`]: NO_CONTENT } })
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    server.on({ [INVITES]: json([]), [MEMBERS]: () => new Promise((resolve) => (answer = resolve)) })
    await user.click(screen.getByTestId('cancel-invite-5'))
    await user.click(screen.getByTestId('dialog-confirm'))
    await waitFor(() => expect(screen.queryByTestId('invite-5')).not.toBeInTheDocument())
    expect(screen.queryByText('Just you, for now.')).not.toBeInTheDocument()
    await act(async () => answer(json([JANE_MEMBER, PRIYA_MEMBER])))
    expect(await screen.findByTestId('person-103')).toBeInTheDocument()
    expect(screen.queryByText('Just you, for now.')).not.toBeInTheDocument()
  })

  it('goes back to the rate when the only invite is cancelled', async () => {
    const { server, user } = await renderTeam({ people: [JANE_MEMBER], routes: { [INVITES]: json([PAT_INVITE]), [`DELETE ${at('/user-invite/5')}`]: NO_CONTENT } })
    server.on({ [INVITES]: json([]) })
    await user.click(screen.getByTestId('cancel-invite-5'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Just you, for now.')).toBeInTheDocument()
  })

  it('tells a member whom to ask, and asks for neither the users nor the invites', async () => {
    const { server } = renderPeople({ me: ME_MEMBER, people: SAM_OWNS })
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.getByText('Ask Sam Ortiz if something here should change.')).toBeInTheDocument()
    expect(screen.queryByText('Hourly rate')).not.toBeInTheDocument()
    expect(server.calls(USERS)).toHaveLength(0)
    expect(server.calls(INVITES)).toHaveLength(0)
    expect(server.calls(MEMBERS).every((call) => call.query.status === 'active')).toBe(true)
  })
})

describe('the People screen of a team', () => {
  it('lists the owner first and then the others by name, with their roles and rates', async () => {
    await renderTeam()
    expect(screen.getByText('3 people can open Hilltop Bakery.')).toBeInTheDocument()
    expect(screen.getAllByTestId(/^person-/).map((cell) => cell.getAttribute('data-testid'))).toEqual(['person-101', 'person-103', 'person-102'])
    expect(rowOf(101)).toHaveTextContent('Zoe Baker (you)')
    expect(rowOf(101)).toHaveTextContent('Owner')
    expect(rowOf(101)).toHaveTextContent('$95.00')
    expect(rowOf(102)).toHaveTextContent('Sam Ortiz')
    expect(rowOf(102)).toHaveTextContent('Admin')
    expect(rowOf(102)).toHaveTextContent('$80.00')
    expect(rowOf(102)).not.toHaveTextContent('(you)')
    expect(rowOf(103)).toHaveTextContent('Member')
    expect(rowOf(103)).toHaveTextContent('No rate')
    expect(screen.queryByText(/everyone here can/i)).not.toBeInTheDocument()
  })

  it('says when somebody was last here, and leaves it out when that is not known', async () => {
    await renderTeam({ routes: { [USERS]: json([{ ...JANE, last_activity: new Date().toISOString() }, SAM, { id: 9, first_name: '', last_name: '', email: '', last_activity: '0001-01-01T00:00:00Z' }]) } })
    await waitFor(() => expect(rowOf(101)).toHaveTextContent('jane@example.com · Last here today'))
    expect(rowOf(102)).toHaveTextContent('sam@example.com · Last here Nov 2')
    expect(rowOf(103)).not.toHaveTextContent('Last here')
  })

  it('puts the role under the name and leaves out the last visit in a narrow window', async () => {
    setWide(false)
    await renderTeam()
    await waitFor(() => expect(rowOf(102)).toHaveTextContent('Admin · sam@example.com'))
    expect(rowOf(102)).not.toHaveTextContent('Last here')
  })

  it('shows the people even when the last visits do not load', async () => {
    await renderTeam({ routes: { [USERS]: fail('No.', 500) } })
    expect(rowOf(102)).toHaveTextContent('sam@example.com')
    expect(screen.queryByText('No.')).not.toBeInTheDocument()
  })

  it('offers Edit and Archive, and only Edit for the owner', async () => {
    const { user } = await renderTeam()
    await user.click(screen.getByRole('button', { name: 'More for Sam Ortiz' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit', 'Archive'])
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'More for Zoe Baker' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit'])
  })

  it('offers an admin only Edit for the owner and for themselves', async () => {
    const people: Member[] = [{ ...JANE_MEMBER, role: 'admin' }, PRIYA_MEMBER, { ...SAM_MEMBER, role: 'owner' }]
    const { user } = await renderTeam({ me: ME_MEMBER, people })
    for (const [name, items] of [['Jane Baker', ['Edit']], ['Sam Ortiz', ['Edit']], ['Priya Shah', ['Edit', 'Archive']]] as const) {
      await user.click(screen.getByRole('button', { name: `More for ${name}` }))
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(items)
      await user.keyboard('{Escape}')
    }
  })

  it('archives a person only after a yes, and keeps their role and rates', async () => {
    const { server, user } = await renderTeam()
    const PUT = `PUT ${at('/members/102')}`
    await user.click(screen.getByRole('button', { name: 'More for Sam Ortiz' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Archive Sam Ortiz?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('They can no longer open Hilltop Bakery. The time they tracked stays.')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(PUT)).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'More for Sam Ortiz' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Sam Ortiz has been archived.')
    expect(server.calls(PUT).map((call) => call.body)).toEqual([{ role: 'admin', default_rate_cents: 8000, cost_rate_cents: 4500, archived: true }])
    expect(server.requests.some((request) => request.method === 'DELETE')).toBe(false)
  })

  it('moves an archived person out of the table at once', async () => {
    const { server, user } = await renderTeam()
    server.on({ [MEMBERS]: json(TEAM.map((person) => (person.id === 102 ? { ...person, archived_at: '2026-12-30T12:00:00Z' } : person))) })
    await user.click(screen.getByRole('button', { name: 'More for Sam Ortiz' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('archived-102')).toHaveTextContent(/Archived Dec 30(, 2026)?\. Their time is kept\./)
    expect(screen.queryByTestId('person-102')).not.toBeInTheDocument()
  })

  it('explains an archive the server refuses and keeps the person', async () => {
    const { user } = await renderTeam({ routes: { [`PUT ${at('/members/102')}`]: fail('A business needs an owner. Hand it over to somebody else first.', 409) } })
    await user.click(screen.getByRole('button', { name: 'More for Sam Ortiz' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('A business needs an owner. Hand it over to somebody else first.')).toBeInTheDocument()
    expect(screen.getByTestId('person-102')).toBeInTheDocument()
  })

  it('restores a person at once with the role and rates they had', async () => {
    const { server, user } = await renderTeam()
    const row = screen.getByTestId('archived-104')
    expect(row).toHaveTextContent('Lee Moss')
    expect(row).toHaveTextContent(/lee@example\.com · Archived Nov 14(, 2026)?\. Their time is kept\./)
    await user.click(screen.getByRole('button', { name: 'Restore Lee Moss' }))
    expect(await screen.findByTestId('toast')).toHaveTextContent('Lee Moss is back.')
    expect(server.calls(`PUT ${at('/members/104')}`).map((call) => call.body)).toEqual([{ role: 'member', default_rate_cents: 6000, cost_rate_cents: 3000, archived: false }])
  })

  it('opens the sheet from a row and from its menu, and gives the keyboard back to where it was', async () => {
    const { user } = await renderTeam()
    const row = screen.getByRole('button', { name: 'Edit Priya Shah' })
    await user.click(row)
    expect(await screen.findByRole('dialog', { name: 'Edit Priya Shah' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(row).toHaveFocus()

    const menu = screen.getByRole('button', { name: 'More for Priya Shah' })
    await user.click(menu)
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(screen.getByRole('dialog', { name: 'Edit Priya Shah' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(menu).toHaveFocus()
  })

  it('shows a saved rate in the table', async () => {
    const { server, user } = await renderTeam()
    await user.click(screen.getByRole('button', { name: 'Edit Priya Shah' }))
    await user.type(screen.getByLabelText('Hourly rate'), '70')
    server.on({ [MEMBERS]: json(TEAM.map((person) => (person.id === 103 ? { ...person, default_rate_cents: 7000 } : person))) })
    await user.click(screen.getByTestId('person-save'))
    await waitFor(() => expect(rowOf(103)).toHaveTextContent('$70.00'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows names as they were typed', async () => {
    await renderTeam({ people: [JANE_MEMBER, { ...SAM_MEMBER, name: 'Sam &amp; Co', first_name: 'Sam &amp;', last_name: 'Co' }] })
    expect(rowOf(102)).toHaveTextContent('Sam & Co')
    expect(rowOf(102)).not.toHaveTextContent('&amp;')
  })
})

describe('the open invites', () => {
  /** Draws a team with one open invite. */
  function renderInvited(routes: Record<string, Handler> = {}) {
    return renderTeam({ routes: { [INVITES]: json([PAT_INVITE]), ...routes } })
  }

  it('shows who was invited, as what, and until when', async () => {
    await renderInvited()
    const invite = screen.getByTestId('invite-5')
    expect(invite).toHaveTextContent('Pat Lee')
    expect(invite).toHaveTextContent(/pat@example\.com · Member · Sent Dec 27(, 2026)?, open until Jan 3/)
    expect(invite).toHaveTextContent('Pending')
    expect(screen.getByTestId('invite')).toHaveAttribute('href', '/settings/users/add')
  })

  it('names an invited person by email when no name was given', async () => {
    await renderInvited({ [INVITES]: json([{ ...PAT_INVITE, role: 'admin', first_name: '', last_name: '' }]) })
    expect(within(screen.getByTestId('invite-5')).getByText('pat@example.com')).toBeInTheDocument()
    expect(screen.getByTestId('invite-5')).toHaveTextContent('Admin')
  })

  it('cancels an invite only after a yes', async () => {
    const { server, user } = await renderInvited({ [`DELETE ${at('/user-invite/5')}`]: NO_CONTENT })
    await user.click(screen.getByTestId('cancel-invite-5'))
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Cancel this invite?')
    expect(screen.getByTestId('dialog-message')).toHaveTextContent('pat@example.com')
    await user.click(screen.getByTestId('dialog-cancel'))
    expect(server.calls(`DELETE ${at('/user-invite/5')}`)).toHaveLength(0)

    server.on({ [INVITES]: json([]) })
    await user.click(screen.getByTestId('cancel-invite-5'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('The invite has been cancelled.')
    expect(server.calls(`DELETE ${at('/user-invite/5')}`)).toHaveLength(1)
    await waitFor(() => expect(screen.queryByTestId('invite-5')).not.toBeInTheDocument())
    expect(screen.queryByText('Invited')).not.toBeInTheDocument()
  })

  it('explains an invite the server will not cancel', async () => {
    const { user } = await renderInvited({ [`DELETE ${at('/user-invite/5')}`]: fail('Invite not found.', 404) })
    await user.click(screen.getByTestId('cancel-invite-5'))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByText('Invite not found.')).toBeInTheDocument()
    expect(screen.getByTestId('invite-5')).toBeInTheDocument()
  })
})
