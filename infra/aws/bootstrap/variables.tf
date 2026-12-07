variable "state_bucket" {
  description = "Name of the state bucket (globally unique)."
  type        = string
  default     = "hhd-tofu-state-prod"
}

variable "github_repository" {
  description = "owner/name of the only repository allowed to assume the pipeline roles."
  type        = string
  default     = "JonTrotter/human-help-desk"
}

variable "state_key_id" {
  description = "ID of the state key created by hand before the first apply (README step 4); adopted by the import block."
  type        = string
  default     = "alias/hhd-tofu-state"
}

variable "adopt_state_key" {
  description = "Adopt the hand-made state key with the import block. Only tests set this to false."
  type        = bool
  default     = true
}
