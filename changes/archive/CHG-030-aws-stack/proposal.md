# CHG-030: The AWS stack: OpenTofu, ECS on one EC2 t4g.small, Postgres in a container, Cloudflare Tunnel

- Spec: SPEC-012 (new: AWS stack), `touches: [infra, ci]`, `trust-boundary: true`. Adds AC-012-1 to AC-012-38.
- Status: implemented. (Jon approved the spec, Q73.) The build PR touches gated paths (`infra/`, `.github/`), so Jon also merges it (Q77, Q166).
- Depends on: nothing to build or test. **Before the first `start` of the stack layer** (a Jon-run workflow, not the build): D2's pre-deploy list (humanhelpdesk.fyi bought, Q285 and Q698: done 2026-12-07; Q269's operator details, governing law and legal review; the real moderation and chat backends, CHG-028 and CHG-029, Q293), and the manual steps in "Needs Jon".
- Decisions: Q14 (same app, different infrastructure), Q42 (only the active stack runs), Q52 and Q304 (dumps at shutdown and daily), Q61 and Q62 (environments, one account each), Q63 (OIDC federation), Q64 and Q69 (deploy on merge), Q77, Q166 and Q174 (gates), Q82 (merge gates, IaC scan), Q86, Q91 and Q302 (OpenTofu, state per cloud, encrypted with the cloud's key), Q97 (CIS), Q98 and Q303 (secrets), Q100 and Q287 (Cloudflare Tunnel), Q107 (k6), Q285, Q286, Q288–Q296 and Q301 (Round 16), Q305–Q310 (budget, kill switch, Infracost, start and stop), Q320 (AWS first), and Q344 to Q358 (this change). ADR: `docs/adr/0003-aws-hosting-ecs-on-one-ec2-instance.md`. Research: `docs/research/aws-hosting.md`.

## Why
The local site is nearly done (D1), and Jon chose to build AWS first (Q320): "We want to research the most cost effective way to do this. Remember - this will be low traffic for now. We can make sure we do it with scaling in mind, but it will likely never be scaled up." The research's answer is ECS on one EC2 t4g.small, with Postgres 17 as an ECS service on its own volume, behind a Cloudflare Tunnel: about **$20.24 a month** on-demand (Q345, Q346).

This change is the first IaC in the repo. It builds all three layers Q301 defines for AWS, plus the workflows that check, release, deploy, start and stop it:

- **Bootstrap** (Jon applies once by hand): the state bucket, the state key, GitHub's OIDC provider and the two pipeline roles.
- **Base** (always on, about $1.13 a month): ECR, the Parameter Store slots, the backup bucket, the budget and kill switch, log groups, the zone's rate-limiting rule.
- **Stack** (started and stopped by Jon): the VPC, the instance, the data volume, the ECS cluster and services, the tunnel and its DNS records.

The build PR doesn't start anything. Running costs begin only when Jon runs `start`.

**Trust boundary.** This change creates the cloud account's whole attack surface: identities that can change infrastructure or ship code, a public endpoint, the production database, every runtime secret, and the money.

## Layout

```
infra/aws/
  bootstrap/        state bucket, state KMS key, GitHub OIDC provider, roles hhd-tofu and hhd-deploy (local state first, then migrated to S3)
  base/             ECR repositories, SSM parameter slots, backup bucket, budget, SNS topic, log groups, Cloudflare zone rule
  stack/            VPC, subnet, instance, data volume, ECS cluster, task definitions and services, tunnel, DNS records, State Manager backup
  modules/
    network/        one VPC, one public subnet, internet gateway, no NAT
    ecs_host/       the standalone EC2 instance, its role, IMDS and firewall settings, user data
    postgres_on_ec2/  the `db` service and its volume (swappable for a future `rds` module)
    ecs_services/   task definitions and services for keycloak and web (capacity and network mode are inputs, so Fargate is a variable change)
    tunnel/         Cloudflare tunnel, its config and DNS records
  (stack also holds the budget action, because it targets the current instance ID)
  images.lock.json  third-party images mirrored to ECR, pinned by digest (Keycloak, Postgres, cloudflared)
  README.md         runbook: bootstrap, outside keys, start, stop, restore, rotate
infra/policy/       Checkov custom checks and the workflow policy tests
```

Every root module pins OpenTofu (`>= 1.13, < 1.14`) and its providers (`hashicorp/aws`, `cloudflare/cloudflare`, `hashicorp/random`) with a committed `.terraform.lock.hcl` for `linux_amd64`, `linux_arm64`, `darwin_arm64` and `windows_amd64`. Renovate updates them through a spec when the major changes (Q101).

## Delta (ADDED: SPEC-012 AWS stack)

**State and layers (Q86, Q91, Q301, Q302)**
- **AC-012-1**: Each of `bootstrap`, `base` and `stack` shall be its own OpenTofu root module with its own state object in the bootstrap's S3 bucket (`bootstrap/terraform.tfstate`, `base/terraform.tfstate`, `stack/terraform.tfstate`), using the S3 backend with `use_lockfile = true` and no DynamoDB table.
- **AC-012-2**: Every root module shall configure OpenTofu state encryption: an `aws_kms` key provider on the state key, addressed by its alias `alias/hhd-tofu-state` (`key_spec = "AES_256"`), the `aes_gcm` method, and `enforced = true` for both `state` and `plan`. No passphrase, `pbkdf2` or `unencrypted` method shall appear in committed code, and no state file, the bootstrap's included, shall ever be written unencrypted. The state key is created before the bootstrap's first apply (one CLI command in the runbook) and adopted by the bootstrap with an `import` block, so the bootstrap is encrypted from its first apply (see Design).
- **AC-012-3**: The state bucket shall block all public access, enforce `BucketOwnerEnforced` ownership, use SSE-KMS with the state key and a bucket key, keep versions (noncurrent versions expire after 90 days), and deny any request without TLS (`aws:SecureTransport = false`).
- **AC-012-4**: The state key shall have rotation enabled, a 30-day deletion window, and a key policy granting use only to the account's administrators and the `hhd-tofu` role. `hhd-deploy` shall not be able to decrypt state.
- **AC-012-5**: `stack` shall read `base` outputs only through `terraform_remote_state` (or SSM parameters `base` writes), never by hard-coded IDs, and `base` shall not depend on `stack`, so destroying `stack` leaves `base` intact.

**Pipeline identity (Q63, Q166, Q174, Q350)**
- **AC-012-6**: The bootstrap shall create one IAM OIDC provider for `https://token.actions.githubusercontent.com` with audience `sts.amazonaws.com`, and two roles whose trust policies require `aud = sts.amazonaws.com` and an exact `sub`:
  - `hhd-tofu`: `repo:JonTrotter/human-help-desk:environment:aws-infra`.
  - `hhd-deploy`: `repo:JonTrotter/human-help-desk:environment:aws-deploy`.

  No trust policy shall use a wildcard in `sub`, or match `pull_request`, a branch ref or any other repository.
- **AC-012-7**: `hhd-deploy` shall be allowed only to push to and read the HHD ECR repositories, write the `/hhd/prod/images/*` parameters, register and describe task definitions, update and describe the three ECS services, and `iam:PassRole` on exactly the task and execution roles those services use (with `iam:PassedToService = ecs-tasks.amazonaws.com`). It shall have no other IAM, KMS key-policy, S3 state, EC2 or budget permission.
- **AC-012-8**: `hhd-tofu` shall have the permissions `base` and `stack` need, plus the operational actions `start` and `stop` run (AC-012-27, AC-012-28, AC-012-37), with its own permissions boundary `hhd-tofu-boundary` allowing the same. The operational actions are: `ec2:StartInstances` and `ec2:DescribeInstances` on instances tagged `hhd:stack`; `ssm:SendCommand` only on instances tagged `hhd:stack` and only with the stack's backup and restore SSM documents; `ssm:GetCommandInvocation`, `ssm:ListCommandInvocations` and `ssm:DescribeInstanceInformation`; and `ecs:UpdateService`, `ecs:DescribeServices`, `ecs:ListTasks`, `ecs:DescribeTasks`, `ecs:ListContainerInstances` and `ecs:DescribeContainerInstances` on the stack's cluster. It shall be allowed to create, tag and change IAM roles and policies only when their names start with `hhd-` and, for `iam:CreateRole` and `iam:PutRolePermissionsBoundary`, only when `iam:PermissionsBoundary` equals the workload boundary `hhd-workload-boundary` (a boundary caps a role at the intersection, so it must cover every workload role's needs and nothing more). The workload boundary shall allow only:
  - **ECS agent and tasks:** the `AmazonEC2ContainerServiceforEC2Role` actions, and ECR pulls (`ecr:GetAuthorizationToken`, `ecr:BatchGetImage`, `ecr:GetDownloadUrlForLayer`, `ecr:BatchCheckLayerAvailability`).
  - **CloudWatch Logs writes:** `logs:CreateLogStream` and `logs:PutLogEvents` on the stack's log groups.
  - **SSM agent registration and sessions:** the `AmazonSSMManagedInstanceCore` actions (`ssm:UpdateInstanceInformation`, `ssm:ListInstanceAssociations`, `ssm:DescribeAssociation`, `ssm:GetDocument`, `ssm:DescribeDocument`, `ssm:UpdateAssociationStatus`, `ssm:UpdateInstanceAssociationStatus`, `ssm:PutInventory`, `ssm:PutComplianceItems`, `ssm:GetManifest`, `ssmmessages:*`, `ec2messages:*`), so Run Command, State Manager and port forwarding work (AC-012-26 to AC-012-28).
  - **Secrets:** `ssm:GetParameters` under `/hhd/prod/`, and `kms:Decrypt` on the `aws/ssm` key only through SSM (`kms:ViaService` = `ssm.us-east-1.amazonaws.com`) (AC-012-24).
  - **Backups:** `s3:PutObject` and `s3:GetObject` on the backup bucket's `daily/*` and `shutdown/*`, and `s3:ListBucket` on that bucket with the same `s3:prefix` condition (AC-012-19).
  - **The kill switch:** `ec2:StopInstances` on instances tagged `hhd:stack`, and `ssm:StartAutomationExecution` and `ssm:GetAutomationExecution` on the AWS-owned `AWS-StopEC2Instance` document, with `iam:PassRole` only for the budget action role itself (AC-012-36).

  It shall allow nothing else: no IAM, no other S3, no other parameters, no `ec2:*` beyond stopping the tagged instance. It shall be denied: `iam:DeleteRolePermissionsBoundary`; any change to either boundary policy; `iam:CreateUser`, `iam:CreateAccessKey` and `iam:CreateLoginProfile`; any change to the OIDC provider, the two pipeline roles, the state bucket's policy or the state key's policy; and `organizations:*` and `account:*`. A maximum session of one hour for both roles.

**Pull request checks: no cloud credentials (Q82, Q308, Q351)**
- **AC-012-9**: When a pull request changes anything under `infra/` or `.github/workflows/`, a workflow (`infra-checks.yml`) shall run, for each root module: `tofu fmt -check -recursive`, `tofu init -backend=false`, `tofu validate`, and `tofu test` (plan-only, mock providers); TFLint with the AWS ruleset; Checkov (Terraform, GitHub Actions and Dockerfile frameworks) with the custom checks in `infra/policy/`; Trivy's config scanner at `HIGH,CRITICAL`; and the workflow policy tests (AC-012-11). Any failure fails the check.
- **AC-012-10**: The same workflow shall run Infracost from the HCL (no plan, no credentials) for `base` and `stack` with the committed usage file `infra/aws/infracost-usage.yml`, and post or update one PR comment with the monthly estimate and the diff against `main`. It shall fail if `base` plus `stack` exceeds **$34** a month.
- **AC-012-11**: No workflow triggered by `pull_request`, `pull_request_target`, `issue_comment` or `workflow_run` shall request `id-token: write` or reference `aws-actions/configure-aws-credentials`, the `aws-infra` environment or the `aws-deploy` environment. A policy test parses every file in `.github/workflows/` and enforces this.

**Images and registry (Q291, Q349)**
- **AC-012-12**: `base` shall create private ECR repositories `hhd/app`, `hhd/checker`, `hhd/keycloak`, `mirror/postgres` and `mirror/cloudflared` with immutable tags, scan on push, AES-256 encryption, and a lifecycle rule that keeps the newest 30 artifacts per repository (about ten releases, each an image plus its cosign signature and attestation, so the running digest and the rollback target survive).
- **AC-012-13**: When a commit lands on `main`, a `release` workflow shall build the `runtime`, `checker` and `keycloak` Dockerfile targets for `linux/arm64` on `ubuntu-24.04-arm`, generate an SPDX SBOM, push each image by digest to ECR as `hhd-deploy` (environment `aws-deploy`), and sign each digest and attach the SBOM as an attestation with keyless cosign. Tags are the commit SHA; nothing is pushed as `latest`.
- **AC-012-14**: The `keycloak` Dockerfile target shall build `FROM` the mirrored Keycloak image by digest, run `kc.sh build` for Postgres with health and metrics enabled, and copy in `deploy/keycloak/hhd-realm.prod.json`. That file shall contain no users, no credentials and no client secret (the secret comes from the environment at start).
- **AC-012-15**: Every third-party image the stack runs shall be pulled from ECR by the digest recorded in `infra/aws/images.lock.json`. The release workflow shall copy a missing digest from its upstream into the mirror repository and fail if the upstream digest doesn't match the lock file.

**Network and compute (Q295, Q345, Q357)**
- **AC-012-16**: `stack` shall create one VPC with one public subnet in one Availability Zone, an internet gateway, and no NAT gateway, NAT instance or VPC endpoint that costs money. The default security group shall have no rules.
- **AC-012-17**: The instance's security group shall have **no ingress rules**, and egress only to TCP 443 (AWS APIs, ECR, the vendors) and TCP and UDP 7844 (Cloudflare Tunnel) on any address. DNS and time use the VPC resolver and the Amazon Time Sync link-local address, which security groups don't filter.
- **AC-012-18**: `stack` shall create exactly one EC2 instance, not in an Auto Scaling group: type from a variable defaulting to `t4g.small`, the AMI from the public SSM parameter for the recommended ECS-optimized Amazon Linux 2023 arm64 image, no key pair, `http_tokens = "required"`, `http_put_response_hop_limit = 1`, detailed monitoring off, an encrypted 30 GiB gp3 root volume, EBS optimization, an instance profile, and a public IPv4 address (`associate_public_ip_address = true`). With no NAT and no paid VPC endpoints (Q295), that address is the instance's only route to ECR, SSM, S3, CloudWatch and Cloudflare. Its security group still allows no inbound traffic (AC-012-16), and Infracost's estimate includes the address (about $3.65 a month; AC-012-10).
- **AC-012-19**: The instance role shall have only `AmazonEC2ContainerServiceforEC2Role`-equivalent permissions, `AmazonSSMManagedInstanceCore`, `s3:PutObject`/`s3:GetObject` on the backup bucket's `daily/*` and `shutdown/*` prefixes, and `s3:ListBucket` on that bucket with an `s3:prefix` condition limited to `daily/` and `shutdown/` (needed to find the newest dump set, AC-012-28). It shall not be able to read Parameter Store secrets.
- **AC-012-20**: User data shall register the instance in the stack's ECS cluster, set `ECS_ENABLE_TASK_IAM_ROLE=true` and `ECS_DISABLE_PRIVILEGED=true`, add an `iptables` rule (persisted across reboots) dropping traffic from `docker0` to `169.254.169.254`, create a 1 GiB swap file, and mount the data volume at `/data/postgres` by its volume ID.
- **AC-012-21**: The ECS services shall run in bridge network mode on the EC2 capacity, with `minimumHealthyPercent = 0` and `maximumPercent = 100` (one copy at a time on one host), and the deployment circuit breaker with rollback. Only `db` (5432) and `keycloak` (8081) publish host ports, for the other services to reach through the bridge gateway; the security group's lack of ingress keeps them unreachable from outside. The network mode, capacity provider and per-service CPU and memory shall be inputs of `modules/ecs_services`, so Fargate (`awsvpc`) is a change of inputs. `keycloak` and `web` shall be created with `desired_count = 0` and `lifecycle { ignore_changes = [desired_count] }`, so an apply never starts them (they would migrate the empty database before the restore, AC-012-28) and never undoes `stop`'s scale-down or `start`'s scale-up. Only the stack workflow scales them; `db` is created at one.

**Services (Q292, Q294, Q355)**
- **AC-012-22**: Three ECS services shall run: `db` (Postgres 17 by digest, data on `/data/postgres`, a non-essential `db-init` container that idempotently creates the `keycloak` and `hhd_checker` logins and the `keycloak` database with passwords from Parameter Store), `keycloak` (`start --optimized`, `KC_HOSTNAME=https://aws-auth.humanhelpdesk.fyi`, `KC_HOSTNAME_ADMIN=http://127.0.0.1:8081` (AC-012-32), `KC_PROXY_HEADERS=xforwarded`, `KC_HTTP_ENABLED=true`, heap capped by `JAVA_OPTS_KC_HEAP`, memory hard limit 900 MiB), and `web` (the app with `PUBLIC_URL=https://aws.humanhelpdesk.fyi`, `MODERATION_BACKEND=jev`, `LLM_BACKEND=openrouter`, `DEMO_CONTENT=seed`, the checker with `CHECK_BASE_URL=https://aws.humanhelpdesk.fyi`, and cloudflared).
- **AC-012-23**: No task definition shall set `privileged`, add Linux capabilities, mount the Docker socket or any host path other than `/data/postgres` (for `db` only), or use `fake` or an unset value for `MODERATION_BACKEND` or `LLM_BACKEND` (Q293). Every container shall drop the `NET_RAW` capability, and `db-init` shall run as the image's `postgres` user. Every container except cloudflared and `db` shall have `readonlyRootFilesystem = true` with the writable paths it needs as volumes.
- **AC-012-24**: Each service shall have its own task role with no permissions unless it needs one, and one shared execution role allowed to pull from the HHD ECR repositories, write to the HHD log groups, and read only the parameters its services reference (`ssm:GetParameters` on `/hhd/prod/*` and `kms:Decrypt` through the `aws/ssm` key).

**Database and backups (Q52, Q304, Q346, Q356)**
- **AC-012-25**: The data volume shall be a separate encrypted gp3 volume (variable size, default 10 GiB), attached to the instance and destroyed with the stack layer. `prevent_destroy` shall not be set, because the shutdown dump is the copy that survives (Q52).
- **AC-012-26**: A State Manager association shall run `hhd-backup daily` every day at 07:00 UTC: `pg_dump -Fc` of `hhd` and `keycloak` from the `db` container, uploaded to `s3://<backup-bucket>/daily/<UTC date>/`. The backup bucket shall block public access, use SSE-S3, deny non-TLS requests, and expire `daily/` objects after 7 days.
- **AC-012-27**: When Jon runs the stack workflow's `stop`, it shall first start the instance if it is stopped (for example by the budget action, AC-012-36) and wait up to 10 minutes for its SSM agent to report `Online` and its ECS container instance to be `ACTIVE`, failing with a named error if either doesn't, then scale `web` and `keycloak` to zero and wait until no task of theirs is running, then run `hhd-backup shutdown` (writing `shutdown/latest/`) through SSM Run Command, then check that both dumps exist, are larger than zero bytes and are readable (`pg_restore --list` succeeds on each), and only then destroy the stack layer. If any step fails, the workflow shall stop without destroying anything and say how to bring `web` and `keycloak` back.
- **AC-012-28**: When Jon runs `start`, it shall apply the stack layer (and start the instance if a budget action stopped it), run only `db`, and then:
  - **Restore only into an empty database:** if both databases are empty (`hhd` has no `_sqlx_migrations` table and `keycloak` has no tables, as on a freshly created data volume; see "Both databases or neither" below), restore the newest dump set, comparing the `LastModified` of `shutdown/latest/` and the newest `daily/<date>/`, and log which one was used and its time. If both already have data (the stack survived, for example after the kill switch), restore nothing.
  - The listing and the restore run **on the instance, as the instance role** (an SSM Run Command document that `start` invokes), as do `stop`'s dump checks (AC-012-27), so only the instance role needs bucket access. `hhd-tofu` never reads or lists the dumps, and its own boundary, `hhd-tofu-boundary`, grants it no backup-bucket object access.
  - Restore with `pg_restore --exit-on-error --single-transaction` into the empty databases (never `--clean` against live data), so a failed restore rolls back completely and leaves no `_sqlx_migrations` table. If any restore fails, `start` stops before scaling `keycloak` and `web`, names the failed dump, and the next `start` retries the restore into the still-empty database.
  - **Both databases or neither:** the guard restores only when **both** `hhd` and `keycloak` are empty (`hhd` has no `_sqlx_migrations` table and `keycloak` has no tables). If either restore fails, `start` drops and recreates **both** databases before stopping, so the next `start` retries from a clean state and never brings up one restored database with the other empty. If exactly one database has data when `start` begins, it stops with a named error and restores nothing.
  - **First start:** if neither `shutdown/latest/` nor any `daily/<date>/` dump exists, restore nothing, log "no dump found; starting with an empty database", and continue; `web`'s migrations create the schema.
  - Then scale `keycloak` and `web` to one and wait for `https://aws.humanhelpdesk.fyi/api/health` to return `200` within 10 minutes.

**Secrets (Q98, Q303, Q352)**
- **AC-012-29**: `base` shall create Parameter Store `SecureString` parameters (standard tier, key `alias/aws/ssm`) under `/hhd/prod/`. Internal secrets (`db/password`, `db/keycloak-password`, `db/checker-password`, `keycloak/admin-password`, `oidc/client-secret`) shall be generated from ephemeral `random_password` resources (32 characters) and written with `value_wo`, so no secret value is stored in any state file. Outside keys (`moderation/typesafe-api-key`, `moderation/openai-api-key`, `llm/openrouter-api-key`) shall be created with the placeholder `unset` and `lifecycle { ignore_changes = [value] }`, for Jon to fill once.
- **AC-012-30**: If any outside key still holds `unset` when `start` runs, then the workflow shall stop before applying the stack, naming the missing parameters (never values).
- **AC-012-31**: Secrets shall reach containers only through task-definition `secrets` (`valueFrom` a parameter ARN). No secret shall appear in an `environment` entry, user data, a workflow log, an output or a variable default.

**Edge (Q99, Q100, Q287, Q290)**
- **AC-012-32**: `stack` shall create a remotely managed Cloudflare Tunnel `hhd-aws` with proxied CNAME records for `aws.humanhelpdesk.fyi` and `aws-auth.humanhelpdesk.fyi`. Its ingress shall send `aws.humanhelpdesk.fyi` to the app; send `aws-auth.humanhelpdesk.fyi` to Keycloak **only** for paths matching `^/(realms/hhd|resources)(/|$)`; and end with an `http_status:404` rule, so the admin console (`/admin`), the `master` realm and every other Keycloak path return `404` on the public hostname. Keycloak shall set `KC_HOSTNAME_ADMIN=http://127.0.0.1:8081`, so the admin console is reached only through an SSM port-forwarding session to the instance. The tunnel token shall be written to `/hhd/prod/tunnel/token` and reach cloudflared only as a secret.
- **AC-012-33**: `base` shall create the zone's one rate-limiting rule (Q290): `POST` requests whose path starts with `/api/`, counted per IP over 10 seconds, blocked for 10 seconds above the threshold in `infra/aws/base/variables.tf` (default 20).

**Logs (Q353)**
- **AC-012-34**: Each service shall log through `awslogs` to its own log group `/hhd/prod/<service>` with 14-day retention. Container Insights shall be off.

**Budget and kill switch (Q305, Q306, Q354)**
- **AC-012-35**: `base` shall create one monthly cost budget of **$34** (variable), with email notifications through an SNS topic at 50%, 80% and 100% of actual cost and 100% of forecast cost, to the address in the `budget_email` variable (from an environment secret, never committed).
- **AC-012-36**: `stack` shall attach one action to that budget (`aws_budgets_budget_action`, type `RUN_SSM_DOCUMENTS`, subtype `STOP_EC2_INSTANCES`, on the stack's instance ID), run automatically at 100% of actual cost, using a role that can only stop that instance. The action lives in `stack` because the instance ID changes on every start; it's destroyed with the stack.

**Workflows and gates (Q64, Q69, Q166, Q309, Q350)**
- **AC-012-37**: A `stack` workflow (`workflow_dispatch` only, inputs `plan`, `apply-base`, `start`, `stop`) shall run only in the `aws-infra` environment and only for `github.actor == 'JonTrotter'`, assume `hhd-tofu`, and print the plan before any apply. A deploy job in the `release` workflow (environment `aws-deploy`) shall, if the stack is running, verify each new digest's cosign signature against the identity of `release.yml` on `refs/heads/main`, write the digests to `/hhd/prod/images/*`, register new task-definition revisions that differ only in image, update the services, and wait for them to be stable. If the stack isn't running, it shall only push and record.
- **AC-012-38**: `infra/aws/README.md` shall give exact, copy-paste steps for everything in "Needs Jon" below, plus restore from a daily dump, rotating an internal secret, and replacing the instance.

## Design

```mermaid
flowchart LR
  visitor[Visitor] -- HTTPS --> cf[Cloudflare: WAF, rate limit, TLS]
  cf -- "tunnel (outbound from the instance)" --> cloudflared
  subgraph ec2[EC2 t4g.small, no inbound, IMDSv2 hop 1]
    subgraph web[ECS service web]
      cloudflared --> app[app :8080]
      checker
    end
    keycloak[ECS service keycloak :8081]
    db[(ECS service db: Postgres 17 on /data/postgres)]
    app -- "172.17.0.1:5432" --> db
    app -- "172.17.0.1:8081" --> keycloak
    keycloak --> db
    checker -- "https://aws.humanhelpdesk.fyi" --> cf
  end
  ssm[(Parameter Store)] -. "secrets via execution role" .-> web
  ecr[(ECR, signed digests)] -. pull .-> ec2
  ec2 -- "daily pg_dump (instance role)" --> s3[(Backup bucket)]
  budget[Budget $34] -- "100%: stop instance" --> ec2
```

- **Inter-service addresses.** In bridge mode the services reach each other through the Docker bridge gateway (`172.17.0.1`) on host ports `5432` (db) and `8081` (keycloak), which `ecs_services` publishes. The security group has no ingress, so these ports are unreachable from outside. `web`'s containers share a task and use container links. `OIDC_ISSUER` is the public `https://aws-auth.humanhelpdesk.fyi/realms/hhd`, and `OIDC_INTERNAL_URL` is `http://172.17.0.1:8081/realms/hhd`, as in Compose (ADR-0002).
- **Bootstrap order.** The `aws_kms` key provider needs its key at `tofu init`, and the bootstrap is what manages that key. So the runbook has Jon create the key first, with one command (`aws kms create-key` with rotation on, then `aws kms create-alias --alias-name alias/hhd-tofu-state`). The bootstrap's encryption block refers to the key by that alias, and an `import` block adopts the key into the bootstrap's state on its first apply. That first apply runs with a local backend, already encrypted. Once the bucket exists, `tofu init -migrate-state` moves the encrypted state into it. No state is ever unencrypted, and nothing needs a fallback (AC-012-2). The bootstrap's outputs (account ID, role ARNs, bucket, key ARN) become GitHub environment variables, not secrets.
- **Deploy versus apply.** OpenTofu owns task definitions, but reads each image digest from `/hhd/prod/images/*`, which only the release workflow writes. So an apply after a deploy registers the same images and never rolls code back.
- **Costs** (`docs/research/aws-hosting.md`): stack plus base about $20.24 a month on-demand; base alone about $1.13. Infracost's estimate replaces these on the build PR (AC-012-10).
- **What doesn't change:** no app code, no migration, no new API or page. `compose.yaml` and the local realm stay as they are. The new Dockerfile target (`keycloak`) and the production realm file are the only files outside `infra/` and `.github/`.

## Security
`trust-boundary: true`. STRIDE for the identities, the public edge, the instance, the data, the secrets and the money.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A workflow in another repo, a fork, or a PR branch assumes an AWS role | Exact `sub` per environment, `aud` pinned, no wildcards, no PR or branch subjects (AC-012-6); environments limited to `main`, `aws-infra` needs Jon's approval; no PR workflow asks for an ID token (AC-012-11) | `ac_012_6_trust_policies_are_exact`, `test_ac_012_11_no_credentials_on_pull_requests` |
| Spoofing | Someone other than Jon starts, stops or applies | `aws-infra` required reviewer, `github.actor == 'JonTrotter'` in the job, CODEOWNERS on `infra/` and `.github/` (AC-012-37, Q174) | `test_ac_012_37_stack_workflow_is_jon_only` |
| Tampering | A malicious or swapped image is deployed | Immutable tags; digests only; cosign verification against `release.yml` on `main` before `release` registers a task definition (`start` relies on the digest postcondition and on `/hhd/prod/images/*` being written only by `release`; a compromised `hhd-deploy` could write an unsigned digest there, which is the accepted Q393 risk, issue #73); third-party images mirrored by locked digest (AC-012-12 to AC-012-15, AC-012-37) | `ac_012_12_ecr_repositories`, `test_ac_012_15_images_are_pinned_by_digest`, `test_ac_012_37_deploy_verifies_signatures` |
| Tampering | A pipeline role rewrites its own trust, the state key or the bucket policy | Permissions boundary on `hhd-tofu`; `hhd-deploy` has no IAM writes beyond `PassRole` on two roles (AC-012-7, AC-012-8) | `ac_012_7_deploy_role_is_narrow`, `ac_012_8_tofu_role_boundary` (which also checks `hhd-tofu-boundary` allows the operational actions, and that `ssm:SendCommand` is scoped to `hhd:stack` instances and the two documents) |
| Tampering | State is edited or rolled back | Versioned, KMS-encrypted, TLS-only bucket; native lock file (AC-012-1, AC-012-3) | `test_ac_012_1_backends_use_lockfile`, `ac_012_3_state_bucket` |
| Repudiation | Nobody can tell who changed infrastructure or shipped code | Every change is a merged PR plus an environment-approved run; CloudTrail's free 90-day event history; signed images with SBOM attestations | `ac_012_13_release_signs_and_attests` |
| Information disclosure | Secrets leak through state, plans, logs or user data | `value_wo` and ephemeral generation keep internal secrets out of state; outside keys are `ignore_changes` placeholders; secrets only via `valueFrom`; state and plans encrypted and `enforced` (AC-012-2, AC-012-29, AC-012-31). **Accepted:** the tunnel token passes through `stack`'s state, which only `hhd-tofu` can decrypt | `ac_012_29_no_secret_values_in_state`, `ac_012_31_secrets_only_by_value_from`, `test_ac_012_2_encryption_enforced` |
| Information disclosure | A container (for example through SSRF in the app) reads the instance role's credentials | IMDSv2, hop limit 1 and the `docker0` drop rule; the instance role can't read secrets; per-task roles (AC-012-18 to AC-012-20, AC-012-24) | `ac_012_18_imds_hardening`, `ac_012_19_instance_role_scope`, `ac_012_20_user_data_blocks_imds` |
| Information disclosure | The database or Keycloak is reachable from the internet | No ingress at all; services published only for the bridge; Keycloak reached only through the tunnel's hostname (AC-012-17, AC-012-21, AC-012-32) | `ac_012_17_no_ingress`, Checkov `CKV_AWS_24`, `CKV_AWS_260` and custom `CKV_HHD_1` |
| Information disclosure | Backups or state become public | Public access blocks, TLS-only policies, encryption, 7-day expiry for dumps (AC-012-3, AC-012-26) | `ac_012_26_backup_bucket` |
| Information disclosure | The local realm's seeded accounts or secrets reach production | A separate production realm file with no users or secrets, checked by a test (AC-012-14) | `test_ac_012_14_prod_realm_has_no_users_or_secrets` |
| Denial of service | Denial of wallet: a bug, a loop or an attack runs up the bill | $34 budget, four alerts, and an automatic stop at 100% (AC-012-35, AC-012-36); Infracost fails a PR over $34 (AC-012-10); Cloudflare rate limit on `POST /api/*` (AC-012-33); the LLM ledger caps model spend separately (Q157) | `ac_012_35_budget_and_alerts`, `ac_012_36_budget_action_stops_the_instance`, `ac_012_33_rate_limit_rule` |
| Denial of service | The single instance fails or the data volume is lost | EC2 automatic recovery; daily dumps with 7-day retention; a tested restore at every start (AC-012-26 to AC-012-28). **Accepted:** up to a day of data loss and a few minutes of downtime on a host failure, with no SLA | `ac_012_27_stop_dumps_before_destroy`, `ac_012_28_start_restores_first` |
| Denial of service | Keycloak runs out of memory on 2 GB | Heap cap, 900 MiB hard limit, swap; the k6 smoke test before the first public deploy (Q107); `t4g.medium` is a variable change | `ac_012_22_service_definitions` |
| Elevation of privilege | A container escapes to the host | No privileged containers, no added capabilities, no Docker socket, read-only root filesystems (except `cloudflared` and `db`, AC-012-23), `ECS_DISABLE_PRIVILEGED` (AC-012-20, AC-012-23) | `ac_012_23_task_hardening` |
| Elevation of privilege | Someone signs in to Keycloak's admin console or `master` realm from the internet and takes over identity | The tunnel routes only `/realms/hhd` and `/resources` on `aws-auth.`; everything else is `404`; `KC_HOSTNAME_ADMIN` is loopback, so the console works only through SSM port forwarding by Jon (AC-012-32) | `ac_012_32_auth_hostname_exposes_only_the_hhd_realm`, `ac_012_22_admin_hostname_is_loopback` |
| Elevation of privilege | `hhd-tofu` creates an admin role without a boundary and assumes or passes it | Role and policy changes only for `hhd-*` names, only with the workload boundary attached; boundary removal and boundary edits denied; no IAM users or access keys (AC-012-8) | `ac_012_8_role_creation_requires_boundary`, `ac_012_8_boundary_cannot_be_removed` |
| Tampering | `start` overwrites newer data with an old dump, or `stop` loses writes made during the dump | Restore only into an empty database, newest of shutdown and daily dumps; `stop` drains `web` and `keycloak` before dumping and checks each dump is readable (AC-012-27, AC-012-28) | `test_ac_012_27_stop_drains_then_dumps` (including a case where the budget action stopped the instance: `stop` starts it and waits for the SSM and ECS agents before draining), `test_ac_012_28_restore_only_into_empty_database` |
| Elevation of privilege | Someone logs in to the instance | No key pair, no inbound rules; Session Manager only, through Jon's own account | `ac_012_18_imds_hardening` (no `key_name`) |
| Elevation of privilege | A deploy runs a fake backend in public | Task definitions refuse `fake` and unset backends (AC-012-23, Q293) | `ac_012_23_no_fake_backends` |

## Test plan
Plan-level only. **No CI job holds cloud credentials, and nothing in CI applies.** Live behaviour is checked by Jon's first `start`, with the checklist in the README.

- **`tofu test`** (`infra/aws/<layer>/tests/*.tftest.hcl`): `command = plan` with `mock_provider "aws"`, `mock_provider "cloudflare"` and override data for the AMI parameter and remote state. Each `run` block is named for its criterion (`ac_012_<n>_<what>`), so the ac-trace gate finds it.
- **Policy tests** (`infra/policy/tests/test_*.py`, pytest with PyYAML, run in `infra-checks`): workflow rules (AC-012-11, AC-012-37), the image lock file (AC-012-15), the production realm (AC-012-14). Named `test_ac_012_<n>_…`.
- **Static scans:** Checkov (built-in plus `infra/policy/checkov/` custom checks: no SG ingress, IMDSv2 and hop limit 1, encrypted EBS, no `fake` backends, no inline secrets), Trivy config, TFLint, actionlint, `tofu fmt` and `validate` (AC-012-9).
- **Cost:** Infracost estimate and threshold (AC-012-10).

| AC | Tests |
|---|---|
| AC-012-1 | `test_ac_012_1_backends_use_lockfile` (parses each root module's backend block: bucket, key, `use_lockfile`, no `dynamodb_table`) |
| AC-012-2 | `test_ac_012_2_encryption_enforced` (every root module's `encryption` block: `aws_kms`, `aes_gcm`, `enforced` on state and plan, no `unencrypted` or `pbkdf2`) |
| AC-012-3, AC-012-4 | `bootstrap/tests/state.tftest.hcl` (`ac_012_3_state_bucket`, `ac_012_4_state_key_policy`) |
| AC-012-5 | `stack/tests/layers.tftest.hcl` (`ac_012_5_reads_base_through_remote_state`) |
| AC-012-6 to AC-012-8 | `bootstrap/tests/identity.tftest.hcl` (`ac_012_6_trust_policies_are_exact`, `ac_012_7_deploy_role_is_narrow`, `ac_012_8_tofu_role_boundary`, `ac_012_8_role_creation_requires_boundary`, `ac_012_8_boundary_cannot_be_removed`, `ac_012_8_boundary_covers_workload_roles`, which checks that every action in the instance, execution, task and budget action roles is allowed by `hhd-workload-boundary`) |
| AC-012-9, AC-012-10 | `test_ac_012_9_infra_checks_steps`, `test_ac_012_10_infracost_threshold` (workflow structure); the checks themselves run on the build PR |
| AC-012-11 | `test_ac_012_11_no_credentials_on_pull_requests` |
| AC-012-12 | `base/tests/ecr.tftest.hcl` (`ac_012_12_ecr_repositories`) |
| AC-012-13 | `test_ac_012_13_release_signs_and_attests` (arm64 runner, cosign sign and attest, digest-only push, no `latest`) |
| AC-012-14 | `test_ac_012_14_prod_realm_has_no_users_or_secrets`, `test_ac_012_14_keycloak_target_from_mirror_digest` |
| AC-012-15 | `test_ac_012_15_images_are_pinned_by_digest` |
| AC-012-16, AC-012-17 | `stack/tests/network.tftest.hcl` (`ac_012_16_one_public_subnet_no_nat`, `ac_012_17_no_ingress`) |
| AC-012-18 to AC-012-20 | `stack/tests/host.tftest.hcl` (`ac_012_18_imds_hardening`, `ac_012_18_standalone_instance`, which also asserts `associate_public_ip_address = true`, `ac_012_19_instance_role_scope`, which also asserts the `s3:ListBucket` prefix condition, `ac_012_20_user_data_blocks_imds`) |
| AC-012-21 to AC-012-24 | `stack/tests/services.tftest.hcl` (`ac_012_21_bridge_and_inputs`, which also asserts `keycloak` and `web` start at `desired_count = 0` with `desired_count` ignored, `ac_012_21_fargate_inputs_plan` (the same module planned with `awsvpc` and `FARGATE`), `ac_012_22_service_definitions`, `ac_012_22_admin_hostname_is_loopback`, `ac_012_23_task_hardening`, `ac_012_23_no_fake_backends`, `ac_012_24_execution_role_scope`) |
| AC-012-25, AC-012-26 | `stack/tests/data.tftest.hcl` (`ac_012_25_data_volume`), `base/tests/backup.tftest.hcl` (`ac_012_26_backup_bucket`), `stack/tests/backup.tftest.hcl` (`ac_012_26_state_manager_schedule`) |
| AC-012-27, AC-012-28 | `test_ac_012_27_stop_drains_then_dumps`, `test_ac_012_27_stop_dumps_before_destroy`, `test_ac_012_28_start_restores_first`, `test_ac_012_28_restore_only_into_empty_database` (step order and guards in the stack workflow), and `infra/aws/scripts/tests/hhd-backup.bats` (`ac_012_27_unreadable_dump_fails`, `ac_012_28_non_empty_database_is_not_restored`, `ac_012_28_newest_dump_wins`, `ac_012_28_failed_restore_leaves_database_empty`, `ac_012_28_no_dump_starts_empty`, `ac_012_28_second_database_failure_resets_first`, `ac_012_28_one_database_with_data_stops`) |
| AC-012-29 to AC-012-31 | `base/tests/secrets.tftest.hcl` (`ac_012_29_no_secret_values_in_state`, `ac_012_29_outside_keys_are_placeholders`), `test_ac_012_30_start_checks_outside_keys`, `stack/tests/services.tftest.hcl` (`ac_012_31_secrets_only_by_value_from`) |
| AC-012-32, AC-012-33 | `stack/tests/tunnel.tftest.hcl` (`ac_012_32_tunnel_ingress_and_dns`, `ac_012_32_auth_hostname_exposes_only_the_hhd_realm`), `base/tests/edge.tftest.hcl` (`ac_012_33_rate_limit_rule`) |
| AC-012-34 | `stack/tests/services.tftest.hcl` (`ac_012_34_log_groups`) |
| AC-012-35, AC-012-36 | `base/tests/budget.tftest.hcl` (`ac_012_35_budget_and_alerts`), `stack/tests/budget_action.tftest.hcl` (`ac_012_36_budget_action_stops_the_instance`) |
| AC-012-37 | `test_ac_012_37_stack_workflow_is_jon_only`, `test_ac_012_37_deploy_verifies_signatures` |
| AC-012-38 | `test_ac_012_38_runbook_sections` (the README has each "Needs Jon" heading) |

## Delta notes
- **New living spec `specs/SPEC-012-aws-stack.md`** from `specs/_template.md`, with `touches: [infra, ci]`, `trust-boundary: true`, `decisions: [Q320, Q344, …, Q358]`, these criteria, the Security table and the test map.
- **New:** `infra/aws/**`, `infra/policy/**`, `.github/workflows/infra-checks.yml`, `.github/workflows/release.yml`, `.github/workflows/aws-stack.yml`, `deploy/keycloak/hhd-realm.prod.json`, a `keycloak` target in `Dockerfile`, and Renovate config for the OpenTofu providers, the Keycloak, Postgres and cloudflared digests and the GitHub Actions used.
- **`.github/workflows/ci.yml`:** add `infra/` to the paths that aren't docs-only (it already counts as code by the allowlist; no change expected, but the builder confirms).
- **`docs/architecture.md`:** a "Running in AWS" section with the diagram above, the three services, where secrets and logs live, and the start and stop flow. **`docs/features.md`:** CHG-030 under Shipped.
- **`docs/build-journal.md`:** the milestone.
- **ADR-0003** moves from `proposed` to `accepted` when this spec is approved.

## Needs Jon
Building and testing this change needs nothing from Jon except approving this spec and merging the build PR. **Running it** needs his accounts and hands. The README (AC-012-38) will carry the exact commands; this is the list.

1. **Approve this spec** (merge this PR) and later the build PR (gated, Q77).
2. **The domain is bought** (2026-12-07): `humanhelpdesk.fyi` at Cloudflare Registrar ($5.20 a year, Q698), so the Cloudflare zone exists.
3. **AWS Organization and account** (Q347): in the existing account, AWS Organizations → Create organization. Then Add an AWS account → Create, name `hhd-prod`, with a new email address for its root user (a `+hhd-prod` alias of his own address works). Turn on MFA for the new account's root user. Jon works in `hhd-prod` by switching to the `OrganizationAccountAccessRole` role from the management account.
4. **Bootstrap** (once, from his machine, as `hhd-prod` admin): install OpenTofu 1.13; create the state key with the two `aws kms` commands in the README; then `cd infra/aws/bootstrap && tofu init && tofu apply`, followed by `tofu init -migrate-state` to move the (already encrypted) state into the new bucket. About 5 minutes; costs $1 a month (the key).
5. **GitHub repository settings** (gated, Q77): create environments `aws-infra` (required reviewer: Jon; deployment branches: `main` only) and `aws-deploy` (`main` only). Add the bootstrap's outputs as environment variables (`AWS_ACCOUNT_ID`, `AWS_ROLE_ARN`, `TF_STATE_BUCKET`, `TF_STATE_KMS_KEY_ARN`).
6. **Cloudflare API token** (dashboard → My Profile → API Tokens → Create Custom Token): Account › Cloudflare Tunnel › Edit; Zone › DNS › Edit and Zone › Zone WAF › Edit, limited to humanhelpdesk.fyi. Save it as the `aws-infra` environment secret `CLOUDFLARE_API_TOKEN`, with the account ID as variable `CLOUDFLARE_ACCOUNT_ID`.
7. **Infracost**: sign up free at infracost.io, copy the API key, and save it as the repository secret `INFRACOST_API_KEY` (free tier: 1,000 runs a month).
8. **Budget email**: save the address for budget alerts as the `aws-infra` environment secret `BUDGET_EMAIL`, and click the SNS confirmation email after `apply-base`.
9. **Outside keys**: after `apply-base`, paste each key once into its slot (`aws ssm put-parameter --name /hhd/prod/llm/openrouter-api-key --type SecureString --overwrite --value …`, and the same for the two moderation keys; Q328, Q340).
10. **Start** the stack from the `stack` workflow when D2's list is done, and approve the run. **Stop** it the same way.
11. **Later (optional):** after a month of stable running, buy a 1-year, no-upfront Compute Savings Plan for $0.0121/h in Billing → Savings Plans (Q348). About $3.43 a month saved.
