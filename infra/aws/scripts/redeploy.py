"""Register a task-definition revision that differs only in image, and update the service (AC-012-37).

  redeploy.py SERVICE CONTAINER=IMAGE [CONTAINER=IMAGE ...]
"""
import json
import subprocess
import sys

KEEP = ["family", "taskRoleArn", "executionRoleArn", "networkMode", "containerDefinitions", "volumes",
        "placementConstraints", "requiresCompatibilities", "cpu", "memory"]


def aws(*args):
    return json.loads(subprocess.run(["aws", *args, "--output", "json"], check=True, capture_output=True, text=True).stdout)


def main(argv):
    service, images = argv[0], dict(a.split("=", 1) for a in argv[1:])
    current = aws("ecs", "describe-services", "--cluster", "hhd", "--services", service)["services"][0]["taskDefinition"]
    td = aws("ecs", "describe-task-definition", "--task-definition", current)["taskDefinition"]
    for c in td["containerDefinitions"]:
        if c["name"] in images:
            c["image"] = images[c["name"]]
    new = {k: td[k] for k in KEEP if k in td}
    arn = aws("ecs", "register-task-definition", "--cli-input-json", json.dumps(new))["taskDefinition"]["taskDefinitionArn"]
    aws("ecs", "update-service", "--cluster", "hhd", "--service", service, "--task-definition", arn)
    print(f"{service}: {arn}")


if __name__ == "__main__":
    main(sys.argv[1:])  # an uncaught error exits non-zero
