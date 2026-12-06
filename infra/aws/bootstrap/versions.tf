# Root module: bootstrap (AC-012-1, AC-012-2). First apply runs with a local backend override; see README.
terraform {
  required_version = ">= 1.13, < 1.14"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  backend "s3" {
    bucket       = var.state_bucket
    key          = "bootstrap/terraform.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true
  }
  encryption {
    key_provider "aws_kms" "state" {
      kms_key_id = "alias/hhd-tofu-state"
      region     = "us-east-1"
      key_spec   = "AES_256"
    }
    method "aes_gcm" "state" {
      keys = key_provider.aws_kms.state
    }
    state {
      method   = method.aes_gcm.state
      enforced = true
    }
    plan {
      method   = method.aes_gcm.state
      enforced = true
    }
  }
}

provider "aws" {
  region = "us-east-1"
  default_tags { tags = { project = "hhd", layer = "bootstrap" } }
}
