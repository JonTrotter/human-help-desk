---
status: proposed
date: 2026-12-04
decision-makers: Jon (human, approves with CHG-030's spec, Q73), Claude (author)
---

# 0003: Host the AWS stack on ECS, on one EC2 t4g.small, with Postgres in a container

## Context and problem statement

Q15 chose managed serverless containers (ECS Fargate on AWS) and Q36 a managed Postgres per stack. Round 16 then fixed the money: $50 a month for everything, which leaves about $34 for every cloud bill together (Q305). With an always-on Keycloak (Q292) and an app whose background tasks never let it idle (Q227), Fargate plus RDS doesn't fit. In Round 17 Jon chose AWS first (Q320): "We want to research the most cost effective way to do this. Remember - this will be low traffic for now. We can make sure we do it with scaling in mind, but it will likely never be scaled up."

So: what runs the AWS stack (the app, Keycloak, the checker, Postgres 17 and cloudflared) for the least money, without closing the road to Fargate and RDS?

## Decision drivers

- Lowest monthly cost for a low-traffic, always-on site, in us-east-1 (Q289), well under $34.
- No long-lived credentials anywhere: the pipeline and the workload use federated or instance identities (Q63, Q98).
- Origins accept traffic only from Cloudflare (Q100), which the tunnel already gives (Q287).
- Identical app code on every stack (Q14): any later move must be infrastructure-only.
- A budget kill switch that can actually stop spending (Q306).

## Considered options

Prices are AWS Price List API figures from 2026-12-04, monthly at 730 hours, including the ~$1.13 base layer. Details in `docs/research/aws-hosting.md`.

1. **ECS on one standalone EC2 t4g.small, bridge networking, Postgres as an ECS service on its own gp3 volume:** ~$20.24 (~$16.81 with a 1-year Compute Savings Plan).
2. **The same instance running Docker Compose through SSM Run Command:** ~$20.24.
3. **Lightsail 2 GB instance running Compose:** ~$12.90.
4. **Option 1 with RDS db.t4g.micro:** ~$33.42.
5. **ECS on Fargate (Arm) with RDS (Q15 as written):** ~$35.78 at 0.5 vCPU, ~$47.60 at 1 vCPU.
6. **App Runner, ECS Express Mode, Lightsail containers:** App Runner closed to new customers on 30 April 2026; Express Mode needs an ALB (~$22 more); Lightsail containers plus database are ~$54.

## Decision outcome

Option 1 (Q345, Q346), because it costs the same as the cheapest option that keeps Q63, and it's the only cheap one whose IaC can move to Fargate and RDS by swapping modules.

- **Compute:** ECS cluster with one standalone EC2 t4g.small (ECS-optimized Amazon Linux 2023, arm64) in a public subnet with a public IPv4 and no NAT. Not an Auto Scaling group, so an AWS Budgets action can stop it. Three ECS services in bridge mode: `db` (Postgres 17), `keycloak`, and `web` (app with the checker and cloudflared as sidecars).
- **Data:** Postgres data on a separate encrypted 10 GiB gp3 volume. Daily `pg_dump` to S3 with 7-day retention, plus a shutdown dump restored at start (Q52, Q304).
- **Isolation:** no inbound rules; no SSH; SSM Session Manager only. Containers can't reach the instance's credentials (IMDSv2, hop limit 1, and an `iptables` drop). Each task has its own role.
- **Secrets:** SSM Parameter Store `SecureString`, injected by ECS. Generated secrets never enter OpenTofu state (Q352).
- **Money:** on-demand at launch. A 1-year Compute Savings Plan after a month of stable running (Q348). A $34 budget whose action stops the instance at 100% (Q354).

### Consequences

- Good: about $20 a month on-demand, $17 with a Savings Plan, $1.13 stopped. Keyless everywhere. Same images and environment as Compose. The upgrade path is a variable change (t4g.medium), then a module swap (RDS), then a capacity swap (Fargate, `awsvpc`), with no app changes.
- Good: ECS gives health-checked deploys by API, restarts, logs to CloudWatch and secrets injection, so there are no hand-written deploy scripts on the box.
- Bad: one instance is one failure domain for the app, Keycloak and the data. Mitigated by EC2 automatic recovery, a separate data volume, daily dumps and a tested restore. Portfolio site, no SLA.
- Bad: we own OS patching (fresh AMI on each start, monthly replacement) and Postgres upgrades, which RDS would have done.
- Bad: bridge mode needs services to find each other through the Docker bridge gateway, which the stack module sets. Fargate would change those addresses (IaC only).
- Bad: images must be `linux/arm64`. Built natively on GitHub's free arm64 runners.
- Neutral: more than one app replica (step 4 of the upgrade path) needs the in-process background tasks checked for running twice. That may be an app change, and it's out of scope until traffic demands it.

### Confirmation

CHG-030 (SPEC-012) builds this. Its `tofu test` suites assert the shape at plan time (no ingress, IMDSv2 and hop limit 1, encrypted volumes, standalone instance, task networking, roles), Checkov and Trivy scan it, and Infracost's estimate on the build PR should land within 10% of the ~$20.24 above. The k6 smoke test (Q107) confirms that 2 GB is enough before the first public deploy.

## More information

- Research: `docs/research/aws-hosting.md`; earlier multi-cloud study: `docs/research/cloud-cost-research.md`.
- Decisions: Q14, Q15, Q36, Q42, Q52, Q62, Q63, Q86, Q91, Q98, Q100, Q287, Q291, Q295, Q296, Q301–Q306, Q320, Q344–Q358.
- Revisit when traffic grows, when a second cloud needs part of the $34, or if AWS ends the t4g line or changes ECS on EC2 pricing.
