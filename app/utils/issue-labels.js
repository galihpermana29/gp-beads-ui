/**
 * Read the labels that the beads workflow gives a meaning to.
 */

const REPO_PREFIX = 'repo:';

/** Label that tells the agent loop it may pick up an issue. */
export const AGENT_LABEL = 'ready-for-agent';

/** Label for an issue that waits for a person. */
export const HUMAN_LABEL = 'ready-for-human';

/** Label for an issue that nobody has judged yet. */
export const TRIAGE_LABEL = 'needs-triage';

/** Label for a closed issue that still has something left to do or check. */
export const FOLLOW_UP_LABEL = 'needs-follow-up';

/**
 * Repositories an issue belongs to. An issue can have none or several, because
 * `bd create --parent` copies the labels of the parent.
 *
 * @param {{ labels?: unknown }} issue
 * @returns {string[]}
 */
export function reposOf(issue) {
  return labelsOf(issue)
    .filter(isRepoLabel)
    .map((label) => label.slice(REPO_PREFIX.length));
}

/**
 * @param {string} repo
 */
export function repoLabel(repo) {
  return REPO_PREFIX + repo;
}

/**
 * @param {string} label
 */
export function isRepoLabel(label) {
  return label.startsWith(REPO_PREFIX);
}

/**
 * @param {{ labels?: unknown }} issue
 * @param {string} label
 */
export function hasLabel(issue, label) {
  return labelsOf(issue).includes(label);
}

/**
 * @param {{ labels?: unknown }} issue
 * @returns {string[]}
 */
export function labelsOf(issue) {
  return Array.isArray(issue.labels) ? issue.labels.map(String) : [];
}
