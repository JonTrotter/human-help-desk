# Completing an account deletion

When someone deletes their account (`POST /api/me/deletion`, SPEC-003 AC-003-44), the app erases their data at once and blocks sign-in for that account. The account still exists in Keycloak, because the app holds no Keycloak admin credential (Q372). An Admin removes it there, then completes the request in the app. **We promise this within 30 days** (Privacy Policy). Check the list **every week**. The hourly retention task logs `account deletions waiting` (a `warn` line with the count and the oldest request's age) once a request is more than 7 days old.

Always delete the user in Keycloak **before** running `complete`. Completing lifts the sign-in block. If the Keycloak user still exists then, the person could sign in again and start a new account with the same ID. Deleting a Keycloak user also removes its identity-provider links (GitHub, Google), passkeys and sessions.

## Locally (`docker compose up`)

1. List open requests. Each line shows the `id`, when it was requested, the days waiting, and the `subject`, which is the Keycloak user ID:
   ```bash
   docker compose exec app /app/hhd-api account-deletions list
   ```
2. Open the Keycloak admin console at <http://localhost:8081>, sign in as the bootstrap admin, and choose the `hhd` realm, then **Users**. Search by the user ID (the `subject`), open the user, and choose **Delete**.
3. Complete the request. This erases the account again, catching anything written while the first erase ran, clears the subject from the request, and prints the rows changed per table:
   ```bash
   docker compose exec app /app/hhd-api account-deletions complete <id>
   ```
4. Run `list` again. The request is gone.

An unknown or already completed `id` exits non-zero and changes nothing. Completed requests are kept for 90 days without the subject, then deleted.

## In production (CHG-030 and CHG-031)

The admin console is reachable only through SSM port forwarding (Q355, Q364).

1. Start an SSM session to the app container and run `/app/hhd-api account-deletions list`.
2. Forward the Keycloak admin port through SSM, open the admin console, find the user by ID in the production realm, and delete it.
3. In the app container's SSM session, run `/app/hhd-api account-deletions complete <id>`, then `list` to confirm the request is gone.

Moderator and Admin accounts can't delete themselves (`409`). An administrator removes them: delete the Keycloak user, then remove the account's data by the same steps, after inserting an `account_deletion` row for the subject if you need the app's erase.
