# Remotely managed Cloudflare Tunnel (AC-012-32).
variable "account_id" { type = string }
variable "zone_id" { type = string }
variable "app_hostname" { type = string }
variable "auth_hostname" { type = string }
variable "app_service" { type = string }
variable "auth_service" { type = string }

resource "random_bytes" "secret" {
  length = 32
}

resource "cloudflare_zero_trust_tunnel_cloudflared" "this" {
  account_id    = var.account_id
  name          = "hhd-aws"
  config_src    = "cloudflare"
  tunnel_secret = random_bytes.secret.base64
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "this" {
  account_id = var.account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.this.id
  config = {
    ingress = [
      { hostname = var.app_hostname, service = var.app_service },
      # Only the hhd realm and static resources; the admin console and master realm get 404.
      { hostname = var.auth_hostname, path = "^/(realms/hhd|resources)(/|$)", service = var.auth_service },
      { service = "http_status:404" },
    ]
  }
}

resource "cloudflare_dns_record" "this" {
  for_each = toset([var.app_hostname, var.auth_hostname])
  zone_id  = var.zone_id
  name     = each.value
  type     = "CNAME"
  content  = "${cloudflare_zero_trust_tunnel_cloudflared.this.id}.cfargotunnel.com"
  proxied  = true
  ttl      = 1
}

data "cloudflare_zero_trust_tunnel_cloudflared_token" "this" {
  account_id = var.account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.this.id
}

output "token" {
  value     = data.cloudflare_zero_trust_tunnel_cloudflared_token.this.token
  sensitive = true
}
output "ingress" { value = cloudflare_zero_trust_tunnel_cloudflared_config.this.config.ingress }
output "dns_records" { value = cloudflare_dns_record.this }
