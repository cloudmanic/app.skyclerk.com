//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_LOGO_BYTES, type BusinessLogo, type BusinessProfile } from '../../api/business-profile'
import { memberFixture, profileFixture } from '../../api/testing'
import { renderScreen, TEST_ACCOUNT, TEST_ME } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../../test/server'
import { BusinessProfileScreen } from './BusinessProfileScreen'
import { at, ME_MEMBER, meRoute } from './testData'

const GET = `GET ${at('/business-profile')}`
const PUT = `PUT ${at('/business-profile')}`
const UPLOAD = `POST ${at('/business-profile/logo')}`
const REMOVE = `DELETE ${at('/business-profile/logo')}`
const MEMBERS = `GET ${at('/members')}`

const LOGO: BusinessLogo = { file_id: 88, name: 'hilltop.png', type: 'image/png', size: 48213, url: 'https://cdn.test/88.png?sig=1' }

/** A profile on first use: only the name is known. */
const BARE = profileFixture({
  address_line1: '',
  address_line2: '',
  city: '',
  state: '',
  zip: '',
  country: '',
  phone: '',
  email: '',
  website: '',
  tax_id: '',
  time_zone: 'America/Los_Angeles',
  time_zone_is_set: false,
})

/** Opens the screen for the owner, with a profile and any other endpoints the test uses. */
function renderProfile(profile: BusinessProfile = profileFixture(), routes: Record<string, Handler> = {}) {
  const server = mockServer({ ...meRoute(), [GET]: json(profile), ...routes })
  return { server, ...renderScreen(<BusinessProfileScreen />, { route: '/settings/business' }) }
}

/** Waits for the form and returns the field with the given label. */
async function field(label: string): Promise<HTMLInputElement> {
  return (await screen.findByLabelText(label)) as HTMLInputElement
}

/** Chooses a file the way the browser's file chooser does. */
function choose(file: File) {
  fireEvent.change(screen.getByLabelText('Logo file'), { target: { files: [file] } })
}

/** A small picture. */
function picture(size = 100): File {
  return new File([new Uint8Array(size)], 'logo.png', { type: 'image/png' })
}

beforeEach(() => {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'America/Denver' } as Intl.ResolvedDateTimeFormatOptions)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('BusinessProfileScreen', () => {
  describe('the form', () => {
    it('shows what is stored, and says what it is for', async () => {
      renderProfile()
      expect(screen.getByRole('status', { name: 'Getting your business profile…' })).toBeInTheDocument()
      for (const [label, value] of Object.entries({
        Name: 'Hilltop Bakery',
        'Tax ID': 'EIN 12-3456789',
        Email: 'hello@hilltop.example',
        Phone: '(503) 555-0142',
        Website: 'hilltop.example',
        Address: '410 Alder Street',
        'Line 2': 'Suite 3',
        City: 'Newberg',
        State: 'OR',
        Zip: '97132',
      })) {
        expect(await field(label)).toHaveValue(value)
      }
      expect(screen.getByRole('button', { name: 'Country: United States' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /New York.*Eastern Time, \d+:\d\d [AP]M now/ })).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Monday' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByText('Your name, address and logo print at the top of every invoice.')).toBeInTheDocument()
      expect(screen.queryByText(/Taken from this browser/)).toBeNull()
      expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Who you are', 'Logo', 'How clients reach you', 'Where you are', 'Your days'])
    })

    it('sends every field with Enter, and then shows what the server stored', async () => {
      const { user, server } = renderProfile(profileFixture(), { [PUT]: ({ body }) => json({ ...profileFixture(), ...(body as object), city: 'Portland' }) })
      const city = await field('City')
      await user.clear(city)
      await user.type(city, ' Portland ')
      await user.click(screen.getByRole('tab', { name: 'Sunday' }))
      await user.type(await field('Zip'), '{Enter}')
      expect(await screen.findByTestId('toast')).toHaveTextContent('Your business profile has been saved.')
      const { logo: _logo, time_zone_is_set: _set, currency: _currency, updated_at: _at, ...form } = profileFixture()
      expect(server.calls(PUT).map((call) => call.body)).toEqual([{ ...form, city: ' Portland ', week_start: 'sunday' }])
      await waitFor(() => expect(city).toHaveValue('Portland'))
      expect(server.calls('GET /oauth/me')).toHaveLength(1)
    })

    it('gives the sidebar the new name', async () => {
      const { user, server } = renderProfile(profileFixture(), { [PUT]: json(profileFixture({ name: 'Hilltop Studio' })) })
      await user.type(await field('Name'), ' 2')
      await user.click(screen.getByTestId('business-save'))
      await waitFor(() => expect(server.calls('GET /oauth/me')).toHaveLength(2))
    })

    it('puts the message of the server under its field and the keyboard in the first wrong one', async () => {
      const { user } = renderProfile(profileFixture(), {
        [PUT]: failFields({ website: 'Type a web address, such as example.com.', email: 'That email address does not look right.', zip: 'That is too long. Use up to 20 characters.' }),
      })
      const email = await field('Email')
      await user.clear(email)
      await user.type(email, 'hello')
      await user.click(screen.getByTestId('business-save'))
      expect(await screen.findByText('That email address does not look right.')).toBeInTheDocument()
      expect(screen.getByText('That is too long. Use up to 20 characters.')).toBeInTheDocument()
      expect(email).toHaveFocus()
      expect(email).toHaveValue('hello')
      expect(screen.queryByTestId('form-error')).toBeNull()

      // Typing takes away the message of that field only.
      await user.type(email, '@studio.example')
      expect(screen.queryByText('That email address does not look right.')).toBeNull()
      expect(screen.getByText('Type a web address, such as example.com.')).toBeInTheDocument()
    })

    it('shows any other failure above the button and keeps what was typed', async () => {
      const { user } = renderProfile(profileFixture(), { [PUT]: fail('Only an owner or an admin can do this.', 403) })
      await user.type(await field('City'), '!')
      await user.click(screen.getByTestId('business-save'))
      expect(await screen.findByTestId('form-error')).toHaveTextContent('Only an owner or an admin can do this.')
      expect(await field('City')).toHaveValue('Newberg!')
      expect(screen.getByTestId('business-save')).toBeEnabled()
    })

    it('keeps what is typed while the save runs', async () => {
      let answer: (reply: ReturnType<typeof json>) => void = () => {}
      const { user, server } = renderProfile(profileFixture(), { [PUT]: () => new Promise((resolve) => (answer = resolve)) })
      const city = await field('City')
      await user.type(city, '{Enter}')
      expect(screen.getByTestId('business-save')).toBeDisabled()
      await user.type(city, ' Hills{Enter}')
      expect(server.calls(PUT)).toHaveLength(1)
      await act(async () => answer(json(profileFixture())))
      await screen.findByTestId('toast')
      expect(city).toHaveValue('Newberg Hills')
    })

    it('finds a time zone by what people call it', async () => {
      const { user, server } = renderProfile(profileFixture(), { [PUT]: json(profileFixture({ time_zone: 'America/Denver' })) })
      await user.click(await screen.findByRole('button', { name: /^Time zone/ }))
      const picker = within(screen.getByRole('dialog', { name: 'Time zone' }))
      for (const words of ['mountain time', 'america/den', 'denver']) {
        await user.clear(picker.getByRole('searchbox'))
        await user.type(picker.getByRole('searchbox'), words)
        expect(picker.getByRole('radio', { name: /^Denver/ })).toBeInTheDocument()
      }
      await user.click(picker.getByRole('radio', { name: /^Denver/ }))
      expect(screen.getByRole('button', { name: /^Time zone Denver/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('business-save'))
      await waitFor(() => expect(server.calls(PUT)[0].body).toMatchObject({ time_zone: 'America/Denver' }))
    })

    it('can have no country, and keeps one that is not in the list among the choices', async () => {
      const { user, server } = renderProfile(profileFixture({ country: 'Atlantis' }), { [PUT]: json(profileFixture({ country: '' })) })
      await user.click(await screen.findByRole('button', { name: 'Country: Atlantis' }))
      expect(screen.getByRole('radio', { name: 'Atlantis' })).toHaveAttribute('aria-checked', 'true')
      await user.click(screen.getByRole('radio', { name: 'No country' }))
      expect(screen.getByRole('button', { name: 'Country: Choose a country' })).toBeInTheDocument()
      await user.click(screen.getByTestId('business-save'))
      await waitFor(() => expect(server.calls(PUT)[0].body).toMatchObject({ country: '' }))
    })

    it('starts with the time zone of the browser on first use, and says so until it is saved', async () => {
      const { user, server } = renderProfile(BARE, { [PUT]: json({ ...BARE, time_zone: 'America/Denver', time_zone_is_set: true }) })
      const row = await screen.findByRole('button', { name: /^Time zone Denver/ })
      expect(row).toHaveAccessibleDescription('Taken from this browser. Change it if it is wrong.')
      expect(await field('Tax ID')).toHaveAttribute('placeholder', 'EIN, VAT or GST number')
      expect(screen.getByText('No logo yet')).toBeInTheDocument()
      await user.click(screen.getByTestId('business-save'))
      await waitFor(() => expect(server.calls(PUT)[0].body).toMatchObject({ time_zone: 'America/Denver' }))
      await waitFor(() => expect(row).not.toHaveAccessibleDescription())
    })
  })

  describe('the logo', () => {
    it('is uploaded at once, and the text that is not saved yet stays', async () => {
      let answer: (reply: ReturnType<typeof json>) => void = () => {}
      const { user, server } = renderProfile(profileFixture(), { [UPLOAD]: () => new Promise((resolve) => (answer = resolve)) })
      const city = await field('City')
      await user.clear(city)
      await user.type(city, 'Portland')
      choose(picture())
      expect(await screen.findByRole('button', { name: 'Uploading…' })).toBeDisabled()
      expect(screen.getByText('No logo yet')).toBeInTheDocument()
      const body = server.calls(UPLOAD)[0].body as FormData
      expect((body.get('file') as File).name).toBe('logo.png')

      await act(async () => answer(json(profileFixture({ logo: LOGO }))))
      expect(await screen.findByRole('img', { name: 'Your logo' })).toHaveAttribute('src', LOGO.url)
      expect(screen.getByTestId('toast')).toHaveTextContent('Your logo is in.')
      expect(screen.getByRole('button', { name: 'Change logo' })).toBeEnabled()
      expect(city).toHaveValue('Portland')
    })

    it('opens the file chooser for PNG and JPEG', async () => {
      const { user } = renderProfile()
      await field('City')
      const input = screen.getByLabelText('Logo file')
      expect(input).toHaveAttribute('accept', 'image/png,image/jpeg')
      const click = vi.spyOn(input, 'click').mockImplementation(() => {})
      screen.getByRole('button', { name: 'Add a logo' }).focus()
      await user.keyboard('{Enter}')
      expect(click).toHaveBeenCalledTimes(1)
    })

    it('is refused over 5 MB without a request, and the old one stays', async () => {
      const { server } = renderProfile(profileFixture({ logo: LOGO }))
      await screen.findByRole('img', { name: 'Your logo' })
      choose(picture(MAX_LOGO_BYTES + 1))
      expect(await screen.findByTestId('logo-problem')).toHaveTextContent('A logo can be up to 5 MB.')
      expect(server.calls(UPLOAD)).toHaveLength(0)
      expect(screen.getByRole('img', { name: 'Your logo' })).toBeInTheDocument()
    })

    it('shows why the server refused one', async () => {
      renderProfile(profileFixture(), { [UPLOAD]: failFields({ file: 'That picture is too large. Use a smaller one.' }) })
      await field('City')
      choose(picture())
      expect(await screen.findByTestId('logo-problem')).toHaveTextContent('That picture is too large. Use a smaller one.')
      expect(screen.getByRole('button', { name: 'Add a logo' })).toBeEnabled()
    })

    it('is removed only after a question, and then the keyboard is at "Add a logo"', async () => {
      const { user, server } = renderProfile(profileFixture({ logo: LOGO }), { [REMOVE]: json(profileFixture()) })
      await user.click(await screen.findByTestId('logo-remove'))
      const dialog = screen.getByRole('dialog', { name: 'Remove your logo?' })
      expect(dialog).toHaveTextContent('New invoices will print your name only. Invoices you already sent keep it.')
      await user.click(screen.getByTestId('dialog-cancel'))
      expect(server.calls(REMOVE)).toHaveLength(0)

      await user.click(screen.getByTestId('logo-remove'))
      await user.click(screen.getByTestId('dialog-confirm'))
      expect(await screen.findByText('No logo yet')).toBeInTheDocument()
      expect(screen.getByTestId('toast')).toHaveTextContent('The logo has been removed.')
      expect(screen.queryByTestId('logo-remove')).toBeNull()
      expect(screen.getByRole('button', { name: 'Add a logo' })).toHaveFocus()
    })

    it('gets one fresh link when the old one ran out, and then gives up', async () => {
      const { server } = renderProfile(profileFixture({ logo: LOGO }))
      const first = await screen.findByRole('img', { name: 'Your logo' })
      server.on({ [GET]: json(profileFixture({ logo: { ...LOGO, url: 'https://cdn.test/88.png?sig=2' } })) })
      fireEvent.error(first)
      await waitFor(() => expect(screen.getByRole('img', { name: 'Your logo' })).toHaveAttribute('src', 'https://cdn.test/88.png?sig=2'))
      expect(server.calls(GET)).toHaveLength(2)
      fireEvent.error(screen.getByRole('img', { name: 'Your logo' }))
      expect(await screen.findByText('We could not show your logo.')).toBeInTheDocument()
      expect(server.calls(GET)).toHaveLength(2)
    })

    it('does not load again only because the profile did, as every load brings a new link', async () => {
      const { server, client } = renderProfile(profileFixture({ logo: LOGO }))
      await screen.findByRole('img', { name: 'Your logo' })
      server.on({ [GET]: json(profileFixture({ logo: { ...LOGO, url: 'https://cdn.test/88.png?sig=2' } })) })
      await act(() => client.invalidateQueries())
      expect(screen.getByRole('img', { name: 'Your logo' })).toHaveAttribute('src', LOGO.url)
    })
  })

  describe('for somebody who is not the owner', () => {
    it('shows a member the same facts and nothing to press, and never the form', async () => {
      let answer: (reply: ReturnType<typeof json>) => void = () => {}
      const { server } = renderProfile(profileFixture({ phone: '', logo: LOGO }), { ...meRoute(ME_MEMBER), [MEMBERS]: () => new Promise((resolve) => (answer = resolve)) })
      await waitFor(() => expect(server.calls(MEMBERS)).toHaveLength(1))
      await waitFor(() => expect(server.calls(GET)).toHaveLength(1))
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.getByRole('status', { name: 'Getting your business profile…' })).toBeInTheDocument()

      await act(async () => answer(json([memberFixture()])))
      expect(await screen.findByText('The owner or an admin can change this.')).toBeInTheDocument()
      const facts = screen.getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling?.textContent])
      expect(facts).toEqual([
        ['Name', 'Hilltop Bakery'],
        ['Tax ID', 'EIN 12-3456789'],
        ['Email', 'hello@hilltop.example'],
        ['Phone', 'None'],
        ['Website', 'hilltop.example'],
        ['Address', '410 Alder Street'],
        ['Line 2', 'Suite 3'],
        ['City', 'Newberg'],
        ['State', 'OR'],
        ['Zip', '97132'],
        ['Country', 'United States'],
        ['Time zone', expect.stringMatching(/^New YorkEastern Time, \d+:\d\d [AP]M now$/)],
        ['Week starts', 'Monday'],
      ])
      expect(screen.getByRole('img', { name: 'Your logo' })).toBeInTheDocument()
      expect(screen.queryByRole('button')).toBeNull()
      expect(screen.queryByRole('textbox')).toBeNull()
    })

    it('gives an admin the form', async () => {
      renderProfile(profileFixture(), { ...meRoute(ME_MEMBER), [MEMBERS]: json([memberFixture({ role: 'admin' })]) })
      expect(await field('Name')).toHaveValue('Hilltop Bakery')
      expect(screen.getByTestId('business-save')).toBeInTheDocument()
    })
  })

  describe('when it does not load', () => {
    it('shows what the server said and can try again', async () => {
      const { user, server } = renderProfile(profileFixture(), { [GET]: fail('The server is being updated.', 503) })
      expect(await screen.findByRole('alert')).toHaveTextContent('The server is being updated.')
      server.on({ [GET]: json(profileFixture()) })
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await field('Name')).toHaveValue('Hilltop Bakery')
    })

    it('can try again too when only the role is missing', async () => {
      const { user, server } = renderProfile(profileFixture(), { ...meRoute({ ...TEST_ME, accounts: [{ ...TEST_ACCOUNT, owner_id: 8 }] }), [MEMBERS]: fail('Busy.', 503) })
      expect(await screen.findByRole('alert')).toHaveTextContent('We could not load the business profile. Please try again.')
      server.on({ [MEMBERS]: json([memberFixture({ role: 'admin' })]) })
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await field('Name')).toBeInTheDocument()
    })
  })
})
