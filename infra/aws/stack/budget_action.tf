# The kill switch: stop the instance at 100% of actual cost (AC-012-36). Lives here because the ID changes per start.
data "aws_iam_policy_document" "assume_budgets" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["budgets.amazonaws.com"]
    }
    # Only this account's budgets may use the role (confused deputy).
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "budget_action" {
  name                 = "hhd-budget-action"
  assume_role_policy   = data.aws_iam_policy_document.assume_budgets.json
  permissions_boundary = local.boundary
}

data "aws_iam_policy_document" "budget_action" {
  statement {
    sid       = "StopOnlyThisInstance"
    actions   = ["ec2:StopInstances"]
    resources = [module.host.instance_arn]
  }
  statement {
    sid       = "Describe"
    actions   = ["ec2:DescribeInstanceStatus"]
    resources = ["*"]
  }
  statement {
    sid       = "Automation"
    actions   = ["ssm:StartAutomationExecution", "ssm:GetAutomationExecution"]
    resources = ["arn:aws:ssm:us-east-1::automation-definition/AWS-StopEC2Instance:*", "arn:aws:ssm:us-east-1:${data.aws_caller_identity.current.account_id}:automation-execution/*"]
  }
  statement {
    sid       = "PassSelf"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.budget_action.arn]
  }
}

resource "aws_iam_role_policy" "budget_action" {
  name   = "hhd-budget-action"
  role   = aws_iam_role.budget_action.id
  policy = data.aws_iam_policy_document.budget_action.json
}

resource "aws_budgets_budget_action" "stop" {
  budget_name        = local.base.budget_name
  action_type        = "RUN_SSM_DOCUMENTS"
  approval_model     = "AUTOMATIC"
  notification_type  = "ACTUAL"
  execution_role_arn = aws_iam_role.budget_action.arn

  action_threshold {
    action_threshold_type  = "PERCENTAGE"
    action_threshold_value = 100
  }

  definition {
    ssm_action_definition {
      action_sub_type = "STOP_EC2_INSTANCES"
      instance_ids    = [module.host.instance_id]
      region          = "us-east-1"
    }
  }

  subscriber {
    address           = local.base.budget_topic_arn
    subscription_type = "SNS"
  }
}
