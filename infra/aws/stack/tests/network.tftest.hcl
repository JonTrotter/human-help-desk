# AC-012-16, AC-012-17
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

run "ac_012_16_one_public_subnet_no_nat" {
  command = plan
  assert {
    condition     = module.network.availability_zone == "us-east-1a" && one(module.network.route_table_routes).gateway_id != null
    error_message = "AC-012-16: one public subnet in one AZ, routed through the internet gateway."
  }
  assert {
    condition     = length(module.network.default_sg_ingress) == 0 && length(module.network.default_sg_egress) == 0
    error_message = "AC-012-16: the default security group has no rules."
  }
}

run "ac_012_17_no_ingress" {
  command = plan
  assert {
    condition     = length(module.host.ingress) == 0
    error_message = "AC-012-17: the instance's security group has no ingress rules."
  }
  assert {
    condition     = toset([for r in module.host.egress_rules : "${r.ip_protocol}/${r.from_port}-${r.to_port}/${r.cidr_ipv4}"]) == toset(["tcp/443-443/0.0.0.0/0", "tcp/7844-7844/0.0.0.0/0", "udp/7844-7844/0.0.0.0/0"])
    error_message = "AC-012-17: egress only to 443 and the tunnel's 7844."
  }
}
