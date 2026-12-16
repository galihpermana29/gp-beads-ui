/**
 * Read the labels that the beads workflow gives a meaning to.
 */

const REPO_PREFIX = 'repo:';

/** Label that tells the agent loop it may pick up an issue. */
export const AGENT_LABEL = 'ready-for-agent';

/**
 * Repositories an issue belongs to. An issue can have none or several, because
 * `bd create --parent` copies the labels of the parent.
 *
 * @param {{ labels?: unknown }} issue
 * @returns {string[]}
 */
export function reposOf(issue) {
  return labelsOf(issue)
    .filter((label) => label.startsWith(REPO_PREFIX))
    .map((label) => label.slice(REPO_PREFIX.length));
}

/**
 * @param {{ labels?: unknown }} issue
 */
export function isReadyForAgent(issue) {
  return labelsOf(issue).includes(AGENT_LABEL);
}

/**
 * @param {{ labels?: unknown }} issue
 * @returns {string[]}
 */
function labelsOf(issue) {
  return Array.isArray(issue.labels) ? issue.labels.map(String) : [];
}
