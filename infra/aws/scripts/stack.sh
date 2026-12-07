#!/bin/bash
# Steps for the stack workflow (AC-012-27, AC-012-28, AC-012-30). Runs as hhd-tofu. Never prints secret values.
set -euo pipefail
cluster=hhd

instance_id() {
  aws ec2 describe-instances --filters "Name=tag-key,Values=hhd:stack" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
    --query 'Reservations[].Instances[].InstanceId' --output text | awk '{print $1}'
}

case "${1:?}" in
  check-outside-keys)
    names=(/hhd/prod/moderation/typesafe-api-key /hhd/prod/moderation/openai-api-key /hhd/prod/llm/openrouter-api-key)
    # Unset placeholders and parameters that don't exist both fail.
    missing=$(aws ssm get-parameters --with-decryption --names "${names[@]}" \
      --query '[Parameters[?Value==`unset`].Name, InvalidParameters][]' --output text)
    if [ -n "$missing" ] && [ "$missing" != "None" ]; then
      echo "::error::HHD_OUTSIDE_KEYS_UNSET: fill these parameters first: $missing"; exit 1
    fi
    echo "All outside keys are set." ;;
  wait-ready)
    id=$(instance_id)
    [ -n "$id" ] || { echo "::error::HHD_NO_INSTANCE: no hhd:stack instance"; exit 1; }
    state=$(aws ec2 describe-instances --instance-ids "$id" --query 'Reservations[0].Instances[0].State.Name' --output text)
    if [ "$state" = stopped ]; then echo "Starting $id (stopped, perhaps by the budget action)"; aws ec2 start-instances --instance-ids "$id" > /dev/null; fi
    for _ in $(seq 1 60); do
      ssm=$(aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$id" --query 'InstanceInformationList[0].PingStatus' --output text)
      arns=$(aws ecs list-container-instances --cluster "$cluster" --status ACTIVE --query 'containerInstanceArns' --output text)
      [ "$ssm" = Online ] && [ -n "$arns" ] && [ "$arns" != None ] && { echo "SSM Online, ECS ACTIVE"; exit 0; }
      sleep 10
    done
    [ "$ssm" = Online ] || { echo "::error::HHD_SSM_NOT_ONLINE: $id's SSM agent isn't Online after 10 minutes"; exit 1; }
    echo "::error::HHD_ECS_NOT_ACTIVE: no ACTIVE container instance in $cluster after 10 minutes"; exit 1 ;;
  scale)
    n="${2:?}"
    for s in keycloak web; do aws ecs update-service --cluster "$cluster" --service "$s" --desired-count "$n" > /dev/null; done
    if [ "$n" = 0 ]; then
      for _ in $(seq 1 60); do
        left=$( { aws ecs list-tasks --cluster "$cluster" --service-name keycloak --desired-status RUNNING --query 'taskArns' --output text; aws ecs list-tasks --cluster "$cluster" --service-name web --desired-status RUNNING --query 'taskArns' --output text; } | tr -d '[:space:]')
        [ -z "$left" ] && { echo "keycloak and web drained"; exit 0; }
        sleep 10
      done
      echo "::error::HHD_DRAIN_TIMEOUT: tasks still running"; exit 1
    fi
    aws ecs wait services-stable --cluster "$cluster" --services keycloak web ;;
  backup|restore)
    id=$(instance_id)
    if [ "$1" = restore ]; then
      # The restore's emptiness checks need db running; hhd-backup then waits for pg_isready and db-init (AC-012-28).
      aws ecs wait services-stable --cluster "$cluster" --services db || { echo "::error::HHD_DB_NOT_STABLE: the db service isn't stable after 10 minutes; restoring nothing"; exit 1; }
      doc=hhd-restore; params='{}'
    else doc=hhd-backup; params="{\"mode\":[\"${2:?}\"]}"; fi
    cmd=$(aws ssm send-command --instance-ids "$id" --document-name "$doc" --parameters "$params" --query 'Command.CommandId' --output text)
    inv() { aws ssm get-command-invocation --command-id "$cmd" --instance-id "$id" --query "$1" --output text; }
    # Poll up to the documents' 30-minute timeout; the CLI's command-executed waiter gives up after 100 seconds.
    for _ in $(seq 1 360); do
      case "$(inv Status 2>/dev/null || echo Pending)" in Pending|InProgress|Delayed) sleep 5 ;; *) break ;; esac
    done
    # Only hhd-backup's own status lines reach the log; anything else (a database error quoting a row) stays on the
    # instance in /var/log/hhd-backup.err (AC-012-31).
    { inv StandardOutputContent; inv StandardErrorContent; } | grep -E '^(HHD_[A-Z_]+:|hhd-backup:|no dump found)' || true
    code=${doc#hhd-}; code=${code^^}; code=${code//-/_}  # hhd-restore -> RESTORE
    [ "$(inv Status)" = Success ] || { echo "::error::HHD_${code}_FAILED: see the lines above; details in /var/log/hhd-backup.err on the instance"; exit 1; } ;;
  *) echo "unknown step: $1" >&2; exit 2 ;;
esac
