//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  isZoneFromBrowser,
  LOGO_ACCEPT,
  removeLogo,
  saveBusinessProfile,
  uploadLogo,
  useBusinessProfile,
  useKeepBusinessProfile,
  type BusinessLogo,
  type BusinessProfile,
  type BusinessProfileInput,
} from '../../api/business-profile'
import { useAccount, useRefresh, useRefreshMe } from '../../api/core'
import { useRole } from '../../api/members'
import { Pill, WordTabs, type Segment } from '../../design/buttons'
import { FieldRow, PickerRow, TextField } from '../../design/fields'
import { Columns } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { InfoRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { errorMessage, fieldError } from '../../lib/api'
import { cx } from '../../lib/cx'
import { browserTimeZone, describeTimeZone, timeZoneOptions } from '../../lib/timezones'
import { COUNTRIES } from './countries'
import { FormSection } from './parts'

const TITLE = 'Business profile'

/** The fields in the order they are read, which decides the one that gets the keyboard when several are wrong. */
const FIELDS: Array<keyof BusinessProfileInput> = [
  'name',
  'tax_id',
  'email',
  'phone',
  'website',
  'address_line1',
  'address_line2',
  'city',
  'state',
  'zip',
  'country',
  'time_zone',
  'week_start',
]

const WEEK_STARTS: Array<Segment<BusinessProfileInput['week_start']>> = [
  { value: 'monday', label: 'Monday' },
  { value: 'sunday', label: 'Sunday' },
]

/**
 * What prints on the invoices of the business, its time zone and its week. The owner and admins change it, and
 * a member reads it. It waits for the role, so that a member never sees a form go away.
 */
export function BusinessProfileScreen() {
  const { account } = useAccount()
  const { role, canManage, isLoading } = useRole()
  const profile = useBusinessProfile()
  const refresh = useRefresh()

  if (profile.data && role) return canManage ? <ProfileForm key={account?.id} profile={profile.data} /> : <ProfileFacts profile={profile.data} />
  return (
    <Screen title={TITLE} back="/more">
      {profile.isError || (!isLoading && !role) ? (
        <ErrorState
          message={errorMessage(profile.error, 'We could not load the business profile. Please try again.')}
          onRetry={() => {
            void refresh('business-profile')
            void refresh('members')
          }}
        />
      ) : (
        <LoadingState text="Getting your business profile…" />
      )}
    </Screen>
  )
}

/**
 * Sets the sections in two columns, and in one on anything too narrow for two forms side by side.
 */
function ProfileColumns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <Columns className="max-lg:!grid-cols-1">
      <div className="flex min-w-0 flex-col gap-[26px]">{left}</div>
      <div className="flex min-w-0 flex-col gap-[26px]">{right}</div>
    </Columns>
  )
}

/**
 * A time zone as people know it: the city, and in quieter words the zone and the time there.
 */
function ZoneText({ zone }: { zone: string }) {
  const { city, detail } = describeTimeZone(zone)
  return (
    <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 whitespace-normal">
      <span>{city}</span>
      {detail && <span className="t-label text-ink2">{detail}</span>}
    </span>
  )
}

/**
 * The profile as the owner and admins see it. Only what was typed is kept here, so everything else follows
 * what the server has, such as a time zone that arrives a moment later.
 */
function ProfileForm({ profile }: { profile: BusinessProfile }) {
  const overlay = useOverlay()
  const keep = useKeepBusinessProfile()
  const refreshMe = useRefreshMe()
  const { account } = useAccount()
  const [edits, setEdits] = useState<Partial<BusinessProfileInput>>({})
  const [problems, setProblems] = useState<Partial<Record<keyof BusinessProfileInput, string>>>({})
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const ownZone = browserTimeZone()
  const fields = Object.fromEntries(FIELDS.map((field) => [field, edits[field] ?? profile[field]])) as unknown as BusinessProfileInput
  // The server's stand-in must not be saved as if somebody had chosen it.
  if (!profile.time_zone_is_set && !edits.time_zone && ownZone) fields.time_zone = ownZone
  const isGuess = fields.time_zone === ownZone && (!profile.time_zone_is_set || isZoneFromBrowser(ownZone))

  /** Changes one field and takes away the message about what was in it before. */
  function change<Field extends keyof BusinessProfileInput>(field: Field, value: BusinessProfileInput[Field]) {
    setEdits((now) => ({ ...now, [field]: value }))
    setProblems((now) => ({ ...now, [field]: undefined }))
  }

  /** Builds the props every typed line of the form shares. */
  function line(field: Exclude<keyof BusinessProfileInput, 'week_start'>) {
    return { id: fieldId(field), value: fields[field], onChange: (value: string) => change(field, value), problem: problems[field] }
  }

  /** Offers the countries, with a way to have none and with whatever is stored now. */
  async function pickCountry() {
    const known = !fields.country || COUNTRIES.includes(fields.country) ? COUNTRIES : [fields.country, ...COUNTRIES]
    const picked = await overlay.pickOne({
      title: 'Country',
      search: true,
      options: [{ value: '', label: 'No country' }, ...known.map((country) => ({ value: country, label: country }))],
      selected: fields.country,
    })
    if (picked !== undefined) change('country', picked)
  }

  /** Offers the time zones. */
  async function pickTimeZone() {
    const picked = await overlay.pickOne({ title: 'Time zone', search: true, options: timeZoneOptions(fields.time_zone), selected: fields.time_zone })
    if (picked) change('time_zone', picked)
  }

  /** Saves every field and stays on the screen. */
  async function save() {
    if (busy) return
    const sent = edits
    setBusy(true)
    setProblems({})
    setFormProblem('')
    try {
      const saved = await keep(saveBusinessProfile(fields))
      // What was typed while the save ran is not stored yet, so it stays in the form.
      setEdits((now) => (now === sent ? {} : now))
      overlay.toast('Your business profile has been saved.')
      // The sidebar takes the name from the signed-in person's list of businesses.
      if (saved.name !== account?.name) await refreshMe()
    } catch (error) {
      const wrong = FIELDS.filter((field) => fieldError(error, field))
      setProblems(Object.fromEntries(wrong.map((field) => [field, fieldError(error, field)])))
      if (wrong.length === 0) setFormProblem(errorMessage(error))
      else showField(wrong[0])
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
        title={TITLE}
        width="wide"
        back="/more"
        hero={<p className="t-body mt-2 text-ink2">Your name, address and logo print at the top of every invoice.</p>}
        bottomFills
        bottom={
          <div className="flex w-full flex-col gap-2.5">
            <FormError>{formProblem}</FormError>
            <Pill type="submit" variant="main" size="big" busy={busy} data-testid="business-save">
              Save changes
            </Pill>
          </div>
        }
      >
        <ProfileColumns
          left={
            <>
              <FormSection title="Who you are" hint="Write the tax ID as it should print, with its name in front.">
                <TextField label="Name" kind="name" autoComplete="organization" {...line('name')} />
                <TextField label="Tax ID" autoComplete="off" placeholder="EIN, VAT or GST number" {...line('tax_id')} />
              </FormSection>
              <LogoSection logo={profile.logo} />
              <FormSection title="How clients reach you">
                <TextField label="Email" kind="email" placeholder="Where clients can write to you" {...line('email')} />
                <TextField label="Phone" kind="tel" {...line('phone')} />
                <TextField label="Website" kind="url" autoComplete="url" {...line('website')} />
              </FormSection>
            </>
          }
          right={
            <>
              <FormSection title="Where you are">
                <TextField label="Address" kind="name" autoComplete="address-line1" {...line('address_line1')} />
                <TextField label="Line 2" kind="name" autoComplete="address-line2" placeholder="Suite, floor or unit" {...line('address_line2')} />
                <TextField label="City" kind="name" autoComplete="address-level2" {...line('city')} />
                <TextField label="State" kind="name" autoComplete="address-level1" {...line('state')} />
                <TextField label="Zip" autoComplete="postal-code" {...line('zip')} />
                <PickerRow label="Country" id={fieldId('country')} value={fields.country} placeholder="Choose a country" problem={problems.country} onClick={() => void pickCountry()} />
              </FormSection>
              <FormSection title="Your days" hint="Decides when an invoice is late and where your timesheet begins.">
                <PickerRow
                  label="Time zone"
                  id={fieldId('time_zone')}
                  value={<ZoneText zone={fields.time_zone} />}
                  problem={problems.time_zone}
                  hint={isGuess ? 'Taken from this browser. Change it if it is wrong.' : undefined}
                  onClick={() => void pickTimeZone()}
                />
                <FieldRow label="Week starts" problem={problems.week_start}>
                  {/* The label is as wide as its column, so the loop starts after it and not in the gap. */}
                  <WordTabs label="Week starts" look="loop" className="!ml-0" value={fields.week_start} onChange={(value) => change('week_start', value)} segments={WEEK_STARTS} />
                </FieldRow>
              </FormSection>
            </>
          }
        />
      </Screen>
    </form>
  )
}

/**
 * The id of the control of a field, by which a refused save finds it.
 */
function fieldId(field: keyof BusinessProfileInput): string {
  return `business-${field}`
}

/**
 * Gives a field the keyboard, and moves it to the middle of the screen, where the save button does not cover it.
 */
function showField(field: keyof BusinessProfileInput) {
  const control = document.getElementById(fieldId(field))
  control?.focus({ preventScroll: true })
  control?.scrollIntoView({ block: 'center' })
}

/**
 * The logo with the buttons that change it. They save at once and leave the rest of the form alone.
 */
function LogoSection({ logo }: { logo: BusinessLogo | null }) {
  const overlay = useOverlay()
  const keep = useKeepBusinessProfile()
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const wasRemoved = useRef(false)
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState('')

  // The button that had the keyboard is gone with the logo, and the next thing to do is to add one.
  useEffect(() => {
    if (logo || !wasRemoved.current) return
    wasRemoved.current = false
    button.current?.focus()
  }, [logo])

  /** Uploads the chosen picture. The old logo stays until the new one is in. */
  async function upload(file: File) {
    setUploading(true)
    setProblem('')
    try {
      await keep(uploadLogo(file))
      overlay.toast('Your logo is in.')
    } catch (error) {
      setProblem(errorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  /** Takes the logo away after asking. */
  async function remove() {
    const sure = await overlay.confirm({
      title: 'Remove your logo?',
      message: 'New invoices will print your name only. Invoices you already sent keep it.',
      confirm: 'Remove',
      danger: true,
    })
    if (!sure) return
    setProblem('')
    wasRemoved.current = true
    try {
      await overlay.busy('Removing…', keep(removeLogo()))
      overlay.toast('The logo has been removed.')
    } catch (error) {
      wasRemoved.current = false
      setProblem(errorMessage(error))
    }
  }

  return (
    <FormSection title="Logo" hint="PNG or JPEG, up to 5 MB. A wide logo on white looks best.">
      <div className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center gap-[18px]">
          <LogoBox logo={logo} />
          <div className="flex flex-wrap gap-[18px]">
            <Pill ref={button} size="small" disabled={uploading} onClick={() => input.current?.click()} data-testid="logo-choose">
              {uploading ? 'Uploading…' : logo ? 'Change logo' : 'Add a logo'}
            </Pill>
            {logo && (
              <Pill size="small" variant="danger" disabled={uploading} onClick={() => void remove()} aria-label="Remove the logo" data-testid="logo-remove">
                Remove
              </Pill>
            )}
          </div>
        </div>
        {problem && (
          <p role="alert" className="t-meta text-out" data-testid="logo-problem">
            {problem}
          </p>
        )}
        {/* It is cleared after each pick, so that the same file can be chosen again after a failure. */}
        <input
          ref={input}
          type="file"
          accept={LOGO_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label="Logo file"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }}
        />
      </div>
    </FormSection>
  )
}

/**
 * The place of the logo, white in light and dark because that is how it prints.
 */
function LogoBox({ logo }: { logo: BusinessLogo | null }) {
  if (!logo) return <EmptyLogoBox>No logo yet</EmptyLogoBox>
  return <LogoPicture key={logo.file_id} logo={logo} />
}

/**
 * The place of the logo with words in it.
 */
function EmptyLogoBox({ children }: { children: string }) {
  return <div className={cx(LOGO_BOX, 't-label border-dashed border-(--dashed) text-center text-ink2')}>{children}</div>
}

const LOGO_BOX = 'flex h-[76px] w-[168px] shrink-0 items-center justify-center border p-2.5'

/**
 * The picture of the logo. It keeps its first link while that works, because every load of the profile brings a
 * new one and the picture would blink. A link that ran out is replaced once.
 */
function LogoPicture({ logo }: { logo: BusinessLogo }) {
  const { refetch } = useBusinessProfile({ enabled: false })
  const [link, setLink] = useState({ url: logo.url, tries: 1 })

  /** Gets a fresh link after the first failure, and gives up after the second. */
  async function renew() {
    const fresh = link.tries === 1 ? (await refetch()).data?.logo?.url : ''
    setLink({ url: fresh ?? '', tries: link.tries + 1 })
  }

  if (!link.url) return <EmptyLogoBox>We could not show your logo.</EmptyLogoBox>
  return (
    <div className={cx(LOGO_BOX, 'border-rule bg-white')}>
      <img key={link.tries} src={link.url} alt="Your logo" onError={() => void renew()} className="max-h-full max-w-full object-contain" />
    </div>
  )
}

/**
 * One fact of the profile. A long address or website breaks where it must.
 */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <dl>
      <InfoRow label={label}>{children && <span className="block [overflow-wrap:anywhere]">{children}</span>}</InfoRow>
    </dl>
  )
}

/**
 * The profile as a member sees it: the same facts in the same places, and nothing to press.
 */
function ProfileFacts({ profile }: { profile: BusinessProfile }) {
  return (
    <Screen title={TITLE} width="wide" back="/more" hero={<p className="t-body mt-2 text-ink2">The owner or an admin can change this.</p>}>
      <ProfileColumns
        left={
          <>
            <FormSection title="Who you are">
              <Fact label="Name">{profile.name}</Fact>
              <Fact label="Tax ID">{profile.tax_id}</Fact>
            </FormSection>
            <FormSection title="Logo">
              <div className="py-4">
                <LogoBox logo={profile.logo} />
              </div>
            </FormSection>
            <FormSection title="How clients reach you">
              <Fact label="Email">{profile.email}</Fact>
              <Fact label="Phone">{profile.phone}</Fact>
              <Fact label="Website">{profile.website}</Fact>
            </FormSection>
          </>
        }
        right={
          <>
            <FormSection title="Where you are">
              <Fact label="Address">{profile.address_line1}</Fact>
              <Fact label="Line 2">{profile.address_line2}</Fact>
              <Fact label="City">{profile.city}</Fact>
              <Fact label="State">{profile.state}</Fact>
              <Fact label="Zip">{profile.zip}</Fact>
              <Fact label="Country">{profile.country}</Fact>
            </FormSection>
            <FormSection title="Your days">
              <Fact label="Time zone">
                <ZoneText zone={profile.time_zone} />
              </Fact>
              <Fact label="Week starts">{WEEK_STARTS.find((day) => day.value === profile.week_start)?.label}</Fact>
            </FormSection>
          </>
        }
      />
    </Screen>
  )
}
