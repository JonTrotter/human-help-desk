# AC-012-12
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

run "ac_012_12_ecr_repositories" {
  command = plan
  assert {
    condition     = toset(keys(aws_ecr_repository.this)) == toset(["hhd/app", "hhd/checker", "hhd/keycloak", "mirror/keycloak", "mirror/postgres", "mirror/cloudflared"])
    error_message = "AC-012-12: the six repositories (mirror/keycloak is the base the keycloak target builds FROM, AC-012-14)."
  }
  assert {
    condition     = alltrue([for r in aws_ecr_repository.this : r.image_tag_mutability == "IMMUTABLE" && one(r.image_scanning_configuration).scan_on_push && one(r.encryption_configuration).encryption_type == "AES256"])
    error_message = "AC-012-12: immutable tags, scan on push, AES-256."
  }
  assert {
    condition     = alltrue([for p in aws_ecr_lifecycle_policy.this : jsondecode(p.policy).rules[0].selection.countNumber == 30])
    error_message = "AC-012-12: keep the newest 30 artifacts (an image, its .sig and its .att per release)."
  }
}
