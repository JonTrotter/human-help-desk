import pathlib

import pytest
import yaml

ROOT = pathlib.Path(__file__).resolve().parents[3]
AWS = ROOT / "infra" / "aws"
# Staged here until Jon moves them into .github/workflows (infra/github-workflows/README.md).
WF_DIRS = [ROOT / ".github" / "workflows", ROOT / "infra" / "github-workflows"]


def wf_path(name):
    return next(d / name for d in WF_DIRS if (d / name).exists())


def all_workflows():
    return [p for d in WF_DIRS for p in sorted(d.glob("*.y*ml"))]


def load(name):
    doc = yaml.safe_load(wf_path(name).read_text())
    doc["on"] = doc.get("on", doc.get(True))
    return doc


def steps(doc, job):
    return [s.get("name") or s.get("uses") or s.get("run") for s in doc["jobs"][job]["steps"]]


@pytest.fixture
def stack_wf():
    return load("aws-stack.yml")
