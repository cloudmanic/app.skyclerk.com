//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ChevronDown, Globe, Mail, Phone, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { contactName, createContact, deleteContact, updateContact, useContact, type ContactFields } from '../../api/contacts'
import { accountKey, useRefresh } from '../../api/core'
import type { Contact } from '../../api/types'
import { Pill, pillClass } from '../../design/buttons'
import { PickerRow, TextField } from '../../design/fields'
import { Columns, FormSection } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { InfoRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, FormError, LoadingState } from '../../design/states'
import { ApiError, errorMessage } from '../../lib/api'
import { contactFields, contactProblem, contactServerProblem, emailLink, emptyContact, hasDetails, personName, phoneLink, websiteLink, type ContactProblem } from './contactForm'
import { COUNTRIES } from './countries'
import { HeroPerson } from './parts'

const LIST = '/settings/contacts'

/**
 * Adds a contact, or edits the one the address names.
 */
export function ContactEditorScreen() {
  const { id } = useParams()
  const contactId = id === undefined ? null : Number(id)
  const isValidId = contactId === null || (Number.isInteger(contactId) && contactId > 0)
  const contact = useContact(contactId, { enabled: isValidId })

  // A contact the server no longer has must not be edited from the copy that was loaded before.
  const isGone = contact.error instanceof ApiError && contact.error.status >= 400 && contact.error.status < 500

  if (contactId === null) return <ContactEditor />
  if (contact.data && !isGone) return <ContactEditor key={contact.data.id} contact={contact.data} />
  return (
    <Screen title="Contact" back={LIST}>
      {!isValidId ? (
        <ErrorState message="Contact not found." />
      ) : contact.isError ? (
        <ErrorState message={errorMessage(contact.error, 'We could not load the contact. Please try again.')} onRetry={() => void contact.refetch()} />
      ) : (
        <LoadingState text="Loading the contact…" />
      )}
    </Screen>
  )
}

/**
 * The form. Without a contact it adds one; with one it starts from what is saved.
 */
function ContactEditor({ contact }: { contact?: Contact }) {
  const overlay = useOverlay()
  const navigate = useNavigate()
  const refresh = useRefresh()
  const client = useQueryClient()
  const [fields, setFields] = useState<ContactFields>(() => (contact ? contactFields(contact) : emptyContact()))
  // On a phone the details stay folded away until asked for, unless the contact already has some.
  const [showsDetails, setShowsDetails] = useState(() => (contact ? hasDetails(contactFields(contact)) : false))
  const [problem, setProblem] = useState<ContactProblem | null>(null)
  const [formProblem, setFormProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const detailClass = showsDetails ? undefined : 'hidden md:block'

  /** Changes one field. A message about the name goes away, since it is about what was typed before. */
  function change(field: keyof ContactFields, value: string) {
    setFields((now) => ({ ...now, [field]: value }))
    if (field === 'name' || field === 'first_name' || field === 'last_name') setProblem(null)
  }

  /** Builds the props every plain text line of the form shares. */
  function line(field: keyof ContactFields) {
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

  /** Checks the names, saves the whole contact, and goes back to the list. */
  async function save() {
    if (busy) return
    const missing = contactProblem(fields)
    setProblem(missing)
    setFormProblem('')
    if (missing) return
    setBusy(true)
    let saved: Contact
    try {
      saved = contact ? await updateContact(contact.id, fields) : await createContact(fields)
    } catch (error) {
      const forName = contactServerProblem(error, fields)
      if (forName) setProblem(forName)
      else setFormProblem(errorMessage(error))
      setBusy(false)
      return
    }
    // Entries show their contact's name, so more than the list of contacts is out of date.
    await refresh()
    overlay.toast(contact ? 'The contact has been saved.' : `${contactName(saved) || 'The contact'} has been added.`)
    void navigate(LIST)
  }

  /** Deletes after asking. The server refuses while an entry uses the contact, and its reason is shown. */
  async function remove(target: Contact) {
    const name = contactName(target) || 'this contact'
    const sure = await overlay.confirm({ title: `Delete ${name}?`, message: 'This contact will be gone for good.', confirm: 'Delete', danger: true })
    if (!sure) return
    try {
      await overlay.busy('Deleting…', deleteContact(target.id))
    } catch (error) {
      const reason = errorMessage(error)
      await overlay.message({ title: /in use/i.test(reason) ? `${name} is in use` : 'Oops!', message: /in use/i.test(reason) ? `${reason} Move its entries to another contact first.` : reason })
      return
    }
    // The form is still on screen, so its own contact is marked old without being asked for again.
    await Promise.all([refresh('contacts', 'list'), refresh('contacts', 'infinite'), client.invalidateQueries({ queryKey: accountKey('contacts', 'one', target.id), refetchType: 'none' })])
    overlay.toast(`${name} has been deleted.`)
    void navigate(LIST)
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
        title={contact ? 'Contact' : 'New contact'}
        width="wide"
        back={LIST}
        hidesHeadline={Boolean(contact)}
        hero={contact && <ContactHeader contact={contact} />}
        bottom={
          <Pill type="submit" variant="main" size="big" busy={busy} data-testid="contact-save">
            {contact ? 'Save contact' : 'Add contact'}
          </Pill>
        }
      >
        <Columns>
          <div className="flex flex-col gap-[26px]">
            <FormSection title="Who they are" hint={contact ? undefined : 'A company, or a first and last name. The rest can wait.'}>
              <TextField label="Company" kind="name" autoComplete="organization" {...line('name')} problem={problem?.field === 'name' ? problem.text : null} />
              <TextField label="First name" kind="name" autoComplete="off" {...line('first_name')} />
              <TextField label="Last name" kind="name" autoComplete="off" {...line('last_name')} problem={problem?.field === 'last_name' ? problem.text : null} />
            </FormSection>
            <div className={detailClass}>
              <FormSection title="How to reach them">
                <TextField label="Email" kind="email" autoComplete="off" {...line('email')} />
                <TextField label="Phone" kind="tel" autoComplete="off" {...line('phone')} />
                {!contact && <TextField label="Fax" kind="tel" autoComplete="off" {...line('fax')} />}
                <TextField label="Website" kind="url" {...line('website')} />
              </FormSection>
            </div>
          </div>
          <div className="flex flex-col gap-[26px]">
            <div className={detailClass}>
              <FormSection title="Where they are">
                <TextField label="Address" kind="name" autoComplete="off" {...line('address')} />
                <TextField label="City" kind="name" autoComplete="off" {...line('city')} />
                <TextField label="State" kind="name" autoComplete="off" {...line('state')} />
                <TextField label="Zip" autoComplete="off" {...line('zip')} />
                <PickerRow label="Country" value={fields.country} placeholder="Choose a country" onClick={() => void pickCountry()} />
              </FormSection>
            </div>
            <div className={detailClass}>
              <FormSection title="Anything else" hint={contact ? 'Account number and fax are set when a contact is added and stay as they are.' : undefined}>
                <TextField label="Twitter" kind="url" {...line('twitter')} />
                <TextField label="Facebook" kind="url" {...line('facebook')} />
                <TextField label="LinkedIn" kind="url" {...line('linkedin')} />
                {contact ? (
                  <dl>
                    <InfoRow label="Account no.">{fields.account_number}</InfoRow>
                  </dl>
                ) : (
                  <TextField label="Account no." aria-label="Account number" autoComplete="off" {...line('account_number')} />
                )}
                {contact && (
                  <dl>
                    <InfoRow label="Fax">{fields.fax}</InfoRow>
                  </dl>
                )}
              </FormSection>
            </div>
            {!showsDetails && (
              <Pill fills icon={<ChevronDown size={17} strokeWidth={2.6} aria-hidden="true" />} onClick={() => setShowsDetails(true)} className="md:hidden" data-testid="more-details">
                More details
              </Pill>
            )}
            <FormError>{formProblem}</FormError>
            {contact && (
              <Pill variant="danger" fills icon={<Trash2 size={17} strokeWidth={2.4} aria-hidden="true" />} onClick={() => void remove(contact)} data-testid="contact-delete">
                Delete contact
              </Pill>
            )}
          </div>
        </Columns>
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
