//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OverlayProvider, useOverlay, type Overlay, type PickOption } from './overlays'

/** Draws a page inside the provider and hands its dialogs to the test. */
function renderOverlay() {
  let overlay: Overlay | null = null
  /** A screen that does nothing but hold on to the dialogs. */
  function Page() {
    overlay = useOverlay()
    return <button type="button">On the page</button>
  }
  render(
    <OverlayProvider>
      <Page />
    </OverlayProvider>,
  )
  if (!overlay) throw new Error('The page did not draw.')
  return { overlay: overlay as Overlay, user: userEvent.setup() }
}

/**
 * Raises a dialog the way a click handler does and returns its answer. `settled` says whether the
 * answer has come, so a test can check that a dialog is still waiting.
 */
function raise<Answer>(start: () => Promise<Answer>): { answer: Promise<Answer>; settled: () => boolean } {
  let answer: Promise<Answer> | null = null
  let settled = false
  act(() => {
    answer = start()
    answer.then(
      () => (settled = true),
      () => (settled = true),
    )
  })
  return { answer: answer as unknown as Promise<Answer>, settled: () => settled }
}

/** Returns a promise and the functions that end it, for work whose end the test decides. */
function deferred<Value>() {
  let resolve: (value: Value) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<Value>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const CATEGORIES: Array<PickOption<number>> = [
  { value: 1, label: 'Rent' },
  { value: 2, label: 'Supplies', detail: 'Flour, sugar, boxes' },
  { value: 3, label: 'Utilities' },
]

/** Twelve choices, enough for a picker to show its search box by itself. */
const MANY: Array<PickOption<number>> = Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: `Contact ${index + 1}` }))

describe('useOverlay', () => {
  it('says what is missing when there is no provider above it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    /** A screen drawn without the provider. */
    function Lost() {
      useOverlay()
      return null
    }
    expect(() => render(<Lost />)).toThrow('useOverlay needs an OverlayProvider above it')
  })
})

describe('confirm', () => {
  it('asks a question with a way to say yes and a way to say no', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.confirm({ title: 'Delete this entry?', message: 'This cannot be undone.' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete this entry?' })
    expect(within(dialog).getByRole('heading', { name: 'Delete this entry?' })).toBeInTheDocument()
    expect(within(dialog).getByText('This cannot be undone.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'OK' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  })

  it('gives both buttons a share of the row, so neither is pushed out of the dialog', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.confirm({ title: 'Delete this entry?', confirm: 'Delete', danger: true }))
    for (const button of [screen.getByTestId('dialog-cancel'), screen.getByTestId('dialog-confirm')]) {
      expect(button).toHaveClass('flex-1', 'min-w-0')
      expect(button).not.toHaveClass('w-full')
    }
  })

  it('answers yes when confirmed, and goes away', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.confirm({ title: 'Delete this entry?', confirm: 'Delete', danger: true }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await expect(answer).resolves.toBe(true)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('answers no when cancelled', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.confirm({ title: 'Delete this entry?', cancel: 'Keep it' }))
    await user.click(screen.getByRole('button', { name: 'Keep it' }))
    await expect(answer).resolves.toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('answers no on Escape', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.confirm({ title: 'Delete this entry?' }))
    await user.keyboard('{Escape}')
    await expect(answer).resolves.toBe(false)
  })

  it('answers no on a click beside the dialog', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.confirm({ title: 'Delete this entry?' }))
    await user.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    await expect(answer).resolves.toBe(false)
  })

  it('does not put the keyboard on the button that destroys', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.confirm({ title: 'Delete this entry?', confirm: 'Delete', danger: true }))
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('leaves the message out when there is none', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.confirm({ title: 'Sign out?' }))
    expect(screen.queryByTestId('dialog-message')).toBeNull()
  })

  it('waits for an answer', async () => {
    const { overlay } = renderOverlay()
    const { settled } = raise(() => overlay.confirm({ title: 'Sign out?' }))
    await act(async () => {})
    expect(settled()).toBe(false)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('answers each of two questions on its own, the newest first', async () => {
    const { overlay, user } = renderOverlay()
    const first = raise(() => overlay.confirm({ title: 'First?' }))
    const second = raise(() => overlay.confirm({ title: 'Second?' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)

    await user.keyboard('{Escape}')
    await expect(second.answer).resolves.toBe(false)
    expect(first.settled()).toBe(false)
    expect(screen.getByRole('dialog', { name: 'First?' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'OK' }))
    await expect(first.answer).resolves.toBe(true)
  })
})

describe('message', () => {
  it('shows a note with one button and waits for it', async () => {
    const { overlay, user } = renderOverlay()
    const { answer, settled } = raise(() => overlay.message({ title: 'Invite sent', message: 'We emailed jane@example.com.' }))
    const dialog = screen.getByRole('dialog', { name: 'Invite sent' })
    expect(within(dialog).getByText('We emailed jane@example.com.')).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button')).toHaveLength(1)
    expect(settled()).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'OK' }))
    await expect(answer).resolves.toBeUndefined()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('uses the word it is given for its button', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.message({ title: 'Invite sent', button: 'Got it' }))
    expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument()
  })

  it('must be read: Escape and a click beside it do not close it', async () => {
    const { overlay, user } = renderOverlay()
    const { settled } = raise(() => overlay.message({ title: 'Invite sent' }))
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(settled()).toBe(false)
  })

  it('closes on Enter, because its one button has the keyboard', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.message({ title: 'Invite sent' }))
    expect(screen.getByRole('button', { name: 'OK' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await expect(answer).resolves.toBeUndefined()
  })
})

describe('prompt', () => {
  it('asks for text, with the keyboard in the first field', () => {
    const { overlay } = renderOverlay()
    raise(() =>
      overlay.prompt({
        title: 'Rename label',
        message: 'Every entry with this label is updated.',
        confirm: 'Rename',
        fields: [
          { label: 'Name', value: 'Workshop', placeholder: 'Label name' },
          { label: 'Password', kind: 'password' },
        ],
      }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Rename label' })
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Workshop')
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('placeholder', 'Label name')
    expect(within(dialog).getByLabelText('Name')).toHaveFocus()
    expect(within(dialog).getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(within(dialog).getByLabelText('Password')).toHaveValue('')
    expect(within(dialog).getByRole('button', { name: 'Rename' })).toBeInTheDocument()
  })

  it('answers with what was typed when Enter is pressed', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name' }] }))
    await user.type(screen.getByLabelText('Name'), 'Workshop{Enter}')
    await expect(answer).resolves.toEqual(['Workshop'])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('answers with every field, in order, when the button is clicked', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.prompt({ title: 'Invite', confirm: 'Send', fields: [{ label: 'First name', value: 'Jane' }, { label: 'Last name' }, { label: 'Email', kind: 'email' }] }))
    await user.type(screen.getByLabelText('Last name'), 'Baker')
    await user.type(screen.getByLabelText('Email'), 'jane@example.com')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await expect(answer).resolves.toEqual(['Jane', 'Baker', 'jane@example.com'])
  })

  it('answers with nothing when cancelled or backed out of', async () => {
    const { overlay, user } = renderOverlay()
    const cancelled = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name', value: 'typed' }] }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await expect(cancelled.answer).resolves.toBeNull()

    const escaped = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name', value: 'typed' }] }))
    await user.keyboard('{Escape}')
    await expect(escaped.answer).resolves.toBeNull()
  })

  it('stays open and says why when the check finds a problem', async () => {
    const check = vi.fn((values: string[]) => (values[0].trim() ? null : 'Enter a name.'))
    const { overlay, user } = renderOverlay()
    const { answer, settled } = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name' }], check }))

    await user.type(screen.getByLabelText('Name'), '{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a name.')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(settled()).toBe(false)
    expect(check).toHaveBeenCalledWith([''])

    await user.type(screen.getByLabelText('Name'), 'Workshop{Enter}')
    await expect(answer).resolves.toEqual(['Workshop'])
    expect(check).toHaveBeenLastCalledWith(['Workshop'])
  })

  it('clears the old problem while it checks again', async () => {
    const second = deferred<string | null>()
    const check = vi.fn<(values: string[]) => string | null | Promise<string | null>>().mockReturnValueOnce('Label name is already in use.').mockReturnValueOnce(second.promise)
    const { overlay, user } = renderOverlay()
    raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name', value: 'Shop' }], check }))
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Label name is already in use.')
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => second.resolve(null))
  })

  it('shows that it is working while the check asks the server, and blocks a second submit', async () => {
    const pending = deferred<string | null>()
    const check = vi.fn(() => pending.promise)
    const { overlay, user } = renderOverlay()
    const { answer, settled } = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name', value: 'Workshop' }], check }))

    await user.click(screen.getByTestId('dialog-confirm'))
    expect(screen.getByTestId('dialog-confirm')).toBeDisabled()
    expect(screen.getByTestId('dialog-confirm')).toHaveAttribute('aria-busy', 'true')
    await user.type(screen.getByLabelText('Name'), '{Enter}')
    expect(check).toHaveBeenCalledTimes(1)
    expect(settled()).toBe(false)

    await act(async () => pending.resolve(null))
    await expect(answer).resolves.toEqual(['Workshop'])
  })

  it('shows the message of a check that fails, as a refused save does', async () => {
    const { overlay, user } = renderOverlay()
    const { settled } = raise(() =>
      overlay.prompt({
        title: 'New label',
        fields: [{ label: 'Name', value: 'Shop' }],
        check: async () => {
          throw new Error('Label name is already in use.')
        },
      }),
    )
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Label name is already in use.')
    expect(screen.getByTestId('dialog-confirm')).toBeEnabled()
    expect(settled()).toBe(false)
  })

  it('shows a plain sentence when a check fails without a message', async () => {
    const { overlay, user } = renderOverlay()
    raise(() =>
      overlay.prompt({
        title: 'New label',
        fields: [{ label: 'Name', value: 'Shop' }],
        check: () => {
          throw 'nope'
        },
      }),
    )
    await user.click(screen.getByTestId('dialog-confirm'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
  })

  it.each([null, undefined, ''])('passes when the check answers %j', async (verdict) => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name', value: 'Shop' }], check: () => verdict }))
    await user.click(screen.getByTestId('dialog-confirm'))
    await expect(answer).resolves.toEqual(['Shop'])
  })

  it('can be cancelled while a slow check runs, and stays cancelled', async () => {
    const pending = deferred<string | null>()
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.prompt({ title: 'New label', fields: [{ label: 'Name', value: 'Shop' }], check: () => pending.promise }))
    await user.click(screen.getByTestId('dialog-confirm'))
    await user.click(screen.getByTestId('dialog-cancel'))
    await expect(answer).resolves.toBeNull()
    await act(async () => pending.resolve(null))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('pickOne', () => {
  it('lists the choices and marks the chosen one', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, selected: 2 }))
    const dialog = screen.getByRole('dialog', { name: 'Category' })
    expect(within(dialog).getAllByRole('radio').map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    expect(within(dialog).getByRole('radio', { name: /Supplies/ })).toHaveTextContent('Flour, sugar, boxes')
  })

  it('answers with the choice that is clicked, at once', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES }))
    await user.click(screen.getByRole('radio', { name: 'Utilities' }))
    await expect(answer).resolves.toBe(3)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('answers with nothing when cancelled or backed out of', async () => {
    const { overlay, user } = renderOverlay()
    const cancelled = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, selected: 2 }))
    await user.click(screen.getByTestId('picker-cancel'))
    await expect(cancelled.answer).resolves.toBeUndefined()

    const escaped = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, selected: 2 }))
    await user.keyboard('{Escape}')
    await expect(escaped.answer).resolves.toBeUndefined()
  })

  it.each([null, undefined])('marks nothing when the chosen value is %j', (selected) => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, selected }))
    expect(screen.getAllByRole('radio').every((row) => row.getAttribute('aria-checked') === 'false')).toBe(true)
  })

  it('can answer with a choice that stands for "none", which is not the same as cancelling', async () => {
    const { overlay, user } = renderOverlay()
    const options: Array<PickOption<number | null>> = [{ value: null, label: 'No category' }, ...CATEGORIES]
    const none = raise(() => overlay.pickOne({ title: 'Category', options }))
    await user.click(screen.getByRole('radio', { name: 'No category' }))
    await expect(none.answer).resolves.toBeNull()

    const zero = raise(() => overlay.pickOne({ title: 'Year', options: [{ value: 0, label: 'All years' }] }))
    await user.click(screen.getByRole('radio', { name: 'All years' }))
    await expect(zero.answer).resolves.toBe(0)
  })

  it('has no search box for a short list, and has one for a long list', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES }))
    expect(screen.queryByRole('searchbox')).toBeNull()
    raise(() => overlay.pickOne({ title: 'Contact', options: MANY }))
    expect(within(screen.getByRole('dialog', { name: 'Contact' })).getByRole('searchbox', { name: 'Search' })).toHaveFocus()
  })

  it('shows or hides the search box when told to', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, search: true }))
    expect(within(screen.getByRole('dialog', { name: 'Category' })).getByRole('searchbox')).toBeInTheDocument()
    raise(() => overlay.pickOne({ title: 'Contact', options: MANY, search: false }))
    expect(within(screen.getByRole('dialog', { name: 'Contact' })).queryByRole('searchbox')).toBeNull()
  })

  it('finds a choice by words that it does not show', async () => {
    const { overlay, user } = renderOverlay()
    const options = [
      { value: 'America/Denver', label: 'Denver', keywords: 'Mountain Time America/Denver' },
      { value: 'America/New_York', label: 'New York' },
    ]
    raise(() => overlay.pickOne({ title: 'Time zone', options, search: true }))
    await user.type(screen.getByRole('searchbox'), 'mountain')
    expect(screen.getAllByRole('radio').map((row) => row.textContent)).toEqual(['Denver'])
  })

  it('narrows the list as the user types, whatever the case', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, search: true }))
    await user.type(screen.getByRole('searchbox'), '  UTIL ')
    expect(screen.getAllByRole('radio').map((row) => row.textContent)).toEqual(['Utilities'])
    await user.click(screen.getByRole('radio', { name: 'Utilities' }))
    await expect(answer).resolves.toBe(3)
  })

  it('says so when nothing matches, and Enter then does nothing', async () => {
    const { overlay, user } = renderOverlay()
    const { settled } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, search: true }))
    await user.type(screen.getByRole('searchbox'), 'zzz{Enter}')
    expect(screen.getByText('Nothing matches.')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByTestId('picker-add')).toBeNull()
    expect(settled()).toBe(false)
  })

  it('brings the whole list back when the search is cleared', async () => {
    const { overlay, user } = renderOverlay()
    raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, search: true }))
    await user.type(screen.getByRole('searchbox'), 'rent')
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getAllByRole('radio')).toHaveLength(3)
  })

  it('shows an empty list as "Nothing matches."', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickOne({ title: 'Label', options: [] }))
    expect(screen.getByText('Nothing matches.')).toBeInTheDocument()
  })

  describe('adding what was typed', () => {
    it('offers to add a name that is not in the list', async () => {
      const { overlay, user } = renderOverlay()
      raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd: async (name) => ({ value: 9, label: name }) }))
      const search = screen.getByRole('searchbox', { name: 'Search or add new' })
      expect(screen.queryByTestId('picker-add')).toBeNull()
      await user.type(search, 'Fuel')
      expect(screen.getByTestId('picker-add')).toHaveTextContent('Add category “Fuel”')
    })

    it('does not offer to add a name the list already has, whatever the case', async () => {
      const { overlay, user } = renderOverlay()
      raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd: async (name) => ({ value: 9, label: name }) }))
      await user.type(screen.getByRole('searchbox'), ' rent ')
      expect(screen.queryByTestId('picker-add')).toBeNull()
      expect(screen.getByRole('radio', { name: 'Rent' })).toBeInTheDocument()
    })

    it('offers to add a name that is only part of one in the list', async () => {
      const { overlay, user } = renderOverlay()
      raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd: async (name) => ({ value: 9, label: name }) }))
      await user.type(screen.getByRole('searchbox'), 'Ren')
      expect(screen.getByTestId('picker-add')).toHaveTextContent('Add category “Ren”')
      expect(screen.getByRole('radio', { name: 'Rent' })).toBeInTheDocument()
    })

    it('creates the name and answers with it when the offer is clicked', async () => {
      const onAdd = vi.fn(async (name: string) => ({ value: 9, label: name }))
      const { overlay, user } = renderOverlay()
      const { answer } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd }))
      await user.type(screen.getByRole('searchbox'), '  Fuel  ')
      await user.click(screen.getByTestId('picker-add'))
      await expect(answer).resolves.toBe(9)
      expect(onAdd).toHaveBeenCalledWith('Fuel')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    })

    it('creates the name when Enter is pressed in the search box', async () => {
      const onAdd = vi.fn(async (name: string) => ({ value: 9, label: name }))
      const { overlay, user } = renderOverlay()
      const { answer } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd }))
      await user.type(screen.getByRole('searchbox'), 'Fuel{Enter}')
      await expect(answer).resolves.toBe(9)
      expect(onAdd).toHaveBeenCalledTimes(1)
    })

    it('does not create anything on Enter when the name is already in the list', async () => {
      const onAdd = vi.fn(async (name: string) => ({ value: 9, label: name }))
      const { overlay, user } = renderOverlay()
      const { settled } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd }))
      await user.type(screen.getByRole('searchbox'), 'rent{Enter}')
      expect(onAdd).not.toHaveBeenCalled()
      expect(settled()).toBe(false)
    })

    it('stays open and says why when the name cannot be created', async () => {
      const onAdd = vi.fn(async () => {
        throw new Error('Category name is already in use.')
      })
      const { overlay, user } = renderOverlay()
      const { settled } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd }))
      await user.type(screen.getByRole('searchbox'), 'Fuel{Enter}')
      expect(await screen.findByRole('alert')).toHaveTextContent('Category name is already in use.')
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByRole('searchbox')).toHaveValue('Fuel')
      expect(settled()).toBe(false)
    })

    it('shows a plain sentence when creating fails without a message', async () => {
      const { overlay, user } = renderOverlay()
      raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd: () => Promise.reject('nope') }))
      await user.type(screen.getByRole('searchbox'), 'Fuel{Enter}')
      expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    })

    it('can be tried again after a failure, and clears the old problem', async () => {
      const onAdd = vi
        .fn<(name: string) => Promise<PickOption<number>>>()
        .mockRejectedValueOnce(new Error('We could not reach Skyclerk.'))
        .mockImplementationOnce(async (name) => ({ value: 9, label: name }))
      const { overlay, user } = renderOverlay()
      const { answer } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd }))
      await user.type(screen.getByRole('searchbox'), 'Fuel{Enter}')
      await screen.findByRole('alert')
      await user.click(screen.getByTestId('picker-add'))
      await expect(answer).resolves.toBe(9)
    })

    it('creates the name once, however often it is asked while the first try runs', async () => {
      const pending = deferred<PickOption<number>>()
      const onAdd = vi.fn(() => pending.promise)
      const { overlay, user } = renderOverlay()
      const { answer } = raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, addNoun: 'category', onAdd }))
      await user.type(screen.getByRole('searchbox'), 'Fuel')
      await user.click(screen.getByTestId('picker-add'))
      expect(within(screen.getByTestId('picker-add')).getByRole('status')).toBeInTheDocument()
      await user.click(screen.getByTestId('picker-add'))
      await user.type(screen.getByRole('searchbox'), '{Enter}')
      expect(onAdd).toHaveBeenCalledTimes(1)
      await act(async () => pending.resolve({ value: 9, label: 'Fuel' }))
      await expect(answer).resolves.toBe(9)
    })

    it('offers nothing to add unless it knows both how and what the thing is called', async () => {
      const { overlay, user } = renderOverlay()
      raise(() => overlay.pickOne({ title: 'Category', options: CATEGORIES, search: true, onAdd: async (name) => ({ value: 9, label: name }) }))
      await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'Fuel')
      expect(screen.queryByTestId('picker-add')).toBeNull()
      expect(screen.getByText('Nothing matches.')).toBeInTheDocument()
    })
  })
})

describe('pickMany', () => {
  it('lists the choices as checkboxes with the chosen ones ticked', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, selected: [1, 3] }))
    expect(screen.getAllByRole('checkbox').map((row) => row.getAttribute('aria-checked'))).toEqual(['true', 'false', 'true'])
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })

  it('ticks nothing when nothing was chosen before', () => {
    const { overlay } = renderOverlay()
    raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES }))
    expect(screen.getAllByRole('checkbox').every((row) => row.getAttribute('aria-checked') === 'false')).toBe(true)
  })

  it('stays open while rows are ticked and unticked, and answers with the ticked ones on Done', async () => {
    const { overlay, user } = renderOverlay()
    const { answer, settled } = raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, selected: [1] }))
    await user.click(screen.getByRole('checkbox', { name: 'Utilities' }))
    await user.click(screen.getByRole('checkbox', { name: 'Rent' }))
    await user.click(screen.getByRole('checkbox', { name: /Supplies/ }))
    expect(settled()).toBe(false)
    expect(screen.getAllByRole('checkbox').map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'true'])
    await user.click(screen.getByTestId('picker-confirm'))
    await expect(answer).resolves.toEqual([3, 2])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('answers with an empty list when everything is unticked', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, selected: [1], confirm: 'Apply' }))
    await user.click(screen.getByRole('checkbox', { name: 'Rent' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await expect(answer).resolves.toEqual([])
  })

  it('answers with nothing when cancelled or backed out of, whatever was ticked', async () => {
    const { overlay, user } = renderOverlay()
    const cancelled = raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, selected: [1] }))
    await user.click(screen.getByRole('checkbox', { name: 'Utilities' }))
    await user.click(screen.getByTestId('picker-cancel'))
    await expect(cancelled.answer).resolves.toBeUndefined()

    const escaped = raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, selected: [1] }))
    await user.keyboard('{Escape}')
    await expect(escaped.answer).resolves.toBeUndefined()
  })

  it('keeps what was ticked while the list is searched', async () => {
    const { overlay, user } = renderOverlay()
    const { answer } = raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, search: true }))
    await user.click(screen.getByRole('checkbox', { name: 'Rent' }))
    await user.type(screen.getByRole('searchbox'), 'util')
    await user.click(screen.getByRole('checkbox', { name: 'Utilities' }))
    await user.click(screen.getByTestId('picker-confirm'))
    await expect(answer).resolves.toEqual([1, 3])
  })

  it('adds what was typed to the top of the list, ticked, and stays open', async () => {
    const onAdd = vi.fn(async (name: string) => ({ value: 9, label: name }))
    const { overlay, user } = renderOverlay()
    const { answer, settled } = raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, selected: [1], addNoun: 'label', onAdd }))
    await user.type(screen.getByRole('searchbox'), 'Tax 2026')
    expect(screen.getByTestId('picker-add')).toHaveTextContent('Add label “Tax 2026”')
    await user.click(screen.getByTestId('picker-add'))

    const added = await screen.findByRole('checkbox', { name: 'Tax 2026' })
    expect(added).toHaveAttribute('aria-checked', 'true')
    expect(screen.getAllByRole('checkbox')[0]).toBe(added)
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.getAllByRole('checkbox')).toHaveLength(4)
    expect(settled()).toBe(false)

    await user.click(screen.getByTestId('picker-confirm'))
    await expect(answer).resolves.toEqual([1, 9])
  })

  it('does not offer to add again what it just added', async () => {
    const { overlay, user } = renderOverlay()
    raise(() => overlay.pickMany({ title: 'Labels', options: CATEGORIES, addNoun: 'label', onAdd: async (name) => ({ value: 9, label: name }) }))
    await user.type(screen.getByRole('searchbox'), 'Tax 2026{Enter}')
    await screen.findByRole('checkbox', { name: 'Tax 2026' })
    await user.type(screen.getByRole('searchbox'), 'tax 2026')
    expect(screen.queryByTestId('picker-add')).toBeNull()
  })
})

describe('toast', () => {
  it('shows a short notice that leaves by itself', () => {
    vi.useFakeTimers()
    const { overlay } = renderOverlay()
    expect(screen.queryByRole('status')).toBeNull()
    act(() => overlay.toast('Entry saved'))
    expect(screen.getByRole('status')).toHaveTextContent('Entry saved')
    act(() => void vi.advanceTimersByTime(2599))
    expect(screen.getByRole('status')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('is announced politely, without taking the keyboard', () => {
    const { overlay } = renderOverlay()
    act(() => overlay.toast('Entry saved'))
    expect(screen.getByRole('status').parentElement).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is replaced by a newer one, which gets its full time', () => {
    vi.useFakeTimers()
    const { overlay } = renderOverlay()
    act(() => overlay.toast('Entry saved'))
    act(() => void vi.advanceTimersByTime(2000))
    act(() => overlay.toast('Entry deleted'))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Entry deleted')
    act(() => void vi.advanceTimersByTime(2000))
    expect(screen.getByRole('status')).toHaveTextContent('Entry deleted')
    act(() => void vi.advanceTimersByTime(600))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows the same words again when they are sent again', () => {
    vi.useFakeTimers()
    const { overlay } = renderOverlay()
    act(() => overlay.toast('Copied'))
    act(() => void vi.advanceTimersByTime(2000))
    act(() => overlay.toast('Copied'))
    act(() => void vi.advanceTimersByTime(2000))
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })
})

describe('busy', () => {
  it('covers the screen while the work runs, then gives back what the work gave', async () => {
    const work = deferred<string>()
    const { overlay } = renderOverlay()
    const { answer, settled } = raise(() => overlay.busy('Saving your entry…', work.promise))
    const cover = screen.getByRole('dialog', { name: 'Saving your entry…' })
    expect(within(cover).getByTestId('loading')).toHaveTextContent('Saving your entry…')
    expect(within(cover).getByRole('status')).toBeInTheDocument()
    expect(settled()).toBe(false)

    await act(async () => work.resolve('saved'))
    await expect(answer).resolves.toBe('saved')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cannot be dismissed', async () => {
    const work = deferred<string>()
    const { overlay, user } = renderOverlay()
    raise(() => overlay.busy('Saving your entry…', work.promise))
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('dialog').previousElementSibling as HTMLElement)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await act(async () => work.resolve('saved'))
  })

  it('goes away and passes the failure on when the work fails', async () => {
    const work = deferred<string>()
    const { overlay } = renderOverlay()
    const { answer } = raise(() => overlay.busy('Saving your entry…', work.promise))
    const failed = expect(answer).rejects.toThrow('The server said no.')
    await act(async () => work.reject(new Error('The server said no.')))
    await failed
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Escape from closing the dialog under it', async () => {
    const work = deferred<string>()
    const { overlay, user } = renderOverlay()
    const question = raise(() => overlay.confirm({ title: 'Delete this entry?' }))
    raise(() => overlay.busy('Deleting…', work.promise))
    await user.keyboard('{Escape}')
    expect(question.settled()).toBe(false)
    await act(async () => work.resolve('done'))
    await user.keyboard('{Escape}')
    await expect(question.answer).resolves.toBe(false)
  })
})
