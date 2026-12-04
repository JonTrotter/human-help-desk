# Read by stack through terraform_remote_state (AC-012-5).
output "ecr_repository_urls" { value = { for k, r in aws_ecr_repository.this : k => r.repository_url } }
output "ecr_repository_arns" { value = [for r in aws_ecr_repository.this : r.arn] }
output "secret_arns" { value = merge({ for k, p in aws_ssm_parameter.internal : k => p.arn }, { for k, p in aws_ssm_parameter.database_url : k => p.arn }, { for k, p in aws_ssm_parameter.outside : k => p.arn }) }
output "image_parameter_names" { value = { for k, p in aws_ssm_parameter.image : k => p.name } }
output "backup_bucket" { value = aws_s3_bucket.backup.id }
output "backup_bucket_arn" { value = aws_s3_bucket.backup.arn }
output "log_groups" { value = { for k, g in aws_cloudwatch_log_group.service : k => g.name } }
output "log_group_arns" { value = [for g in aws_cloudwatch_log_group.service : g.arn] }
output "budget_name" { value = aws_budgets_budget.monthly.name }
output "budget_topic_arn" { value = aws_sns_topic.budget.arn }
output "zone_id" { value = data.cloudflare_zone.this.zone_id }
