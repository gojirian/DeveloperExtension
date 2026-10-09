/* Global notification inbox.
 *
 * Each source contributes the same shape:
 * { id, source, sourceLabel, title, body, url, unread, reason, author, context, updatedAt }
 * id is "<source>:<raw id>" so mark-done can be routed without a second lookup.
 *
 * Add email, Jira, and later sources by appending to NOTIFICATION_SOURCES.
 * A source needs: id, label, isEnabled(settings), isConfigured(), getCached(),
 * refresh(), markDone(rawId).
 */

function githubThreadToNotification(thread) {
  const updated = thread.commentedAt || thread.updatedAt || '';
  const time = updated ? new Date(updated).getTime() : 0;
  return {
    id: `github:${thread.id}`,
    source: 'github',
    sourceLabel: 'GitHub',
    title: thread.subjectTitle || thread.repoFullName || 'GitHub notification',
    body: thread.commentBody || '',
    url: thread.htmlUrl || '',
    unread: !!thread.unread,
    reason: thread.reason || '',
    author: thread.commentAuthor || '',
    context: thread.repoFullName || '',
    updatedAt: Number.isNaN(time) ? 0 : time
  };
}

const NOTIFICATION_SOURCES = [
  {
    id: 'github',
    label: 'GitHub',
    isEnabled: (settings) => !!settings.githubNotifications,
    isConfigured: () => isGitHubTokenConfigured(),
    getCached: async () => {
      const cache = await getCachedNotifications();
      return (cache?.threads || []).map(githubThreadToNotification);
    },
    refresh: async () => {
      const { notifications } = await refreshAndCacheTasks({ tasks: false, notifications: true });
      return (notifications?.threads || []).map(githubThreadToNotification);
    },
    markDone: (rawId) => markNotificationDone(rawId)
  },
  {
    id: 'todoist',
    label: 'Todoist',
    isEnabled: (settings) => !!settings.todoistNotifications,
    isConfigured: () => isTodoistTokenConfigured(),
    getCached: async () => {
      const cache = await getCachedTodoistNotifications();
      return cache?.items || [];
    },
    refresh: async () => {
      const cache = await refreshAndCacheTodoistNotifications();
      return cache.items || [];
    },
    markDone: (rawId) => markTodoistNotificationRead(rawId)
  }
];

function notificationSource(id) {
  return NOTIFICATION_SOURCES.find((source) => source.id === id) || null;
}

async function enabledNotificationSources(settings) {
  const resolved = settings || (await getPanelSettings());
  const enabled = [];
  for (const source of NOTIFICATION_SOURCES) {
    if (source.isEnabled(resolved)) enabled.push(source);
  }
  return enabled;
}

function sortNotifications(items) {
  return [...items].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

async function getCachedNotificationItems() {
  const sources = await enabledNotificationSources();
  const lists = await Promise.all(
    sources.map(async (source) => {
      try {
        if (!(await source.isConfigured())) return [];
        return await source.getCached();
      } catch (_) {
        return [];
      }
    })
  );
  return sortNotifications(lists.flat());
}

async function refreshNotificationSources() {
  const sources = await enabledNotificationSources();
  if (!sources.length) return { items: [], totalUnread: 0 };

  const lists = await Promise.all(
    sources.map(async (source) => {
      if (!(await source.isConfigured())) return [];
      try {
        return await source.refresh();
      } catch (err) {
        console.warn(`${source.label} notifications failed:`, err.message);
        try {
          return await source.getCached();
        } catch (_) {
          return [];
        }
      }
    })
  );
  const items = sortNotifications(lists.flat());
  return { items, totalUnread: items.filter((item) => item.unread).length };
}

async function markGlobalNotificationDone(notificationId) {
  const id = String(notificationId || '');
  const splitAt = id.indexOf(':');
  if (splitAt <= 0) throw new Error('Unknown notification');
  const source = notificationSource(id.slice(0, splitAt));
  if (!source) throw new Error('Unknown notification source');
  await source.markDone(id.slice(splitAt + 1));
}
