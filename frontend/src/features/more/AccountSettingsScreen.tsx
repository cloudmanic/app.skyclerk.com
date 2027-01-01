//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { Eraser, Receipt, Trash2 } from 'lucide-react'
import { useBilling } from '../../api/billing'
import { useAccount, useRefresh, useRefreshMe } from '../../api/core'
import type { Account } from '../../api/types'
import { useUsers } from '../../api/users'
import { Pill } from '../../design/buttons'
import { PickerRow, TextField } from '../../design/fields'
import { Columns, RowGroup, RuledStack } from '../../design/groups'
import { Avatar, MoneyText, PenWord } from '../../design/marks'
import { useOverlay } from '../../design/overlays'
import { InfoRow, ListRow, NavRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage, fieldError } from '../../lib/api'
import { MoneyFormatContext } from '../../lib/money'
import { saveAccount, useAddAccount, useClearAccount, useCloseAccount, useHandOver } from './accountActions'
import { closingNote, summarizeBilling } from './billingSummary'
import { currenciesByName, currencyByCode, currencyName } from './currencies'
import { accountNameProblem } from './forms'
import { LINKS } from './MoreScreen'
import { AddRow, FormSection, LinkRow, listName, LooseText, useOwner } from './parts'

/** The amount that shows how money will be written. It has thousands and cents, where formats differ most. */
const SAMPLE_AMOUNT = 1234.56

/**
 * The account's name, currency and owner, adding another one, and clearing or closing it. Only the owner
 * may change any of it; everyone else sees it and is told who the owner is.
 */
export function AccountSettingsScreen() {
  const { me, account, isOwner } = useAccount()
  if (!me || !account) {
    return (
      <Screen title="Account settings" back="/more">
        <LoadingState text="Loading the account…" />
      </Screen>
    )
  }
  return isOwner ? <OwnerSettings account={account} /> : <MemberView account={account} />
}

/**
 * How an amount reads in a currency and its number format.
 */
function Sample({ currency, locale }: { currency: string; locale: string }) {
  return (
    <MoneyFormatContext.Provider value={{ currency, locale }}>
      <MoneyText amount={SAMPLE_AMOUNT} sign="none" tone="inherit" className="!text-[17px]" />
    </MoneyFormatContext.Provider>
  )
}

/**
 * The settings as someone who cannot change them sees them.
 */
function MemberView({ account }: { account: Account }) {
  const owner = useOwner(account.owner_id)
  return (
    <Screen title="Account settings" width="form" back="/more">
      <dl>
        <RuledStack>
          <InfoRow label="Name">{account.name}</InfoRow>
          <InfoRow label="Currency">{currencyName(account.currency)}</InfoRow>
          <InfoRow label="Looks like">
            <Sample currency={account.currency} locale={account.locale} />
          </InfoRow>
          <InfoRow label="Owner" placeholder="Loading…">
            {owner ? listName(owner) : undefined}
          </InfoRow>
        </RuledStack>
      </dl>
      <LooseText>
        <span data-testid="owner-note">Only the owner can change these settings{owner ? `. Ask ${listName(owner)}` : ''}.</span>
      </LooseText>
    </Screen>
  )
}

/**
 * The settings as the owner sees them: a form for the name and the currency, and the rarer actions beside it.
 */
function OwnerSettings({ account }: { account: Account }) {
  const overlay = useOverlay()
  const refresh = useRefresh()
  const refreshMe = useRefreshMe()
  const users = useUsers()
  const billing = useBilling()
  const { accounts } = useAccount()
  const addAccount = useAddAccount()
  const handOver = useHandOver()
  const clearAccount = useClearAccount()
  const closeAccount = useCloseAccount()
  const [name, setName] = useState(account.name)
  // The locale travels with the currency, so the two are always saved as a pair the list knows.
  const [money, setMoney] = useState({ currency: account.currency, locale: account.locale })
  const [nameProblem, setNameProblem] = useState<string | null>(null)
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const differs = name.trim() !== account.name || money.currency !== account.currency || money.locale !== account.locale
  const owner = users.data?.find((person) => person.id === account.owner_id)

  /** Offers the currencies. Picking the current one again keeps the account's own number format. */
  async function pickCurrency() {
    const code = await overlay.pickOne({
      title: 'Currency',
      search: true,
      options: currenciesByName().map((currency) => ({ value: currency.code, label: currency.name, detail: currency.code })),
      selected: money.currency,
    })
    const picked = currencyByCode(code)
    if (picked && picked.code !== money.currency) setMoney({ currency: picked.code, locale: picked.locale })
  }

  /** Saves the name and the currency, and shows them everywhere. */
  async function save() {
    if (busy || !differs) return
    const problem = accountNameProblem(name)
    setNameProblem(problem)
    setFormProblem('')
    if (problem) return
    setBusy(true)
    try {
      await saveAccount(account, { name, ...money })
      // The business profile holds the name too. Its form would save an old copy back.
      await Promise.all([refreshMe(), refresh('business-profile')])
      overlay.toast('Your account has been updated.')
    } catch (error) {
      const forName = fieldError(error, 'name')
      if (forName) setNameProblem(forName)
      else setFormProblem(errorMessage(error))
    }
    setBusy(false)
  }

  /** Closes the account, saying first what that means for the subscription when it is known. */
  function close() {
    const note = billing.data ? closingNote(summarizeBilling(billing.data), accounts.length > 1) : null
    void closeAccount(note)
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Screen
        title="Account settings"
        width="wide"
        back="/more"
        bottom={
          <Pill type="submit" variant="main" size="big" busy={busy} disabled={!differs} data-testid="account-save">
            Save changes
          </Pill>
        }
      >
        <Columns>
          <div className="flex flex-col gap-4">
            <FormSection title="The business">
              <TextField
                label="Name"
                aria-label="Business name"
                kind="name"
                value={name}
                onChange={(value) => {
                  setName(value)
                  setNameProblem(null)
                }}
                problem={nameProblem}
              />
              <PickerRow label="Currency" value={currencyName(money.currency)} onClick={() => void pickCurrency()} />
              <dl data-testid="currency-sample">
                <InfoRow label="Looks like">
                  <Sample {...money} />
                </InfoRow>
              </dl>
            </FormSection>
            <FormError>{formProblem}</FormError>
          </div>
          <div className="flex flex-col gap-[26px]">
            <RowGroup title="Owner">
              {users.isPending ? (
                <LoadingState text="Loading the owner…" className="!py-4" />
              ) : users.isError ? (
                <ErrorState message={errorMessage(users.error)} onRetry={() => void users.refetch()} className="my-2.5" />
              ) : (
                <ListRow
                  title={owner ? listName(owner) : 'You'}
                  subtitle={owner?.email}
                  leading={<Avatar name={owner ? listName(owner) : 'You'} />}
                  trailing={
                    <Pill size="small" onClick={() => void handOver(users.data)} data-testid="hand-over">
                      Hand over
                    </Pill>
                  }
                />
              )}
            </RowGroup>
            <RowGroup title="Another business?">
              <AddRow title="Add account" onClick={() => void addAccount()} testId="add-account" />
            </RowGroup>
            <RowGroup title="Danger zone" trailing={<PenWord tone="red">no way back</PenWord>}>
              <NavRow title="Clear account" subtitle="Deletes the books and keeps the account" icon={<Eraser size={20} strokeWidth={2.3} aria-hidden="true" />} onClick={() => void clearAccount()} danger />
              <NavRow title="Close account" subtitle="Deletes the books and the account" icon={<Trash2 size={20} strokeWidth={2.3} aria-hidden="true" />} onClick={close} danger />
              <LinkRow title="Refund policy" subtitle="Read it before you close a paid account" icon={<Receipt size={20} strokeWidth={2.3} aria-hidden="true" />} href={LINKS.refunds} />
            </RowGroup>
          </div>
        </Columns>
      </Screen>
    </form>
  )
}
