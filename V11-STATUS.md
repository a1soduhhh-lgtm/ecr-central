# V11 partial development build — staging only

Implemented: refreshed CSS and supplied logo, public OAuth registration (identify + guilds), flag-only blacklist matching at registration, blacklist management, recruit timer endpoint, department-scoped DA review/void/issue, separate IA role permissions, shared log outbox. Existing database records retained. No OAuth tokens retained. Existing recruits with unknown assignment dates are not backdated.

Required: add https://eastcoasthq.com/register/callback to Discord OAuth redirects, retain /auth/callback, deploy bot schema first, configure MEMBER_ROLE_ID, verify role hierarchy and private log channel permissions. Use a staging database and guild first. Existing registration channel message updates on bot startup. Existing registrations cannot self-register again.

Not finished: restriction/release/IA transfer, termination/reinstatement, ban/unban workflows, complete IA workspace split, role shield integration, periodic OAuth rescreening, retrospective blacklist scans, full event logging, complete mobile redesign, live integration testing. Do not deploy as a completed V11 release. No automatic sanctions for blacklist flags.
