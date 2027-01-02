//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useEffect, useRef, useState } from 'react'
import { Globe, Mail, Phone, Trash2 } from 'lucide-react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useClientPeople } from '../../api/client-people'
import { contactName, createContact, updateContact, useContact } from '../../api/contacts'
import { useRefresh } from '../../api/core'
import type { Contact } from '../../api/types'
import { useLeaveGuard } from '../../app/useLeaveGuard'
import { Pill, pillClass } from '../../design/buttons'
import { Toggle } from '../../design/choices'
import { PickerRow, TextField } from '../../design/fields'
import { Columns, Disclosure, FormSection } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { Screen } from '../../design/screen'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { clientAddress, formAddress, listAddress } from '../clients/addresses'
import { useClientActions } from '../clients/clientActions'
import { hasPeopleChanges, peopleDrafts, peopleProblems, savePeople, type PeopleProblems, type PersonDraft } from '../clients/people'
import { PeopleFields } from '../clients/PeopleFields'
import {
  contactFields,
  contactProblem,
  contactServerProblem,
  emailLink,
  emptyContact,
  hasDetails,
  isSameForm,
  personName,
  phoneLink,
  websiteLink,
  type ContactForm,
  type ContactProblem,
  type ContactTextField,
} from './contactForm'
import { COUNTRIES } from './countries'
import { HeroPerson, ManagersOnly } from './parts'

/** What the address has in place of an id for somebody who is not saved yet. */
const NEW = 'new'

/**
 * Adds a client or a contact, or edits the one the address names. It is for the owner and admins.
 */
export function ContactEditorScreen() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const title = id !== NEW ? 'Contact' : params.get('kind') === 'contact' ? 'New contact' : 'New client'
  return (
    <ManagersOnly title={title} back={listAddress(params)} width="wide" loadingText="Loading the contact…" errorText="We could not load the contact. Please try again.">
      <ContactLoader />
    </ManagersOnly>
  )
}

/**
 * Loads the contact the address names and opens the form.
 */
function ContactLoader() {
  const { id = NEW } = useParams()
  const [params] = useSearchParams()
  // The contact this form has just made. Its address follows while the form stays as it is, with what is not saved yet.
  const [made, setMade] = useState<Contact | null>(null)
  const contactId = /^\d+$/.test(id) && Number(id) > 0 ? Number(id) : null
  const isMade = made !== null && made.id === contactId
  const contact = useContact(contactId, { enabled: !isMade })

  // A contact the server no longer has must not be edited from the copy that was loaded before.
  const isGone = contact.error instanceof ApiError && contact.error.status >= 400 && contact.error.status < 500

  // A save sends every field, so the form must not start from an old copy. Once it is open it stays, whatever loads.
  const [openId, setOpenId] = useState<number | null>(null)
  if (openId !== contactId && contact.isSuccess && !contact.isFetching) setOpenId(contactId)

  if (id === NEW || isMade) return <ContactEditor key={NEW} contact={made ?? undefined} onMade={setMade} />
  if (contact.data && !isGone && openId === contactId) return <ContactEditor key={contact.data.id} contact={contact.data} />
  return (
    <Screen title="Contact" back={listAddress(params)}>
      {contactId === null ? (
        <ErrorState message="Contact not found." />
      ) : contact.isError ? (
        <ErrorState message={errorMessage(contact.error, 'We could not load the contact. Please try again.')} onRetry={() => void contact.refetch()} />
      ) : (
        <LoadingState text="Loading the contact…" />
      )}
    </Screen>
  )
}

interface ContactEditorProps {
  /** The stored contact, or nothing for a new one. */
  contact?: Contact
  /** Hears about a new contact that is stored, while the form is not done yet. */
  onMade?: (contact: Contact) => void
}

/**
 * The form. Without a contact it adds one; with one it starts from what is saved.
 */
function ContactEditor({ contact, onMade }: ContactEditorProps) {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const refresh = useRefresh()
  const actions = useClientActions()
  const [params] = useSearchParams()
  const form = useRef<HTMLFormElement>(null)
  const [saved, setSaved] = useState<ContactForm>(() => (contact ? contactFields(contact) : emptyContact(params.get('kind') !== 'contact')))
  const [fields, setFields] = useState<ContactForm>(saved)
  const [showsDetails, setShowsDetails] = useState(() => hasDetails(saved))
  const [problem, setProblem] = useState<ContactProblem | null>(null)
  const [switchProblem, setSwitchProblem] = useState('')
  const [formProblem, setFormProblem] = useState('')
  const [refusals, setRefusals] = useState(0)
  const isClient = fields.is_client

  // The people of a stored contact are loaded, also of one that is not a client: it may have been one before. What was
  // loaded first stays, because a later load would undo what is being typed.
  const stored = useClientPeople(contact?.id, { enabled: isClient })
  const [savedPeople, setSavedPeople] = useState<PersonDraft[] | undefined>(contact ? undefined : [])
  const [people, setPeople] = useState<PersonDraft[] | undefined>(savedPeople)
  const [personProblems, setPersonProblems] = useState<PeopleProblems>({})
  if (savedPeople === undefined && stored.isSuccess && !stored.isFetching) {
    const drafts = peopleDrafts(stored.data)
    setSavedPeople(drafts)
    setPeople(drafts)
  }
  // While the switch is off nothing about people is sent, because a new person would make the contact a client again.
  const peopleDiffer = isClient && savedPeople !== undefined && people !== undefined && hasPeopleChanges(savedPeople, people)

  const withoutAsking = useLeaveGuard(!isSameForm(saved, fields) || peopleDiffer)

  // What is wrong can be far from the button, so the cursor goes there. A message that is about no field is scrolled to.
  useEffect(() => {
    if (refusals === 0) return
    const field = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (field) field.focus()
    else form.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [refusals])

  /** Changes one field. A message about the name goes away, since it is about what was typed before. */
  function change(field: ContactTextField, value: string) {
    setFields((now) => ({ ...now, [field]: value }))
    if (field === 'name' || field === 'first_name' || field === 'last_name') setProblem(null)
  }

  /** Marks the contact as a client, or takes the mark away. */
  function changeClient(next: boolean) {
    setFields((now) => ({ ...now, is_client: next }))
    setSwitchProblem('')
  }

  /** Keeps the rows of people. A message under a row that changed is about what was typed before. */
  function changePeople(next: PersonDraft[]) {
    setPeople(next)
    setPersonProblems((now) => Object.fromEntries(Object.entries(now).filter(([key]) => next.some((row) => row.key === key && people?.includes(row)))))
  }

  /** Builds the props every plain text line of the form shares. */
  function line(field: ContactTextField) {
    return { value: fields[field], onChange: (value: string) => change(field, value) }
  }

  /** Offers the countries, with a way to have none and with whatever the contact has now. */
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

  /** Shows why the contact could not be saved, at the field it is about. */
  function refuse(error: unknown) {
    const forName = contactServerProblem(error, fields)
    if (forName) setProblem(forName)
    else if (error instanceof ApiError && error.code === 'in_use' && !isClient) {
      setFields((now) => ({ ...now, is_client: true }))
      setSwitchProblem(error.message)
    } else setFormProblem(errorMessage(error))
  }

  /** Saves the contact when it changed, and returns it as stored, or null when it was refused. */
  async function saveContact(): Promise<Contact | null> {
    if (contact && isSameForm(saved, fields)) return contact
    try {
      const result = contact ? await updateContact(contact.id, fields) : await createContact(fields)
      setSaved(fields)
      return result
    } catch (error) {
      refuse(error)
      return null
    }
  }

  /** Sends the people that changed, and says whether all of them are saved. */
  async function saveAllPeople(contactId: number): Promise<boolean> {
    if (!peopleDiffer) return true
    const result = await savePeople(contactId, savedPeople, people)
    setSavedPeople(result.saved)
    // A new person has an id now, and a row that was emptied is gone with its person.
    const ids = new Map(result.saved.map((person) => [person.key, person.id]))
    setPeople((now) => now?.filter((person) => person.id === null || ids.has(person.key)).map((person) => ({ ...person, id: ids.get(person.key) ?? null })))
    setPersonProblems(result.problems)
    setFormProblem(result.failure)
    return !result.failure && Object.keys(result.problems).length === 0
  }

  /** Saves the contact and then its people. Returns the contact once it is stored, and whether everything is. */
  async function saveAll(): Promise<{ result: Contact | null; isSaved: boolean }> {
    const result = await saveContact()
    // From here on the contact exists, so its address must be there before its people are sent. Loading the page again
    // would otherwise start a second one.
    if (result && !contact && peopleDiffer) {
      onMade?.(result)
      withoutAsking(() => void navigate(formAddress(result.id, params), { replace: true, preventScrollReset: true }))
    }
    const isSaved = result !== null && (await saveAllPeople(result.id))
    // Entries show their contact's name, so more than the list of contacts is out of date.
    if (result) await refresh()
    return { result, isSaved }
  }

  /** Checks the form, saves it, and leaves when everything is saved. */
  async function save() {
    const missing = contactProblem(fields)
    const wrong = isClient && people ? peopleProblems(people) : {}
    setProblem(missing)
    setPersonProblems(wrong)
    setSwitchProblem('')
    setFormProblem('')
    if (missing || Object.keys(wrong).length > 0) {
      setRefusals((count) => count + 1)
      return
    }
    // The page is covered meanwhile: what is typed now would be lost, and another business would get the people.
    const { result, isSaved } = await overlay.busy('Saving…', saveAll())
    if (!result || !isSaved) {
      setRefusals((count) => count + 1)
      return
    }
    overlay.toast(contact ? 'Saved.' : `${contactName(result) || 'The contact'} has been added.`)
    withoutAsking(() => void navigate(isClient ? clientAddress(result.id, params) : listAddress(params, 'everyone'), { replace: true }))
  }

  /** Deletes the contact, and goes back to the list when it is gone. */
  async function remove(target: Contact) {
    if (await actions.remove(target)) withoutAsking(() => void navigate(listAddress(params, 'everyone'), { replace: true }))
  }

  const noun = isClient ? 'client' : 'contact'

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
        title={contact ? 'Contact' : `New ${noun}`}
        width="wide"
        back={contact && saved.is_client ? clientAddress(contact.id, params) : listAddress(params, isClient ? undefined : 'everyone')}
        hidesHeadline={Boolean(contact)}
        hero={contact && <ContactHeader contact={contact} />}
        bottom={
          <Pill type="submit" variant="main" size="big" data-testid="contact-save">
            {contact ? `Save ${noun}` : `Add ${noun}`}
          </Pill>
        }
      >
        <Columns className="max-lg:!grid-cols-1">
          <div className="flex flex-col gap-[26px]">
            <FormSection title="Who they are" hint={contact ? undefined : 'A company, or a first and last name. The rest can wait.'}>
              <TextField label="Company" kind="name" autoComplete="organization" {...line('name')} problem={problem?.field === 'name' ? problem.text : null} />
              <TextField label="First name" kind="name" autoComplete="off" {...line('first_name')} />
              <TextField label="Last name" kind="name" autoComplete="off" {...line('last_name')} problem={problem?.field === 'last_name' ? problem.text : null} />
            </FormSection>
            <FormSection title="How to reach them">
              <TextField label="Email" kind="email" autoComplete="off" {...line('email')} />
              <TextField label="Phone" kind="tel" autoComplete="off" {...line('phone')} />
              <TextField label="Website" kind="url" {...line('website')} />
              <Disclosure title="More details" open={showsDetails} onToggle={() => setShowsDetails((was) => !was)}>
                <TextField label="Fax" kind="tel" autoComplete="off" {...line('fax')} />
                <TextField label="Twitter" kind="url" {...line('twitter')} />
                <TextField label="Facebook" kind="url" {...line('facebook')} />
                <TextField label="LinkedIn" kind="url" {...line('linkedin')} />
                <TextField label="Account no." aria-label="Account number" autoComplete="off" {...line('account_number')} />
              </Disclosure>
            </FormSection>
          </div>
          <div className="flex flex-col gap-[26px]">
            <FormSection title="Client">
              <Toggle label="This is a client" detail="You do work for them and send them invoices." checked={isClient} onChange={changeClient} problem={switchProblem} />
            </FormSection>
            <FormSection title={isClient ? 'Billing address' : 'Where they are'} hint={isClient ? 'Printed on their invoices.' : undefined}>
              <TextField label="Address" kind="name" autoComplete="off" {...line('address')} />
              <TextField label="Line 2" kind="name" autoComplete="off" placeholder="Suite, floor or attention" {...line('address2')} />
              <TextField label="City" kind="name" autoComplete="off" {...line('city')} />
              <TextField label="State" kind="name" autoComplete="off" {...line('state')} />
              <TextField label="Zip" autoComplete="off" {...line('zip')} />
              <PickerRow label="Country" value={fields.country} placeholder="Choose a country" onClick={() => void pickCountry()} />
            </FormSection>
          </div>
        </Columns>
        {isClient && <PeopleFields contact={fields} people={people} problems={personProblems} onChange={changePeople} onRetry={stored.isError ? () => void stored.refetch() : undefined} />}
        <FormError>{formProblem}</FormError>
        {contact && !saved.is_client && (
          <Pill variant="danger" icon={<Trash2 size={17} strokeWidth={2.4} aria-hidden="true" />} onClick={() => void remove(contact)} className="self-start" data-testid="contact-delete">
            Delete contact
          </Pill>
        )}
      </Screen>
    </form>
  )
}

/**
 * Who a stored contact is, with the ways to reach them. The name stands in for the headline.
 */
function ContactHeader({ contact }: { contact: Contact }) {
  const links = [
    { title: 'Email', icon: <Mail size={15} strokeWidth={2.5} aria-hidden="true" />, href: emailLink(contact.email ?? '') },
    { title: 'Call', icon: <Phone size={15} strokeWidth={2.5} aria-hidden="true" />, href: phoneLink(contact.phone ?? '') },
    { title: 'Website', icon: <Globe size={15} strokeWidth={2.5} aria-hidden="true" />, href: websiteLink(contact.website ?? '') },
  ].filter((link) => link.href)
  return (
    <div className="flex flex-col gap-[18px]">
      <HeroPerson name={contactName(contact) || 'No name'} detail={contact.name?.trim() ? personName(contact) : ''} url={contact.avatar_url} big />
      {links.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {links.map((link) => (
            <a key={link.title} href={link.href ?? undefined} className={pillClass({ size: 'small' })} {...(link.title === 'Website' ? { target: '_blank', rel: 'noreferrer' } : {})}>
              {link.icon}
              {link.title}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
