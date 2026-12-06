# AC-012-36
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_data "aws_availability_zones" {
    defaults = { names = ["us-east-1a"] }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
  mock_data "aws_ssm_parameter" {
    defaults = { insecure_value = "111122223333.dkr.ecr.us-east-1.amazonaws.com/hhd/app@sha256:0000000000000000000000000000000000000000000000000000000000000000" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::111122223333:role/hhd-mock" }
  }
  mock_resource "aws_instance" {
    defaults = { id = "i-0123456789abcdef0", arn = "arn:aws:ec2:us-east-1:111122223333:instance/i-0123456789abcdef0" }
  }
  mock_resource "aws_ebs_volume" {
    defaults = { id = "vol-0123456789abcdef0" }
  }
  mock_resource "aws_ssm_parameter" {
    defaults = { arn = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/tunnel/token" }
  }
  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:us-east-1:111122223333:task-definition/hhd-mock:1" }
  }
}
mock_provider "cloudflare" {}
mock_provider "random" {}

override_data {
  target = data.terraform_remote_state.base
  values = {
    outputs = {
      secret_arns = {
        "db/password"                 = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/password"
        "db/keycloak-password"        = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/keycloak-password"
        "db/checker-password"         = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/checker-password"
        "db/app-password"             = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/app-password"
        "db/app-url"                  = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/app-url"
        "db/checker-url"              = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/checker-url"
        "keycloak/admin-password"     = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/keycloak/admin-password"
        "oidc/client-secret"          = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/oidc/client-secret"
        "moderation/typesafe-api-key" = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/moderation/typesafe-api-key"
        "moderation/openai-api-key"   = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/moderation/openai-api-key"
        "llm/openrouter-api-key"      = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/llm/openrouter-api-key"
      }
      image_parameter_names = { app = "/hhd/prod/images/app", checker = "/hhd/prod/images/checker", keycloak = "/hhd/prod/images/keycloak", postgres = "/hhd/prod/images/postgres", cloudflared = "/hhd/prod/images/cloudflared" }
      ecr_repository_arns   = ["arn:aws:ecr:us-east-1:111122223333:repository/hhd/app"]
      backup_bucket         = "hhd-backups-111122223333"
      backup_bucket_arn     = "arn:aws:s3:::hhd-backups-111122223333"
      log_groups            = { db = "/hhd/prod/db", keycloak = "/hhd/prod/keycloak", web = "/hhd/prod/web" }
      log_group_arns        = ["arn:aws:logs:us-east-1:111122223333:log-group:/hhd/prod/db", "arn:aws:logs:us-east-1:111122223333:log-group:/hhd/prod/keycloak", "arn:aws:logs:us-east-1:111122223333:log-group:/hhd/prod/web"]
      budget_name           = "hhd-monthly"
      budget_topic_arn      = "arn:aws:sns:us-east-1:111122223333:hhd-budget"
      zone_id               = "0123456789abcdef0123456789abcdef"
    }
  }
}

variables {
  cloudflare_account_id = "abcdef0123456789abcdef0123456789"
}

run "ac_012_36_budget_action_stops_the_instance" {
  command = plan
  assert {
    condition     = aws_budgets_budget_action.stop.action_type == "RUN_SSM_DOCUMENTS" && aws_budgets_budget_action.stop.approval_model == "AUTOMATIC" && aws_budgets_budget_action.stop.notification_type == "ACTUAL"
    error_message = "AC-012-36: an automatic SSM action on actual cost."
  }
  assert {
    condition     = aws_budgets_budget_action.stop.action_threshold[0].action_threshold_value == 100 && aws_budgets_budget_action.stop.definition[0].ssm_action_definition[0].action_sub_type == "STOP_EC2_INSTANCES" && aws_budgets_budget_action.stop.definition[0].ssm_action_definition[0].instance_ids == toset(["i-0123456789abcdef0"])
    error_message = "AC-012-36: stop the stack's instance at 100%."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.budget_action.statement : s.resources if s.sid == "StopOnlyThisInstance"]) == toset(["arn:aws:ec2:us-east-1:111122223333:instance/i-0123456789abcdef0"])
    error_message = "AC-012-36: the role can only stop that instance."
  }
  assert {
    condition     = one(data.aws_iam_policy_document.assume_budgets.statement[0].condition).variable == "aws:SourceAccount" && one(data.aws_iam_policy_document.assume_budgets.statement[0].condition).values == tolist(["111122223333"])
    error_message = "AC-012-36: only this account's budgets can assume the kill-switch role."
  }
}
