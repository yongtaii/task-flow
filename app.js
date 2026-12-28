const storageKey = "task-flow.tasks.v1";
const emptyMessages = {
  all: "이 카테고리에 할 일이 없어요.",
  active: "진행 중인 할 일이 없어요.",
  done: "완료한 할 일이 없어요.",
};
const form = document.querySelector("#add-form");
const input = document.querySelector("#task-input");
const categoryToggle = document.querySelector("#category-toggle");
const categoryDialog = document.querySelector("#category-dialog");
const categoryForm = document.querySelector("#category-form");
const categoryInput = document.querySelector("#category-input");
const categoryCancel = document.querySelector("#category-cancel");
const moveDialog = document.querySelector("#move-dialog");
const moveTaskName = document.querySelector("#move-task-name");
const moveOptions = document.querySelector("#move-options");
const moveCancel = document.querySelector("#move-cancel");
const groups = document.querySelector("#category-groups");
const pageTitle = document.querySelector("#page-title");
const remaining = document.querySelector("#remaining");
const storageWarning = document.querySelector("#storage-warning");
const announcement = document.querySelector("#announcement");
const workspace = document.querySelector("#workspace");
const taskPanel = document.querySelector("#task-panel");
const emptyLists = document.querySelector("#empty-lists");
const emptyListAdd = document.querySelector("#empty-list-add");
const authPanel = document.querySelector("#auth-panel");
const authTitle = document.querySelector("#auth-title");
const authMessage = document.querySelector("#auth-message");
const authRetry = document.querySelector("#auth-retry");
const authForm = document.querySelector("#auth-form");
const authSubmit = document.querySelector("#auth-submit");
const setupField = document.querySelector("#setup-field");
const setupCode = document.querySelector("#setup-code");
const accountPassword = document.querySelector("#account-password");
const signOut = document.querySelector("#sign-out");
const importNote = document.querySelector("#import-note");
const importButton = document.querySelector("#import-legacy");
const navigation = document.querySelector("#task-navigation");
const editableListContainer = document.querySelector("#editable-lists");
const listToggle = document.querySelector("#list-toggle");
const listDialog = document.querySelector("#list-dialog");
const listForm = document.querySelector("#list-form");
const listNameInput = document.querySelector("#list-name");
const listCancel = document.querySelector("#list-cancel");
const listMenu = document.querySelector("#list-menu");
const listMenuTrigger = listMenu.querySelector("summary");
const listDelete = document.querySelector("#list-delete");
const listDeleteDialog = document.querySelector("#list-delete-dialog");
const listDeleteDetail = document.querySelector("#list-delete-detail");
const filters = [...document.querySelectorAll("[data-filter]")];
const today = document.querySelector("#today");

let currentView = "";
let currentFilter = "all";
let lists = [];
let tasks = [];
let categories = [];
let mutating = false;
let authGeneration = 0;
let stateGeneration = 0;
let lastState = "";
let legacyData;
const collapsedGroups = new Set();
let listPendingDeletion;

function listName(id) {
  return lists.find((list) => list.id === id)?.name;
}

function updateDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  today.dateTime = `${year}-${month}-${day}`;
  today.textContent = new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(now);
}

function showStorageWarning(message) {
  storageWarning.textContent = message;
  storageWarning.hidden = !message;
}

function readLegacy() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const data = Array.isArray(saved) ? { tasks: saved } : saved;
    return data && [data.tasks, data.categories, data.lists].some((items) => Array.isArray(items) && items.length)
      ? data : null;
  } catch {
    return null;
  }
}

async function request(path, data) {
  const options = { cache: "no-store" };
  if (data !== undefined) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(data);
  }
  const response = await fetch(`api/${path}`, options);
  const payload = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(payload.error), { status: response.status });
  }
  return payload;
}

function setData(state) {
  lastState = JSON.stringify(state);
  if (JSON.stringify(lists) !== JSON.stringify(state.lists)) {
    lists = state.lists;
    renderEditableLists();
  }
  tasks = state.tasks;
  categories = state.categories;
}

function renderState(preferred = currentView) {
  const view = listName(preferred) ? preferred : (lists[0]?.id ?? "");
  if (view === currentView) render();
  else setView(view);
}

function showActionError(message) {
  const modal = document.querySelector("dialog[open]");
  if (!modal) {
    showStorageWarning(message);
    return;
  }
  let error = modal.querySelector(".dialog-error");
  if (!error) {
    error = document.createElement("p");
    error.className = "dialog-error";
    error.setAttribute("role", "status");
    modal.querySelector(".dialog-actions").before(error);
  }
  error.textContent = message;
}

async function mutate(data, onSuccess = renderState) {
  if (mutating) return false;
  mutating = true;
  stateGeneration++;
  workspace.setAttribute("aria-busy", "true");
  try {
    setData(await request("actions", data));
    showStorageWarning("");
    onSuccess();
    return true;
  } catch (error) {
    if (error.status === 401) {
      showAuth({ configured: true }, "다시 로그인해 주세요.");
    } else {
      showActionError(error.status ? error.message : "저장 여부를 확인할 수 없어요. 연결을 확인해 주세요.");
    }
    return false;
  } finally {
    mutating = false;
    workspace.removeAttribute("aria-busy");
  }
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function renderEditableLists() {
  editableListContainer.replaceChildren(...lists.map((list) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.view = list.id;
    const icon = document.createElement("span");
    icon.className = "nav-icon";
    icon.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "list-name";
    name.textContent = list.name;
    const count = document.createElement("span");
    count.className = "view-count";
    count.setAttribute("aria-hidden", "true");
    button.append(icon, name, count);
    return button;
  }));
}

function setView(view) {
  currentView = view;
  currentFilter = "all";
  listMenu.open = false;
  render();
  const tabs = navigation.querySelector(".view-tabs");
  if (view && tabs.scrollWidth > tabs.clientWidth) {
    const bounds = tabs.getBoundingClientRect();
    const active = tabs.querySelector('[aria-current="true"]').getBoundingClientRect();
    if (active.left < bounds.left) tabs.scrollLeft += active.left - bounds.left - 4;
    else if (active.right > bounds.right) tabs.scrollLeft += active.right - bounds.right + 4;
  }
}

async function deleteList(list) {
  const deleted = await mutate({ action: "deleteList", id: list.id }, () => {
    renderState();
    (navigation.querySelector('[aria-current="true"]') ?? emptyListAdd).focus();
    announcement.textContent = `${list.name} 목록과 그 안의 할 일을 삭제했어요.`;
  });
  if (!deleted && !workspace.hidden) listMenuTrigger.focus();
}

function matchesStatus(task) {
  return currentFilter === "all" || task.done === (currentFilter === "done");
}

function renderAfterTaskChange(row, control) {
  if (!row.isConnected) {
    renderState();
    return;
  }
  const id = row.dataset.id;
  const group = row.closest("details");
  const groupId = group.dataset.group;
  const index = [...group.querySelectorAll(".task")].indexOf(row);
  render();
  const updatedRow = [...groups.querySelectorAll(".task")].find((item) =>
    item.dataset.id === id && item.closest("details").open
  );
  const originalGroup = [...groups.children].find((item) => item.dataset.group === groupId);
  const groupRows = originalGroup?.querySelectorAll(".task");
  const nearbyRow = groupRows?.[index] ?? groupRows?.[groupRows.length - 1];
  const nextControl = (updatedRow ?? nearbyRow)?.querySelector(control)
    ?? originalGroup?.querySelector("summary") ?? input;
  nextControl.focus();
}

function moveTask(task, row, categoryId) {
  return mutate({ action: "moveTask", id: task.id, categoryId }, () => {
    if (moveDialog.open) moveDialog.close();
    collapsedGroups.delete(`${task.scope}:${categoryId}`);
    renderAfterTaskChange(row, ".move-handle");
    const name = categories.find((category) => category.id === categoryId)?.name ?? "미분류 할 일";
    announcement.textContent = `${task.title}: ${name}(으)로 이동했어요.`;
  });
}

function openMoveDialog(task, row) {
  moveDialog.querySelector(".dialog-error")?.remove();
  moveTaskName.textContent = task.title;
  const options = [{ id: "", name: "미분류 할 일" }, ...categories.filter((category) => category.scope === task.scope)];
  moveOptions.replaceChildren(...options.map((category) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = category.name;
    if (category.id === task.categoryId) {
      button.setAttribute("aria-current", "true");
      button.disabled = true;
    } else {
      button.addEventListener("click", () => moveTask(task, row, category.id));
    }
    return button;
  }));
  moveDialog.showModal();
}

function createMoveHandle(task, row) {
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "move-handle";
  handle.title = "끌어서 이동하거나 눌러서 카테고리 선택";
  handle.setAttribute("aria-label", `${task.title} 카테고리 이동`);
  handle.setAttribute("aria-haspopup", "dialog");
  handle.setAttribute("aria-controls", "move-dialog");
  const wasDragged = enableDrag(handle, task, row);
  handle.addEventListener("click", (event) => {
    if (event.detail && wasDragged()) return;
    openMoveDialog(task, row);
  });
  return handle;
}

function enableDrag(handle, task, row) {
  let pointer;
  let dragged = false;
  let preview;
  let target;
  let frame;
  let listeners;

  function getTarget() {
    const group = document.elementFromPoint(pointer.x, pointer.y)?.closest(".category-group");
    if (!group || group.dataset.categoryId === task.categoryId) return null;
    return !group.dataset.scope || group.dataset.scope === task.scope ? group : null;
  }

  function updateTarget() {
    const nextTarget = getTarget();
    if (target === nextTarget) return;
    target?.classList.remove("drop-target");
    nextTarget?.classList.add("drop-target");
    target = nextTarget;
  }

  function scrollAtEdge() {
    if (!row.isConnected) {
      finish({ pointerId: pointer.id });
      return;
    }
    const edge = Math.min(72, window.innerHeight / 4);
    const y = pointer.y;
    const offset = y < edge ? y - edge : Math.max(0, y - window.innerHeight + edge);
    if (offset) {
      window.scrollBy(0, Math.sign(offset) * Math.min(18, Math.ceil(Math.abs(offset) / 5)));
      updateTarget();
    }
    frame = requestAnimationFrame(scrollAtEdge);
  }

  function finish(event, drop = false) {
    if (event.pointerId !== pointer?.id) return;
    if (drop && dragged) {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      updateTarget();
    }
    const destination = drop ? target : null;
    listeners.abort();
    pointer = null;
    cancelAnimationFrame(frame);
    target?.classList.remove("drop-target");
    target = null;
    preview?.remove();
    preview = null;
    row.classList.remove("dragging");
    if (destination) moveTask(task, row, destination.dataset.categoryId);
  }

  function move(event) {
    if (event.pointerId !== pointer?.id) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!dragged && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) < 6) return;
    if (!dragged) {
      dragged = true;
      row.classList.add("dragging");
      preview = document.createElement("span");
      preview.className = "drag-preview";
      preview.textContent = task.title;
      preview.setAttribute("aria-hidden", "true");
      document.body.append(preview);
      frame = requestAnimationFrame(scrollAtEdge);
    }
    preview.style.left = `${Math.max(4, Math.min(pointer.x + 12, window.innerWidth - preview.offsetWidth - 4))}px`;
    preview.style.top = `${Math.max(4, pointer.y - preview.offsetHeight - 12)}px`;
    updateTarget();
  }

  handle.addEventListener("pointerdown", (event) => {
    if (pointer || !event.isPrimary || event.button !== 0) return;
    dragged = false;
    const { clientX: x, clientY: y, pointerId: id } = event;
    pointer = { id, x, y, startX: x, startY: y };
    listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", (event) => finish(event, true), options);
    window.addEventListener("pointercancel", (event) => finish(event), options);
    window.addEventListener("blur", () => finish({ pointerId: id }), options);
  });
  handle.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pointer) {
      finish({ pointerId: pointer.id });
    }
  });
  return () => dragged;
}

function createTaskRow(task) {
  const row = document.createElement("li");
  row.className = "task";
  row.dataset.id = task.id;

  const label = document.createElement("label");
  label.className = "task-label";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = task.done;
  checkbox.addEventListener("change", async () => {
    checkbox.disabled = true;
    const saved = await mutate({ action: "setDone", id: task.id, done: checkbox.checked },
      () => renderAfterTaskChange(row, 'input[type="checkbox"]'));
    if (!saved) checkbox.checked = task.done;
    checkbox.disabled = false;
  });

  const title = document.createElement("span");
  title.className = "task-title";
  title.textContent = task.title;
  const text = document.createElement("span");
  text.className = "task-text";
  text.append(title);

  label.append(checkbox, text);
  row.append(label);

  if (categories.some((category) => category.scope === task.scope)) {
    row.append(createMoveHandle(task, row));
  }

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "text-button delete-button";
  remove.textContent = "삭제";
  remove.setAttribute("aria-label", `${task.title} 삭제`);
  remove.addEventListener("click", () => {
    mutate({ action: "deleteTask", id: task.id }, () => renderAfterTaskChange(row, ".delete-button"));
  });
  row.append(remove);
  return row;
}

function createGroup(category, groupTasks) {
  const key = `${currentView}:${category?.id ?? ""}`;
  const group = document.createElement("details");
  group.className = "category-group";
  group.dataset.group = key;
  group.dataset.categoryId = category?.id ?? "";
  group.dataset.scope = category?.scope ?? "";
  group.open = !collapsedGroups.has(key);
  group.addEventListener("toggle", () => {
    if (!group.isConnected) return;
    if (group.open) collapsedGroups.delete(key);
    else collapsedGroups.add(key);
  });

  const summary = document.createElement("summary");
  const name = document.createElement("span");
  name.className = "group-name";
  name.textContent = category?.name ?? "미분류 할 일";
  summary.append(name);
  const count = document.createElement("span");
  count.className = "group-count";
  const completed = groupTasks.filter((task) => task.done).length;
  count.textContent = `완료 ${completed}/${groupTasks.length}`;
  summary.append(count);
  group.append(summary);

  const visibleTasks = groupTasks.filter(matchesStatus);
  if (visibleTasks.length) {
    const list = document.createElement("ul");
    list.className = "task-list";
    list.append(...visibleTasks.map(createTaskRow));
    group.append(list);
  } else {
    const empty = document.createElement("p");
    empty.className = "group-empty";
    empty.textContent = emptyMessages[currentFilter];
    group.append(empty);
  }
  return group;
}

function render() {
  for (const button of navigation.querySelectorAll("[data-view]")) {
    const view = button.dataset.view;
    if (currentView === view) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
    button.querySelector(".view-count").textContent =
      tasks.filter((task) => !task.done && view === task.scope).length;
  }

  for (const button of filters) {
    button.setAttribute("aria-pressed", String(button.dataset.filter === currentFilter));
  }

  const name = listName(currentView);
  pageTitle.textContent = name ?? "내 할 일";
  taskPanel.hidden = !name;
  emptyLists.hidden = Boolean(name);
  remaining.hidden = !name;
  listMenu.hidden = !name;
  const visibleTasks = tasks.filter((task) => task.scope === currentView);
  remaining.textContent = `남은 할 일 ${visibleTasks.filter((task) => !task.done).length}개`;
  const visibleCategories = categories.filter((category) => category.scope === currentView);
  groups.replaceChildren(
    createGroup(null, visibleTasks.filter((task) => !task.categoryId)),
    ...visibleCategories.map((category) =>
      createGroup(category, visibleTasks.filter((task) => task.categoryId === category.id))
    ),
  );
}

input.addEventListener("input", () => input.setCustomValidity(""));
moveCancel.addEventListener("click", () => moveDialog.close());
categoryInput.addEventListener("input", () => categoryInput.setCustomValidity(""));

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = input.value.trim();
  if (!title) {
    input.setCustomValidity("할 일을 입력해 주세요.");
    input.reportValidity();
    return;
  }
  const scope = currentView;
  const draft = input.value;
  mutate({ action: "addTask", id: newId(), title, scope }, () => {
    collapsedGroups.delete(`${scope}:`);
    if (input.value === draft) input.value = "";
    if (currentView === scope && currentFilter === "done") currentFilter = "all";
    renderState();
  });
});

categoryToggle.addEventListener("click", () => {
  if (mutating) return;
  categoryForm.reset();
  categoryInput.setCustomValidity("");
  categoryDialog.querySelector(".dialog-error")?.remove();
  categoryDialog.showModal();
});
categoryCancel.addEventListener("click", () => categoryDialog.close());

categoryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = categoryInput.value.trim();
  const scope = currentView;
  if (!name) {
    categoryInput.setCustomValidity("카테고리 이름을 입력해 주세요.");
    categoryInput.reportValidity();
    return;
  }
  if (categories.some((category) => category.scope === scope && category.name === name)) {
    categoryInput.setCustomValidity("이 목록에 같은 이름의 카테고리가 있어요.");
    categoryInput.reportValidity();
    return;
  }

  mutate({ action: "addCategory", id: newId(), name, scope }, () => {
    categoryDialog.close();
    renderState();
    announcement.textContent = `${name} 카테고리를 추가했어요.`;
  });
});

navigation.addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button) setView(button.dataset.view);
});

function openListDialog() {
  if (mutating) return;
  listForm.reset();
  listNameInput.setCustomValidity("");
  listDialog.querySelector(".dialog-error")?.remove();
  listDialog.showModal();
}
listToggle.addEventListener("click", openListDialog);
emptyListAdd.addEventListener("click", openListDialog);
listCancel.addEventListener("click", () => listDialog.close());
listNameInput.addEventListener("input", () => listNameInput.setCustomValidity(""));
listForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = listNameInput.value.trim();
  if (!name) {
    listNameInput.setCustomValidity("목록 이름을 입력해 주세요.");
    listNameInput.reportValidity();
    return;
  }
  if (lists.some((list) => list.name === name)) {
    listNameInput.setCustomValidity("같은 이름의 목록이 있어요.");
    listNameInput.reportValidity();
    return;
  }
  const id = `list-${newId()}`;
  mutate({ action: "addList", id, name }, () => {
    listDialog.close();
    setView(id);
    navigation.querySelector('[aria-current="true"]').focus();
    announcement.textContent = `${name} 목록을 추가했어요.`;
  });
});

listDelete.addEventListener("click", () => {
  const list = lists.find((item) => item.id === currentView);
  if (!list || mutating) return;
  listPendingDeletion = list;
  listMenu.open = false;
  const count = tasks.filter((task) => task.scope === list.id).length;
  listDeleteDetail.textContent = `‘${list.name}’ 목록의 할 일 ${count}개와 카테고리가 모두 삭제돼요. 삭제한 내용은 되돌릴 수 없어요.`;
  listDeleteDialog.returnValue = "";
  listDeleteDialog.showModal();
});

document.addEventListener("click", (event) => {
  if (!listMenu.contains(event.target)) listMenu.open = false;
});

listMenu.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !listMenu.open) return;
  listMenu.open = false;
  listMenuTrigger.focus();
});

listDeleteDialog.addEventListener("close", () => {
  if (listDeleteDialog.returnValue === "delete" && listPendingDeletion) {
    deleteList(listPendingDeletion);
  } else {
    listMenuTrigger.focus();
  }
  listPendingDeletion = undefined;
});

for (const button of filters) {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    render();
  });
}

function showAuth(session, message) {
  authGeneration++;
  workspace.hidden = true;
  signOut.hidden = true;
  authPanel.hidden = false;
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  setData({ lists: [], tasks: [], categories: [] });
  setView("");
  collapsedGroups.clear();
  input.value = "";
  showStorageWarning("");
  authForm.reset();
  const setup = session?.configured === false;
  authTitle.textContent = setup ? "계정 설정" : "로그인";
  authForm.hidden = !session;
  authRetry.hidden = Boolean(session);
  setupField.hidden = !setup;
  setupCode.required = setup;
  accountPassword.autocomplete = setup ? "new-password" : "current-password";
  authSubmit.textContent = setup ? "계정 설정" : "로그인";
  authMessage.textContent = message ?? (setup
    ? "초기 설정 코드와 새 비밀번호를 입력해 주세요."
    : "로그인하면 저장된 할 일을 볼 수 있어요.");
}

async function openWorkspace() {
  const state = await request("state");
  setData(state);
  workspace.hidden = false;
  signOut.hidden = false;
  authPanel.hidden = true;
  authForm.reset();
  renderState();
  legacyData = readLegacy();
  importNote.hidden = !legacyData;
}

async function start() {
  authRetry.disabled = true;
  try {
    const session = await request("session");
    if (session.authenticated) await openWorkspace();
    else showAuth(session);
  } catch {
    showAuth(null, "서버에 연결할 수 없어요.");
  } finally {
    authRetry.disabled = false;
  }
}

authRetry.addEventListener("click", start);
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (authSubmit.disabled) return;
  authSubmit.disabled = true;
  try {
    await request("session", { password: accountPassword.value, setupCode: setupCode.value });
    await openWorkspace();
  } catch (error) {
    authMessage.textContent = error.status ? error.message : "서버에 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";
  } finally {
    authSubmit.disabled = false;
  }
});

signOut.addEventListener("click", async () => {
  if (mutating || signOut.disabled) return;
  signOut.disabled = true;
  try {
    await request("logout", {});
    showAuth({ configured: true });
  } catch (error) {
    if (error.status === 401) showAuth({ configured: true });
    else showStorageWarning("로그아웃하지 못했어요. 연결을 확인해 주세요.");
  } finally {
    signOut.disabled = false;
  }
});

importButton.addEventListener("click", () => {
  if (!legacyData) return;
  mutate({ action: "import", legacy: legacyData }, () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // The server tracks previously imported IDs even if browser storage is read-only.
    }
    legacyData = null;
    importNote.hidden = true;
    renderState(lists.find((list) => list.id === "list-legacy-archive")?.id ?? currentView);
    announcement.textContent = "이 브라우저의 할 일을 가져왔어요.";
  });
});

let refreshing = false;
async function refresh() {
  if (workspace.hidden || document.hidden || mutating || refreshing || document.querySelector("dialog[open]")) return;
  const authAtStart = authGeneration;
  const stateAtStart = stateGeneration;
  refreshing = true;
  try {
    const state = await request("state");
    if (authAtStart !== authGeneration || stateAtStart !== stateGeneration || document.querySelector("dialog[open]")) return;
    if (JSON.stringify(state) !== lastState) {
      setData(state);
      renderState();
    }
  } catch (error) {
    if (error.status === 401 && authAtStart === authGeneration && !mutating) showAuth({ configured: true }, "다시 로그인해 주세요.");
  } finally {
    refreshing = false;
  }
}

window.addEventListener("focus", refresh);
document.addEventListener("visibilitychange", refresh);
window.setInterval(refresh, 20000);
updateDate();
start();
