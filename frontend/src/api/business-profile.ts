//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { track } from '../lib/analytics'
import { api, ApiError } from '../lib/api'
import { getSession } from '../lib/session'
import { accountKey } from './core'
import { useAccountQuery, type ReadOptions } from './query'

/** The biggest logo the server takes: 5 MB. */
export const MAX_LOGO_BYTES = 5 * 1024 * 1024

/** The kinds of picture a logo can be. */
const LOGO_TYPES = ['image/png', 'image/jpeg']

/** The same kinds, written for the `accept` of a file input. */
export const LOGO_ACCEPT = LOGO_TYPES.join(',')

/** The part of the profile that the form changes. */
export interface BusinessProfileInput {
  name: string
  address_line1: string
  address_line2: string
  city: string
  state: string
  zip: string
  country: string
  phone: string
  email: string
  website: string
  tax_id: string
  /** The name of a place, such as "America/Denver". */
  time_zone: string
  week_start: 'monday' | 'sunday'
}

/** The logo as it was uploaded. */
export interface BusinessLogo {
  file_id: number
  name: string
  type: string
  size: number
  /** A link that works for five minutes. */
  url: string
}

/** What prints on the invoices of a business, and how it counts its days. */
export interface BusinessProfile extends BusinessProfileInput {
  logo: BusinessLogo | null
  /** False until somebody, or a browser, set the time zone. The server then names a stand-in. */
  time_zone_is_set: boolean
  currency: string
  updated_at: string
}

/** The time zone each business took from this browser since the app was opened, by the id of the business. */
const takenFromBrowser = new Map<number | null, string>()

/**
 * Gets the profile of the open business, with a fresh link to its logo.
 */
export function getBusinessProfile(): Promise<BusinessProfile> {
  return api.get<BusinessProfile>('/business-profile')
}

/**
 * The profile of the open business.
 */
export function useBusinessProfile(options?: ReadOptions) {
  return useAccountQuery(['business-profile'], getBusinessProfile, options)
}

/**
 * Returns a function that waits for a change to the profile and then shows its reply everywhere. Every change
 * answers with the whole profile, so nothing has to be loaded again.
 */
export function useKeepBusinessProfile(): (change: Promise<BusinessProfile>) => Promise<BusinessProfile> {
  const client = useQueryClient()
  return useCallback(
    async (change) => {
      // Another business can be open by the time the reply is in, so the place to keep it is settled now.
      const key = accountKey('business-profile')
      const saved = await change
      // A load that began before the change would bring the old profile back.
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, saved)
      return saved
    },
    [client],
  )
}

/**
 * Saves the form and returns the profile as stored. Every field is sent, because the server blanks one that
 * is missing.
 */
export async function saveBusinessProfile(input: BusinessProfileInput): Promise<BusinessProfile> {
  const saved = await api.put<BusinessProfile>('/business-profile', input)
  takenFromBrowser.delete(getSession().accountId)
  track('business-profile-update')
  return saved
}

/**
 * Says why a picture cannot be the logo, or nothing when it can. The server looks inside the file. This only
 * saves sending one that it will refuse.
 */
function logoProblem(file: File): string | null {
  if (file.type && !LOGO_TYPES.includes(file.type.toLowerCase())) return 'Choose a PNG or JPEG.'
  if (file.size > MAX_LOGO_BYTES) return 'A logo can be up to 5 MB.'
  return null
}

/**
 * Uploads a picture as the logo and returns the profile with it. A refusal has its reason under the `file`
 * field, also when nothing was sent.
 */
export async function uploadLogo(file: File): Promise<BusinessProfile> {
  const problem = logoProblem(file)
  if (problem) throw new ApiError(400, problem, { file: problem })
  const form = new FormData()
  form.append('file', file)
  const saved = await api.post<BusinessProfile>('/business-profile/logo', form)
  track('business-logo-upload')
  return saved
}

/**
 * Takes the logo off the profile.
 */
export async function removeLogo(): Promise<BusinessProfile> {
  const saved = await api.delete<BusinessProfile>('/business-profile/logo')
  track('business-logo-delete')
  return saved
}

/**
 * Gives a business without a time zone the one of this browser. The server keeps a zone that is set already,
 * and the reply tells which one it is.
 */
export async function setFirstTimeZone(zone: string): Promise<BusinessProfile> {
  const { accountId } = getSession()
  const saved = await api.post<BusinessProfile>('/business-profile/time-zone', { time_zone: zone })
  if (saved.time_zone === zone) takenFromBrowser.set(accountId, zone)
  return saved
}

/**
 * Says whether the open business got this time zone from the browser and nobody has saved it since. The
 * screen then asks the person to check it.
 */
export function isZoneFromBrowser(zone: string): boolean {
  return takenFromBrowser.get(getSession().accountId) === zone
}
