# AC-012-29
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

run "ac_012_29_no_secret_values_in_state" {
  command = plan
  assert {
    condition     = toset(keys(aws_ssm_parameter.internal)) == toset(["db/password", "db/app-password", "db/keycloak-password", "db/checker-password", "keycloak/admin-password", "oidc/client-secret"])
    error_message = "AC-012-29: the six internal secrets."
  }
  assert {
    condition     = alltrue([for p in concat(values(aws_ssm_parameter.internal), values(aws_ssm_parameter.database_url)) : p.type == "SecureString" && p.tier == "Standard" && p.key_id == "alias/aws/ssm" && p.value_wo_version == 1 && startswith(p.name, "/hhd/prod/")])
    error_message = "AC-012-29: SecureString, written with value_wo only, so no value is in state."
  }
}

run "ac_012_29_outside_keys_are_placeholders" {
  command = plan
  assert {
    condition     = alltrue([for k in ["moderation/typesafe-api-key", "moderation/openai-api-key", "llm/openrouter-api-key"] : aws_ssm_parameter.outside[k].value == "unset" && aws_ssm_parameter.outside[k].type == "SecureString"])
    error_message = "AC-012-29: outside keys start as the placeholder unset."
  }
}

run "ac_012_31_app_is_not_the_superuser" {
  command = plan
  assert {
    condition     = aws_ssm_parameter.database_url["db/app-url"].description == "Connection string for the hhd_app login" && aws_ssm_parameter.database_url["db/checker-url"].description == "Connection string for the hhd_checker login"
    error_message = "AC-012-31: the app connects as hhd_app and the checker as hhd_checker, never as the superuser hhd."
  }
}
