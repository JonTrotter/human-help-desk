# AC-012-6, AC-012-7, AC-012-8: pipeline identity.
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
  mock_resource "aws_iam_policy" {
    defaults = { arn = "arn:aws:iam::111122223333:policy/hhd-mock" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::111122223333:role/hhd-mock" }
  }
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com" }
  }
  mock_resource "aws_kms_key" {
    defaults = { arn = "arn:aws:kms:us-east-1:111122223333:key/mock" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::hhd-tofu-state-prod" }
  }
}

variables {
  adopt_state_key = false
}

run "ac_012_6_trust_policies_are_exact" {
  command = plan
  assert {
    condition     = aws_iam_openid_connect_provider.github.url == "https://token.actions.githubusercontent.com" && aws_iam_openid_connect_provider.github.client_id_list == toset(["sts.amazonaws.com"])
    error_message = "AC-012-6: one GitHub OIDC provider with audience sts.amazonaws.com."
  }
  assert {
    condition = alltrue([for k, want in { tofu = "repo:JonTrotter/human-help-desk:environment:aws-infra", deploy = "repo:JonTrotter/human-help-desk:environment:aws-deploy" } :
      anytrue([for s in data.aws_iam_policy_document.trust[k].statement : anytrue([for c in s.condition : c.test == "StringEquals" && c.variable == "token.actions.githubusercontent.com:sub" && c.values == tolist([want])])]) &&
      anytrue([for s in data.aws_iam_policy_document.trust[k].statement : anytrue([for c in s.condition : c.test == "StringEquals" && c.variable == "token.actions.githubusercontent.com:aud" && c.values == tolist(["sts.amazonaws.com"])])])
    ])
    error_message = "AC-012-6: each trust policy needs aud = sts.amazonaws.com and its exact sub."
  }
  assert {
    condition     = alltrue(flatten([for k in ["tofu", "deploy"] : [for s in data.aws_iam_policy_document.trust[k].statement : [for c in s.condition : !strcontains(join(",", c.values), "*") && !strcontains(join(",", c.values), "pull_request") && !strcontains(join(",", c.values), "ref:")]]]))
    error_message = "AC-012-6: no wildcard, pull_request or branch subject."
  }
}

run "ac_012_7_deploy_role_is_narrow" {
  command = plan
  assert {
    condition     = alltrue([for a in flatten([for s in data.aws_iam_policy_document.deploy.statement : s.actions]) : length(regexall("^(ecr|ssm|ecs):", a)) > 0 || a == "iam:PassRole"])
    error_message = "AC-012-7: hhd-deploy may use only ECR, SSM image parameters, ECS and PassRole."
  }
  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.deploy.statement : alltrue([for a in s.actions : !strcontains(a, "*")]) && (!contains(coalesce(s.actions, toset([])), "iam:PassRole") || anytrue([for c in s.condition : c.variable == "iam:PassedToService" && c.values == tolist(["ecs-tasks.amazonaws.com"])]))])
    error_message = "AC-012-7: no wildcard actions; PassRole only to ecs-tasks."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.deploy.statement : s.resources if s.sid == "ImageParameters"]) == toset(["arn:aws:ssm:us-east-1:111122223333:parameter/hhd/prod/images/*"])
    error_message = "AC-012-7: hhd-deploy writes only /hhd/prod/images/*."
  }
  assert {
    condition     = aws_iam_role.deploy.max_session_duration == 3600 && aws_iam_role.tofu.max_session_duration == 3600
    error_message = "AC-012-8: one-hour sessions."
  }
}

run "ac_012_8_tofu_role_boundary" {
  command = plan
  assert {
    condition     = aws_iam_policy.tofu_boundary.name == "hhd-tofu-boundary" && aws_iam_role.tofu.permissions_boundary == aws_iam_policy.tofu_boundary.arn
    error_message = "AC-012-8: hhd-tofu carries hhd-tofu-boundary."
  }
  assert {
    condition = alltrue([for a in ["ec2:StartInstances", "ec2:DescribeInstances", "ssm:GetCommandInvocation", "ssm:ListCommandInvocations", "ssm:DescribeInstanceInformation", "ecs:UpdateService", "ecs:DescribeServices", "ecs:ListTasks", "ecs:DescribeTasks", "ecs:ListContainerInstances", "ecs:DescribeContainerInstances"] :
    anytrue([for s in data.aws_iam_policy_document.tofu.statement : s.effect != "Deny" && anytrue([for x in coalesce(s.actions, toset([])) : x == a || (endswith(x, ":*") && startswith(a, trimsuffix(x, "*")))])])])
    error_message = "AC-012-8: the boundary allows start's and stop's operational actions."
  }
  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.tofu.statement : !contains(coalesce(s.actions, toset([])), "ssm:SendCommand") || s.resources == toset(["arn:aws:ssm:us-east-1:111122223333:document/hhd-backup", "arn:aws:ssm:us-east-1:111122223333:document/hhd-restore"]) || anytrue([for c in s.condition : c.variable == "ssm:resourceTag/hhd:stack"])])
    error_message = "AC-012-8: SendCommand only on hhd:stack instances and the two documents."
  }
  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.tofu.statement : !anytrue([for r in s.resources : strcontains(r, "hhd-backups-") && strcontains(r, "/")]) if s.effect != "Deny"])
    error_message = "AC-012-8: hhd-tofu has no backup-bucket object access."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.tofu.statement : s if s.sid == "DenySharingSnapshotsAndImages"]).effect == "Deny" && one([for s in data.aws_iam_policy_document.tofu.statement : s.actions if s.sid == "DenySharingSnapshotsAndImages"]) == toset(["ec2:ModifySnapshotAttribute", "ec2:ModifyImageAttribute", "ec2:DisableSnapshotBlockPublicAccess", "ec2:DisableImageBlockPublicAccess"])
    error_message = "AC-012-8: hhd-tofu can't share snapshots or images, or turn off their block on public access."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.tofu.statement : s.resources if s.sid == "StateObjects"]) == toset(["arn:aws:s3:::hhd-tofu-state-prod/base/*", "arn:aws:s3:::hhd-tofu-state-prod/stack/*"])
    error_message = "AC-012-8: hhd-tofu writes only base and stack state, never bootstrap's."
  }
}

run "ac_012_8_role_creation_requires_boundary" {
  command = plan
  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.tofu.statement : anytrue([for c in s.condition : c.variable == "iam:PermissionsBoundary" && c.values == tolist(["arn:aws:iam::111122223333:policy/hhd-workload-boundary"])]) if contains(coalesce(s.actions, toset([])), "iam:CreateRole") || contains(coalesce(s.actions, toset([])), "iam:PutRolePermissionsBoundary")])
    error_message = "AC-012-8: CreateRole and PutRolePermissionsBoundary only with hhd-workload-boundary."
  }
  assert {
    condition     = alltrue([for s in data.aws_iam_policy_document.tofu.statement : alltrue([for r in s.resources : length(regexall(":(role|policy|instance-profile)/hhd-", r)) > 0 || strcontains(r, "aws-service-role")]) if s.effect != "Deny" && anytrue([for a in coalesce(s.actions, toset([])) : startswith(a, "iam:")])])
    error_message = "AC-012-8: IAM changes only on hhd- names."
  }
}

run "ac_012_8_boundary_cannot_be_removed" {
  command = plan
  assert {
    condition     = toset(["iam:DeleteRolePermissionsBoundary", "iam:CreateUser", "iam:CreateAccessKey", "iam:CreateLoginProfile", "organizations:*", "account:*"]) == toset(flatten([for s in data.aws_iam_policy_document.tofu.statement : coalesce(s.actions, toset([])) if s.sid == "DenyBoundaryRemovalAndIdentityChanges" && s.effect == "Deny"]))
    error_message = "AC-012-8: deny boundary removal, users, access keys, logins, organizations and account."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.tofu.statement : s.resources if s.sid == "DenyBoundaryEdits"]) == toset(["arn:aws:iam::111122223333:policy/hhd-tofu-boundary", "arn:aws:iam::111122223333:policy/hhd-workload-boundary"])
    error_message = "AC-012-8: deny edits to both boundaries."
  }
  assert {
    condition     = one([for s in data.aws_iam_policy_document.tofu.statement : s.resources if s.sid == "DenyPipelineRoleChanges"]) == toset(["arn:aws:iam::111122223333:role/hhd-tofu", "arn:aws:iam::111122223333:role/hhd-deploy"])
    error_message = "AC-012-8: deny changes to the pipeline roles."
  }
}

run "ac_012_8_boundary_covers_workload_roles" {
  command = plan
  # Every action the instance, execution, task and budget action roles use (workload-actions.json) is allowed.
  assert {
    condition = alltrue([for a in flatten([for k, v in local.wl : v if k != "_comment"]) :
    anytrue([for s in data.aws_iam_policy_document.workload_boundary.statement : contains(coalesce(s.actions, toset([])), a)])])
    error_message = "AC-012-8: hhd-workload-boundary must cover every workload role action."
  }
  assert {
    condition     = !anytrue([for s in data.aws_iam_policy_document.workload_boundary.statement : anytrue([for a in s.actions : startswith(a, "iam:") && a != "iam:PassRole"])])
    error_message = "AC-012-8: the workload boundary allows no IAM beyond passing the budget action role."
  }
}
