# AC-012-5: base is read only through its remote state; base never reads stack.
data "terraform_remote_state" "base" {
  backend = "s3"
  config = {
    bucket       = var.state_bucket
    key          = "base/terraform.tfstate"
    region       = "us-east-1"
    use_lockfile = true
  }
}

data "aws_caller_identity" "current" {}

locals {
  base     = data.terraform_remote_state.base.outputs
  wl       = jsondecode(file("${path.module}/../workload-actions.json"))
  boundary = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:policy/hhd-workload-boundary"
  secret   = local.base.secret_arns
  gateway  = "172.17.0.1"
  image    = { for k, n in local.base.image_parameter_names : k => data.aws_ssm_parameter.image[k].insecure_value }
  logs = { for s in ["keycloak", "web"] : s => {
    logDriver = "awslogs"
    options   = { "awslogs-group" = local.base.log_groups[s], "awslogs-region" = "us-east-1", "awslogs-stream-prefix" = s }
  } }
}

# Digests come from /hhd/prod/images/*, which only the release workflow writes (Design: deploy versus apply).
data "aws_ssm_parameter" "image" {
  for_each = local.base.image_parameter_names
  name     = each.value
  lifecycle {
    # Only this account's hhd/ or mirror/ ECR repositories, by digest: a bad value never reaches a task definition.
    postcondition {
      condition     = can(regex("^${data.aws_caller_identity.current.account_id}\\.dkr\\.ecr\\.us-east-1\\.amazonaws\\.com/(hhd|mirror)/[a-z0-9/_-]+@sha256:[0-9a-f]{64}$", self.insecure_value))
      error_message = "${self.name} must be an hhd/ or mirror/ ECR image in this account, by digest."
    }
  }
}

resource "aws_ecs_cluster" "hhd" {
  name = "hhd"
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}

module "network" {
  source = "../modules/network"
}

module "host" {
  source               = "../modules/ecs_host"
  vpc_id               = module.network.vpc_id
  subnet_id            = module.network.subnet_id
  cluster_name         = aws_ecs_cluster.hhd.name
  instance_type        = var.instance_type
  data_volume_id       = module.db.volume_id
  permissions_boundary = local.boundary
  backup_bucket_arn    = local.base.backup_bucket_arn
  log_group_arns       = local.base.log_group_arns
}

# ---- Roles (AC-012-24) ----
data "aws_iam_policy_document" "assume_ecs_tasks" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "task" {
  for_each             = toset(["db", "keycloak", "web"])
  name                 = "hhd-task-${each.value}"
  assume_role_policy   = data.aws_iam_policy_document.assume_ecs_tasks.json
  permissions_boundary = local.boundary
}

resource "aws_iam_role" "execution" {
  name                 = "hhd-execution"
  assume_role_policy   = data.aws_iam_policy_document.assume_ecs_tasks.json
  permissions_boundary = local.boundary
}

data "aws_iam_policy_document" "execution" {
  statement {
    sid       = "EcrAuth"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid       = "EcrPull"
    actions   = [for a in local.wl.ecr_pull : a if a != "ecr:GetAuthorizationToken"]
    resources = local.base.ecr_repository_arns
  }
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [for a in local.base.log_group_arns : "${a}:*"]
  }
  statement {
    sid       = "Parameters"
    actions   = ["ssm:GetParameters"]
    resources = ["arn:aws:ssm:us-east-1:${data.aws_caller_identity.current.account_id}:parameter/hhd/prod/*"]
  }
  statement {
    sid       = "DecryptThroughSsm"
    actions   = ["kms:Decrypt"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.us-east-1.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "execution" {
  name   = "hhd-execution"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution.json
}

# ---- Services (AC-012-21 to AC-012-23, AC-012-31) ----
module "db" {
  source             = "../modules/postgres_on_ec2"
  availability_zone  = module.network.availability_zone
  instance_id        = module.host.instance_id
  cluster_id         = aws_ecs_cluster.hhd.id
  image              = local.image["postgres"]
  execution_role_arn = aws_iam_role.execution.arn
  task_role_arn      = aws_iam_role.task["db"].arn
  log_group          = local.base.log_groups["db"]
  secret_arns        = local.secret
  volume_size_gib    = var.data_volume_size_gib
}

resource "aws_ssm_parameter" "tunnel_token" {
  name   = "/hhd/prod/tunnel/token"
  type   = "SecureString"
  key_id = "alias/aws/ssm"
  value  = module.tunnel.token
}

locals {
  services = {
    keycloak = {
      task_role_arn = aws_iam_role.task["keycloak"].arn
      cpu           = 1024
      memory        = 900
      volumes       = ["kc-tmp"]
      containers = jsonencode([{
        name                   = "keycloak"
        image                  = local.image["keycloak"]
        essential              = true
        memory                 = 900
        command                = ["start", "--optimized", "--import-realm"]
        readonlyRootFilesystem = true
        portMappings           = [{ containerPort = 8080, hostPort = 8081, protocol = "tcp" }]
        environment = [
          { name = "KC_DB_URL", value = "jdbc:postgresql://${local.gateway}:5432/keycloak" },
          { name = "KC_DB_USERNAME", value = "keycloak" },
          { name = "KC_HOSTNAME", value = "https://${var.auth_hostname}" },
          { name = "KC_HOSTNAME_ADMIN", value = "http://127.0.0.1:8081" },
          { name = "KC_HOSTNAME_BACKCHANNEL_DYNAMIC", value = "true" },
          { name = "KC_PROXY_HEADERS", value = "xforwarded" },
          # Only containers on the Docker bridge (cloudflared) are trusted to set X-Forwarded-For. Cloudflare appends to
          # a client-sent value, so event IPs can still be client-chosen; lockout counts per user (accepted, SPEC-012).
          { name = "KC_PROXY_TRUSTED_ADDRESSES", value = "172.17.0.0/16" },
          { name = "KC_HTTP_ENABLED", value = "true" },
          { name = "KC_BOOTSTRAP_ADMIN_USERNAME", value = "admin" },
          { name = "JAVA_OPTS_KC_HEAP", value = "-XX:MaxHeapFreeRatio=30 -XX:MaxRAMPercentage=65" },
        ]
        secrets = [
          { name = "KC_DB_PASSWORD", valueFrom = local.secret["db/keycloak-password"] },
          { name = "KC_BOOTSTRAP_ADMIN_PASSWORD", valueFrom = local.secret["keycloak/admin-password"] },
          { name = "HHD_OIDC_CLIENT_SECRET", valueFrom = local.secret["oidc/client-secret"] },
        ]
        mountPoints      = [{ sourceVolume = "kc-tmp", containerPath = "/opt/keycloak/data/tmp" }]
        logConfiguration = local.logs["keycloak"]
      }])
    }
    web = {
      task_role_arn = aws_iam_role.task["web"].arn
      cpu           = 768
      memory        = 640
      volumes       = ["app-tmp"]
      containers = jsonencode([
        {
          name                   = "app"
          image                  = local.image["app"]
          essential              = true
          memory                 = 384
          readonlyRootFilesystem = true
          environment = [
            { name = "PUBLIC_URL", value = "https://${var.app_hostname}" },
            { name = "OIDC_ISSUER", value = "https://${var.auth_hostname}/realms/hhd" },
            { name = "OIDC_INTERNAL_URL", value = "http://${local.gateway}:8081/realms/hhd" },
            { name = "OIDC_CLIENT_ID", value = "hhd-web" },
            { name = "MODERATION_BACKEND", value = "jev" },
            { name = "LLM_BACKEND", value = "openrouter" },
            { name = "DEMO_CONTENT", value = "seed" },
            { name = "RUST_LOG", value = "info" },
          ]
          secrets = [
            { name = "DATABASE_URL", valueFrom = local.secret["db/app-url"] },
            { name = "OIDC_CLIENT_SECRET", valueFrom = local.secret["oidc/client-secret"] },
            { name = "TYPESAFE_API_KEY", valueFrom = local.secret["moderation/typesafe-api-key"] },
            { name = "OPENAI_MODERATION_API_KEY", valueFrom = local.secret["moderation/openai-api-key"] },
            { name = "OPENROUTER_API_KEY", valueFrom = local.secret["llm/openrouter-api-key"] },
          ]
          mountPoints      = [{ sourceVolume = "app-tmp", containerPath = "/tmp" }]
          logConfiguration = local.logs["web"]
        },
        {
          name                   = "checker"
          image                  = local.image["checker"]
          essential              = false
          memory                 = 64
          readonlyRootFilesystem = true
          environment            = [{ name = "CHECK_BASE_URL", value = "https://${var.app_hostname}" }]
          secrets                = [{ name = "DATABASE_URL", valueFrom = local.secret["db/checker-url"] }]
          logConfiguration       = local.logs["web"]
        },
        {
          name             = "cloudflared"
          image            = local.image["cloudflared"]
          essential        = true
          memory           = 128
          links            = ["app"]
          command          = ["tunnel", "--no-autoupdate", "run"]
          secrets          = [{ name = "TUNNEL_TOKEN", valueFrom = aws_ssm_parameter.tunnel_token.arn }]
          logConfiguration = local.logs["web"]
        },
      ])
    }
  }
}

module "services" {
  source             = "../modules/ecs_services"
  cluster_id         = aws_ecs_cluster.hhd.id
  network_mode       = var.network_mode
  capacity           = var.capacity
  subnet_ids         = [module.network.subnet_id]
  execution_role_arn = aws_iam_role.execution.arn
  services           = local.services
}

# ---- Edge (AC-012-32) ----
module "tunnel" {
  source        = "../modules/tunnel"
  account_id    = var.cloudflare_account_id
  zone_id       = local.base.zone_id
  app_hostname  = var.app_hostname
  auth_hostname = var.auth_hostname
  app_service   = "http://app:8080"
  auth_service  = "http://${local.gateway}:8081"
}
