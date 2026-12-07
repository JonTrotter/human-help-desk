variable "state_bucket" {
  type    = string
  default = "hhd-tofu-state-prod"
}

variable "zone_name" {
  type    = string
  default = "humanhelpdesk.fyi"
}

variable "budget_limit_usd" {
  description = "Monthly cost budget in USD (AC-012-35)."
  type        = number
  default     = 34
}

variable "budget_email" {
  description = "Where budget alerts go. From the aws-infra environment secret BUDGET_EMAIL; never committed."
  type        = string
  sensitive   = true
}

variable "rate_limit_requests" {
  description = "POST /api/* requests per IP per 10 seconds before a 10-second block (AC-012-33)."
  type        = number
  default     = 20
}

variable "auth_hostname" {
  description = "Keycloak's public hostname; must match the stack layer's auth_hostname."
  type        = string
  default     = "aws-auth.humanhelpdesk.fyi"
}
