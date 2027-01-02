//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ClientPerson, Contact } from '../../api/types'
import { at, makeContact } from '../more/testData'

/** The endpoints of the test client. */
export const CLIENT = `GET ${at('/contacts/12')}`
export const PEOPLE = `GET ${at('/contacts/12/people')}`

/** A client as the server sends one, with a person, an address and its figures. */
export const ACME: Contact = makeContact({
  id: 12,
  name: 'Acme Studio',
  display_name: 'Acme Studio',
  first_name: 'Ana',
  last_name: 'Ruiz',
  email: 'ana@example.com',
  phone: '503 555 0142',
  address: '22 Mill Road',
  address2: 'Suite 4',
  city: 'Portland',
  state: 'OR',
  zip: '97201',
  country: 'United States',
  is_client: true,
  archived_at: null,
  active_project_count: 3,
  unbilled_cents: 580750,
  outstanding_cents: 389011,
  late_cents: 0,
})

/** Somebody at the test client who gets the invoices. */
export const LEO: ClientPerson = { id: 7, contact_id: 12, first_name: 'Leo', last_name: 'Park', email: 'leo@example.com', title: 'Accounts', phone: '555-0100', invoice_to: true }

/** Somebody at the test client who does not. */
export const MAY: ClientPerson = { id: 8, contact_id: 12, first_name: 'May', last_name: 'Lin', email: '', title: '', phone: '', invoice_to: false }
