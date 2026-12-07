"""SPEC-012 policy tests: workflows, state config, images and the production realm."""
import json
import re

import yaml

from conftest import AWS, ROOT, all_workflows, load, steps, wf_path

LAYERS = ["bootstrap", "base", "stack"]


def versions(layer):
    return (AWS / layer / "versions.tf").read_text()


def test_ac_012_1_backends_use_lockfile():
    for layer in LAYERS:
        backend = re.search(r'backend "s3" \{(.*?)\n  \}', versions(layer), re.S).group(1)
        assert "bucket" in backend
        assert f'key          = "{layer}/terraform.tfstate"' in backend
        assert re.search(r"use_lockfile\s*=\s*true", backend)
        assert "dynamodb_table" not in backend


def test_ac_012_2_encryption_enforced():
    for layer in LAYERS:
        v = versions(layer)
        assert 'key_provider "aws_kms" "state"' in v and 'kms_key_id = "alias/hhd-tofu-state"' in v
        assert 'key_spec   = "AES_256"' in v and 'method "aes_gcm" "state"' in v
        for block in ("state", "plan"):
            assert re.search(rf"\n    {block} \{{\n      method   = method.aes_gcm.state\n      enforced = true", v)
    for tf in AWS.rglob("*.tf"):
        text = tf.read_text()
        assert "pbkdf2" not in text and '"unencrypted"' not in text and "passphrase" not in text, tf


def test_ac_012_9_infra_checks_steps():
    wf = load("infra-checks.yml")
    assert set(wf["on"]["pull_request"]["paths"]) >= {"infra/**", ".github/workflows/**"}
    assert wf["jobs"]["tofu"]["strategy"]["matrix"]["layer"] == LAYERS
    runs = " ".join(s.get("run", "") for j in wf["jobs"].values() for s in j["steps"])
    for needle in ["tofu fmt -check -recursive", "init -backend=false", "validate", "test", "tflint", "checkov",
                   "--framework terraform github_actions dockerfile", "infra/policy/checkov", "pytest", "bats"]:
        assert needle in runs, needle
    trivy = [s for s in wf["jobs"]["scan"]["steps"] if "trivy" in s.get("uses", "")][0]
    assert trivy["with"]["scan-type"] == "config" and trivy["with"]["severity"] == "HIGH,CRITICAL"


def test_ac_012_10_infracost_threshold():
    wf = load("infra-checks.yml")
    job = wf["jobs"]["infracost"]
    assert job["env"]["LIMIT_USD"] == "34"
    runs = " ".join(s.get("run", "") for s in job["steps"])
    assert "infracost diff" in runs and "infracost comment github" in runs and "--behavior update" in runs
    assert "plan" not in runs.replace("infracost", "")
    cfg = (AWS / "infracost.yml").read_text()
    assert "infra/aws/base" in cfg and "infra/aws/stack" in cfg and "infracost-usage.yml" in cfg


def test_ac_012_11_no_credentials_on_pull_requests():
    # Every event that can carry text or code from someone other than Jon (PR #72 review: issues, reviews,
    # discussions and repository_dispatch run on main too, so the main-only aws-deploy environment would accept them).
    risky = {"pull_request", "pull_request_target", "pull_request_review", "pull_request_review_comment",
             "issue_comment", "issues", "discussion", "discussion_comment", "repository_dispatch", "workflow_run",
             "fork", "watch", "gollum", "milestone", "label", "merge_group"}
    for path in all_workflows():
        doc = yaml.safe_load(path.read_text())
        doc["on"] = doc.get("on", doc.get(True))
        on = doc["on"]
        triggers = {on} if isinstance(on, str) else set(on)
        if not triggers & risky:
            continue
        text = path.read_text()
        assert "id-token: write" not in text, path.name
        for banned in ("aws-actions/configure-aws-credentials", "aws-infra", "aws-deploy"):
            assert banned not in text, f"{path.name} references {banned}"


def test_ac_012_13_release_signs_and_attests():
    wf = load("release.yml")
    assert wf["on"] == {"push": {"branches": ["main"]}}
    images = wf["jobs"]["images"]
    assert images["runs-on"] == "ubuntu-24.04-arm" and images["environment"] == "aws-deploy"
    assert {m["target"] for m in images["strategy"]["matrix"]["include"]} == {"runtime", "checker", "keycloak"}
    build = [s for s in images["steps"] if "build-push-action" in s.get("uses", "")][0]
    assert build["with"]["platforms"] == "linux/arm64"
    assert build["with"]["tags"].endswith(":${{ github.sha }}")
    text = wf_path("release.yml").read_text()
    assert "latest" not in text
    assert "cosign sign --yes" in text and "cosign attest --yes --type spdxjson" in text and "spdx-json" in text
    assert "@${{ steps.build.outputs.digest }}" in text


def test_ac_012_14_prod_realm_has_no_users_or_secrets():
    realm = json.loads((ROOT / "deploy" / "keycloak" / "hhd-realm.prod.json").read_text())
    assert not realm.get("users")
    text = json.dumps(realm)
    assert "local-only" not in text and "localhost" not in text and "\"credentials\"" not in text
    for client in realm.get("clients", []):
        assert client.get("secret") in (None, "${HHD_OIDC_CLIENT_SECRET}")


def test_ac_012_14_prod_realm_limits_password_guessing():
    # Temporary lockout after 10 failures in 12 hours, up to 15 minutes, and a password policy (PR #72 review).
    realm = json.loads((ROOT / "deploy" / "keycloak" / "hhd-realm.prod.json").read_text())
    assert realm["bruteForceProtected"] is True and realm["permanentLockout"] is False
    assert realm["failureFactor"] <= 10 and realm["maxFailureWaitSeconds"] >= 900
    for rule in ["length(12)", "notUsername", "notEmail"]:
        assert rule in realm["passwordPolicy"], rule


def test_ac_012_14_prod_realm_flows_stay_locked_down():
    # Production Keycloak's realm: no self-registration, one confidential client, code flow with PKCE only, and
    # exact redirect URIs. Any widening has to change this test (and the file is a gated path).
    realm = json.loads((ROOT / "deploy" / "keycloak" / "hhd-realm.prod.json").read_text())
    assert realm["registrationAllowed"] is False and realm["resetPasswordAllowed"] is False
    assert realm["sslRequired"] == "external"
    assert [c["clientId"] for c in realm["clients"]] == ["admin-cli", "hhd-web"]
    # Keycloak creates admin-cli in every realm as a public client with password grants; the file overrides it.
    cli = realm["clients"][0]
    assert cli["enabled"] is False and cli["directAccessGrantsEnabled"] is False and cli["standardFlowEnabled"] is False
    assert not any(c.get("directAccessGrantsEnabled", False) or c.get("implicitFlowEnabled", False) for c in realm["clients"])
    web = realm["clients"][1]
    assert web["publicClient"] is False and web["standardFlowEnabled"] is True
    assert web["implicitFlowEnabled"] is False and web["directAccessGrantsEnabled"] is False
    assert web["serviceAccountsEnabled"] is False
    assert web["redirectUris"] == ["https://aws.humanhelpdesk.com/api/auth/callback"]
    assert web["webOrigins"] == []
    assert web["attributes"]["pkce.code.challenge.method"] == "S256"
    assert web["attributes"]["post.logout.redirect.uris"] == "https://aws.humanhelpdesk.com/"


def test_ac_012_14_keycloak_image_inputs_are_gated():
    # The keycloak target and the production realm ship identity to production, so Jon approves every change.
    factory = json.loads((ROOT / "factory.json").read_text())
    owners = (ROOT / ".github" / "CODEOWNERS").read_text()
    for path in ["/Dockerfile", "/deploy/keycloak/"]:
        assert path.lstrip("/") in factory["gatedPaths"], path
        assert re.search(rf"^{re.escape(path)}\s+@JonTrotter$", owners, re.M), path


def test_ac_012_14_keycloak_target_from_mirror_digest():
    docker = (ROOT / "Dockerfile").read_text()
    lock = json.loads((AWS / "images.lock.json").read_text())["keycloak"]
    stage = docker[docker.index(" AS keycloak") - 200:]
    assert f"/mirror/keycloak@{lock['digest']} AS keycloak" in docker
    assert "KC_DB=postgres" in stage and "KC_HEALTH_ENABLED=true" in stage and "KC_METRICS_ENABLED=true" in stage
    assert "kc.sh build" in stage and "hhd-realm.prod.json" in stage


def test_ac_012_15_images_are_pinned_by_digest():
    lock = json.loads((AWS / "images.lock.json").read_text())
    assert set(lock) == {"keycloak", "postgres", "cloudflared"}
    for img in lock.values():
        assert re.fullmatch(r"sha256:[0-9a-f]{64}", img["digest"]), img
        assert img["mirror"].startswith("mirror/")
    text = wf_path("release.yml").read_text()
    assert "mirror-images.py infra/aws/images.lock.json" in text
    script = (AWS / "scripts" / "mirror-images.py").read_text()
    assert "upstream" in script and "raise RuntimeError" in script  # a mismatch fails the job


def test_ac_012_15_every_base_image_is_pinned_by_digest():
    # release signs and deploys runtime, checker and keycloak on merge; every layer under them is pinned by digest.
    docker = (ROOT / "Dockerfile").read_text()
    # the BuildKit frontend runs above every FROM and parses the whole file, so a `# syntax=` line is pinned too.
    for ref in re.findall(r"^#\s*syntax\s*=\s*(\S+)", docker, re.M | re.I):
        assert re.search(r"@sha256:[0-9a-f]{64}$", ref), f"syntax frontend {ref} isn't pinned by digest"
    stages = set(re.findall(r"^FROM .* AS (\S+)$", docker, re.M))
    for ref in re.findall(r"^FROM (\S+)", docker, re.M):
        if ref in stages:
            continue
        assert re.search(r"@sha256:[0-9a-f]{64}$", ref), f"{ref} isn't pinned by digest"
    renovate = json.loads((ROOT / "renovate.json").read_text())
    assert "docker:pinDigests" in renovate["extends"]


def test_ac_012_18_no_key_pair():
    for tf in AWS.rglob("*.tf"):
        assert "key_name" not in tf.read_text(), tf


def test_ac_012_27_stop_drains_then_dumps(stack_wf):
    names = steps(stack_wf, "stack")
    order = ["start the instance if stopped, and wait for agents", "drain keycloak and web", "shutdown dump", "check dumps", "destroy stack"]
    idx = [names.index(n) for n in order]
    assert idx == sorted(idx)
    script = (AWS / "scripts" / "stack.sh").read_text()
    assert "start-instances" in script and "HHD_SSM_NOT_ONLINE" in script and "HHD_ECS_NOT_ACTIVE" in script
    assert "seq 1 60" in script and "--desired-status RUNNING" in script


def test_ac_012_27_stop_dumps_before_destroy(stack_wf):
    s = {x.get("name"): x for x in stack_wf["jobs"]["stack"]["steps"]}
    assert "backup shutdown" in s["shutdown dump"]["run"] and "backup check" in s["check dumps"]["run"]
    recover = s["how to recover"]
    assert "failure()" in recover["if"] and "desired-count 1" in recover["run"]
    backup = (AWS / "scripts" / "hhd-backup.sh").read_text()
    assert "pg_restore --list" in backup and "-s " in backup


def test_ac_012_28_start_restores_first(stack_wf):
    names = steps(stack_wf, "stack")
    order = ["check outside keys", "plan stack", "apply stack", "start the instance if a budget action stopped it, and wait for db",
             "restore into empty databases", "scale keycloak and web to one", "wait for health"]
    idx = [names.index(n) for n in order]
    assert idx == sorted(idx)
    health = [x for x in stack_wf["jobs"]["stack"]["steps"] if x.get("name") == "wait for health"][0]["run"]
    assert "https://aws.humanhelpdesk.com/api/health" in health and "--retry 60 --retry-delay 10" in health


def test_ac_012_28_restore_only_into_empty_database():
    backup = (AWS / "scripts" / "hhd-backup.sh").read_text()
    assert "_sqlx_migrations" in backup and "pg_tables" in backup
    assert "--exit-on-error --single-transaction" in backup and "--clean" not in backup
    assert "HHD_PARTIAL_DATA" in backup and "reset_both" in backup
    assert "no dump found; starting with an empty database" in backup


def test_ac_012_30_start_checks_outside_keys(stack_wf):
    names = steps(stack_wf, "stack")
    assert names.index("check outside keys") < names.index("apply stack")
    script = (AWS / "scripts" / "stack.sh").read_text()
    block = script[script.index("check-outside-keys)"):script.index("wait-ready)")]
    for key in ("moderation/typesafe-api-key", "moderation/openai-api-key", "llm/openrouter-api-key"):
        assert key in block
    assert "Value==`unset`" in block and "].Name" in block and "HHD_OUTSIDE_KEYS_UNSET" in block
    assert "InvalidParameters" in block  # a missing parameter fails too


def test_ac_012_37_stack_workflow_is_jon_only(stack_wf):
    assert set(stack_wf["on"]) == {"workflow_dispatch"}
    assert stack_wf["on"]["workflow_dispatch"]["inputs"]["action"]["options"] == ["plan", "apply-base", "start", "stop"]
    job = stack_wf["jobs"]["stack"]
    assert job["environment"] == "aws-infra" and job["if"] == "github.actor == 'JonTrotter' && github.triggering_actor == 'JonTrotter'"
    assert "AWS_ROLE_ARN" in str(job["steps"])
    for s in job["steps"]:
        run = s.get("run", "")
        if " apply " in f" {run} ":
            assert "tfplan" in run  # applies only a plan that was shown first


def test_ac_012_37_deploy_verifies_signatures():
    wf = load("release.yml")
    deploy = wf["jobs"]["deploy"]
    assert deploy["environment"] == "aws-deploy"
    run = " ".join(s.get("run", "") for s in deploy["steps"])
    assert "cosign verify" in run and "--certificate-identity" in run
    assert ".github/workflows/release.yml@refs/heads/main" in str(deploy)
    assert run.index("cosign verify") < run.index("put-parameter") < run.index("redeploy.py")
    assert "pushed and recorded only" in run and "services-stable" in run
    # Fails closed: only ClusterNotFoundException counts as "not running" (PR #72 review).
    assert not re.search(r"describe-services[^\n]*2>/dev/null", run)
    assert "grep -q ClusterNotFoundException" in run and "HHD_DESCRIBE_FAILED" in run and "exit 1" in run


SHA_PIN = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")
SPEC_012_WORKFLOWS = ["infra-checks.yml", "release.yml", "aws-stack.yml"]


def test_ac_012_37_credentialed_jobs_pin_every_action():
    # A job that can mint a cloud token runs only code pinned by commit SHA (a moved tag can't reach AWS).
    for wf in all_workflows():
        doc = yaml.safe_load(wf.read_text())
        for name, job in doc.get("jobs", {}).items():
            if (job.get("permissions") or {}).get("id-token") != "write":
                continue
            for s in job.get("steps", []):
                if "uses" in s and not s["uses"].startswith("./"):
                    assert SHA_PIN.match(s["uses"]), f"{wf.name} {name}: {s['uses']} isn't pinned by SHA"


def test_ac_012_37_spec_workflows_pin_actions_and_never_pipe_to_a_shell():
    for name in SPEC_012_WORKFLOWS:
        doc = load(name)
        for job_name, job in doc["jobs"].items():
            for s in job["steps"]:
                if "uses" in s:
                    assert SHA_PIN.match(s["uses"]), f"{name} {job_name}: {s['uses']} isn't pinned by SHA"
                run = s.get("run", "")
                assert not re.search(r"\|\s*(sudo\s+)?(ba)?sh\b|(ba)?sh\s+<\(", run), f"{name} {job_name}: pipes a download to a shell"
                if "curl" in run and "-o" in run:
                    assert "sha256sum -c" in run, f"{name} {job_name}: a downloaded tool isn't checked against a pinned hash"


def test_ac_012_37_deploy_refuses_reruns_and_old_commits():
    deploy = load("release.yml")["jobs"]["deploy"]
    first = deploy["steps"][0]
    assert first["name"] == "refuse re-runs and superseded commits"
    assert first["env"]["RUN_ATTEMPT"] == "${{ github.run_attempt }}" and first["env"]["SHA"] == "${{ github.sha }}"
    assert '[ "$RUN_ATTEMPT" = 1 ]' in first["run"] and "refs/heads/main" in first["run"] and '[ "$head" = "$SHA" ]' in first["run"]


def test_ac_012_14_prod_realm_records_events():
    realm = json.loads((ROOT / "deploy/keycloak/hhd-realm.prod.json").read_text())
    assert realm["eventsEnabled"] and realm["adminEventsEnabled"] and realm["eventsExpiration"] == 2592000


def test_ac_012_38_runbook_hardens_the_master_realm():
    # 8081 is reachable from every container on the bridge (Q396), so master itself must resist guessing.
    readme = (AWS / "README.md").read_text()
    section = readme.split("## Harden the master realm", 1)[1].split("\n## ", 1)[0]
    assert "Brute force detection" in section and "Configure OTP" in section and "admin events" in section
    assert "doesn't restrict access" in readme


def test_ac_012_38_rotation_covers_keycloak_held_secrets():
    readme = (AWS / "README.md").read_text()
    section = readme.split("## Rotate an internal secret", 1)[1].split("\n## ", 1)[0]
    for needle in ["rotates only the database passwords", "**`keycloak/admin-password`:**", "**`oidc/client-secret`:**", "Regenerate", "--force-new-deployment"]:
        assert needle in section, needle


def test_ac_012_38_runbook_sections():
    readme = (AWS / "README.md").read_text()
    for heading in ["## Approve and merge", "## Buy the domain", "## AWS Organization and account", "## Bootstrap",
                    "## GitHub environments", "## Cloudflare API token", "## Infracost", "## Budget email",
                    "## Outside keys", "## Start and stop", "## Savings Plan", "## Restore from a daily dump",
                    "## Rotate an internal secret", "## Replace the instance", "## Harden the master realm"]:
        assert heading in readme, heading
