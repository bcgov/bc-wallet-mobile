// Finds the issues a PR closes, in two groups:
// - `tracked`: links GitHub already knows about (keyword or Development sidebar).
// - `untracked`: closing keywords in the body that GitHub has not linked. GitHub
//   ignores keywords on PRs into anything but the default branch, and on `main`
//   it sometimes takes minutes to resolve them.
// A bare "#123" in prose is neither.
const KEYWORD = String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+`

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

// Guidance lives in HTML comments, so strip them. Repeat until stable so nested
// fragments can't reassemble a comment; an unclosed `<!--` hides the rest of the
// body on GitHub, so it hides it here too.
const stripComments = (text = '') => {
  let body = text
  for (let previous; previous !== body; ) {
    previous = body
    body = body.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
  }
  return body
}

// GitHub ignores references inside code, so examples like `Closes #1234` don't count.
const stripCode = (text) =>
  text.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1|(?![\s\S]))/gm, '').replace(/(`+)[^`][\s\S]*?\1(?!`)/g, '')

const keywordNumbers = (body, { owner, repo }) => {
  const here = `${escape(owner)}/${escape(repo)}`
  const re = new RegExp(String.raw`${KEYWORD}(?:(?:${here})?#|https://github\.com/${here}/issues/)(\d+)\b`, 'gi')
  return [...new Set([...stripComments(stripCode(body)).matchAll(re)].map((m) => Number(m[1])))]
}

const trackedLinks = async ({ github, context }) => {
  const { repository } = await github.graphql(
    `query($owner:String!, $repo:String!, $number:Int!) {
       repository(owner:$owner, name:$repo) {
         pullRequest(number:$number) {
           closingIssuesReferences(first: 100) {
             nodes { id number repository { nameWithOwner } milestone { number title } }
           }
         }
       }
     }`,
    { ...context.repo, number: context.payload.pull_request.number }
  )
  return repository.pullRequest.closingIssuesReferences.nodes
}

// Null for a number that is a PR or doesn't exist.
const lookupIssue = async ({ github, context }, number) => {
  try {
    const { repository } = await github.graphql(
      `query($owner:String!, $repo:String!, $number:Int!) {
         repository(owner:$owner, name:$repo) {
           issueOrPullRequest(number:$number) {
             __typename
             ... on Issue { id number milestone { number title } }
           }
         }
       }`,
      { ...context.repo, number }
    )
    const found = repository.issueOrPullRequest
    return found?.__typename === 'Issue' ? found : null
  } catch (error) {
    if (error.errors?.some((e) => e.type === 'NOT_FOUND')) return null
    throw error
  }
}

const linkedIssues = async ({ github, context, core }) => {
  const here = `${context.repo.owner}/${context.repo.repo}`
  const tracked = await trackedLinks({ github, context })
  const trackedHere = new Set(tracked.filter((i) => i.repository.nameWithOwner === here).map((i) => i.number))

  const numbers = keywordNumbers(context.payload.pull_request.body ?? '', context.repo).filter(
    (number) => !trackedHere.has(number)
  )
  const found = await Promise.all(numbers.map((number) => lookupIssue({ github, context }, number)))
  numbers.forEach((number, i) => {
    if (!found[i]) core.info(`#${number} is not an issue in ${here} — ignoring`)
  })

  return { tracked, untracked: found.filter(Boolean) }
}

module.exports = { linkedIssues, stripComments }
