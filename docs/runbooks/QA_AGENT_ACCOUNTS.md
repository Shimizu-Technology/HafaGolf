# QA agent accounts

Use dedicated Clerk Development accounts to rehearse HafaGolf as event staff on a synthetic tenant. Give each tester their own login and use a fresh non-builder from a different model family for each phase review.

## Provision and verify

1. Use a separate loopback database for the synthetic fixtures. Create the rehearsal organization with the operator-managed `qa_demo` setting and set it to `true`. Seed a synthetic tournament and a second synthetic organization to check access boundaries. Keep the restored source snapshot and the imported donor data out of the browser environment.
2. Confirm the Clerk Development instance matches the local web publishable key and API issuer. Create dedicated users with strong unique passwords and authenticator-app MFA. Store each password and authenticator secret in the operator Mac’s login Keychain under `hafagolf-qa/`. Keep private mailbox routing, addresses, and credentials out of Git, chat, logs, and screenshots.
3. Set each HafaGolf user to `tournament_admin` with one organization membership and one explicit tournament scope. Use a check-in volunteer for the check-in station, a raffle volunteer for ticket sales and buyer corrections, and a coordinator for the draw. Disable broadcast permission for the coordinator. Use the Clerk user ID to bind the HafaGolf record at creation.
4. Run `bin/rails qa_agents:verify` from the API with the dedicated local `DATABASE_URL` and the following values injected from the operator’s private account setup. Use the literal host `127.0.0.1` or bracketed IPv6 `[::1]` in the URL. The task reports aggregate counts and failures and exits nonzero if a guard fails.

   | Variable | Value |
   |---|---|
   | `EXPECTED_DB_NAME` | Name of the isolated local fixture database |
   | `QA_ORG_SLUG` | Synthetic organization slug |
   | `QA_TOURNAMENT_SLUG` | Rehearsal tournament slug |
   | `QA_EMAIL_PREFIX` | Private literal prefix that selects the complete set of agent-owned logins. Use at least eight characters, include a plus sign, and omit the at sign. |

5. Test the real sign-in and authenticator challenge in a fresh T3 Preview incognito tab using Keychain credentials. Test desktop at 1280×800, phone at 390×844, and the draw display at 1600×900. Use the rehearsal tenant and confirm that the second tenant and platform controls cannot be opened. Close the tabs after the run and record the commit, role, dimensions and observed results.

## Delivery and account cleanup

- Read the assigned login or receipts inbox with the approved read-only mailbox wrapper. Search for the exact assigned recipient. Record only the delivery status and provider message ID. Use synthetic buyers and simulated SMS until real lines have explicit approval.
- Run the guard after changing account access and before each QA run. If a user fails the guard, remove the unexpected access and rerun before signing in.
- At the end of the rehearsal program, revoke the test sessions in Clerk Development and confirm each account has zero active sessions before removing it. Remove each HafaGolf user or its memberships and legacy tournament assignments. In the local QA database, use the private roster to confirm zero remaining memberships and zero legacy assignments across all organizations, then confirm the Clerk Development accounts are gone. Record counts only and remove the Keychain items after both checks pass.
