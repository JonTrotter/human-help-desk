# Workflows for SPEC-012, waiting for Jon

The builder App can't write `.github/workflows/` (GitHub requires the `workflows` permission). These three files are
the CHG-030 workflows, complete and covered by `infra/policy/tests`. To install them (gated path, Q77):

```bash
git mv infra/github-workflows/infra-checks.yml infra/github-workflows/release.yml infra/github-workflows/aws-stack.yml .github/workflows/
git commit -m "ci(infra): install the SPEC-012 workflows" && git push
```

The policy tests read whichever location holds them, and AC-012-11 scans both.
