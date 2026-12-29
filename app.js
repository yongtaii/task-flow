const storageKey = "task-flow.tasks.v1";
const viewStorageKey = "task-flow.view.v1";
const emptyMessages = {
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
const categoryDeleteDialog = document.querySelector("#category-delete-dialog");
const categoryDeleteForm = document.querySelector("#category-delete-form");
const categoryDeleteDetail = document.querySelector("#category-delete-detail");
const categoryDeleteCancel = document.querySelector("#category-delete-cancel");
const editDialog = document.querySelector("#edit-task-dialog");
const editForm = document.querySelector("#edit-task-form");
const editInput = document.querySelector("#edit-task-input");
const editCancel = document.querySelector("#edit-task-cancel");
const moveDialog = document.querySelector("#move-dialog");
const moveTaskName = document.querySelector("#move-task-name");
const moveOptions = document.querySelector("#move-options");
const moveCancel = document.querySelector("#move-cancel");
const groups = document.querySelector("#category-groups");
const uncategorizedDrop = document.querySelector("#uncategorized-drop");
const pageTitle = document.querySelector("#page-title");
const remaining = document.querySelector("#remaining");
const storageWarning = document.querySelector("#storage-warning");
const announcement = document.querySelector("#announcement");
const workspace = document.querySelector("#workspace");
const taskPanel = document.querySelector("#task-panel");
const emptyLists = document.querySelector("#empty-lists");
const emptyListAdd = document.querySelector("#empty-list-add");
const connectionPanel = document.querySelector("#connection-panel");
const connectionStatus = document.querySelector("#connection-status");
const connectionRetry = document.querySelector("#connection-retry");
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
const listRename = document.querySelector("#list-rename");
const listDelete = document.querySelector("#list-delete");
const listDeleteDialog = document.querySelector("#list-delete-dialog");
const listDeleteDetail = document.querySelector("#list-delete-detail");
const listDeleteForm = document.querySelector("#list-delete-form");
const listDeleteCancel = document.querySelector("#list-delete-cancel");
const filters = [...document.querySelectorAll("[data-filter]")];
const today = document.querySelector("#today");

let currentView = "";
let currentFilter = "active";
let lists = [];
let tasks = [];
let categories = [];
let mutating = false;
let stateGeneration = 0;
let lastState = "";
let legacyData;
const collapsedGroups = new Set();
let listPendingDeletion;
let categoryPendingDeletion;
let taskPendingEdit;
let listPendingRename;
let categoryPendingRename;
let listDragging = false;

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

function readViewPreference() {
  try {
    const preference = JSON.parse(localStorage.getItem(viewStorageKey));
    return {
      view: typeof preference?.view === "string" ? preference.view : "",
      filter: preference?.filter === "done" ? "done" : "active",
    };
  } catch {
    return { view: "", filter: "active" };
  }
}

function rememberView() {
  try {
    localStorage.setItem(viewStorageKey, JSON.stringify({ view: currentView, filter: currentFilter }));
  } catch {
    // Navigation still works when browser storage is unavailable.
  }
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
  const submitButtons = [...document.querySelectorAll('form button[type="submit"]:not(:disabled)')];
  submitButtons.forEach((button) => { button.disabled = true; });
  try {
    setData(await request("actions", data));
    showStorageWarning("");
    onSuccess();
    return true;
  } catch (error) {
    showActionError(error.status ? error.message : "저장 여부를 확인할 수 없어요. 연결을 확인해 주세요.");
    return false;
  } finally {
    mutating = false;
    workspace.removeAttribute("aria-busy");
    submitButtons.forEach((button) => { button.disabled = false; });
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
    const grip = document.createElement("span");
    grip.className = "list-grip";
    grip.setAttribute("aria-hidden", "true");
    button.title = "끌어서 순서 변경 (Alt + 방향키)";
    button.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight");
    button.append(icon, name, count, grip);
    enableListDrag(button, list);
    return button;
  }));
}

function moveList(list, targetId, position, focus = false) {
  if (list.id === targetId) return;
  const order = lists.map((item) => item.id);
  const oldIndex = order.indexOf(list.id);
  order.splice(oldIndex, 1);
  const newIndex = order.indexOf(targetId) + (position === "after" ? 1 : 0);
  if (oldIndex === newIndex) return;
  mutate({ action: "moveList", id: list.id, targetId, position }, () => {
    renderState();
    if (focus) [...editableListContainer.children].find((item) => item.dataset.view === list.id)?.focus();
    announcement.textContent = `${list.name} 목록의 순서를 변경했어요.`;
  });
}

function enableListDrag(button, list) {
  let pointer, listeners, preview, target, position, frame;
  let dragged = false;
  const tabs = navigation.querySelector(".view-tabs");
  const horizontal = () => getComputedStyle(editableListContainer).display === "flex";

  function updateTarget() {
    let next = document.elementFromPoint(pointer.x, pointer.y)?.closest("[data-view]");
    target?.classList.remove("list-drop-before", "list-drop-after");
    // Treat the gaps between list rows/tabs as valid insertion locations too.
    if (!next) {
      const bounds = editableListContainer.getBoundingClientRect();
      const clip = tabs.getBoundingClientRect();
      if (pointer.x >= Math.max(bounds.left, clip.left) && pointer.x <= Math.min(bounds.right, clip.right)
          && pointer.y >= bounds.top && pointer.y <= bounds.bottom) {
        const axis = horizontal() ? "x" : "y";
        const center = (item) => {
          const rect = item.getBoundingClientRect();
          return axis === "x" ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
        };
        next = [...editableListContainer.children].filter((item) => item !== button)
          .reduce((nearest, item) => !nearest || Math.abs(center(item) - pointer[axis])
            < Math.abs(center(nearest) - pointer[axis]) ? item : nearest, null);
      }
    }
    target = next && next !== button && editableListContainer.contains(next) ? next : null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    position = (horizontal() ? pointer.x < rect.left + rect.width / 2 : pointer.y < rect.top + rect.height / 2)
      ? "before" : "after";
    target.classList.add(`list-drop-${position}`);
  }

  function scrollAtEdge() {
    if (!button.isConnected) {
      finish({ pointerId: pointer.id });
      return;
    }
    if (horizontal()) {
      const rect = tabs.getBoundingClientRect();
      if (pointer.y >= rect.top && pointer.y <= rect.bottom && pointer.x >= rect.left && pointer.x <= rect.right) {
        const offset = pointer.x < rect.left + 24 ? -8 : pointer.x > rect.right - 24 ? 8 : 0;
        if (offset) tabs.scrollLeft += offset;
      }
    } else {
      const bounds = tabs.getBoundingClientRect();
      if (pointer.x >= bounds.left && pointer.x <= bounds.right) {
        const offset = pointer.y < 50 ? -8 : pointer.y > window.innerHeight - 50 ? 8 : 0;
        if (offset) window.scrollBy(0, offset);
      }
    }
    updateTarget();
    frame = requestAnimationFrame(scrollAtEdge);
  }

  function finish(event, drop = false) {
    if (event.pointerId !== pointer?.id) return;
    if (drop && dragged) {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      updateTarget();
    }
    const destination = drop && dragged ? target : null;
    listeners.abort();
    pointer = null;
    cancelAnimationFrame(frame);
    target?.classList.remove("list-drop-before", "list-drop-after");
    target = null;
    preview?.remove();
    preview = null;
    button.classList.remove("list-dragging");
    listDragging = false;
    if (destination) moveList(list, destination.dataset.view, position);
  }

  button.addEventListener("pointerdown", (event) => {
    if (mutating || pointer || !event.isPrimary || event.button !== 0 || lists.length < 2) return;
    dragged = false;
    // Keep horizontal scrolling available on mobile outside the grip.
    if (event.pointerType === "touch" && !event.target.closest(".list-grip")) return;
    const { clientX: x, clientY: y, pointerId: id } = event;
    pointer = { id, x, y, startX: x, startY: y };
    listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener("pointermove", (event) => {
      if (event.pointerId !== pointer?.id) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (!dragged && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) < 6) return;
      if (!dragged) {
        dragged = listDragging = true;
        button.classList.add("list-dragging");
        preview = document.createElement("span");
        preview.className = "drag-preview";
        preview.textContent = list.name;
        preview.setAttribute("aria-hidden", "true");
        document.body.append(preview);
        frame = requestAnimationFrame(scrollAtEdge);
      }
      preview.style.left = `${Math.max(4, Math.min(pointer.x + 12, window.innerWidth - preview.offsetWidth - 4))}px`;
      preview.style.top = `${Math.max(4, pointer.y - preview.offsetHeight - 12)}px`;
      updateTarget();
    }, options);
    window.addEventListener("pointerup", (event) => finish(event, true), options);
    window.addEventListener("pointercancel", (event) => finish(event), options);
    window.addEventListener("blur", () => finish({ pointerId: id }), options);
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") finish({ pointerId: id });
    }, options);
  });
  button.addEventListener("click", (event) => {
    if (dragged && event.detail) {
      event.preventDefault();
      event.stopPropagation();
      dragged = false;
    }
  });
  button.addEventListener("keydown", (event) => {
    if (!event.altKey || mutating) return;
    const direction = ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1
      : ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    const neighbor = lists[lists.findIndex((item) => item.id === list.id) + direction];
    if (neighbor) moveList(list, neighbor.id, direction < 0 ? "before" : "after", true);
  });
}

function setView(view, filter = "active") {
  currentView = view;
  currentFilter = filter;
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
  await mutate({ action: "deleteList", id: list.id }, () => {
    listDeleteDialog.close();
    renderState();
    (navigation.querySelector('[aria-current="true"]') ?? emptyListAdd).focus();
    announcement.textContent = `${list.name} 목록과 그 안의 할 일을 삭제했어요.`;
  });
}

function matchesStatus(task) {
  return task.done === (currentFilter === "done");
}

function renderAfterTaskChange(row, control) {
  if (!row.isConnected) {
    renderState();
    return;
  }
  const id = row.dataset.id;
  const group = row.closest(".category-group");
  const groupId = group.dataset.group;
  const index = [...group.querySelectorAll(".task")].indexOf(row);
  render();
  const updatedRow = [...groups.querySelectorAll(".task")].find((item) =>
    item.dataset.id === id && item.closest(".category-group").open
  );
  const originalGroup = [...groups.children].find((item) => item.dataset.group === groupId);
  const groupRows = originalGroup?.querySelectorAll(".task");
  const nearbyRow = groupRows?.[index] ?? groupRows?.[groupRows.length - 1];
  const nextControl = (updatedRow ?? nearbyRow)?.querySelector(control)
    ?? originalGroup?.querySelector(":scope > summary")
    ?? filters.find((button) => button.dataset.filter === currentFilter);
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

function createTaskMenu(task, row) {
  const menu = document.createElement("details");
  menu.className = "list-menu task-menu";
  const trigger = document.createElement("summary");
  trigger.setAttribute("aria-label", `${task.title} 관리`);
  trigger.textContent = "⋯";
  const actions = document.createElement("div");
  actions.className = "item-menu-options";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "text-button";
  edit.textContent = "제목 수정";
  edit.addEventListener("click", () => {
    if (mutating) return;
    menu.open = false;
    taskPendingEdit = { task, row };
    editInput.setCustomValidity("");
    editInput.value = task.title;
    editDialog.querySelector(".dialog-error")?.remove();
    editDialog.showModal();
  });
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "text-button delete-button";
  remove.textContent = "삭제";
  remove.addEventListener("click", () => {
    menu.open = false;
    trigger.focus();
    mutate({ action: "deleteTask", id: task.id }, () => renderAfterTaskChange(row, ".task-menu > summary"));
  });
  actions.append(edit, remove);
  menu.append(trigger, actions);
  return menu;
}

function enableDrag(handle, task, row) {
  let pointer;
  let dragged = false;
  let preview;
  let target;
  let frame;
  let listeners;

  function getTarget() {
    const group = document.elementFromPoint(pointer.x, pointer.y)?.closest("[data-category-id]");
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
    if (offset && target !== uncategorizedDrop) {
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
    uncategorizedDrop.hidden = true;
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
      uncategorizedDrop.hidden = !task.categoryId || Boolean(groups.querySelector('[data-category-id=""]'));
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

  row.append(createTaskMenu(task, row));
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
  count.textContent = `${completed}/${groupTasks.length} 완료`;
  count.setAttribute("aria-label", `전체 ${groupTasks.length}개 중 ${completed}개 완료`);
  summary.append(count);
  if (category) {
    const rename = document.createElement("button");
    rename.type = "button";
    rename.className = "text-button category-rename";
    rename.textContent = "수정";
    rename.setAttribute("aria-label", `${category.name} 카테고리 이름 변경`);
    rename.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openCategoryDialog(category);
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button category-delete";
    remove.textContent = "삭제";
    remove.setAttribute("aria-label", `${category.name} 카테고리 삭제`);
    remove.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (mutating) return;
      categoryPendingDeletion = category;
      categoryDeleteDetail.textContent = groupTasks.length
        ? `‘${category.name}’을 삭제하면 할 일 ${groupTasks.length}개가 미분류로 이동해요.`
        : `‘${category.name}’ 카테고리를 삭제할까요?`;
      categoryDeleteDialog.querySelector(".dialog-error")?.remove();
      categoryDeleteDialog.showModal();
    });
    summary.append(rename, remove);
  }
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

  const name = listName(currentView);
  pageTitle.textContent = name ?? "내 할 일";
  taskPanel.hidden = !name;
  emptyLists.hidden = Boolean(name);
  remaining.hidden = !name;
  listMenu.hidden = !name;
  const visibleTasks = tasks.filter((task) => task.scope === currentView);
  const activeCount = visibleTasks.filter((task) => !task.done).length;
  remaining.textContent = `남은 할 일 ${activeCount}개`;
  for (const button of filters) {
    const done = button.dataset.filter === "done";
    const count = done ? visibleTasks.length - activeCount : activeCount;
    button.setAttribute("aria-pressed", String(button.dataset.filter === currentFilter));
    button.querySelector(".filter-count").textContent = count;
    button.setAttribute("aria-label", `${done ? "완료" : "진행 중"} ${count}개`);
  }
  rememberView();
  const visibleCategories = categories.filter((category) => category.scope === currentView);
  const uncategorized = visibleTasks.filter((task) => !task.categoryId);
  const sections = visibleCategories.map((category) =>
    createGroup(category, visibleTasks.filter((task) => task.categoryId === category.id))
  );
  if (uncategorized.some(matchesStatus)) sections.unshift(createGroup(null, uncategorized));
  if (!sections.length) {
    const empty = document.createElement("p");
    empty.className = "group-empty";
    empty.textContent = emptyMessages[currentFilter];
    sections.push(empty);
  }
  groups.replaceChildren(...sections);
}

input.addEventListener("input", () => input.setCustomValidity(""));
moveCancel.addEventListener("click", () => moveDialog.close());
categoryInput.addEventListener("input", () => categoryInput.setCustomValidity(""));
editInput.addEventListener("input", () => editInput.setCustomValidity(""));
editCancel.addEventListener("click", () => editDialog.close());
editDialog.addEventListener("close", () => {
  taskPendingEdit?.row.querySelector(".task-menu > summary")?.focus();
  taskPendingEdit = undefined;
});

editForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const pending = taskPendingEdit;
  if (!pending) return;
  const title = editInput.value.trim();
  if (!title) {
    editInput.setCustomValidity("할 일 제목을 입력해 주세요.");
    editInput.reportValidity();
    return;
  }
  if (title === pending.task.title) {
    editDialog.close();
    return;
  }
  mutate({ action: "editTask", id: pending.task.id, title }, () => {
    editDialog.close();
    renderAfterTaskChange(pending.row, ".task-menu > summary");
    announcement.textContent = "할 일 제목을 저장했어요.";
  });
});

categoryDeleteCancel.addEventListener("click", () => categoryDeleteDialog.close());
categoryDeleteDialog.addEventListener("close", () => {
  categoryPendingDeletion = undefined;
});
categoryDeleteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const category = categoryPendingDeletion;
  if (!category) return;
  mutate({ action: "deleteCategory", id: category.id }, () => {
    categoryDeleteDialog.close();
    collapsedGroups.delete(`${category.scope}:${category.id}`);
    collapsedGroups.delete(`${category.scope}:`);
    renderState();
    (groups.querySelector('[data-category-id=""] > summary') ?? categoryToggle).focus();
    announcement.textContent = `${category.name} 카테고리를 삭제했어요.`;
  });
});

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
    if (currentView === scope) currentFilter = "active";
    renderState();
    announcement.textContent = "할 일을 추가했어요.";
    if (currentView === scope) input.focus();
  });
});

function openCategoryDialog(category) {
  if (mutating) return;
  categoryPendingRename = category;
  categoryForm.reset();
  categoryDialog.querySelector("h2").textContent = category ? "카테고리 이름 변경" : "카테고리 추가";
  categoryForm.querySelector('[type="submit"]').textContent = category ? "저장" : "추가";
  if (category) categoryInput.value = category.name;
  categoryInput.setCustomValidity("");
  categoryDialog.querySelector(".dialog-error")?.remove();
  categoryDialog.showModal();
  if (category) categoryInput.select();
}
categoryToggle.addEventListener("click", () => openCategoryDialog());
categoryCancel.addEventListener("click", () => categoryDialog.close());

categoryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = categoryInput.value.trim();
  const pending = categoryPendingRename;
  const scope = pending?.scope ?? currentView;
  if (!name) {
    categoryInput.setCustomValidity("카테고리 이름을 입력해 주세요.");
    categoryInput.reportValidity();
    return;
  }
  if (categories.some((category) => category.scope === scope && category.name === name && category.id !== pending?.id)) {
    categoryInput.setCustomValidity("이 목록에 같은 이름의 카테고리가 있어요.");
    categoryInput.reportValidity();
    return;
  }

  if (pending && name === pending.name) {
    categoryDialog.close();
    return;
  }
  mutate(pending ? { action: "renameCategory", id: pending.id, name } : { action: "addCategory", id: newId(), name, scope }, () => {
    categoryDialog.close();
    renderState();
    if (pending) [...groups.children].find((group) => group.dataset.categoryId === pending.id)?.querySelector(".category-rename")?.focus();
    announcement.textContent = pending ? "카테고리 이름을 변경했어요." : `${name} 카테고리를 추가했어요.`;
  });
});

navigation.addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button && button.dataset.view !== currentView) setView(button.dataset.view);
});

function openListDialog(list) {
  if (mutating) return;
  listPendingRename = list;
  listForm.reset();
  listDialog.querySelector("h2").textContent = list ? "목록 이름 변경" : "목록 추가";
  listForm.querySelector('[type="submit"]').textContent = list ? "저장" : "추가";
  if (list) listNameInput.value = list.name;
  listNameInput.setCustomValidity("");
  listDialog.querySelector(".dialog-error")?.remove();
  listDialog.showModal();
  if (list) listNameInput.select();
}
listToggle.addEventListener("click", () => openListDialog());
emptyListAdd.addEventListener("click", () => openListDialog());
listRename.addEventListener("click", () => {
  const list = lists.find((item) => item.id === currentView);
  if (!list || mutating) return;
  listMenu.open = false;
  openListDialog(list);
});
listDialog.addEventListener("close", () => {
  if (listPendingRename) listMenuTrigger.focus();
  listPendingRename = undefined;
});
listCancel.addEventListener("click", () => listDialog.close());
listNameInput.addEventListener("input", () => listNameInput.setCustomValidity(""));
listForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = listNameInput.value.trim();
  const pending = listPendingRename;
  if (!name) {
    listNameInput.setCustomValidity("목록 이름을 입력해 주세요.");
    listNameInput.reportValidity();
    return;
  }
  if (lists.some((list) => list.name === name && list.id !== pending?.id)) {
    listNameInput.setCustomValidity("같은 이름의 목록이 있어요.");
    listNameInput.reportValidity();
    return;
  }
  if (pending) {
    if (name === pending.name) {
      listDialog.close();
      return;
    }
    mutate({ action: "renameList", id: pending.id, name }, () => {
      listDialog.close();
      renderState();
      announcement.textContent = "목록 이름을 변경했어요.";
    });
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
  listDeleteDialog.querySelector(".dialog-error")?.remove();
  listDeleteDialog.showModal();
});

document.addEventListener("click", (event) => {
  for (const menu of document.querySelectorAll(".list-menu[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const menu = event.target.closest(".list-menu[open]");
  if (!menu) return;
  menu.open = false;
  menu.querySelector(":scope > summary").focus();
});

listDeleteCancel.addEventListener("click", () => listDeleteDialog.close());
listDeleteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (listPendingDeletion) deleteList(listPendingDeletion);
});
listDeleteDialog.addEventListener("close", () => {
  if (listName(listPendingDeletion?.id)) listMenuTrigger.focus();
  listPendingDeletion = undefined;
});

for (const button of filters) {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    render();
  });
}

async function start() {
  connectionRetry.disabled = true;
  connectionStatus.textContent = "할 일 목록을 불러오는 중이에요.";
  try {
    setData(await request("state"));
    connectionPanel.hidden = true;
    workspace.hidden = false;
    const preference = readViewPreference();
    if (listName(preference.view)) setView(preference.view, preference.filter);
    else renderState();
    legacyData = readLegacy();
    importNote.hidden = !legacyData;
  } catch {
    connectionStatus.textContent = "서버에 연결할 수 없어요.";
    connectionRetry.hidden = false;
  } finally {
    connectionRetry.disabled = false;
  }
}

connectionRetry.addEventListener("click", start);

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
  if (workspace.hidden || document.hidden || mutating || refreshing || listDragging || document.querySelector("dialog[open]")) return;
  const stateAtStart = stateGeneration;
  refreshing = true;
  try {
    const state = await request("state");
    if (stateAtStart !== stateGeneration || listDragging || document.querySelector("dialog[open]")) return;
    if (JSON.stringify(state) !== lastState) {
      setData(state);
      renderState();
    }
  } catch {
    // Keep the last loaded lists visible until the next refresh succeeds.
  } finally {
    refreshing = false;
  }
}

window.addEventListener("focus", refresh);
document.addEventListener("visibilitychange", refresh);
window.setInterval(refresh, 20000);
updateDate();
start();
