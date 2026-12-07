data "aws_caller_identity" "current" {}

locals {
  services = ["db", "keycloak", "web"]
  repos    = ["hhd/app", "hhd/checker", "hhd/keycloak", "mirror/keycloak", "mirror/postgres", "mirror/cloudflared"]
  internal_secrets = {
    "db/password"             = "Postgres superuser"
    "db/app-password"         = "the app's database login"
    "db/keycloak-password"    = "Keycloak's database login"
    "db/checker-password"     = "the checker's database login"
    "keycloak/admin-password" = "Keycloak's bootstrap admin"
    "oidc/client-secret"      = "the hhd-web OIDC client"
  }
  outside_keys = ["moderation/typesafe-api-key", "moderation/openai-api-key", "llm/openrouter-api-key"]
  images       = ["app", "checker", "keycloak", "postgres", "cloudflared"]
}

# ---- ECR (AC-012-12) ----
resource "aws_ecr_repository" "this" {
  for_each             = toset(local.repos)
  name                 = each.value
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
}

resource "aws_ecr_lifecycle_policy" "this" {
  for_each   = aws_ecr_repository.this
  repository = each.value.name
  policy = jsonencode({ rules = [{
    # Each release pushes an image plus cosign's .sig and .att, so 30 artifacts keep about ten releases: the running
    # digest and the one the circuit breaker rolls back to always survive (PR #72 review).
    rulePriority = 1, description = "Keep the newest 30 artifacts (about ten signed releases)",
    selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 },
    action       = { type = "expire" }
  }] })
}

# ---- Parameter Store (AC-012-29, AC-012-31) ----
ephemeral "random_password" "internal" {
  for_each = local.internal_secrets
  length   = 32
  special  = false
}

resource "aws_ssm_parameter" "internal" {
  for_each         = local.internal_secrets
  name             = "/hhd/prod/${each.key}"
  description      = "Generated secret for ${each.value}"
  type             = "SecureString"
  tier             = "Standard"
  key_id           = "alias/aws/ssm"
  value_wo         = ephemeral.random_password.internal[each.key].result
  value_wo_version = 1
}

# Connection strings carry a password, so they're secrets too. Written in the same apply as the passwords.
# The app connects as hhd_app, never as the superuser hhd (db-init creates the login; see modules/postgres_on_ec2).
resource "aws_ssm_parameter" "database_url" {
  for_each         = { "db/app-url" = ["hhd_app", "db/app-password"], "db/checker-url" = ["hhd_checker", "db/checker-password"] }
  name             = "/hhd/prod/${each.key}"
  description      = "Connection string for the ${each.value[0]} login"
  type             = "SecureString"
  tier             = "Standard"
  key_id           = "alias/aws/ssm"
  value_wo         = "postgres://${each.value[0]}:${ephemeral.random_password.internal[each.value[1]].result}@172.17.0.1:5432/hhd"
  value_wo_version = 1
}

resource "aws_ssm_parameter" "outside" {
  for_each = toset(local.outside_keys)
  name     = "/hhd/prod/${each.value}"
  type     = "SecureString"
  tier     = "Standard"
  key_id   = "alias/aws/ssm"
  value    = "unset"
  lifecycle { ignore_changes = [value] }
}

# Image digests: only the release workflow writes these (AC-012-37).
resource "aws_ssm_parameter" "image" {
  for_each = toset(local.images)
  name     = "/hhd/prod/images/${each.value}"
  type     = "String"
  value    = "unset"
  lifecycle { ignore_changes = [value] }
}

# ---- Backups (AC-012-26) ----
# No EBS snapshot in the account can be shared publicly (the data volume holds every password hash).
resource "aws_ebs_snapshot_block_public_access" "this" {
  state = "block-all-sharing"
}

resource "aws_s3_bucket" "backup" {
  bucket = "hhd-backups-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "backup" {
  bucket                  = aws_s3_bucket.backup.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "backup" {
  bucket = aws_s3_bucket.backup.id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backup" {
  bucket = aws_s3_bucket.backup.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_versioning" "backup" {
  bucket = aws_s3_bucket.backup.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_lifecycle_configuration" "backup" {
  bucket = aws_s3_bucket.backup.id
  rule {
    id     = "expire-daily"
    status = "Enabled"
    filter { prefix = "daily/" }
    expiration { days = 7 }
    noncurrent_version_expiration { noncurrent_days = 7 }
  }
  rule {
    id     = "expire-old-shutdown-versions"
    status = "Enabled"
    filter { prefix = "shutdown/" }
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}

resource "aws_s3_bucket_policy" "backup" {
  bucket = aws_s3_bucket.backup.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport", Effect = "Deny", Principal = "*", Action = "s3:*",
      Resource  = [aws_s3_bucket.backup.arn, "${aws_s3_bucket.backup.arn}/*"],
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
}

# ---- Logs (AC-012-34) ----
resource "aws_cloudwatch_log_group" "service" {
  for_each          = toset(local.services)
  name              = "/hhd/prod/${each.value}"
  retention_in_days = 14
}

# ---- Budget (AC-012-35) ----
resource "aws_sns_topic" "budget" {
  name              = "hhd-budget"
  kms_master_key_id = "alias/aws/sns"
}

resource "aws_sns_topic_policy" "budget" {
  arn = aws_sns_topic.budget.arn
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "BudgetsPublish", Effect = "Allow", Principal = { Service = "budgets.amazonaws.com" },
      Action    = "SNS:Publish", Resource = aws_sns_topic.budget.arn,
      Condition = { StringEquals = { "aws:SourceAccount" = data.aws_caller_identity.current.account_id } }
    }]
  })
}

resource "aws_sns_topic_subscription" "budget" {
  topic_arn = aws_sns_topic.budget.arn
  protocol  = "email"
  endpoint  = var.budget_email
}

resource "aws_budgets_budget" "monthly" {
  name         = "hhd-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_limit_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = [["ACTUAL", 50], ["ACTUAL", 80], ["ACTUAL", 100], ["FORECASTED", 100]]
    content {
      comparison_operator       = "GREATER_THAN"
      notification_type         = notification.value[0]
      threshold                 = notification.value[1]
      threshold_type            = "PERCENTAGE"
      subscriber_sns_topic_arns = [aws_sns_topic.budget.arn]
    }
  }
}

# ---- Edge: the zone's one rate-limiting rule (AC-012-33) ----
data "cloudflare_zone" "this" {
  filter = { name = var.zone_name }
}

resource "cloudflare_ruleset" "rate_limit" {
  zone_id = data.cloudflare_zone.this.zone_id
  name    = "hhd-rate-limit"
  kind    = "zone"
  phase   = "http_ratelimit"
  rules = [{
    description = "POST /api/* and Keycloak's login form and token endpoint, per IP"
    expression  = "(http.request.method eq \"POST\" and (starts_with(http.request.uri.path, \"/api/\") or starts_with(http.request.uri.path, \"/realms/hhd/login-actions/\") or starts_with(http.request.uri.path, \"/realms/hhd/protocol/openid-connect/token\")))"
    action      = "block"
    ratelimit = {
      characteristics     = ["ip.src", "cf.colo.id"]
      period              = 10
      requests_per_period = var.rate_limit_requests
      mitigation_timeout  = 10
    }
  }]
}

# ---- Edge: Keycloak exposes only the hhd realm (AC-012-32) ----
# The tunnel's path rule matches the decoded path but forwards the raw one, and Keycloak resolves dot-segments
# itself, so the edge does the work: normalized URLs go to the origin, and anything on the auth hostname outside
# /realms/hhd and /resources, or with dot-segments or encoded dots and slashes in the raw path, is blocked.
resource "cloudflare_url_normalization_settings" "this" {
  zone_id = data.cloudflare_zone.this.zone_id
  type    = "cloudflare"
  scope   = "both"
}

locals {
  auth_allowed_path = "(http.request.uri.path eq \"/realms/hhd\" or starts_with(http.request.uri.path, \"/realms/hhd/\") or http.request.uri.path eq \"/resources\" or starts_with(http.request.uri.path, \"/resources/\"))"
  auth_raw_tricks   = "(raw.http.request.uri.path contains \"..\" or lower(raw.http.request.uri.path) contains \"%2e\" or lower(raw.http.request.uri.path) contains \"%2f\" or lower(raw.http.request.uri.path) contains \"%5c\")"
}

resource "cloudflare_ruleset" "auth_paths" {
  zone_id = data.cloudflare_zone.this.zone_id
  name    = "hhd-auth-paths"
  kind    = "zone"
  phase   = "http_request_firewall_custom"
  rules = [{
    description = "Keycloak: only /realms/hhd and /resources, no path tricks"
    # starts_with, not eq: a trailing dot or an explicit port on the host must not skip the rule (PR #72 review).
    expression  = "(starts_with(lower(http.host), \"${var.auth_hostname}\") and (not ${local.auth_allowed_path} or ${local.auth_raw_tricks}))"
    action      = "block"
  }]
}
