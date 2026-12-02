# In-App Notifications, PR 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Users see notifications: the avatar menu with the unread count and "Sair", the page `/app/notificacoes`, and the popup. A server script creates notifications until the admin screen (PR 2) exists.

**Architecture:** Three new SQLite tables (`notifications`, `notification_accounts`, `notification_reads`) behind `NotificationRepository`, which takes the user id for reads (a notification belongs to a person, not to one account context). `/api/me` carries the unread count and the unread popups; two routes list and mark as read. The web replaces the avatar link and "Sair" with `UserMenu`, adds a page, and adds `NotificationPopup` to `Layout`.

**Tech Stack:** Fastify, Drizzle on better-sqlite3, React, Vitest (jsdom for components).

**Spec:** [RFC: In-App Notifications](../../../RFCS/2026/12/RFC_IN_APP_NOTIFICATIONS.md). PR 1 only: the admin routes, the account search, and the admin section are PR 2.

## Global Constraints

- No TypeScript non-null assertion (`value!`).
- Comments: one line, only the non-obvious why.
- UI text in Brazilian Portuguese; code, comments, and docs in English (Simplified Technical English, no em dash).
- Web: only `src/ui` components and theme tokens, no raw colors. Links are plain `<a href={routeHref(...)}>`.
- Never delete a business row: `softDelete`, and reads use `notDeleted`. `notifications` is a business table; `notification_accounts` and `notification_reads` are append-only.
- No log line, audit detail, or error report keeps a notification title or body.
- Title 1 to 120 characters; body 1 to 2,000; link label up to 40; link URL `https://...` or a path that starts with `/` and not `//`.
- An "all" notification shows only to users with `users.created_at <= notifications.created_at`. An account notification shows to every current member, also members who joined later.
- Page list limit 50, newest first. Popups oldest first. `POST /api/me/notifications/read` takes 1 to 100 ids.
- Badge text: the count, "9+" over 9, no badge at 0.

## Review Focus

1. A user in two accounts that both get the same notification: the list shows it once and the count counts it once.
2. A member removed from the account (membership soft-deleted) or a deleted account: the account notification disappears for that user.
3. `markRead` with the id of a notification that the user cannot see: no read row, no error, other users unchanged.
4. After "Entendi", a new screen with the same stale `/api/me` data must not open the popup again.
5. A body with line breaks and a 2,000-character body: line breaks show, nothing overflows the dialog or the page.

Each line has its test in the owning task.

---

### Task 1: Tables and migration

**Files:**
- Modify: `apps/server/src/db/schema.ts` (add three tables after `policyNoticeViews`)
- Modify: `apps/server/src/db/businessTables.ts` (`notifications` in `BUSINESS_TABLES`; `notification_accounts`, `notification_reads` in `OTHER_TABLES`)
- Create: `apps/server/drizzle/0031_notifications.sql` (generated: `pnpm --filter @notaflow/server exec drizzle-kit generate --name notifications`), then append the trigger:

```sql
--> statement-breakpoint
CREATE TRIGGER `notifications_no_delete` BEFORE DELETE ON `notifications`
BEGIN SELECT RAISE(ABORT, 'soft delete only'); END;
```

**Interfaces:**
- Produces: `notifications` (`id`, `title`, `body`, `linkUrl`, `linkLabel`, `audience: 'all' | 'accounts'`, `popup: boolean`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, `deletedAt`, `deletedBy`), `notificationAccounts` (`id` autoincrement, `notificationId`, `accountId`, unique on the pair), `notificationReads` (`id` autoincrement, `notificationId`, `userId`, `readAt`, unique on the pair). Column helpers as in `customers` (`id()`, `createdAt()`, `changedAt()`, `authors()`, `removal()`).

- [ ] **Step 1:** Add the tables, generate the migration, append the trigger.
- [ ] **Step 2:** Run `pnpm vitest run apps/server/src/db`. Expected: PASS. `migrations.test.ts` already fails for a business table without its trigger and for a table missing from both lists.
- [ ] **Step 3:** Commit `feat(notifications): add the notification tables`.

### Task 2: `NotificationRepository`

**Files:**
- Create: `apps/server/src/repos/NotificationRepository.ts`
- Create: `apps/server/src/notifications/notificationInput.ts`
- Test: `apps/server/src/repos/NotificationRepository.test.ts`, `apps/server/src/notifications/notificationInput.test.ts`

**Interfaces:**
- Consumes: Task 1 tables; `Actor`, `created`, `notDeleted` from `db/stamps.ts`.
- Produces:
  - `type NotificationInput = { title: string; body: string; link?: { url: string; label?: string }; audience: 'all' | 'accounts'; accountIds?: string[]; popup: boolean }`
  - `validateNotificationInput(input: NotificationInput): NotificationInput` in `notificationInput.ts`: trims title and body, throws `RangeError` on a rule of Global Constraints, on `accountIds` empty or over 200 for `accounts`, or on `accountIds` present for `all`.
  - `type NotificationView = { id: string; title: string; body: string; link: { url: string; label: string | null } | null; popup: boolean; createdAt: string; read: boolean }` (`createdAt` ISO).
  - `class NotificationRepository(db: Database)` with `listFor(userId: string, limit = 50): NotificationView[]`, `unreadCount(userId: string): number`, `unreadPopups(userId: string): NotificationView[]`, `markRead(userId: string, ids: string[], now = new Date()): number` (rows inserted), `create(actor: Actor, input: NotificationInput): string` (validates, checks every account id exists and is not deleted, else throws `RangeError('unknown_account')`, inserts in one transaction, returns the id).

The visibility rule lives in one private SQL condition that all reads share. Use `EXISTS` on memberships, so a user in two target accounts gets one row.

- [ ] **Step 1: Write the failing tests** (in-memory database with `openDatabase(':memory:')`, `seedUser`, `seedTenant` from `apps/server/test/fixtures.ts`; set `users.created_at` and `notifications.created_at` with explicit dates where the test needs order):
  - `an "all" notification shows to a user created before it, not to a user created after it`
  - `an account notification shows to every member of that account only, also to a member who joins later`
  - `a user in two target accounts sees the notification once and counts it once` (Review Focus 1)
  - `a removed membership or a deleted account hides the account notification` (Review Focus 2)
  - `an archived notification shows to nobody` (set `deleted_at` directly)
  - `unreadCount and unreadPopups drop after markRead; markRead twice inserts once`
  - `markRead ignores the id of a notification the user cannot see` (Review Focus 3: returns 0, no row)
  - `listFor is newest first and caps at the limit; unreadPopups is oldest first and only popup ones`
  - `create refuses an unknown or deleted account id with RangeError unknown_account`
  - `validateNotificationInput` table test: title `''` and 121 characters, body 2,001 characters, label 41 characters, URLs `http://x`, `javascript:alert(1)`, `//evil.com`, `ftp://x` refused; `https://notaflow.vapulab.com/guia` and `/app/notificacoes` accepted; `all` with `accountIds` refused; `accounts` with `[]` refused.
- [ ] **Step 2:** Run `pnpm vitest run apps/server/src/repos/NotificationRepository.test.ts apps/server/src/notifications`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the two files.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(notifications): add the repository and the input rules`.

### Task 3: User routes and `/api/me`

**Files:**
- Modify: `apps/server/src/routes/me.ts` (add `unreadNotifications` and `popupNotifications` to `GET /api/me`)
- Create: `apps/server/src/routes/notifications.ts` (`notificationRoutes(app: FastifyInstance, db: Database): void`)
- Modify: `apps/server/src/app.ts` (register next to `meRoutes`, line ~315)
- Modify: `docs/ENGINEERING/ARCHITECTURE/TENANCY.md` (the notification exception and its reason, from the RFC "Repository" section)
- Modify: `apps/server/AGENTS.md` (one Quick Reference line: tables, repository, routes, the script of Task 7)
- Test: `apps/server/src/routes/notifications.test.ts`

**Interfaces:**
- Consumes: Task 2 `NotificationRepository`, `NotificationView`; `identityOf` from `auth/guards.ts`.
- Produces:
  - `GET /api/me` adds `unreadNotifications: number`, `popupNotifications: NotificationView[]`.
  - `GET /api/me/notifications` answers `{ items: NotificationView[] }`.
  - `POST /api/me/notifications/read` body `{ ids: string[] }` (JSON schema: array of strings, `minItems: 1`, `maxItems: 100`), answers `{ unreadNotifications: number }`.

- [ ] **Step 1: Write the failing tests** with `createTestApp()` and `t.as(email)`; create notifications with `new NotificationRepository(t.db).create(null, ...)`:
  - `signed out, both routes answer 401`
  - `/api/me carries the unread count and the unread popups`
  - `the list has read flags, and read answers the new count`
  - `read with 0 or 101 ids answers 400`
  - `a member of account A does not see, and cannot mark, a notification of account B`
  - `no log line holds the title or the body` (create with a unique marker string, call both routes with a log stream as in the existing log tests, expect the marker absent)
- [ ] **Step 2:** Run `pnpm vitest run apps/server/src/routes/notifications.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the routes, the `/api/me` fields, the registration, and the two doc edits.
- [ ] **Step 4:** Run the test file, then `pnpm vitest run apps/server/src/routes`. Expected: PASS, the route sweep included.
- [ ] **Step 5:** Commit `feat(notifications): serve the notifications of the signed-in user`.

### Task 4: User menu

**Files:**
- Create: `apps/web/src/components/UserMenu.tsx`
- Modify: `apps/web/src/components/Layout.tsx` (replace the avatar link and the "Sair" button with `<UserMenu />`; keep "Reportar bug" and the theme toggle)
- Modify: `apps/web/src/api.ts` (`Me` gets `unreadNotifications?: number` and `popupNotifications?: NotificationView[]`; export `NotificationView` with the Task 2 shape)
- Modify: `apps/web/src/ui/icons.tsx` (add `BellIcon`, `UserIcon`, `LogoutIcon` in the style of the icons in that file)
- Test: `apps/web/src/components/UserMenu.test.tsx`

**Interfaces:**
- Consumes: `useMe`, `routeHref({ name: 'profile' })`, `routeHref({ name: 'notifications' })` (Task 5 adds the route; add it in this task if Task 5 is not done), `signOut`, `resetAnalytics`, `navigate`, `Avatar`, `initialsOf`, `Badge`.
- Produces: `UserMenu(): JSX.Element | null` (null without `me`). Its button label is `Menu da conta` with `, N notificações não lidas` when N > 0.

- [ ] **Step 1: Write the failing tests** with `renderWithMe` and `meFor` from `apps/web/src/test/`:
  - `the avatar shows a badge with the unread count, "9+" over 9, and none at 0`
  - `the button label says the unread count`
  - `opening the menu shows the name, the e-mail, Notificações with the count, Minha conta, and Sair`
  - `Escape and a click outside close the menu; arrow keys move between the items`
  - `Sair signs out and goes to /entrar` (stub `signOut` as the current Layout test does)
- [ ] **Step 2:** Run `pnpm vitest run apps/web/src/components/UserMenu.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement. The button has `aria-haspopup="menu"` and `aria-expanded`; the list has `role="menu"` and items `role="menuitem"`.
- [ ] **Step 4:** Run the test file and `pnpm vitest run apps/web/src/components`. Expected: PASS (fix the existing Layout tests that look for the old "Sair" button).
- [ ] **Step 5:** Commit `feat(web): put the account, notifications, and sign-out in an avatar menu`.

### Task 5: Page `/app/notificacoes`

**Files:**
- Modify: `apps/web/src/router.ts` (route `{ name: 'notifications' }`: parse `/app/notificacoes` next to the `conta` case, line ~50; `routeHref` returns `/app/notificacoes`)
- Modify: `apps/web/src/App.tsx` (case `notifications` renders `NotificationsPage`)
- Create: `apps/web/src/pages/NotificationsPage.tsx`
- Create: `apps/web/src/components/NotificationBody.tsx` (title, date, body with `whitespace-pre-line` and `break-words`, link; shared with Task 6)
- Test: `apps/web/src/pages/NotificationsPage.test.tsx`, `apps/web/src/router.test.ts` (add the parse and href cases)

**Interfaces:**
- Consumes: `GET /api/me/notifications`, `POST /api/me/notifications/read`, `usePatchMe`, `Layout`.
- Produces: `NotificationBody(props: { notification: NotificationView; fresh?: boolean }): JSX.Element`. An external link opens with `target="_blank" rel="noopener"` and the label or "Saiba mais"; an app path is a plain `<a href>`.

- [ ] **Step 1: Write the failing tests** with `stubApi`:
  - `/app/notificacoes parses to notifications and routeHref gives it back`
  - `the page lists newest first and marks the unread ones as read once, then patches unreadNotifications`
  - `items that were unread on open keep the Nova badge`
  - `empty list shows "Nenhuma notificação por enquanto."`
  - `a body with line breaks keeps them, and a 2,000-character body wraps` (Review Focus 5: class `whitespace-pre-line` and `break-words` present)
  - `the link renders as text, never as HTML` (a body with `<b>x</b>` shows the literal text)
- [ ] **Step 2:** Run `pnpm vitest run apps/web/src/pages/NotificationsPage.test.tsx apps/web/src/router.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): add the notifications page`.

### Task 6: Popup

**Files:**
- Create: `apps/web/src/components/NotificationPopup.tsx`
- Modify: `apps/web/src/components/Layout.tsx` (render `<NotificationPopup />` next to `<PolicyNotice />`)
- Test: `apps/web/src/components/NotificationPopup.test.tsx`

**Interfaces:**
- Consumes: `me.popupNotifications`, `Modal`, `NotificationBody` (Task 5), `POST /api/me/notifications/read`, `usePatchMe`.
- Produces: `NotificationPopup(): JSX.Element | null`.

The dialog title is the notification title for one notification, and "Avisos" for more than one. Dismissed ids go into a module-level `Set`, like `PolicyNotice`.

- [ ] **Step 1: Write the failing tests:**
  - `no popup notification, nothing renders`
  - `two popup notifications show in one dialog, oldest first, under the title Avisos`
  - `Entendi marks both as read, closes, and patches the count and popupNotifications`
  - `closing with the X or Escape also marks them as read`
  - `after Entendi, a new render with the same stale me does not open it again` (Review Focus 4)
- [ ] **Step 2:** Run `pnpm vitest run apps/web/src/components/NotificationPopup.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): show popup notifications once`.

### Task 7: Script to send a notification

**Files:**
- Create: `apps/server/src/notify.ts` (CLI in the style of `apps/server/src/policyNotice.ts`)
- Test: `apps/server/src/notify.test.ts`

**Interfaces:**
- Consumes: `NotificationRepository.create(null, input)`, `AuditLog`.
- Produces: `sendNotifications(db: Database, inputs: NotificationInput[]): string[]` (all or nothing, in one transaction; returns the ids). The CLI reads a JSON file with `NotificationInput[]` from `process.argv[2]`, prints `Created N notifications`, and writes one audit row per notification: `userEmail: 'system'`, `action: 'notification.create'`, `entity: <id>`, `detail: '<audience>, <account count> accounts'`. Usage line: `docker exec -i notaflow-app-1 node --import tsx apps/server/src/notify.ts /tmp/notices.json`.

- [ ] **Step 1: Write the failing tests:** `creates every notification and one audit row each, without title or body in the detail`; `one invalid input creates nothing`.
- [ ] **Step 2:** Run `pnpm vitest run apps/server/src/notify.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(notifications): add a script that sends notifications`.

### Task 8: Whole check and PR

- [ ] **Step 1:** Run `pnpm typecheck`, `pnpm lint`, `pnpm test`. Expected: PASS (the local `crossVerify` Python failure is known and unrelated).
- [ ] **Step 2:** Run the app locally (fake Sefin, a fresh database) and check in a browser: badge, menu, page, popup, with notifications made by `notify.ts`.
- [ ] **Step 3:** Push the branch and open the PR to `production` (English, no AI attribution). Read the PR number from `gh pr create`.
