const STORAGE_KEY_DASHBOARD = 'dashboardUrl';
const STORAGE_KEY_DASHBOARD_ITEMS = 'dashboardItems';
const STORAGE_KEY_APPS = 'apps';
const DEFAULT_DASHBOARD_URL = '';
const DEFAULT_DASHBOARD_ITEMS = [];
const DEFAULT_APPS = [{ category: 'Apps', apps: [] }];

const normalizeUrl = (value) => {
  if (!value) {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  if (!/^https?:/i.test(trimmed)) {
    return `http://${trimmed.replace(/^\/*/, '')}`;
  }
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
};

const form = document.getElementById('settings-form');
const statusMessage = document.getElementById('status-message');
const dashboardItemsList = document.getElementById('dashboard-items-list');
const addDashboardItemButton = document.getElementById('add-dashboard-item');
const categoriesList = document.getElementById('categories-list');
const addCategoryButton = document.getElementById('add-category');
const resetButton = document.getElementById('reset');
const dashboardItemTemplate = document.getElementById('dashboard-item-template');
const categoryTemplate = document.getElementById('category-template');
const appTemplate = document.getElementById('app-row-template');
const appBreakTemplate = document.getElementById('app-break-template');

const setStatus = (message, timeout = 1800) => {
  statusMessage.textContent = message;
  if (timeout) {
    setTimeout(() => {
      if (statusMessage.textContent === message) {
        statusMessage.textContent = '';
      }
    }, timeout);
  }
};

// Dashboard Items functions
const createDashboardItemRow = (item = { name: '', url: '' }) => {
  const fragment = dashboardItemTemplate.content.cloneNode(true);
  const row = fragment.querySelector('.dashboard-item-row');
  const nameInput = row.querySelector('.dashboard-item-name');
  const urlInput = row.querySelector('.dashboard-item-url');
  const removeButton = row.querySelector('.remove-app');

  nameInput.value = item.name || '';
  urlInput.value = item.url || '';

  removeButton.addEventListener('click', () => {
    row.remove();
  });

  dashboardItemsList.appendChild(fragment);
};

const renderDashboardItems = (items) => {
  dashboardItemsList.innerHTML = '';
  const itemsToRender = items && items.length ? items : DEFAULT_DASHBOARD_ITEMS;
  itemsToRender.slice(0, 3).forEach((item) => createDashboardItemRow(item));
};

const collectDashboardItems = () => {
  const rows = Array.from(dashboardItemsList.querySelectorAll('.dashboard-item-row'));
  return rows
    .slice(0, 3)
    .map((row) => {
      const name = row.querySelector('.dashboard-item-name').value.trim();
      const urlRaw = row.querySelector('.dashboard-item-url').value;
      const url = normalizeUrl(urlRaw);
      if (!name || !url) {
        return null;
      }
      return { name, url };
    })
    .filter(Boolean);
};

// ── Drag & drop reordering ───────────────────────────────────────────
// Apps can be reordered within a category and moved between categories;
// categories can be reordered amongst themselves. We use native HTML5 DnD
// with a dedicated handle so the text inputs stay fully usable.
let draggedEl = null;
let draggedType = null; // 'app' | 'category'

const getInsertBeforeElement = (container, selector, y, exclude) => {
  const els = Array.from(container.querySelectorAll(selector)).filter(
    (el) => el !== exclude && el.parentElement === container
  );
  for (const el of els) {
    const rect = el.getBoundingClientRect();
    if (y < rect.top + rect.height / 2) {
      return el;
    }
  }
  return null;
};

// Turn `el` into a draggable item whose drag is initiated only from `handle`.
const setupDraggable = (el, type, handle) => {
  if (!handle) return;
  handle.addEventListener('mousedown', () => {
    el.draggable = true;
  });
  const disable = () => {
    el.draggable = false;
  };
  handle.addEventListener('mouseup', disable);
  handle.addEventListener('mouseleave', () => {
    // Keep draggable if a drag is already in progress for this element.
    if (draggedEl !== el) el.draggable = false;
  });

  el.addEventListener('dragstart', (event) => {
    event.stopPropagation(); // don't let an app drag bubble to its category
    draggedEl = el;
    draggedType = type;
    el.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', ''); // Firefox requires data
    }
  });

  el.addEventListener('dragend', (event) => {
    event.stopPropagation();
    el.classList.remove('dragging');
    el.draggable = false;
    draggedEl = null;
    draggedType = null;
  });
};

const initCategoriesDragAndDrop = () => {
  categoriesList.addEventListener('dragover', (event) => {
    if (!draggedEl) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';

    if (draggedType === 'category') {
      const before = getInsertBeforeElement(categoriesList, '.category-section', event.clientY, draggedEl);
      if (before == null) {
        categoriesList.appendChild(draggedEl);
      } else {
        categoriesList.insertBefore(draggedEl, before);
      }
      return;
    }

    if (draggedType === 'app') {
      const section = event.target.closest('.category-section');
      const list = event.target.closest('.category-apps-list') ||
        section?.querySelector('.category-apps-list');
      if (!list) return;
      const before = getInsertBeforeElement(list, '.app-row', event.clientY, draggedEl);
      if (before == null) {
        list.appendChild(draggedEl);
      } else {
        list.insertBefore(draggedEl, before);
      }
    }
  });

  // The live reorder during dragover does the work; drop just needs to be allowed.
  categoriesList.addEventListener('drop', (event) => {
    if (!draggedEl) return;
    event.preventDefault();
  });
};

// Category and Apps functions
const createAppRow = (app, categoryAppsList) => {
  if (app.break === true) {
    const fragment = appBreakTemplate.content.cloneNode(true);
    const row = fragment.querySelector('.app-row');
    const removeButton = row.querySelector('.remove-app');
    removeButton.addEventListener('click', () => {
      row.remove();
    });
    setupDraggable(row, 'app', row.querySelector('.drag-handle'));
    categoryAppsList.appendChild(fragment);
  } else {
    const fragment = appTemplate.content.cloneNode(true);
    const row = fragment.querySelector('.app-row');
    const nameInput = row.querySelector('.app-name');
    const urlInput = row.querySelector('.app-url');
    const removeButton = row.querySelector('.remove-app');

    nameInput.value = app.name || '';
    urlInput.value = app.url || '';

    removeButton.addEventListener('click', () => {
      row.remove();
    });

    setupDraggable(row, 'app', row.querySelector('.drag-handle'));
    categoryAppsList.appendChild(fragment);
  }
};

const createCategorySection = (category = { category: '', apps: [] }) => {
  const fragment = categoryTemplate.content.cloneNode(true);
  const section = fragment.querySelector('.category-section');
  const nameInput = section.querySelector('.category-name');
  const appsList = section.querySelector('.category-apps-list');
  const addAppButton = section.querySelector('.category-add-app');
  const addBreakButton = section.querySelector('.category-add-break');
  const removeButton = section.querySelector('.remove-category');
  const dragHandle = section.querySelector('.category-drag-handle');

  nameInput.value = category.category || '';

  setupDraggable(section, 'category', dragHandle);

  if (category.apps && category.apps.length) {
    category.apps.forEach((app) => createAppRow(app, appsList));
  }

  addAppButton.addEventListener('click', () => {
    createAppRow({ name: '', url: '' }, appsList);
  });

  addBreakButton.addEventListener('click', () => {
    createAppRow({ break: true }, appsList);
  });

  removeButton.addEventListener('click', () => {
    section.remove();
  });

  categoriesList.appendChild(fragment);
};

const renderCategories = (categories) => {
  categoriesList.innerHTML = '';
  const categoriesToRender = categories && categories.length ? categories : DEFAULT_APPS;
  categoriesToRender.forEach((category) => createCategorySection(category));
};

const collectCategories = () => {
  const sections = Array.from(categoriesList.querySelectorAll('.category-section'));
  return sections
    .map((section) => {
      const categoryName = section.querySelector('.category-name').value.trim();
      const appRows = Array.from(section.querySelectorAll('.app-row'));

      const apps = appRows
        .map((row) => {
          if (row.classList.contains('has-break')) {
            return { break: true };
          }
          const name = row.querySelector('.app-name').value.trim();
          const urlRaw = row.querySelector('.app-url').value;
          const url = normalizeUrl(urlRaw);
          if (!name || !url) {
            return null;
          }
          return { name, url };
        })
        .filter((app) => app !== null);

      if (!categoryName && apps.length === 0) {
        return null;
      }

      return {
        category: categoryName || 'Apps',
        apps: apps
      };
    })
    .filter(Boolean);
};

const loadSettings = () => {
  if (!chrome?.storage?.local) {
    renderDashboardItems(DEFAULT_DASHBOARD_ITEMS);
    renderCategories(DEFAULT_APPS);
    return;
  }

  chrome.storage.local.get(
    {
      [STORAGE_KEY_DASHBOARD_ITEMS]: DEFAULT_DASHBOARD_ITEMS,
      [STORAGE_KEY_APPS]: DEFAULT_APPS
    },
    (result) => {
      const dashboardItems = Array.isArray(result[STORAGE_KEY_DASHBOARD_ITEMS])
        ? result[STORAGE_KEY_DASHBOARD_ITEMS]
        : DEFAULT_DASHBOARD_ITEMS;

      let apps = result[STORAGE_KEY_APPS];

      // Handle legacy format (flat array) - convert to categorized format
      if (Array.isArray(apps) && apps.length > 0 && !apps[0].category) {
        apps = [{
          category: 'Apps',
          apps: apps
        }];
      }

      // Ensure we have an array of categories
      if (!Array.isArray(apps)) {
        apps = DEFAULT_APPS;
      }

      renderDashboardItems(dashboardItems);
      renderCategories(apps);
    }
  );
};

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const dashboardItems = collectDashboardItems();
  const categories = collectCategories();

  if (!chrome?.storage?.local) {
    setStatus('Chrome storage API not available', 2500);
    return;
  }

  chrome.storage.local.set(
    {
      [STORAGE_KEY_DASHBOARD_ITEMS]: dashboardItems.length ? dashboardItems : DEFAULT_DASHBOARD_ITEMS,
      [STORAGE_KEY_APPS]: categories.length ? categories : DEFAULT_APPS
    },
    () => {
      renderDashboardItems(dashboardItems.length ? dashboardItems : DEFAULT_DASHBOARD_ITEMS);
      renderCategories(categories.length ? categories : DEFAULT_APPS);
      setStatus('Settings saved');
    }
  );
});

addDashboardItemButton.addEventListener('click', () => {
  const currentCount = dashboardItemsList.querySelectorAll('.dashboard-item-row').length;
  if (currentCount < 3) {
    createDashboardItemRow();
  } else {
    setStatus('Maximum 3 dashboard items allowed', 1200);
  }
});

addCategoryButton.addEventListener('click', () => {
  createCategorySection();
});

resetButton.addEventListener('click', () => {
  if (!chrome?.storage?.local) {
    renderDashboardItems(DEFAULT_DASHBOARD_ITEMS);
    renderCategories(DEFAULT_APPS);
    setStatus('Reset to defaults (storage not available)', 2500);
    return;
  }

  chrome.storage.local.set(
    {
      [STORAGE_KEY_DASHBOARD_ITEMS]: DEFAULT_DASHBOARD_ITEMS,
      [STORAGE_KEY_APPS]: DEFAULT_APPS
    },
    () => {
      renderDashboardItems(DEFAULT_DASHBOARD_ITEMS);
      renderCategories(DEFAULT_APPS);
      setStatus('Reset to defaults');
    }
  );
});

// Import/Export functionality
const downloadButton = document.getElementById('download-settings');
const uploadButton = document.getElementById('upload-settings');
const fileInput = document.getElementById('file-input');

const downloadSettings = () => {
  if (!chrome?.storage?.local) {
    setStatus('Chrome storage API not available', 2500);
    return;
  }

  chrome.storage.local.get(
    {
      [STORAGE_KEY_DASHBOARD_ITEMS]: DEFAULT_DASHBOARD_ITEMS,
      [STORAGE_KEY_APPS]: DEFAULT_APPS
    },
    (result) => {
      const settings = {
        version: '1.0',
        timestamp: new Date().toISOString(),
        dashboardItems: result[STORAGE_KEY_DASHBOARD_ITEMS] || DEFAULT_DASHBOARD_ITEMS,
        apps: result[STORAGE_KEY_APPS] || DEFAULT_APPS
      };

      const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `developer-extension-settings-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      setStatus('Settings downloaded successfully');
    }
  );
};

const uploadSettings = (file) => {
  if (!file) {
    setStatus('No file selected', 1500);
    return;
  }

  if (file.type !== 'application/json' && !file.name.endsWith('.json')) {
    setStatus('Please select a JSON file', 2000);
    return;
  }

  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const settings = JSON.parse(event.target.result);
      
      // Validate settings format
      if (!settings || typeof settings !== 'object') {
        throw new Error('Invalid settings format');
      }

      const dashboardItems = Array.isArray(settings.dashboardItems) 
        ? settings.dashboardItems.slice(0, 3).filter(item => item.name && item.url)
        : DEFAULT_DASHBOARD_ITEMS;

      let apps = settings.apps;
      // Handle legacy format (flat array) - convert to categorized format
      if (Array.isArray(apps) && apps.length > 0 && !apps[0].category) {
        apps = [{
          category: 'Apps',
          apps: apps
        }];
      }
      if (!Array.isArray(apps)) {
        apps = DEFAULT_APPS;
      }

      if (!chrome?.storage?.local) {
        setStatus('Chrome storage API not available', 2500);
        return;
      }

      chrome.storage.local.set(
        {
          [STORAGE_KEY_DASHBOARD_ITEMS]: dashboardItems,
          [STORAGE_KEY_APPS]: apps
        },
        () => {
          renderDashboardItems(dashboardItems);
          renderCategories(apps);
          setStatus('Settings imported successfully');
        }
      );

    } catch (error) {
      console.error('Error parsing JSON file:', error);
      setStatus('Invalid JSON file format', 2500);
    }
  };

  reader.onerror = () => {
    setStatus('Error reading file', 2000);
  };

  reader.readAsText(file);
};

downloadButton.addEventListener('click', downloadSettings);

uploadButton.addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', (event) => {
  const file = event.target.files[0];
  if (file) {
    uploadSettings(file);
  }
  // Reset file input so the same file can be selected again if needed
  event.target.value = '';
});

// ── GitHub Integration ───────────────────────────────────────────────

const githubTokenInput = document.getElementById('github-token');
const githubUsernameInput = document.getElementById('github-username');
const githubOrgInput = document.getElementById('github-org');
const githubProjectsList = document.getElementById('github-projects-list');
const githubFetchButton = document.getElementById('github-fetch-projects');
const githubStatusEl = document.getElementById('github-status');
const githubTasksEnabledInput = document.getElementById('github-tasks-enabled');
const githubNotificationsEnabledInput = document.getElementById('github-notifications-enabled');

let loadedProjects = []; // fetched from API
let selectedProjectIds = new Set(); // user's selections

const showGitHubStatus = (message, type = 'error') => {
  githubStatusEl.textContent = message;
  githubStatusEl.className = `github-status-msg ${type}`;
  githubStatusEl.hidden = false;
  if (type === 'success') {
    setTimeout(() => { githubStatusEl.hidden = true; }, 3000);
  }
};

const hideGitHubStatus = () => {
  githubStatusEl.hidden = true;
};

const renderProjectCheckboxes = (projects, selected) => {
  githubProjectsList.innerHTML = '';
  if (!projects || projects.length === 0) {
    githubProjectsList.innerHTML = '<p class="hint">No open projects found in this organization.</p>';
    return;
  }
  projects.forEach((project) => {
    const label = document.createElement('label');
    label.className = 'github-project-item';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = project.id;
    checkbox.checked = selected.has(project.id);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        selectedProjectIds.add(project.id);
      } else {
        selectedProjectIds.delete(project.id);
      }
    });
    const span = document.createElement('span');
    span.textContent = project.title;
    label.appendChild(checkbox);
    label.appendChild(span);
    githubProjectsList.appendChild(label);
  });
};

const loadGitHubSettings = () => {
  if (!chrome?.storage?.local) return;
  chrome.storage.local.get(
    {
      [STORAGE_GITHUB_TOKEN]: '',
      [STORAGE_GITHUB_USERNAME]: '',
      [STORAGE_GITHUB_ORG]: '',
      [STORAGE_GITHUB_PROJECTS]: []
    },
    (result) => {
      githubTokenInput.value = result[STORAGE_GITHUB_TOKEN] || '';
      githubUsernameInput.value = result[STORAGE_GITHUB_USERNAME] || '';
      githubOrgInput.value = result[STORAGE_GITHUB_ORG] || '';
      const saved = result[STORAGE_GITHUB_PROJECTS] || [];
      selectedProjectIds = new Set(saved.map((p) => p.id));
      if (saved.length > 0) {
        // Show previously saved projects as checkboxes
        loadedProjects = saved;
        renderProjectCheckboxes(saved, selectedProjectIds);
      }
    }
  );
};

githubFetchButton.addEventListener('click', async () => {
  const token = githubTokenInput.value.trim();
  const org = githubOrgInput.value.trim();
  if (!token) {
    showGitHubStatus('Please enter your Personal Access Token first.');
    return;
  }
  if (!org) {
    showGitHubStatus('Please enter the organization name first.');
    return;
  }
  hideGitHubStatus();
  githubFetchButton.disabled = true;
  githubFetchButton.textContent = 'Fetching…';
  try {
    const projects = await fetchOrgProjects(token, org);
    loadedProjects = projects;
    renderProjectCheckboxes(projects, selectedProjectIds);
    showGitHubStatus(`Found ${projects.length} open project(s).`, 'success');
  } catch (err) {
    showGitHubStatus(err.message || 'Failed to fetch projects.');
    githubProjectsList.innerHTML = '<p class="hint">Could not load projects. Check your token and org name.</p>';
  } finally {
    githubFetchButton.disabled = false;
    githubFetchButton.textContent = 'Fetch Projects';
  }
});

const collectGitHubSettings = () => {
  const token = githubTokenInput.value.trim();
  const username = githubUsernameInput.value.trim();
  const org = githubOrgInput.value.trim();
  const projects = loadedProjects
    .filter((p) => selectedProjectIds.has(p.id))
    .map((p) => ({ id: p.id, title: p.title }));
  return { token, username, org, projects };
};

// Patch the form submit to also save GitHub settings
const originalSubmitHandler = form.onsubmit;
form.addEventListener('submit', async () => {
  // The existing submit handler already calls event.preventDefault().
  // Wait for the checkboxes to reflect saved settings so a fast Save click
  // cannot persist the unchecked HTML default over the Cadence fallback.
  const gh = collectGitHubSettings();
  const settingsReady = await applyPanelSettings();
  if (chrome?.storage?.local) {
    const payload = {
      [STORAGE_GITHUB_TOKEN]: gh.token,
      [STORAGE_GITHUB_USERNAME]: gh.username,
      [STORAGE_GITHUB_ORG]: gh.org,
      [STORAGE_GITHUB_PROJECTS]: gh.projects
    };
    if (settingsReady) {
      payload[STORAGE_GITHUB_TASKS_ENABLED] = githubTasksEnabledInput.checked;
      payload[STORAGE_GITHUB_NOTIFS_ENABLED] = githubNotificationsEnabledInput.checked;
    }
    chrome.storage.local.set(payload);
  }
});

// Patch download to exclude token
const originalDownloadSettings = downloadSettings;
const patchedDownloadSettings = () => {
  if (!chrome?.storage?.local) {
    setStatus('Chrome storage API not available', 2500);
    return;
  }
  chrome.storage.local.get(
    {
      [STORAGE_KEY_DASHBOARD_ITEMS]: DEFAULT_DASHBOARD_ITEMS,
      [STORAGE_KEY_APPS]: DEFAULT_APPS,
      [STORAGE_GITHUB_USERNAME]: '',
      [STORAGE_GITHUB_ORG]: '',
      [STORAGE_GITHUB_PROJECTS]: [],
      [STORAGE_GITHUB_TASKS_ENABLED]: null,
      [STORAGE_GITHUB_NOTIFS_ENABLED]: null,
      [STORAGE_TODOIST_TASKS_ENABLED]: null,
      [STORAGE_TODOIST_NOTIFS_ENABLED]: null,
      [STORAGE_TODOIST_PROJECTS]: [],
      [STORAGE_TODOIST_FILTERS]: []
    },
    (result) => {
      const settings = {
        version: '1.0',
        timestamp: new Date().toISOString(),
        dashboardItems: result[STORAGE_KEY_DASHBOARD_ITEMS] || DEFAULT_DASHBOARD_ITEMS,
        apps: result[STORAGE_KEY_APPS] || DEFAULT_APPS,
        githubUsername: result[STORAGE_GITHUB_USERNAME] || '',
        githubOrg: result[STORAGE_GITHUB_ORG] || '',
        githubSelectedProjects: result[STORAGE_GITHUB_PROJECTS] || [],
        githubTasksEnabled: result[STORAGE_GITHUB_TASKS_ENABLED],
        githubNotificationsEnabled: result[STORAGE_GITHUB_NOTIFS_ENABLED],
        todoistTasksEnabled: result[STORAGE_TODOIST_TASKS_ENABLED],
        todoistNotificationsEnabled: result[STORAGE_TODOIST_NOTIFS_ENABLED],
        todoistSelectedProjects: result[STORAGE_TODOIST_PROJECTS] || [],
        todoistSelectedFilters: result[STORAGE_TODOIST_FILTERS] || []
        // Tokens intentionally excluded for security
      };
      const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `developer-extension-settings-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatus('Settings downloaded successfully');
    }
  );
};
downloadButton.removeEventListener('click', downloadSettings);
downloadButton.addEventListener('click', patchedDownloadSettings);

// ── Todoist Integration ─────────────────────────────────────────────

const todoistTokenInput = document.getElementById('todoist-token');
const todoistTasksEnabledInput = document.getElementById('todoist-tasks-enabled');
const todoistNotificationsEnabledInput = document.getElementById('todoist-notifications-enabled');
const todoistProjectsList = document.getElementById('todoist-projects-list');
const todoistFiltersList = document.getElementById('todoist-filters-list');
const todoistFetchButton = document.getElementById('todoist-fetch');
const todoistTestButton = document.getElementById('todoist-test-connection');
const todoistStatusEl = document.getElementById('todoist-status');

let loadedTodoistProjects = [];
let loadedTodoistFilters = [];
let selectedTodoistProjectIds = new Set();
let selectedTodoistFilterIds = new Set();

const showTodoistStatus = (message, type = 'error') => {
  todoistStatusEl.textContent = message;
  todoistStatusEl.className = `github-status-msg ${type}`;
  todoistStatusEl.hidden = false;
  if (type === 'success') {
    setTimeout(() => {
      todoistStatusEl.hidden = true;
    }, 3000);
  }
};

const renderChoiceList = (container, items, selected, emptyText, onChange) => {
  container.innerHTML = '';
  if (!items || items.length === 0) {
    container.innerHTML = `<p class="hint">${emptyText}</p>`;
    return;
  }
  items.forEach((item) => {
    const label = document.createElement('label');
    label.className = 'github-project-item';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = item.id;
    checkbox.checked = selected.has(item.id);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(item.id);
      else selected.delete(item.id);
      if (onChange) onChange();
    });
    const span = document.createElement('span');
    span.textContent = item.query ? `${item.name} — ${item.query}` : item.name;
    label.appendChild(checkbox);
    label.appendChild(span);
    container.appendChild(label);
  });
};

const loadTodoistSettings = () => {
  if (!chrome?.storage?.local) return;
  chrome.storage.local.get(
    {
      [STORAGE_TODOIST_TOKEN]: '',
      [STORAGE_TODOIST_PROJECTS]: [],
      [STORAGE_TODOIST_FILTERS]: []
    },
    (result) => {
      todoistTokenInput.value = result[STORAGE_TODOIST_TOKEN] || '';
      const projects = result[STORAGE_TODOIST_PROJECTS] || [];
      const filters = result[STORAGE_TODOIST_FILTERS] || [];
      selectedTodoistProjectIds = new Set(projects.map((project) => project.id));
      selectedTodoistFilterIds = new Set(filters.map((filter) => filter.id));
      if (projects.length) {
        loadedTodoistProjects = projects;
        renderChoiceList(todoistProjectsList, projects, selectedTodoistProjectIds, 'No projects found.');
      }
      if (filters.length) {
        loadedTodoistFilters = filters;
        renderChoiceList(todoistFiltersList, filters, selectedTodoistFilterIds, 'No saved filters found.');
      }
    }
  );
};

todoistFetchButton.addEventListener('click', async () => {
  const token = todoistTokenInput.value.trim();
  if (!token) {
    showTodoistStatus('Please enter your API token first.');
    return;
  }
  todoistFetchButton.disabled = true;
  todoistFetchButton.textContent = 'Fetching…';
  try {
    const [projects, filters] = await Promise.all([fetchTodoistProjects(token), fetchTodoistFilters(token)]);
    loadedTodoistProjects = projects;
    loadedTodoistFilters = filters;
    renderChoiceList(todoistProjectsList, projects, selectedTodoistProjectIds, 'No active projects found.');
    renderChoiceList(todoistFiltersList, filters, selectedTodoistFilterIds, 'No saved filters found.');
    showTodoistStatus(`Found ${projects.length} project(s) and ${filters.length} filter(s).`, 'success');
  } catch (err) {
    showTodoistStatus(err.message || 'Failed to fetch Todoist.');
  } finally {
    todoistFetchButton.disabled = false;
    todoistFetchButton.textContent = 'Fetch projects & filters';
  }
});

todoistTestButton.addEventListener('click', async () => {
  const token = todoistTokenInput.value.trim();
  if (!token) {
    showTodoistStatus('Please enter your API token.');
    return;
  }
  todoistTestButton.disabled = true;
  todoistTestButton.textContent = 'Testing…';
  try {
    const projects = await fetchTodoistProjects(token);
    showTodoistStatus(`Connected. Found ${projects.length} project(s).`, 'success');
  } catch (err) {
    showTodoistStatus(err.message || 'Connection failed.');
  } finally {
    todoistTestButton.disabled = false;
    todoistTestButton.textContent = 'Test connection';
  }
});

let panelSettingsApplied = null;
function applyPanelSettings() {
  if (!panelSettingsApplied) {
    panelSettingsApplied = getPanelSettings()
      .then((settings) => {
        githubTasksEnabledInput.checked = settings.githubTasks;
        githubNotificationsEnabledInput.checked = settings.githubNotifications;
        todoistTasksEnabledInput.checked = settings.todoistTasks;
        todoistNotificationsEnabledInput.checked = settings.todoistNotifications;
        return true;
      })
      .catch((err) => {
        console.warn('Could not load panel settings', err);
        return false;
      });
  }
  return panelSettingsApplied;
}

form.addEventListener('submit', async () => {
  const projects = loadedTodoistProjects
    .filter((project) => selectedTodoistProjectIds.has(project.id))
    .map((project) => ({ id: project.id, name: project.name }));
  const filters = loadedTodoistFilters
    .filter((filter) => selectedTodoistFilterIds.has(filter.id))
    .map((filter) => ({ id: filter.id, name: filter.name, query: filter.query }));
  const settingsReady = await applyPanelSettings();
  if (chrome?.storage?.local) {
    const payload = {
      [STORAGE_TODOIST_TOKEN]: todoistTokenInput.value.trim(),
      [STORAGE_TODOIST_PROJECTS]: projects,
      [STORAGE_TODOIST_FILTERS]: filters
    };
    if (settingsReady) {
      payload[STORAGE_TODOIST_TASKS_ENABLED] = todoistTasksEnabledInput.checked;
      payload[STORAGE_TODOIST_NOTIFS_ENABLED] = todoistNotificationsEnabledInput.checked;
    }
    chrome.storage.local.set(payload);
  }
});

// ── Cadence Integration ─────────────────────────────────────────────

const cadenceTokenInput = document.getElementById('cadence-token');
const cadenceTestButton = document.getElementById('cadence-test-connection');
const cadenceStatusEl = document.getElementById('cadence-status');

const showCadenceStatus = (message, type = 'error') => {
  cadenceStatusEl.textContent = message;
  cadenceStatusEl.className = `github-status-msg ${type}`;
  cadenceStatusEl.hidden = false;
  if (type === 'success') {
    setTimeout(() => { cadenceStatusEl.hidden = true; }, 3000);
  }
};

const hideCadenceStatus = () => {
  cadenceStatusEl.hidden = true;
};

const loadCadenceSettings = () => {
  if (!chrome?.storage?.local) return;
  chrome.storage.local.get(
    { [STORAGE_CADENCE_TOKEN]: '' },
    (result) => {
      cadenceTokenInput.value = result[STORAGE_CADENCE_TOKEN] || '';
    }
  );
};

cadenceTestButton.addEventListener('click', async () => {
  const token = cadenceTokenInput.value.trim();
  if (!token) {
    showCadenceStatus('Please enter your Bearer Token.');
    return;
  }
  hideCadenceStatus();
  cadenceTestButton.disabled = true;
  cadenceTestButton.textContent = 'Testing\u2026';
  try {
    const res = await fetch(`${CADENCE_BASE_URL}/tasks`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      }
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`API returned ${res.status}${text ? ': ' + text : ''}`);
    }
    const data = await res.json();
    const count = Array.isArray(data.data) ? data.data.length : 0;
    showCadenceStatus(`Connected! Found ${count} task(s).`, 'success');
  } catch (err) {
    showCadenceStatus(err.message || 'Connection failed.');
  } finally {
    cadenceTestButton.disabled = false;
    cadenceTestButton.textContent = 'Test Connection';
  }
});

// Save Cadence settings on form submit
form.addEventListener('submit', () => {
  const token = cadenceTokenInput.value.trim();
  if (chrome?.storage?.local) {
    chrome.storage.local.set({
      [STORAGE_CADENCE_TOKEN]: token
    });
  }
});

initCategoriesDragAndDrop();
loadSettings();
loadGitHubSettings();
loadTodoistSettings();
loadCadenceSettings();
applyPanelSettings();
