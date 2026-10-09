/* Which new-tab panels are on.
 *
 * GitHub tasks and GitHub notifications used to follow Cadence feature flags
 * only. Those flags are still the default until you save an explicit choice
 * in Settings. Todoist defaults to off. Each flag is independent, so
 * notifications, GitHub tasks, and Todoist tasks can all be visible at once.
 */

const STORAGE_GITHUB_TASKS_ENABLED = 'githubTasksEnabled';
const STORAGE_GITHUB_NOTIFS_ENABLED = 'githubNotificationsEnabled';
const STORAGE_TODOIST_TASKS_ENABLED = 'todoistTasksEnabled';
const STORAGE_TODOIST_NOTIFS_ENABLED = 'todoistNotificationsEnabled';

function panelFlag(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

async function getPanelSettings() {
  const stored = await storageGet({
    [STORAGE_GITHUB_TASKS_ENABLED]: null,
    [STORAGE_GITHUB_NOTIFS_ENABLED]: null,
    [STORAGE_TODOIST_TASKS_ENABLED]: null,
    [STORAGE_TODOIST_NOTIFS_ENABLED]: null
  });

  let githubTasksFallback = false;
  let githubNotifsFallback = false;
  const githubUnset =
    typeof stored[STORAGE_GITHUB_TASKS_ENABLED] !== 'boolean' ||
    typeof stored[STORAGE_GITHUB_NOTIFS_ENABLED] !== 'boolean';
  if (githubUnset && typeof isCadenceConfigured === 'function' && (await isCadenceConfigured())) {
    const features = await getFeatures();
    githubTasksFallback = hasFeature(features, 'git-project-list');
    githubNotifsFallback = hasFeature(features, 'git-notifications-list');
  }

  return {
    githubTasks: panelFlag(stored[STORAGE_GITHUB_TASKS_ENABLED], githubTasksFallback),
    githubNotifications: panelFlag(stored[STORAGE_GITHUB_NOTIFS_ENABLED], githubNotifsFallback),
    todoistTasks: panelFlag(stored[STORAGE_TODOIST_TASKS_ENABLED], false),
    todoistNotifications: panelFlag(stored[STORAGE_TODOIST_NOTIFS_ENABLED], false)
  };
}
