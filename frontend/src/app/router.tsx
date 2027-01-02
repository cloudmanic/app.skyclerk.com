//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import type { ComponentType } from 'react'
import { generatePath, Navigate, Outlet, ScrollRestoration, useLocation, useParams, type RouteObject } from 'react-router'
import { LoadingState } from '../design/states'
import { AppShell, GuestOnly, RequireSignIn } from './AppShell'
import { Ping } from './Ping'
import { PublicArea } from './PublicArea'
import { RouteError } from './RouteError'

/**
 * Makes a route load its screen only when it is first shown, so the first download of the app stays small.
 */
function screen<Module>(load: () => Promise<Module>, pick: (module: Module) => ComponentType) {
  return async () => ({ Component: pick(await load()) })
}

/**
 * What sits around every screen: the server check-in, and the scroll position kept per page of history.
 */
function Root() {
  return (
    <>
      <Ping />
      <ScrollRestoration />
      <Outlet />
    </>
  )
}

/**
 * Sends an address the app used to have to the one that replaced it, and keeps its parts, such as an id, and what came
 * after the `?`. `query` is put in front of that, where the new screen needs it to show the same thing.
 */
function Moved({ to, query = '' }: { to: string; query?: string }) {
  const params = useParams()
  const { search } = useLocation()
  const all = [query, search.slice(1)].filter(Boolean).join('&')
  return <Navigate to={generatePath(to, params) + (all && `?${all}`)} replace />
}

/** What shows while the first screen downloads. */
export function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <LoadingState text="Loading…" />
    </div>
  )
}

/** Every address of the app. */
export const routes: RouteObject[] = [
  {
    Component: Root,
    ErrorBoundary: RouteError,
    HydrateFallback: Splash,
    children: [
      {
        Component: GuestOnly,
        children: [
          { path: 'login', lazy: screen(() => import('../features/auth/LoginScreen'), (m) => m.LoginScreen) },
          { path: 'forgot-password', lazy: screen(() => import('../features/auth/ForgotPasswordScreen'), (m) => m.ForgotPasswordScreen) },
        ],
      },
      { path: 'reset-password', lazy: screen(() => import('../features/auth/ResetPasswordScreen'), (m) => m.ResetPasswordScreen) },
      { path: 'register', lazy: screen(() => import('../features/auth/RegisterScreen'), (m) => m.RegisterScreen) },
      // Emails and bookmarks made before these addresses changed must still arrive.
      { path: 'forget-password', element: <Moved to="/forgot-password" /> },
      { path: 'register/index.html', element: <Moved to="/register" /> },
      // Only a pull request's sandbox shows the design parts. The setting is read here and not in `config`, so that the
      // build for production leaves the whole page out.
      ...(import.meta.env.VITE_PARTS_SHEET === 'true' ? [{ path: 'parts', lazy: screen(() => import('../features/parts/PartsScreen'), (m) => m.PartsScreen) }] : []),
      {
        Component: RequireSignIn,
        children: [
          { path: 'paywall', lazy: screen(() => import('../features/paywall/PaywallScreen'), (m) => m.PaywallScreen) },
          { path: 'paywall/plans', lazy: screen(() => import('../features/paywall/PlansScreen'), (m) => m.PlansScreen) },
          { path: 'paywall/payment', lazy: screen(() => import('../features/paywall/PaymentScreen'), (m) => m.PaymentScreen) },
          { path: 'paywall/success', lazy: screen(() => import('../features/paywall/SuccessScreen'), (m) => m.SuccessScreen) },
          {
            Component: AppShell,
            children: [
              { index: true, lazy: screen(() => import('../features/dashboard/DashboardScreen'), (m) => m.DashboardScreen) },
              { path: 'reports', lazy: screen(() => import('../features/dashboard/ReportsScreen'), (m) => m.ReportsScreen) },
              { path: 'reports/income-statement', lazy: screen(() => import('../features/dashboard/IncomeStatementScreen'), (m) => m.IncomeStatementScreen) },
              { path: 'activity', lazy: screen(() => import('../features/dashboard/ActivityScreen'), (m) => m.ActivityScreen) },
              { path: 'dashboard/graphs', element: <Moved to="/reports" /> },
              { path: 'dashboard/reports', element: <Moved to="/reports/income-statement" /> },
              {
                // The ledger draws its list and, beside or over it, the entry the address names.
                path: 'ledger',
                lazy: screen(() => import('../features/ledger/LedgerScreen'), (m) => m.LedgerScreen),
                children: [
                  { path: ':id', lazy: screen(() => import('../features/ledger/EntryScreen'), (m) => m.EntryScreen) },
                  { path: ':id/edit', lazy: screen(() => import('../features/ledger/EntryScreen'), (m) => m.EntryScreen) },
                ],
              },
              { path: 'time', lazy: screen(() => import('../features/time/TimeScreen'), (m) => m.TimeScreen) },
              { path: 'projects', lazy: screen(() => import('../features/projects/ProjectsScreen'), (m) => m.ProjectsScreen) },
              { path: 'projects/new', lazy: screen(() => import('../features/projects/ProjectEditorScreen'), (m) => m.ProjectEditorScreen) },
              { path: 'projects/:id/edit', lazy: screen(() => import('../features/projects/ProjectEditorScreen'), (m) => m.ProjectEditorScreen) },
              // A project has no page of its own yet, and its form shows everything there is to see.
              { path: 'projects/:id', element: <Moved to="/projects/:id/edit" /> },
              { path: 'invoices', lazy: screen(() => import('../features/invoices/InvoicesScreen'), (m) => m.InvoicesScreen) },
              {
                path: 'snapclerk',
                lazy: screen(() => import('../features/snapclerk/SnapClerkScreen'), (m) => m.SnapClerkScreen),
                children: [{ path: ':id', lazy: screen(() => import('../features/snapclerk/ReceiptScreen'), (m) => m.ReceiptScreen) }],
              },
              { path: 'more', lazy: screen(() => import('../features/more/MoreScreen'), (m) => m.MoreScreen) },
              { path: 'settings', element: <Moved to="/more" /> },
              { path: 'settings/profile', lazy: screen(() => import('../features/more/ProfileScreen'), (m) => m.ProfileScreen) },
              { path: 'settings/password', lazy: screen(() => import('../features/more/PasswordScreen'), (m) => m.PasswordScreen) },
              { path: 'settings/business', lazy: screen(() => import('../features/more/BusinessProfileScreen'), (m) => m.BusinessProfileScreen) },
              { path: 'settings/time', lazy: screen(() => import('../features/more/TimeSettingsScreen'), (m) => m.TimeSettingsScreen) },
              { path: 'settings/account', lazy: screen(() => import('../features/more/AccountSettingsScreen'), (m) => m.AccountSettingsScreen) },
              { path: 'settings/users', lazy: screen(() => import('../features/more/UsersScreen'), (m) => m.UsersScreen) },
              { path: 'settings/users/add', lazy: screen(() => import('../features/more/InviteUserScreen'), (m) => m.InviteUserScreen) },
              { path: 'settings/clients', lazy: screen(() => import('../features/more/ContactsScreen'), (m) => m.ContactsScreen) },
              // `/settings/clients/new` is this route too. A new client gets its own address while its form is still open,
              // and a route of its own would start the form again.
              { path: 'settings/clients/:id', lazy: screen(() => import('../features/more/ContactEditorScreen'), (m) => m.ContactEditorScreen) },
              { path: 'clients/:id', lazy: screen(() => import('../features/clients/ClientScreen'), (m) => m.ClientScreen) },
              { path: 'settings/contacts', element: <Moved to="/settings/clients" query="tab=everyone" /> },
              { path: 'settings/contacts/:id', element: <Moved to="/settings/clients/:id" /> },
              { path: 'settings/tasks', lazy: screen(() => import('../features/projects/TasksScreen'), (m) => m.TasksScreen) },
              { path: 'settings/categories-labels', lazy: screen(() => import('../features/more/CategoriesLabelsScreen'), (m) => m.CategoriesLabelsScreen) },
              { path: 'settings/billing', lazy: screen(() => import('../features/more/BillingScreen'), (m) => m.BillingScreen) },
              { path: 'support', lazy: screen(() => import('../features/more/SupportScreen'), (m) => m.SupportScreen) },
              { path: '*', element: <Navigate to="/" replace /> },
            ],
          },
        ],
      },
    ],
  },
  // Pages for the clients of a business, who have no account here.
  {
    Component: PublicArea,
    ErrorBoundary: RouteError,
    HydrateFallback: Splash,
    children: [{ path: 'i/:token', lazy: screen(() => import('../features/public-invoice/PublicInvoiceScreen'), (m) => m.PublicInvoiceScreen) }],
  },
]
