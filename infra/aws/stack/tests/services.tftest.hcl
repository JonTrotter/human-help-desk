# AC-012-21 to AC-012-24, AC-012-31, AC-012-34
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

run "ac_012_21_bridge_and_inputs" {
  command = plan
  assert {
    condition     = alltrue([for t in module.services.task_definitions : t.network_mode == "bridge" && t.requires_compatibilities == toset(["EC2"])])
    error_message = "AC-012-21: bridge mode on EC2 capacity."
  }
  assert {
    condition     = alltrue([for s in concat(values(module.services.services), [module.db.service]) : s.deployment_minimum_healthy_percent == 0 && s.deployment_maximum_percent == 100 && s.deployment_circuit_breaker[0].enable && s.deployment_circuit_breaker[0].rollback])
    error_message = "AC-012-21: one copy at a time, circuit breaker with rollback."
  }
  assert {
    condition     = module.services.services["keycloak"].desired_count == 0 && module.services.services["web"].desired_count == 0 && module.db.service.desired_count == 1
    error_message = "AC-012-21: keycloak and web start at zero; db at one."
  }
  assert {
    condition     = toset(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : [for p in try(c.portMappings, []) : p.hostPort]]])) == toset([5432, 8081])
    error_message = "AC-012-21: only db (5432) and keycloak (8081) publish host ports."
  }
}

run "ac_012_21_fargate_inputs_plan" {
  command = plan
  variables {
    network_mode = "awsvpc"
    capacity     = "FARGATE"
  }
  assert {
    condition     = alltrue([for t in module.services.task_definitions : t.network_mode == "awsvpc" && t.requires_compatibilities == toset(["FARGATE"])]) && alltrue([for s in module.services.services : s.launch_type == "FARGATE" && length(s.network_configuration) == 1])
    error_message = "AC-012-21: Fargate is a change of inputs."
  }
}

run "ac_012_22_service_definitions" {
  command = plan
  assert {
    condition     = toset(concat(keys(module.services.services), [module.db.service.name])) == toset(["db", "keycloak", "web"])
    error_message = "AC-012-22: three services."
  }
  assert {
    condition     = toset([for c in jsondecode(module.services.task_definitions["web"].container_definitions) : c.name]) == toset(["app", "checker", "cloudflared"]) && toset([for c in jsondecode(module.db.task_definition.container_definitions) : c.name]) == toset(["db", "db-init"])
    error_message = "AC-012-22: web runs app, checker and cloudflared; db runs db and a db-init sidecar."
  }
  assert {
    condition = alltrue([for e in [{ name = "PUBLIC_URL", value = "https://aws.humanhelpdesk.fyi" }, { name = "MODERATION_BACKEND", value = "jev" }, { name = "LLM_BACKEND", value = "openrouter" }, { name = "DEMO_CONTENT", value = "seed" }] :
    contains(jsondecode(module.services.task_definitions["web"].container_definitions)[0].environment, e)])
    error_message = "AC-012-22: web's environment."
  }
  assert {
    condition     = contains(jsondecode(module.services.task_definitions["keycloak"].container_definitions)[0].command, "--optimized") && jsondecode(module.services.task_definitions["keycloak"].container_definitions)[0].memory == 900 && contains(jsondecode(module.services.task_definitions["keycloak"].container_definitions)[0].environment, { name = "KC_HOSTNAME", value = "https://aws-auth.humanhelpdesk.fyi" }) && contains(jsondecode(module.services.task_definitions["keycloak"].container_definitions)[0].environment, { name = "KC_PROXY_TRUSTED_ADDRESSES", value = "172.17.0.0/16" })
    error_message = "AC-012-22: keycloak start --optimized, public hostname, 900 MiB hard limit, forwarded headers trusted only from the Docker bridge."
  }
  assert {
    condition     = !jsondecode(module.db.task_definition.container_definitions)[1].essential && strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "CREATE DATABASE keycloak")
    error_message = "AC-012-22: non-essential db-init creates the keycloak database idempotently."
  }
}

run "ac_012_22_admin_hostname_is_loopback" {
  command = plan
  assert {
    condition     = contains(jsondecode(module.services.task_definitions["keycloak"].container_definitions)[0].environment, { name = "KC_HOSTNAME_ADMIN", value = "http://127.0.0.1:8081" })
    error_message = "AC-012-22: the admin console's links use the loopback port that SSM port forwarding opens."
  }
}

run "ac_012_23_task_hardening" {
  command = plan
  assert {
    condition     = alltrue(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : !try(c.privileged, false) && try(c.linuxParameters.capabilities.add, []) == []]]))
    error_message = "AC-012-23: nothing privileged, no added capabilities."
  }
  assert {
    condition     = alltrue(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : contains(try(c.linuxParameters.capabilities.drop, []), "NET_RAW")]]))
    error_message = "AC-012-23: every container drops NET_RAW (no ARP spoofing on the shared bridge)."
  }
  assert {
    condition     = one([for c in jsondecode(module.db.task_definition.container_definitions) : c.user if c.name == "db-init"]) == "postgres"
    error_message = "AC-012-23: db-init runs as the image's postgres user, not root."
  }
  assert {
    condition     = alltrue([for t in values(module.services.task_definitions) : length([for v in t.volume : v if v.host_path != null]) == 0]) && toset([for v in module.db.task_definition.volume : v.host_path if v.host_path != null]) == toset(["/data/postgres"])
    error_message = "AC-012-23: no host paths except /data/postgres for db."
  }
  assert {
    condition     = alltrue(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : try(c.readonlyRootFilesystem, false) if !contains(["cloudflared", "db"], c.name)]]))
    error_message = "AC-012-23: read-only root filesystems except cloudflared and db."
  }
}

run "ac_012_23_no_fake_backends" {
  command = plan
  assert {
    condition     = alltrue([for n in ["MODERATION_BACKEND", "LLM_BACKEND"] : length([for e in jsondecode(module.services.task_definitions["web"].container_definitions)[0].environment : e if e.name == n && !contains(["", "fake"], e.value)]) == 1])
    error_message = "AC-012-23: real backends only."
  }
}

run "ac_012_24_execution_role_scope" {
  command = plan
  assert {
    condition     = toset(flatten([for s in data.aws_iam_policy_document.execution.statement : s.actions])) == toset(["ecr:GetAuthorizationToken", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability", "logs:CreateLogStream", "logs:PutLogEvents", "ssm:GetParameters", "kms:Decrypt"])
    error_message = "AC-012-24: the execution role pulls, logs and reads parameters only."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.execution.statement : s.resources if s.sid == "Parameters"]) == toset(["arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/*"])
    error_message = "AC-012-24: parameters under /hhd/prod/ only."
  }
  assert {
    condition     = length(aws_iam_role.task) == 3 && alltrue([for r in aws_iam_role.task : r.permissions_boundary == "arn:aws:iam::111122223333:policy/hhd-workload-boundary"])
    error_message = "AC-012-24: a task role per service, with no policies, under the workload boundary."
  }
}

run "ac_012_31_secrets_only_by_value_from" {
  command = plan
  assert {
    condition     = alltrue(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : [for e in try(c.environment, []) : length(regexall("(?i)(password|secret|token|api_key)", e.name)) == 0]]]))
    error_message = "AC-012-31: no secret in an environment entry."
  }
  assert {
    condition     = alltrue(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : [for s in try(c.secrets, []) : startswith(s.valueFrom, "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/")]]]))
    error_message = "AC-012-31: secrets come from /hhd/prod/ parameters by ARN."
  }
}

run "ac_012_31_app_login_is_not_the_superuser" {
  command = plan
  assert {
    condition     = contains(jsondecode(module.services.task_definitions["web"].container_definitions)[0].secrets, { name = "DATABASE_URL", valueFrom = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/app-url" })
    error_message = "AC-012-31: the app's DATABASE_URL is db/app-url (the hhd_app login)."
  }
  assert {
    condition     = strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "ALTER ROLE hhd_app WITH LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw';") && strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "ALTER DATABASE hhd OWNER TO hhd_app;") && strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "REVOKE ALL ON DATABASE keycloak FROM PUBLIC;") && strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "REVOKE ALL ON DATABASE hhd FROM PUBLIC;") && strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "GRANT CONNECT ON DATABASE hhd TO hhd_checker;")
    error_message = "AC-012-31: db-init makes hhd_app a non-superuser owner of hhd with no access to keycloak."
  }
  assert {
    condition     = contains(jsondecode(module.db.task_definition.container_definitions)[1].secrets, { name = "APP_PASSWORD", valueFrom = "arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/db/app-password" })
    error_message = "AC-012-31: db-init sets hhd_app's password from db/app-password."
  }
  assert {
    condition     = contains(jsondecode(module.db.task_definition.container_definitions)[1].environment, { name = "PGDATABASE", value = "postgres" }) && length(regexall("FROM pg_(roles|database)", jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value)) == 0 && strcontains(jsondecode(module.db.task_definition.container_definitions)[1].environment[3].value, "FROM pg_catalog.pg_roles")
    error_message = "AC-012-31: db-init runs as superuser only in the postgres database, with schema-qualified catalog names."
  }
}

run "ac_012_34_log_groups" {
  command = plan
  assert {
    condition     = alltrue(flatten([for t in concat(values(module.services.task_definitions), [module.db.task_definition]) : [for c in jsondecode(t.container_definitions) : c.logConfiguration.logDriver == "awslogs" && startswith(c.logConfiguration.options["awslogs-group"], "/hhd/prod/")]]))
    error_message = "AC-012-34: every container logs through awslogs to /hhd/prod/<service>."
  }
  assert {
    condition     = one(aws_ecs_cluster.hhd.setting).value == "disabled"
    error_message = "AC-012-34: Container Insights is off."
  }
}

run "ac_012_15_rejects_an_image_outside_ecr_or_without_a_digest" {
  command = plan
  override_data {
    target = data.aws_ssm_parameter.image
    values = { insecure_value = "docker.io/attacker/app:latest" }
  }
  expect_failures = [data.aws_ssm_parameter.image]
}
