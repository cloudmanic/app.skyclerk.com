//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useBusinessProfile, type BusinessProfile } from '../../api/business-profile'
import { useAccount, useRefresh } from '../../api/core'
import { useRole } from '../../api/members'
import { saveTimeSettings, useKeepTimeSettings, useTimeSettings, type RoundingMinutes, type RoundingMode, type TimeSettings, type TimeSettingsInput } from '../../api/time'
import { useLeaveGuard } from '../../app/useLeaveGuard'
import { Pill, WordTabs, type Segment } from '../../design/buttons'
import { RadioGroup, Toggle, type RadioOption } from '../../design/choices'
import { FieldRow } from '../../design/fields'
import { FormSection } from '../../design/groups'
import { NumberField } from '../../design/numbers'
import { useOverlay } from '../../design/overlays'
import { NavRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage, fieldError } from '../../lib/api'
import { formatDuration, type DurationFormat } from '../../lib/duration'
import { plural } from '../../lib/text'
import { describeTimeZone } from '../../lib/timezones'
import { Fact, FormColumns } from './parts'

const HEAD = { title: 'Time settings', headline: 'How you count time.', back: '/more' }

/** The fields in the order they are read, which decides the one that gets the keyboard when several are wrong. */
const FIELDS: Array<keyof TimeSettingsInput> = ['time_format', 'rounding_mode', 'rounding_minutes', 'long_timer_enabled', 'long_timer_hours']

const FORMATS: Array<RadioOption<DurationFormat>> = [
  { value: 'hhmm', label: '1:30', detail: 'Hours and minutes' },
  { value: 'decimal', label: '1.50', detail: 'Hours with decimals' },
]

const MODES: Array<RadioOption<RoundingMode>> = [
  { value: 'none', label: 'Leave time as it is', detail: 'Bill exactly what you tracked' },
  { value: 'nearest', label: 'To the nearest step', detail: 'Sometimes up, sometimes down' },
  { value: 'up', label: 'Always up to the next step', detail: 'Every started step counts' },
]

const STEPS: Array<Segment<RoundingMinutes>> = [
  { value: 6, label: '6 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
]

const HOURS_PROBLEM = 'Type a number from 1 to 23.'

/** The form. The hours are null while the field is blank or holds something that is not an hour count. */
type Draft = Omit<TimeSettingsInput, 'long_timer_hours'> & { long_timer_hours: number | null }

/**
 * How the business shows its time, rounds it, and watches for a forgotten timer. The owner and admins change it,
 * and a member reads it. It waits for the role, so that a member never sees a form go away.
 */
export function TimeSettingsScreen() {
  const { account } = useAccount()
  const { role, canManage, isLoading } = useRole()
  const settings = useTimeSettings()
  const profile = useBusinessProfile()
  const refresh = useRefresh()

  if (settings.data && profile.data && role) {
    return canManage ? <SettingsForm key={account?.id} settings={settings.data} profile={profile.data} /> : <SettingsFacts settings={settings.data} profile={profile.data} />
  }
  return (
    <Screen {...HEAD}>
      {settings.isError || profile.isError || (!isLoading && !role) ? (
        <ErrorState
          message={errorMessage(settings.error ?? profile.error, 'We could not load your time settings. Please try again.')}
          onRetry={() => {
            void refresh('time', 'settings')
            void refresh('business-profile')
            void refresh('members')
          }}
        />
      ) : (
        <LoadingState text="Getting your time settings…" />
      )}
    </Screen>
  )
}

/**
 * Shows what a rounding does with two lengths of time close to where it turns, written the way the business writes
 * time: "1:07 counts as 1:00, and 1:08 as 1:15."
 */
function roundingExample(mode: RoundingMode, step: RoundingMinutes, format: DurationFormat): string {
  /** Writes minutes as time. */
  const write = (minutes: number) => formatDuration(minutes * 60, format)
  if (mode === 'up') return `${write(61)} counts as ${write(60 + step)}.`
  const turn = 60 + Math.ceil(step / 2)
  return `${write(turn - 1)} counts as ${write(60)}, and ${write(turn)} as ${write(60 + step)}.`
}

/**
 * Says what a save did. Entries that count for another time now change what clients owe, so they are named.
 */
function savedMessage(roundedEntries: number): string {
  if (roundedEntries === 0) return 'Your time settings are saved.'
  return `Saved. ${plural(roundedEntries, 'unbilled entry was', 'unbilled entries were')} rounded again.`
}

/**
 * The name of a day as the week row says it.
 */
function weekStart(profile: BusinessProfile): string {
  return profile.week_start === 'sunday' ? 'Sunday' : 'Monday'
}

/**
 * The settings as the owner and admins see them. Only what was changed is kept here, so everything else follows
 * what the server has.
 */
function SettingsForm({ settings, profile }: { settings: TimeSettings; profile: BusinessProfile }) {
  const overlay = useOverlay()
  const keep = useKeepTimeSettings()
  const [edits, setEdits] = useState<Partial<Draft>>({})
  const [problems, setProblems] = useState<Partial<Record<keyof Draft, string>>>({})
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const draft: Draft = { ...settings, ...edits }
  const rounds = draft.rounding_mode !== 'none'
  const hasChanges = FIELDS.some((field) => draft[field] !== settings[field])
  useLeaveGuard(hasChanges)

  /**
   * Changes fields and takes away the messages about what was in them before. A choice that is taken back is no change
   * any more, so that it follows the server again. During a save it stays, because the stored value is about to change.
   */
  function change(next: Partial<Draft>) {
    setEdits((now) => {
      const all = { ...now, ...next }
      return busy ? all : Object.fromEntries(Object.entries(all).filter(([field, value]) => value !== settings[field as keyof Draft]))
    })
    setProblems((now) => ({ ...now, ...Object.fromEntries(Object.keys(next).map((field) => [field, undefined])) }))
  }

  /**
   * Turns the warning on or off. Its hours are still sent while they are hidden, so hours that cannot be read go back
   * to the stored ones with the field.
   */
  function switchWarning(isOn: boolean) {
    change({ long_timer_enabled: isOn, ...(draft.long_timer_hours === null ? { long_timer_hours: settings.long_timer_hours } : {}) })
  }

  /** Shows messages under their fields and gives the first of those fields the keyboard. */
  function refuse(found: Partial<Record<keyof Draft, string>>) {
    setProblems(found)
    const first = FIELDS.find((field) => found[field])
    if (first) showField(first)
  }

  /** Saves all five settings and stays on the screen. */
  async function save() {
    if (busy || !hasChanges) return
    setFormProblem('')
    // The warning can also be turned off by somebody else, and then no field is left to put the hours right.
    const hours = draft.long_timer_hours ?? (draft.long_timer_enabled ? null : settings.long_timer_hours)
    if (hours === null) {
      refuse({ long_timer_hours: HOURS_PROBLEM })
      return
    }
    const sent = edits
    setBusy(true)
    setProblems({})
    try {
      const saved = await keep(saveTimeSettings({ ...draft, long_timer_hours: hours }))
      // What was changed while the save ran is not stored yet, so it stays in the form.
      setEdits((now) => (now === sent ? {} : now))
      overlay.toast(savedMessage(saved.rounded_entries))
    } catch (error) {
      // A field that is hidden has no place for its message.
      const shown = FIELDS.filter((field) => fieldError(error, field) && document.getElementById(fieldId(field)))
      if (shown.length > 0) refuse(Object.fromEntries(shown.map((field) => [field, fieldError(error, field)])))
      else setFormProblem(errorMessage(error))
    } finally {
      setBusy(false)
    }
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
        {...HEAD}
        width="wide"
        hero={<p className="t-body mt-2 text-ink2">Choose how hours look, how they round, and when to nudge you.</p>}
        bottomFills
        bottom={
          <div className="flex w-full flex-col gap-2.5">
            <FormError>{formProblem}</FormError>
            <Pill type="submit" variant="main" size="big" busy={busy} disabled={!hasChanges} data-testid="time-save">
              Save changes
            </Pill>
          </div>
        }
      >
        <FormColumns
          left={
            <>
              <FormSection title="How hours look" hint="Only how time is shown. You can always type it either way.">
                <div id={fieldId('time_format')}>
                  <RadioGroup label="How hours look" value={draft.time_format} options={FORMATS} problem={problems.time_format} onChange={(time_format) => change({ time_format })} />
                </div>
              </FormSection>
              <FormSection
                title="Rounding"
                hint={
                  rounds
                    ? `${roundingExample(draft.rounding_mode, draft.rounding_minutes, draft.time_format)} Your timesheet still shows the exact time. A change here also applies to time you have not billed yet.`
                    : 'Your invoices use the exact time.'
                }
              >
                <div id={fieldId('rounding_mode')}>
                  <RadioGroup label="Rounding" value={draft.rounding_mode} options={MODES} problem={problems.rounding_mode} onChange={(rounding_mode) => change({ rounding_mode })} />
                </div>
                {rounds && (
                  <div id={fieldId('rounding_minutes')}>
                    <FieldRow label="Step" problem={problems.rounding_minutes}>
                      {/* The label is as wide as its column, so the loop starts after it and not in the gap. */}
                      <WordTabs label="Step" look="loop" className="!ml-0" value={draft.rounding_minutes} segments={STEPS} onChange={(rounding_minutes) => change({ rounding_minutes })} />
                    </FieldRow>
                  </div>
                )}
              </FormSection>
            </>
          }
          right={
            <>
              <FormSection title="Forgotten timers" hint="A timer stops by itself only at 24 hours, and then we tell you.">
                <div id={fieldId('long_timer_enabled')}>
                  <Toggle label="Tell me when a timer runs long" detail="A note in the app and one email" checked={draft.long_timer_enabled} problem={problems.long_timer_enabled} onChange={switchWarning} />
                </div>
                {draft.long_timer_enabled && (
                  <div id={fieldId('long_timer_hours')}>
                    <NumberField
                      label="After"
                      suffix="hours"
                      min={1}
                      max={23}
                      value={draft.long_timer_hours}
                      problem={problems.long_timer_hours}
                      onChange={(long_timer_hours) => change({ long_timer_hours })}
                    />
                  </div>
                )}
              </FormSection>
              <FormSection title="Your week">
                <NavRow title={`Starts on ${weekStart(profile)}`} subtitle={`${describeTimeZone(profile.time_zone).city} time. Change it in Business profile.`} to="/settings/business" />
              </FormSection>
            </>
          }
        />
      </Screen>
    </form>
  )
}

/**
 * The id of the place of a field, by which a refused save finds it.
 */
function fieldId(field: keyof TimeSettingsInput): string {
  return `time-${field}`
}

/**
 * Gives a field the keyboard, and moves it to the middle of the screen, where the save button does not cover it. In a
 * group of answers that is the chosen one, as with the Tab key.
 */
function showField(field: keyof TimeSettingsInput) {
  const place = document.getElementById(fieldId(field))
  const control = place?.querySelector<HTMLElement>(':checked, [aria-selected="true"]') ?? place?.querySelector<HTMLElement>('input')
  control?.focus({ preventScroll: true })
  place?.scrollIntoView({ block: 'center' })
}

/**
 * The settings as a member sees them: the same facts in the same places, and nothing to press.
 */
function SettingsFacts({ settings, profile }: { settings: TimeSettings; profile: BusinessProfile }) {
  const { time_format: format, rounding_mode: mode, rounding_minutes: step } = settings
  const look = FORMATS.find((option) => option.value === format)
  const rounds = mode !== 'none'
  return (
    <Screen {...HEAD} width="wide" hero={<p className="t-body mt-2 text-ink2">The owner or an admin can change this.</p>}>
      <FormColumns
        left={
          <>
            <FormSection title="How hours look">
              <Fact label="Shown as">
                <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span>{look?.label}</span>
                  <span className="t-label text-ink2">{look?.detail}</span>
                </span>
              </Fact>
            </FormSection>
            <FormSection title="Rounding" hint={rounds ? `${roundingExample(mode, step, format)} Your timesheet still shows the exact time.` : 'Your invoices use the exact time.'}>
              <Fact label="Rounding">{MODES.find((option) => option.value === mode)?.label}</Fact>
              {rounds && <Fact label="Step">{STEPS.find((option) => option.value === step)?.label}</Fact>}
            </FormSection>
          </>
        }
        right={
          <>
            <FormSection title="Forgotten timers" hint="A timer stops by itself only at 24 hours, and then we tell you.">
              <Fact label="Warning">{settings.long_timer_enabled ? `After ${plural(settings.long_timer_hours, 'hour')}` : 'Off'}</Fact>
            </FormSection>
            <FormSection title="Your week">
              <Fact label="Week starts">{weekStart(profile)}</Fact>
              <Fact label="Time zone">{describeTimeZone(profile.time_zone).city}</Fact>
            </FormSection>
          </>
        }
      />
    </Screen>
  )
}
