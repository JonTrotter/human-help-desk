# Research: the most cost-effective way to run HHD on AWS (Q320)

Status: draft for decision · Researched 2026-12-04 · Region us-east-1 · On-demand list prices in USD at 730 hours a month unless marked.

Jon's direction (Q320, Round 17): "for now, lets just focus on building out AWS first. We want to research the most cost effective way to do this. Remember - this will be low traffic for now. We can make sure we do it with scaling in mind, but it will likely never be scaled up."

This goes deeper than the AWS part of [cloud-cost-research.md](cloud-cost-research.md) (2026-12-03), which had several figures from third-party trackers or marked "unverified". **Every price below comes from AWS's own Price List API** (`pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/us-east-1/index.json` and the Savings Plans price list), downloaded 2026-12-04, unless it's marked otherwise. Each offer file's publication date is in "Sources".

## What has to run

Unchanged from the cost research: the app (API, SPA and three in-process background tasks, so it can't scale to zero), Keycloak 26 in production mode with its own database (Q292), the checker as a sidecar (Q294), Postgres 17, and cloudflared (Q287). Steady memory is about 1.3–1.6 GB, so **2 GB is the smallest machine that fits**. The worker polls every 5 seconds and the checker writes every minute, so nothing is ever idle long enough for "pay per request" or "pause when idle" pricing to help.

## Prices (AWS Price List API, us-east-1)

| Item | Price | Per month | Notes |
|---|---|---|---|
| EC2 t4g.micro (2 vCPU, 1 GB) | $0.0084/h | $6.13 | Too small: 1 GB can't hold Keycloak and Postgres |
| **EC2 t4g.small (2 vCPU, 2 GB)** | **$0.0168/h** | **$12.26** | **Free for up to 750 h/month until 31 Dec 2026** (AWS T4g page), for new and existing customers. 27 days remain, and AWS has extended the trial every year since 2020. Don't budget on it |
| EC2 t4g.medium (2 vCPU, 4 GB) | $0.0336/h | $24.53 | The upgrade if Keycloak needs more memory |
| t4g.small, Compute Savings Plan, 1 yr, no upfront | $0.0121/h | $8.83 | 28% off. Also covers Fargate and any instance family, so it survives an upgrade |
| t4g.small, EC2 Instance Savings Plan, 1 yr, no upfront | $0.0105/h | $7.67 | 38% off, but locked to the t4g family in us-east-1 |
| t4g.small, EC2 Instance Savings Plan, 3 yr, all upfront | $0.0063/h | $4.60 | 62% off, $165.56 paid up front. Too long a bet for a portfolio site |
| Public IPv4 address (in use or idle) | $0.005/h | $3.65 | Per address. Lightsail bundles include one |
| EBS gp3 | $0.08/GB-month (AWS EBS pricing page) | 30 GiB root $2.40, 10 GiB data $0.80 | 3,000 IOPS and 125 MB/s included. The ECS-optimized AL2023 AMI's root volume is 30 GiB |
| RDS PostgreSQL db.t4g.micro, Single-AZ | $0.016/h | $11.68 | Plus storage |
| RDS PostgreSQL db.t4g.small, Single-AZ | $0.032/h | $23.36 | |
| RDS gp3 or gp2 storage | $0.115/GB-month | 20 GB minimum: $2.30 | Backup storage up to the database size is free; beyond it $0.095/GB-month |
| Fargate, Arm (Graviton) | $0.03238 per vCPU-h, $0.00356 per GB-h | 1 vCPU / 2 GB: $28.84; 0.5 vCPU / 2 GB: $17.02 | x86 is $0.04048 and $0.004445 |
| Fargate Spot, Arm | Variable | About 70% below on-demand (3p, Classmethod) | Supported since September 2024 (AWS What's New). Interrupted with 2 minutes' notice |
| Lightsail 2 GB instance (2 vCPU, 60 GB SSD, 3 TB transfer, IPv4) | $0.01612/h | $11.77 (billed as $12) | IPv6-only bundle $9.81, but GitHub has no IPv6 (cost research) |
| Lightsail 4 GB instance | $0.03225/h | $23.54 | |
| Lightsail container service, Medium (1 vCPU, 2 GB) | $0.05376/h | $39.25 | Micro (0.25 vCPU, 1 GB) is $9.81 but too small |
| Lightsail managed database, 1 GB standard | $0.02016/h | $14.72 | 2 GB is $29.43 |
| App Runner | $0.064 per vCPU-h, $0.007 per GB-h | n/a | **Closed to new customers on 30 April 2026** (AWS App Runner availability change). AWS points to ECS Express Mode |
| Application Load Balancer | $0.0225/h + $0.008 per LCU-h | ~$22 | Needed by ECS Express Mode. Not needed with a Cloudflare Tunnel |
| ECR storage | $0.10/GB-month | ~$0.10 for ~1 GB | ECR's own managed signing is $0.02 per signature; we sign with cosign instead (free) |
| S3 Standard | $0.023/GB-month; $0.005 per 1,000 PUTs | ~$0.03 | State, plans and 8 dumps of a few MB |
| KMS customer-managed key | $1.00 per key version a month; $0.03 per 10,000 requests | $1.00 | The state key (Q302). The first 20,000 requests a month are free |
| SSM Parameter Store, standard parameters | Free | $0 | Advanced parameters are $0.05 each a month; we need none |
| Secrets Manager | $0.40 per secret a month; $0.05 per 10,000 calls | ~$4.00 for 10 | Not needed (Q303) |
| CloudWatch Logs, Standard | $0.50/GB ingested; $0.03/GB-month stored | $0 under 5 GB | 5 GB a month of ingestion, archive and Insights scans is always free (CloudWatch pricing page) |
| CloudWatch alarms | $0.10 per alarm-month | $0 | 10 alarms are always free; we need none at launch |
| Data transfer out to the internet | $0.09/GB after the free tier | $0 | 100 GB a month is free across AWS. A low-traffic site with Cloudflare caching static files stays well under it |
| AWS Budgets | Free | $0 | Budgets without actions are free, and the first two action-enabled budgets are free (AWS Budgets pricing) |
| ECS control plane on EC2 | Free | $0 | You pay only for the instance. ECS Managed Instances adds a management fee and isn't needed |

## Free tier on Jon's account

- **Legacy Free Tier:** Jon's account predates 15 July 2025, so it's on the legacy model. Its 12-month offers (750 h of t2/t3.micro, 750 h of RDS db.t4g.micro, 30 GB of EBS) ran for 12 months from sign-up and have expired. RDS's page: free "up to 12 months after your sign-up date".
- **New Free Tier credits ($100 to $200) are for new customers only.** A new standalone account would get them, but "when your account joins an AWS Organization … your Free Tier credits expire immediately" (AWS Free Tier FAQ). Q62 wants one account per environment inside an Organization, so the credits don't help.
- **Always-free items that apply:** 5 GB of CloudWatch Logs, 10 alarms, 100 GB of data transfer out, 20,000 KMS requests, SSM Parameter Store standard parameters, two action-enabled budgets.
- **The t4g.small trial** (750 h a month until 31 Dec 2026) is the one promotion that applies to existing accounts. It's shared across the Organization.

## Options, ranked

All totals include the base layer (state key, state and backup bucket, ECR: about $1.13 a month) and assume one always-on production stack.

| Rank | Option | Monthly (on-demand) | With a 1-yr Compute Savings Plan | Verdict |
|---|---|---|---|---|
| **1** | **ECS on one EC2 t4g.small (bridge networking), Postgres 17 as its own ECS service on an encrypted gp3 volume, Cloudflare Tunnel, public subnet, no NAT** | **~$20.24** | **~$16.81** | **Recommended.** Same cost as a plain VM. ECS task definitions are the unit that moves to Fargate later |
| 2 | The same box running a production `compose.yaml` through SSM Run Command (the 2026-12-03 recommendation, A1) | ~$20.24 | ~$16.81 | Simplest, but moving to Fargate or RDS later means rewriting Compose into task definitions, and deploys are shell scripts |
| 3 | Lightsail 2 GB instance with Compose | ~$12.90 | No Savings Plans for Lightsail | Cheapest by ~$4–7. But no instance profile (the only documented role for Lightsail is for container services), so pulling from ECR and reading SSM needs a long-lived access key on the box, which breaks Q63. Budget actions can't stop it, so the kill switch needs a Lambda. No module swap to Fargate or RDS: it's a separate product |
| 4 | Option 1 with RDS db.t4g.micro instead of the Postgres container | ~$33.42 | ~$30.00 | Managed backups and patching, but 98% of the $34 cloud budget (Q305) for a database with a few MB of data. Stays the documented upgrade |
| 5 | ECS on Fargate (Arm) + RDS db.t4g.micro (Q15 as written) | 0.5 vCPU / 2 GB: ~$35.78. 1 vCPU / 2 GB: ~$47.60 | ~20% less on Fargate | Over budget at a size that runs Keycloak comfortably. Each Fargate task in a public subnet needs its own public IPv4 ($3.65) |
| 6 | Fargate Spot (Arm) + RDS | ~$27 (3p Spot discount) | n/a | Cheap, but the only production site would be interrupted at random. Fine later for short-lived staging stacks (Q61) |
| 7 | Lightsail container service (Medium) + Lightsail database (1 GB) | ~$54 | n/a | Over budget |
| 8 | ECS Express Mode (Fargate + ALB) | Fargate + ~$22 for the ALB | n/a | Over budget; the ALB does nothing a tunnel doesn't (Q287) |
| 9 | App Runner | n/a | n/a | Closed to new customers since 30 April 2026. CPU is only reliably available while serving requests, which the background tasks can't live with |

### The recommended stack, line by line

| Item | Per month |
|---|---|
| EC2 t4g.small, on-demand (ECS-optimized Amazon Linux 2023, arm64) | $12.26 |
| Public IPv4 address | $3.65 |
| EBS gp3, 30 GiB root (encrypted) | $2.40 |
| EBS gp3, 10 GiB Postgres data volume (encrypted) | $0.80 |
| KMS key for OpenTofu state (Q302) | $1.00 |
| ECR, ~1 GB with a lifecycle rule | $0.10 |
| S3: state, plans and dumps | ~$0.03 |
| CloudWatch Logs (under the 5 GB free allowance, 14-day retention) | $0 |
| SSM Parameter Store standard `SecureString` (Q303) | $0 |
| Data transfer out (under 100 GB) | $0 |
| Budgets, alerts and the budget action (Q306) | $0 |
| ECS, SSM Run Command and State Manager | $0 |
| **Total, on-demand** | **~$20.24** |
| With a 1-yr no-upfront Compute Savings Plan on the instance | ~$16.81 |
| While the t4g.small trial lasts (to 31 Dec 2026) | ~$7.98 |
| Stack stopped (base layer only) | ~$1.13 |

That leaves about $14 a month of the $34 (Q305) for GCP or Azure later, a staging stack, a bigger instance, or log overruns.

### Why ECS on EC2 instead of plain Compose

Both cost the same, because ECS on EC2 charges nothing beyond the instance. ECS wins on "scaling in mind":

- **The task definition is the portable unit.** Moving to Fargate later is a capacity and networking change in the IaC (bridge to `awsvpc`, an EC2 capacity provider to `FARGATE`), not an app change: the same images, the same environment variables, the same secrets.
- **Secrets are injected by ECS** from SSM Parameter Store through the task execution role (`secrets.valueFrom`), so there's no boot script writing a secrets file and no long-lived credentials anywhere.
- **Logs go to CloudWatch** through the `awslogs` driver, with no agent to install.
- **Deploys are an API call** (`ecs:UpdateService` with a new task definition revision pinned by digest), with health checks, restart on failure and a deployment circuit breaker, instead of a shell script over SSM.
- **RDS is a module swap.** The `db` service and its volume are one module; replacing it with an `rds` module changes `DATABASE_URL` and `KC_DB_URL` in SSM and nothing in the app.

Costs of choosing ECS: more IAM (instance role, task execution role, task roles), and ECS's agent takes about 50 MB of the 2 GB.

**Networking detail.** On EC2, `awsvpc` tasks never get public IP addresses, so they'd need a NAT gateway ($33 a month) to reach the internet (ECS outbound networking docs). So tasks use **bridge** networking, which shares the instance's public IPv4 for outbound traffic. In bridge mode the containers must be kept away from the instance's own credentials: IMDSv2 required with a hop limit of 1, plus an `iptables` rule dropping `docker0` traffic to `169.254.169.254` (AWS knowledge center; Latacora, October 2025, found the hop limit alone blocks bridge tasks but recommends the firewall rule too). Containers get their own task-role credentials from the ECS agent's endpoint, which still works.

**A standalone instance, not an Auto Scaling group.** A budget action that stops an instance in an Auto Scaling group just gets it restarted or replaced (AWS Budgets docs). A single instance with EC2's default automatic recovery is enough for one box, and lets the kill switch work without a Lambda (Q306).

**Arm64 images.** t4g is Graviton, so the release images must be `linux/arm64`. GitHub's arm64 runners (`ubuntu-24.04-arm`) are free and unlimited for public repositories (GitHub changelog, GA August 2025), so the images build natively instead of under QEMU. Keycloak, Postgres, cloudflared and distroless all publish arm64 images.

### Upgrade path (scaling in mind)

Each step is a module swap or a variable change in `infra/aws/stack`, with no app change, applied through the gated pipeline:

| Step | Trigger | Change | New monthly total (on-demand) |
|---|---|---|---|
| 0 | Launch | Recommended stack | ~$20.24 |
| 1 | Keycloak swaps or is killed for memory under the k6 smoke test (Q107) | `instance_type = "t4g.medium"` | ~$32.51 (~$25.65 with a Compute Savings Plan) |
| 2 | Someone wants managed backups, point-in-time restore or patching | Replace the `postgres_on_ec2` module with an `rds` module (db.t4g.micro, 20 GB gp3, private subnets, no public access); restore from the newest dump | ~$33.42 |
| 3 | Real traffic, or a need to survive an instance failure | Replace the EC2 capacity provider with Fargate (Arm) and `awsvpc`; RDS from step 2 | ~$36–48; a Compute Savings Plan bought earlier keeps applying |
| 4 | More than one app replica | Run several `web` tasks; each one's cloudflared sidecar joins the same tunnel, which spreads traffic across them, so still no load balancer | Per task. **Needs a check first:** the in-process background tasks (moderation worker, pruner, purger) must be safe with two copies running. That may be an app change |

### Savings Plan advice

Buy nothing at launch. The t4g.small trial covers December 2026, and the first month shows whether 2 GB is enough. After the first month of stable running, a **1-year, no-upfront Compute Savings Plan at $0.0121/h** (about $8.83 a month, $106 a year) saves about $3.43 a month on the instance. Compute is better than an EC2 Instance Savings Plan ($0.0105/h) here because it also covers t4g.medium and Fargate, which are the upgrade path. It's a billing purchase, not IaC, so it's Jon's call and his click.

## Risks

- **One instance is one failure domain**, the same as the cost research. EC2 automatic recovery, a separate data volume, daily dumps and a tested restore are the mitigations.
- **The t4g.small trial ends 31 December 2026**, so January's bill is the first real one.
- **CloudWatch Logs past 5 GB.** Keycloak and the app at `info` should be well under it, but a noisy loop could cost $0.50 per GB. A 14-day retention, no debug logging in production, and the budget alerts cover it. Check the first week's ingestion.
- **ECS in bridge mode needs inter-service addresses.** The app reaches Keycloak and Postgres through the bridge gateway (`172.17.0.1`), which the stack module sets in the environment. On Fargate the addresses change, in IaC only.
- **Prices drift.** Infracost on every IaC PR (Q308) recomputes these numbers.

## Sources

All accessed 2026-12-04.

- AWS Price List API, bulk offer files for us-east-1 (Lightsail, ECR, Secrets Manager, KMS, CloudWatch, App Runner, ECS and Fargate, S3, Systems Manager, VPC public IPv4, RDS, Data Transfer), with publication dates from 2026-09-11 (App Runner) to 2026-12-03 (ECR): https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/index.json
- EC2 on-demand Linux prices, us-east-1 (published 2026-12-03): https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/US%20East%20(N.%20Virginia)/Linux/index.json
- Savings Plans price list, us-east-1 (version 2026-12-01): https://pricing.us-east-1.amazonaws.com/savingsPlan/v1.0/aws/AWSComputeSavingsPlan/current/region_index.json
- EBS pricing (gp3 $0.08/GB-month, included IOPS): https://aws.amazon.com/ebs/pricing/
- T4g free trial to 31 Dec 2026: https://aws.amazon.com/ec2/instance-types/t4/
- App Runner availability change (closed to new customers 30 April 2026): https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html
- ECS Express Mode: https://aws.amazon.com/about-aws/whats-new/2025/11/announcing-amazon-ecs-express-mode
- Fargate Spot on Graviton: https://aws.amazon.com/about-aws/whats-new/2024/09/amazon-ecs-graviton-based-spot-compute-fargate ; Spot discount (3p): https://dev.classmethod.jp/articles/amazon-ecs-graviton-based-spot-compute-fargate
- ECS outbound networking (awsvpc on EC2 has no public IPs): https://docs.aws.amazon.com/AmazonECS/latest/developerguide/networking-outbound.html
- ECS-optimized AMIs (30 GiB root volume): https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs-optimized_AMI.html
- Blocking container access to instance metadata: https://repost.aws/knowledge-center/ecs-container-ec2-metadata ; https://www.latacora.com/blog/2025/10/02/ecs-on-ec2-covering-gaps-in-imds-hardening/ ; task roles: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-iam-roles.html
- Lightsail ECR access (container services only): https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-container-service-ecr-private-repo-access.html
- AWS Budgets pricing and actions (stop EC2 or RDS instances; Auto Scaling caveat): https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/ ; https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-controls.html
- CloudWatch pricing (5 GB logs free): https://aws.amazon.com/cloudwatch/pricing/
- Legacy Free Tier: https://aws.amazon.com/free/legacy/free-tier-faqs ; RDS free tier: https://aws.amazon.com/rds/free ; new Free Tier and Organizations: https://aws.amazon.com/free/faqs/
- GitHub arm64 runners for public repositories: https://github.blog/changelog/2025-08-07-arm64-hosted-runners-for-public-repositories-are-now-generally-available/
- OpenTofu S3 backend (`use_lockfile`, v1.13 docs): https://opentofu.org/docs/language/settings/backends/s3/ ; state encryption (`aws_kms` key provider, `enforced`): https://opentofu.org/docs/language/state/encryption/
