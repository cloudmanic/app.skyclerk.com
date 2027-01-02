//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { archiveContact, contactName, deleteContact, restoreContact } from '../../api/contacts'
import { accountKey, useRefresh } from '../../api/core'
import type { Contact } from '../../api/types'
import { useOverlay } from '../../design/overlays'
import { ApiError, errorMessage } from '../../lib/api'
import { plural } from '../../lib/text'

/** The most projects a refused archive names. Beyond that the client's own count is the true one. */
const MOST_NAMED = 20

/** What can be done to a contact as a whole. Each asks what it has to, and says whether it was done. */
export interface ClientActions {
  archive: (client: Contact) => Promise<boolean>
  restore: (client: Contact) => Promise<boolean>
  remove: (contact: Contact) => Promise<boolean>
}

/**
 * Joins words the way a sentence does: "a, b and c".
 */
function joinWords(words: string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '')
}

/**
 * Returns a count from the details of a refusal, or 0 when it is not there.
 */
function countOf(error: ApiError, name: string): number {
  const count = error.details[name]
  return typeof count === 'number' ? count : 0
}

/**
 * Says which projects keep a client from being archived. A refusal without them keeps the server's own sentence.
 */
export function activeProjectsMessage(error: ApiError, client: Contact): string {
  const projects = Array.isArray(error.details.projects) ? (error.details.projects as Array<{ name?: string }>) : []
  const names = projects.map((project) => project.name ?? '').filter(Boolean)
  if (names.length === 0) return error.message
  if (names.length <= 3) return `Archive ${joinWords(names)} first.`
  const count = names.length < MOST_NAMED ? names.length : Math.max(names.length, client.active_project_count ?? 0)
  return `Archive their ${count} active projects first.`
}

/**
 * Says what keeps a client from being deleted, or returns null when the error is about something else.
 */
export function inUseMessage(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  // The refusal for an entry in the ledger is older than the codes.
  if (error.status === 400 && !error.code && /in use/i.test(error.message)) return 'Entries in your ledger use this client.'
  if (error.code !== 'in_use') return null
  const [projects, entries, invoices] = ['projects', 'time_entries', 'invoices'].map((name) => countOf(error, name))
  const parts = [projects > 0 && plural(projects, 'project'), entries > 0 && plural(entries, 'time entry', 'time entries'), invoices > 0 && plural(invoices, 'invoice')].filter((part) => part !== false)
  return parts.length > 0 ? `They have ${joinWords(parts)}.` : error.message
}

/**
 * The ways to archive, restore and delete a contact, with their questions and their answers. The page of a client and
 * the form share them.
 */
export function useClientActions(): ClientActions {
  const overlay = useOverlay()
  const refresh = useRefresh()
  const cache = useQueryClient()

  return useMemo(() => {
    /** Loads what shows a client again. Archiving one changes which projects can be picked. */
    async function refreshClients() {
      await Promise.all([refresh('contacts'), refresh('projects')])
    }

    /** Archives a client and says so, or says what is in the way. */
    async function sendArchive(client: Contact): Promise<boolean> {
      const name = contactName(client)
      try {
        await overlay.busy('Archiving…', archiveContact(client.id))
      } catch (error) {
        if (error instanceof ApiError && error.code === 'active_projects') await overlay.message({ title: `${name} has active projects`, message: activeProjectsMessage(error, client) })
        else await overlay.message({ title: 'Oops!', message: errorMessage(error) })
        return false
      }
      await refreshClients()
      overlay.toast(`${name} has been archived.`)
      return true
    }

    /** Archives a client after asking. */
    async function archive(client: Contact): Promise<boolean> {
      const sure = await overlay.confirm({ title: `Archive ${contactName(client)}?`, message: 'They leave your lists. Their projects, hours and invoices stay.', confirm: 'Archive' })
      return sure && sendArchive(client)
    }

    /** Brings a client back. Nothing is lost by it, so it does not ask. */
    async function restore(client: Contact): Promise<boolean> {
      try {
        await overlay.busy('Restoring…', restoreContact(client.id))
      } catch (error) {
        await overlay.message({ title: 'Oops!', message: errorMessage(error) })
        return false
      }
      await refreshClients()
      overlay.toast(`Welcome back, ${contactName(client)}.`)
      return true
    }

    /** Explains why a client could not be deleted. One that is not archived can be archived from here. */
    async function explainClient(client: Contact, error: unknown): Promise<void> {
      const title = `${contactName(client)} stays`
      const reason = inUseMessage(error)
      if (!reason) return overlay.message({ title: 'Oops!', message: errorMessage(error) })
      if (client.archived_at) return overlay.message({ title, message: reason })
      // The server's own sentence already names the way out.
      const message = reason === errorMessage(error) ? reason : `${reason} You can archive them instead.`
      if (await overlay.confirm({ title, message, confirm: 'Archive' })) await sendArchive(client)
    }

    /** Explains why a plain contact could not be deleted. */
    async function explainContact(name: string, error: unknown) {
      const reason = errorMessage(error)
      await overlay.message({ title: /in use/i.test(reason) ? `${name} is in use` : 'Oops!', message: /in use/i.test(reason) ? `${reason} Move its entries to another contact first.` : reason })
    }

    /** Deletes a contact after asking. */
    async function remove(contact: Contact): Promise<boolean> {
      const name = contactName(contact) || 'this contact'
      const message = contact.is_client ? 'This client and the people under it will be gone for good.' : 'This contact will be gone for good.'
      const sure = await overlay.confirm({ title: `Delete ${name}?`, message, confirm: 'Delete', danger: true })
      if (!sure) return false
      try {
        await overlay.busy('Deleting…', deleteContact(contact.id))
      } catch (error) {
        if (contact.is_client) await explainClient(contact, error)
        else await explainContact(name, error)
        return false
      }
      // The contact is still on screen, so its own data is marked old without being asked for again.
      await Promise.all([
        refresh('contacts', 'list'),
        refresh('contacts', 'infinite'),
        ...['one', 'people'].map((part) => cache.invalidateQueries({ queryKey: accountKey('contacts', part, contact.id), refetchType: 'none' })),
      ])
      overlay.toast(`${name} has been deleted.`)
      return true
    }

    return { archive, restore, remove }
  }, [overlay, refresh, cache])
}
