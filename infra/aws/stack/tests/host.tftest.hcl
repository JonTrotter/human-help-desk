# AC-012-18, AC-012-19, AC-012-20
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

run "ac_012_18_imds_hardening" {
  command = plan
  assert {
    condition     = module.host.instance.metadata_options[0].http_tokens == "required" && module.host.instance.metadata_options[0].http_put_response_hop_limit == 1
    error_message = "AC-012-18: IMDSv2 only, hop limit 1."
  }
}

run "ac_012_18_standalone_instance" {
  command = plan
  assert {
    condition     = module.host.instance.instance_type == "t4g.small" && module.host.instance.associate_public_ip_address && !module.host.instance.monitoring && module.host.instance.ebs_optimized
    error_message = "AC-012-18: t4g.small, public IPv4, no detailed monitoring, EBS-optimized."
  }
  assert {
    condition     = module.host.instance.root_block_device[0].encrypted && module.host.instance.root_block_device[0].volume_size == 30 && module.host.instance.root_block_device[0].volume_type == "gp3"
    error_message = "AC-012-18: encrypted 30 GiB gp3 root."
  }
  assert {
    condition     = module.host.ami_parameter == "/aws/service/ecs/optimized-ami/amazon-linux-2023/arm64/recommended/image_id"
    error_message = "AC-012-18: ECS-optimized AL2023 arm64 AMI from the public parameter."
  }
}

run "ac_012_19_instance_role_scope" {
  command = plan
  assert {
    condition     = !anytrue([for s in module.host.instance_policy.statement : anytrue([for a in s.actions : startswith(a, "ssm:GetParameter")])])
    error_message = "AC-012-19: the instance role can't read Parameter Store."
  }
  assert {
    condition     = one([for s in module.host.instance_policy.statement : s.resources if s.sid == "BackupObjects"]) == toset(["arn:aws:s3:::hhd-backups-111122223333/daily/*", "arn:aws:s3:::hhd-backups-111122223333/shutdown/*"])
    error_message = "AC-012-19: objects only under daily/ and shutdown/."
  }
  assert {
    condition     = alltrue([for s in module.host.instance_policy.statement : alltrue([for c in s.condition : c.variable == "s3:prefix" && alltrue([for v in c.values : startswith(v, "daily/") || startswith(v, "shutdown/")])]) && length(s.condition) == 1 if s.sid == "BackupList"])
    error_message = "AC-012-19: ListBucket limited to daily/ and shutdown/ prefixes."
  }
}

run "ac_012_20_user_data_blocks_imds" {
  command = plan
  assert {
    condition     = alltrue([for s in ["ECS_CLUSTER=hhd", "ECS_ENABLE_TASK_IAM_ROLE=true", "ECS_DISABLE_PRIVILEGED=true", "iptables -I DOCKER-USER 1 -i docker+ -d 169.254.169.254/32 -j DROP", "iptables -I INPUT 1 -i docker+ -d 169.254.169.254/32 -j DROP", "After=docker.service", "WantedBy=docker.service", "systemctl enable --now hhd-block-imds.service", "count=1024", "mkswap", "vol-0123456789abcdef0", "/data/postgres"] : strcontains(module.host.instance.user_data, s)])
    error_message = "AC-012-20: cluster, task roles, no privileged, docker0 IMDS drop (persisted), swap, data volume by ID."
  }
}
