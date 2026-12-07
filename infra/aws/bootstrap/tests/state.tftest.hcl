# AC-012-3, AC-012-4: plan-only with a mock AWS provider.
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
  mock_resource "aws_iam_policy" {
    defaults = { arn = "arn:aws:iam::111122223333:policy/hhd-mock" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::111122223333:role/hhd-mock" }
  }
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com" }
  }
  mock_resource "aws_kms_key" {
    defaults = { arn = "arn:aws:kms:us-east-1:111122223333:key/mock" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::hhd-tofu-state-prod" }
  }
}

variables {
  adopt_state_key = false
}

run "ac_012_3_state_bucket" {
  command = plan
  assert {
    condition     = alltrue([aws_s3_bucket_public_access_block.state.block_public_acls, aws_s3_bucket_public_access_block.state.block_public_policy, aws_s3_bucket_public_access_block.state.ignore_public_acls, aws_s3_bucket_public_access_block.state.restrict_public_buckets])
    error_message = "AC-012-3: the state bucket must block all public access."
  }
  assert {
    condition     = one(aws_s3_bucket_ownership_controls.state.rule).object_ownership == "BucketOwnerEnforced"
    error_message = "AC-012-3: BucketOwnerEnforced."
  }
  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.state.rule).apply_server_side_encryption_by_default).sse_algorithm == "aws:kms" && one(aws_s3_bucket_server_side_encryption_configuration.state.rule).bucket_key_enabled
    error_message = "AC-012-3: SSE-KMS with a bucket key."
  }
  assert {
    condition     = one(aws_s3_bucket_versioning.state.versioning_configuration).status == "Enabled" && one(one(aws_s3_bucket_lifecycle_configuration.state.rule).noncurrent_version_expiration).noncurrent_days == 90
    error_message = "AC-012-3: versioned, noncurrent versions expire after 90 days."
  }
  assert {
    condition     = anytrue([for s in data.aws_iam_policy_document.state_bucket.statement : s.effect == "Deny" && anytrue([for c in s.condition : c.variable == "aws:SecureTransport" && c.values == tolist(["false"])])])
    error_message = "AC-012-3: deny requests without TLS."
  }
}

run "ac_012_4_state_key_policy" {
  command = plan
  assert {
    condition     = aws_kms_key.state.enable_key_rotation && aws_kms_key.state.deletion_window_in_days == 30
    error_message = "AC-012-4: rotation on, 30-day deletion window."
  }
  assert {
    condition     = toset(flatten([for s in data.aws_iam_policy_document.state_key.statement : flatten([for p in s.principals : p.identifiers]) if s.effect != "Deny"])) == toset(["arn:aws:iam::111122223333:root", "arn:aws:iam::111122223333:role/hhd-tofu"])
    error_message = "AC-012-4: only administrators and hhd-tofu may use the key."
  }
  assert {
    condition     = anytrue([for s in data.aws_iam_policy_document.state_key.statement : s.effect == "Deny" && contains(flatten([for p in s.principals : p.identifiers]), "arn:aws:iam::111122223333:role/hhd-deploy")])
    error_message = "AC-012-4: hhd-deploy must not be able to decrypt state."
  }
}
