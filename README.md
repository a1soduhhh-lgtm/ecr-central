# ECR Central V1.0
Fresh Discord recruitment bot with PostgreSQL. No legacy CSRP code or records.

## Railway deployment
1. Extract ZIP and upload its contents to a new private GitHub repository (package.json must be at repository root).
2. In a new Railway project, add PostgreSQL and a service from the GitHub repository.
3. In the bot service Variables set DISCORD_TOKEN to your bot token and DATABASE_URL to `${{Postgres.DATABASE_URL}}` (adjust Postgres to the actual database service name). Optional STAFF_ROLE_IDS is a comma-separated list of authorized staff/FTO role IDs. Never commit tokens.
4. Deploy one replica. Start command: npm start. Check deployment logs for ECR Central ready.
5. Enable Server Members Intent. Bot needs Manage Roles, Manage Nicknames, View Channel, Send Messages, Embed Links, Attach Files and Read Message History. Place bot above managed roles and recruits. Allow access to join-us and logs channels.
6. Test with a guest account: Begin Recruitment, enter name, Next Step, select department. Verify roles, nickname, DM, log and /l lookup. Restart and verify no duplicate embed.

## Notes
- /reg opens registration; /reguser sends a DM link; /l searches exact name, Discord ID or community ID. Staff commands require Manage Server or configured staff roles.
- IDs start at 100001; sequence gaps are normal. Existing registrations resume. Registration status becomes recruit only after role changes succeed. Discord and PostgreSQL cannot share a transaction; if Discord partially succeeds, retry registration to reconcile roles. DM and channel logs are best effort; database audit is durable.
- Only the specified recruitment roles are modified. No portal, interview approval, or legacy moderation features in this release.
- Node syntax checked; live Discord/PostgreSQL deployment and integration tests still required.
