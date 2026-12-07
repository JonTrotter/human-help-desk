# keycloak and web (AC-012-21). Network mode, capacity and sizes are inputs, so Fargate is a change of inputs.
variable "cluster_id" { type = string }
variable "network_mode" {
  type    = string
  default = "bridge"
}
variable "capacity" {
  description = "EC2 or FARGATE."
  type        = string
  default     = "EC2"
}
variable "subnet_ids" {
  description = "Only for awsvpc."
  type        = list(string)
  default     = []
}
variable "execution_role_arn" { type = string }
variable "services" {
  description = "Per service: task role ARN, cpu, memory, container definitions and task volumes (names only, no host paths)."
  type = map(object({
    task_role_arn = string
    cpu           = number
    memory        = number
    containers    = string # JSON container definitions
    volumes       = list(string)
  }))
}

resource "aws_ecs_task_definition" "this" {
  for_each                 = var.services
  family                   = "hhd-${each.key}"
  network_mode             = var.network_mode
  requires_compatibilities = [var.capacity]
  cpu                      = tostring(each.value.cpu)
  memory                   = tostring(each.value.memory)
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = each.value.task_role_arn
  # Every container drops NET_RAW, so nothing on the shared bridge can ARP-spoof its neighbours (PR #72 review).
  container_definitions = jsonencode([for c in jsondecode(each.value.containers) : merge(c, {
    linuxParameters = merge(try(c.linuxParameters, {}), { capabilities = merge(try(c.linuxParameters.capabilities, {}), { drop = ["NET_RAW"] }) })
  })])

  dynamic "volume" {
    for_each = toset(each.value.volumes)
    content { name = volume.value }
  }
}

resource "aws_ecs_service" "this" {
  for_each                           = var.services
  name                               = each.key
  cluster                            = var.cluster_id
  task_definition                    = aws_ecs_task_definition.this[each.key].arn
  desired_count                      = 0
  launch_type                        = var.capacity
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  dynamic "network_configuration" {
    for_each = var.network_mode == "awsvpc" ? [1] : []
    content { subnets = var.subnet_ids }
  }
  # Only the stack workflow scales these, after the restore (AC-012-21, AC-012-28).
  lifecycle { ignore_changes = [desired_count] }
}

output "task_definitions" { value = { for k, t in aws_ecs_task_definition.this : k => t } }
output "services" { value = { for k, s in aws_ecs_service.this : k => s } }
