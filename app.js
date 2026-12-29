const storageKey = "task-flow.tasks.v1";
const viewStorageKey = "task-flow.view.v1";
const emptyMessages = {
  active: "진행 중인 할 일이 없어요.",
  done: "완료한 할 일이 없어요.",
};
const form = document.querySelector("#add-form");
const input = document.querySelector("#task-input");
const taskDialog = document.querySelector("#task-dialog");
const taskToggle = document.querySelector("#task-toggle");
const taskCancel = document.querySelector("#task-cancel");
const floatingTrigger = document.querySelector("#floating-trigger");
const floatingMenu = document.querySelector("#floating-menu");
const floatingClose = document.querySelector("#floating-close");
const floatingAddActions = document.querySelector("#floating-add-actions");
const floatingDeleteActions = document.querySelector("#floating-delete-actions");
const categoryToggle = document.querySelector("#category-toggle");
const categorySettings = document.querySelector("#category-settings");
const categorySettingsItems = document.querySelector("#category-settings-items");
const categorySettingsEmpty = document.querySelector("#category-settings-empty");
const categorySettingsStatus = document.querySelector("#category-settings-status");
const categorySettingsRow = document.querySelector("#category-settings-row");
const categorySettingsAdd = document.querySelector("#category-settings-add");
const categorySettingsClose = document.querySelector("#category-settings-close");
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
const board = document.querySelector(".board");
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
const listTabs = navigation.querySelector(".view-tabs");
const editableListContainer = document.querySelector("#editable-lists");
const listAdd = document.querySelector("#list-add");
const listDialog = document.querySelector("#list-dialog");
const listForm = document.querySelector("#list-form");
const listNameInput = document.querySelector("#list-name");
const listEditField = document.querySelector("#list-edit-field");
const listEditSelection = document.querySelector("#list-edit-selection");
const listCancel = document.querySelector("#list-cancel");
const listMenu = document.querySelector("#list-menu");
const listMenuTrigger = document.querySelector("#list-menu-trigger");
const listRename = document.querySelector("#list-rename");
const listOrder = document.querySelector("#list-order");
const listOrderDialog = document.querySelector("#list-order-dialog");
const listOrderItems = document.querySelector("#list-order-items");
const listOrderStatus = document.querySelector("#list-order-status");
const listOrderClose = document.querySelector("#list-order-close");
const listDelete = document.querySelector("#list-delete");
const listDeleteDialog = document.querySelector("#list-delete-dialog");
const listDeleteDetail = document.querySelector("#list-delete-detail");
const listDeleteSelection = document.querySelector("#list-delete-selection");
const listDeleteForm = document.querySelector("#list-delete-form");
const listDeleteCancel = document.querySelector("#list-delete-cancel");
const deleteCompleted = document.querySelector("#delete-completed");
const deleteCompletedDialog = document.querySelector("#delete-completed-dialog");
const deleteCompletedForm = document.querySelector("#delete-completed-form");
const deleteCompletedDetail = document.querySelector("#delete-completed-detail");
const deleteCompletedCancel = document.querySelector("#delete-completed-cancel");
const taskFilters = document.querySelector("#task-filters");
const filters = [...taskFilters.querySelectorAll("[data-filter]")];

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
let completedPendingDeletion;
let categoryPendingDeletion;
let taskPendingEdit;
let categoryPendingRename;
let taskDragging = false;
let listSwipe;

function listName(id) {
  return lists.find((list) => list.id === id)?.name;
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
    const name = document.createElement("span");
    name.className = "list-name";
    name.textContent = list.name;
    button.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight");
    button.append(name);
    button.addEventListener("keydown", (event) => {
      if (!event.altKey) return;
      const direction = ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1
        : ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : 0;
      if (!direction) return;
      event.preventDefault();
      moveListBy(list, direction, () => {
        [...editableListContainer.children].find((item) => item.dataset.view === list.id)?.focus();
      });
    });
    return button;
  }));
}

function moveListBy(list, direction, onSuccess) {
  const index = lists.findIndex((item) => item.id === list.id);
  const neighbor = index < 0 ? undefined : lists[index + direction];
  if (!neighbor) return;

  mutate({ action: "moveList", id: list.id, targetId: neighbor.id, position: direction < 0 ? "before" : "after" }, () => {
    renderState();
    revealActiveList();
    const position = lists.findIndex((item) => item.id === list.id) + 1;
    const message = `${list.name} 목록을 ${position}번째로 옮겼어요.`;
    if (listOrderDialog.open) {
      listOrderDialog.querySelector(".dialog-error")?.remove();
      listOrderStatus.textContent = message;
    } else {
      announcement.textContent = message;
    }
    onSuccess();
  });
}

function renderListOrder(focusId, direction) {
  const rows = lists.map((list, index) => {
    const row = document.createElement("li");
    row.dataset.listId = list.id;
    const name = document.createElement("span");
    name.className = "list-name";
    name.textContent = list.name;
    const controls = document.createElement("div");
    controls.className = "list-order-controls";
    for (const [step, label, icon] of [[-1, "위로", "↑"], [1, "아래로", "↓"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "text-button";
      button.dataset.step = step;
      button.textContent = icon;
      button.title = label;
      button.setAttribute("aria-label", `${list.name} ${label} 이동`);
      button.disabled = !lists[index + step];
      button.addEventListener("click", () => {
        moveListBy(list, step, () => {
          if (listOrderDialog.open) renderListOrder(list.id, step);
        });
      });
      controls.append(button);
    }
    row.append(name, controls);
    return row;
  });
  listOrderItems.replaceChildren(...rows);
  if (focusId) {
    const row = rows.find((item) => item.dataset.listId === focusId);
    const button = row?.querySelector(`[data-step="${direction}"]:enabled`) ?? row?.querySelector("button:enabled");
    (button ?? listOrderClose).focus();
  }
}

function setView(view, filter = "active") {
  currentView = view;
  currentFilter = filter;
  listMenu.hidePopover();
  render();
  revealActiveList();
}

function revealActiveList() {
  if (currentView && listTabs.scrollWidth > listTabs.clientWidth) {
    const bounds = listTabs.getBoundingClientRect();
    const active = tabs.querySelector('[aria-current="true"]').getBoundingClientRect();
    if (active.left < bounds.left) listTabs.scrollLeft += active.left - bounds.left - 4;
    else if (active.right > bounds.right) listTabs.scrollLeft += active.right - bounds.right + 4;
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
    renderAfterTaskChange(row, ".task-menu > summary");
    const name = categories.find((category) => category.id === categoryId)?.name ?? "미분류 할 일";
    announcement.textContent = `${task.title}: ${name}(으)로 이동했어요.`;
  });
}

function openMoveDialog(task, row) {
  if (mutating || document.querySelector("dialog[open]")) return;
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
  row.querySelector(".task-menu > summary").focus({ preventScroll: true });
  moveDialog.showModal();
}

function createTaskMenu(task, row, canMove) {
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
  actions.append(edit);
  if (canMove) {
    const move = document.createElement("button");
    move.type = "button";
    move.className = "text-button";
    move.textContent = "이동";
    move.setAttribute("aria-haspopup", "dialog");
    move.setAttribute("aria-controls", "move-dialog");
    move.addEventListener("click", () => {
      if (mutating) return;
      menu.open = false;
      openMoveDialog(task, row);
    });
    actions.append(move);
  }
  actions.append(remove);
  menu.append(trigger, actions);
  return menu;
}

function enableTaskDrag(surface, task, row) {
  function startGesture(startEvent, startPoint, touch) {
    if (mutating || taskDragging) return;

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const startX = startPoint.clientX;
    const startY = startPoint.clientY;
    let x = startX;
    let y = startY;
    let timer;
    let frame;
    let preview;
    let topInset = 0;
    let destinations = [];
    let target;
    let moved = false;

    function updatePreview() {
      preview.style.left = `${Math.max(4, Math.min(x + 12, innerWidth - preview.offsetWidth - 4))}px`;
      preview.style.top = `${Math.max(4, y - preview.offsetHeight - 12)}px`;
      const next = document.elementFromPoint(x, y)?.closest("[data-category-id]");
      const destination = destinations.includes(next) ? next : undefined;
      if (target === destination) return;
      target?.classList.remove("drop-target");
      destination?.classList.add("drop-target");
      target = destination;
    }

    function scrollAtEdge() {
      if (!row.isConnected) {
        finish();
        return;
      }
      const edge = Math.min(64, innerHeight / 4);
      const topEdge = topInset + edge;
      const offset = y < topEdge ? y - topEdge : Math.max(0, y - innerHeight + edge);
      if (moved && offset && target !== uncategorizedDrop) {
        window.scrollBy(0, Math.sign(offset) * Math.min(18, Math.ceil(Math.abs(offset) / 5)));
        updatePreview();
      }
      frame = requestAnimationFrame(scrollAtEdge);
    }

    function beginDrag() {
      if (!row.isConnected || mutating || taskDragging) {
        finish();
        return;
      }
      taskDragging = true;
      listSwipe = undefined;
      topInset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      row.classList.add("dragging");
      destinations = [...groups.children].filter((group) =>
        group.matches("[data-category-id]") && group.dataset.categoryId !== task.categoryId
      );
      if (task.categoryId && !destinations.some((group) => group.dataset.categoryId === "")) {
        uncategorizedDrop.hidden = false;
        destinations.push(uncategorizedDrop);
      }
      destinations.forEach((destination) => destination.classList.add("drop-available"));
      preview = document.createElement("span");
      preview.className = "drag-preview";
      preview.textContent = task.title;
      preview.setAttribute("aria-hidden", "true");
      document.body.append(preview);
      updatePreview();
      frame = requestAnimationFrame(scrollAtEdge);
    }

    function move(event, point) {
      x = point.clientX;
      y = point.clientY;
      if (Math.hypot(x - startX, y - startY) >= (touch ? 10 : 6)) {
        moved = true;
        if (!preview) {
          if (touch) finish();
          else beginDrag();
        }
      }
      if (!preview) return;
      if (event.cancelable) event.preventDefault();
      updatePreview();
    }

    function finish(event, point) {
      clearTimeout(timer);
      listeners.abort();
      if (!preview) return;
      if (point) {
        if (event.cancelable) event.preventDefault();
        x = point.clientX;
        y = point.clientY;
        updatePreview();
      }
      cancelAnimationFrame(frame);
      destinations.forEach((destination) => destination.classList.remove("drop-available", "drop-target"));
      uncategorizedDrop.hidden = true;
      preview.remove();
      row.classList.remove("dragging");
      taskDragging = false;
      if (!point || !row.isConnected) return;
      if (moved && target) moveTask(task, row, target.dataset.categoryId);
      else if (touch && !moved) openMoveDialog(task, row);
    }

    window.addEventListener("blur", () => finish(), options);
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") finish();
    }, options);
    if (touch) {
      timer = setTimeout(beginDrag, 500);
      window.addEventListener("touchstart", (event) => {
        if (event.touches.length > 1) finish();
      }, options);
      window.addEventListener("touchmove", (event) => move(event, event.touches[0]), { ...options, passive: false });
      window.addEventListener("touchend", (event) => finish(event, event.changedTouches[0]), { ...options, passive: false });
      window.addEventListener("touchcancel", () => finish(), options);
      surface.addEventListener("contextmenu", (event) => event.preventDefault(), options);
    } else {
      window.addEventListener("pointermove", (event) => {
        if (event.pointerId === startEvent.pointerId) move(event, event);
      }, options);
      window.addEventListener("pointerup", (event) => {
        if (event.pointerId === startEvent.pointerId) finish(event, event);
      }, options);
      window.addEventListener("pointercancel", () => finish(), options);
    }
  }

  surface.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" && event.isPrimary && event.button === 0) {
      startGesture(event, event, false);
    }
  });
  surface.addEventListener("touchstart", (event) => {
    if (event.touches.length === 1) startGesture(event, event.touches[0], true);
  }, { passive: true });
}

function createTaskRow(task) {
  const row = document.createElement("li");
  row.className = "task";
  row.dataset.id = task.id;

  const content = document.createElement("div");
  content.className = "task-content";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.setAttribute("aria-label", task.title);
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

  content.append(checkbox, text);
  row.append(content);

  const canMove = categories.some((category) => category.scope === task.scope);
  if (canMove) {
    text.classList.add("movable-task-text");
    enableTaskDrag(text, task, row);
  }

  row.append(createTaskMenu(task, row, canMove));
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
  }

  const name = listName(currentView);
  pageTitle.textContent = name ?? "내 할 일";
  taskFilters.hidden = !name;
  taskPanel.hidden = !name;
  emptyLists.hidden = Boolean(name);
  listRename.hidden = !name;
  listDelete.hidden = !name;
  listOrder.hidden = lists.length < 2;
  const visibleTasks = tasks.filter((task) => task.scope === currentView);
  floatingAddActions.hidden = currentFilter !== "active";
  floatingDeleteActions.hidden = currentFilter !== "done" || !visibleTasks.some((task) => task.done);
  floatingTrigger.hidden = !name || (floatingAddActions.hidden && floatingDeleteActions.hidden);
  for (const button of filters) {
    button.setAttribute("aria-pressed", String(button.dataset.filter === currentFilter));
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
function positionFloatingMenu() {
  const bounds = floatingTrigger.getBoundingClientRect();
  floatingMenu.style.setProperty("--menu-right", `${document.documentElement.clientWidth - bounds.right}px`);
  floatingMenu.style.setProperty("--menu-bottom", `${document.documentElement.clientHeight - bounds.bottom}px`);
}

floatingTrigger.addEventListener("click", () => {
  if (mutating) return;
  floatingTrigger.focus({ preventScroll: true });
  positionFloatingMenu();
  floatingMenu.showModal();
});
window.addEventListener("resize", () => {
  if (floatingMenu.open) positionFloatingMenu();
});
floatingClose.addEventListener("click", () => floatingMenu.close());
floatingMenu.addEventListener("click", (event) => {
  if (event.target === floatingMenu) floatingMenu.close();
});

taskToggle.addEventListener("click", () => {
  floatingMenu.close();
  form.reset();
  input.setCustomValidity("");
  taskDialog.querySelector(".dialog-error")?.remove();
  taskDialog.showModal();
});
taskCancel.addEventListener("click", () => taskDialog.close());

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

function openCategoryDeleteDialog(category) {
  if (mutating) return;
  const count = tasks.filter((task) => task.categoryId === category.id && task.scope === category.scope).length;
  categoryPendingDeletion = category;
  categoryDeleteDetail.textContent = count
    ? `‘${category.name}’을 삭제하면 할 일 ${count}개가 미분류로 이동해요.`
    : `‘${category.name}’ 카테고리를 삭제할까요?`;
  categoryDeleteDialog.querySelector(".dialog-error")?.remove();
  categoryDeleteDialog.showModal();
}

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
    const message = `${category.name} 카테고리를 삭제했어요.`;
    if (categorySettings.open) {
      renderCategorySettings();
      categorySettingsAdd.focus();
      categorySettingsStatus.textContent = message;
    } else {
      announcement.textContent = message;
    }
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
  mutate({ action: "addTask", id: newId(), title, scope }, () => {
    collapsedGroups.delete(`${scope}:`);
    taskDialog.close();
    renderState();
    announcement.textContent = "할 일을 추가했어요.";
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
  const id = pending?.id ?? newId();
  mutate(pending ? { action: "renameCategory", id, name } : { action: "addCategory", id, name, scope }, () => {
    categoryDialog.close();
    renderState();
    const message = pending ? "카테고리 이름을 변경했어요." : `${name} 카테고리를 추가했어요.`;
    if (categorySettings.open) {
      renderCategorySettings(id, "rename");
      categorySettingsStatus.textContent = message;
    } else {
      announcement.textContent = message;
    }
  });
});

function renderCategorySettings(focusId, focusAction) {
  const items = categories.filter((category) => category.scope === currentView);
  const rows = items.map((category, index) => {
    const row = categorySettingsRow.content.firstElementChild.cloneNode(true);
    row.dataset.categoryId = category.id;
    row.querySelector(".category-settings-name").textContent = category.name;
    for (const [action, label] of [["up", "위로 이동"], ["down", "아래로 이동"], ["rename", "이름 변경"], ["delete", "삭제"]]) {
      row.querySelector(`[data-action="${action}"]`).setAttribute("aria-label", `${category.name} ${label}`);
    }
    row.querySelector('[data-action="up"]').disabled = index === 0;
    row.querySelector('[data-action="down"]').disabled = index === items.length - 1;
    return row;
  });
  categorySettingsItems.replaceChildren(...rows);
  categorySettingsItems.hidden = items.length === 0;
  categorySettingsEmpty.hidden = items.length > 0;
  if (focusId) {
    const row = rows.find((item) => item.dataset.categoryId === focusId);
    (row?.querySelector(`[data-action="${focusAction}"]:enabled`) ??
      row?.querySelector("button:enabled") ?? categorySettingsAdd).focus();
  }
}

categoryToggle.addEventListener("click", () => {
  if (mutating) return;
  floatingMenu.close();
  categorySettings.querySelector(".dialog-error")?.remove();
  categorySettingsStatus.textContent = "";
  renderCategorySettings();
  categorySettings.showModal();
});
categorySettingsClose.addEventListener("click", () => categorySettings.close());
categorySettingsAdd.addEventListener("click", () => {
  categorySettingsAdd.focus();
  openCategoryDialog();
});
categorySettingsItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || mutating) return;
  const items = categories.filter((category) => category.scope === currentView);
  const index = items.findIndex((category) => category.id === button.closest("li").dataset.categoryId);
  const category = items[index];
  if (!category) return;
  button.focus();
  const action = button.dataset.action;
  if (action === "rename") {
    openCategoryDialog(category);
  } else if (action === "delete") {
    openCategoryDeleteDialog(category);
  } else {
    const up = action === "up";
    const neighbor = items[index + (up ? -1 : 1)];
    if (!neighbor) return;
    mutate({ action: "moveCategory", id: category.id, targetId: neighbor.id, position: up ? "before" : "after" }, () => {
      renderState();
      if (!categorySettings.open) return;
      categorySettings.querySelector(".dialog-error")?.remove();
      renderCategorySettings(category.id, action);
      categorySettingsStatus.textContent = `${category.name} 카테고리 순서를 변경했어요.`;
    });
  }
});

navigation.addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (!button || button.dataset.view === currentView) return;
  navigateToList(button.dataset.view);
});

function navigateToList(view) {
  setView(view);
  window.scrollTo(0, 0);
}

board.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "touch") return;
  listSwipe = undefined;
  if (!event.isPrimary || !currentView || mutating || taskDragging ||
      event.target.closest("button, input, a, summary, .item-menu-options")) return;
  listSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY, view: currentView };
});

board.addEventListener("pointercancel", (event) => {
  if (event.pointerId === listSwipe?.id) listSwipe = undefined;
});

board.addEventListener("pointerup", (event) => {
  if (event.pointerId !== listSwipe?.id) return;
  const { x, y, view } = listSwipe;
  listSwipe = undefined;
  if (view !== currentView || mutating || taskDragging) return;
  const horizontal = event.clientX - x;
  const vertical = event.clientY - y;
  if (Math.abs(horizontal) < 56 || Math.abs(horizontal) < Math.abs(vertical) * 1.5) return;
  const index = lists.findIndex((list) => list.id === view);
  const next = lists[index + (horizontal < 0 ? 1 : -1)];
  if (next) {
    navigateToList(next.id);
    announcement.textContent = `${next.name} 목록`;
  }
});

function populateListSelection(selection) {
  selection.replaceChildren(...lists.map((list) => new Option(list.name, list.id)));
  selection.value = currentView;
}

function updateListEditName() {
  listNameInput.value = listName(listEditSelection.value) ?? "";
  listNameInput.setCustomValidity("");
  listDialog.querySelector(".dialog-error")?.remove();
}

function openListDialog(editing = false) {
  if (mutating) return;
  listForm.reset();
  listEditField.hidden = !editing;
  listEditSelection.disabled = !editing;
  listDialog.querySelector("h2").textContent = editing ? "목록 수정" : "목록 추가";
  listForm.querySelector('[type="submit"]').textContent = editing ? "저장" : "추가";
  listNameInput.setCustomValidity("");
  listDialog.querySelector(".dialog-error")?.remove();
  if (editing) {
    populateListSelection(listEditSelection);
    updateListEditName();
  }
  listDialog.showModal();
}

function positionListMenu() {
  const trigger = listMenuTrigger.getBoundingClientRect();
  const tabs = listTabs.getBoundingClientRect();
  listMenu.style.setProperty("--list-menu-top", `${trigger.bottom + 4}px`);
  listMenu.style.setProperty("--list-menu-edge", `${Math.min(trigger.right, tabs.right)}px`);
}

listMenu.addEventListener("beforetoggle", (event) => {
  if (event.newState === "open") positionListMenu();
});
listTabs.addEventListener("scroll", () => listMenu.hidePopover());
window.addEventListener("resize", () => listMenu.hidePopover());

listAdd.addEventListener("click", () => {
  if (mutating) return;
  listMenu.hidePopover();
  listMenuTrigger.focus({ preventScroll: true });
  openListDialog();
});
emptyListAdd.addEventListener("click", () => openListDialog());
listRename.addEventListener("click", () => {
  if (!lists.length || mutating) return;
  listMenu.hidePopover();
  listMenuTrigger.focus({ preventScroll: true });
  openListDialog(true);
});
listCancel.addEventListener("click", () => listDialog.close());
listEditSelection.addEventListener("change", updateListEditName);
listNameInput.addEventListener("input", () => listNameInput.setCustomValidity(""));
listForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = listNameInput.value.trim();
  const editing = !listEditSelection.disabled;
  const pending = editing ? lists.find((list) => list.id === listEditSelection.value) : undefined;
  if (editing && !pending) return;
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

listOrder.addEventListener("click", () => {
  if (mutating || lists.length < 2) return;
  listMenu.hidePopover();
  listOrderDialog.querySelector(".dialog-error")?.remove();
  listOrderStatus.textContent = "";
  renderListOrder();
  listMenuTrigger.focus({ preventScroll: true });
  listOrderDialog.showModal();
});
listOrderClose.addEventListener("click", () => listOrderDialog.close());

listDelete.addEventListener("click", () => {
  if (!lists.length || mutating) return;
  listMenu.hidePopover();
  listMenuTrigger.focus({ preventScroll: true });
  populateListSelection(listDeleteSelection);
  updateListDeleteDetail();
  listDeleteDialog.querySelector(".dialog-error")?.remove();
  listDeleteDialog.showModal();
});

function updateListDeleteDetail() {
  const id = listDeleteSelection.value;
  const count = tasks.filter((task) => task.scope === id).length;
  listDeleteDetail.textContent = `‘${listName(id)}’ 목록의 할 일 ${count}개와 카테고리가 모두 삭제돼요. 삭제한 내용은 되돌릴 수 없어요.`;
}

listDeleteSelection.addEventListener("change", updateListDeleteDetail);
listDeleteCancel.addEventListener("click", () => listDeleteDialog.close());
listDeleteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const list = lists.find((item) => item.id === listDeleteSelection.value);
  if (list) deleteList(list);
});

deleteCompleted.addEventListener("click", () => {
  if (mutating || floatingDeleteActions.hidden) return;
  const id = currentView;
  const taskIds = tasks.filter((task) => task.scope === id && task.done).map((task) => task.id);
  floatingMenu.close();
  completedPendingDeletion = { id, taskIds };
  deleteCompletedDetail.textContent = `‘${listName(id)}’ 목록의 완료 항목 ${taskIds.length}개를 삭제할까요? 삭제한 항목은 되돌릴 수 없어요.`;
  deleteCompletedDialog.querySelector(".dialog-error")?.remove();
  deleteCompletedDialog.showModal();
});

deleteCompletedCancel.addEventListener("click", () => deleteCompletedDialog.close());
deleteCompletedDialog.addEventListener("close", () => {
  completedPendingDeletion = undefined;
});
deleteCompletedForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!completedPendingDeletion) return;
  mutate({ action: "deleteCompletedTasks", ...completedPendingDeletion }, () => {
    deleteCompletedDialog.close();
    renderState();
    if (floatingTrigger.hidden) filters.find((button) => button.dataset.filter === currentFilter)?.focus();
    announcement.textContent = "완료 항목 삭제를 마쳤어요.";
  });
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
  if (workspace.hidden || document.hidden || mutating || refreshing || taskDragging || document.querySelector("dialog[open]")) return;
  const stateAtStart = stateGeneration;
  refreshing = true;
  try {
    const state = await request("state");
    if (stateAtStart !== stateGeneration || taskDragging || document.querySelector("dialog[open]")) return;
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
start();
