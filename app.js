const storageKey = "task-flow.tasks.v1";
const allList = { id: "all", name: "전체 할 일" };
const defaultLists = [{ id: "assigned", name: "담당 할 일" }, { id: "requested", name: "요청 할 일" }];
const emptyMessages = {
  all: "이 카테고리에 할 일이 없어요.",
  active: "진행 중인 할 일이 없어요.",
  done: "완료한 할 일이 없어요.",
};
const form = document.querySelector("#add-form");
const input = document.querySelector("#task-input");
const taskScope = document.querySelector("#task-scope");
const taskScopeField = document.querySelector("#task-scope-field");
const categoryToggle = document.querySelector("#category-toggle");
const categoryDialog = document.querySelector("#category-dialog");
const categoryForm = document.querySelector("#category-form");
const categoryScope = document.querySelector("#category-scope");
const categoryScopeField = document.querySelector("#category-scope-field");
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
const storageNote = document.querySelector("#storage-note");
const announcement = document.querySelector("#announcement");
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

let currentView = "all";
let currentFilter = "all";
const { tasks, categories, customLists, deletedDefaultLists } = readState();
const collapsedGroups = new Set();
let listPendingDeletion;

function activeLists() {
  return [allList, ...defaultLists.filter((list) => !deletedDefaultLists.has(list.id)), ...customLists];
}

function listName(id) {
  return activeLists().find((list) => list.id === id)?.name;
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
  storageNote.hidden = Boolean(message);
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    const state = Array.isArray(saved) ? { tasks: saved, categories: [] } : saved;
    if (!Array.isArray(state?.tasks) || !Array.isArray(state.categories)) {
      throw new TypeError("Invalid task list");
    }

    const customLists = Array.isArray(state.lists) ? state.lists.filter((list) =>
      list && typeof list.id === "string" && list.id.startsWith("list-") &&
      typeof list.name === "string" && list.name.trim()
    ) : [];
    const deletedDefaultLists = new Set(defaultLists
      .map((list) => list.id)
      .filter((id) => Array.isArray(state.deletedDefaultLists) && state.deletedDefaultLists.includes(id)));
    const scopeIds = new Set([allList, ...defaultLists, ...customLists].map((list) => list.id));
    const categories = state.categories.filter((category) =>
      category && typeof category.id === "string" &&
      typeof category.name === "string" && scopeIds.has(category.scope)
    );
    const tasks = state.tasks.filter((task) =>
      task && typeof task.id === "string" &&
      typeof task.title === "string" && typeof task.done === "boolean"
    ).map((task) => {
      const scope = scopeIds.has(task.scope) ? task.scope : "assigned";
      const category = categories.find((item) => item.scope === scope && item.id === task.categoryId);
      return { ...task, scope, categoryId: category?.id ?? "" };
    });
    for (const id of deletedDefaultLists) moveListContents(tasks, categories, id);
    return { tasks, categories, customLists, deletedDefaultLists };
  } catch {
    showStorageWarning("저장된 목록을 불러올 수 없어요.");
    return { tasks: [], categories: [], customLists: [], deletedDefaultLists: new Set() };
  }
}

function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      tasks, categories, lists: customLists, deletedDefaultLists: [...deletedDefaultLists],
    }));
    showStorageWarning("");
  } catch {
    showStorageWarning("변경 사항을 저장할 수 없어요. 새로고침하면 변경 사항이 사라질 수 있어요.");
  }
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function syncScopeOptions() {
  for (const select of [taskScope, categoryScope]) {
    const previous = select.value;
    select.replaceChildren(...activeLists().map((list) => new Option(list.name, list.id)));
    if ([...select.options].some((option) => option.value === previous)) select.value = previous;
  }
}

function renderEditableLists() {
  editableListContainer.replaceChildren(...activeLists().slice(1).map((list) => {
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
  listMenu.hidden = view === allList.id;
  const showScope = view === "all" && activeLists().length > 1;
  taskScopeField.hidden = !showScope;
  categoryScopeField.hidden = !showScope;
  taskScope.value = view;
  render();
  const tabs = navigation.querySelector(".view-tabs");
  if (tabs.scrollWidth > tabs.clientWidth) {
    const bounds = tabs.getBoundingClientRect();
    const active = tabs.querySelector('[aria-current="true"]').getBoundingClientRect();
    if (active.left < bounds.left) tabs.scrollLeft += active.left - bounds.left - 4;
    else if (active.right > bounds.right) tabs.scrollLeft += active.right - bounds.right + 4;
  }
}

function moveListContents(tasks, categories, deletedId) {
  const categoryIds = new Map();
  for (const category of categories.filter((item) => item.scope === deletedId)) {
    const existing = categories.find((item) => item.scope === allList.id && item.name === category.name);
    if (existing) {
      categoryIds.set(category.id, existing.id);
      categories.splice(categories.indexOf(category), 1);
    } else {
      category.scope = allList.id;
    }
  }
  for (const task of tasks.filter((item) => item.scope === deletedId)) {
    task.scope = allList.id;
    task.categoryId = categoryIds.get(task.categoryId) ?? task.categoryId;
  }
}

function deleteList(list) {
  moveListContents(tasks, categories, list.id);
  const customIndex = customLists.indexOf(list);
  if (customIndex >= 0) customLists.splice(customIndex, 1);
  else deletedDefaultLists.add(list.id);
  saveState();
  renderEditableLists();
  syncScopeOptions();
  setView("all");
  navigation.querySelector('[aria-current="true"]').focus();
  announcement.textContent = `${list.name} 목록을 삭제했어요.`;
}

function matchesStatus(task) {
  return currentFilter === "all" || task.done === (currentFilter === "done");
}

function renderAfterTaskChange(row, control) {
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
  task.categoryId = categoryId;
  collapsedGroups.delete(`${currentView}:${categoryId}`);
  saveState();
  renderAfterTaskChange(row, ".move-handle");
  const name = categories.find((category) => category.id === categoryId)?.name ?? "미분류 할 일";
  announcement.textContent = `${task.title}: ${name}(으)로 이동했어요.`;
}

function openMoveDialog(task, row) {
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
      button.addEventListener("click", () => {
        moveDialog.close();
        moveTask(task, row, category.id);
      });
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

function createTaskRow(task, uncategorized) {
  const row = document.createElement("li");
  row.className = "task";
  row.dataset.id = task.id;

  const label = document.createElement("label");
  label.className = "task-label";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = task.done;
  checkbox.addEventListener("change", () => {
    task.done = checkbox.checked;
    saveState();
    renderAfterTaskChange(row, 'input[type="checkbox"]');
  });

  const title = document.createElement("span");
  title.className = "task-title";
  title.textContent = task.title;
  const text = document.createElement("span");
  text.className = "task-text";
  text.append(title);

  if (currentView === "all" && uncategorized && task.scope !== allList.id) {
    const scope = document.createElement("span");
    scope.className = "scope-label";
    scope.textContent = listName(task.scope);
    text.append(scope);
  }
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
    tasks.splice(tasks.indexOf(task), 1);
    saveState();
    renderAfterTaskChange(row, ".delete-button");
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
  if (currentView === "all" && category) {
    const scope = document.createElement("span");
    scope.className = "scope-label";
    scope.textContent = listName(category.scope);
    summary.append(scope);
  }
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
    list.append(...visibleTasks.map((task) => createTaskRow(task, !category)));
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
      tasks.filter((task) => !task.done && (view === "all" || view === task.scope)).length;
  }

  for (const button of filters) {
    button.setAttribute("aria-pressed", String(button.dataset.filter === currentFilter));
  }

  pageTitle.textContent = listName(currentView);
  const visibleTasks = tasks.filter((task) => currentView === "all" || task.scope === currentView);
  remaining.textContent = `남은 할 일 ${visibleTasks.filter((task) => !task.done).length}개`;
  const visibleCategories = categories.filter((category) =>
    currentView === "all" || category.scope === currentView
  );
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
categoryScope.addEventListener("change", () => categoryInput.setCustomValidity(""));

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = input.value.trim();
  if (!title) {
    input.setCustomValidity("할 일을 입력해 주세요.");
    input.reportValidity();
    return;
  }
  tasks.unshift({ id: newId(), title, done: false, scope: taskScope.value, categoryId: "" });
  collapsedGroups.delete(`${currentView}:`);
  saveState();
  input.value = "";
  if (currentFilter === "done") currentFilter = "all";
  render();
  input.focus();
});

categoryToggle.addEventListener("click", () => {
  categoryForm.reset();
  categoryInput.setCustomValidity("");
  categoryScope.value = taskScope.value;
  categoryDialog.showModal();
});
categoryCancel.addEventListener("click", () => categoryDialog.close());

categoryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = categoryInput.value.trim();
  const scope = categoryScope.value;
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

  const id = newId();
  categories.push({ id, name, scope });
  saveState();
  categoryDialog.close();
  render();
  announcement.textContent = `${name} 카테고리를 추가했어요.`;
});

navigation.addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button) setView(button.dataset.view);
});

listToggle.addEventListener("click", () => {
  listForm.reset();
  listNameInput.setCustomValidity("");
  listDialog.showModal();
});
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
  if (activeLists().some((list) => list.name === name)) {
    listNameInput.setCustomValidity("같은 이름의 목록이 있어요.");
    listNameInput.reportValidity();
    return;
  }
  const id = `list-${newId()}`;
  customLists.push({ id, name });
  saveState();
  listDialog.close();
  renderEditableLists();
  syncScopeOptions();
  setView(id);
  navigation.querySelector('[aria-current="true"]').focus();
  announcement.textContent = `${name} 목록을 추가했어요.`;
});

listDelete.addEventListener("click", () => {
  const list = activeLists().find((item) => item.id === currentView);
  if (!list || list.id === allList.id) return;
  listPendingDeletion = list;
  listMenu.open = false;
  listDeleteDetail.textContent = `‘${list.name}’ 목록을 삭제하면 안에 있는 할 일과 카테고리가 전체 할 일로 이동해요.`;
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

updateDate();
renderEditableLists();
syncScopeOptions();
setView("all");
