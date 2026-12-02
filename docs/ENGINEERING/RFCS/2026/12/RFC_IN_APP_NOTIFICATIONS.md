# RFC: In-App Notifications

**Status:** Approved by the owner (2026-12-02). PR 1 (what users see) is built; PR 2 (the admin section) is not. Plan for PR 1: [PLAN_IN_APP_NOTIFICATIONS_PR1](../../../PLANS/2026/12/PLAN_IN_APP_NOTIFICATIONS_PR1.md).
**Date:** 2026-12-02
**Owner:** Lincoln Santos (Vapulab)

**References:**

- [Tenancy](../../../ARCHITECTURE/TENANCY.md), [Data](../../../CONVENTIONS/DATA.md), [Logging](../../../CONVENTIONS/LOGGING.md), [Writing Style](../../../CONVENTIONS/WRITING_STYLE.md)
- The policy notice: `apps/server/src/routes/me.ts`, `apps/server/src/repos/PolicyNoticeRepository.ts`, `apps/web/src/components/PolicyNotice.tsx`. It is the closest thing in the app today: one global banner, one "Entendi" per person.
- The header: `apps/web/src/components/Layout.tsx`.

## Overview

A platform admin writes a notification in `/admin` and sends it to every user or to chosen accounts. Each user sees the unread count on the avatar, reads the list in a menu and on a page, and gets a popup on the next screen when the notification asks for one.

- **Who writes:** the platform admin (today, the owner), from a new "Notificações" section in `/admin`. Server code can also create a notification, for example a one-off data fix script.
- **Who reads:** every signed-in user of the app.
- **Why now:** the owner needs to tell 7 accounts that NotaFlow corrected the address of some of their customers before the NT 009 release 2 starts on 2026-12-07. The same tool then carries product updates and news about new features.

## Goals, Non-Goals, and Anti-Goals

**Goals**

1. Three uses, one tool: product updates, notices for specific customer accounts, and news about new features.
2. Two audiences: all users, or the members of one or more chosen accounts.
3. A user menu on the avatar. It shows the name, the e-mail, "Notificações" with the unread count, "Minha conta", and "Sair". The avatar shows a badge with the unread count.
4. A page `/app/notificacoes` with the list, newest first.
5. A popup: a notification with the popup option opens in a dialog on the next screen that the user opens, until the user clicks "Entendi".
6. Read state per person. When the owner of an account reads a notification, it stays unread for the other members.
7. The admin sees, for each notification, how many people can see it and how many read it.

**Non-goals (this RFC)**

- No e-mail and no push notification.
- No automatic notifications from app events (for example "the certificate expires soon"). The model allows them later.
- No notification to one user. The audience is all users or accounts.
- No edit after the admin sends a notification.

**Anti-goals**

- A notification of one account that a user of another account can see.
- HTML, Markdown, or a script in a notification. The body is plain text.
- A popup that comes back after "Entendi", or a new user who gets months of old product news as unread.
- A log line, audit detail, or error report with the body of a notification. A body can name customers.

## Decisions

| # | Decision | Made by |
| - | -------- | ------- |
| 1 | Approach A: a writing screen in `/admin`, not a VPS script only and not a third-party service. | Owner |
| 2 | Uses: product updates, notices for specific customer accounts, news about new features. | Owner |
| 3 | The avatar opens a menu with the notifications, the unread count, and "Sair". "Sair" leaves the header bar. | Owner |
| 4 | A popup on the next entry for the notifications that ask for it. | Owner |
| 5 | An account notification goes to every member of the account, owner and member. | Claude, accepted by the owner |
| 6 | Read state is per person. | Claude, accepted by the owner |
| 7 | A notification to all users shows only to users who existed when the admin sent it. An account notification shows to every current member, also to a member who joins later. | Claude, accepted by the owner |
| 8 | Title, plain text body with line breaks, one optional link. No HTML, no Markdown. | Claude, accepted by the owner |
| 9 | No edit after sending. The admin archives a wrong notification and sends a new one. Archive is a soft delete: the notification disappears for every user. | Claude, accepted by the owner |
| 10 | Opening `/app/notificacoes` marks every listed notification as read. The page still highlights the ones that were unread when it opened. | Claude |
| 11 | `/api/me` carries the unread count and the unread popup notifications, so the header and the popup need no second request. | Claude |
| 12 | Two PRs: what users see first, the admin section second. The script for the 7 accounts needs only the first. | Claude |
| 13 | The account picker of the admin form is new: a `q` filter on `GET /api/admin/accounts` and chips. | Claude |

## Approaches

| Approach | Trade-off | Result |
| -------- | --------- | ------ |
| A. Writing screen in `/admin`, tables in SQLite | The largest of the three: one admin screen and admin routes more. The owner sends notices with no VPS access. It reuses the admin area and the account search that exist. | Chosen |
| B. A script on the VPS, no screen | Faster to build. Every notice needs a person with SSH access to the server. The owner wants to send notices often. | Rejected |
| C. A third-party service (Knock, Novu, and similar) | A ready inbox. One more external system, a monthly cost, customer names leave NotaFlow, and a C4 diagram change. Too much for plain text notices. | Rejected |

## Design

### Data model

One migration adds three tables.

**`notifications`** (a business row: stamps and soft delete, like `customers`)

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | text, UUID | |
| `title` | text, not null | 1 to 120 characters |
| `body` | text, not null | 1 to 2,000 characters, plain text, line breaks kept |
| `link_url` | text, null | `https://` URL or an app path that starts with `/` |
| `link_label` | text, null | Up to 40 characters. Default in the UI: "Saiba mais" |
| `audience` | text enum `all` \| `accounts`, not null | |
| `popup` | integer boolean, not null, default false | |
| `created_at`, `updated_at`, `created_by`, `updated_by`, `deleted_at`, `deleted_by` | | From `stamps.ts`. `deleted_at` set means archived. The `<table>_no_delete` trigger applies. |

**`notification_accounts`** (append-only, like `policy_notice_views`)

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | integer, auto increment | |
| `notification_id` | text, not null, FK `notifications.id` | |
| `account_id` | text, not null, FK `accounts.id` | |
| | | Unique index on (`notification_id`, `account_id`) |

**`notification_reads`** (append-only)

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | integer, auto increment | |
| `notification_id` | text, not null, FK | |
| `user_id` | text, not null, FK `users.id` | |
| `read_at` | integer timestamp ms, not null | |
| | | Unique index on (`notification_id`, `user_id`). A second read does nothing. |

### Who sees a notification

A user sees notification N when all of these are true:

1. N is not archived (`deleted_at` is null).
2. One of:
   - `audience = 'all'` and `N.created_at >= user.created_at`.
   - `audience = 'accounts'`, and the user has an active membership (not deleted) in an account of `notification_accounts` for N, and that account is not deleted.

A suspended account still sees its notifications.

### Repository

`NotificationRepository` in `apps/server/src/repos/`.

- Reads for a person take the identity (user id), like `PolicyNoticeRepository`. A notification belongs to a person, not to one account context: an "all" notification has no account, and a user with two accounts gets one list. The visibility rule above does the account filter inside the query, from the memberships of the user. Add this case to [Tenancy](../../../ARCHITECTURE/TENANCY.md) as an explicit exception, with the reason.
- Writes and the admin list take an `AdminContext`.
- `create(actor, input)` takes `Actor` (admin or `null` for the system), so a script can create a notification.

Methods:

| Method | Does |
| ------ | ---- |
| `listFor(userId, { limit })` | Visible notifications, newest first, each with `read: boolean`. Limit 50. |
| `unreadCount(userId)` | Count of visible, unread notifications. |
| `unreadPopups(userId)` | Visible, unread notifications with `popup = true`, oldest first. |
| `markRead(userId, ids)` | Inserts reads for the ids that the user can see. Ignores other ids. |
| `create(actor, input)` | Inserts the notification and its accounts in one transaction. |
| `adminList(admin)` | All notifications, archived included, with the count of people who can see each one and the count of reads. |
| `archive(admin, id)` | `softDelete`. |

### API

User routes (signed in, any role):

| Route | Answer |
| ----- | ------ |
| `GET /api/me` | Adds `unreadNotifications: number` and `popupNotifications: Notification[]` |
| `GET /api/me/notifications` | `{ items: Notification[] }`, each item with `read` |
| `POST /api/me/notifications/read` | Body `{ ids: string[] }` (1 to 100 ids). Answers `{ unreadNotifications }` |

`Notification` is `{ id, title, body, link: { url, label } | null, popup, createdAt, read }`.

Admin routes (platform admin only, like the other `/api/admin` routes):

| Route | Does |
| ----- | ---- |
| `GET /api/admin/notifications` | `adminList` |
| `POST /api/admin/notifications` | Body `{ title, body, link?: { url, label? }, audience, accountIds?, popup }`. `accountIds` is required, 1 to 200 ids, when `audience = 'accounts'`, and refused when `audience = 'all'`. Every id must be an existing account that is not deleted. |
| `DELETE /api/admin/notifications/:id` | Archive. Answers 204. |

Validation errors use codes that `ERROR_TEXT` maps to Portuguese: `invalid_notification` (title, body, or link), `notification_accounts_required`, `unknown_account`.

The audit log records `admin.notification_create` with the notification id, the audience, and the account count, and `admin.notification_archive` with the id. Never the title or the body. Add `/api/admin/notifications/:id` to the route sweep (`routeSweep.test.ts`).

### Web

**User menu** (`UserMenu` component, replaces the avatar link and the "Sair" button in `Layout.tsx`)

```
[ ☾ ] [Ver o tour] [Reportar bug]   ( LS ●3 )
                                      ┌──────────────────────────┐
                                      │ Lincoln Santos           │
                                      │ lincoln@…                │
                                      │ 🔔 Notificações      (3) │
                                      │ 👤 Minha conta           │
                                      │ ↪ Sair                   │
                                      └──────────────────────────┘
```

- The avatar is a button with `aria-haspopup="menu"` and `aria-expanded`. Its label says the unread count, for example "Menu da conta, 3 notificações não lidas".
- The badge shows the count, and "9+" over 9. No badge at 0.
- The menu closes on Escape, on a click outside, and after a choice. Arrow keys move between items.
- "Notificações" goes to `/app/notificacoes`. "Minha conta" goes to the profile page. "Sair" keeps the current sign-out code.
- Use the `src/ui` components and theme tokens. No raw colors.

**Page `/app/notificacoes`** (route `notifications`, under the `/app` root that `APP_PATHS` already has)

- The list, newest first: title, date, body with `white-space: pre-line`, and the link.
- A link to an app path (`/app` or `/admin`) is a plain `<a>` that stays in the app. Every other link, also a site page such as `/guia`, opens in a new tab with `rel="noopener"`. A click on a link in the popup counts as read.
- On open, the page shows the list, then sends `POST /api/me/notifications/read` with the unread ids, and updates the count in the header. The items that were unread on open keep a "Nova" badge until the page closes.
- Empty state: "Nenhuma notificação por enquanto."

**Popup** (`NotificationPopup` component, in `Layout`, next to `PolicyNotice`)

- When `popupNotifications` is not empty, a `Modal` opens on the first screen. It shows each notification with its title, body, and link. Several notifications show in one dialog, oldest first.
- "Entendi" sends the read call for those ids, closes the dialog, and updates the count.
- Closing with Escape or the X also marks them as read. The anti-goal is a popup that comes back.
- The dismissal lives in a module-level set too, like `PolicyNotice`, so a later screen does not show it again before `/api/me` reloads.

**Admin section "Notificações"** in `AdminPage`

- A form: title, body (`Textarea`), link URL and label (optional), audience (radio: "Todos os usuários" or "Contas escolhidas"), account picker, "Mostrar como popup" checkbox.
- The account picker is new work. `AdminPage` has only a plain account `Select` today, and the server has a user search (`/api/admin/users?q=`), not an account search. Add `q` (name or CNPJ of an emitter) to `GET /api/admin/accounts`, and show the chosen accounts as removable chips.
- A preview of the notification as the user sees it, before "Enviar".
- "Enviar" asks for a confirmation that names the audience: "Enviar para todos os usuários?" or "Enviar para 7 contas?".
- The list: title, date, audience, "lida por X de Y", popup yes or no, archived or not, and an "Arquivar" button with a confirmation.

### Security and privacy

- The web renders title and body as React text. Never `dangerouslySetInnerHTML`.
- The server accepts `link_url` only as `https://...` or a path that starts with `/` and not `//`. No `javascript:` and no `http:`.
- No log line keeps a title or a body. The request log already leaves out bodies; check that `redact.ts` covers the new routes.
- Only a platform admin can create, list for admin, or archive.

### Tests

| Area | Cases |
| ---- | ----- |
| Repository | "all" seen by an older user, not by a newer user; account notification seen by the members of that account only; not seen after the membership is removed; not seen after archive; unread count and popups follow reads; `markRead` ignores ids the user cannot see; a second `markRead` does nothing. |
| User routes | Signed-out answers 401; `/api/me` has the count and popups; read marks only own reads. |
| Admin routes | Non-admin answers 403; validation of title, body, link, audience, and account ids; audit lines without title or body; archive. |
| Web | The menu shows the count and the items and signs out; the badge hides at 0; the page marks as read and keeps "Nova"; the popup shows several notifications and does not come back after "Entendi"; the admin form sends the right body and confirms the audience. |

### Rollout

Two PRs to `production`, in this order. No feature flag: with no notification in the table, users see only the new menu.

1. **PR 1, what users see:** the migration, `NotificationRepository` (with `create(null, ...)` for scripts), the user routes, the `/api/me` fields, the user menu, `/app/notificacoes`, and the popup.
2. **PR 2, the admin section:** the admin routes, the account search, the form with preview, and the list with read counts.

The fix of the 11 customer addresses does not depend on this RFC. Its script corrects each address from the Receita data and marks `address` as a manual field, so that the sync keeps it. The address fix must be in production before NT 009 release 2 starts (2026-12-07). The notice to the 7 accounts needs PR 1 only: a script creates one account notification per account, with popup on, and lists the corrected customers of that account with the old and the new municipality.

## Left to the builder

- The look of the menu, the badge, and the popup inside the Malphas tokens.
- The icons (bell, person, exit), from `src/ui/icons.tsx` or new ones in that file.
- The names of components and files, and the order of the migration columns.
- How the web refreshes `MeContext` after a read: a refetch of `/api/me`, or a local update of the count.
