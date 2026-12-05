# Pipeline identity (AC-012-6 to AC-012-8).
locals {
  wl              = jsondecode(file("${path.module}/../workload-actions.json"))
  region          = "us-east-1"
  role_arn        = "arn:aws:iam::${local.account_id}:role"
  policy_arn      = "arn:aws:iam::${local.account_id}:policy"
  oidc_host       = "token.actions.githubusercontent.com"
  tofu_subject    = "repo:${var.github_repository}:environment:aws-infra"
  deploy_subject  = "repo:${var.github_repository}:environment:aws-deploy"
  backup_bucket   = "arn:aws:s3:::hhd-backups-${local.account_id}"
  cluster_arn     = "arn:aws:ecs:${local.region}:${local.account_id}:cluster/hhd"
  service_arns    = [for s in ["db", "keycloak", "web"] : "arn:aws:ecs:${local.region}:${local.account_id}:service/hhd/${s}"]
  task_role_names = ["hhd-execution", "hhd-task-db", "hhd-task-keycloak", "hhd-task-web"]
  ssm_documents   = ["arn:aws:ssm:${local.region}:${local.account_id}:document/hhd-backup", "arn:aws:ssm:${local.region}:${local.account_id}:document/hhd-restore"]
  protected_roles = ["${local.role_arn}/hhd-tofu", "${local.role_arn}/hhd-deploy"]
  boundary_arns   = ["${local.policy_arn}/hhd-tofu-boundary", "${local.policy_arn}/hhd-workload-boundary"]
}

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://${local.oidc_host}"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "trust" {
  for_each = { tofu = local.tofu_subject, deploy = local.deploy_subject }
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.oidc_host}:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.oidc_host}:sub"
      values   = [each.value]
    }
  }
}

# ---- hhd-deploy (AC-012-7) ----
data "aws_iam_policy_document" "deploy" {
  statement {
    sid       = "EcrAuth"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid = "EcrPushPull"
    actions = [
      "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload", "ecr:DescribeImages",
      "ecr:DescribeRepositories", "ecr:GetDownloadUrlForLayer", "ecr:InitiateLayerUpload", "ecr:PutImage",
      "ecr:UploadLayerPart", "ecr:ListImages",
    ]
    resources = [
      "arn:aws:ecr:${local.region}:${local.account_id}:repository/hhd/*",
      "arn:aws:ecr:${local.region}:${local.account_id}:repository/mirror/*",
    ]
  }
  statement {
    sid       = "ImageParameters"
    actions   = ["ssm:PutParameter", "ssm:GetParameter", "ssm:GetParameters"]
    resources = ["arn:aws:ssm:${local.region}:${local.account_id}:parameter/hhd/prod/images/*"]
  }
  statement {
    sid       = "TaskDefinitions"
    actions   = ["ecs:RegisterTaskDefinition", "ecs:DescribeTaskDefinition"]
    resources = ["*"]
  }
  statement {
    sid       = "Services"
    actions   = ["ecs:UpdateService", "ecs:DescribeServices"]
    resources = local.service_arns
  }
  statement {
    sid       = "PassTaskRoles"
    actions   = ["iam:PassRole"]
    resources = [for r in local.task_role_names : "${local.role_arn}/${r}"]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name                 = "hhd-deploy"
  assume_role_policy   = data.aws_iam_policy_document.trust["deploy"].json
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "deploy" {
  name   = "hhd-deploy"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}

# ---- hhd-tofu and its boundary (AC-012-8) ----
data "aws_iam_policy_document" "tofu" {
  statement {
    sid = "Infrastructure"
    actions = [
      "ec2:*", "ecs:*", "ecr:*", "logs:*", "budgets:*", "sns:*", "autoscaling:Describe*",
      "ssm:PutParameter", "ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath", "ssm:DeleteParameter",
      "ssm:DescribeParameters", "ssm:AddTagsToResource", "ssm:RemoveTagsFromResource", "ssm:ListTagsForResource",
      "ssm:CreateDocument", "ssm:UpdateDocument", "ssm:UpdateDocumentDefaultVersion", "ssm:DeleteDocument",
      "ssm:DescribeDocument", "ssm:DescribeDocumentPermission", "ssm:GetDocument", "ssm:CreateAssociation",
      "ssm:UpdateAssociation", "ssm:DeleteAssociation", "ssm:DescribeAssociation", "ssm:ListAssociations",
      "ssm:GetCommandInvocation", "ssm:ListCommandInvocations", "ssm:DescribeInstanceInformation",
    ]
    resources = ["*"]
  }
  statement {
    sid       = "SendOnlyBackupAndRestoreToStackInstances"
    actions   = ["ssm:SendCommand"]
    resources = ["arn:aws:ec2:${local.region}:${local.account_id}:instance/*"]
    condition {
      test     = "StringLike"
      variable = "ssm:resourceTag/hhd:stack"
      values   = ["*"]
    }
  }
  statement {
    sid       = "SendOnlyBackupAndRestoreDocuments"
    actions   = ["ssm:SendCommand"]
    resources = local.ssm_documents
  }
  statement {
    sid       = "BackupBucketConfigurationOnly"
    actions   = ["s3:*"]
    resources = [local.backup_bucket]
  }
  statement {
    # base and stack only: bootstrap's state is Jon's, applied as admin, so a pipeline run can't rewrite it.
    sid       = "StateObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.state.arn}/base/*", "${aws_s3_bucket.state.arn}/stack/*"]
  }
  statement {
    sid       = "StateList"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [aws_s3_bucket.state.arn]
  }
  statement {
    sid       = "StateKey"
    actions   = ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey", "kms:DescribeKey"]
    resources = [aws_kms_key.state.arn]
  }
  statement {
    sid       = "SecureStringsThroughSsm"
    actions   = ["kms:Encrypt", "kms:Decrypt", "kms:DescribeKey"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${local.region}.amazonaws.com"]
    }
  }
  statement {
    sid       = "CreateRolesOnlyWithWorkloadBoundary"
    actions   = ["iam:CreateRole", "iam:PutRolePermissionsBoundary"]
    resources = ["${local.role_arn}/hhd-*"]
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = ["${local.policy_arn}/hhd-workload-boundary"]
    }
  }
  statement {
    sid = "ManageHhdRolesAndPolicies"
    actions = [
      "iam:GetRole", "iam:DeleteRole", "iam:TagRole", "iam:UntagRole", "iam:UpdateRole", "iam:UpdateAssumeRolePolicy",
      "iam:AttachRolePolicy", "iam:DetachRolePolicy", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:GetRolePolicy",
      "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole", "iam:PassRole",
      "iam:CreatePolicy", "iam:DeletePolicy", "iam:GetPolicy", "iam:GetPolicyVersion", "iam:CreatePolicyVersion",
      "iam:DeletePolicyVersion", "iam:ListPolicyVersions", "iam:TagPolicy", "iam:UntagPolicy",
      "iam:CreateInstanceProfile", "iam:DeleteInstanceProfile", "iam:GetInstanceProfile", "iam:TagInstanceProfile",
      "iam:AddRoleToInstanceProfile", "iam:RemoveRoleFromInstanceProfile",
    ]
    resources = ["${local.role_arn}/hhd-*", "${local.policy_arn}/hhd-*", "arn:aws:iam::${local.account_id}:instance-profile/hhd-*"]
  }
  statement {
    sid       = "ServiceLinkedRoles"
    actions   = ["iam:CreateServiceLinkedRole"]
    resources = ["arn:aws:iam::${local.account_id}:role/aws-service-role/*"]
  }
  statement {
    sid       = "DenyBoundaryRemovalAndIdentityChanges"
    effect    = "Deny"
    actions   = ["iam:DeleteRolePermissionsBoundary", "iam:CreateUser", "iam:CreateAccessKey", "iam:CreateLoginProfile", "organizations:*", "account:*"]
    resources = ["*"]
  }
  statement {
    # The data volume holds every password hash and all app data: no public or cross-account snapshots or images.
    sid       = "DenySharingSnapshotsAndImages"
    effect    = "Deny"
    actions   = ["ec2:ModifySnapshotAttribute", "ec2:ModifyImageAttribute", "ec2:DisableSnapshotBlockPublicAccess", "ec2:DisableImageBlockPublicAccess"]
    resources = ["*"]
  }
  statement {
    sid       = "DenyBoundaryEdits"
    effect    = "Deny"
    actions   = ["iam:CreatePolicyVersion", "iam:DeletePolicy", "iam:DeletePolicyVersion", "iam:SetDefaultPolicyVersion", "iam:TagPolicy", "iam:UntagPolicy"]
    resources = local.boundary_arns
  }
  statement {
    sid         = "DenyPipelineRoleChanges"
    effect      = "Deny"
    not_actions = ["iam:GetRole", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:GetRolePolicy"]
    resources   = local.protected_roles
  }
  statement {
    sid       = "DenyOidcStateBucketAndKeyPolicyChanges"
    effect    = "Deny"
    actions   = ["iam:*OpenIDConnectProvider*", "s3:PutBucketPolicy", "s3:DeleteBucketPolicy", "kms:PutKeyPolicy", "kms:ScheduleKeyDeletion", "kms:DisableKey"]
    resources = [aws_iam_openid_connect_provider.github.arn, aws_s3_bucket.state.arn, aws_kms_key.state.arn]
  }
}

resource "aws_iam_policy" "tofu_boundary" {
  name   = "hhd-tofu-boundary"
  policy = data.aws_iam_policy_document.tofu.json
}

resource "aws_iam_role" "tofu" {
  name                 = "hhd-tofu"
  assume_role_policy   = data.aws_iam_policy_document.trust["tofu"].json
  permissions_boundary = aws_iam_policy.tofu_boundary.arn
  max_session_duration = 3600
}

resource "aws_iam_role_policy" "tofu" {
  name   = "hhd-tofu"
  role   = aws_iam_role.tofu.id
  policy = data.aws_iam_policy_document.tofu.json
}

# ---- hhd-workload-boundary: caps every role hhd-tofu creates (AC-012-8) ----
data "aws_iam_policy_document" "workload_boundary" {
  statement {
    sid       = "EcsAgentEcrPullAndSsmCore"
    actions   = concat(local.wl.ecs_agent, local.wl.ecr_pull, local.wl.ssm_core)
    resources = ["*"]
  }
  statement {
    sid       = "Parameters"
    actions   = ["ssm:GetParameters"]
    resources = ["arn:aws:ssm:${local.region}:${local.account_id}:parameter/hhd/prod/*"]
  }
  statement {
    sid       = "DecryptThroughSsm"
    actions   = ["kms:Decrypt"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${local.region}.amazonaws.com"]
    }
  }
  statement {
    sid       = "BackupObjects"
    actions   = ["s3:PutObject", "s3:GetObject"]
    resources = ["${local.backup_bucket}/daily/*", "${local.backup_bucket}/shutdown/*"]
  }
  statement {
    sid       = "BackupList"
    actions   = ["s3:ListBucket"]
    resources = [local.backup_bucket]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["daily/*", "shutdown/*", "daily/", "shutdown/"]
    }
  }
  statement {
    sid       = "KillSwitchStop"
    actions   = ["ec2:StopInstances"]
    resources = ["arn:aws:ec2:${local.region}:${local.account_id}:instance/*"]
    condition {
      test     = "StringLike"
      variable = "aws:ResourceTag/hhd:stack"
      values   = ["*"]
    }
  }
  statement {
    sid       = "KillSwitchAutomation"
    actions   = ["ssm:StartAutomationExecution", "ssm:GetAutomationExecution"]
    resources = ["arn:aws:ssm:${local.region}::automation-definition/AWS-StopEC2Instance:*", "arn:aws:ssm:${local.region}:${local.account_id}:automation-execution/*"]
  }
  statement {
    sid       = "KillSwitchDescribe"
    actions   = ["ec2:DescribeInstanceStatus"]
    resources = ["*"]
  }
  statement {
    sid       = "KillSwitchPassSelf"
    actions   = ["iam:PassRole"]
    resources = ["${local.role_arn}/hhd-budget-action"]
  }
}

resource "aws_iam_policy" "workload_boundary" {
  name   = "hhd-workload-boundary"
  policy = data.aws_iam_policy_document.workload_boundary.json
}
