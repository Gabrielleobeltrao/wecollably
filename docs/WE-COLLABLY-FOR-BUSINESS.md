# WeCollably for Business

## Product outline

The Business experience is a separate workspace inside the existing application. It uses the existing Better Auth session and WeCollably email domain, but its navigation, team membership, mailbox data, and inbox records are scoped to a `BusinessWorkspace`. Creator conversations remain in the Creator inbox.

Public entry points:

- `/for-business` — Business landing page linked from the Creator landing page.
- `/business/register` — business owner signup or invitation acceptance.
- `/business/login` — sign in to a Business workspace.

Protected workspace pages:

- `/business/home` — business workspace overview.
- `/business/inbox` — workspace mailbox selector, folders, search, conversation list, reader, compose and reply.
- `/business/creators` — creator directory with profile cards, filters and configurable highlights.
- `/business/profile` — company profile and team/address settings.

## Data model

- `BusinessWorkspace`: name, slug, description, category, tags, website, contact channels, location, compressed logo image or logo URL and business contacts.
- `BusinessMembership`: one active workspace per person; roles are `owner`, `admin`, `sender`, and `viewer`.
- `BusinessInvitation`: one-time invitation token stored as a SHA-256 hash, seven-day expiry, invited email and role.
- `BusinessMailbox`: primary platform address plus additional workspace addresses on `MAIL_FROM_DOMAIN`.
- `BusinessConversation` and `BusinessMessage`: business inbox records scoped to workspace and mailbox. They are separate from Creator `Conversation` and `Message` records.

## Role defaults

- **Owner**: initial account creator; full profile, team, mailbox and inbox control. Owner cannot be removed or demoted from the team page.
- **Admin**: can edit company data, add/remove addresses, invite/manage teammates and use the inbox.
- **Sender**: can read, send, reply, archive and trash business conversations.
- **Viewer**: read-only access to the business inbox, directory and profile.

New teammate invitations default to **Sender**. A teammate must sign in with the invited email. Existing Creator accounts can be invited without changing their Creator profile or role.
The owner account created through Business signup is marked `Business` after the workspace and primary address are created. Normal Creator registration and invited Creator accounts remain `Creator`.

## Email flow

The primary Business address is the account's generated `username@MAIL_FROM_DOMAIN`. Additional addresses are stored as workspace mailboxes. Outgoing Business messages use the existing Resend mailer, and incoming messages addressed to an active Business mailbox are routed by the existing inbound webhook into the Business inbox. Replies use standard `In-Reply-To`/`References` headers and the mailbox address as `Reply-To`.

The inbound webhook gives a matching existing Creator message thread precedence over the Business primary mailbox address. That preserves a Creator conversation if an existing Creator account is also used to create a Business workspace. New mail addressed to that mailbox is routed to the Business inbox.

Address records are not a separate mailbox hosting service. Delivery still depends on the configured mail domain, provider verification, MX/inbound routing, and the existing inbound webhook being healthy. The UI does not store external email passwords or bank credentials.

## Authorization boundaries

- All workspace reads and writes require the current authenticated session and an active membership.
- Workspace profile, mailbox and team changes require `owner` or `admin`.
- Sending/replying requires `owner`, `admin` or `sender`.
- Conversation/message lookups always include the active workspace ID.
- Read-only viewers cannot alter conversation status or categories.
- Creator inbox endpoints are not reused by Business pages.

## Current implementation boundaries

- Creator discovery includes directory cards, filters and profile links. Contact and collaboration workflows are not included yet.
- Business home provides the initial workspace overview; it is not a full analytics dashboard.
- Business profile accepts a logo URL or a verified image upload (PNG/JPG/WEBP/GIF, up to 5 MB; raster images are resized/compressed and stored in Mongo). Crop tools are not included yet.
- Inbox supports text email, reply, search, folders, archive, trash, categories and pagination. Attachment compose/download, rich HTML editing, open/click analytics, team activity audit and business push notifications are future work.
- Additional aliases are reserved and used by this app's send/reply flow. They do not create mailboxes in a third-party admin console. Removing an alias disables new mail and sending from it while retaining its address selector and historical Inbox.
- No Stripe or Business billing logic was introduced.

## Delivery notes

The Mongoose models declare the indexes used for uniqueness, workspace membership and inbox pagination. Mongoose creates indexes at startup according to the existing application connection settings. No production data migration or live email send was executed in this implementation.
