# Postgres 17 as the ECS service db on its own volume (AC-012-22, AC-012-25). A future rds module replaces this.
variable "availability_zone" { type = string }
variable "instance_id" { type = string }
variable "cluster_id" { type = string }
variable "image" { type = string }
variable "execution_role_arn" { type = string }
variable "task_role_arn" { type = string }
variable "log_group" { type = string }
variable "secret_arns" { type = map(string) }
variable "volume_size_gib" {
  type    = number
  default = 10
}

resource "aws_ebs_volume" "data" {
  availability_zone = var.availability_zone
  size              = var.volume_size_gib
  type              = "gp3"
  encrypted         = true
  tags              = { Name = "hhd-postgres-data" }
}

resource "aws_volume_attachment" "data" {
  device_name = "/dev/sdf"
  volume_id   = aws_ebs_volume.data.id
  instance_id = var.instance_id
}

locals {
  logs = { logDriver = "awslogs", options = { "awslogs-group" = var.log_group, "awslogs-region" = "us-east-1", "awslogs-stream-prefix" = "db" } }
  # Idempotent: logins for keycloak, hhd_app and hhd_checker, and the keycloak database (AC-012-22, AC-012-31).
  # hhd_app is the app's login and owns the hhd database, so its migrations run, but it isn't a superuser: no
  # COPY ... PROGRAM, no access to keycloak. CREATEROLE is only there because migration 20261201000003 runs
  # CREATE ROLE hhd_checker, and Postgres checks that privilege before it sees the role already exists. On
  # Postgres 16+ CREATEROLE can't grant SUPERUSER, CREATEDB or membership of roles it didn't create, so it can't
  # touch keycloak, hhd or hhd_checker.
  # It connects to the maintenance database postgres, never hhd or keycloak: their owners can set a database's
  # search_path and plant objects a superuser session would run. Catalog names are qualified for the same reason.
  init_sql = <<-SQL
    SELECT 'CREATE ROLE keycloak LOGIN' WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'keycloak') \gexec
    ALTER ROLE keycloak WITH LOGIN PASSWORD :'kc_pw';
    SELECT 'CREATE ROLE hhd_app LOGIN' WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'hhd_app') \gexec
    ALTER ROLE hhd_app WITH LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw';
    ALTER DATABASE hhd OWNER TO hhd_app;
    REVOKE ALL ON DATABASE hhd FROM PUBLIC;
    SELECT 'CREATE ROLE hhd_checker LOGIN' WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'hhd_checker') \gexec
    ALTER ROLE hhd_checker WITH LOGIN PASSWORD :'checker_pw';
    GRANT CONNECT ON DATABASE hhd TO hhd_checker;
    SELECT 'CREATE DATABASE keycloak OWNER keycloak' WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_database WHERE datname = 'keycloak') \gexec
    REVOKE ALL ON DATABASE keycloak FROM PUBLIC;
  SQL
}

resource "aws_ecs_task_definition" "db" {
  family                   = "hhd-db"
  network_mode             = "bridge"
  requires_compatibilities = ["EC2"]
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arn

  volume {
    name      = "pgdata"
    host_path = "/data/postgres"
  }
  volume {
    name = "init-tmp"
  }

  container_definitions = jsonencode([
    {
      name             = "db"
      image            = var.image
      essential        = true
      memory           = 384
      portMappings     = [{ containerPort = 5432, hostPort = 5432, protocol = "tcp" }]
      environment      = [{ name = "POSTGRES_USER", value = "hhd" }, { name = "POSTGRES_DB", value = "hhd" }, { name = "PGDATA", value = "/var/lib/postgresql/data/pgdata" }]
      secrets          = [{ name = "POSTGRES_PASSWORD", valueFrom = var.secret_arns["db/password"] }]
      mountPoints      = [{ sourceVolume = "pgdata", containerPath = "/var/lib/postgresql/data" }]
      healthCheck      = { command = ["CMD-SHELL", "pg_isready -U hhd -d hhd"], interval = 10, timeout = 5, retries = 10, startPeriod = 30 }
      linuxParameters  = { capabilities = { drop = ["NET_RAW"] } }
      logConfiguration = local.logs
    },
    {
      name                   = "db-init"
      image                  = var.image
      essential              = false
      memory                 = 64
      readonlyRootFilesystem = true
      user                   = "postgres" # psql needs no root; the image's postgres user (PR #72 review)
      linuxParameters        = { capabilities = { drop = ["NET_RAW"] } }
      links                  = ["db"]
      dependsOn              = [{ containerName = "db", condition = "HEALTHY" }]
      environment            = [{ name = "PGHOST", value = "db" }, { name = "PGUSER", value = "hhd" }, { name = "PGDATABASE", value = "postgres" }, { name = "INIT_SQL", value = local.init_sql }, { name = "PGOPTIONS", value = "-c log_min_error_statement=panic" }]
      secrets = [
        { name = "PGPASSWORD", valueFrom = var.secret_arns["db/password"] },
        { name = "KEYCLOAK_PASSWORD", valueFrom = var.secret_arns["db/keycloak-password"] },
        { name = "APP_PASSWORD", valueFrom = var.secret_arns["db/app-password"] },
        { name = "CHECKER_PASSWORD", valueFrom = var.secret_arns["db/checker-password"] },
      ]
      mountPoints      = [{ sourceVolume = "init-tmp", containerPath = "/tmp" }]
      entryPoint       = ["sh", "-c"]
      command          = ["printf '%s' \"$INIT_SQL\" | psql -v ON_ERROR_STOP=1 -v kc_pw=\"$KEYCLOAK_PASSWORD\" -v app_pw=\"$APP_PASSWORD\" -v checker_pw=\"$CHECKER_PASSWORD\" -f -"]
      logConfiguration = local.logs
    },
  ])
}

resource "aws_ecs_service" "db" {
  name                               = "db"
  cluster                            = var.cluster_id
  task_definition                    = aws_ecs_task_definition.db.arn
  desired_count                      = 1
  launch_type                        = "EC2"
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  depends_on = [aws_volume_attachment.data]
}

output "volume_id" { value = aws_ebs_volume.data.id }
output "service_name" { value = aws_ecs_service.db.name }
output "container_definitions" { value = aws_ecs_task_definition.db.container_definitions }
output "service" { value = aws_ecs_service.db }
output "task_definition" { value = aws_ecs_task_definition.db }
output "volume" { value = aws_ebs_volume.data }
output "attachment" { value = aws_volume_attachment.data }
