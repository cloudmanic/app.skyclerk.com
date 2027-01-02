//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { InvoiceSettings } from '../../api/invoice-settings'
import { invoiceSettingsFixture, memberFixture, profileFixture } from '../../api/testing'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, type Handler } from '../../test/server'
import { InvoiceSettingsScreen } from './InvoiceSettingsScreen'
import { at, ME_MEMBER, meRoute, SAM_OWNS } from './testData'

const GET = `GET ${at('/invoice-settings')}`
const PUT = `PUT ${at('/invoice-settings')}`
const PROFILE = `GET ${at('/business-profile')}`
const MEMBERS = `GET ${at('/members')}`
const CATEGORIES = `GET ${at('/categories')}`
const SAVED = 'Your invoice settings have been saved.'
const LOGO = { file_id: 88, name: 'hilltop.png', type: 'image/png', size: 48213, url: 'https://cdn.test/88.png?sig=1' }

/** What the server has for a business that never saved its settings. */
const FIRST_USE = invoiceSettingsFixture({ number_prefix: '', next_number: 1, next_invoice_number: '0001', default_tax_name: '', default_tax_percent: 0, default_notes: '', updated_at: null })

/** Settings with two taxes, the second on top of the first. */
const TWO_TAXES = invoiceSettingsFixture({ default_tax_name: 'GST', default_tax_percent: 5, default_tax2_name: 'PST', default_tax2_percent: 7, tax2_compound: true })

/** Opens the screen for the owner, with settings and any other endpoints the test uses. A save answers with what was sent. */
function renderSettings(settings: InvoiceSettings = invoiceSettingsFixture(), routes: Record<string, Handler> = {}) {
  const server = mockServer({
    ...meRoute(),
    [GET]: json(settings),
    [PUT]: ({ body }) => json({ ...settings, ...(body as object) }),
    [PROFILE]: json(profileFixture({ logo: LOGO })),
    [CATEGORIES]: json([
      { id: 4, name: 'Sales', type: 'income' },
      { id: 7, name: 'Consulting', type: 'income' },
    ]),
    ...routes,
  })
  return { server, ...renderScreen(<InvoiceSettingsScreen />, { route: '/settings/invoices' }) }
}

/** Waits for the form and returns the field with the given name. */
function field(name: string): Promise<HTMLInputElement> {
  return screen.findByRole<HTMLInputElement>('textbox', { name })
}

/** Returns the line under the numbers. */
const numberHint = () => screen.getByText(/You can still type another number on any invoice\./).textContent

/** Returns the button that saves. */
const saveButton = () => screen.getByTestId('invoice-settings-save')

describe('InvoiceSettingsScreen', () => {
  describe('what it shows', () => {
    it('has every setting as it is stored', async () => {
      renderSettings()
      expect(screen.getByRole('status', { name: 'Getting your invoice settings…' })).toBeInTheDocument()
      for (const [name, value] of Object.entries({
        'Starts with': 'HS-',
        'Next number': '43',
        Discount: '0',
        'Tax name': 'Sales tax',
        'Tax percentage': '8.25',
        'Accent color code': '#2e6ea5',
        Subject: '',
        'Note to the client': 'Thank you for the work. Questions? Just reply to the email.',
      })) {
        expect(await field(name)).toHaveValue(value)
      }
      expect(screen.getByRole('combobox', { name: 'Digits' })).toHaveTextContent('At least 4')
      expect(screen.getByRole('combobox', { name: 'Due' })).toHaveTextContent('Net 30')
      expect(screen.getByRole('radio', { name: 'Blue' })).toBeChecked()
      expect(screen.getByRole('tab', { name: 'Letter' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('button', { name: 'Payments go in: Sales' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'Your logo' })).toHaveAttribute('src', LOGO.url)
      expect(screen.getByRole('link', { name: 'Change it in your business profile' })).toHaveAttribute('href', '/settings/business')
      expect(screen.getByRole('button', { name: 'Add a second tax' })).toBeInTheDocument()
      expect(screen.queryByText('Second tax')).toBeNull()
      expect(numberHint()).toBe('Your next invoice is HS-0043. You can still type another number on any invoice.')
      expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Numbers', 'When and how much', 'The look', 'The words', 'In your books'])
    })

    it('has defaults that work before the first save', async () => {
      renderSettings(FIRST_USE, { [PROFILE]: json(profileFixture()) })
      expect(await field('Starts with')).toHaveAttribute('placeholder', 'Nothing, or INV-')
      expect(numberHint()).toContain('Your next invoice is 0001.')
      expect(screen.getByText('No logo yet')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Add one in your business profile' })).toHaveAttribute('href', '/settings/business')
      expect(screen.queryByRole('button', { name: 'Add a second tax' })).toBeNull()
    })

    it('writes a number without marks between the thousands', async () => {
      renderSettings(invoiceSettingsFixture({ next_number: 12043, next_invoice_number: 'HS-12043' }))
      expect(await field('Next number')).toHaveValue('12043')
    })

    it('waits for the business profile, and works without it', async () => {
      let answer: (reply: ReturnType<typeof json>) => void = () => {}
      const { server } = renderSettings(invoiceSettingsFixture(), { [PROFILE]: () => new Promise((resolve) => (answer = resolve)) })
      await waitFor(() => expect(server.calls(PROFILE)).toHaveLength(1))
      expect(screen.queryByRole('textbox')).toBeNull()
      answer(fail('The profile is resting.', 500))
      expect(await field('Starts with')).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /business profile/ })).toBeNull()
      expect(screen.queryByText('No logo yet')).toBeNull()
    })

    it('says why it did not load, and tries again', async () => {
      const { user, server } = renderSettings(invoiceSettingsFixture(), { [GET]: fail('The settings are resting.', 500) })
      expect(await screen.findByText('The settings are resting.')).toBeInTheDocument()
      server.on({ [GET]: json(invoiceSettingsFixture()) })
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(await field('Starts with')).toHaveValue('HS-')
    })

    it('is closed to a member, who asks for nothing', async () => {
      const { server } = renderSettings(invoiceSettingsFixture(), { ...meRoute(ME_MEMBER), [MEMBERS]: json(SAM_OWNS) })
      expect(await screen.findByText('For the owner and admins')).toBeInTheDocument()
      expect(screen.getByTestId('back')).toHaveAttribute('href', '/more')
      for (const call of [GET, PROFILE, CATEGORIES]) expect(server.calls(call)).toHaveLength(0)
    })

    it('opens for an admin', async () => {
      renderSettings(invoiceSettingsFixture(), { ...meRoute(ME_MEMBER), [MEMBERS]: json([memberFixture({ role: 'admin' })]) })
      expect(await field('Starts with')).toBeInTheDocument()
    })
  })

  describe('the line under the numbers', () => {
    it('follows the prefix, the number and the digits at once', async () => {
      const { user } = renderSettings()
      const prefix = await field('Starts with')
      await user.clear(prefix)
      await user.type(prefix, 'INV-')
      expect(numberHint()).toContain('Your next invoice is INV-0043.')
      const number = await field('Next number')
      await user.clear(number)
      expect(numberHint()).toBe('You can still type another number on any invoice.')
      await user.type(number, '7')
      expect(numberHint()).toContain('Your next invoice is INV-0007.')
      await user.click(screen.getByRole('combobox', { name: 'Digits' }))
      await user.click(screen.getByRole('option', { name: 'As short as possible' }))
      expect(numberHint()).toContain('Your next invoice is INV-7.')
    })

    it('names no number while the prefix ends in a digit, and says so when it is left', async () => {
      const { user } = renderSettings()
      const prefix = await field('Starts with')
      await user.type(prefix, '2')
      expect(numberHint()).toBe('You can still type another number on any invoice.')
      expect(screen.queryByRole('alert')).toBeNull()
      await user.tab()
      expect(screen.getByRole('alert')).toHaveTextContent('End with a letter or a sign, such as HS- or 2027-.')
      await user.type(prefix, '-')
      expect(screen.queryByRole('alert')).toBeNull()
      expect(numberHint()).toContain('Your next invoice is HS-2-0043.')
    })
  })

  describe('the second tax', () => {
    it('opens with the cursor in its name, and explains the switch', async () => {
      const { user, server } = renderSettings(invoiceSettingsFixture({ default_tax_name: 'GST', default_tax_percent: 5 }))
      await user.click(await screen.findByRole('button', { name: 'Add a second tax' }))
      expect(await field('Second tax name')).toHaveFocus()
      expect(screen.queryByRole('button', { name: 'Add a second tax' })).toBeNull()
      const onTop = screen.getByRole('switch', { name: 'Charge the second tax on top of the first' })
      expect(onTop).toHaveAccessibleDescription('The second tax is then charged on the amount plus the first tax.')
      await user.keyboard('PST')
      await user.clear(await field('Second tax percentage'))
      await user.type(await field('Second tax percentage'), '7')
      expect(onTop).toHaveAccessibleDescription('On $100.00 with 5% and 7%, the second tax is $7.35, not $7.00.')
      await user.click(onTop)
      await user.click(saveButton())
      expect(await screen.findByTestId('toast')).toHaveTextContent(SAVED)
      expect(server.calls(PUT).map((call) => call.body)).toEqual([{ default_tax2_name: 'PST', default_tax2_percent: 7, tax2_compound: true }])
    })

    it('goes away with the first tax, and is then not sent', async () => {
      const { user, server } = renderSettings(TWO_TAXES, { [PUT]: json({ ...TWO_TAXES, default_tax_percent: 0, default_tax2_percent: 0, tax2_compound: false }) })
      await user.type(await field('Second tax percentage'), 'x')
      await user.clear(await field('Tax percentage'))
      expect(screen.queryByRole('textbox', { name: 'Second tax name' })).toBeNull()
      expect(screen.queryByRole('switch')).toBeNull()
      await user.click(saveButton())
      await screen.findByTestId('toast')
      expect(server.calls(PUT).map((call) => call.body)).toEqual([{ default_tax_percent: 0 }])
      await user.type(await field('Tax percentage'), '{Backspace}8')
      expect(screen.getByRole('button', { name: 'Add a second tax' })).toBeInTheDocument()
    })

    it('stays in sight when it is emptied and saved', async () => {
      const { user, server } = renderSettings(TWO_TAXES)
      await user.clear(await field('Second tax percentage'))
      await user.click(saveButton())
      await screen.findByTestId('toast')
      expect(server.calls(PUT)[0].body).toEqual({ default_tax2_percent: 0 })
      expect(await field('Second tax name')).toHaveValue('PST')
    })
  })

  describe('the category for payments', () => {
    it('offers Sales once and the other income categories', async () => {
      const { user, server } = renderSettings()
      await user.click(await screen.findByRole('button', { name: 'Payments go in: Sales' }))
      const picker = screen.getByRole('dialog', { name: 'Income category' })
      expect(within(picker).getAllByRole('radio').map((row) => row.textContent)).toEqual(['Sales', 'Consulting'])
      expect(within(picker).getByRole('radio', { name: 'Sales' })).toBeChecked()
      await user.click(within(picker).getByRole('radio', { name: 'Consulting' }))
      expect(screen.getByRole('button', { name: 'Payments go in: Consulting' })).toBeInTheDocument()
      await user.click(saveButton())
      await screen.findByTestId('toast')
      expect(server.calls(PUT)[0].body).toEqual({ income_category_id: 7 })
      expect(server.calls(CATEGORIES)[0].query).toMatchObject({ type: 'income' })
    })

    it('can add one', async () => {
      const { user, server } = renderSettings(invoiceSettingsFixture(), { [`POST ${at('/categories')}`]: json({ id: 9, name: 'Workshops', type: 'income' }) })
      await user.click(await screen.findByRole('button', { name: 'Payments go in: Sales' }))
      await user.type(screen.getByRole('searchbox'), 'Workshops')
      await user.click(screen.getByTestId('picker-add'))
      await user.click(await screen.findByRole('button', { name: 'Payments go in: Workshops' }))
      await user.click(screen.getByTestId('picker-cancel'))
      await user.click(saveButton())
      await screen.findByTestId('toast')
      expect(server.calls(PUT)[0].body).toEqual({ income_category_id: 9 })
    })

    it('says when the categories do not load', async () => {
      const { user } = renderSettings(invoiceSettingsFixture(), { [CATEGORIES]: fail('The categories are resting.', 500) })
      await user.click(await screen.findByRole('button', { name: 'Payments go in: Sales' }))
      expect(await screen.findByText('The categories are resting.')).toBeInTheDocument()
    })
  })

  describe('saving', () => {
    it('sends only what changed with Enter, and then shows what the server stored', async () => {
      const { user, server, client } = renderSettings(invoiceSettingsFixture(), {
        [PUT]: ({ body }) => json({ ...invoiceSettingsFixture(), ...(body as object), default_subject: 'Design work', next_number: 44, next_invoice_number: 'HS-0044' }),
      })
      client.setQueryData(['account', 1, 'invoices', 'list'], [])
      await user.type(await field('Subject'), ' Design work ')
      await user.click(screen.getByTitle('Teal'))
      await user.click(screen.getByRole('tab', { name: 'A4' }))
      await user.type(await field('Discount'), '{Backspace}2,5{Enter}')
      expect(await screen.findByTestId('toast')).toHaveTextContent(SAVED)
      expect(server.calls(PUT).map((call) => call.body)).toEqual([{ default_discount_percent: 2.5, accent_color: '#1f7a6d', page_size: 'a4', default_subject: ' Design work ' }])
      expect(await field('Subject')).toHaveValue('Design work')
      expect(await field('Next number')).toHaveValue('44')
      expect(numberHint()).toContain('HS-0044')
      expect(client.getQueryState(['account', 1, 'invoices', 'list'])?.isInvalidated).toBe(true)
      expect(server.calls(GET)).toHaveLength(1)
    })

    it('sends the number with a new prefix, so that it is the one on the screen', async () => {
      const { user, server } = renderSettings()
      const prefix = await field('Starts with')
      await user.clear(prefix)
      await user.type(prefix, 'INV-{Enter}')
      await screen.findByTestId('toast')
      expect(server.calls(PUT)[0].body).toEqual({ number_prefix: 'INV-', next_number: 43 })
    })

    it('sends nothing when nothing changed', async () => {
      const { user, server } = renderSettings()
      await user.type(await field('Subject'), 'x{Backspace}')
      await user.click(saveButton())
      expect(await screen.findByTestId('toast')).toHaveTextContent(SAVED)
      expect(server.calls(PUT)).toHaveLength(0)
    })

    it('keeps what is typed while it saves', async () => {
      let answer: (reply: ReturnType<typeof json>) => void = () => {}
      const { user, server } = renderSettings(invoiceSettingsFixture(), { [PUT]: () => new Promise((resolve) => (answer = resolve)) })
      const subject = await field('Subject')
      await user.type(subject, 'Work{Enter}')
      await waitFor(() => expect(saveButton()).toBeDisabled())
      await user.type(subject, ' in May{Enter}')
      expect(server.calls(PUT)).toHaveLength(1)
      await act(async () => answer(json(invoiceSettingsFixture({ default_subject: 'Work' }))))
      await waitFor(() => expect(saveButton()).toBeEnabled())
      expect(subject).toHaveValue('Work in May')
    })

    it('puts the message of the server under its field and the keyboard in the first wrong one', async () => {
      const used = 'HS-0042 is already used, so the next number has to be 43 or more.'
      const { user } = renderSettings(invoiceSettingsFixture(), { [PUT]: failFields({ default_notes: 'That is too long. Use up to 5,000 characters.', next_number: used }) })
      const number = await field('Next number')
      await user.clear(number)
      await user.type(number, '42')
      await user.click(saveButton())
      expect(await screen.findByText(used)).toBeInTheDocument()
      expect(number).toHaveFocus()
      expect(number).toHaveValue('42')
      expect(numberHint()).toBe('You can still type another number on any invoice.')
      expect(await field('Note to the client')).toBeInvalid()
      expect(screen.queryByTestId('form-error')).toBeNull()

      // The message names the old start, so it goes with another one too.
      await user.type(await field('Starts with'), 'X-')
      expect(screen.queryByText(used)).toBeNull()
      expect(numberHint()).toContain('HS-X-0042')
      expect(await field('Note to the client')).toBeInvalid()
    })

    it('puts the keyboard at a refused category too', async () => {
      const { user } = renderSettings(invoiceSettingsFixture(), { [PUT]: failFields({ income_category_id: 'Choose an income category.' }) })
      await user.click(await screen.findByRole('button', { name: 'Payments go in: Sales' }))
      await user.click(screen.getByRole('radio', { name: 'Consulting' }))
      await user.click(saveButton())
      expect(await screen.findByText('Choose an income category.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Payments go in: Consulting' })).toHaveFocus()
    })

    it.each([
      ['Next number', '', 'Type a number from 1 to 999,999,999.'],
      ['Next number', '0', 'Type a number from 1 to 999,999,999.'],
      ['Discount', 'ten', 'Type a percentage from 0 to 100.'],
      ['Tax percentage', '101', 'Type a percentage from 0 to 100.'],
      ['Accent color code', 'blue', 'Type a color such as #2e6ea5.'],
      ['Starts with', '2027', 'End with a letter or a sign, such as HS- or 2027-.'],
    ])('does not send %s %j', async (name, typed, problem) => {
      const { user, server } = renderSettings()
      const box = await field(name)
      await user.clear(box)
      if (typed) await user.type(box, typed)
      await user.type(await field('Subject'), 'Work{Enter}')
      expect(screen.getByRole('alert')).toHaveTextContent(problem)
      expect(box).toHaveFocus()
      expect(server.calls(PUT)).toHaveLength(0)
      expect(screen.queryByTestId('toast')).toBeNull()
    })

    it('does not save a percentage that cannot be read as 0 when the press leaves the cursor in the box', async () => {
      const { user, server } = renderSettings()
      const box = await field('Tax percentage')
      await user.clear(box)
      await user.type(box, '825')
      fireEvent.click(saveButton())
      expect(await screen.findByRole('alert')).toHaveTextContent('Type a percentage from 0 to 100.')
      expect(box).toHaveFocus()
      expect(server.calls(PUT)).toHaveLength(0)

      await user.clear(box)
      await user.type(box, '8.5')
      fireEvent.click(saveButton())
      expect(await screen.findByTestId('toast')).toHaveTextContent(SAVED)
      expect(server.calls(PUT).map((call) => call.body)).toEqual([{ default_tax_percent: 8.5 }])
    })

    it('takes a next number that is above the usual limit already', async () => {
      const { user, server } = renderSettings(invoiceSettingsFixture({ next_number: 20270100001, next_invoice_number: 'HS-20270100001' }))
      const number = await field('Next number')
      await user.clear(number)
      await user.type(number, '20270100001')
      await user.type(await field('Subject'), 'Work{Enter}')
      expect(await screen.findByTestId('toast')).toHaveTextContent(SAVED)
      expect(server.calls(PUT)[0].body).toEqual({ default_subject: 'Work' })
    })

    it('shows any other failure above the button and keeps what was typed', async () => {
      const { user } = renderSettings(invoiceSettingsFixture(), { [PUT]: fail('Only an owner or an admin can do this.', 403) })
      await user.type(await field('Subject'), 'Work{Enter}')
      expect(await screen.findByTestId('form-error')).toHaveTextContent('Only an owner or an admin can do this.')
      expect(await field('Subject')).toHaveValue('Work')
    })
  })

  describe('leaving', () => {
    it('asks while something is not saved, and not after', async () => {
      const { user, location } = renderSettings()
      await user.type(await field('Subject'), 'Work')
      await user.click(screen.getByTestId('back'))
      await user.click(within(await screen.findByRole('dialog', { name: 'Leave without saving?' })).getByRole('button', { name: 'Keep editing' }))
      expect(location()).toBe('/settings/invoices')
      await user.click(saveButton())
      await screen.findByTestId('toast')
      await user.click(screen.getByTestId('back'))
      await waitFor(() => expect(location()).toBe('/more'))
    })

    it.each([
      ['Next number', ''],
      ['Discount', 'ten'],
    ])('asks while %s is %j, which is no change yet', async (name, typed) => {
      const { user, location } = renderSettings()
      const box = await field(name)
      await user.clear(box)
      if (typed) await user.type(box, typed)
      await user.click(screen.getByTestId('back'))
      expect(await screen.findByRole('dialog', { name: 'Leave without saving?' })).toBeInTheDocument()
      expect(location()).toBe('/settings/invoices')
    })

    it('does not ask when what was typed is taken back', async () => {
      const { user, location } = renderSettings()
      await user.type(await field('Subject'), 'W{Backspace}')
      await user.click(screen.getByTestId('back'))
      await waitFor(() => expect(location()).toBe('/more'))
    })
  })
})
