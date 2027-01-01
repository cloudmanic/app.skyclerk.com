//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { Pill } from './buttons'
import { CheckMark, SearchField, TextField, type TextKind } from './fields'
import { RowGroup, RuledStack } from './groups'
import { Modal } from './modal'
import { AddDot, PenSign } from './pen'
import { ListRow, ROW_PRESS } from './rows'
import { Spinner } from './states'

/** A question with two answers. */
export interface ConfirmOptions {
  title: string
  message?: string
  /** The word on the button that says yes. */
  confirm?: string
  cancel?: string
  /** Draws the yes button in red, for something that destroys. */
  danger?: boolean
}

/** A note with one button. */
export interface MessageOptions {
  title: string
  message?: string
  button?: string
}

/** One field of a prompt. */
export interface PromptField {
  label: string
  value?: string
  kind?: TextKind
  placeholder?: string
}

/** A question that is answered by typing. */
export interface PromptOptions extends ConfirmOptions {
  fields: PromptField[]
  /** Checks what was typed. Return a message to keep the dialog open and show it. May call the server. */
  check?: (values: string[]) => string | null | undefined | Promise<string | null | undefined>
}

/** One choice of a picker. */
export interface PickOption<Value> {
  value: Value
  label: string
  /** A quiet second line. */
  detail?: string
  /** More words that the search finds this choice by. They are not shown. */
  keywords?: string
}

/** A list to pick from. */
export interface PickOptions<Value> {
  title: string
  options: Array<PickOption<Value>>
  /** Shows a search box. It is always shown for a long list or when something new can be added. */
  search?: boolean
  /** What one item is called, as in "Add category". Set it together with `onAdd` to let the user add what they typed. */
  addNoun?: string
  /** Creates what the user typed and returns it as a choice. Throw to show the error's message. */
  onAdd?: (name: string) => Promise<PickOption<Value>>
  /** The word on the button that ends a pick of several. */
  confirm?: string
}

/** The dialogs, pickers and notices any screen can raise. */
export interface Overlay {
  /** Asks a yes-or-no question. Resolves to true for yes. */
  confirm: (options: ConfirmOptions) => Promise<boolean>
  /** Shows a note and waits for it to be closed. */
  message: (options: MessageOptions) => Promise<void>
  /** Asks for typed text. Resolves to the values, or null when cancelled. */
  prompt: (options: PromptOptions) => Promise<string[] | null>
  /** Picks one from a list. Resolves to the pick, or undefined when cancelled. */
  pickOne: <Value>(options: PickOptions<Value> & { selected?: Value | null }) => Promise<Value | undefined>
  /** Picks any number from a list. Resolves to the picks, or undefined when cancelled. */
  pickMany: <Value>(options: PickOptions<Value> & { selected?: Value[] }) => Promise<Value[] | undefined>
  /** Shows a short notice at the top of the screen that leaves by itself. */
  toast: (text: string) => void
  /** Covers the screen with a spinner while slow work runs, and returns what the work returns. */
  busy: <Result>(text: string, work: Promise<Result>) => Promise<Result>
}

type Layer =
  | { id: number; kind: 'dialog'; options: PromptOptions; hasCancel: boolean; close: (values: string[] | null) => void }
  | { id: number; kind: 'picker'; options: PickOptions<unknown>; many: boolean; selected: unknown[]; close: (values: unknown[] | undefined) => void }
  | { id: number; kind: 'busy'; text: string }

const OverlayContext = createContext<Overlay | null>(null)

/**
 * Returns the dialogs, pickers and notices. Use it in place of the browser's own `alert` and `confirm`,
 * which stop the page and do not look like the app.
 */
export function useOverlay(): Overlay {
  const overlay = useContext(OverlayContext)
  if (!overlay) throw new Error('useOverlay needs an OverlayProvider above it')
  return overlay
}

/**
 * Holds the open dialogs and draws them above the page. Put it once, near the top of the app.
 */
export function OverlayProvider({ children }: { children: ReactNode }) {
  const [layers, setLayers] = useState<Layer[]>([])
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const nextId = useRef(1)

  /** Takes a layer off the screen. */
  const drop = useCallback((id: number) => setLayers((all) => all.filter((layer) => layer.id !== id)), [])

  const overlay = useMemo<Overlay>(() => {
    /** Opens a dialog and resolves when it is answered. */
    function dialog(options: PromptOptions, hasCancel: boolean): Promise<string[] | null> {
      return new Promise((resolve) => {
        const id = nextId.current++
        const close = (values: string[] | null) => {
          drop(id)
          resolve(values)
        }
        setLayers((all) => [...all, { id, kind: 'dialog', options, hasCancel, close }])
      })
    }
    /** Opens a picker and resolves when it is closed. */
    function picker(options: PickOptions<unknown>, many: boolean, selected: unknown[]): Promise<unknown[] | undefined> {
      return new Promise((resolve) => {
        const id = nextId.current++
        const close = (values: unknown[] | undefined) => {
          drop(id)
          resolve(values)
        }
        setLayers((all) => [...all, { id, kind: 'picker', options, many, selected, close }])
      })
    }
    return {
      confirm: async (options) => (await dialog({ ...options, fields: [] }, true)) !== null,
      message: async (options) => {
        await dialog({ title: options.title, message: options.message, confirm: options.button ?? 'OK', fields: [] }, false)
      },
      prompt: (options) => dialog(options, true),
      pickOne: async (options) => {
        const picked = await picker(options as PickOptions<unknown>, false, options.selected === undefined || options.selected === null ? [] : [options.selected])
        return picked?.[0] as never
      },
      pickMany: async (options) => (await picker(options as PickOptions<unknown>, true, options.selected ?? [])) as never,
      toast: (text) => setToast({ id: nextId.current++, text }),
      busy: async (text, work) => {
        const id = nextId.current++
        setLayers((all) => [...all, { id, kind: 'busy', text }])
        try {
          return await work
        } finally {
          drop(id)
        }
      },
    }
  }, [drop])

  // A toast leaves by itself; a new one replaces the old and starts the wait again.
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  return (
    <OverlayContext.Provider value={overlay}>
      {children}
      {layers.map((layer) =>
        layer.kind === 'dialog' ? (
          <DialogCard key={layer.id} layer={layer} />
        ) : layer.kind === 'picker' ? (
          <PickerCard key={layer.id} layer={layer} />
        ) : (
          <Modal key={layer.id} label={layer.text} className="!bg-transparent">
            <div className="surface-hero flex min-h-[66px] items-center gap-3.5 rounded-full border border-nav-edge px-6" data-testid="loading">
              <Spinner />
              <span className="t-body-strong text-white">{layer.text}</span>
            </div>
          </Modal>
        ),
      )}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-6 pt-[max(8px,env(safe-area-inset-top))]">
        {toast && (
          <div key={toast.id} role="status" data-testid="toast" className="flex w-full max-w-[520px] sm:w-auto sm:min-w-[260px] animate-land items-center gap-2.5 rounded-[14px] border border-nav-edge bg-slate px-4 py-[13px]">
            <PenSign kind="tick" color="var(--sun)" size={18} />
            <span className="t-body-strong text-white">{toast.text}</span>
          </div>
        )}
      </div>
    </OverlayContext.Provider>
  )
}

/**
 * A question in a small card in the middle of the screen, with its buttons under it.
 */
function DialogCard({ layer }: { layer: Extract<Layer, { kind: 'dialog' }> }) {
  const { options, hasCancel, close } = layer
  const [values, setValues] = useState(() => options.fields.map((field) => field.value ?? ''))
  const [problem, setProblem] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  /** Runs the check, then closes with what was typed. */
  async function submit() {
    if (checking) return
    if (options.check) {
      setChecking(true)
      setProblem(null)
      let found: string | null | undefined
      try {
        found = await options.check(values)
      } catch (error) {
        found = error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.'
      }
      setChecking(false)
      if (found) {
        setProblem(found)
        return
      }
    }
    close(values)
  }

  return (
    <Modal label={options.title} onClose={hasCancel ? () => close(null) : undefined} className="m-6 w-full max-w-[380px] rounded-[22px] border border-nav-edge/35 p-[22px]">
      <form
        data-testid="dialog"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h2 className="t-headline text-ink" data-testid="dialog-title">
          {options.title}
        </h2>
        {options.message && (
          <p className="t-body mt-2 whitespace-pre-line text-ink2" data-testid="dialog-message">
            {options.message}
          </p>
        )}
        {options.fields.length > 0 && (
          <RuledStack className="mt-3.5">
            {options.fields.map((field, index) => (
              <TextField
                key={field.label}
                label={field.label}
                kind={field.kind}
                placeholder={field.placeholder}
                value={values[index]}
                autoFocus={index === 0}
                onChange={(value) => setValues((all) => all.map((old, at) => (at === index ? value : old)))}
              />
            ))}
          </RuledStack>
        )}
        {problem && (
          <p role="alert" className="t-meta mt-2.5 text-out">
            {problem}
          </p>
        )}
        {/* The buttons share the row. A button that takes the full width would push the other out of the dialog. */}
        <div className="mt-5 flex gap-2.5">
          {hasCancel && (
            <Pill className="min-w-0 flex-1" onClick={() => close(null)} data-testid="dialog-cancel">
              {options.cancel ?? 'Cancel'}
            </Pill>
          )}
          <Pill type="submit" className="min-w-0 flex-1" variant={options.danger ? 'danger' : 'main'} busy={checking} data-testid="dialog-confirm">
            {options.confirm ?? 'OK'}
          </Pill>
        </div>
      </form>
    </Modal>
  )
}

/**
 * A list to pick from, with a search box that can also add what was typed.
 */
function PickerCard({ layer }: { layer: Extract<Layer, { kind: 'picker' }> }) {
  const { options, many, close } = layer
  const [added, setAdded] = useState<Array<PickOption<unknown>>>([])
  const [selected, setSelected] = useState<unknown[]>(layer.selected)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const all = useMemo(() => [...added, ...options.options], [added, options.options])
  const typed = query.trim()
  const matches = all.filter((option) => [option.label, option.keywords].some((text) => text?.toLowerCase().includes(typed.toLowerCase())))
  const canAdd = Boolean(options.onAdd && options.addNoun)
  const offersAdd = canAdd && typed !== '' && !all.some((option) => option.label.toLowerCase() === typed.toLowerCase())
  const showsSearch = options.search ?? (canAdd || options.options.length > 8)

  /** Marks a row. A pick of one closes at once; a pick of several waits for Done. */
  function tap(value: unknown) {
    if (!many) {
      close([value])
      return
    }
    setSelected((now) => (now.includes(value) ? now.filter((other) => other !== value) : [...now, value]))
  }

  /** Creates what was typed, then picks it. */
  async function addTyped() {
    if (!offersAdd || adding || !options.onAdd) return
    setAdding(true)
    setProblem(null)
    try {
      const option = await options.onAdd(typed)
      setAdded((now) => [option, ...now])
      setQuery('')
      if (many) setSelected((now) => [...now, option.value])
      else close([option.value])
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.')
    } finally {
      setAdding(false)
    }
  }

  return (
    <Modal label={options.title} onClose={() => close(undefined)} placement="sheet" className="w-full rounded-t-[22px] px-6 pt-[22px] pb-[max(12px,env(safe-area-inset-bottom))] md:w-[440px] md:rounded-[22px]">
      <div className="flex flex-col gap-3" data-testid="picker">
        <h2 className="t-headline text-ink">{options.title}</h2>
        {showsSearch && <SearchField value={query} onChange={setQuery} onSubmit={() => void addTyped()} placeholder={canAdd ? 'Search or add new' : 'Search'} autoFocus />}
        {problem && (
          <p role="alert" className="t-meta text-out">
            {problem}
          </p>
        )}
        <div className="max-h-[min(380px,46dvh)] overflow-y-auto overscroll-contain px-2 -mx-2">
          <RowGroup>
            {offersAdd && (
              <button type="button" className={ROW_PRESS} onClick={() => void addTyped()} data-testid="picker-add">
                <ListRow title={`Add ${options.addNoun} “${typed}”`} trailing={adding ? <Spinner size={7} /> : <AddDot size={26} />} />
              </button>
            )}
            {matches.map((option, index) => {
              const on = selected.includes(option.value)
              return (
                <button key={`${index}-${option.label}`} type="button" role={many ? 'checkbox' : 'radio'} aria-checked={on} className={ROW_PRESS} onClick={() => tap(option.value)}>
                  <ListRow title={option.label} subtitle={option.detail} trailing={<CheckMark on={on} round={!many} />} />
                </button>
              )
            })}
            {matches.length === 0 && !offersAdd && <p className="t-small flex min-h-[54px] items-center justify-center text-ink2">Nothing matches.</p>}
          </RowGroup>
        </div>
        <div className="flex gap-2.5">
          <Pill size="big" fills={!many} onClick={() => close(undefined)} data-testid="picker-cancel">
            Cancel
          </Pill>
          {many && (
            <Pill size="big" variant="main" fills onClick={() => close(selected)} data-testid="picker-confirm" className={cx('flex-1')}>
              {options.confirm ?? 'Done'}
            </Pill>
          )}
        </div>
      </div>
    </Modal>
  )
}
