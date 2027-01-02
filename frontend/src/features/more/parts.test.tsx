//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderScreen } from '../../test/render'
import { fail, json, mockServer } from '../../test/server'
import { Fact, FormColumns, HeroPerson, LinkRow, listName, LooseText, ManagersOnly, OwnerOnly, RoleSection, RowAction } from './parts'
import { at, JANE_MEMBER, ME_MEMBER, meRoute, SAM, SAM_MEMBER, SAM_OWNS } from './testData'

const MEMBERS = `GET ${at('/members')}`

describe('listName', () => {
  it('uses the full name, and the email of someone without one', () => {
    expect(listName(SAM)).toBe('Sam Ortiz')
    expect(listName({ first_name: ' ', last_name: '', email: 'x@example.com' })).toBe('x@example.com')
    expect(listName(undefined)).toBe('')
    expect(listName(null)).toBe('')
  })
})

describe('LooseText', () => {
  it('draws its text', () => {
    renderScreen(<LooseText>Quiet words</LooseText>, { signedIn: false })
    expect(screen.getByText('Quiet words')).toBeInTheDocument()
  })
})

describe('FormColumns', () => {
  it('keeps the left column before the right one', () => {
    const { container } = renderScreen(<FormColumns left={<p>First</p>} right={<p>Second</p>} />, { signedIn: false })
    expect(container).toHaveTextContent('FirstSecond')
  })
})

describe('Fact', () => {
  it('shows a value with its label, and says so when there is none', () => {
    renderScreen(
      <>
        <Fact label="City">Newberg</Fact>
        <Fact label="Phone">{''}</Fact>
      </>,
      { signedIn: false },
    )
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['City', 'Phone'])
    expect(screen.getAllByRole('definition').map((value) => value.textContent)).toEqual(['Newberg', 'None'])
  })
})

describe('RowAction', () => {
  it('calls back on a click', async () => {
    const act = vi.fn()
    const { user } = renderScreen(<RowAction label="Delete Travel" icon={<span>x</span>} danger onClick={act} />, { signedIn: false })
    await user.click(screen.getByRole('button', { name: 'Delete Travel' }))
    expect(act).toHaveBeenCalledTimes(1)
  })
})

describe('LinkRow', () => {
  it('opens a web page in a new tab and says so', () => {
    renderScreen(<LinkRow title="Help center" subtitle="Guides" href="https://skyclerk.com/support" testId="row" />, { signedIn: false })
    const row = screen.getByTestId('row')
    expect(row).toHaveAttribute('href', 'https://skyclerk.com/support')
    expect(row).toHaveAttribute('target', '_blank')
    expect(row).toHaveAttribute('rel', 'noreferrer')
    expect(row).toHaveTextContent('Guides')
    expect(row).toHaveTextContent('(opens in a new tab)')
  })

  it('leaves a mail link in this tab', () => {
    renderScreen(<LinkRow title="Email us" href="mailto:help@skyclerk.com" testId="row" />, { signedIn: false })
    const row = screen.getByTestId('row')
    expect(row).not.toHaveAttribute('target')
    expect(row).not.toHaveTextContent('opens in a new tab')
  })
})

describe('HeroPerson', () => {
  it('shows the name with its quiet line', () => {
    renderScreen(<HeroPerson name="Jane Baker" detail="jane@example.com" />, { signedIn: false })
    expect(screen.getByText('Jane Baker')).toBeInTheDocument()
    expect(screen.getByText('jane@example.com')).toBeInTheDocument()
  })

  it('can hold links in its quiet line', () => {
    renderScreen(<HeroPerson name="Jane Baker" detail={<a href="mailto:jane@example.com">jane@example.com</a>} />, { signedIn: false })
    expect(screen.getByRole('link', { name: 'jane@example.com' })).toHaveAttribute('href', 'mailto:jane@example.com')
  })

  it('draws no second line without a detail', () => {
    const { container } = renderScreen(<HeroPerson name="Bluebird Coffee" detail="" big />, { signedIn: false })
    expect(container.querySelectorAll('p')).toHaveLength(1)
  })
})

describe('OwnerOnly', () => {
  it('names the owner once the people have loaded', async () => {
    mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: json(SAM_OWNS) })
    renderScreen(<OwnerOnly message="The owner looks after the subscription." />)
    expect(screen.getByText('For the owner only')).toBeInTheDocument()
    expect(screen.getByText('The owner looks after the subscription.')).toBeInTheDocument()
    expect(await screen.findByTestId('owner-name')).toHaveTextContent('The owner is Sam Ortiz.')
  })

  it('takes another title, and can name the owner in its own sentence', async () => {
    mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: json(SAM_OWNS) })
    renderScreen(<OwnerOnly title="For the owner and admins" message={(owner) => `Ask ${owner} about it.`} />)
    expect(screen.getByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.getByText('Ask the owner about it.')).toBeInTheDocument()
    expect(await screen.findByText('Ask Sam Ortiz about it.')).toBeInTheDocument()
    expect(screen.queryByTestId('owner-name')).not.toBeInTheDocument()
  })

  it('still explains itself when the people do not load', async () => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: fail('No.', 500) })
    renderScreen(<OwnerOnly message="The owner looks after the subscription." />)
    await vi.waitFor(() => expect(server.calls(MEMBERS).length).toBeGreaterThan(0))
    expect(screen.getByText('For the owner only')).toBeInTheDocument()
    expect(screen.queryByTestId('owner-name')).not.toBeInTheDocument()
  })
})

describe('ManagersOnly', () => {
  const gate = (
    <ManagersOnly title="People" back="/more">
      <p>The screen</p>
    </ManagersOnly>
  )

  it('opens for the owner', async () => {
    mockServer(meRoute())
    renderScreen(gate)
    expect(screen.getByText('Getting everyone…')).toBeInTheDocument()
    expect(await screen.findByText('The screen')).toBeInTheDocument()
  })

  it('opens for an admin, and shows neither the screen nor the closed state while the role is not known', async () => {
    let answer: (reply: ReturnType<typeof json>) => void = () => {}
    const server = mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: () => new Promise((resolve) => (answer = resolve)) })
    renderScreen(gate)
    await vi.waitFor(() => expect(server.calls(MEMBERS)).toHaveLength(1))
    expect(screen.getByText('Getting everyone…')).toBeInTheDocument()
    expect(screen.queryByText('The screen')).not.toBeInTheDocument()
    expect(screen.queryByText('For the owner and admins')).not.toBeInTheDocument()
    answer(json([{ ...JANE_MEMBER, role: 'admin' }, { ...SAM_MEMBER, role: 'owner' }]))
    expect(await screen.findByText('The screen')).toBeInTheDocument()
  })

  it('tells a member whom to ask', async () => {
    mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: json(SAM_OWNS) })
    renderScreen(gate)
    expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
    expect(screen.getByText('Ask Sam Ortiz if something here should change.')).toBeInTheDocument()
    expect(screen.queryByText('The screen')).not.toBeInTheDocument()
  })

  it('offers a retry when the role cannot be loaded', async () => {
    const server = mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: fail('No.', 500) })
    const { user } = renderScreen(gate)
    expect(await screen.findByText('We could not load the people. Please try again.')).toBeInTheDocument()
    expect(screen.queryByText('The screen')).not.toBeInTheDocument()
    server.on({ [MEMBERS]: json([{ ...JANE_MEMBER, role: 'admin' }]) })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('The screen')).toBeInTheDocument()
  })
})

describe('ManagersOnly with the words of its screen', () => {
  it('says them while the role loads, and when it does not load', async () => {
    mockServer({ ...meRoute(ME_MEMBER), [MEMBERS]: fail('No.', 500) })
    renderScreen(
      <ManagersOnly title="Clients" back="/more" loadingText="Loading your clients…" errorText="We could not load your clients.">
        <p>The screen</p>
      </ManagersOnly>,
    )
    expect(screen.getByText('Loading your clients…')).toBeInTheDocument()
    expect(await screen.findByText('We could not load your clients.')).toBeInTheDocument()
  })
})

describe('RoleSection', () => {
  it('explains both roles, reports a choice and shows what is wrong', async () => {
    const choose = vi.fn()
    const { user } = renderScreen(<RoleSection title="What they can do" value="member" onChange={choose} problem="Pick another one." />, { signedIn: false })
    expect(screen.getByRole('radio', { name: 'Member' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Member' })).toHaveAccessibleDescription('Tracks their own time. Sees no rates, no amounts and no invoices.')
    expect(screen.getByRole('radio', { name: 'Admin' })).toHaveAccessibleDescription('Sees and changes everything. Billing and closing the business stay with the owner.')
    expect(screen.getByText('Some screens are not ready for members yet.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Pick another one.')
    await user.click(screen.getByRole('radio', { name: 'Admin' }))
    expect(choose).toHaveBeenCalledWith('admin')
  })
})
