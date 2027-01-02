//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useBusinessProfile, type BusinessProfile } from '../../api/business-profile'
import { createCategory, listCategories, useCategories } from '../../api/categories'
import { useRefresh } from '../../api/core'
import { saveInvoiceSettings, useInvoiceSettings, useKeepInvoiceSettings, type InvoiceSettings, type InvoiceSettingsInput, type PageSize } from '../../api/invoice-settings'
import type { Category } from '../../api/types'
import { useLeaveGuard } from '../../app/useLeaveGuard'
import { Pill, TextButton, TextLink, WordTabs, type Segment } from '../../design/buttons'
import { Toggle } from '../../design/choices'
import { FieldRow, NoteField, PickerRow, TextField } from '../../design/fields'
import { Columns, FormSection } from '../../design/groups'
import { NumberField, PercentField } from '../../design/numbers'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { SelectField } from '../../design/select'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { SwatchField } from '../../design/swatch'
import { errorMessage, fieldError } from '../../lib/api'
import { readColor } from '../../lib/color'
import { formatNumber, MoneyFormatContext } from '../../lib/money'
import { PERCENT_DECIMALS, TaxField } from '../invoices/TaxField'
import { ACCENT_COLORS, changedSettings, digitOptions, FIELDS, hasFirstTax, MAX_NEXT_NUMBER, nextInvoiceNumber, onTopDetail, prefixProblem, SALES, TERMS, type SettingsDraft } from './invoiceSettings'
import { LogoBox } from './LogoBox'
import { ManagersOnly } from './parts'

const TITLE = 'Invoice settings'
const LOADING = 'Getting your invoice settings…'
const LOAD_FAILED = 'We could not load your invoice settings. Please try again.'

const PAPERS: Array<Segment<PageSize>> = [
  { value: 'letter', label: 'Letter' },
  { value: 'a4', label: 'A4' },
]

type Field = keyof InvoiceSettingsInput
type Problems = Partial<Record<Field, string | null>>

/**
 * How invoices are numbered, what a new one starts with and how it looks. It is for the owner and admins.
 */
export function InvoiceSettingsScreen() {
  return (
    <ManagersOnly title={TITLE} back="/more" width="wide" loadingText={LOADING} errorText={LOAD_FAILED}>
      <SettingsLoader />
    </ManagersOnly>
  )
}

/**
 * Loads the settings, and the business profile for its logo. The form works without the profile.
 */
function SettingsLoader() {
  const settings = useInvoiceSettings()
  const profile = useBusinessProfile()
  if (settings.data && !profile.isPending) return <SettingsForm settings={settings.data} profile={profile.data} />
  return (
    <Screen title={TITLE} back="/more" width="wide">
      {settings.isError ? <ErrorState message={errorMessage(settings.error, LOAD_FAILED)} onRetry={() => void settings.refetch()} /> : <LoadingState text={LOADING} />}
    </Screen>
  )
}

interface SettingsFormProps {
  settings: InvoiceSettings
  profile?: BusinessProfile
}

/**
 * The form. Only what was changed is kept here, so everything else follows what the server has, such as the next
 * number after somebody else made an invoice.
 */
function SettingsForm({ settings, profile }: SettingsFormProps) {
  const overlay = useOverlay()
  const keep = useKeepInvoiceSettings()
  const refresh = useRefresh()
  const format = useContext(MoneyFormatContext)
  const categories = useCategories('income')
  const form = useRef<HTMLFormElement>(null)
  const secondName = useRef<HTMLInputElement>(null)
  const [edits, setEdits] = useState<Partial<SettingsDraft>>({})
  const [problems, setProblems] = useState<Problems>({})
  // What the number boxes say about text they cannot read. They show it themselves.
  const [unread, setUnread] = useState<Problems>({})
  // The same for a save that starts at the moment it is said, before the screen is drawn again.
  const heard = useRef<Problems>({})
  const [formProblem, setFormProblem] = useState('')
  const [refusals, setRefusals] = useState(0)
  const [busy, setBusy] = useState(false)
  // A second tax that is emptied stays in sight until the screen is opened again.
  const [wantsSecond, setWantsSecond] = useState(settings.default_tax2_percent > 0)

  const draft: SettingsDraft = { ...settings, ...edits }
  const changes = changedSettings(settings, draft)
  const isUnread = Object.values(unread).some(Boolean)
  const nextNumber = problems.number_prefix || problems.next_number ? null : nextInvoiceNumber(draft)
  const showsSecond = hasFirstTax(draft) && (wantsSecond || settings.default_tax2_percent > 0)

  useLeaveGuard(Object.keys(changes).length > 0 || isUnread || draft.next_number === null)

  // What is wrong can be far from the button, so the cursor goes there. A row that opens a picker has its message in it.
  useEffect(() => {
    if (refusals === 0) return
    const control = form.current?.querySelector<HTMLElement>('[aria-invalid="true"], button:has([role="alert"])')
    control?.focus({ preventScroll: true })
    // In the middle of the screen the save button does not cover it.
    control?.scrollIntoView({ block: 'center' })
  }, [refusals])

  /** Changes a part of the draft, and takes away the messages about what was there before. */
  function change(next: Partial<SettingsDraft>, ...about: Field[]) {
    setEdits((now) => ({ ...now, ...next }))
    setProblems((now) => ({ ...now, ...Object.fromEntries(about.map((field) => [field, null])) }))
  }

  /** Keeps what a number box says about its text. */
  function hear(field: Field) {
    return (problem: string | null) => {
      heard.current = { ...heard.current, [field]: problem }
      setUnread(heard.current)
    }
  }

  /** Changes the first tax. Without one the second is not on the screen, so nothing can be wrong with it. */
  function changeFirstTax(percent: number | null) {
    change({ default_tax_percent: percent }, 'default_tax_percent', 'default_tax2_percent')
    if (!percent) hear('default_tax2_percent')(null)
  }

  /** Shows the second tax and puts the cursor in its name. */
  function addSecondTax() {
    flushSync(() => setWantsSecond(true))
    secondName.current?.focus()
  }

  /** Lets the person choose the income category for payments, or add one. */
  async function pickIncomeCategory() {
    let options: Category[]
    try {
      options = categories.data ?? (await overlay.busy('Loading the categories…', listCategories('income')))
    } catch (error) {
      return void overlay.message({ title: 'The categories did not load', message: errorMessage(error) })
    }
    // A category with the name of the default is the one that the default finds.
    const others = options.filter((category) => category.name.trim().toLowerCase() !== SALES.name.toLowerCase())
    const names = new Map([SALES, ...others].map((category) => [category.id, category.name]))
    const id = await overlay.pickOne<number>({
      title: 'Income category',
      options: [...names].map(([value, label]) => ({ value, label })),
      selected: names.has(draft.income_category.id) ? draft.income_category.id : SALES.id,
      addNoun: 'category',
      onAdd: async (name) => {
        const category = await createCategory({ name, type: 'income' })
        names.set(category.id, category.name)
        void refresh('categories')
        return { value: category.id, label: category.name }
      },
    })
    if (id !== undefined) change({ income_category: { id, name: names.get(id) ?? '' } }, 'income_category_id')
  }

  /** Returns what is wrong with the draft and can be said without the server. */
  function findProblems(): Problems {
    const found: Problems = { number_prefix: prefixProblem(draft.number_prefix) }
    if (draft.next_number === null && !heard.current.next_number) found.next_number = `Type a number from 1 to ${formatNumber(MAX_NEXT_NUMBER, format.locale, 0, 0)}.`
    if (!readColor(draft.accent_color)) found.accent_color = 'Type a color such as #2e6ea5.'
    return found
  }

  /**
   * Lets the box with the cursor say what is wrong with its text, which it does when it is left. On a phone a press on
   * the button can leave the cursor where it is, and text that cannot be read would be saved as 0.
   */
  function leaveBox() {
    const box = document.activeElement
    if (!(box instanceof HTMLInputElement) || !form.current?.contains(box)) return
    box.blur()
    box.focus({ preventScroll: true })
  }

  /** Shows where the draft was refused. */
  function refuse(found: Problems) {
    setProblems(found)
    setRefusals((count) => count + 1)
  }

  /** Saves what changed and stays on the screen. */
  async function save() {
    if (busy) return
    setFormProblem('')
    leaveBox()
    const found = findProblems()
    if ([heard.current, found].some((list) => Object.values(list).some(Boolean))) return refuse(found)
    setProblems({})
    const sent = edits
    const changesFirstTax = 'default_tax_percent' in changes
    setBusy(true)
    try {
      if (Object.keys(changes).length > 0) {
        await keep(saveInvoiceSettings(changes))
        // A draft is drawn with the color and the paper of today.
        void refresh('invoices')
      }
      // What was typed while the save ran is not stored yet, so it stays in the form.
      setEdits((now) => (now === sent ? {} : now))
      if (changesFirstTax && !hasFirstTax(draft)) setWantsSecond(false)
      overlay.toast('Your invoice settings have been saved.')
    } catch (error) {
      const wrong = FIELDS.filter((field) => fieldError(error, field))
      if (wrong.length > 0) refuse(Object.fromEntries(wrong.map((field) => [field, fieldError(error, field)])))
      else setFormProblem(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Screen
        title={TITLE}
        width="wide"
        back="/more"
        hero={<p className="t-body mt-2 text-ink2">How your invoices look, count and ask to be paid.</p>}
        bottomFills
        bottom={
          <div className="flex w-full flex-col gap-2.5">
            <FormError>{formProblem}</FormError>
            <Pill type="submit" variant="main" size="big" busy={busy} data-testid="invoice-settings-save">
              Save changes
            </Pill>
          </div>
        }
      >
        <div className="@container">
          {/* The wide labels leave no room for a tax in a narrower column. */}
          <Columns className="@max-[850px]:!grid-cols-1">
            <div className="flex min-w-0 flex-col gap-[26px]">
              <FormSection
                title="Numbers"
                hint={
                  <>
                    {nextNumber && (
                      <>
                        Your next invoice is <strong className="font-bold break-words text-ink">{nextNumber}</strong>.{' '}
                      </>
                    )}
                    You can still type another number on any invoice.
                  </>
                }
              >
                <TextField
                  label="Starts with"
                  labelWidth="wide"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Nothing, or INV-"
                  value={draft.number_prefix}
                  // A message about the number names the old start.
                  onChange={(number_prefix) => change({ number_prefix }, 'number_prefix', 'next_number')}
                  onBlur={() => setProblems((now) => ({ ...now, number_prefix: now.number_prefix ?? prefixProblem(draft.number_prefix) }))}
                  problem={problems.number_prefix}
                />
                <NumberField
                  label="Next number"
                  labelWidth="wide"
                  plain
                  min={1}
                  max={Math.max(MAX_NEXT_NUMBER, settings.next_number)}
                  value={draft.next_number}
                  onChange={(next_number) => change({ next_number }, 'next_number')}
                  onProblem={hear('next_number')}
                  problem={problems.next_number}
                />
                <SelectField
                  label="Digits"
                  labelWidth="wide"
                  value={draft.number_padding}
                  options={digitOptions(settings.number_padding)}
                  onChange={(number_padding) => change({ number_padding }, 'number_padding')}
                  problem={problems.number_padding}
                />
              </FormSection>
              <FormSection title="When and how much" hint="For new invoices. You can change each of these on any invoice.">
                <SelectField label="Due" labelWidth="wide" value={draft.default_terms} options={TERMS} onChange={(default_terms) => change({ default_terms }, 'default_terms')} problem={problems.default_terms} />
                <PercentField
                  label="Discount"
                  labelWidth="wide"
                  placeholder="0"
                  decimals={PERCENT_DECIMALS}
                  value={draft.default_discount_percent}
                  onChange={(default_discount_percent) => change({ default_discount_percent }, 'default_discount_percent')}
                  onProblem={hear('default_discount_percent')}
                  problem={problems.default_discount_percent}
                />
                <TaxField
                  label="Tax"
                  labelWidth="wide"
                  name={draft.default_tax_name}
                  onName={(default_tax_name) => change({ default_tax_name }, 'default_tax_name')}
                  nameProblem={problems.default_tax_name}
                  percent={draft.default_tax_percent}
                  onPercent={changeFirstTax}
                  onProblem={hear('default_tax_percent')}
                  percentProblem={problems.default_tax_percent}
                />
                {hasFirstTax(draft) && !showsSecond && (
                  <div className="flex min-h-[50px] items-center">
                    <TextButton onClick={addSecondTax}>Add a second tax</TextButton>
                  </div>
                )}
                {showsSecond && (
                  <TaxField
                    label="Second tax"
                    labelWidth="wide"
                    nameRef={secondName}
                    name={draft.default_tax2_name}
                    onName={(default_tax2_name) => change({ default_tax2_name }, 'default_tax2_name')}
                    nameProblem={problems.default_tax2_name}
                    percent={draft.default_tax2_percent}
                    onPercent={(default_tax2_percent) => change({ default_tax2_percent }, 'default_tax2_percent')}
                    onProblem={hear('default_tax2_percent')}
                    percentProblem={problems.default_tax2_percent}
                  />
                )}
                {showsSecond && (
                  <Toggle
                    label="Charge the second tax on top of the first"
                    detail={onTopDetail(draft, format)}
                    checked={draft.tax2_compound}
                    onChange={(tax2_compound) => change({ tax2_compound }, 'tax2_compound')}
                    problem={problems.tax2_compound}
                  />
                )}
              </FormSection>
            </div>
            <div className="flex min-w-0 flex-col gap-[26px]">
              <FormSection title="The look" hint="The color is for the title and the last line of the PDF.">
                {profile && (
                  <div className="flex flex-wrap items-center justify-between gap-x-[18px] gap-y-1 py-3.5">
                    <LogoBox logo={profile.logo} size="small" />
                    <TextLink to="/settings/business">{profile.logo ? 'Change it in your business profile' : 'Add one in your business profile'}</TextLink>
                  </div>
                )}
                <SwatchField label="Accent color" labelWidth="wide" value={draft.accent_color} options={ACCENT_COLORS} onChange={(accent_color) => change({ accent_color }, 'accent_color')} problem={problems.accent_color} />
                <FieldRow label="Paper" labelWidth="wide" problem={problems.page_size}>
                  {/* The label is as wide as its column, so the loop starts after it and not in the gap. */}
                  <WordTabs label="Paper" look="loop" className="!ml-0" value={draft.page_size} segments={PAPERS} onChange={(page_size) => change({ page_size }, 'page_size')} />
                </FieldRow>
              </FormSection>
              <FormSection title="The words" hint="A good place for how to pay by check or bank transfer.">
                <TextField
                  label="Subject"
                  labelWidth="wide"
                  autoComplete="off"
                  placeholder="What the invoice is for"
                  value={draft.default_subject}
                  onChange={(default_subject) => change({ default_subject }, 'default_subject')}
                  problem={problems.default_subject}
                />
                <NoteField
                  label="Note to the client"
                  labelAbove
                  placeholder="Thanks, payment details, anything else"
                  value={draft.default_notes}
                  onChange={(default_notes) => change({ default_notes }, 'default_notes')}
                  problem={problems.default_notes}
                />
              </FormSection>
              <FormSection title="In your books" hint="The income category for invoice payments in your ledger.">
                <PickerRow label="Payments go in" labelWidth="wide" value={draft.income_category.name} problem={problems.income_category_id} onClick={() => void pickIncomeCategory()} />
              </FormSection>
            </div>
          </Columns>
        </div>
      </Screen>
    </form>
  )
}
