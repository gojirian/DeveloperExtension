const STORAGE_KEY_DASHBOARD = 'dashboardUrl';
const STORAGE_KEY_APPS = 'apps';
const STORAGE_KEY_DASHBOARD_ITEMS = 'dashboardItems';
const DEFAULT_TARGET_URL = '';
const DEFAULT_DASHBOARD_ITEMS = [];
const DEFAULT_APPS = [{ category: 'Apps', apps: [] }];
const SEARCH_ENGINE = 'https://www.google.com/search?q=';
const BOOKMARKS_BAR_ID_CANDIDATES = new Set(['1', 'toolbar_____']);

const getBookmarksBar = () =>
  new Promise((resolve) => {
    if (!chrome?.bookmarks?.getTree) {
      resolve(null);
      return;
    }
    try {
      chrome.bookmarks.getTree((tree) => {
        if (!Array.isArray(tree) || tree.length === 0) {
          resolve(null);
          return;
        }
        const stack = [...tree];
        while (stack.length > 0) {
          const node = stack.shift();
          if (!node) {
            continue;
          }
          if (isBookmarksBarNode(node)) {
            resolve(node);
            return;
          }
          if (Array.isArray(node.children)) {
            stack.unshift(...node.children);
          }
        }
        resolve(null);
      });
    } catch (error) {
      console.warn('Unable to read bookmarks tree', error);
      resolve(null);
    }
  });

const isBookmarksBarNode = (node) => {
  if (!node) {
    return false;
  }
  if (BOOKMARKS_BAR_ID_CANDIDATES.has(node.id)) {
    return true;
  }
  const title = (node.title || '').toLowerCase();
  return title === 'bookmarks bar' || title === 'bookmarks toolbar' || title === 'favorites bar';
};

function createBookmarkList(nodes) {
  const list = document.createElement('ul');
  nodes.forEach((child) => {
    const item = createBookmarkListItem(child);
    if (item) {
      list.appendChild(item);
    }
  });
  return list;
}

function createBookmarkListItem(node) {
  if (!node) {
    return null;
  }
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  if (node.url) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'bookmark-link';
    link.href = node.url;
    link.textContent = node.title || node.url;
    link.title = node.url;

    // Add click handler to check for existing tabs
    link.addEventListener('click', async (event) => {
      event.preventDefault();
      await openBookmark({ name: node.title || node.url, url: node.url }, link);
    });

    li.appendChild(link);
    return li;
  }
  if (!hasChildren) {
    return null;
  }
  const filteredChildren = node.children.filter(
    (child) => child.url || (Array.isArray(child.children) && child.children.length > 0)
  );
  if (filteredChildren.length === 0) {
    return null;
  }
  const li = document.createElement('li');
  const details = document.createElement('details');
  details.className = 'bookmark-folder';
  details.open = true;
  const summary = document.createElement('summary');
  summary.textContent = node.title || 'Untitled folder';
  details.appendChild(summary);
  details.appendChild(createBookmarkList(filteredChildren));
  li.appendChild(details);
  return li;
}

const renderBookmarksNav = async () => {
  const container = document.getElementById('bookmarks-nav');
  if (!container) {
    return;
  }
  container.innerHTML = '<p class="muted">Loading bookmarks…</p>';
  try {
    const bar = await getBookmarksBar();
    if (!bar || !Array.isArray(bar.children) || bar.children.length === 0) {
      container.innerHTML = '<p class="muted">No bookmarks in your bar yet.</p>';
      return;
    }
    const list = createBookmarkList(bar.children);
    if (!list || list.children.length === 0) {
      container.innerHTML = '<p class="muted">No bookmarks in your bar yet.</p>';
      return;
    }
    container.innerHTML = '';
    container.appendChild(list);
  } catch (error) {
    console.warn('Unable to render bookmarks', error);
    container.innerHTML = '<p class="muted">Bookmarks are unavailable.</p>';
  }
};

const normalizeUrl = (value, { allowEmpty = false } = {}) => {
  if (!value) {
    return allowEmpty ? '' : DEFAULT_TARGET_URL;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return allowEmpty ? '' : DEFAULT_TARGET_URL;
  }
  if (!/^https?:/i.test(trimmed)) {
    return `http://${trimmed.replace(/^\/*/, '')}`;
  }
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
};

const stripTrailingSlash = (url) => (url.endsWith('/') ? url.slice(0, -1) : url);

const extractDomain = (url) => {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname;
  } catch (error) {
    return null;
  }
};

const matchTabsByDomain = (tabs, url) => {
  const domain = extractDomain(url);
  if (!domain) {
    return [];
  }
  return tabs.filter((tab) => {
    if (typeof tab.url !== 'string') {
      return false;
    }
    const tabDomain = extractDomain(tab.url);
    return tabDomain === domain;
  });
};

const getDashboardUrl = () =>
  new Promise((resolve) => {
    if (!chrome?.storage?.local) {
      resolve(DEFAULT_TARGET_URL);
      return;
    }
    chrome.storage.local.get({ [STORAGE_KEY_DASHBOARD]: DEFAULT_TARGET_URL }, (result) => {
      resolve(normalizeUrl(result[STORAGE_KEY_DASHBOARD] || DEFAULT_TARGET_URL));
    });
  });

const getDashboardItems = () =>
  new Promise((resolve) => {
    if (!chrome?.storage?.local) {
      resolve(DEFAULT_DASHBOARD_ITEMS);
      return;
    }
    chrome.storage.local.get({ [STORAGE_KEY_DASHBOARD_ITEMS]: DEFAULT_DASHBOARD_ITEMS }, (result) => {
      let items = result[STORAGE_KEY_DASHBOARD_ITEMS];

      // Ensure we have an array
      if (!Array.isArray(items)) {
        items = DEFAULT_DASHBOARD_ITEMS;
      }

      // Limit to 3 items and normalize URLs
      const normalized = items.slice(0, 3).map((item) => ({
        name: item.name || 'Dashboard',
        url: normalizeUrl(item.url, { allowEmpty: false })
      }));

      resolve(normalized);
    });
  });

const getApps = () =>
  new Promise((resolve) => {
    if (!chrome?.storage?.local) {
      resolve(DEFAULT_APPS);
      return;
    }
    chrome.storage.local.get({ [STORAGE_KEY_APPS]: DEFAULT_APPS }, (result) => {
      let data = result[STORAGE_KEY_APPS];

      // Handle legacy format (flat array) - convert to categorized format
      if (Array.isArray(data) && data.length > 0 && !data[0].category) {
        data = [{
          category: 'Apps',
          apps: data
        }];
      }

      // Ensure we have an array of categories
      if (!Array.isArray(data)) {
        data = DEFAULT_APPS;
      }

      // Normalize each category and its apps
      const normalized = data.map((category) => ({
        category: category.category || 'Apps',
        apps: (Array.isArray(category.apps) ? category.apps : []).map((app) => {
          // Preserve break markers
          if (app.break === true) {
            return { break: true };
          }
          // Normalize regular apps
          return {
            name: app.name || 'App',
            url: normalizeUrl(app.url, { allowEmpty: false })
          };
        })
      })).filter((category) => {
        // Keep category if it has at least one non-break app
        return category.apps.some((app) => !app.break);
      });

      resolve(normalized);
    });
  });

const queryTabs = (queryInfo = {}) =>
  new Promise((resolve) => {
    if (!chrome?.tabs) {
      resolve([]);
      return;
    }
    chrome.tabs.query(queryInfo, resolve);
  });

const updateTab = (tabId, updateInfo) =>
  new Promise((resolve) => {
    chrome.tabs.update(tabId, updateInfo, (tab) => resolve(tab));
  });

const updateWindow = (windowId) =>
  new Promise((resolve) => {
    chrome.windows.update(windowId, { focused: true }, resolve);
  });

const removeTab = (tabId) =>
  new Promise((resolve) => {
    chrome.tabs.remove(tabId, () => resolve());
  });

const getCurrentTab = () =>
  new Promise((resolve) => {
    chrome.tabs.getCurrent(resolve);
  });

const updateDashboardLink = (href) => {
  const link = document.getElementById('dashboard-url');
  if (link) {
    link.href = href;
    link.textContent = href;
  }
};

const renderDashboardItems = (items) => {
  const container = document.getElementById('dashboard-items-container');
  if (!container) {
    return;
  }
  container.innerHTML = '';

  if (!items || items.length === 0) {
    container.innerHTML = '<p class="muted">No dashboard items configured.</p>';
    return;
  }

  items.forEach((item) => {
    const itemDiv = document.createElement('div');
    itemDiv.className = 'dashboard-item';

    const button = document.createElement('button');
    button.className = 'dashboard-button';
    button.type = 'button';
    button.textContent = item.name;
    button.addEventListener('click', async () => {
      const tabs = await queryTabs({});
      const matches = matchTabsByUrl(tabs, item.url);
      if (matches.length) {
        await focusExistingTab(matches[0]);
        return;
      }
      window.location.assign(item.url);
    });

    const link = document.createElement('a');
    link.className = 'dashboard-link';
    link.href = item.url;
    // link.textContent = item.url;

    itemDiv.appendChild(button);
    itemDiv.appendChild(link);
    container.appendChild(itemDiv);
  });
};

const renderApps = (categories) => {
  const container = document.getElementById('apps-container');
  const emptyMessage = document.getElementById('no-apps');
  if (!container || !emptyMessage) {
    return;
  }
  container.innerHTML = '';

  // Check if there are any apps at all
  const totalApps = categories.reduce((sum, cat) => sum + cat.apps.length, 0);
  if (totalApps === 0) {
    emptyMessage.hidden = false;
    return;
  }
  emptyMessage.hidden = true;

  // Render each category
  categories.forEach((categoryData) => {
    if (!categoryData.apps || categoryData.apps.length === 0) {
      return;
    }

    const section = document.createElement('div');
    section.className = 'category-section';

    const header = document.createElement('h3');
    header.className = 'category-header';
    header.textContent = categoryData.category;
    section.appendChild(header);

    // Track current grid and app index (excluding breaks)
    let currentGrid = document.createElement('div');
    currentGrid.className = 'apps-grid';
    let actualAppIndex = 0;

    categoryData.apps.forEach((app) => {
      // Check if this is a line break marker
      if (app.break === true) {
        // Append current grid if it has cards
        if (currentGrid.children.length > 0) {
          section.appendChild(currentGrid);
        }
        // Start a new grid for the next row
        currentGrid = document.createElement('div');
        currentGrid.className = 'apps-grid';
        return;
      }

      // Regular app card
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'app-card';
      card.dataset.category = categoryData.category;
      card.dataset.appIndex = String(actualAppIndex);
      card.title = app.url;
      card.innerHTML = `
        <span class="app-name">${app.name}</span>

      `;
      currentGrid.appendChild(card);
      actualAppIndex++;
    });

    // Append the last grid if it has cards
    if (currentGrid.children.length > 0) {
      section.appendChild(currentGrid);
    }

    container.appendChild(section);
  });
};

const tabPicker = (() => {
  const modal = document.getElementById('tab-picker');
  const list = document.getElementById('tab-picker-list');
  const title = document.getElementById('tab-picker-title');
  const description = document.getElementById('tab-picker-description');
  const cancelButton = document.getElementById('tab-picker-cancel');
  const openNewButton = document.getElementById('tab-picker-open-new');
  const backdrop = modal?.querySelector('.modal-backdrop');

  let resolveFn = null;
  let previousFocus = null;

  const close = (result) => {
    if (!modal) {
      return;
    }
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    if (previousFocus) {
      previousFocus.focus({ preventScroll: true });
    }
    const resolver = resolveFn;
    resolveFn = null;
    previousFocus = null;
    if (resolver) {
      resolver(result);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape' && modal?.classList.contains('active')) {
      event.preventDefault();
      close(null);
    }
  };

  document.addEventListener('keydown', onKeyDown);

  if (cancelButton) {
    cancelButton.addEventListener('click', () => close(null));
  }
  if (openNewButton) {
    openNewButton.addEventListener('click', () => close({ action: 'new' }));
  }
  if (backdrop) {
    backdrop.addEventListener('click', () => close(null));
  }

  return {
    show(app, tabs, trigger = null) {
      if (!modal || !list || !title || !description) {
        return Promise.resolve(null);
      }
      modal.classList.add('active');
      modal.removeAttribute('aria-hidden');
      previousFocus = trigger || document.activeElement;
      title.textContent = `Open existing ${app.name} tab?`;
      const domain = extractDomain(app.url);
      description.textContent = tabs.length > 1
        ? `Found ${tabs.length} existing tabs for ${domain || app.url}. Pick one or open a new one.`
        : `Found an existing tab for ${domain || app.url}. Switch to it or open a new one.`;
      list.innerHTML = '';

      tabs.forEach((tab) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'modal-tab-button';
        button.innerHTML = `
          <span class="modal-tab-title">${tab.title || '(Untitled)'}</span>
          <span class="modal-tab-url">${tab.url}</span>
        `;
        button.addEventListener('click', () => {
          close({ action: 'existing', tab });
        });
        list.appendChild(button);
      });

      return new Promise((resolve) => {
        resolveFn = resolve;
      });
    }
  };
})();

const focusExistingTab = async (tab) => {
  if (!tab) {
    return;
  }
  try {
    await updateTab(tab.id, { active: true });
    if (typeof tab.windowId === 'number') {
      await updateWindow(tab.windowId);
    }
    const current = await getCurrentTab();
    if (current && current.id && current.id !== tab.id) {
      await removeTab(current.id);
    }
  } catch (error) {
    console.warn('Unable to focus existing tab', error);
  }
};

const matchTabsByUrl = (tabs, url) => {
  const normalized = normalizeUrl(url);
  const base = stripTrailingSlash(normalized);
  return tabs.filter((tab) => {
    if (typeof tab.url !== 'string') {
      return false;
    }
    return tab.url.startsWith(normalized) || tab.url === base;
  });
};

const openApp = async (app, trigger) => {
  const tabs = await queryTabs({});
  const matches = matchTabsByUrl(tabs, app.url);
  if (matches.length === 0) {
    window.location.assign(app.url);
    return;
  }
  const result = await tabPicker.show(app, matches, trigger);
  if (!result) {
    return;
  }
  if (result.action === 'new') {
    window.location.assign(app.url);
    return;
  }
  if (result.action === 'existing' && result.tab) {
    await focusExistingTab(result.tab);
  }
};

const openBookmark = async (bookmark, trigger) => {
  const tabs = await queryTabs({});
  const matches = matchTabsByDomain(tabs, bookmark.url);
  if (matches.length === 0) {
    window.location.assign(bookmark.url);
    return;
  }
  const result = await tabPicker.show(bookmark, matches, trigger);
  if (!result) {
    return;
  }
  if (result.action === 'new') {
    window.location.assign(bookmark.url);
    return;
  }
  if (result.action === 'existing' && result.tab) {
    await focusExistingTab(result.tab);
  }
};

const openDashboard = async () => {
  const targetUrl = await getDashboardUrl();
  updateDashboardLink(targetUrl);
  if (!chrome?.tabs) {
    window.open(targetUrl, '_blank', 'noopener');
    return;
  }
  try {
    const tabs = await queryTabs({});
    const matches = matchTabsByUrl(tabs, targetUrl);
    if (matches.length) {
      await focusExistingTab(matches[0]);
      return;
    }
  } catch (error) {
    console.warn('Unable to switch to existing dashboard tab', error);
  }
  window.location.assign(targetUrl);
};

const handleSearch = (event) => {
  event.preventDefault();
  const input = document.getElementById('search-query');
  if (!input) {
    return;
  }
  const query = input.value.trim();
  if (!query) {
    input.focus();
    return;
  }
  if (/^https?:\/\//i.test(query) || /^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(query)) {
    const url = /^https?:\/\//i.test(query) ? query : `https://${query}`;
    window.location.assign(url);
    return;
  }
  const target = `${SEARCH_ENGINE}${encodeURIComponent(query)}`;
  window.location.assign(target);
};

const openOptionsPage = () => {
  if (chrome?.runtime?.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  }
};

// ── GitHub Tasks ─────────────────────────────────────────────────────

function renderTasksList(container, tasks, unreadByIssueUrl) {
  container.innerHTML = '';
  if (!tasks || tasks.length === 0) {
    const filtered = githubTaskState.tasks.length > 0;
    container.innerHTML = `<p class="muted">${filtered ? 'No tasks match this filter.' : 'No tasks assigned to you in selected projects.'}</p>`;
    return;
  }
  tasks.forEach((task) => {
    const card = document.createElement('a');
    card.className = 'github-task-card';
    card.href = task.issueUrl;
    card.target = '_blank';
    card.rel = 'noopener';

    const apiUrl = htmlUrlToApiUrl(task.issueUrl);
    const unread = unreadByIssueUrl[apiUrl] || 0;

    const slug = statusSlug(task.status);

    card.innerHTML = `
      <span class="github-task-title">${escapeHtml(task.title)}</span>
      <span class="github-task-repo">${escapeHtml(task.repoFullName)}#${task.issueNumber}</span>
      <div class="github-task-badges">
        ${task.status ? `<span class="github-task-status" data-status="${slug}">${escapeHtml(task.status)}</span>` : ''}
        <span class="github-task-comments" title="${task.commentCount} comments">&#x1F4AC; ${task.commentCount}</span>
        <span class="github-task-unread" title="${unread} unread">${unread > 0 ? `&#x1F514; ${unread}` : ''}</span>
      </div>
    `;
    container.appendChild(card);
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function friendlyReason(reason) {
  if (!reason) return '';
  const map = {
    assign: 'assigned',
    author: 'author',
    comment: 'comment',
    mention: 'mention',
    review_requested: 'review',
    state_change: 'status',
    subscribed: 'subscribed',
    team_mention: 'team',
    ci_activity: 'CI',
    item_assigned: 'assigned',
    item_completed: 'completed',
    item_uncompleted: 'reopened',
    note_added: 'comment',
    share_invitation_sent: 'invite',
    share_invitation_accepted: 'joined',
    share_invitation_rejected: 'declined'
  };
  return map[reason] || String(reason).replace(/_/g, ' ');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

function markRailDividers() {
  const panels = document.querySelectorAll('#side-rail > .rail-panel');
  let seen = false;
  panels.forEach((panel) => {
    const visible = !panel.hidden;
    panel.classList.toggle('rail-divided', visible && seen);
    if (visible) seen = true;
  });
}

function syncSideRail() {
  const rail = document.getElementById('side-rail');
  if (!rail) return;
  const anyVisible = [...rail.querySelectorAll(':scope > .rail-panel')].some((panel) => !panel.hidden);
  rail.hidden = !anyVisible;
  markRailDividers();
}

let githubTaskState = { tasks: [], unread: {} };

function githubView() {
  return {
    project: document.getElementById('github-tasks-project')?.value || 'all',
    query: (document.getElementById('github-tasks-filter')?.value || '').trim().toLowerCase()
  };
}

function visibleGithubTasks(tasks) {
  const { project, query } = githubView();
  return (tasks || []).filter((task) => {
    if (project !== 'all' && task.projectTitle !== project) return false;
    if (!query) return true;
    const haystack = [task.title, task.repoFullName, task.status, task.projectTitle, task.issueNumber]
      .filter((part) => part != null && part !== '')
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function fillGithubProjectFilter(tasks) {
  const select = document.getElementById('github-tasks-project');
  const filters = document.getElementById('github-tasks-filters');
  if (!select || !filters) return;
  const current = select.value || 'all';
  const projects = [...new Set((tasks || []).map((task) => task.projectTitle).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  select.innerHTML =
    '<option value="all">All projects</option>' +
    projects.map((project) => `<option value="${escapeAttr(project)}">${escapeHtml(project)}</option>`).join('');
  select.value = current === 'all' || projects.includes(current) ? current : 'all';
  select.hidden = projects.length < 2;
  filters.hidden = false;
}

function paintGitHubTasks() {
  const listEl = document.getElementById('github-tasks-list');
  const countEl = document.getElementById('github-tasks-count');
  if (!listEl) return;
  const visible = visibleGithubTasks(githubTaskState.tasks);
  renderTasksList(listEl, visible, githubTaskState.unread);
  if (!countEl) return;
  const total = githubTaskState.tasks.length;
  if (visible.length !== total) {
    countEl.textContent = `${visible.length} of ${total}`;
  } else {
    countEl.textContent = `${total} task${total !== 1 ? 's' : ''}`;
  }
}

function setGitHubTasks(tasks, unreadByIssueUrl, updatedLabel) {
  githubTaskState = { tasks: tasks || [], unread: unreadByIssueUrl || {} };
  fillGithubProjectFilter(githubTaskState.tasks);
  paintGitHubTasks();
  const updatedEl = document.getElementById('github-tasks-updated');
  if (updatedEl && updatedLabel != null) updatedEl.textContent = updatedLabel;
}

async function initGitHubTasks() {
  const section = document.getElementById('github-tasks-section');
  const listEl = document.getElementById('github-tasks-list');
  const errorEl = document.getElementById('github-tasks-error');
  const unconfiguredEl = document.getElementById('github-tasks-unconfigured');
  const refreshBtn = document.getElementById('github-tasks-refresh');
  const openOptionsBtn = document.getElementById('github-open-options');
  const projectSelect = document.getElementById('github-tasks-project');
  const filterInput = document.getElementById('github-tasks-filter');
  if (!section) return;

  section.hidden = false;
  const configured = await isGitHubConfigured();
  if (!configured) {
    unconfiguredEl.hidden = false;
    listEl.hidden = true;
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', openOptionsPage);
    return;
  }

  unconfiguredEl.hidden = true;
  const repaint = () => paintGitHubTasks();
  if (projectSelect) projectSelect.addEventListener('change', repaint);
  if (filterInput) filterInput.addEventListener('input', repaint);

  const showCached = async () => {
    const cachedTasks = await getCachedTasks();
    const cachedNotifs = await getCachedNotifications();
    if (!cachedTasks?.tasks) return null;
    setGitHubTasks(cachedTasks.tasks, cachedNotifs?.unreadByIssueUrl || {}, formatRelativeTime(cachedTasks.lastFetched));
    return cachedTasks;
  };

  const cached = await showCached();
  if (!isCacheFresh(cached)) {
    try {
      const { tasks, notifications } = await refreshAndCacheTasks({ tasks: true, notifications: false });
      setGitHubTasks(tasks, notifications.unreadByIssueUrl || {}, 'just now');
      errorEl.hidden = true;
    } catch (err) {
      if (!cached) {
        errorEl.hidden = false;
        errorEl.textContent = err.message || 'Failed to load GitHub tasks.';
        listEl.innerHTML = '';
      }
    }
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      try {
        const { tasks, notifications } = await refreshAndCacheTasks({ tasks: true, notifications: false });
        setGitHubTasks(tasks, notifications.unreadByIssueUrl || {}, 'just now');
        errorEl.hidden = true;
      } catch (err) {
        errorEl.hidden = false;
        errorEl.textContent = err.message || 'Failed to refresh.';
      } finally {
        refreshBtn.disabled = false;
      }
    });
  }
}

// ── Todoist tasks ────────────────────────────────────────────────────

const STORAGE_TODOIST_VIEW = 'todoistTaskView';
let todoistTaskState = { tasks: [], filters: [] };

function todoistView() {
  return {
    view: document.getElementById('todoist-tasks-view')?.value || 'all',
    query: (document.getElementById('todoist-tasks-filter')?.value || '').trim().toLowerCase()
  };
}

function todoistDueIsOverdue(dueDate) {
  if (!dueDate) return false;
  const day = String(dueDate).slice(0, 10);
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return day < local;
}

function visibleTodoistTasks(tasks) {
  const { view, query } = todoistView();
  return (tasks || []).filter((task) => {
    if (view.startsWith('project:') && task.projectId !== view.slice('project:'.length)) return false;
    if (view.startsWith('filter:') && !(task.filterIds || []).includes(view.slice('filter:'.length))) return false;
    if (!query) return true;
    const haystack = [task.content, task.description, task.projectName, task.dueString, ...(task.labels || [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

function fillTodoistViewFilter(tasks, filters) {
  const select = document.getElementById('todoist-tasks-view');
  const filterWrap = document.getElementById('todoist-tasks-filters');
  if (!select || !filterWrap) return;
  const current = select.dataset.pendingView || select.value || 'all';
  delete select.dataset.pendingView;
  const projects = [];
  const seenProjects = new Set();
  (tasks || []).forEach((task) => {
    if (!task.projectId || seenProjects.has(task.projectId)) return;
    seenProjects.add(task.projectId);
    projects.push({ id: task.projectId, name: task.projectName || 'Project' });
  });
  projects.sort((a, b) => a.name.localeCompare(b.name));

  const projectOptions = projects
    .map((project) => `<option value="project:${escapeAttr(project.id)}">${escapeHtml(project.name)}</option>`)
    .join('');
  const filterOptions = (filters || [])
    .map((filter) => `<option value="filter:${escapeAttr(filter.id)}">${escapeHtml(filter.name)}</option>`)
    .join('');
  select.innerHTML =
    '<option value="all">All tasks</option>' +
    (projectOptions ? `<optgroup label="Projects">${projectOptions}</optgroup>` : '') +
    (filterOptions ? `<optgroup label="Filters">${filterOptions}</optgroup>` : '');

  const valid = current === 'all' || [...select.options].some((option) => option.value === current);
  select.value = valid ? current : 'all';
  select.hidden = projects.length < 2 && !(filters || []).length;
  filterWrap.hidden = false;
}

function renderTodoistList(container, tasks) {
  container.innerHTML = '';
  if (!tasks || tasks.length === 0) {
    const filtered = todoistTaskState.tasks.length > 0;
    container.innerHTML = `<p class="muted">${filtered ? 'No tasks match this filter.' : 'No tasks in the projects and filters you selected.'}</p>`;
    return;
  }
  tasks.forEach((task) => {
    const card = document.createElement('a');
    card.className = 'github-task-card';
    card.href = task.url;
    card.target = '_blank';
    card.rel = 'noopener';
    const priority = todoistPriorityLabel(task.priority);
    const prioritySlug = priority.toLowerCase();
    const overdue = todoistDueIsOverdue(task.dueDate);
    const where = task.projectName || 'Todoist';
    card.innerHTML = `
      <span class="github-task-title">${escapeHtml(task.content)}</span>
      <span class="github-task-repo">${escapeHtml(where)}${task.dueString ? ` · <span class="task-due${overdue ? ' is-overdue' : ''}">${escapeHtml(task.dueString)}</span>` : ''}</span>
      <div class="github-task-badges">
        <span class="github-task-status" data-priority="${prioritySlug}">${priority}</span>
        ${(task.labels || []).slice(0, 3).map((label) => `<span class="github-task-comments">${escapeHtml(label)}</span>`).join('')}
      </div>
    `;
    container.appendChild(card);
  });
}

function paintTodoistTasks() {
  const listEl = document.getElementById('todoist-tasks-list');
  const countEl = document.getElementById('todoist-tasks-count');
  if (!listEl) return;
  const visible = visibleTodoistTasks(todoistTaskState.tasks);
  renderTodoistList(listEl, visible);
  if (!countEl) return;
  const total = todoistTaskState.tasks.length;
  countEl.textContent = visible.length !== total ? `${visible.length} of ${total}` : `${total} task${total !== 1 ? 's' : ''}`;
}

function setTodoistTasks(tasks, filters, updatedLabel) {
  todoistTaskState = { tasks: tasks || [], filters: filters || todoistTaskState.filters };
  fillTodoistViewFilter(todoistTaskState.tasks, todoistTaskState.filters);
  paintTodoistTasks();
  const updatedEl = document.getElementById('todoist-tasks-updated');
  if (updatedEl && updatedLabel != null) updatedEl.textContent = updatedLabel;
}

async function initTodoistTasks() {
  const section = document.getElementById('todoist-tasks-section');
  const listEl = document.getElementById('todoist-tasks-list');
  const errorEl = document.getElementById('todoist-tasks-error');
  const unconfiguredEl = document.getElementById('todoist-tasks-unconfigured');
  const refreshBtn = document.getElementById('todoist-tasks-refresh');
  const openOptionsBtn = document.getElementById('todoist-open-options');
  const viewSelect = document.getElementById('todoist-tasks-view');
  const filterInput = document.getElementById('todoist-tasks-filter');
  if (!section) return;

  section.hidden = false;
  const configured = await isTodoistTasksConfigured();
  if (!configured) {
    unconfiguredEl.hidden = false;
    listEl.hidden = true;
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', openOptionsPage);
    return;
  }

  unconfiguredEl.hidden = true;
  const cfg = await getTodoistConfig();
  todoistTaskState.filters = cfg.filters || [];
  if (viewSelect) {
    const stored = await storageGet({ [STORAGE_TODOIST_VIEW]: 'all' });
    viewSelect.dataset.pendingView = stored[STORAGE_TODOIST_VIEW] || 'all';
    viewSelect.addEventListener('change', () => {
      storageSet({ [STORAGE_TODOIST_VIEW]: viewSelect.value });
      paintTodoistTasks();
    });
  }
  if (filterInput) filterInput.addEventListener('input', () => paintTodoistTasks());

  const cached = await getCachedTodoistTasks();
  if (cached?.tasks) setTodoistTasks(cached.tasks, cfg.filters, formatRelativeTime(cached.lastFetched));
  if (!isTodoistCacheFresh(cached)) {
    try {
      const fresh = await refreshAndCacheTodoistTasks();
      setTodoistTasks(fresh.tasks, cfg.filters, 'just now');
      errorEl.hidden = true;
    } catch (err) {
      if (!cached) {
        errorEl.hidden = false;
        errorEl.textContent = err.message || 'Failed to load Todoist tasks.';
        listEl.innerHTML = '';
      }
    }
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      try {
        const fresh = await refreshAndCacheTodoistTasks();
        const latest = await getTodoistConfig();
        setTodoistTasks(fresh.tasks, latest.filters, 'just now');
        errorEl.hidden = true;
      } catch (err) {
        errorEl.hidden = false;
        errorEl.textContent = err.message || 'Failed to refresh.';
      } finally {
        refreshBtn.disabled = false;
      }
    });
  }
}

// ── Global notifications ─────────────────────────────────────────────

const STORAGE_NOTIF_SOURCE = 'notificationSourceFilter';
let notificationState = { items: [], sources: [] };

function notificationSourceFilter() {
  return document.getElementById('notif-source-filter')?.value || 'all';
}

function visibleNotifications(items) {
  const source = notificationSourceFilter();
  if (!source || source === 'all') return items || [];
  return (items || []).filter((item) => item.source === source);
}

function fillNotificationSourceFilter(sources) {
  const select = document.getElementById('notif-source-filter');
  const wrap = document.getElementById('notif-filters');
  if (!select || !wrap) return;
  const current = select.value || 'all';
  select.innerHTML =
    '<option value="all">All sources</option>' +
    sources.map((source) => `<option value="${escapeAttr(source.id)}">${escapeHtml(source.label)}</option>`).join('');
  select.value = current === 'all' || sources.some((source) => source.id === current) ? current : 'all';
  select.hidden = sources.length < 2;
  wrap.hidden = sources.length < 2;
}

function renderNotifList(container, items) {
  container.innerHTML = '';
  if (!items || items.length === 0) {
    const filtered = notificationSourceFilter() !== 'all' && notificationState.items.length > 0;
    container.innerHTML = `<p class="muted">${filtered ? 'No notifications from this source.' : 'No notifications.'}</p>`;
    return;
  }
  items.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'notif-card' + (item.unread ? ' unread' : '');
    const timeStr = item.updatedAt ? formatRelativeTime(item.updatedAt) : '';
    card.innerHTML = `
      <div class="notif-top-row">
        <span class="notif-source" data-source="${escapeAttr(item.source)}">${escapeHtml(item.sourceLabel)}</span>
        <a class="notif-subject" href="${escapeAttr(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title)}</a>
        <button class="notif-done-btn" type="button" title="Mark as done">Done</button>
      </div>
      <div class="notif-meta">
        ${item.author ? `<span class="notif-author">@${escapeHtml(item.author)}</span>` : ''}
        ${item.reason ? `<span class="notif-reason">${escapeHtml(friendlyReason(item.reason))}</span>` : ''}
        ${timeStr ? `<span>${timeStr}</span>` : ''}
      </div>
      ${item.body ? `<p class="notif-body">${escapeHtml(item.body)}</p>` : ''}
      ${item.context ? `<span class="notif-repo">${escapeHtml(item.context)}</span>` : ''}
    `;

    card.querySelector('.notif-done-btn').addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const btn = event.currentTarget;
      btn.disabled = true;
      btn.textContent = '...';
      try {
        await markGlobalNotificationDone(item.id);
        notificationState.items = notificationState.items.filter((entry) => entry.id !== item.id);
        paintNotifications();
      } catch (err) {
        console.warn('Failed to mark notification done:', err);
        btn.disabled = false;
        btn.textContent = 'Done';
      }
    });
    container.appendChild(card);
  });
}

function paintNotifications() {
  const listEl = document.getElementById('notif-list');
  const countEl = document.getElementById('notif-count');
  if (!listEl) return;
  const visible = visibleNotifications(notificationState.items);
  renderNotifList(listEl, visible);
  if (!countEl) return;
  const unread = visible.filter((item) => item.unread).length;
  const totalUnread = notificationState.items.filter((item) => item.unread).length;
  if (visible.length !== notificationState.items.length && totalUnread !== unread) {
    countEl.textContent = unread > 0 ? `${unread} unread` : `${visible.length} shown`;
  } else {
    countEl.textContent = unread > 0 ? `${unread} unread` : `${visible.length} total`;
  }
}

function setNotifications(items, sources, updatedLabel) {
  notificationState = { items: items || [], sources: sources || notificationState.sources };
  fillNotificationSourceFilter(notificationState.sources);
  paintNotifications();
  const updatedEl = document.getElementById('notif-updated');
  if (updatedEl && updatedLabel != null) updatedEl.textContent = updatedLabel;
}

async function initGlobalNotifications() {
  const section = document.getElementById('notif-section');
  const listEl = document.getElementById('notif-list');
  const unconfiguredEl = document.getElementById('notif-unconfigured');
  const refreshBtn = document.getElementById('notif-refresh');
  const sourceSelect = document.getElementById('notif-source-filter');
  const openOptionsBtn = document.getElementById('notif-open-options');
  if (!section) return;

  section.hidden = false;
  const sources = (await enabledNotificationSources()).map((source) => ({ id: source.id, label: source.label }));
  notificationState.sources = sources;

  const configured = [];
  for (const source of await enabledNotificationSources()) {
    if (await source.isConfigured()) configured.push(source);
  }
  if (!configured.length) {
    unconfiguredEl.hidden = false;
    listEl.hidden = true;
    if (openOptionsBtn) openOptionsBtn.addEventListener('click', openOptionsPage);
    return;
  }

  unconfiguredEl.hidden = true;
  if (sourceSelect) {
    const stored = await storageGet({ [STORAGE_NOTIF_SOURCE]: 'all' });
    fillNotificationSourceFilter(sources);
    if ([...sourceSelect.options].some((option) => option.value === stored[STORAGE_NOTIF_SOURCE])) {
      sourceSelect.value = stored[STORAGE_NOTIF_SOURCE];
    }
    sourceSelect.addEventListener('change', () => {
      storageSet({ [STORAGE_NOTIF_SOURCE]: sourceSelect.value });
      paintNotifications();
    });
  }

  const cached = await getCachedNotificationItems();
  if (cached.length) setNotifications(cached, sources, null);

  const settings = await getPanelSettings();
  const githubFresh =
    !settings.githubNotifications ||
    !(await isGitHubTokenConfigured()) ||
    isCacheFresh(await getCachedNotifications());
  const todoistFresh =
    !settings.todoistNotifications ||
    !(await isTodoistTokenConfigured()) ||
    isTodoistCacheFresh(await getCachedTodoistNotifications());
  if (!cached.length || !githubFresh || !todoistFresh) {
    try {
      const { items } = await refreshNotificationSources();
      setNotifications(items, sources, 'just now');
    } catch (err) {
      console.warn('Notification refresh failed:', err);
      if (!cached.length) listEl.innerHTML = `<p class="muted">${escapeHtml(err.message || 'Failed to load notifications.')}</p>`;
    }
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      try {
        const { items } = await refreshNotificationSources();
        setNotifications(items, sources, 'just now');
      } catch (err) {
        console.warn('Notification refresh failed:', err);
      } finally {
        refreshBtn.disabled = false;
      }
    });
  }
}

// ── Cadence Tasks ────────────────────────────────────────────────────

function formatElapsedTime(startDate) {
  const diff = Date.now() - new Date(startDate).getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(mins / 60);
  const remainingMins = mins % 60;
  if (hours > 0) return `${hours}h ${remainingMins}m`;
  return `${mins}m`;
}

function getTimerElapsedSeconds(timer) {
  if (!timer || !timer.started_at) return 0;
  return Math.floor((Date.now() - new Date(timer.started_at).getTime()) / 1000);
}

function cadenceTaskMatchesFilter(task, query) {
  if (!query) return true;
  const haystack = [
    task.title,
    task.jira_key,
    task.project_key,
    task.status?.name
  ].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(query);
}

function buildCadenceTaskCard(task, { isTimerActive, isPinned }) {
  const card = document.createElement('div');
  card.className = 'cadence-task-card';
  if (isTimerActive) card.classList.add('timer-active');
  if (isPinned) card.classList.add('pinned');

  const slug = cadenceStatusSlug(task.status?.name);
  const statusName = task.status?.name || '';
  const key = task.jira_key || '';
  const projectKey = task.project_key || '';

  const ticketUrl = key ? `https://withcadence.online/dashboard?ticket=${encodeURIComponent(key)}` : '';
  const titleHtml = ticketUrl
    ? `<a class="cadence-task-title" href="${escapeHtml(ticketUrl)}" target="_blank" rel="noopener" title="View ${escapeHtml(key)} in Cadence">${escapeHtml(task.title)}</a>`
    : `<span class="cadence-task-title">${escapeHtml(task.title)}</span>`;

  card.innerHTML = `
    ${isPinned ? '<span class="cadence-task-pin">&#x1F4CC; Running</span>' : ''}
    ${titleHtml}
    <span class="cadence-task-key">${escapeHtml(key)}${projectKey ? ' &middot; ' + escapeHtml(projectKey) : ''}</span>
    <div class="cadence-task-badges">
      ${statusName ? `<span class="cadence-task-status" data-status="${slug}">${escapeHtml(statusName)}</span>` : ''}
      ${typeof task.ticket_percentage === 'number' ? `<span class="cadence-task-progress">${task.ticket_percentage}%</span>` : ''}
      ${task.estimate_on_track !== undefined ? `<span class="cadence-task-track" data-track="${task.estimate_on_track ? 'on' : 'off'}">${task.estimate_on_track ? 'On track' : 'Off track'}</span>` : ''}
      <button class="cadence-timer-btn${isTimerActive ? ' active' : ''}" type="button" data-jira-key="${escapeHtml(key)}" title="${isTimerActive ? 'Timer running' : 'Start timer'}">
        ${isTimerActive ? '&#x23F9;' : '&#x25B6;'}
      </button>
    </div>
  `;
  return card;
}

function renderCadenceTasksList(container, tasks, activeTimer, filterQuery = '') {
  container.innerHTML = '';
  if (!tasks || tasks.length === 0) {
    container.innerHTML = '<p class="muted">No tasks assigned to you.</p>';
    return;
  }

  const query = filterQuery.trim().toLowerCase();
  const activeKey = activeTimer?.jira_key || null;

  // The task with a running timer is always pinned to the top, even when the
  // filter would otherwise exclude it.
  const pinnedTask = activeKey ? tasks.find((t) => t.jira_key === activeKey) : null;
  const rest = tasks.filter((t) => t !== pinnedTask && cadenceTaskMatchesFilter(t, query));
  const ordered = pinnedTask ? [pinnedTask, ...rest] : rest;

  if (ordered.length === 0) {
    container.innerHTML = '<p class="muted">No tasks match your filter.</p>';
    return;
  }

  ordered.forEach((task) => {
    const isPinned = task === pinnedTask;
    const isTimerActive = activeKey !== null && task.jira_key === activeKey;
    container.appendChild(buildCadenceTaskCard(task, { isTimerActive, isPinned }));
  });
}

// ── Worklog Modal ────────────────────────────────────────────────────

const worklogModal = (() => {
  const modal = document.getElementById('worklog-modal');
  const titleEl = document.getElementById('worklog-modal-title');
  const descEl = document.getElementById('worklog-modal-description');
  const commentInput = document.getElementById('worklog-comment');
  const errorEl = document.getElementById('worklog-error');
  const submitBtn = document.getElementById('worklog-submit');
  const stopOnlyBtn = document.getElementById('worklog-stop-only');
  const discardBtn = document.getElementById('worklog-discard');
  const cancelBtn = document.getElementById('worklog-cancel');
  const backdrop = modal?.querySelector('.modal-backdrop');

  let resolveFn = null;

  const close = (result) => {
    if (!modal) return;
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    if (commentInput) commentInput.value = '';
    if (errorEl) errorEl.textContent = '';
    const resolver = resolveFn;
    resolveFn = null;
    if (resolver) resolver(result);
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape' && modal?.classList.contains('active')) {
      event.preventDefault();
      close(null);
    }
  };

  document.addEventListener('keydown', onKeyDown);

  if (cancelBtn) cancelBtn.addEventListener('click', () => close(null));
  if (backdrop) backdrop.addEventListener('click', () => close(null));

  if (stopOnlyBtn) {
    stopOnlyBtn.addEventListener('click', () => close({ action: 'stop' }));
  }

  if (discardBtn) {
    discardBtn.addEventListener('click', () => close({ action: 'discard' }));
  }

  if (submitBtn) {
    submitBtn.addEventListener('click', () => {
      const comment = commentInput?.value.trim() || '';
      if (comment.length < 5) {
        if (errorEl) errorEl.textContent = 'Comment must be at least 5 characters to log to Jira.';
        return;
      }
      close({ action: 'log', comment });
    });
  }

  // Clear error on input
  if (commentInput) {
    commentInput.addEventListener('input', () => {
      if (errorEl) errorEl.textContent = '';
    });
  }

  return {
    show(timer) {
      if (!modal) return Promise.resolve(null);
      const key = timer?.jira_key || '';
      const title = timer?.title || key;
      const elapsed = timer?.started_at ? formatElapsedTime(timer.started_at) : '';
      const seconds = getTimerElapsedSeconds(timer);

      if (titleEl) titleEl.textContent = `Stop Timer — ${key || title}`;
      if (descEl) descEl.textContent = elapsed
        ? `Timer running for ${elapsed}. Add a comment to log this time to Jira.`
        : 'Add a comment to log this time to Jira, or stop without logging.';

      // Disable "Stop & Log" if under 60s
      if (submitBtn) {
        if (seconds < 60) {
          submitBtn.disabled = true;
          submitBtn.title = 'Timer must run for at least 1 minute to log to Jira';
        } else {
          submitBtn.disabled = false;
          submitBtn.title = '';
        }
      }

      modal.classList.add('active');
      modal.removeAttribute('aria-hidden');
      if (commentInput) commentInput.focus();

      return new Promise((resolve) => {
        resolveFn = resolve;
      });
    }
  };
})();

// ── Timer Actions ────────────────────────────────────────────────────

async function handleCadenceTimerStart(jiraKey, refreshUI) {
  const cfg = await getCadenceConfig();
  if (!cfg.token) return;

  try {
    try {
      await startCadenceTimer(cfg.token, jiraKey);
    } catch (err) {
      if (err.code === 'CONFLICT') {
        // Auto-stop current timer without logging, then start the new one
        await stopCadenceTimer(cfg.token);
        await startCadenceTimer(cfg.token, jiraKey);
      } else {
        throw err;
      }
    }
    const result = await refreshAndCacheCadenceTasks();
    refreshUI(result);
  } catch (err) {
    console.warn('Timer start failed:', err.message);
  }
}

async function handleCadenceTimerStop(refreshUI) {
  // Get current timer info for the modal
  const cached = await getCachedCadenceTasks();
  const timer = cached?.activeTimer;
  if (!timer) return;

  const choice = await worklogModal.show(timer);
  if (!choice) return; // cancelled

  const cfg = await getCadenceConfig();
  if (!cfg.token) return;

  try {
    if (choice.action === 'discard') {
      await forgetCadenceTimer(cfg.token);
    } else if (choice.action === 'log') {
      await stopCadenceTimer(cfg.token, choice.comment);
    } else {
      // 'stop' without logging
      await stopCadenceTimer(cfg.token);
    }
    const result = await refreshAndCacheCadenceTasks();
    refreshUI(result);
  } catch (err) {
    console.warn('Timer stop failed:', err.message);
  }
}

async function initCadenceTasks() {
  const section = document.getElementById('cadence-tasks-section');
  const listEl = document.getElementById('cadence-tasks-list');
  const errorEl = document.getElementById('cadence-tasks-error');
  const unconfiguredEl = document.getElementById('cadence-tasks-unconfigured');
  const countEl = document.getElementById('cadence-tasks-count');
  const updatedEl = document.getElementById('cadence-tasks-updated');
  const refreshBtn = document.getElementById('cadence-tasks-refresh');
  const openOptionsBtn = document.getElementById('cadence-open-options');
  const filterEl = document.getElementById('cadence-tasks-filter');

  if (!section) return;

  const configured = await isCadenceConfigured();
  if (!configured) {
    section.hidden = false;
    unconfiguredEl.hidden = false;
    listEl.hidden = true;
    if (openOptionsBtn) {
      openOptionsBtn.addEventListener('click', openOptionsPage);
    }
    return;
  }

  section.hidden = false;
  unconfiguredEl.hidden = true;
  if (filterEl) filterEl.hidden = false;

  // Holds the latest tasks/timer so the filter input can re-render locally
  // without re-fetching.
  let currentTasks = [];
  let currentTimer = null;

  const renderList = () => {
    renderCadenceTasksList(listEl, currentTasks, currentTimer, filterEl?.value || '');
  };

  if (filterEl) {
    filterEl.addEventListener('input', renderList);
  }

  const refreshUI = (result) => {
    currentTasks = result.tasks || [];
    currentTimer = result.activeTimer || null;
    renderList();
    countEl.textContent = `${currentTasks.length} task${currentTasks.length !== 1 ? 's' : ''}`;
    updatedEl.textContent = 'just now';
    errorEl.hidden = true;
  };

  // Wire up timer click handlers (delegated)
  listEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.cadence-timer-btn');
    if (!btn) return;
    const jiraKey = btn.dataset.jiraKey;
    const isStop = btn.classList.contains('active');
    if (isStop) {
      handleCadenceTimerStop(refreshUI);
    } else {
      handleCadenceTimerStart(jiraKey, refreshUI);
    }
  });

  // Show cached data immediately
  const cached = await getCachedCadenceTasks();
  if (cached && cached.tasks) {
    currentTasks = cached.tasks;
    currentTimer = cached.activeTimer || null;
    renderList();
    countEl.textContent = `${cached.tasks.length} task${cached.tasks.length !== 1 ? 's' : ''}`;
    updatedEl.textContent = formatRelativeTime(cached.lastFetched);
  }

  // Skip fetch if cache is fresh
  if (isCadenceCacheFresh(cached)) return;

  // Fetch fresh data
  try {
    const result = await refreshAndCacheCadenceTasks();
    refreshUI(result);
  } catch (err) {
    if (!cached) {
      errorEl.hidden = false;
      errorEl.textContent = err.message || 'Failed to load tasks.';
      listEl.innerHTML = '';
    }
  }

  globalThis.refreshCadencePanel = async () => {
    const cached = await getCachedCadenceTasks();
    if (!cached) return;
    currentTasks = cached.tasks || [];
    currentTimer = cached.activeTimer || null;
    renderList();
    countEl.textContent = `${currentTasks.length} task${currentTasks.length !== 1 ? 's' : ''}`;
    updatedEl.textContent = cached.lastFetched ? formatRelativeTime(cached.lastFetched) : 'just now';
    errorEl.hidden = true;
  };

  // Manual refresh
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      try {
        const result = await refreshAndCacheCadenceTasks();
        refreshUI(result);
      } catch (err) {
        errorEl.hidden = false;
        errorEl.textContent = err.message || 'Failed to refresh.';
      } finally {
        refreshBtn.disabled = false;
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // Close any other existing newtab pages
  if (chrome?.tabs) {
    try {
      const currentTab = await getCurrentTab();
      if (currentTab?.url) {
        const allTabs = await queryTabs({ url: currentTab.url });
        // Close all tabs with the same URL except the current one
        const tabsToClose = allTabs.filter(tab => tab.id !== currentTab.id);
        for (const tab of tabsToClose) {
          await removeTab(tab.id);
        }
      }
    } catch (error) {
      console.warn('Unable to close duplicate newtab pages', error);
    }
  }

  const [dashboardItems, apps] = await Promise.all([getDashboardItems(), getApps()]);
  renderDashboardItems(dashboardItems);
  renderApps(apps);
  void renderBookmarksNav();
  void initCadenceTasks();

  const paletteFrame = document.getElementById('newtab-palette');
  const paletteInput = document.getElementById('newtab-palette-input');
  const postToPalette = (data) => {
    paletteFrame?.contentWindow?.postMessage(data, '*');
  };
  const focusPaletteInput = () => {
    if (!paletteInput) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && active !== paletteInput) return;
    window.focus();
    paletteInput.focus({ preventScroll: true });
  };
  if (paletteInput) {
    focusPaletteInput();

    paletteInput.addEventListener('input', () => {
      postToPalette({ type: 'cadence-palette:query', value: paletteInput.value });
    });
    paletteInput.addEventListener('keydown', (event) => {
      const chord = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      const atEnd = paletteInput.selectionStart === paletteInput.value.length
        && paletteInput.selectionEnd === paletteInput.value.length;
      const forward = chord
        || event.key === 'ArrowDown'
        || event.key === 'ArrowUp'
        || event.key === 'Enter'
        || event.key === 'Tab'
        || event.key === 'Escape'
        || (event.key === 'Delete' && event.shiftKey)
        || (event.key === 'Backspace' && paletteInput.value === '')
        || (event.key === 'ArrowRight' && atEnd)
        || (event.key === 'ArrowLeft' && paletteInput.value === '');
      if (!forward) return;
      event.preventDefault();
      postToPalette({
        type: 'cadence-palette:keydown',
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        caretAtEnd: atEnd
      });
    });
  }
  window.addEventListener('message', (event) => {
    if (event.source !== paletteFrame?.contentWindow) return;
    if (event.data?.type === 'cadence-palette:cadence-changed') {
      globalThis.refreshCadencePanel?.();
    }
    if (event.data?.type === 'cadence-palette:focus-query') {
      focusPaletteInput();
    }
    if (event.data?.type === 'cadence-palette:query-sync' && paletteInput) {
      if (paletteInput.value !== event.data.value) paletteInput.value = event.data.value ?? '';
      if (event.data.placeholder) paletteInput.placeholder = event.data.placeholder;
    }
  });

  const panels = await getPanelSettings();
  const showPanel = (id, on) => {
    const section = document.getElementById(id);
    if (section) section.hidden = !on;
  };
  showPanel('github-tasks-section', panels.githubTasks);
  showPanel('todoist-tasks-section', panels.todoistTasks);
  showPanel('notif-section', panels.githubNotifications || panels.todoistNotifications);
  syncSideRail();
  if (panels.githubTasks) void initGitHubTasks();
  if (panels.todoistTasks) void initTodoistTasks();
  if (panels.githubNotifications || panels.todoistNotifications) void initGlobalNotifications();

  // Refresh all data — clear every cache key and reload
  const refreshAllBtn = document.getElementById('refresh-all');
  if (refreshAllBtn) {
    refreshAllBtn.addEventListener('click', async () => {
      refreshAllBtn.disabled = true;
      try {
        await storageSet({
          cadenceTasksCache: null,
          cadenceFeatures: null,
          githubTasksCache: null,
          githubNotificationsCache: null,
          todoistTasksCache: null,
          todoistNotificationsCache: null
        });
        location.reload();
      } catch (err) {
        console.warn('Refresh all failed:', err);
        refreshAllBtn.disabled = false;
      }
    });
  }

  const appsContainer = document.getElementById('apps-container');
  if (appsContainer) {
    appsContainer.addEventListener('click', (event) => {
      const target = event.target.closest('.app-card');
      if (!target) {
        return;
      }
      const categoryName = target.dataset.category;
      const appIndex = Number(target.dataset.appIndex);

      if (!categoryName || Number.isNaN(appIndex)) {
        return;
      }

      // Find the category and app
      const category = apps.find((cat) => cat.category === categoryName);
      if (!category || appIndex < 0 || appIndex >= category.apps.length) {
        return;
      }
      openApp(category.apps.filter(row=>!!row.url)[appIndex], target);
    });
  }

  const manageButton = document.getElementById('manage-apps');
  if (manageButton) {
    manageButton.addEventListener('click', openOptionsPage);
  }

  const input = document.getElementById('search-query');
  if (input) {
    input.focus();
  }
});

// Command palette: the new tab page can't be scripted by the background
// worker, so it answers the shortcut itself. Only the tab the shortcut was
// pressed in replies; others stay silent so the background can fall back.
let paletteTabId = null;
if (chrome?.tabs && chrome?.runtime?.onMessage) {
  getCurrentTab().then((tab) => {
    paletteTabId = tab?.id ?? null;
  });
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'cadence-palette:show' || message.tabId !== paletteTabId) return;
    globalThis.cadencePalette?.[message.action === 'open' ? 'open' : 'toggle'](paletteTabId);
    sendResponse({ ok: true });
  });
}
