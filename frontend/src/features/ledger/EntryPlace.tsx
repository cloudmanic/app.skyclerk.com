//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { MapPin } from 'lucide-react'
import { SectionLabel } from '../../design/groups'

/**
 * Says whether an entry was saved with a place. The server stores zero for both when it was not.
 */
export function hasPlace(entry: { lat: number; lon: number }): boolean {
  const { lat, lon } = entry
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false
  return lat !== 0 || lon !== 0
}

/**
 * Returns the address of the map for a place, drawn inside the page or opened on its own.
 */
export function mapUrl(lat: number, lon: number, embed: boolean): string {
  const place = `${lat},${lon}`
  return embed ? `https://www.google.com/maps?q=${place}&z=15&output=embed` : `https://www.google.com/maps?q=${place}`
}

interface EntryPlaceProps {
  lat: number
  lon: number
}

/**
 * Where an entry was added, on a small map, with a link to the same place in a full map. The map loads
 * only when it is scrolled into view.
 */
export function EntryPlace({ lat, lon }: EntryPlaceProps) {
  if (!hasPlace({ lat, lon })) return null
  return (
    <section data-testid="entry-place">
      <SectionLabel
        trailing={
          <a href={mapUrl(lat, lon, false)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-pen hover:opacity-70" data-testid="open-in-maps">
            Open in Maps
          </a>
        }
      >
        <span className="inline-flex items-center gap-1.5">
          <MapPin size={18} strokeWidth={2.6} aria-hidden="true" />
          Added here
        </span>
      </SectionLabel>
      <iframe src={mapUrl(lat, lon, true)} title="Map of where this entry was added" loading="lazy" referrerPolicy="no-referrer" className="mt-2.5 block h-[220px] w-full border border-rule2/50 bg-sheet" />
    </section>
  )
}
