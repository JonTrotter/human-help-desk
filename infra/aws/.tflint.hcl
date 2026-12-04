plugin "terraform" {
  enabled = true
  preset  = "recommended"
}

plugin "aws" {
  enabled = true
  version = "0.40.0"
  source  = "github.com/terraform-linters/tflint-ruleset-aws"
}

# Modules keep variables and outputs beside their resources in one main.tf.
rule "terraform_standard_module_structure" {
  enabled = false
}
