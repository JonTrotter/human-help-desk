# These become GitHub environment variables, not secrets (README).
output "account_id" { value = local.account_id }
output "tofu_role_arn" { value = aws_iam_role.tofu.arn }
output "deploy_role_arn" { value = aws_iam_role.deploy.arn }
output "state_bucket" { value = aws_s3_bucket.state.id }
output "state_kms_key_arn" { value = aws_kms_key.state.arn }
output "workload_boundary_arn" { value = aws_iam_policy.workload_boundary.arn }
