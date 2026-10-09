/* Todoist tasks + live notifications — shared by the new tab, options, palette, and background. */

const TODOIST_API = 'https://api.todoist.com/api/v1';
const TODOIST_SYNC = 'https://api.todoist.com/api/v1/sync';
const TODOIST_APP = 'https://app.todoist.com/app';

const STORAGE_TODOIST_TOKEN = 'todoistToken';
const STORAGE_TODOIST_PROJECTS = 'todoistSelectedProjects';
const STORAGE_TODOIST_FILTERS = 'todoistSelectedFilters';
const STORAGE_TODOIST_TASKS_CACHE = 'todoistTasksCache';
const STORAGE_TODOIST_NOTIF_CACHE = 'todoistNotificationsCache';

const TODOIST_CACHE_FRESH_MS = 2 * 60 * 1000;
const TODOIST_PAGE_LIMIT = 10;

async function getTodoistConfig() {
  const result = await storageGet({
    [STORAGE_TODOIST_TOKEN]: '',
    [STORAGE_TODOIST_PROJECTS]: [],
    [STORAGE_TODOIST_FILTERS]: []
  });
  return {
    token: result[STORAGE_TODOIST_TOKEN] || '',
    projects: result[STORAGE_TODOIST_PROJECTS] || [],
    filters: result[STORAGE_TODOIST_FILTERS] || []
  };
}

async function isTodoistTokenConfigured() {
  const cfg = await getTodoistConfig();
  return !!cfg.token;
}

async function isTodoistTasksConfigured() {
  const cfg = await getTodoistConfig();
  return !!(cfg.token && (cfg.projects.length > 0 || cfg.filters.length > 0));
}

function todoistUuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function todoistRequest(token, url, options = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    ...(options.headers || {})
  };
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';

  const res = await fetch(url, { method: options.method || 'GET', headers, body: options.body });
  if (res.status === 401) {
    throw Object.assign(new Error('Todoist API token is invalid. Update it in Settings.'), { code: 'UNAUTHORIZED' });
  }
  if (res.status === 403) {
    throw Object.assign(new Error('Todoist refused the request. Check the API token.'), { code: 'FORBIDDEN' });
  }
  if (!res.ok) {
    throw new Error(`Todoist API error: ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function todoistSync(token, body) {
  const data = await todoistRequest(token, TODOIST_SYNC, {
    method: 'POST',
    body: JSON.stringify(body)
  });
  if (data && data.sync_status) {
    const failed = Object.values(data.sync_status).find((status) => status && status !== 'ok');
    if (failed) {
      const message = typeof failed === 'string' ? failed : failed.error || failed.error_extra || 'Todoist could not update that notification.';
      throw new Error(message);
    }
  }
  return data || {};
}

function todoistResults(data) {
  if (Array.isArray(data)) return { items: data, cursor: null };
  const items = data?.results || data?.items || [];
  return { items: Array.isArray(items) ? items : [], cursor: data?.next_cursor || data?.nextCursor || null };
}

async function todoistGetAll(token, path, query) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < TODOIST_PAGE_LIMIT; page++) {
    const url = new URL(TODOIST_API + path);
    Object.entries(query || {}).forEach(([key, value]) => {
      if (value != null && value !== '') url.searchParams.set(key, String(value));
    });
    url.searchParams.set('limit', '100');
    if (cursor) url.searchParams.set('cursor', cursor);
    const data = await todoistRequest(token, url);
    const pageResult = todoistResults(data);
    items.push(...pageResult.items);
    cursor = pageResult.cursor;
    if (!cursor) break;
  }
  return items;
}

function todoistProjectLabel(project) {
  const name = project.name || 'Untitled';
  const inbox = project.is_inbox_project || project.isInboxProject;
  if (inbox && !/inbox/i.test(name)) return `${name} (Inbox)`;
  return name;
}

async function fetchTodoistProjects(token) {
  const projects = await todoistGetAll(token, '/projects');
  return projects
    .filter((project) => !(project.is_archived || project.isArchived || project.is_deleted || project.isDeleted))
    .map((project) => ({
      id: String(project.id),
      name: todoistProjectLabel(project),
      inbox: !!(project.is_inbox_project || project.isInboxProject)
    }));
}

async function fetchTodoistFilters(token) {
  const data = await todoistSync(token, { sync_token: '*', resource_types: ['filters'] });
  const filters = data.filters || [];
  return filters
    .filter((filter) => !(filter.is_deleted || filter.isDeleted))
    .map((filter) => ({
      id: String(filter.id),
      name: filter.name || 'Filter',
      query: filter.query || ''
    }))
    .filter((filter) => filter.query);
}

function todoistTaskUrl(id) {
  return `${TODOIST_APP}/task/${id}`;
}

function normalizeTodoistTask(task, projectNames, filterIds) {
  const projectId = String(task.project_id || task.projectId || '');
  const due = task.due || null;
  return {
    id: String(task.id),
    content: task.content || '',
    description: task.description || '',
    projectId,
    projectName: projectNames[projectId] || '',
    priority: Number(task.priority) || 1,
    dueString: due?.string || '',
    dueDate: due?.datetime || due?.date || '',
    labels: Array.isArray(task.labels) ? task.labels : [],
    url: todoistTaskUrl(task.id),
    updatedAt: task.updated_at || task.updatedAt || '',
    filterIds: filterIds || []
  };
}

function todoistPriorityLabel(priority) {
  // The API uses 4 for the most urgent task; the Todoist UI calls that P1.
  if (priority === 4) return 'P1';
  if (priority === 3) return 'P2';
  if (priority === 2) return 'P3';
  return 'P4';
}

async function fetchTodoistTasks(token, projects, filters) {
  let nameMap = {};
  try {
    const allProjects = await fetchTodoistProjects(token);
    allProjects.forEach((project) => {
      nameMap[project.id] = project.name;
    });
  } catch (_) {
    projects.forEach((project) => {
      nameMap[project.id] = project.name;
    });
  }

  const byId = new Map();
  const add = (task, filterId) => {
    const existing = byId.get(String(task.id));
    if (existing) {
      if (filterId && !existing.filterIds.includes(filterId)) existing.filterIds.push(filterId);
      return;
    }
    byId.set(String(task.id), normalizeTodoistTask(task, nameMap, filterId ? [filterId] : []));
  };

  for (const project of projects) {
    const tasks = await todoistGetAll(token, '/tasks', { project_id: project.id });
    tasks.forEach((task) => add(task, null));
  }
  for (const filter of filters) {
    const tasks = await todoistGetAll(token, '/tasks/filter', { query: filter.query });
    tasks.forEach((task) => add(task, filter.id));
  }

  const tasks = [...byId.values()];
  tasks.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (a.dueDate && b.dueDate) return String(a.dueDate).localeCompare(String(b.dueDate));
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return a.content.localeCompare(b.content);
  });
  return tasks;
}

function todoistNotificationUrl(notification) {
  const itemId = notification.item_id || notification.itemId;
  if (itemId) return todoistTaskUrl(itemId);
  const projectId = notification.project_id || notification.projectId;
  if (projectId) return `${TODOIST_APP}/project/${projectId}`;
  return `${TODOIST_APP}/inbox`;
}

function todoistNotificationTime(notification) {
  const raw = notification.created_at || notification.createdAt || notification.created || '';
  const time = raw ? new Date(raw).getTime() : 0;
  return Number.isNaN(time) ? 0 : time;
}

function normalizeTodoistNotification(notification) {
  const unread = notification.is_unread === true || notification.is_unread === 1 || notification.isUnread === true;
  const fromUser = notification.from_user || notification.fromUser || {};
  const type = notification.notification_type || notification.notificationType || '';
  return {
    id: `todoist:${notification.id}`,
    source: 'todoist',
    sourceLabel: 'Todoist',
    title: notification.item_content || notification.itemContent || type.replace(/_/g, ' ') || 'Todoist notification',
    body: '',
    url: todoistNotificationUrl(notification),
    unread,
    reason: type,
    author: fromUser.full_name || fromUser.fullName || '',
    context: notification.project_name || notification.projectName || '',
    updatedAt: todoistNotificationTime(notification)
  };
}

async function fetchTodoistLiveNotifications(token) {
  const data = await todoistSync(token, { sync_token: '*', resource_types: ['live_notifications'] });
  const list = data.live_notifications || data.liveNotifications || [];
  return list
    .filter((notification) => !(notification.is_deleted || notification.isDeleted))
    .map(normalizeTodoistNotification)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 50);
}

async function getCachedTodoistTasks() {
  const result = await storageGet({ [STORAGE_TODOIST_TASKS_CACHE]: null });
  return result[STORAGE_TODOIST_TASKS_CACHE];
}

async function getCachedTodoistNotifications() {
  const result = await storageGet({ [STORAGE_TODOIST_NOTIF_CACHE]: null });
  return result[STORAGE_TODOIST_NOTIF_CACHE];
}

function isTodoistCacheFresh(cache) {
  if (!cache || !cache.lastFetched) return false;
  return Date.now() - cache.lastFetched < TODOIST_CACHE_FRESH_MS;
}

async function refreshAndCacheTodoistTasks() {
  const cfg = await getTodoistConfig();
  if (!cfg.token || (!cfg.projects.length && !cfg.filters.length)) {
    throw new Error('Todoist not configured');
  }
  const tasks = await fetchTodoistTasks(cfg.token, cfg.projects, cfg.filters);
  const cache = { lastFetched: Date.now(), tasks };
  await storageSet({ [STORAGE_TODOIST_TASKS_CACHE]: cache });
  return cache;
}

async function refreshAndCacheTodoistNotifications() {
  const cfg = await getTodoistConfig();
  if (!cfg.token) throw new Error('Todoist not configured');
  const items = await fetchTodoistLiveNotifications(cfg.token);
  const cache = {
    lastFetched: Date.now(),
    totalUnread: items.filter((item) => item.unread).length,
    items
  };
  await storageSet({ [STORAGE_TODOIST_NOTIF_CACHE]: cache });
  return cache;
}

async function markTodoistNotificationRead(rawId) {
  const cfg = await getTodoistConfig();
  if (!cfg.token) throw new Error('Todoist not configured');
  await todoistSync(cfg.token, {
    commands: [
      {
        type: 'live_notifications_mark_read',
        uuid: todoistUuid(),
        args: { ids: [String(rawId)] }
      }
    ]
  });

  const cached = await getCachedTodoistNotifications();
  if (cached && Array.isArray(cached.items)) {
    cached.items = cached.items.filter((item) => item.id !== `todoist:${rawId}`);
    cached.totalUnread = cached.items.filter((item) => item.unread).length;
    await storageSet({ [STORAGE_TODOIST_NOTIF_CACHE]: cached });
  }
}
