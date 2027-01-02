//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useContext, useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { saveMember, useKeepMember, type GivenRole, type Member, type MemberChanges } from '../../api/members'
import { Pill, TextButton } from '../../design/buttons'
import { FormSection, RuledStack } from '../../design/groups'
import { MoneyField, writeCents } from '../../design/numbers'
import { useOverlay } from '../../design/overlays'
import { InfoRow } from '../../design/rows'
import { Screen, Sheet } from '../../design/screen'
import { FormError } from '../../design/states'
import { errorMessage, fieldError } from '../../lib/api'
import { cx } from '../../lib/cx'
import { MoneyFormatContext } from '../../lib/money'
import { ROLE_NAMES, RoleSection } from './parts'

/** The fields of the sheet that can be wrong. */
type Field = 'role' | 'rate' | 'cost'

interface PersonSheetProps {
  /** The person as they were when the sheet opened. A later copy would change the form while somebody types in it. */
  person: Member
  onClose: () => void
}

/**
 * The sheet that changes what a person may do and what an hour of their work costs. Only what was changed here is
 * saved, so that it never undoes what somebody else changed in the meantime.
 */
export function PersonSheet({ person, onClose }: PersonSheetProps) {
  const overlay = useOverlay()
  const keep = useKeepMember()
  const costsId = useId()
  const format = useContext(MoneyFormatContext)
  const [role, setRole] = useState(person.role)
  // No rate is stored as 0. The field shows it empty.
  const [rate, setRate] = useState(person.default_rate_cents || null)
  const [cost, setCost] = useState(person.cost_rate_cents || null)
  const [showsCosts, setShowsCosts] = useState(Boolean(person.cost_rate_cents))
  /** Text in a field that is no amount. Its value is null then, which must not be saved as "no rate". */
  const [unreadable, setUnreadable] = useState<Partial<Record<Field, string | null>>>({})
  const [refused, setRefused] = useState<Partial<Record<Field, string | null>>>({})
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const nothing = writeCents(0, format)
  const choosesRole = person.role !== 'owner' && !person.is_me

  /** Takes away what the server said about a field, since it is about what was in it before. */
  function forget(field: Field) {
    setRefused((now) => ({ ...now, [field]: null }))
  }

  /** Saves the role and the rates. After a failure the sheet stays open with everything that was typed. */
  async function save() {
    if (busy) return
    if (unreadable.cost) setShowsCosts(true)
    if (unreadable.rate || unreadable.cost) return
    const changes: Omit<MemberChanges, 'archived'> = {}
    if (role !== person.role && role !== 'owner') changes.role = role
    if ((rate ?? 0) !== (person.default_rate_cents ?? 0)) changes.default_rate_cents = rate ?? 0
    if ((cost ?? 0) !== (person.cost_rate_cents ?? 0)) changes.cost_rate_cents = cost ?? 0
    setBusy(true)
    setRefused({})
    setFormProblem('')
    try {
      const saved = await keep(saveMember(person.id, changes))
      overlay.toast(`${saved.name} has been saved.`)
      onClose()
    } catch (error) {
      const wrong = { role: choosesRole ? fieldError(error, 'role') : null, rate: fieldError(error, 'default_rate_cents'), cost: fieldError(error, 'cost_rate_cents') }
      setRefused(wrong)
      if (wrong.cost) setShowsCosts(true)
      if (!wrong.role && !wrong.rate && !wrong.cost) setFormProblem(errorMessage(error))
      setBusy(false)
    }
  }

  return (
    // A save that is on its way cannot be taken back, so the sheet waits for its answer.
    <Sheet label={`Edit ${person.name}`} onClose={() => !busy && onClose()}>
      <form
        noValidate
        className="flex max-h-[inherit] min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Screen
          title={person.name}
          trailing={person.email === person.name ? undefined : person.email}
          bottom={
            <div className="flex w-full flex-col gap-2.5">
              <FormError>{formProblem}</FormError>
              <Pill type="submit" variant="main" size="big" busy={busy} data-testid="person-save">
                Save
              </Pill>
            </div>
          }
        >
          {role === 'owner' || !choosesRole ? (
            <dl>
              <RuledStack>
                <InfoRow label="Role">{ROLE_NAMES[role]}</InfoRow>
              </RuledStack>
            </dl>
          ) : (
            <RoleSection
              title="Role"
              value={role}
              problem={refused.role}
              onChange={(next: GivenRole) => {
                setRole(next)
                forget('role')
              }}
            />
          )}
          <FormSection title="Rate" hint="A new rate counts for time tracked from now on.">
            <MoneyField
              label="Hourly rate"
              suffix="an hour"
              placeholder={nothing}
              value={rate}
              problem={refused.rate}
              onProblem={(problem) => setUnreadable((now) => ({ ...now, rate: problem }))}
              onChange={(cents) => {
                setRate(cents)
                forget('rate')
              }}
            />
            <div>
              <TextButton className="!min-h-[50px] w-full justify-between" aria-expanded={showsCosts} aria-controls={costsId} onClick={() => setShowsCosts((shown) => !shown)}>
                Costs
                <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" className={cx('shrink-0 transition-transform', !showsCosts && '-rotate-90')} />
              </TextButton>
              {/* The field stays on the page while it is closed, so that what was typed in it is not lost. */}
              <div id={costsId} hidden={!showsCosts} className="border-t border-rule">
                <MoneyField
                  label="Cost rate"
                  suffix="an hour"
                  placeholder={nothing}
                  hint="What an hour of theirs costs you. Only used in profit reports."
                  value={cost}
                  problem={refused.cost}
                  onProblem={(problem) => setUnreadable((now) => ({ ...now, cost: problem }))}
                  onChange={(cents) => {
                    setCost(cents)
                    forget('cost')
                  }}
                />
              </div>
            </div>
          </FormSection>
        </Screen>
      </form>
    </Sheet>
  )
}
