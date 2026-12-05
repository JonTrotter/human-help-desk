# The standalone ECS host (AC-012-17 to AC-012-20).
variable "vpc_id" { type = string }
variable "subnet_id" { type = string }
variable "cluster_name" { type = string }
variable "instance_type" { type = string }
variable "data_volume_id" { type = string }
variable "permissions_boundary" { type = string }
variable "backup_bucket_arn" { type = string }
variable "log_group_arns" { type = list(string) }

locals {
  user_data = templatefile("${path.module}/user-data.sh.tftpl", {
    cluster_name   = var.cluster_name
    data_volume_id = var.data_volume_id
  })
  wl = jsondecode(file("${path.module}/../../workload-actions.json"))
}

data "aws_ssm_parameter" "ami" {
  name = "/aws/service/ecs/optimized-ami/amazon-linux-2023/arm64/recommended/image_id"
}

resource "aws_security_group" "host" {
  name        = "hhd-host"
  description = "No ingress. Egress to HTTPS and Cloudflare Tunnel only."
  vpc_id      = var.vpc_id
  tags        = { Name = "hhd-host" }
}

resource "aws_vpc_security_group_egress_rule" "https" {
  security_group_id = aws_security_group.host.id
  description       = "AWS APIs, ECR and vendors"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "tunnel" {
  for_each          = toset(["tcp", "udp"])
  security_group_id = aws_security_group.host.id
  description       = "Cloudflare Tunnel"
  ip_protocol       = each.value
  from_port         = 7844
  to_port           = 7844
  cidr_ipv4         = "0.0.0.0/0"
}

data "aws_iam_policy_document" "assume_ec2" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

# ECS agent, ECR pulls, SSM core and the backup prefixes; no Parameter Store reads (AC-012-19).
data "aws_iam_policy_document" "instance" {
  statement {
    sid       = "EcsAgentEcrPullAndSsmCore"
    actions   = concat([for a in local.wl.ecs_agent : a if !startswith(a, "logs:")], local.wl.ecr_pull, local.wl.ssm_core)
    resources = ["*"]
  }
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [for a in var.log_group_arns : "${a}:*"]
  }
  statement {
    sid       = "BackupObjects"
    actions   = ["s3:PutObject", "s3:GetObject"]
    resources = ["${var.backup_bucket_arn}/daily/*", "${var.backup_bucket_arn}/shutdown/*"]
  }
  statement {
    sid       = "BackupList"
    actions   = ["s3:ListBucket"]
    resources = [var.backup_bucket_arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["daily/", "daily/*", "shutdown/", "shutdown/*"]
    }
  }
}

resource "aws_iam_role" "instance" {
  name                 = "hhd-instance"
  assume_role_policy   = data.aws_iam_policy_document.assume_ec2.json
  permissions_boundary = var.permissions_boundary
}

resource "aws_iam_role_policy" "instance" {
  name   = "hhd-instance"
  role   = aws_iam_role.instance.id
  policy = data.aws_iam_policy_document.instance.json
}

resource "aws_iam_instance_profile" "instance" {
  name = "hhd-instance"
  role = aws_iam_role.instance.name
}

resource "aws_instance" "host" {
  ami                         = data.aws_ssm_parameter.ami.insecure_value
  instance_type               = var.instance_type
  subnet_id                   = var.subnet_id
  vpc_security_group_ids      = [aws_security_group.host.id]
  iam_instance_profile        = aws_iam_instance_profile.instance.name
  associate_public_ip_address = true
  monitoring                  = false
  ebs_optimized               = true
  user_data_replace_on_change = true
  user_data                   = local.user_data

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 30
    encrypted   = true
  }

  lifecycle { ignore_changes = [ami] }
  tags = { Name = "hhd-host", "hhd:stack" = "prod" }
}

output "instance_id" { value = aws_instance.host.id }
output "instance_arn" { value = aws_instance.host.arn }
output "instance_role_name" { value = aws_iam_role.instance.name }
output "instance" { value = merge(aws_instance.host, { user_data = local.user_data }) }
output "ami_parameter" { value = data.aws_ssm_parameter.ami.name }
output "instance_policy" { value = data.aws_iam_policy_document.instance }
output "ingress" { value = coalesce(aws_security_group.host.ingress, toset([])) }
output "egress_rules" { value = concat([aws_vpc_security_group_egress_rule.https], values(aws_vpc_security_group_egress_rule.tunnel)) }
