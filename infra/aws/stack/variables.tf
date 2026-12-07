variable "state_bucket" {
  type    = string
  default = "hhd-tofu-state-prod"
}
variable "instance_type" {
  type    = string
  default = "t4g.small"
}
variable "data_volume_size_gib" {
  type    = number
  default = 10
}
variable "cloudflare_account_id" {
  description = "From the aws-infra environment variable CLOUDFLARE_ACCOUNT_ID."
  type        = string
}
variable "app_hostname" {
  type    = string
  default = "aws.humanhelpdesk.fyi"
}
variable "auth_hostname" {
  type    = string
  default = "aws-auth.humanhelpdesk.fyi"
}
variable "network_mode" {
  type    = string
  default = "bridge"
}
variable "capacity" {
  type    = string
  default = "EC2"
}
