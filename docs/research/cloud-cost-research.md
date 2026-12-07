# Research spike: the cheapest way to run one HHD stack per cloud (Q287, Q295–Q304)

> **AWS first (Q320, 2026-12-04).** Jon chose to build AWS first and defer GCP and Azure. The AWS options here are superseded by a deeper, AWS-only study with prices from AWS's own Price List API: [aws-hosting.md](aws-hosting.md). See "AWS first (Q320)" at the end of this file for the summary. The GCP and Azure sections still stand for when those stacks are built.

Status: draft for decision · Researched 2026-12-03 · Prices are on-demand US East list prices in USD, at 730 hours a month. Figures from vendor pages are marked with the page. Figures from third-party trackers are marked "(3p)". Figures I couldn't confirm on a live page this time, because the page didn't render its tables, are marked "(unverified)" and should be rechecked in the Infracost estimate on the first IaC PR (Q308).

## Context

Round 16 set the budget and the shape of the clouds:

- **$50 a month covers everything** (Q305): the LLM's $15 cap (Q157) and the domain (`humanhelpdesk.fyi`, $5.20 a year, Q698) come out first. That leaves **about $34 a month for every cloud bill together**.
- **Only the active stack runs all the time** (Q42). Jon starts and stops the others himself, with no idle auto-shutdown (Q307), and no "demo" workflow (Q309). Moving humanhelpdesk.fyi to another running stack is a required capability (Q311).
- **Each stack runs what Compose runs today:** the app (API, SPA and three in-process background tasks: the moderation worker every 5 s, the hourly chat pruner, the hourly rejected-text purge), Keycloak in production mode with its own database (Q292), the status checker as a sidecar (Q294), Postgres 17, and cloudflared.
- **Public from the first deploy** (Q286), behind Cloudflare Free with one rate-limiting rule on `POST /api/*` (Q290). Images are built once and pushed to each cloud's registry (Q291). Region is US East (Q289).

Jon's answers on network, databases and backups were all "as cheap as possible". This spike answers those, and is honest where the cheapest path reverses an earlier decision.

## What one stack needs

| Component | Memory (steady) | CPU | Notes |
|---|---|---|---|
| App (Rust/Axum) | ~100 MB | Tiny | Can't scale to zero: the background tasks run inside it (Q227, Q283) |
| Keycloak 26 (JVM) | 600–900 MB with a capped heap | Spiky at startup | Keycloak's sizing guide uses ~1,250 MB for 10,000 cached sessions plus ~300 MB non-heap, and sets heap to 70% of the container limit. We'll have tens of sessions, so a 768 MB limit is a reasonable start, verified by the k6 smoke test (Q107) |
| Postgres 17 | 150–250 MB | Tiny | Two databases (`hhd`, `keycloak`), well under 1 GB of data |
| Checker | ~20 MB | Tiny | Probes the public hostname every 60 s |
| cloudflared | ~40 MB | Tiny | Outbound only |
| OS and container runtime | ~300 MB | n/a | |
| **Total** | **~1.3–1.6 GB** | **1–2 vCPU burstable** | A 2 GB machine with a 1 GB swap file fits. 4 GB is the upgrade if Keycloak runs out of memory |

The database is never idle: the moderation worker polls every 5 s and the checker writes every minute, so anything that "pauses when idle" (Aurora Serverless v2 auto-pause, Cloud Run request-based billing, Container Apps idle rates) never gets its discount.

## AWS options (us-east-1)

| Option | Monthly cost while running | Notes |
|---|---|---|
| **A1. One EC2 t4g.small (2 vCPU, 2 GB, Graviton), all containers on it, Postgres in a container on a gp3 volume, public subnet with no inbound rules** | t4g.small $12.26 ($0.0168/h, 3p) + public IPv4 $3.65 ($0.005/h, AWS) + ~18 GB gp3 ~$1.44 (unverified, $0.08/GB) + backups in S3 ~$0.01 = **~$17.40** | Instance profile gives keyless access to ECR, SSM and S3. Deploy through SSM Run Command, which is free on EC2 (AWS). Same container set as Compose |
| A2. As A1, but Postgres on RDS db.t4g.micro, single AZ | A1 without the data volume (~$16.55) + RDS $11.68 ($0.016/h, 3p) + 20 GB storage ~$2.30 (unverified, $0.115/GB) = **~$30.50** | Managed backups and patching, but uses ~90% of the $34 with no room for a second stack, staging (Q61) or base costs |
| A3. ECS on Fargate (Graviton) + RDS db.t4g.micro (Q15 as written) | One task, 1 vCPU / 2 GB: $23.64 + $5.20 (ARM $0.03238/vCPU-h, $0.00356/GB-h, 3p) + IPv4 $3.65 + RDS ~$14 = **~$46.50**. At 0.5 vCPU / 2 GB: **~$34.70** | Over budget at a size that runs Keycloak comfortably. A Fargate task can't hold Postgres (no persistent block storage), so the database must be RDS |
| A4. Lightsail Small-2GB (2 vCPU, 2 GB, 60 GB SSD, IPv4 and 3 TB transfer included) | **$12.00** flat (AWS Lightsail bundles) | Cheapest AWS box by ~$5. But Lightsail instances can't take an IAM instance profile, so pulling from ECR and reading SSM needs a **long-lived access key** on the box. That breaks Q63 (no long-lived keys) and weakens Q98 |
| A5. App Runner | Not viable | CPU is only billed, and only reliably available, while serving requests, so the 5-second worker and hourly tasks can't rely on it. No sidecars, no Keycloak alongside |
| A6. EC2 Spot t4g.small | Typically well below on-demand (Spot price history varies) | Can be interrupted at any time. Fine for a test stack Jon starts briefly, not for the active site |
| Network: NAT gateway | +$32.85 ($0.045/h, fck-nat README) | The textbook layout. Buys no protection here: nothing listens publicly with a tunnel |
| Network: fck-nat on t4g.nano | +~$3.07 + its own IPv4 $3.65 | Cheaper than a NAT gateway but still costs more than giving the one instance its own public IPv4, and adds a box to patch |
| Network: IPv6 only | Not viable | GitHub (sign-in, Q292) has no IPv6, and NAT64 on AWS needs a NAT gateway |

Free tier: Jon's AWS account predates the 15 July 2025 change, so it's on the legacy model. The 12-month trials have long expired, and new-account credits ($100–200) don't apply to existing accounts (AWS Free Tier terms; AWS What's New, July 2025). Always-free items that help: CloudWatch Logs' small free allowance and SSM Parameter Store standard parameters.

## GCP options (us-east1)

| Option | Monthly cost while running | Notes |
|---|---|---|
| **G1. One e2-small (2 vCPU shared, 2 GB), all containers on it, Postgres in a container on a persistent disk, no external IP, outbound through Cloud NAT** | e2-small ~$12.23 (3p) + ~20 GB pd-balanced ~$2.00 (unverified, $0.10/GB) + Cloud NAT gateway ~$1.02 ($0.0014/h per VM) + NAT processing ~$0.25 at ~5 GB ($0.045/GiB) (Cloud NAT pricing) = **~$15.50** | No public IP on the VM at all. The pipeline deploys through IAP TCP forwarding or a metadata-watch agent, both free. A public ephemeral IP instead of NAT is $3.65 ($0.005/h, GCP VPC pricing) |
| G2. As G1 but Postgres on Cloud SQL db-f1-micro | G1 without the data disk (~$14.50) + Cloud SQL ~$8 (3p) + 10 GB SSD ~$1.70 = **~$24** | Shared-core Cloud SQL tiers have no SLA (3p). Fits the budget, with less headroom |
| G3. The always-free e2-micro (1 GB) | **$0** for the VM (1 e2-micro per month in us-east1, 30 GB standard PD, GCP free tier) | 1 GB can't hold Keycloak plus Postgres plus the app. Useful only if Keycloak moves off the box, which Q292 rules out. Worth revisiting if Keycloak's footprint drops |
| G4. Cloud Run with one minimum instance + Cloud SQL (Q15 as written) | Instance-based billing at 1 vCPU / 2 GiB: ~$0.000018/vCPU-s + $0.000002/GiB-s (3p) ≈ $57.80, less the free allowance (240k vCPU-s, 450k GiB-s) ≈ **~$53**, + Cloud SQL ~$9.70 = **~$62** | Cloud Run needs at least 1 vCPU for 2 GiB. Request-based billing would throttle the background tasks between requests |

Free tier that helps on GCP: 30 GB of standard persistent disk, 5 GB of Cloud Storage in us-east1, 0.5 GB of Artifact Registry, 6 active Secret Manager versions and 10,000 accesses a month (GCP free features page).

## Azure options (East US)

| Option | Monthly cost while running | Notes |
|---|---|---|
| **Z1. One B1ms VM (1 vCPU, 2 GB), all containers on it, Postgres in a container on a managed disk, Standard public IP with an NSG that denies all inbound** | B1ms $15.11 ($0.0207/h, Azure Retail Prices API via 3p) + Standard static IPv4 ~$3.65 (unverified, $0.005/h) + ~32 GB Standard SSD ~$2.40 (unverified) = **~$21.20**. ACR Basic adds ~$5.01 ($0.167/day, 3p) while it exists: **~$26.20** | New VNets created after 31 March 2026 get private subnets by default and no implicit outbound access, so the VM needs an explicit outbound path. A public IP is the cheapest; a NAT gateway costs about as much as AWS's |
| Z2. As Z1 but Postgres on Flexible Server B1ms | Z1 + Flexible B1ms ~$12 (3p) + 32 GB storage ~$3.70 (unverified) = **~$42** | Over budget |
| Z3. B2ats v2 (2 vCPU, 1 GB) at $6.86 or B2pts v2 (Arm, 1 GB) at ~$6.13 (3p) | Too small | 1 GB can't hold Keycloak plus Postgres |
| Z4. B2als v2 (2 vCPU, 4 GB) | $27.45 (3p) + IP + disk ≈ **~$33.50**, ~$38.50 with ACR | The upgrade if 2 GB proves too tight, but it leaves no headroom |
| Z5. Container Apps (consumption) + Flexible Server (Q15 as written) | A replica is "active" above 0.01 vCPU or 1,000 bytes/s inbound (Microsoft Learn). Keycloak plus the worker sit near that line. Even at idle rates, ~1.5 vCPU / 3 GiB costs ~$35, and active rates are about 8 times higher for vCPU. Plus Flexible Server ~$16 = **$50+** | The free grant (180,000 vCPU-s, 360,000 GiB-s) covers about 2 days of one always-on vCPU |

Azure's 12 free months of B1s, B2pts v2 and B2ats v2 apply only to a new free account, and Jon's subscription isn't one.

## Origin lock (Q287)

| Option | Cost per running stack | Notes |
|---|---|---|
| **Cloudflare Tunnel** | **$0** (Zero Trust Free: unlimited tunnels and bandwidth, 3p summaries of Cloudflare's plans) | Outbound only, so the VM has no listening port and its security group, firewall or NSG denies all inbound. Identical on all three clouds |
| AWS ALB | ~$22.42 ($0.0225/h + an LCU, AWS ELB pricing example) | Plus a public subnet entry point to lock to Cloudflare IPs or mTLS |
| GCP external Application Load Balancer | ~$18.25 ($0.025/h for the first forwarding rule, GCP LB pricing) + $0.008/GiB processed | |
| Azure Front Door Standard | $35 base fee (Azure Front Door pricing) | Application Gateway v2 starts higher still ($0.246/h fixed in Microsoft's East US example) |
| Public IP + Cloudflare IP allowlist + Authenticated Origin Pulls | $0 extra | Works, but opens an inbound port and needs an origin certificate on each box. Weaker than a tunnel for the same price |

**The tunnel meets Q100 and is the cheapest. It's also what makes the "public subnet, no NAT" layout safe.**

## Secrets (Q303)

| Store | Cost for ~10 secrets | Notes |
|---|---|---|
| **AWS SSM Parameter Store, standard `SecureString`** | **$0** (standard parameters and standard-throughput API calls are free, AWS SSM pricing) | Encrypted with the free `aws/ssm` KMS key, scoped by IAM to the instance role |
| AWS Secrets Manager | $4.00 + $0.05 per 10,000 calls ($0.40 per secret, AWS pricing) | Adds managed rotation, which we don't need: internal secrets rotate by re-applying OpenTofu |
| **GCP Secret Manager** | ~$0.24 (6 versions free, then ~$0.06 per active version; 10,000 accesses free) | The free tier nearly covers it |
| **Azure Key Vault Standard** | Cents (operations only, no per-secret fee) | |

## OpenTofu state encryption keys (Q302)

OpenTofu's current docs (v1.13) list these key providers: PBKDF2 (passphrase), AWS KMS, GCP KMS, **Azure Key Vault ("Azure Vault")**, OpenBao and External. So every cloud can use its own key service, and no passphrase is needed anywhere.

| Key | Cost |
|---|---|
| AWS KMS customer-managed key | ~$1.00 a month + requests (unverified) |
| GCP Cloud KMS software key | ~$0.06 per active key version a month (unverified). Free with Autokey (GCP free features) |
| Azure Key Vault key (software-protected) | Cents in operations (unverified) |

## Backups (Q304)

With Postgres in a container, backups are `pg_dump` files in the stack's object storage, not managed snapshots:

- **Daily:** a systemd timer runs `pg_dump -Fc` of both databases to the bucket. A lifecycle rule deletes daily dumps after 7 days.
- **Shutdown (Q52):** stopping a stack takes a final dump, kept as the newest shutdown dump until the next start restores it and replaces it.
- **Cost:** the data is a few MB. Even at 100 MB × 8 copies, S3 ($0.023/GB, unverified), GCS (5 GB free in us-east1) or Blob storage costs **under $0.05 a month**. The buckets use the provider's default encryption at no charge.
- **Restore speed:** a few seconds for this size, so start-to-working is VM boot plus image pulls plus Keycloak startup, about 3–6 minutes. That's much faster than the 5–20 minutes managed snapshot restores take, which helps Q310's "as efficient as reasonable".

This keeps Q304 option a's promise ("up to 7 days in backups, and in a stopped stack's newest dump until it's restored"), at almost no cost.

## Fixed costs that run even when every stack is stopped (the base layer)

| Item | AWS | GCP | Azure |
|---|---|---|---|
| State storage and backup bucket | ~$0.01 | $0 (free tier) | ~$0.05 |
| State key | ~$1.00 | ~$0.06 | ~$0.01 |
| Registry | ECR ~$0.10 (0.5–1 GB at $0.10/GB, unverified) | Artifact Registry ~$0.05 (0.5 GB free) | **ACR in the stack layer**, so $0 while stopped (see below) |
| Secrets | $0 | ~$0.24 | ~$0.01 |
| Budgets and alerts | $0 | $0 | $0 |
| **Total** | **~$1.10** | **~$0.35** | **~$0.07** |

ACR Basic is billed per day (~$5 a month) whether or not anything pulls from it, so on Azure it belongs in the stack layer: created when the stack starts, filled by the deploy workflow from the signed digests, and deleted when it stops. ECR and Artifact Registry charge only for storage, so they stay in the base layer.

## Totals against the $34

| Scenario | AWS active | GCP active | Azure active |
|---|---|---|---|
| Recommended (one VM, everything on it) | ~$17.40 | ~$15.50 | ~$26.20 (with ACR) |
| + all three base layers (~$1.50) | **~$19** | **~$17** | **~$28** |
| Headroom under $34 | ~$15 | ~$17 | ~$6 |
| Managed DB instead (A2, G2, Z2) | ~$32 | ~$25.50 | ~$43.50 |
| Q15 as written (A3, G4, Z5) | ~$36–48 | ~$64 | $50+ |

The headroom pays for running a second stack for a while before a switch (Q311) and for ephemeral staging (Q61): a stack costs about $0.02–0.04 an hour.

## Conflicts with earlier decisions

- **Q15 (✅ managed serverless containers: ECS Fargate, Cloud Run, Container Apps).** None of the three fits $34 with an always-on Keycloak, a never-idle worker and a database. Cloud Run and Container Apps are over budget on compute alone. Fargate only fits at 0.5 vCPU with nothing left over. **The cheapest path replaces Q15 with one small VM per cloud running the same containers.** This needs Jon's confirmation.
- **Q36 (🟡 one managed Postgres per stack).** Postgres runs in a container on the stack's VM, with daily dumps. Managed Postgres stays the documented upgrade (A2 and G2 fit the budget; Azure's doesn't). This needs Jon's confirmation together with Q15.
- **Q98 (✅ each cloud's secret manager).** On AWS, SSM Parameter Store instead of Secrets Manager. It's AWS's other KMS-encrypted, IAM-scoped secret store, so the intent holds, and it saves ~$4 a month.
- **Q14 (✅ identical app code, only the infrastructure differs)** holds. So do Q63 (keyless pipeline and instance identities), Q86 and Q91 (state per cloud, encrypted), Q100 (tunnel), and Q97's CIS benchmarks, which now apply to the VM image too.
- **Q291 (✅ ACR).** Kept, but ACR moves to the stack layer on Azure to avoid ~$5 a month while stopped.

What would change if Jon keeps Q15: the budget would need to rise to about $50–65 a month for the clouds alone (Q305 option a, roughly), or the stack would have to drop Keycloak (Q292) or the always-on worker (Q227).

## Recommendation

**One small VM per cloud, running the same container set as Compose, behind a Cloudflare Tunnel, with no inbound access.**

- **AWS:** EC2 t4g.small (Graviton) in a public subnet, security group with no inbound rules, IMDSv2 required, instance profile, encrypted gp3 volumes, SSM Parameter Store, deploys through SSM Run Command. **~$19 a month** with all base layers.
- **GCP:** e2-small with no external IP, Cloud NAT for outbound, a service account with least privilege, Shielded VM, Secret Manager, deploys through IAP. **~$17 a month**.
- **Azure:** B1ms with a Standard public IP and an NSG denying all inbound, a managed identity, Key Vault, ACR in the stack layer, deploys through Run Command. **~$28 a month**.
- **Same everywhere:** a production Compose file (images pinned by digest, Keycloak in production mode with a capped heap and a 1 GB swap file), cloud-init to install the runtime, secrets read at boot by the instance identity into a `0600` file under `/run`, daily `pg_dump` with 7-day lifecycle, and budgets with a kill switch that stops the VM.
- **Upgrade path:** if Keycloak needs more than 2 GB, move to the 4 GB size (t4g.medium, e2-medium, B2als v2). AWS and GCP stay under $34. Azure would not: B2als v2 comes to about $38.50 with ACR, or about $40 with the base layers, so a bigger Azure VM would also mean pulling images from somewhere other than ACR, or raising the budget.

On a portfolio site this trades "idiomatic serverless per cloud" for "the same production Compose on three clouds, with idiomatic IAM, networking, secrets and budgets around it". The IaC still differs per cloud, which is where Q14 puts the difference.

## Risks

- **One VM is one failure domain.** A host failure takes down the app, Keycloak and Postgres together. Mitigations: the cloud's auto-recovery for the instance, the persistent data volume, daily dumps, and a tested restore. A portfolio site with no SLA (Q103's SLOs should be set to match).
- **We patch the OS.** Unattended security upgrades, a CIS-hardened base image (Q97), and a monthly image rebuild. Managed services would have done this for us.
- **Keycloak memory.** 2 GB is tight. Measure under the k6 smoke test before the first public deploy; resize if it swaps.
- **Burstable CPU credits.** t4g, e2 and B-series throttle or bill extra past their baseline. Our steady load is far below it; Keycloak's startup burst is short.
- **Deploys restart containers.** Expect a few seconds of downtime per deploy. Acceptable with no time target (Q310).
- **Prices drift.** Several figures are third-party or unverified because vendor pages didn't render their tables. Infracost on the first IaC PR (Q308) replaces these estimates with computed ones.
- **GitHub OAuth Apps allow one callback URL.** Under Q288 option c, the active stack's Keycloak moves between hostnames on a switch, so sign-in with GitHub needs either a GitHub App (several callback URLs) or one OAuth App per hostname. Decide in the sign-in IaC change.

## Sources

All accessed 2026-12-03.

- AWS Lightsail bundles: https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html
- AWS Fargate pricing: https://aws.amazon.com/fargate/pricing/ ; third-party rate table (July 2026): https://www.factualminds.com/tools/aws-fargate-pricing-calculator/
- AWS RDS for PostgreSQL pricing: https://aws.amazon.com/rds/postgresql/pricing/ ; db.t4g.micro (3p): https://sparecores.com/database/aws/db.t4g.micro , https://www.bytebase.com/dbcost/rds/instance/db.t4g.micro/
- EC2 t4g.small (3p): https://www.economize.cloud/resources/aws/pricing/ec2/t4g.small/ , https://calculator.holori.com/aws/ec2/t4g.small/us-east-1
- AWS public IPv4 charge: https://aws.amazon.com/blogs/aws/new-aws-public-ipv4-address-charge-public-ip-insights/
- AWS Free Tier change, July 2025: https://aws.amazon.com/about-aws/whats-new/2025/07/aws-free-tier-credits-month-free-plan ; terms: https://aws.amazon.com/free/terms
- AWS Systems Manager pricing (Parameter Store, Run Command): https://aws.amazon.com/systems-manager/pricing/
- AWS Secrets Manager pricing: https://aws.amazon.com/secrets-manager/pricing/
- AWS Elastic Load Balancing pricing: https://aws.amazon.com/elasticloadbalancing/pricing/
- fck-nat: https://github.com/AndrewGuenther/fck-nat
- GCP free features: https://docs.cloud.google.com/free/docs/free-cloud-features
- GCP external IP pricing change: https://cloud.google.com/vpc/pricing-announce-external-ips
- GCP Cloud NAT pricing: https://cloud.google.com/nat/pricing
- GCP Cloud Run pricing: https://cloud.google.com/run/pricing
- GCP Cloud SQL db-f1-micro (3p): https://www.bytebase.com/dbcost/cloudsql/instance/db-f1-micro/
- GCP e2-small (3p): https://cloudprice.net/gcp/compute/instances/e2-small
- GCP Cloud Load Balancing pricing: https://cloud.google.com/load-balancing/pricing
- Azure VM prices (3p, from the Azure Retail Prices API): https://www.azurespeed.com/AzureVmPricing/Standard_B1ms , https://www.economize.cloud/resources/azure/pricing/virtual-machine/b2atsv2/ , https://www.economize.cloud/resources/azure/pricing/virtual-machine/b2alsv2/
- Azure Database for PostgreSQL Flexible Server B1ms (3p): https://www.bytebase.com/dbcost/azure-flexible/instance/B1ms/
- Azure Container Apps billing: https://learn.microsoft.com/azure/container-apps/billing
- Azure Container Registry tiers: https://learn.microsoft.com/azure/container-registry/container-registry-skus
- Azure default outbound access: https://learn.microsoft.com/azure/virtual-network/ip-services/default-outbound-access
- Azure Front Door pricing: https://learn.microsoft.com/azure/frontdoor/understanding-pricing ; Application Gateway: https://learn.microsoft.com/azure/application-gateway/understanding-pricing
- Cloudflare rate limiting rules (Free: 1 rule, 10 s period): https://developers.cloudflare.com/waf/rate-limiting-rules/
- Cloudflare Tunnel free: https://blog.cloudflare.com/tunnel-for-everyone ; Zero Trust plans (3p summary): https://tech-insider.org/cloudflare-tunnel-setup-2026-homelab/
- OpenTofu state encryption key providers (docs v1.13): https://opentofu.org/docs/language/state/encryption/
- Keycloak memory and CPU sizing: https://www.keycloak.org/26.7/high-availability/multi-cluster/concepts-memory-and-cpu-sizing

## AWS first (Q320)

Added 2026-12-04. Jon (Round 17): "for now, lets just focus on building out AWS first. We want to research the most cost effective way to do this. Remember - this will be low traffic for now. We can make sure we do it with scaling in mind, but it will likely never be scaled up."

The full study is [aws-hosting.md](aws-hosting.md). In short:

- **Recommended:** ECS on one standalone EC2 t4g.small (Graviton, bridge networking), with Postgres 17 as its own ECS service on an encrypted gp3 volume and daily dumps to S3, behind a Cloudflare Tunnel, in a public subnet with no inbound rules and no NAT. **About $20.24 a month on-demand**, about $16.81 with a 1-year Compute Savings Plan, and about $8 in December 2026 while the t4g.small free trial lasts. About $1.13 a month while the stack is stopped.
- **Why ECS on EC2 rather than plain Compose (A1 above):** the same price, but the task definitions are what moves to Fargate later, ECS injects secrets from Parameter Store and ships logs, and deploys are an API call. RDS and Fargate become module swaps with no app change.
- **Corrections to the AWS figures above,** now from AWS's Price List API: gp3 is $0.08/GB-month (confirmed), the ECS-optimized root volume is 30 GiB ($2.40), RDS db.t4g.micro is $0.016/h ($11.68) with storage at $0.115/GB-month, and KMS is $1.00 a key a month. App Runner (A5) closed to new customers on 30 April 2026. The t4g.small free trial runs to 31 December 2026 for existing accounts.
- **Upgrade path:** t4g.medium (~$32.51), then RDS (~$33.42), then Fargate (~$36–48), each a change in `infra/aws/stack` only.
- **GCP and Azure are deferred, not cancelled.** Their Round 16 rows (Q297–Q300) stand for when they're built.
