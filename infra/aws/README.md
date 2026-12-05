# AWS stack runbook (SPEC-012)

ECS on one EC2 t4g.small, Postgres in a container, Cloudflare Tunnel. Three OpenTofu root modules:
`bootstrap` (by hand, once), `base` (always on, about $1.13 a month) and `stack` (started and stopped by Jon,
about $20 a month while running). See ADR-0003 and `docs/architecture.md` ("Running in AWS").

Region `us-east-1`. Every command runs as the `hhd-prod` account's administrator unless it says otherwise.

## Approve and merge
1. Merge the spec PR, then this build PR (gated: `infra/` and `.github/`, Q77).

## Buy the domain
1. Cloudflare dashboard → Domain Registration → Register Domains → `humanhelpdesk.com` (about $10 a year). That creates the zone.

## AWS Organization and account
1. In the existing account: AWS Organizations → Create organization.
2. Add an AWS account → Create AWS account. Name `hhd-prod`, email `<you>+hhd-prod@<your domain>`.
3. Sign in to the new account's root user (password reset from the email), turn on MFA, sign out.
4. Work in `hhd-prod` by switching role to `OrganizationAccountAccessRole` with the new account ID.

## Bootstrap
Install OpenTofu 1.13 and the AWS CLI. Then, once:

```bash
# 1. The state key, before any state exists (AC-012-2).
KEY_ID=$(aws kms create-key --region us-east-1 --description "hhd-tofu-state" --query KeyMetadata.KeyId --output text)
aws kms enable-key-rotation --region us-east-1 --key-id "$KEY_ID"
aws kms create-alias --region us-east-1 --alias-name alias/hhd-tofu-state --target-key-id "$KEY_ID"

# 2. First apply with a local (already encrypted) backend.
cd infra/aws/bootstrap
printf 'terraform {\n  backend "local" {}\n}\n' > backend_override.tf
tofu init && tofu apply

# 3. Move the encrypted state into the new bucket.
rm backend_override.tf
tofu init -migrate-state
rm -f terraform.tfstate terraform.tfstate.backup
tofu output
```

## GitHub environments
Settings → Environments:
1. `aws-infra`: required reviewer JonTrotter; deployment branches `main` only. Variables: `AWS_ACCOUNT_ID`,
   `AWS_ROLE_ARN` (= `tofu_role_arn`), `TF_STATE_BUCKET`, `TF_STATE_KMS_KEY_ARN` from `tofu output`.
2. `aws-deploy`: deployment branches `main` only. Variables: `AWS_ACCOUNT_ID`, `AWS_DEPLOY_ROLE_ARN` (= `deploy_role_arn`).

## Cloudflare API token
My Profile → API Tokens → Create Custom Token: Account › Cloudflare Tunnel › Edit; Zone › DNS › Edit;
Zone › Zone WAF › Edit; zone resources: `humanhelpdesk.com` only. Save it as the `aws-infra` secret
`CLOUDFLARE_API_TOKEN` and the account ID as the `aws-infra` variable `CLOUDFLARE_ACCOUNT_ID`.

`base` manages the zone's URL normalization (normalize incoming URLs and URLs to origin) and a WAF custom rule that
blocks every `aws-auth.` path outside `/realms/hhd` and `/resources`. Don't change either in the dashboard: they keep
Keycloak's `master` realm and admin API off the internet.

## Infracost
Sign up at infracost.io, copy the API key, save it as the repository secret `INFRACOST_API_KEY`.

## Budget email
Save the alert address as the `aws-infra` secret `BUDGET_EMAIL`. Run the `stack` workflow with `apply-base`,
approve it, then click the confirmation link in the SNS email.

## Outside keys
After `apply-base`, once per key (paste at the prompt, so the value isn't in your shell history):

```bash
for p in llm/openrouter-api-key moderation/typesafe-api-key moderation/openai-api-key; do
  read -rsp "$p: " v; echo
  aws ssm put-parameter --region us-east-1 --name "/hhd/prod/$p" --type SecureString --overwrite --value "$v"
done
```

`start` refuses to run while any of them still says `unset` (AC-012-30).

## Start and stop
Actions → stack → Run workflow → `start` (or `stop`) → approve the `aws-infra` deployment.
- `start` applies `stack`, runs `db`, restores the newest dump into empty databases only, then scales
  `keycloak` and `web` to one and waits for `https://aws.humanhelpdesk.com/api/health`.
- `stop` drains `keycloak` and `web`, writes `shutdown/latest/`, checks both dumps, then destroys `stack`.
  If anything fails, nothing is destroyed; the log says how to bring the services back.

The tunnel and the edge never route the admin console or the `master` realm. `KC_HOSTNAME_ADMIN=http://127.0.0.1:8081`
only sets the console's links to the forwarded port; it doesn't restrict access. Port 8081 is reachable from every
container on the instance's Docker bridge, so `master` itself has to resist guessing (see "Harden the master realm").
Open the console with SSM port forwarding:

```bash
aws ssm start-session --target "$(aws ec2 describe-instances --filters Name=tag-key,Values=hhd:stack Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)" \
  --document-name AWS-StartPortForwardingSession --parameters portNumber=8081,localPortNumber=8081
# then open http://127.0.0.1:8081/admin; the admin password is /hhd/prod/keycloak/admin-password
```

The realm file is imported only when the `hhd` realm doesn't exist yet (`--import-realm` skips an existing realm),
so a change to `deploy/keycloak/hhd-realm.prod.json` doesn't reach a realm that an earlier `start` created. Apply it
by hand in the console. For the settings added in PR #72: in realm `hhd`, Clients → `admin-cli` → turn off Direct
access grants and Enabled; Realm settings → Security defenses → Brute force detection (lockout temporarily, 10
failures, wait increment 1 minute, max wait 15 minutes); Authentication → Policies → Password policy (length 12,
maximum length 128, not username, not email, password history 3).

## Harden the master realm
Do this once, after the first `start` that creates Keycloak's database. It lives in the `keycloak` database, so dumps
and restores keep it. In the console (realm `master`):
1. Realm settings → Security defenses → Brute force detection: lockout temporarily, 5 failures, wait increment
   1 minute, max wait 15 minutes.
2. Users → `admin` → Required user actions → Configure OTP, then sign out and enrol an authenticator app. From then on a
   password alone can't get an admin token, from the console or from `admin-cli`.
3. Realm settings → Events: turn on user events and admin events (30-day expiry), in both `master` and `hhd`.

## Savings Plan
After a month of stable running: Billing → Savings Plans → Purchase → Compute, 1 year, no upfront, $0.0121/hour.

## Restore from a daily dump
`start` picks the newest of `shutdown/latest/` and `daily/<date>/`. To use an older daily dump instead, while the
stack is stopped:

```bash
B=hhd-backups-$(aws sts get-caller-identity --query Account --output text)
aws s3 ls "s3://$B/daily/"
for d in hhd keycloak; do aws s3 cp "s3://$B/daily/2026-12-01/$d.dump" "s3://$B/shutdown/latest/$d.dump"; done
```

Then run `start`. The bucket is versioned, so the replaced shutdown dump stays as a noncurrent version for 30 days.

## Rotate an internal secret
Bumping `value_wo_version` rotates only the database passwords. The Keycloak admin password and the OIDC client
secret live inside the `keycloak` database, which every `start` restores, so they're rotated in Keycloak first.

**Database passwords** (`db/password`, `db/app-password`, `db/keycloak-password`, `db/checker-password`): stop the
stack, bump `value_wo_version` for the secret (and `db/app-url` or `db/checker-url` with it) in `infra/aws/base`, merge,
run `apply-base`, then `start`. `db-init` sets the new passwords on start.

**`keycloak/admin-password`:** while the stack runs, open the console (above), sign in to `master` and change `admin`'s
password under Users → `admin` → Credentials. Then write the same value to the parameter:
`aws ssm put-parameter --name /hhd/prod/keycloak/admin-password --type SecureString --overwrite --value "$NEW"`
(read `NEW` with `read -rs NEW` so it stays out of shell history). The parameter only matters for a brand-new
database; `KC_BOOTSTRAP_ADMIN_PASSWORD` is ignored once `admin` exists.

**`oidc/client-secret`:** while the stack runs, in realm `hhd` go to Clients → `hhd-web` → Credentials →
Regenerate, copy the secret into `/hhd/prod/oidc/client-secret` the same way, then redeploy `web` with
`aws ecs update-service --cluster hhd --service web --force-new-deployment`. Logins fail between the regenerate and
the redeploy, and the old secret stops working at the regenerate.

## Replace the instance
Run `stop`, then `start`. The data volume is recreated empty and filled from the shutdown dump. For a host that's
unhealthy while running, `stop` still works: it starts the instance if needed and waits up to 10 minutes for SSM
and ECS before draining.
