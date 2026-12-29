//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Clock, Minus, Plus, SquareUser } from 'lucide-react'
import { Link } from 'react-router'
import type { Activity } from '../../api/types'
import { Avatar, MoneyText, PenWord } from '../../design/marks'
import { ReceiptThumb, ROW_PRESS } from '../../design/rows'
import { useMoney } from '../../lib/money'
import { activityDate, activitySentence, activityWhen, readActivity, type ActivityFront } from './activityText'

const ICONS = { plus: Plus, minus: Minus, person: SquareUser, clock: Clock }

interface ActivityRowProps {
  activity: Activity
  /**
   * Shows only the time of day, for a list under a heading per day. Left out, older lines say their day,
   * which suits a short list of the latest lines or the history of one entry.
   */
  timeOnly?: boolean
}

/**
 * The picture at the front of a row: the contact's sticker, a receipt, or a small sign for anything else.
 */
function Front({ front, avatarUrl }: { front: ActivityFront; avatarUrl?: string }) {
  if (front.type === 'contact') return <Avatar name={front.name} url={avatarUrl} />
  if (front.type === 'receipt') return <ReceiptThumb mode={front.rejected ? 'unreadable' : 'plain'} />
  const Icon = ICONS[front.icon]
  return (
    <span aria-hidden="true" className="m-0.5 flex size-[34px] shrink-0 items-center justify-center rounded-[9px] border border-rule2/50 bg-sheet text-ink2">
      <Icon size={16} strokeWidth={2.4} />
    </span>
  )
}

/**
 * One line of the log: who it is about, what was done and by whom, and at the end the amount over the kind
 * written in pen. A line that leads somewhere is a link. Every word is drawn as plain text built from the
 * line's own fields, so a name can never run as markup.
 */
export function ActivityRow({ activity, timeOnly = false }: ActivityRowProps) {
  const money = useMoney()
  const line = readActivity(activity)
  const when = activityWhen(activity, !timeOnly)
  const sentence = activitySentence(activity, (amount) => money(amount, { sign: 'none' }))

  const body = (
    <span className="flex min-h-[60px] items-center gap-[11px] py-2.5" data-testid={`activity-${activity.id}`}>
      {/* Screen readers get the whole sentence; the row itself is laid out for the eye. */}
      <span className="sr-only">{`${line.stamp}. ${sentence}${when ? ` ${when}.` : ''}`}</span>
      <Front front={line.front} avatarUrl={activity.ledger?.contact?.avatar_url} />
      <span aria-hidden="true" className="min-w-0 flex-1">
        <span className="t-body-strong line-clamp-2 text-ink">{line.title}</span>
        <span className="t-meta mt-[3px] line-clamp-2 text-ink2">
          {/* The dot stays with the words before it, so a narrow row breaks in front of the time. */}
          {line.detail && `${line.detail}\u00a0· `}
          <time dateTime={activity.created_at} title={activityDate(activity)} className="whitespace-nowrap">
            {when}
          </time>
        </span>
      </span>
      <span aria-hidden="true" className="flex shrink-0 flex-col items-end gap-[3px]">
        {line.amount !== null &&
          (line.deleted ? <MoneyText amount={line.amount} tone="inherit" className="text-ink2 line-through" /> : <MoneyText amount={line.amount} />)}
        <PenWord tone={line.tone}>{line.stamp}</PenWord>
      </span>
    </span>
  )

  if (!line.to) return <div>{body}</div>
  return (
    <Link to={line.to} className={ROW_PRESS}>
      {body}
    </Link>
  )
}
