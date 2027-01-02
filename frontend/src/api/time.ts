//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { track } from '../lib/analytics'
import { api } from '../lib/api'
import type { DurationFormat } from '../lib/duration'
import { accountKey } from './core'
import { useAccountQuery, type ReadOptions } from './query'

/** How a business rounds each entry for everything about money. */
export type RoundingMode = 'none' | 'nearest' | 'up'

/** The steps that time can be rounded to, in minutes. */
export type RoundingMinutes = 6 | 15 | 30

/** What a person can choose about the time of a business. */
export interface TimeSettingsInput {
  time_format: DurationFormat
  rounding_mode: RoundingMode
  /** Kept while the rounding is off. */
  rounding_minutes: RoundingMinutes
  long_timer_enabled: boolean
  /** From 1 to 23. Kept while the warning is off. */
  long_timer_hours: number
}

/** How a business shows its time, rounds it and watches for a forgotten timer. */
export interface TimeSettings extends TimeSettingsInput {
  timer_mode: 'duration' | 'start_end'
  /** The last day that is closed, or blank when none is. */
  lock_date: string
  /** Null while nobody has saved them. They are the defaults then. */
  updated_at: string | null
}

/** The settings after a save, with what the save did to the time that was there. */
export interface SavedTimeSettings extends TimeSettings {
  /** How many unbilled entries count for another time now. */
  rounded_entries: number
}

/**
 * Gets the time settings of the open business. Every role may read them.
 */
export function getTimeSettings(): Promise<TimeSettings> {
  return api.get<TimeSettings>('/time-settings')
}

/**
 * The time settings of the open business. What belongs to time has a key that starts with `time`, so that
 * `refresh('time')` loads all of it again.
 */
export function useTimeSettings(options?: ReadOptions) {
  return useAccountQuery(['time', 'settings'], getTimeSettings, options)
}

/**
 * How the business writes hours, such as "1:30" or "1.50". Without settings it is the way of a business that never
 * chose, so that hours can always be shown. `isPending` is for a screen that waits, so that its hours do not change
 * under the eyes of the reader.
 */
export function useTimeFormat(): { format: DurationFormat; isPending: boolean } {
  const { data, isPending } = useTimeSettings()
  return { format: data?.time_format ?? 'hhmm', isPending }
}

/**
 * Saves the time settings. All five are always sent, because the server refuses a body that lacks one.
 */
export async function saveTimeSettings({ time_format, rounding_mode, rounding_minutes, long_timer_enabled, long_timer_hours }: TimeSettingsInput): Promise<SavedTimeSettings> {
  const saved = await api.put<SavedTimeSettings>('/time-settings', { time_format, rounding_mode, rounding_minutes, long_timer_enabled, long_timer_hours })
  track('time-settings-update')
  return saved
}

/**
 * Returns a function that waits for a save and shows its reply everywhere at once. Then it marks everything else of the
 * business as old: another rounding changes entries, totals, and the amounts of projects and clients.
 */
export function useKeepTimeSettings(): (save: Promise<SavedTimeSettings>) => Promise<SavedTimeSettings> {
  const client = useQueryClient()
  return useCallback(
    async (save) => {
      // Another business can be open by the time the reply is in, so the places to change are settled now.
      const [business, settings] = [accountKey(), accountKey('time', 'settings')]
      const saved = await save
      // A load that began before the save would bring the old settings back.
      await client.cancelQueries({ queryKey: settings })
      const { rounded_entries: _count, ...stored } = saved
      client.setQueryData<TimeSettings>(settings, stored)
      void client.invalidateQueries({ queryKey: business })
      return saved
    },
    [client],
  )
}
