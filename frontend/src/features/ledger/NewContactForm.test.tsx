//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { contactFixture } from '../../api/testing'
import { Sheet } from '../../design/screen'
import { renderScreen } from '../../test/render'
import { fail, failFields, json, mockServer, type Reply } from '../../test/server'
import { NewContactForm } from './NewContactForm'
import { API } from './testing'

const CREATE = `POST ${API}/contacts`

/** Draws the form inside a sheet, as the editor does. */
function renderForm(startName = '') {
  const onAdded = vi.fn()
  const view = renderScreen(
    <Sheet label="New contact" onClose={() => {}}>
      <NewContactForm startName={startName} onAdded={onAdded} />
    </Sheet>,
  )
  return { ...view, onAdded }
}

describe('NewContactForm', () => {
  it('starts with what was typed in the search as the company', () => {
    renderForm('Zebra Supply')
    expect(screen.getByLabelText('Company')).toHaveValue('Zebra Supply')
    expect(screen.getByText(/can be added later under More, then Clients & contacts/)).toBeInTheDocument()
  })

  it('adds a company by its name alone and hands the stored contact over', async () => {
    const stored = contactFixture({ id: 77, name: 'Zebra Supply' })
    const server = mockServer({ [CREATE]: json(stored) })
    const { user, onAdded } = renderForm()
    await user.type(screen.getByLabelText('Company'), ' Zebra Supply ')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(stored))
    expect(server.calls(CREATE)[0].body).toMatchObject({ name: 'Zebra Supply', first_name: '', last_name: '', email: '' })
  })

  it('adds a person by first and last name, with an email', async () => {
    const server = mockServer({ [CREATE]: json(contactFixture({ id: 78, name: '', first_name: 'Pat', last_name: 'Miller' })) })
    const { user, onAdded } = renderForm()
    await user.type(screen.getByLabelText('First name'), 'Pat')
    await user.type(screen.getByLabelText('Last name'), 'Miller')
    await user.type(screen.getByLabelText('Email'), 'pat@example.com{Enter}')
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1))
    expect(server.calls(CREATE)[0].body).toMatchObject({ name: '', first_name: 'Pat', last_name: 'Miller', email: 'pat@example.com' })
  })

  it('asks for a company, or a first and a last name, before it calls the server', async () => {
    const server = mockServer()
    const { user, onAdded } = renderForm()
    await user.type(screen.getByLabelText('First name'), 'Pat')
    await user.click(screen.getByTestId('contact-save'))
    expect(screen.getByTestId('form-error')).toHaveTextContent('Enter a company name, or a first and a last name.')
    expect(server.requests).toHaveLength(0)
    expect(onAdded).not.toHaveBeenCalled()
  })

  it('shows a refused name next to the company', async () => {
    mockServer({ [CREATE]: failFields({ name: 'A contact with this name already exists.' }) })
    const { user, onAdded } = renderForm('Acme')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByRole('alert')).toHaveTextContent('A contact with this name already exists.')
    expect(screen.getByLabelText('Company')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByTestId('form-error')).not.toBeInTheDocument()
    expect(onAdded).not.toHaveBeenCalled()
    expect(screen.getByTestId('contact-save')).toBeEnabled()
  })

  it('shows a refused email next to the email', async () => {
    mockServer({ [CREATE]: failFields({ email: 'This is not an email address.' }) })
    const { user } = renderForm('Acme')
    await user.type(screen.getByLabelText('Email'), 'nope')
    await user.click(screen.getByTestId('contact-save'))
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByRole('alert')).toHaveTextContent('This is not an email address.')
  })

  it('shows any other refusal under the fields', async () => {
    mockServer({ [CREATE]: fail('The server is having a bad day.', 500) })
    const { user } = renderForm('Acme')
    await user.click(screen.getByTestId('contact-save'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('The server is having a bad day.')
  })

  it('adds the contact once however often the button is pressed', async () => {
    let answer: (reply: Reply) => void = () => {}
    const server = mockServer({ [CREATE]: () => new Promise<Reply>((resolve) => (answer = resolve)) })
    const { user, onAdded } = renderForm('Acme')
    await user.click(screen.getByTestId('contact-save'))
    await user.type(screen.getByLabelText('Company'), '{Enter}')
    expect(screen.getByTestId('contact-save')).toBeDisabled()
    expect(server.calls(CREATE)).toHaveLength(1)
    answer(json(contactFixture({ id: 79, name: 'Acme' })))
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1))
  })
})
