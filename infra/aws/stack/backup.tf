# Backups and restore run on the instance, as the instance role (AC-012-26 to AC-012-28).
locals {
  script = file("${path.module}/../scripts/hhd-backup.sh")
  run_script = [
    "set -euo pipefail",
    "cat > /usr/local/bin/hhd-backup <<'HHD_SCRIPT'",
    local.script,
    "HHD_SCRIPT",
    "chmod 0755 /usr/local/bin/hhd-backup",
  ]
}

resource "aws_ssm_document" "backup" {
  name            = "hhd-backup"
  document_type   = "Command"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "2.2"
    description   = "pg_dump hhd and keycloak to the backup bucket, or check the shutdown dumps."
    parameters    = { mode = { type = "String", allowedValues = ["daily", "shutdown", "check"], default = "daily" } }
    mainSteps = [{
      action = "aws:runShellScript", name = "backup",
      inputs = { timeoutSeconds = "1800", runCommand = concat(local.run_script, ["BACKUP_BUCKET='${local.base.backup_bucket}' /usr/local/bin/hhd-backup {{ mode }}"]) }
    }]
  })
}

resource "aws_ssm_document" "restore" {
  name            = "hhd-restore"
  document_type   = "Command"
  document_format = "JSON"
  content = jsonencode({
    schemaVersion = "2.2"
    description   = "Restore the newest dump set into empty databases only."
    mainSteps = [{
      action = "aws:runShellScript", name = "restore",
      inputs = { timeoutSeconds = "1800", runCommand = concat(local.run_script, ["BACKUP_BUCKET='${local.base.backup_bucket}' /usr/local/bin/hhd-backup restore"]) }
    }]
  })
}

resource "aws_ssm_association" "daily" {
  name                = aws_ssm_document.backup.name
  association_name    = "hhd-backup-daily"
  schedule_expression = "cron(0 7 * * ? *)"
  parameters          = { mode = "daily" }
  targets {
    key    = "InstanceIds"
    values = [module.host.instance_id]
  }
}
