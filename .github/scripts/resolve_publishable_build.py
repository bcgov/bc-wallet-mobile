"""Check the build publish.yml was asked for, and report what it can publish.

Whoever runs Publish names the version and the build number, so the run can be
named for them before any job starts. Both are checked here before anything is
uploaded: the build must be a `Native Build & Test` run on this branch, and the
version must be the one that build's commit carries.

A run reporting success is not sufficient. When a push's final commit touches
no build-relevant path, early-exit-check skips the build jobs and the run still
concludes successfully — with nothing to publish. Artifacts also expire. So a
run only qualifies if it still holds unexpired artifacts.

iOS and Android build in independent jobs, so a run can hold artifacts for one
platform and not the other. Each artifact kind gets its own variant list so
publish.yml only runs the jobs that have something to upload.
"""

import json
import os
import re
import subprocess
import sys

WORKFLOW = "main.yaml"
RUN_PAGE_SIZE = 100
# Publish tags with this file's version (bcsc-v<version>-<build>), so the
# requested version is checked against it. BC Wallet has its own version, which
# the run name does not show.
VERSION_FILE = "variants/bcsc-prod/variant.env"
# Read the way the tagging step's `source` reads it: the last assignment wins,
# and a trailing comment is ignored.
APP_VERSION_PATTERN = re.compile(
    r"""^APP_VERSION=['"]?([^'"\s]+)['"]?(?:\s+#.*)?\s*$""", re.MULTILINE
)
# ring-0 publishes without approval; every later ring waits on its own gate.
RINGS = ["ring-0", "ring-1", "ring-2", "ring-3", "ring-4"]
# BC Wallet is being retired after v4.1, so its ring groups and tracks were
# never created past ring-0. It still publishes to the team; it is left out of
# everything above that rather than failing the run on a missing group.
RING_0_ONLY = {"bcwallet-prod"}
# Which artifact kinds each `targets` choice widens with. Used to tell whether
# a run has any widening to do, so the gates are not raised for nothing.
TARGET_KINDS = {
    "all": ("ipa", "aab", "apk"),
    "apple-store": ("ipa",),
    "google-store": ("aab",),
    "firebase": ("ipa", "apk"),
}


KINDS = {
    "ipa": re.compile(r"^ios-(?P<variant>.+)\.ipa$"),
    "aab": re.compile(r"^android-(?P<variant>.+)\.aab$"),
    "apk": re.compile(r"^android-(?P<variant>.+)\.apk$"),
}


def gh_api(path):
    result = subprocess.run(
        ["gh", "api", path], capture_output=True, text=True, check=True
    )
    return json.loads(result.stdout)


def publishable_variants(run_id):
    """Per artifact kind, the variants in this run we can still publish."""
    artifacts = gh_api(
        f"repos/{REPO}/actions/runs/{run_id}/artifacts?per_page=100"
    )["artifacts"]
    names = [a["name"] for a in artifacts if not a["expired"]]
    found = {kind: set() for kind in KINDS}
    for name in names:
        for kind, pattern in KINDS.items():
            match = pattern.match(name)
            if match:
                found[kind].add(match.group("variant"))
    return {kind: sorted(variants) for kind, variants in found.items()}


def all_variants(by_kind):
    return sorted({v for variants in by_kind.values() for v in variants})


def fail(message):
    print(f"::error::{message}")
    sys.exit(1)


def build_version(sha):
    """The version the build at this commit was made with.

    Not through gh_api: the file comes back raw rather than as JSON, and a
    failure should say which file and commit it was.
    """
    result = subprocess.run(
        [
            "gh", "api",
            "-H", "Accept: application/vnd.github.raw",
            f"repos/{REPO}/contents/{VERSION_FILE}?ref={sha}",
        ],
        capture_output=True, text=True,
    )
    if result.returncode != 0:
        fail(f"Could not read {VERSION_FILE} at {sha}: {result.stderr.strip()}")
    versions = APP_VERSION_PATTERN.findall(result.stdout)
    if not versions:
        fail(f"{VERSION_FILE} at {sha} sets no APP_VERSION.")
    return versions[-1]


REPO = os.environ["REPO"]
BRANCH = os.environ["BRANCH"]
TARGETS = os.environ.get("TARGETS", "all")
requested_build = os.environ.get("REQUESTED_BUILD", "").strip()
requested_version = os.environ.get("REQUESTED_VERSION", "").strip()

# The workflow form requires both. A dispatch through the API is checked here
# too, so a run whose name is missing either never publishes.
if not requested_build or not requested_version:
    fail(
        "Publish needs both a version and a build number, "
        f"and was given version '{requested_version}' and build '{requested_build}'."
    )
if not requested_build.isdigit():
    fail(
        "The build number is the Native Build & Test run's number alone, e.g. 10251, "
        f"and was given '{requested_build}'."
    )

runs = gh_api(
    f"repos/{REPO}/actions/workflows/{WORKFLOW}/runs"
    f"?branch={BRANCH}&per_page={RUN_PAGE_SIZE}"
)["workflow_runs"]

matches = [r for r in runs if str(r["run_number"]) == requested_build]
if not matches:
    fail(
        f"No {BRANCH} build {requested_build} in the last {RUN_PAGE_SIZE} runs. "
        "It may be older than the artifact retention window."
    )
run = matches[0]
if run["conclusion"] != "success":
    fail(f"Build {requested_build} concluded '{run['conclusion']}', not success.")

# The run is named for the version it was given, so a wrong one has to stop
# here, before the stores get a build the name and the tag disagree about.
version = build_version(run["head_sha"])
if version != requested_version:
    fail(
        f"Build {requested_build} on {BRANCH} is version {version}, not {requested_version}. "
        f"If you meant a {requested_version} build, check the build number and the branch "
        f"Publish ran from. If build {requested_build} is right, start a new Publish run "
        f"with version {version}: re-running this one reuses {requested_version}."
    )

by_kind = publishable_variants(run["id"])
if not all_variants(by_kind):
    fail(
        f"Build {requested_build} has no publishable artifacts. "
        "They have expired, or that run skipped the build jobs."
    )

print(f"Publishing version {version} build {run['run_number']} (run {run['id']})")
print(f"  commit: {run['head_sha']}")
for kind, variants in by_kind.items():
    if variants:
        print(f"  {kind}: {', '.join(variants)}")
    else:
        # Named explicitly so a half-published build is obvious in the log
        # rather than showing up as a quietly skipped job.
        print(f"  {kind}: none — those destinations will be skipped")

# Every publish heads for the last ring; rejecting a gate is how one stops
# short. ring-0 is the upload; the rest only widen who can see it, because
# Apple rejects a duplicate binary and Play rejects a duplicate version code.
widen_rings = RINGS[1:]

widen_by_kind = {
    kind: [v for v in variants if v not in RING_0_ONLY]
    for kind, variants in by_kind.items()
}
# An approval that can only be followed by skipped jobs is worse than no gate:
# it holds the publish queue while distributing nothing.
has_widening = any(
    widen_by_kind[kind] for kind in TARGET_KINDS.get(TARGETS, TARGET_KINDS["all"])
)

print("  ring-0 publishes now, without approval")
held_back = sorted(set(all_variants(by_kind)) & RING_0_ONLY)
if held_back:
    print(f"  ring-0 only for: {', '.join(held_back)}")
if has_widening:
    print(f"  then, each behind its own approval, in order: {', '.join(widen_rings)}")
else:
    print(f"  nothing to widen for targets '{TARGETS}' — the approval gates are skipped")

with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
    for kind, widening in widen_by_kind.items():
        output.write(f"widen_{kind}_variants={json.dumps(widening)}\n")
    output.write(f"has_widening={str(has_widening).lower()}\n")
    output.write(f"run_id={run['id']}\n")
    output.write(f"run_number={run['run_number']}\n")
    output.write(f"head_sha={run['head_sha']}\n")
    for kind, variants in by_kind.items():
        output.write(f"{kind}_variants={json.dumps(variants)}\n")
