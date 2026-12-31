// Links issues named by closing keywords that GitHub left unlinked, then copies
// the linked issue's milestone onto a PR that has none. A milestone already on
// the PR is left alone so a developer's manual choice sticks.
const { linkedIssues } = require('./linked-issues.js')

// Fork and Dependabot PRs get a read-only token on `pull_request`.
const isForbidden = (error) =>
  error.status === 403 ||
  error.errors?.some((e) => e.type === 'FORBIDDEN') ||
  /not accessible by integration/i.test(error.message ?? '')

const linkUntracked = ({ github, core }, pr, untracked) =>
  Promise.all(
    untracked.map(async (issue) => {
      try {
        await github.graphql(
          `mutation($issue:ID!, $pr:ID!) {
             addCloseIssueReferences(input: { issueId: $issue, pullRequestIds: [$pr] }) { clientMutationId }
           }`,
          { issue: issue.id, pr: pr.node_id }
        )
        core.info(`Linked #${issue.number}.`)
      } catch (error) {
        if (!isForbidden(error)) throw error
        core.notice(`No write access from this PR — link #${issue.number} in the Development sidebar.`)
      }
    })
  )

const syncMilestone = async ({ github, context, core }, pr, linked) => {
  if (pr.milestone) return core.info(`PR already in milestone "${pr.milestone.title}" — leaving it.`)

  const milestones = new Map(linked.filter((i) => i.milestone).map((i) => [i.milestone.number, i.milestone.title]))
  if (milestones.size === 0) return core.info('No linked issue has a milestone — nothing to sync.')
  if (milestones.size > 1) {
    return core.warning(
      `Linked issues span milestones (${[...milestones.values()].join(', ')}) — set the PR milestone by hand.`
    )
  }

  // The payload is a snapshot; a milestone set by hand while this job queued
  // must still win.
  const { data: current } = await github.rest.issues.get({ ...context.repo, issue_number: pr.number })
  if (current.milestone) return core.info(`PR now in milestone "${current.milestone.title}" — leaving it.`)

  const [[number, title]] = milestones
  try {
    await github.rest.issues.update({ ...context.repo, issue_number: pr.number, milestone: number })
    core.info(`Set milestone "${title}".`)
  } catch (error) {
    if (!isForbidden(error)) throw error
    core.notice(`No write access from this PR — set milestone "${title}" by hand.`)
  }
}

const syncIssue = async ({ github, context, core }) => {
  const pr = context.payload.pull_request
  const { tracked, untracked } = await linkedIssues({ github, context, core })
  // GitHub links keywords itself on the default branch, and a manual link there would outlive an edit.
  if (pr.base.ref !== context.payload.repository.default_branch) {
    await linkUntracked({ github, core }, pr, untracked)
  }
  await syncMilestone({ github, context, core }, pr, [...tracked, ...untracked])
}

module.exports = syncIssue
