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
    condition     = strcontains(cloudflare_ruleset.rate_limit.rules[0].expression, "starts_with(http.request.uri.path, \"/realms/hhd/login-actions/\")") && strcontains(cloudflare_ruleset.rate_limit.rules[0].expression, "starts_with(http.request.uri.path, \"/realms/hhd/protocol/openid-connect/token\")")
    error_message = "AC-012-33: the same rule covers posts to Keycloak's login form and token endpoint."
  }
  assert {
    condition     = cloudflare_ruleset.rate_limit.rules[0].ratelimit.period == 10 && cloudflare_ruleset.rate_limit.rules[0].ratelimit.mitigation_timeout == 10 && cloudflare_ruleset.rate_limit.rules[0].ratelimit.requests_per_period == 20 && contains(cloudflare_ruleset.rate_limit.rules[0].ratelimit.characteristics, "ip.src")
    error_message = "AC-012-33: per IP over 10 s, 10 s block, threshold 20 by default."
  }
}

run "ac_012_32_edge_normalizes_urls_to_the_origin" {
  command = plan
  assert {
    condition     = cloudflare_url_normalization_settings.this.type == "cloudflare" && cloudflare_url_normalization_settings.this.scope == "both"
    error_message = "AC-012-32: Cloudflare normalizes URLs, and the origin gets the normalized URL."
  }
}

run "ac_012_32_edge_blocks_other_auth_paths" {
  command = plan
  assert {
    condition     = cloudflare_ruleset.auth_paths.phase == "http_request_firewall_custom" && length(cloudflare_ruleset.auth_paths.rules) == 1 && cloudflare_ruleset.auth_paths.rules[0].action == "block"
    error_message = "AC-012-32: one blocking custom rule for the auth hostname."
  }
  assert {
    condition = alltrue([for part in [
      "starts_with(lower(http.host), \"aws-auth.humanhelpdesk.fyi\")",
      "not (http.request.uri.path eq \"/realms/hhd\" or starts_with(http.request.uri.path, \"/realms/hhd/\") or http.request.uri.path eq \"/resources\" or starts_with(http.request.uri.path, \"/resources/\"))",
      "raw.http.request.uri.path contains \"..\"",
      "lower(raw.http.request.uri.path) contains \"%2e\"",
      "lower(raw.http.request.uri.path) contains \"%2f\"",
      "lower(raw.http.request.uri.path) contains \"%5c\"",
    ] : strcontains(cloudflare_ruleset.auth_paths.rules[0].expression, part)])
    error_message = "AC-012-32: blocks every auth-hostname path outside /realms/hhd and /resources, and dot-segments or encoded dots and slashes in the raw path."
  }
}
