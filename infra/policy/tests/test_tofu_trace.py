"""SPEC-012: which `tofu test` run blocks prove which acceptance criteria.

The factory's ac-trace gate reads only code files (.py, .rs, .ts, ...), not `*.tftest.hcl`, so the criteria proved
by `tofu test` are listed here by ID. These tests fail if a listed run block is missing or asserts nothing, and if
a run block exists that isn't listed, so the list can't drift from the HCL. `tofu test` itself runs in
infra-checks (AC-012-9).
"""
import re

from conftest import AWS

TOFU_RUNS = {
    "AC-012-3": ["bootstrap/tests/state.tftest.hcl::ac_012_3_state_bucket"],
    "AC-012-4": ["bootstrap/tests/state.tftest.hcl::ac_012_4_state_key_policy"],
    "AC-012-5": ["stack/tests/layers.tftest.hcl::ac_012_5_reads_base_through_remote_state"],
    "AC-012-6": ["bootstrap/tests/identity.tftest.hcl::ac_012_6_trust_policies_are_exact"],
    "AC-012-7": ["bootstrap/tests/identity.tftest.hcl::ac_012_7_deploy_role_is_narrow"],
    "AC-012-8": [
        "bootstrap/tests/identity.tftest.hcl::ac_012_8_tofu_role_boundary",
        "bootstrap/tests/identity.tftest.hcl::ac_012_8_role_creation_requires_boundary",
        "bootstrap/tests/identity.tftest.hcl::ac_012_8_boundary_cannot_be_removed",
        "bootstrap/tests/identity.tftest.hcl::ac_012_8_boundary_covers_workload_roles",
    ],
    "AC-012-12": ["base/tests/ecr.tftest.hcl::ac_012_12_ecr_repositories"],
    "AC-012-15": ["stack/tests/services.tftest.hcl::ac_012_15_rejects_an_image_outside_ecr_or_without_a_digest"],
    "AC-012-16": ["stack/tests/network.tftest.hcl::ac_012_16_one_public_subnet_no_nat"],
    "AC-012-17": ["stack/tests/network.tftest.hcl::ac_012_17_no_ingress"],
    "AC-012-18": [
        "stack/tests/host.tftest.hcl::ac_012_18_imds_hardening",
        "stack/tests/host.tftest.hcl::ac_012_18_standalone_instance",
    ],
    "AC-012-19": ["stack/tests/host.tftest.hcl::ac_012_19_instance_role_scope"],
    "AC-012-20": ["stack/tests/host.tftest.hcl::ac_012_20_user_data_blocks_imds"],
    "AC-012-21": [
        "stack/tests/services.tftest.hcl::ac_012_21_bridge_and_inputs",
        "stack/tests/services.tftest.hcl::ac_012_21_fargate_inputs_plan",
    ],
    "AC-012-22": [
        "stack/tests/services.tftest.hcl::ac_012_22_service_definitions",
        "stack/tests/services.tftest.hcl::ac_012_22_admin_hostname_is_loopback",
    ],
    "AC-012-23": [
        "stack/tests/services.tftest.hcl::ac_012_23_task_hardening",
        "stack/tests/services.tftest.hcl::ac_012_23_no_fake_backends",
    ],
    "AC-012-24": ["stack/tests/services.tftest.hcl::ac_012_24_execution_role_scope"],
    "AC-012-25": ["stack/tests/data.tftest.hcl::ac_012_25_data_volume"],
    "AC-012-26": [
        "base/tests/backup.tftest.hcl::ac_012_26_backup_bucket",
        "stack/tests/backup.tftest.hcl::ac_012_26_state_manager_schedule",
    ],
    "AC-012-29": [
        "base/tests/secrets.tftest.hcl::ac_012_29_no_secret_values_in_state",
        "base/tests/secrets.tftest.hcl::ac_012_29_outside_keys_are_placeholders",
    ],
    "AC-012-31": [
        "base/tests/secrets.tftest.hcl::ac_012_31_app_is_not_the_superuser",
        "stack/tests/services.tftest.hcl::ac_012_31_secrets_only_by_value_from",
        "stack/tests/services.tftest.hcl::ac_012_31_app_login_is_not_the_superuser",
    ],
    "AC-012-32": [
        "stack/tests/tunnel.tftest.hcl::ac_012_32_tunnel_ingress_and_dns",
        "stack/tests/tunnel.tftest.hcl::ac_012_32_auth_hostname_exposes_only_the_hhd_realm",
        "base/tests/edge.tftest.hcl::ac_012_32_edge_normalizes_urls_to_the_origin",
        "base/tests/edge.tftest.hcl::ac_012_32_edge_blocks_other_auth_paths",
    ],
    "AC-012-33": ["base/tests/edge.tftest.hcl::ac_012_33_rate_limit_rule"],
    "AC-012-34": [
        "base/tests/backup.tftest.hcl::ac_012_34_log_groups",
        "stack/tests/services.tftest.hcl::ac_012_34_log_groups",
    ],
    "AC-012-35": ["base/tests/budget.tftest.hcl::ac_012_35_budget_and_alerts"],
    "AC-012-36": ["stack/tests/budget_action.tftest.hcl::ac_012_36_budget_action_stops_the_instance"],
}

RUN = re.compile(r'^run "([^"]+)" \{\n(.*?)^\}', re.M | re.S)


def run_blocks():
    """Every run block in every layer's tests, as {"layer/tests/file::name": body}."""
    blocks = {}
    for f in sorted(AWS.glob("*/tests/*.tftest.hcl")):
        rel = f.relative_to(AWS).as_posix()
        for name, body in RUN.findall(f.read_text()):
            blocks[f"{rel}::{name}"] = body
    return blocks


def test_every_listed_run_exists_and_asserts():
    blocks = run_blocks()
    for ac, runs in TOFU_RUNS.items():
        for r in runs:
            assert r in blocks, f"{ac}: {r} is missing"
            assert "command = plan" in blocks[r], f"{ac}: {r} must be plan-only"
            asserts = re.search(r"\n  assert \{\n    condition\s*=", blocks[r])
            expects = re.search(r"\n  expect_failures = \[\S", blocks[r])
            assert asserts or expects, f"{ac}: {r} asserts nothing"
            n = ac.split("-")[-1]
            assert r.split("::")[1].startswith(f"ac_012_{n}_"), f"{r} is listed under {ac}"


def test_every_run_is_listed():
    listed = {r for runs in TOFU_RUNS.values() for r in runs}
    assert set(run_blocks()) == listed
