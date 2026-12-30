const storageKey = "task-flow.tasks.v1";
const viewStorageKey = "task-flow.view.v1";
const defaultPinEmoji = "⭐";
const pinEmojiChoices = ["⭐", "📌", "📝", "📋", "📁", "📚", "💡", "💻", "💼", "📅", "📞", "✉️", "🏠", "🛒", "💳", "💰", "🚗", "✈️", "🎯", "🚀", "❤️", "💙", "🌿", "☀️", "🌙", "🍀", "🔥", "✨", "🎁", "🎵", "🏃", "💪", "☕", "🍎", "😊", "👀", "🔔", "🔑", "🧩", "✅", "⚠️", "❗"];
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
const sectionActions = document.querySelector("#section-actions");
const sectionAdd = document.querySelector("#section-add");
const sectionEdit = document.querySelector("#section-edit");
const categorySettings = document.querySelector("#category-settings");
const categorySettingsItems = document.querySelector("#category-settings-items");
const categorySettingsEmpty = document.querySelector("#category-settings-empty");
const categorySettingsStatus = document.querySelector("#category-settings-status");
const categorySettingsRow = document.querySelector("#category-settings-row");
const categorySettingsClose = document.querySelector("#category-settings-close");
const categorySettingsSave = document.querySelector("#category-settings-save");
const categoryDialog = document.querySelector("#category-dialog");
const categoryForm = document.querySelector("#category-form");
const categoryInput = document.querySelector("#category-input");
const categoryCancel = document.querySelector("#category-cancel");
const categoryDeleteDialog = document.querySelector("#category-delete-dialog");
const categoryDeleteForm = document.querySelector("#category-delete-form");
const categoryDeleteDetail = document.querySelector("#category-delete-detail");
const categoryDeleteCancel = document.querySelector("#category-delete-cancel");
const moveDialog = document.querySelector("#move-dialog");
const moveTaskName = document.querySelector("#move-task-name");
const moveOptions = document.querySelector("#move-options");
const moveCancel = document.querySelector("#move-cancel");
const pinEmojiDialog = document.querySelector("#pin-emoji-dialog");
const pinEmojiForm = document.querySelector("#pin-emoji-form");
const pinEmojiOptions = document.querySelector("#pin-emoji-options");
const pinEmojiInput = document.querySelector("#pin-emoji-input");
const pinEmojiCancel = document.querySelector("#pin-emoji-cancel");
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
const listAddTrigger = document.querySelector("#list-add-trigger");
const listDialog = document.querySelector("#list-dialog");
const listForm = document.querySelector("#list-form");
const listNameInput = document.querySelector("#list-name");
const listCancel = document.querySelector("#list-cancel");
const listContextMenu = document.querySelector("#list-context-menu");
const listContextPreview = document.querySelector("#list-context-preview");
const listContextRename = document.querySelector("#list-context-rename");
const listContextDelete = document.querySelector("#list-context-delete");
const listDeleteDialog = document.querySelector("#list-delete-dialog");
const listDeleteDetail = document.querySelector("#list-delete-detail");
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
let pinEmojiTarget;
let sectionDrag;
let sectionOrderAtOpen = [];
let sectionNameSave;
let savingSectionOrder = false;
let taskDragging = false;
let listSwipe;
let rowSwipe;
let openSwipeRow;
let suppressSwipeClick;
let cancelListPress;
let suppressListClick = false;

// iOS can create a selection even after a pointer event is cancelled. Keep
// selection suppressed for the lifetime of a reorder gesture only.
const dragSelectionLocks = new Set();
function lockDragSelection(signal) {
  const root = document.documentElement;
  const clearSelection = () => {
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed) selection.removeAllRanges();
  };
  const preventSelection = (event) => {
    if (event.cancelable) event.preventDefault();
    clearSelection();
  };
  dragSelectionLocks.add(signal);
  root.classList.add("drag-selection-locked");
  clearSelection();
  document.addEventListener("selectstart", preventSelection, { capture: true, signal });
  document.addEventListener("dragstart", preventSelection, { capture: true, signal });
  document.addEventListener("contextmenu", preventSelection, { capture: true, signal });
  document.addEventListener("selectionchange", clearSelection, { signal });
  signal.addEventListener("abort", () => {
    clearSelection();
    dragSelectionLocks.delete(signal);
    if (!dragSelectionLocks.size) root.classList.remove("drag-selection-locked");
  }, { once: true });
}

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
    const actions = modal.querySelector(".dialog-actions");
    if (actions) actions.before(error);
    else modal.querySelector(".dialog-form").append(error);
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
  cancelListPress?.();
  editableListContainer.replaceChildren(...lists.map((list) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.view = list.id;
    const name = document.createElement("span");
    name.className = "list-name";
    name.textContent = list.name;
    button.setAttribute("aria-keyshortcuts", "Shift+F10 ContextMenu Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight");
    button.append(name);
    button.addEventListener("keydown", (event) => {
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        openListContext(button);
        return;
      }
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

  moveList(list, neighbor.id, direction < 0 ? "before" : "after", () => {
    revealActiveList();
    onSuccess();
  });
}

function moveList(list, targetId, position, onSuccess) {
  mutate({ action: "moveList", id: list.id, targetId, position }, () => {
    renderState();
    const number = lists.findIndex((item) => item.id === list.id) + 1;
    announcement.textContent = `${list.name} 목록을 ${number}번째로 옮겼어요.`;
    onSuccess?.();
  });
}

function startListPress(button, start, touch) {
  if (mutating || cancelListPress) return;

  const tabs = [...editableListContainer.children];
  const originalIndex = tabs.indexOf(button);
  const otherTabs = tabs.filter((tab) => tab !== button);
  const list = lists[originalIndex];
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let x = start.clientX;
  let y = start.clientY;
  let held = false;
  let moved = false;
  let preview;
  let target;
  let position;
  let frame;
  const timer = setTimeout(begin, 500);

  function updateTarget(bounds = listTabs.getBoundingClientRect()) {
    target?.removeAttribute("data-drop-position");
    target = undefined;
    if (!moved || x < bounds.left || x > bounds.right || y < bounds.top - 16 || y > bounds.bottom + 16) return;

    const next = otherTabs.findIndex((tab) => {
      const rect = tab.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    });
    const index = next === -1 ? otherTabs.length : next;
    if (index === originalIndex) return;
    position = index < originalIndex ? "before" : "after";
    target = otherTabs[position === "before" ? index : index - 1];
    target.dataset.dropPosition = position;
  }

  function scrollAtEdge() {
    const bounds = listTabs.getBoundingClientRect();
    const edge = Math.min(36, bounds.width / 4);
    if (moved && x >= bounds.left && x <= bounds.right && y >= bounds.top - 16 && y <= bounds.bottom + 16) {
      const offset = x < bounds.left + edge ? x - bounds.left - edge : Math.max(0, x - bounds.right + edge);
      if (offset) {
        listTabs.scrollLeft += Math.sign(offset) * Math.ceil(Math.abs(offset) / 4);
        updateTarget(bounds);
      }
    }
    frame = requestAnimationFrame(scrollAtEdge);
  }

  function updatePreview() {
    preview.style.left = `${Math.max(4, Math.min(x - preview.offsetWidth / 2, innerWidth - preview.offsetWidth - 4))}px`;
    preview.style.top = `${Math.min(y + 20, innerHeight - preview.offsetHeight - 4)}px`;
  }

  function begin() {
    if (mutating) {
      finish();
      return;
    }
    suppressListClick = true;
    held = true;
    button.classList.add("list-held");
  }

  function showDragPreview() {
    button.classList.replace("list-held", "list-dragging");
    preview = document.createElement("span");
    preview.className = "drag-preview list-drag-preview";
    preview.textContent = list.name;
    preview.setAttribute("aria-hidden", "true");
    document.body.append(preview);
    frame = requestAnimationFrame(scrollAtEdge);
  }

  function move(event, point) {
    x = point.clientX;
    y = point.clientY;
    const distance = Math.hypot(x - start.clientX, y - start.clientY);
    if (!held) {
      if (distance >= (touch ? 10 : 6)) {
        if (!touch) suppressListClick = true;
        finish();
      }
      return;
    }
    if (event.cancelable) event.preventDefault();
    moved ||= distance >= 6;
    if (!moved || !otherTabs.length) return;
    if (!preview) showDragPreview();
    updatePreview();
    updateTarget();
  }

  function finish(event, point) {
    if (held && point) move(event, point);
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    listeners.abort();
    cancelListPress = undefined;
    preview?.remove();
    button.classList.remove("list-held", "list-dragging");
    target?.removeAttribute("data-drop-position");
    if (point && target) {
      const restoreFocus = document.activeElement === button;
      moveList(list, target.dataset.view, position, () => {
        if (restoreFocus && document.activeElement === document.body) {
          [...editableListContainer.children].find((tab) => tab.dataset.view === list.id)?.focus({ preventScroll: true });
        }
      });
    } else if (point && held && !moved) {
      openListContext(button);
    }
  }

  cancelListPress = finish;
  window.addEventListener("blur", () => finish(), options);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") finish();
  }, options);

  if (touch) {
    const findTouch = (points) => [...points].find((point) => point.identifier === start.identifier);
    window.addEventListener("touchstart", (event) => {
      if (event.touches.length > 1) finish();
    }, options);
    window.addEventListener("touchmove", (event) => {
      const point = findTouch(event.touches);
      if (point) move(event, point);
    }, { ...options, passive: false });
    window.addEventListener("touchend", (event) => {
      const point = findTouch(event.changedTouches);
      if (point) finish(event, point);
    }, { ...options, passive: false });
    window.addEventListener("touchcancel", () => finish(), options);
  } else {
    window.addEventListener("pointermove", (event) => {
      if (event.pointerId === start.pointerId) move(event, event);
    }, options);
    window.addEventListener("pointerup", (event) => {
      if (event.pointerId === start.pointerId) finish(event, event);
    }, options);
    window.addEventListener("pointercancel", (event) => {
      if (event.pointerId === start.pointerId) finish();
    }, options);
  }
}

navigation.addEventListener("pointerdown", () => {
  suppressListClick = false;
}, { capture: true });
navigation.addEventListener("click", (event) => {
  if (suppressListClick && event.detail > 0) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, { capture: true });
editableListContainer.addEventListener("pointerdown", (event) => {
  const button = event.target.closest("[data-view]");
  if (button && event.pointerType !== "touch" && event.isPrimary && event.button === 0) {
    startListPress(button, event, false);
  }
});
editableListContainer.addEventListener("touchstart", (event) => {
  const button = event.target.closest("[data-view]");
  if (button && event.touches.length === 1) startListPress(button, event.touches[0], true);
}, { passive: true });
editableListContainer.addEventListener("contextmenu", (event) => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  event.preventDefault();
  if (!cancelListPress && event.pointerType !== "touch") openListContext(button);
});

function openListContext(button) {
  if (mutating || !button.isConnected || listContextMenu.open) return;
  cancelListPress?.();
  const id = button.dataset.view;
  const name = listName(id);
  const tab = button.getBoundingClientRect();
  const strip = listTabs.getBoundingClientRect();
  const left = Math.max(4, tab.left, strip.left);
  const right = Math.min(innerWidth - 4, tab.right, strip.right);
  if (right <= left) return;

  listContextMenu.dataset.listId = id;
  listContextMenu.setAttribute("aria-label", `${name} 목록 작업`);
  listContextPreview.textContent = name;
  listContextPreview.style.left = `${left}px`;
  listContextPreview.style.top = `${tab.top}px`;
  listContextPreview.style.width = `${right - left}px`;
  listContextPreview.style.lineHeight = `${tab.height}px`;
  button.focus({ preventScroll: true });
  listContextMenu.showModal();
  const center = (left + right) / 2;
  const width = listContextMenu.offsetWidth;
  const height = listContextMenu.offsetHeight;
  listContextMenu.style.left = `${Math.max(12, Math.min(center - width / 2, innerWidth - width - 12))}px`;
  listContextMenu.style.top = `${Math.max(8, Math.min(tab.bottom + 8, innerHeight - height - 8))}px`;
}

let pressedListBackdrop = false;
listContextMenu.addEventListener("pointerdown", (event) => {
  pressedListBackdrop = event.target === listContextMenu;
});
listContextMenu.addEventListener("click", (event) => {
  if (pressedListBackdrop && event.target === listContextMenu) listContextMenu.close();
});
listContextMenu.addEventListener("close", () => { pressedListBackdrop = false; });
window.addEventListener("resize", () => listContextMenu.close());
listContextRename.addEventListener("click", () => {
  listContextMenu.close();
  const id = listContextMenu.dataset.listId;
  openListDialog(id, [...editableListContainer.children].find((tab) => tab.dataset.view === id));
});
listContextDelete.addEventListener("click", () => {
  listContextMenu.close();
  openListDeleteDialog(listContextMenu.dataset.listId);
});

function setView(view, filter = "active") {
  currentView = view;
  currentFilter = filter;
  render();
  revealActiveList();
}

function revealActiveList() {
  if (currentView && listTabs.scrollWidth > listTabs.clientWidth) {
    const bounds = listTabs.getBoundingClientRect();
    const active = listTabs.querySelector('[aria-current="true"]').getBoundingClientRect();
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
    item.dataset.id === id && item.closest("details").open
  );
  const originalGroup = [...groups.children].find((item) => item.dataset.group === groupId);
  const groupRows = originalGroup?.querySelectorAll(".task");
  const nearbyRow = groupRows?.[index] ?? groupRows?.[groupRows.length - 1];
  const nextControl = (updatedRow ?? nearbyRow)?.querySelector(control)
    ?? originalGroup?.querySelector("summary")
    ?? filters.find((button) => button.dataset.filter === currentFilter);
  nextControl.focus();
}

function moveTask(task, row, categoryId, afterMove, placement) {
  return mutate({ action: "moveTask", id: task.id, categoryId, ...placement }, () => {
    if (moveDialog.open) moveDialog.close();
    collapsedGroups.delete(`${task.scope}:${categoryId}`);
    renderAfterTaskChange(row, ".task-title");
    afterMove?.();
    const name = categories.find((category) => category.id === categoryId)?.name ?? "미분류 할 일";
    announcement.textContent = categoryId === task.categoryId
      ? `${task.title}: 순서를 변경했어요.`
      : `${task.title}: ${name}(으)로 이동했어요.`;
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
  row.querySelector(".task-title").focus({ preventScroll: true });
  moveDialog.showModal();
}

function editTaskTitle(task, row, titleButton) {
  if (mutating || taskDragging) return;

  const editor = document.createElement("span");
  editor.className = "task-title task-title-editor";
  editor.contentEditable = "plaintext-only";
  editor.setAttribute("role", "textbox");
  editor.setAttribute("aria-label", "할 일 제목");
  editor.setAttribute("enterkeyhint", "done");
  editor.textContent = task.title;
  titleButton.hidden = true;
  titleButton.after(editor);
  editor.focus();
  document.getSelection()?.collapse(editor, editor.childNodes.length);

  let saving = false;
  let closed = false;

  function closeEditor(restoreFocus) {
    if (closed) return;
    closed = true;
    editor.remove();
    titleButton.hidden = false;
    if (restoreFocus) titleButton.focus();
  }

  async function saveTitle(restoreFocus) {
    if (saving || closed || !editor.isConnected) return;
    const title = editor.innerText.replace(/\s*[\r\n]+\s*/g, " ").trim();
    if (!title || title.length > 160) {
      announcement.textContent = "할 일 제목을 1~160자로 입력해 주세요.";
      if (!restoreFocus) closeEditor(false);
      return;
    }
    if (title === task.title) {
      closeEditor(restoreFocus);
      return;
    }

    saving = true;
    await mutate({ action: "editTask", id: task.id, title }, () => {
      if (restoreFocus && editor === document.activeElement) renderAfterTaskChange(row, ".task-title");
      else renderState();
      announcement.textContent = "할 일 제목을 저장했어요.";
    });
    saving = false;
  }

  editor.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      saveTitle(true);
    } else if (event.key === "Escape" && !saving) {
      event.preventDefault();
      closeEditor(true);
    }
  });
  editor.addEventListener("blur", () => saveTitle(false));
}

function createTaskDropSlots(destination, task, height) {
  const details = destination.querySelector("details");
  const list = details?.open ? details.querySelector(".task-list") : null;
  const allRows = list ? [...list.querySelectorAll(".task")] : [];
  const originalIndex = allRows.findIndex((row) => row.dataset.id === task.id);
  const rows = allRows.filter((row) => row.dataset.id !== task.id);
  const slots = [];
  function addSlot(next, placement) {
    const gap = document.createElement(list ? "li" : "div");
    gap.className = "task-drop-gap";
    gap.setAttribute("aria-hidden", "true");
    gap.style.setProperty("--task-drop-height", `${height}px`);
    if (list) list.insertBefore(gap, next ?? null);
    else destination.append(gap);
    slots.push({ gap, placement });
  }
  if (rows.length) {
    for (const row of rows) addSlot(row, { targetId: row.dataset.id, position: "before" });
    addSlot(null, { targetId: rows[rows.length - 1].dataset.id, position: "after" });
  } else {
    // A collapsed section has one visible drop position: the top of its matching tasks.
    const first = tasks.find((item) => item.scope === task.scope && item.done === task.done &&
      item.categoryId === destination.dataset.categoryId && item.id !== task.id);
    addSlot(null, first ? { targetId: first.id, position: "before" } : undefined);
  }
  return { rows, slots, originalSlot: slots[originalIndex] };
}

function taskDropSlotAtY(dropSlots, y) {
  if (!dropSlots) return undefined;
  const { rows, slots } = dropSlots;
  const index = rows.findIndex((row) => {
    const bounds = row.getBoundingClientRect();
    return y < bounds.top + bounds.height / 2;
  });
  return slots[index < 0 ? slots.length - 1 : index];
}

function enableTaskDrag(surface, task, row) {
  let dragged = false;

  function startGesture(startEvent, startPoint, touch) {
    dragged = false;
    if (mutating || taskDragging || openSwipeRow?.surface.contains(surface)) return;

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    lockDragSelection(listeners.signal);
    const startX = startPoint.clientX;
    const startY = startPoint.clientY;
    let x = startX;
    let y = startY;
    let timer;
    let frame;
    let preview;
    let previewOffsetX = 0;
    let previewOffsetY = 0;
    let topInset = 0;
    let destinations = [];
    const dropSlots = new Map();
    let target;
    let targetSlot;
    let originalSlot;
    let moved = false;
    let held = false;

    function updatePreview() {
      preview.style.left = `${Math.max(8, Math.min(x - previewOffsetX, innerWidth - preview.offsetWidth - 8))}px`;
      preview.style.top = `${Math.max(4, Math.min(y - previewOffsetY, innerHeight - preview.offsetHeight - 4))}px`;
      const next = document.elementFromPoint(x, y)?.closest("[data-category-id]");
      const destination = destinations.includes(next) ? next : undefined;
      const slot = taskDropSlotAtY(dropSlots.get(destination), y);
      if (target !== destination) {
        target?.classList.remove("drop-target");
        destination?.classList.add("drop-target");
        target = destination;
      }
      if (targetSlot !== slot) {
        targetSlot?.gap.classList.remove("is-active");
        slot?.gap.classList.add("is-active");
        targetSlot = slot;
      }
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
      if (!row.isConnected || mutating || taskDragging || rowSwipe?.tracking) {
        finish();
        return;
      }
      taskDragging = true;
      dragged = true;
      held = true;
      listSwipe = undefined;
    }

    function showDrag() {
      topInset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const bounds = row.getBoundingClientRect();
      row.classList.add("dragging");
      destinations = [...groups.children].filter((group) => group.matches("[data-category-id]"));
      if (task.categoryId && !destinations.some((group) => group.dataset.categoryId === "")) {
        uncategorizedDrop.hidden = false;
        destinations.push(uncategorizedDrop);
      }
      for (const destination of destinations) {
        if (destination !== uncategorizedDrop) dropSlots.set(destination, createTaskDropSlots(destination, task, bounds.height));
      }
      // Replace the lifted row with a single moving gap, including in its own section.
      target = row.closest(".category-group");
      originalSlot = dropSlots.get(target)?.originalSlot;
      targetSlot = originalSlot;
      targetSlot?.gap.classList.add("is-active");
      target?.classList.add("drop-target");
      preview = document.createElement("div");
      preview.className = "drag-preview task-drag-preview";
      const width = Math.max(1, Math.min(bounds.width, 420, innerWidth - 16));
      preview.style.width = `${width}px`;
      previewOffsetX = Math.max(0, Math.min(width, (startX - bounds.left) * width / Math.max(1, bounds.width)));
      previewOffsetY = Math.max(0, startY - bounds.top);
      const check = document.createElement("span");
      check.className = `task-drag-preview-check${task.pinned ? " pinned" : task.done ? " checked" : ""}`;
      if (task.pinned) check.textContent = task.emoji || defaultPinEmoji;
      const title = document.createElement("span");
      title.className = "task-drag-preview-title";
      title.textContent = task.title;
      preview.append(check, title);
      preview.setAttribute("aria-hidden", "true");
      document.body.append(preview);
      frame = requestAnimationFrame(scrollAtEdge);
    }

    function move(event, point) {
      x = point.clientX;
      y = point.clientY;
      if (Math.hypot(x - startX, y - startY) >= (touch ? 10 : 6)) {
        moved = true;
        if (!held) {
          if (touch) {
            finish();
            return;
          }
          beginDrag();
        }
      }
      if (!held) return;
      if (event.cancelable) event.preventDefault();
      if (moved) {
        if (!preview) showDrag();
        updatePreview();
      }
    }

    function finish(event, point) {
      clearTimeout(timer);
      listeners.abort();
      if (!held) return;
      if (point) {
        if (event.cancelable) event.preventDefault();
        x = point.clientX;
        y = point.clientY;
        if (preview) updatePreview();
      }
      cancelAnimationFrame(frame);
      taskDragging = false;
      function cleanup() {
        destinations.forEach((destination) => destination.classList.remove("drop-target"));
        for (const { slots } of dropSlots.values()) slots.forEach(({ gap }) => gap.remove());
        uncategorizedDrop.hidden = true;
        preview?.remove();
        row.classList.remove("dragging");
      }
      if (point && row.isConnected && moved && target &&
          (target.dataset.categoryId !== task.categoryId || (targetSlot && targetSlot !== originalSlot && targetSlot.placement))) {
        const categoryId = target.dataset.categoryId;
        // Keep the open space and lifted card visible while saving the move.
        moveTask(task, row, categoryId, () => {
          cleanup();
          const updatedRow = [...groups.querySelectorAll(".task")].find((item) => item.dataset.id === task.id);
          if (updatedRow && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            updatedRow.animate?.([
              { opacity: .65, transform: "translateY(-5px)" },
              { opacity: 1, transform: "translateY(0)" },
            ], { duration: 180, easing: "ease-out" });
          }
        }, targetSlot?.placement).then((saved) => { if (!saved) cleanup(); });
      } else {
        cleanup();
        if (point && row.isConnected && touch && !moved &&
            (task.categoryId || categories.some((category) => category.scope === task.scope))) {
          openMoveDialog(task, row);
        }
      }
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

  surface.addEventListener("click", (event) => {
    if (dragged && event.detail > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
  surface.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" && event.isPrimary && event.button === 0) {
      startGesture(event, event, false);
    }
  });
  surface.addEventListener("touchstart", (event) => {
    if (event.touches.length === 1) startGesture(event, event.touches[0], true);
  }, { passive: true });
}

function setOpenSwipeRow(row) {
  if (openSwipeRow === row) return;
  if (openSwipeRow) {
    openSwipeRow.owner.classList.remove("swipe-open");
    openSwipeRow.buttons.forEach((button) => { button.tabIndex = -1; });
  }
  openSwipeRow = row;
  if (row) {
    row.owner.classList.add("swipe-open");
    row.buttons.forEach((button) => { button.tabIndex = 0; });
  }
}

function finishRowSwipe(commit, x) {
  if (!rowSwipe) return;
  const { row, startX, startOpen, tracking } = rowSwipe;
  rowSwipe = undefined;
  if (!tracking) return;
  row.owner.classList.remove("swipe-tracking");
  row.owner.style.removeProperty("--swipe-offset");
  row.owner.style.removeProperty("--swipe-progress");
  if (!commit) return;
  suppressSwipeClick = row.surface;
  const distance = x - startX;
  const shouldOpen = startOpen ? distance < 20 : distance <= -20;
  setOpenSwipeRow(shouldOpen ? row : undefined);
}

function enableSwipeDelete(owner, surface, label, onDelete, pinOption) {
  owner.classList.add("swipe-delete");
  const shortcutTarget = surface.querySelector(".task-title") ?? surface;
  shortcutTarget.setAttribute("aria-keyshortcuts", "Shift+F10 ContextMenu");
  const action = document.createElement("button");
  action.type = "button";
  action.className = "swipe-delete-button";
  action.textContent = "삭제";
  action.setAttribute("aria-label", `${label} 삭제`);
  action.tabIndex = -1;
  action.addEventListener("click", onDelete);
  let actionArea = action;
  const buttons = [action];
  if (pinOption) {
    owner.classList.add("swipe-with-pin");
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "swipe-pin-button";
    pin.textContent = pinOption.pinned ? "고정 해제" : "고정";
    pin.setAttribute("aria-label", `${label} ${pin.textContent}`);
    if (!pinOption.pinned) pin.setAttribute("aria-haspopup", "dialog");
    pin.tabIndex = -1;
    pin.addEventListener("click", pinOption.toggle);
    actionArea = document.createElement("div");
    actionArea.className = "swipe-actions";
    actionArea.append(pin, action);
    buttons.unshift(pin);
  }
  owner.append(actionArea);
  const row = { owner, surface, action: actionArea, buttons };

  surface.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1 || mutating || event.target.closest(".task-title-editor")) return;
    const touch = event.changedTouches[0];
    rowSwipe = {
      row,
      touchId: touch.identifier,
      startX: touch.clientX,
      startY: touch.clientY,
      startOpen: openSwipeRow === row,
      tracking: false,
    };
  }, { passive: true });
  surface.addEventListener("keydown", (event) => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    if (mutating || event.target.closest(".task-title-editor")) return;
    event.preventDefault();
    setOpenSwipeRow(row);
    buttons[0].focus({ preventScroll: true });
  });
}

document.addEventListener("pointerdown", (event) => {
  suppressSwipeClick = undefined;
  if (event.target.closest("dialog[open]")) return;
  if (openSwipeRow && !openSwipeRow.surface.contains(event.target) && !openSwipeRow.action.contains(event.target)) {
    setOpenSwipeRow();
  }
}, { capture: true });
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
  finishRowSwipe(false);
  if (openSwipeRow) {
    const { surface, action } = openSwipeRow;
    if (action.contains(document.activeElement)) {
      (surface.querySelector(".task-title") ?? surface).focus({ preventScroll: true });
    }
    setOpenSwipeRow();
  }
});
groups.addEventListener("click", (event) => {
  if (event.detail === 0) return;
  if (suppressSwipeClick?.contains(event.target) || openSwipeRow?.surface.contains(event.target)) {
    if (!suppressSwipeClick) setOpenSwipeRow();
    event.preventDefault();
    event.stopPropagation();
  }
}, { capture: true });
document.addEventListener("touchstart", (event) => {
  if (event.touches.length > 1) finishRowSwipe(false);
}, { capture: true, passive: true });
groups.addEventListener("touchmove", (event) => {
  if (!rowSwipe) return;
  const touch = [...event.changedTouches].find((point) => point.identifier === rowSwipe.touchId);
  if (!touch) return;
  const { row, startX, startY, startOpen } = rowSwipe;
  if (taskDragging || mutating || !row.owner.isConnected) {
    finishRowSwipe(false);
    return;
  }
  const x = touch.clientX - startX;
  const y = touch.clientY - startY;
  if (!rowSwipe.tracking) {
    const horizontal = Math.abs(x);
    const vertical = Math.abs(y);
    if (vertical >= 10 && vertical > horizontal * 1.25) {
      finishRowSwipe(false);
      return;
    }
    if (horizontal < 8 || horizontal < vertical * 1.1) return;
    if (!startOpen && x > 0) {
      finishRowSwipe(false);
      return;
    }
    rowSwipe.tracking = true;
    row.owner.classList.add("swipe-tracking");
    listSwipe = undefined;
  }
  if (event.cancelable) event.preventDefault();
  const width = row.action.offsetWidth;
  const offset = Math.max(-width, Math.min(0, x - (startOpen ? width : 0)));
  row.owner.style.setProperty("--swipe-offset", `${offset}px`);
  row.owner.style.setProperty("--swipe-progress", String(width ? -offset / width : 0));
}, { capture: true, passive: false });
groups.addEventListener("touchend", (event) => {
  if (!rowSwipe) return;
  const touch = [...event.changedTouches].find((point) => point.identifier === rowSwipe.touchId);
  if (!touch) return;
  if (rowSwipe.tracking && event.cancelable) event.preventDefault();
  finishRowSwipe(true, touch.clientX);
}, { passive: false });
groups.addEventListener("touchcancel", () => finishRowSwipe(false));
window.addEventListener("blur", () => finishRowSwipe(false));

function createTaskRow(task) {
  const row = document.createElement("li");
  row.className = "task";
  row.dataset.id = task.id;

  const content = document.createElement("div");
  content.className = "task-content swipe-content";
  let marker;
  if (task.pinned) {
    row.classList.add("task-pinned");
    marker = document.createElement("button");
    marker.type = "button";
    marker.className = "task-pin-marker";
    marker.textContent = task.emoji || defaultPinEmoji;
    marker.setAttribute("aria-label", `${task.title} 이모지 변경`);
    marker.setAttribute("aria-haspopup", "dialog");
    marker.addEventListener("click", () => openPinEmojiDialog(task, row));
  } else {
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
    marker = checkbox;
  }

  const title = document.createElement("button");
  title.type = "button";
  title.className = "task-title";
  title.textContent = task.title;
  if (task.pinned) title.setAttribute("aria-label", `${task.title}, 고정된 항목`);
  const text = document.createElement("span");
  text.className = "task-text";
  text.append(title);

  content.append(marker, text);
  row.append(content);
  enableSwipeDelete(row, content, task.title, () => {
    mutate({ action: "deleteTask", id: task.id }, () => {
      renderAfterTaskChange(row, ".task-title");
      announcement.textContent = `${task.title} 할 일을 삭제했어요.`;
    });
  }, {
    pinned: task.pinned,
    toggle: () => {
      if (!task.pinned) {
        openPinEmojiDialog(task, row);
        return;
      }
      mutate({ action: "setPinned", id: task.id, pinned: false }, () => {
        renderAfterTaskChange(row, ".task-title");
        announcement.textContent = `${task.title}: 고정 해제했어요.`;
      });
    },
  });

  const canMove = categories.some((category) => category.scope === task.scope) ||
    tasks.some((item) => item.id !== task.id && item.scope === task.scope && item.categoryId === task.categoryId && item.done === task.done);
  if (canMove) {
    title.classList.add("movable-task-text");
    enableTaskDrag(title, task, row);
  }

  title.addEventListener("click", () => editTaskTitle(task, row, title));
  return row;
}

function createGroup(category, groupTasks) {
  const key = `${currentView}:${category?.id ?? ""}`;
  const group = document.createElement("div");
  group.className = "category-group";
  group.dataset.group = key;
  group.dataset.categoryId = category?.id ?? "";
  group.dataset.scope = category?.scope ?? "";
  const details = document.createElement("details");
  details.open = !collapsedGroups.has(key);
  details.addEventListener("toggle", () => {
    if (!group.isConnected) return;
    if (details.open) collapsedGroups.delete(key);
    else collapsedGroups.add(key);
  });

  const summary = document.createElement("summary");
  const name = document.createElement("span");
  name.className = "group-name";
  name.textContent = category?.name ?? "미분류 할 일";
  const heading = document.createElement("span");
  heading.className = "group-heading swipe-content";
  heading.append(name);
  summary.append(heading);
  details.append(summary);
  group.append(details);
  if (category) enableSwipeDelete(group, summary, category.name, () => openCategoryDeleteDialog(category));

  const visibleTasks = groupTasks.filter(matchesStatus);
  if (visibleTasks.length) {
    const list = document.createElement("ul");
    list.className = "task-list";
    list.append(...visibleTasks.map(createTaskRow));
    details.append(list);
  } else if (currentFilter === "done") {
    const empty = document.createElement("p");
    empty.className = "group-empty";
    empty.textContent = emptyMessages[currentFilter];
    details.append(empty);
  }
  return group;
}

function render() {
  finishRowSwipe(false);
  setOpenSwipeRow();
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

const visualViewport = window.visualViewport;
if (visualViewport) {
  const rootStyle = document.documentElement.style;
  function positionDialogs() {
    rootStyle.setProperty("--dialog-viewport-top", `${visualViewport.offsetTop}px`);
    rootStyle.setProperty("--dialog-viewport-height", `${visualViewport.height}px`);
  }
  visualViewport.addEventListener("resize", positionDialogs);
  visualViewport.addEventListener("scroll", positionDialogs);
  positionDialogs();
}

function showEntryDialog(dialog, field, opener, menu) {
  const root = document.documentElement;
  if (root.classList.contains("entry-dialog-open")) return;
  const view = currentView;
  const scrollX = window.scrollX;
  const scrollY = Math.max(0, window.scrollY);
  const tabsX = listTabs.scrollLeft;
  const bounds = workspace.getBoundingClientRect();
  const pageTop = Math.max(0, -bounds.top);
  const touch = root.hasAttribute("data-touch-input") || window.matchMedia("(pointer: coarse)").matches;
  const properties = {
    "--entry-page-left": `${bounds.left}px`,
    "--entry-page-width": `${bounds.width}px`,
    "--entry-page-height": `${window.innerHeight}px`,
    "--entry-page-bottom": getComputedStyle(workspace).marginBottom,
  };
  for (const [key, value] of Object.entries(properties)) root.style.setProperty(key, value);
  root.classList.add("entry-dialog-open");
  workspace.scrollTop = pageTop;

  dialog.addEventListener("close", () => {
    root.classList.remove("entry-dialog-open");
    for (const key of Object.keys(properties)) root.style.removeProperty(key);
    workspace.scrollTop = 0;
    if (currentView === view) {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      listTabs.scrollLeft = tabsX;
      window.scrollTo(scrollX, scrollY);
    } else {
      // Adding a new list deliberately navigates to it.
      window.scrollTo(0, 0);
    }
  }, { once: true });

  if (menu?.open) menu.close();
  dialog.showModal();
  // Let touch users open the keyboard by tapping the field, not as a side
  // effect of displaying the modal. Keep desktop keyboard entry immediate.
  if (touch || !field) dialog.querySelector("h2").focus({ preventScroll: true });
  else field.focus({ preventScroll: true });
  workspace.scrollTop = pageTop;
  listTabs.scrollLeft = tabsX;
  return { touch };
}

function openPinEmojiDialog(task, row) {
  if (mutating || taskDragging || document.querySelector("dialog[open]")) return;
  pinEmojiTarget = { task, row };
  pinEmojiForm.reset();
  pinEmojiDialog.querySelector(".dialog-error")?.remove();
  const currentEmoji = task.pinned ? (task.emoji || defaultPinEmoji) : "";
  const choices = currentEmoji && !pinEmojiChoices.includes(currentEmoji)
    ? [currentEmoji, ...pinEmojiChoices] : pinEmojiChoices;
  pinEmojiOptions.replaceChildren(...choices.map((emoji) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = emoji;
    button.setAttribute("aria-label", `${emoji} 선택`);
    button.setAttribute("aria-pressed", String(emoji === currentEmoji));
    button.addEventListener("click", () => savePinEmoji(emoji));
    return button;
  }));
  const opener = row.querySelector(task.pinned ? ".task-pin-marker" : ".task-title");
  setOpenSwipeRow();
  opener?.focus({ preventScroll: true });
  // The picker opens without activating the iPhone keyboard.
  showEntryDialog(pinEmojiDialog, null, opener);
}

function savePinEmoji(emoji) {
  if (mutating || !pinEmojiTarget || !pinEmojiDialog.open) return;
  const { task, row } = pinEmojiTarget;
  return mutate({ action: "setPinned", id: task.id, pinned: true, emoji: emoji.trim() }, () => {
    pinEmojiDialog.close();
    renderAfterTaskChange(row, ".task-title");
    announcement.textContent = `${task.title}: ${task.pinned ? "이모지를 변경했어요." : "고정했어요."}`;
  });
}

pinEmojiForm.addEventListener("submit", (event) => {
  event.preventDefault();
  savePinEmoji(pinEmojiInput.value);
});
pinEmojiCancel.addEventListener("click", () => { if (!mutating) pinEmojiDialog.close(); });
pinEmojiDialog.addEventListener("cancel", (event) => { if (mutating) event.preventDefault(); });
pinEmojiDialog.addEventListener("close", () => { pinEmojiTarget = undefined; });

taskToggle.addEventListener("click", () => {
  if (mutating) return;
  form.reset();
  input.setCustomValidity("");
  taskDialog.querySelector(".dialog-error")?.remove();
  showEntryDialog(taskDialog, input, floatingTrigger, floatingMenu);
});
taskCancel.addEventListener("click", () => taskDialog.close());

moveCancel.addEventListener("click", () => moveDialog.close());
categoryInput.addEventListener("input", () => categoryInput.setCustomValidity(""));

function openCategoryDeleteDialog(category) {
  if (mutating) return;
  const count = tasks.filter((task) => task.categoryId === category.id && task.scope === category.scope).length;
  categoryPendingDeletion = category;
  categoryDeleteDetail.textContent = count
    ? `‘${category.name}’을 삭제하면 할 일 ${count}개가 미분류로 이동해요.`
    : `‘${category.name}’ 섹션을 삭제할까요?`;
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
    const groupIndex = [...groups.children].findIndex((group) => group.dataset.categoryId === category.id);
    categoryDeleteDialog.close();
    collapsedGroups.delete(`${category.scope}:${category.id}`);
    collapsedGroups.delete(`${category.scope}:`);
    renderState();
    const message = `${category.name} 섹션을 삭제했어요.`;
    const nextGroup = groups.children[groupIndex] ?? groups.children[groupIndex - 1];
    const nextControl = nextGroup?.querySelector("summary") ?? filters.find((button) => button.dataset.filter === currentFilter);
    nextControl.focus({ preventScroll: true });
    announcement.textContent = message;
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

function openCategoryDialog() {
  if (mutating) return;
  categoryForm.reset();
  categoryInput.setCustomValidity("");
  categoryDialog.querySelector(".dialog-error")?.remove();
  showEntryDialog(categoryDialog, categoryInput, floatingTrigger, floatingMenu);
}
categoryCancel.addEventListener("click", () => categoryDialog.close());

categoryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = categoryInput.value.trim();
  const scope = currentView;
  if (!name) {
    categoryInput.setCustomValidity("섹션 이름을 입력해 주세요.");
    categoryInput.reportValidity();
    return;
  }
  if (categories.some((category) => category.scope === scope && category.name === name)) {
    categoryInput.setCustomValidity("이 목록에 같은 이름의 섹션이 있어요.");
    categoryInput.reportValidity();
    return;
  }

  const id = newId();
  mutate({ action: "addCategory", id, name, scope }, () => {
    categoryDialog.close();
    renderState();
    announcement.textContent = `${name} 섹션을 추가했어요.`;
  });
});

function labelSectionRow(row, name) {
  row.querySelector('[data-action="rename"]').textContent = name;
  row.querySelector('[data-action="move"]').setAttribute("aria-label", `${name} 순서 이동`);
}

function renderCategorySettings() {
  const items = categories.filter((category) => category.scope === currentView);
  sectionOrderAtOpen = items.map((category) => category.id);
  const rows = items.map((category) => {
    const row = categorySettingsRow.content.firstElementChild.cloneNode(true);
    row.dataset.categoryId = category.id;
    labelSectionRow(row, category.name);
    row.querySelector('[data-action="move"]').disabled = items.length < 2;
    return row;
  });
  categorySettingsItems.replaceChildren(...rows);
  categorySettingsItems.hidden = items.length === 0;
  categorySettingsEmpty.hidden = items.length > 0;
}

function editSectionName(row, title, category) {
  const openEditor = categorySettingsItems.querySelector(".section-name-editor");
  if (openEditor) {
    openEditor.focus();
    return;
  }
  const editor = document.createElement("input");
  editor.className = "category-settings-name section-name-editor";
  editor.setAttribute("aria-label", "섹션 이름");
  editor.maxLength = 40;
  editor.enterKeyHint = "done";
  editor.value = category.name;
  title.hidden = true;
  title.after(editor);
  editor.focus();
  editor.setSelectionRange(editor.value.length, editor.value.length);
  let saving = false;
  let closed = false;

  function closeEditor(restoreFocus) {
    if (closed) return;
    closed = true;
    editor.remove();
    title.hidden = false;
    if (restoreFocus) title.focus();
  }

  async function saveName(restoreFocus) {
    if (saving || closed || !editor.isConnected) return;
    const name = editor.value.trim();
    if (name === category.name) {
      closeEditor(restoreFocus);
      return;
    }
    const duplicate = categories.some((item) => item.scope === category.scope && item.id !== category.id && item.name === name);
    if (!name || duplicate) {
      editor.setCustomValidity(duplicate ? "이 목록에 같은 이름의 섹션이 있어요." : "섹션 이름을 입력해 주세요.");
      if (restoreFocus) editor.reportValidity();
      else closeEditor(false);
      return;
    }
    saving = true;
    sectionNameSave = mutate({ action: "renameCategory", id: category.id, name }, () => {
      labelSectionRow(row, name);
      closeEditor(restoreFocus && editor === document.activeElement);
      renderState();
      categorySettings.querySelector(".dialog-error")?.remove();
      categorySettingsStatus.textContent = "섹션 이름을 변경했어요.";
    });
    await sectionNameSave;
    sectionNameSave = undefined;
    saving = false;
  }

  editor.addEventListener("input", () => editor.setCustomValidity(""));
  editor.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      saveName(true);
    } else if (event.key === "Escape" && !saving) {
      event.preventDefault();
      closeEditor(true);
    }
  });
  editor.addEventListener("blur", () => saveName(false));
}

function setSectionActionsExpanded(expanded) {
  categoryToggle.setAttribute("aria-expanded", String(expanded));
  sectionActions.hidden = !expanded;
}

categoryToggle.addEventListener("click", () => {
  setSectionActionsExpanded(sectionActions.hidden);
});
floatingMenu.addEventListener("close", () => setSectionActionsExpanded(false));
sectionAdd.addEventListener("click", () => {
  if (mutating) return;
  openCategoryDialog();
});
sectionEdit.addEventListener("click", () => {
  if (mutating) return;
  floatingMenu.close();
  categorySettings.querySelector(".dialog-error")?.remove();
  categorySettingsStatus.textContent = "";
  categorySettings.dataset.scope = currentView;
  renderCategorySettings();
  categorySettings.showModal();
});
categorySettingsClose.addEventListener("click", () => {
  if (!savingSectionOrder) categorySettings.close();
});
categorySettings.addEventListener("cancel", (event) => {
  if (savingSectionOrder) event.preventDefault();
});
categorySettingsSave.addEventListener("click", async () => {
  if (sectionDrag || savingSectionOrder) return;
  if (sectionNameSave && !(await sectionNameSave)) return;
  if (mutating || !categorySettings.open) return;
  const order = [...categorySettingsItems.children].map((row) => row.dataset.categoryId);
  if (order.every((id, index) => id === sectionOrderAtOpen[index])) {
    categorySettings.close();
    return;
  }
  savingSectionOrder = true;
  categorySettingsSave.disabled = true;
  categorySettingsClose.disabled = true;
  await mutate({
    action: "reorderCategories",
    id: categorySettings.dataset.scope,
    order,
    originalOrder: sectionOrderAtOpen,
  }, () => {
    categorySettings.close();
    renderState();
    announcement.textContent = "섹션 순서를 저장했어요.";
  });
  categorySettingsSave.disabled = false;
  categorySettingsClose.disabled = false;
  savingSectionOrder = false;
});
categorySettingsItems.addEventListener("click", (event) => {
  const title = event.target.closest('[data-action="rename"]');
  if (!title || mutating || sectionDrag) return;
  const row = title.closest("li");
  const category = categories.find((item) => item.id === row.dataset.categoryId);
  if (category) editSectionName(row, title, category);
});

function announceSectionPosition(row) {
  const position = [...categorySettingsItems.children].indexOf(row) + 1;
  const name = row.querySelector('[data-action="rename"]').textContent;
  categorySettingsStatus.textContent = `${name} 섹션을 ${position}번째로 옮겼어요.`;
}

categorySettingsItems.addEventListener("keydown", (event) => {
  if (mutating || sectionDrag || !event.target.matches('[data-action="move"]')) return;
  const row = event.target.closest("li");
  const up = event.key === "ArrowUp" && row.previousElementSibling;
  const down = event.key === "ArrowDown" && row.nextElementSibling;
  if (!up && !down) return;
  event.preventDefault();
  categorySettingsItems.insertBefore(row, up || down.nextElementSibling);
  event.target.focus();
  announceSectionPosition(row);
});

function startSectionDrag(event, point, touch) {
  const handle = event.target.closest('[data-action="move"]');
  if (!handle || handle.disabled || mutating || sectionDrag ||
      categorySettingsItems.querySelector(".section-name-editor")) return;
  // On iOS, cancelling touchstart (not only pointerdown) prevents the native
  // long-press selection gesture. Only the dedicated handle consumes touch.
  if (event.cancelable) event.preventDefault();
  const row = handle.closest("li");
  const pointerId = touch ? point.identifier : point.pointerId;
  const startY = point.clientY;
  const initialNext = row.nextElementSibling;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let pointerY = startY;
  let frame;
  let dragging = false;
  lockDragSelection(listeners.signal);
  handle.focus({ preventScroll: true });
  if (!touch) categorySettingsItems.setPointerCapture(pointerId);

  function placeRow() {
    const target = [...categorySettingsItems.children].find((item) => {
      if (item === row) return false;
      const bounds = item.getBoundingClientRect();
      return pointerY < bounds.top + bounds.height / 2;
    });
    if ((target ?? null) !== row.nextElementSibling) categorySettingsItems.insertBefore(row, target ?? null);
  }

  function scrollAtEdge() {
    const bounds = categorySettingsItems.getBoundingClientRect();
    const edge = 32;
    const offset = pointerY < bounds.top + edge ? pointerY - bounds.top - edge : Math.max(0, pointerY - bounds.bottom + edge);
    if (offset) {
      categorySettingsItems.scrollTop += Math.sign(offset) * Math.min(12, Math.ceil(Math.abs(offset) / 4));
      placeRow();
    }
    frame = requestAnimationFrame(scrollAtEdge);
  }

  function finish(commit) {
    listeners.abort();
    cancelAnimationFrame(frame);
    if (!touch && categorySettingsItems.hasPointerCapture(pointerId)) categorySettingsItems.releasePointerCapture(pointerId);
    sectionDrag = undefined;
    row.classList.remove("section-dragging");
    if (!dragging || row.nextElementSibling === initialNext) return;
    if (!commit) {
      categorySettingsItems.insertBefore(row, initialNext);
    } else {
      announceSectionPosition(row);
    }
    handle.focus({ preventScroll: true });
  }

  sectionDrag = { finish };
  function move(event, point) {
    if (event.cancelable) event.preventDefault();
    pointerY = point.clientY;
    if (!dragging) {
      if (Math.abs(pointerY - startY) < 6) return;
      dragging = true;
      row.classList.add("section-dragging");
      frame = requestAnimationFrame(scrollAtEdge);
    }
    placeRow();
  }
  function end(event, point) {
    if (event.cancelable) event.preventDefault();
    if (dragging) {
      pointerY = point.clientY;
      placeRow();
    }
    finish(true);
  }
  window.addEventListener("blur", () => finish(false), options);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") finish(false);
  }, options);
  if (touch) {
    const findTouch = (points) => [...points].find((point) => point.identifier === pointerId);
    window.addEventListener("touchstart", (event) => {
      if (event.touches.length > 1) finish(false);
    }, options);
    window.addEventListener("touchmove", (event) => {
      const point = findTouch(event.changedTouches);
      if (point) move(event, point);
    }, { ...options, passive: false });
    window.addEventListener("touchend", (event) => {
      const point = findTouch(event.changedTouches);
      if (point) end(event, point);
    }, { ...options, passive: false });
    window.addEventListener("touchcancel", () => finish(false), options);
  } else {
    categorySettingsItems.addEventListener("pointermove", (event) => {
      if (event.pointerId === pointerId) move(event, event);
    }, options);
    categorySettingsItems.addEventListener("pointerup", (event) => {
      if (event.pointerId === pointerId) end(event, event);
    }, options);
    categorySettingsItems.addEventListener("pointercancel", (event) => {
      if (event.pointerId === pointerId) finish(false);
    }, options);
    categorySettingsItems.addEventListener("lostpointercapture", (event) => {
      if (event.pointerId === pointerId) finish(false);
    }, options);
  }
}

categorySettingsItems.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "touch" && event.isPrimary && event.button === 0) startSectionDrag(event, event, false);
});
categorySettingsItems.addEventListener("touchstart", (event) => {
  if (event.touches.length === 1) startSectionDrag(event, event.changedTouches[0], true);
}, { passive: false });
categorySettingsItems.addEventListener("contextmenu", (event) => {
  if (event.target.closest('[data-action="move"]')) event.preventDefault();
});
categorySettings.addEventListener("close", () => {
  sectionDrag?.finish(false);
  refresh();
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
      event.target.closest("button:not(.task-title), input, a, summary, .task-title-editor")) return;
  listSwipe = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    view: currentView,
    overTask: Boolean(event.target.closest(".task-content")),
  };
});

board.addEventListener("pointercancel", (event) => {
  if (event.pointerId === listSwipe?.id) listSwipe = undefined;
});

board.addEventListener("pointerup", (event) => {
  if (event.pointerId !== listSwipe?.id) return;
  const { x, y, view, overTask } = listSwipe;
  listSwipe = undefined;
  if (view !== currentView || mutating || taskDragging) return;
  const horizontal = event.clientX - x;
  const vertical = event.clientY - y;
  if (overTask && horizontal < 0) return;
  if (Math.abs(horizontal) < 56 || Math.abs(horizontal) < Math.abs(vertical) * 1.5) return;
  const index = lists.findIndex((list) => list.id === view);
  const next = lists[index + (horizontal < 0 ? 1 : -1)];
  if (next) {
    navigateToList(next.id);
    announcement.textContent = `${next.name} 목록`;
  }
});

function openListDialog(id = "", opener = listAddTrigger) {
  const name = listName(id);
  if (mutating || (id && !name)) return;
  listForm.reset();
  listDialog.dataset.listId = id;
  listDialog.querySelector("h2").textContent = id ? "목록 이름 변경" : "목록 추가";
  listForm.querySelector('[type="submit"]').textContent = id ? "저장" : "추가";
  listNameInput.value = name ?? "";
  listNameInput.setCustomValidity("");
  listDialog.querySelector(".dialog-error")?.remove();
  const opened = showEntryDialog(listDialog, listNameInput, opener);
  if (id && opened && !opened.touch) listNameInput.select();
}

listAddTrigger.addEventListener("click", () => openListDialog());
emptyListAdd.addEventListener("click", () => openListDialog("", emptyListAdd));
listCancel.addEventListener("click", () => listDialog.close());
listNameInput.addEventListener("input", () => listNameInput.setCustomValidity(""));
listForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = listNameInput.value.trim();
  const renameId = listDialog.dataset.listId;
  const pending = lists.find((list) => list.id === renameId);
  if (renameId && !pending) return;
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
      [...editableListContainer.children].find((tab) => tab.dataset.view === pending.id)?.focus({ preventScroll: true });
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

function openListDeleteDialog(id) {
  const name = listName(id);
  if (mutating || !name) return;
  listDeleteDialog.dataset.listId = id;
  const count = tasks.filter((task) => task.scope === id).length;
  listDeleteDetail.textContent = `‘${name}’ 목록의 할 일 ${count}개와 섹션이 모두 삭제돼요. 삭제한 내용은 되돌릴 수 없어요.`;
  listDeleteDialog.querySelector(".dialog-error")?.remove();
  listDeleteDialog.showModal();
}

listDeleteCancel.addEventListener("click", () => listDeleteDialog.close());
listDeleteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const list = lists.find((item) => item.id === listDeleteDialog.dataset.listId);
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
  if (workspace.hidden || document.hidden || mutating || refreshing || taskDragging || rowSwipe || openSwipeRow ||
      document.querySelector("dialog[open], .task-title-editor")) return;
  const stateAtStart = stateGeneration;
  refreshing = true;
  try {
    const state = await request("state");
    if (stateAtStart !== stateGeneration || taskDragging || rowSwipe || openSwipeRow ||
        document.querySelector("dialog[open], .task-title-editor")) return;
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
document.addEventListener("pointerdown", (event) => {
  document.documentElement.toggleAttribute("data-touch-input", event.pointerType === "touch");
}, { capture: true, passive: true });
document.addEventListener("keydown", (event) => {
  if (event.key === "Tab") document.documentElement.removeAttribute("data-touch-input");
}, { capture: true });
window.setInterval(refresh, 20000);
start();
