# AC-012-33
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

run "ac_012_33_rate_limit_rule" {
  command = plan
  assert {
    condition     = cloudflare_ruleset.rate_limit.phase == "http_ratelimit" && length(cloudflare_ruleset.rate_limit.rules) == 1
    error_message = "AC-012-33: one rate-limiting rule."
  }
  assert {
    condition     = strcontains(cloudflare_ruleset.rate_limit.rules[0].expression, "http.request.method eq \"POST\"") && strcontains(cloudflare_ruleset.rate_limit.rules[0].expression, "starts_with(http.request.uri.path, \"/api/\")") && cloudflare_ruleset.rate_limit.rules[0].action == "block"
    error_message = "AC-012-33: block POST /api/*."
  }
  assert {
    condition     = cloudflare_ruleset.rate_limit.rules[0].ratelimit.period == 10 && cloudflare_ruleset.rate_limit.rules[0].ratelimit.mitigation_timeout == 10 && cloudflare_ruleset.rate_limit.rules[0].ratelimit.requests_per_period == 20 && contains(cloudflare_ruleset.rate_limit.rules[0].ratelimit.characteristics, "ip.src")
    error_message = "AC-012-33: per IP over 10 s, 10 s block, threshold 20 by default."
  }
}
