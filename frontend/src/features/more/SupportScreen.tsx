//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { AtSign, BookOpen, FileText, Hand, Mail, Newspaper, Receipt, ThumbsUp } from 'lucide-react'
import { useAccount } from '../../api/core'
import { pillClass } from '../../design/buttons'
import { NoteField } from '../../design/fields'
import { Columns, FormSection, RowGroup } from '../../design/groups'
import { Screen } from '../../design/screen'
import { config } from '../../lib/config'
import { LINKS } from './MoreScreen'
import { LinkRow } from './parts'

const ICON = { size: 20, strokeWidth: 2.3, 'aria-hidden': true } as const

/**
 * Builds the link that opens the person's own mail program with a message to support. The subject names
 * the account, so support can find it without asking.
 */
export function supportMailto(accountName: string | undefined, message: string): string {
  const subject = accountName ? `Help with Skyclerk (${accountName})` : 'Help with Skyclerk'
  const body = message.trim()
  return `mailto:${config.supportEmail}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ''}`
}

/**
 * The ways to get help: write to support from the person's own mail program, or read the help site and the terms.
 */
export function SupportScreen() {
  const { account } = useAccount()
  const [message, setMessage] = useState('')
  const mailto = supportMailto(account?.name, message)
  return (
    <Screen
      title="Help & support"
      headline="What can we help with?"
      width="wide"
      back="/more"
      bottom={
        <a href={mailto} className={pillClass({ variant: 'main', size: 'big' })} data-testid="support-email">
          <Mail size={19} strokeWidth={2.5} aria-hidden="true" />
          Email support
        </a>
      }
    >
      <Columns>
        <FormSection title="Write to us" hint={`Your message opens in your mail program, addressed to ${config.supportEmail}. A person reads it and writes back, usually within a day.`}>
          <NoteField label="Message" value={message} onChange={setMessage} placeholder="What happened, and what did you expect?" />
        </FormSection>
        <RowGroup title="Other ways">
          <LinkRow title="Help center" subtitle="Guides and answers" icon={<BookOpen {...ICON} />} href={LINKS.help} />
          <LinkRow title={config.supportEmail} subtitle="Write from any mail program" icon={<AtSign {...ICON} />} href={supportMailto(account?.name, '')} testId="support-address" />
          <LinkRow title="Terms of service" icon={<FileText {...ICON} />} href={LINKS.terms} />
          <LinkRow title="Privacy policy" icon={<Hand {...ICON} />} href={LINKS.privacy} />
          <LinkRow title="Refund policy" icon={<Receipt {...ICON} />} href={LINKS.refunds} />
          <LinkRow title="Blog" icon={<Newspaper {...ICON} />} href={LINKS.blog} />
          <LinkRow title="Twitter" icon={<AtSign {...ICON} />} href={LINKS.twitter} />
          <LinkRow title="Facebook" icon={<ThumbsUp {...ICON} />} href={LINKS.facebook} />
        </RowGroup>
      </Columns>
    </Screen>
  )
}
