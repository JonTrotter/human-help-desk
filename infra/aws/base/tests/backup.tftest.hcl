# AC-012-26
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:us-east-1:111122223333:hhd-budget" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::hhd-backups-111122223333" }
  }
}
mock_provider "cloudflare" {
  mock_data "cloudflare_zone" {
    defaults = { zone_id = "0123456789abcdef0123456789abcdef" }
  }
}
mock_provider "random" {}

variables {
  budget_email = "budget@example.com"
}

run "ac_012_26_backup_bucket" {
  command = plan
  assert {
    condition     = aws_s3_bucket_public_access_block.backup.block_public_acls && aws_s3_bucket_public_access_block.backup.restrict_public_buckets && aws_s3_bucket_public_access_block.backup.block_public_policy && aws_s3_bucket_public_access_block.backup.ignore_public_acls
    error_message = "AC-012-26: block public access."
  }
  assert {
    condition     = aws_ebs_snapshot_block_public_access.this.state == "block-all-sharing"
    error_message = "AC-012-26: no EBS snapshot can be shared publicly."
  }
  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.backup.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256"
    error_message = "AC-012-26: SSE-S3."
  }
  assert {
    condition     = jsondecode(aws_s3_bucket_policy.backup.policy).Statement[0].Condition.Bool["aws:SecureTransport"] == "false" && jsondecode(aws_s3_bucket_policy.backup.policy).Statement[0].Effect == "Deny"
    error_message = "AC-012-26: deny non-TLS requests."
  }
  assert {
    condition     = anytrue([for r in aws_s3_bucket_lifecycle_configuration.backup.rule : one(r.filter).prefix == "daily/" && one(r.expiration).days == 7])
    error_message = "AC-012-26: daily/ expires after 7 days."
  }
}

run "ac_012_34_log_groups" {
  command = plan
  assert {
    condition     = toset([for g in aws_cloudwatch_log_group.service : g.name]) == toset(["/hhd/prod/db", "/hhd/prod/keycloak", "/hhd/prod/web"]) && alltrue([for g in aws_cloudwatch_log_group.service : g.retention_in_days == 14])
    error_message = "AC-012-34: one log group per service, 14-day retention."
  }
}
