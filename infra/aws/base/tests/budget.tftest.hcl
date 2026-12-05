# AC-012-35
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "111122223333" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:us-east-1:111122223333:hhd-budget" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::hhd-backups-111122223333" }
  }
}
mock_provider "cloudflare" {
  mock_data "cloudflare_zone" {
    defaults = { zone_id = "0123456789abcdef0123456789abcdef" }
  }
}
mock_provider "random" {}

variables {
  budget_email = "budget@example.com"
}

run "ac_012_35_budget_and_alerts" {
  command = plan
  assert {
    condition     = aws_budgets_budget.monthly.budget_type == "COST" && tonumber(aws_budgets_budget.monthly.limit_amount) == 34 && aws_budgets_budget.monthly.time_unit == "MONTHLY"
    error_message = "AC-012-35: a $34 monthly cost budget."
  }
  assert {
    condition     = toset([for n in aws_budgets_budget.monthly.notification : "${n.notification_type}:${n.threshold}"]) == toset(["ACTUAL:50", "ACTUAL:80", "ACTUAL:100", "FORECASTED:100"])
    error_message = "AC-012-35: alerts at 50, 80 and 100% actual and 100% forecast."
  }
  assert {
    condition     = alltrue([for n in aws_budgets_budget.monthly.notification : n.subscriber_sns_topic_arns == toset([aws_sns_topic.budget.arn])]) && aws_sns_topic_subscription.budget.protocol == "email"
    error_message = "AC-012-35: through the SNS topic to the budget email."
  }
}
