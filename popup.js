// Sound Schedule — popup logic

/** @typedef {import("./background").Schedule} Schedule */
// (The typedef above is just for editors; not required at runtime.)

const el = (sel) => document.querySelector(sel);
const listEl = el("#list");
const form = el("#schedule-form");
const idInput = el("#sched-id");
const labelInput = el("#label");
const urlInput = el("#url");
const openInput = el("#open");
const closeInput = el("#close");
const formTitle = el("#form-title");
const resetBtn = el("#reset");
const openStandaloneBtn = el("#open-standalone");

const params = new URLSearchParams(window.location.search);
const isStandalone = params.get("standalone") === "1";

async function openStandaloneWindow() {
  const popupUrl = browser.runtime.getURL("popup.html?standalone=1");
  const features = "popup=yes,width=420,height=640";
  let opened = false;
  if (browser.windows?.create) {
    try {
      await browser.windows.create({
        url: popupUrl,
        type: "popup",
        width: 420,
        height: 640
      });
      opened = true;
    } catch (err) {
      console.warn("browser.windows.create failed; falling back to window.open", err);
    }
  }
  if (!opened) {
    window.open(popupUrl, "_blank", features);
  }
  window.close();
}

if (openStandaloneBtn) {
  if (isStandalone) {
    openStandaloneBtn.remove();
  } else {
    openStandaloneBtn.addEventListener("click", openStandaloneWindow);
  }
}

async function getSchedules() {
  const { schedules } = await browser.storage.local.get({ schedules: [] });
  return Array.isArray(schedules) ? schedules : [];
}

async function saveSchedules(schedules) {
  await browser.storage.local.set({ schedules });
  // Nudge background to reschedule immediately (ignore if worker is asleep)
  await browser.runtime.sendMessage({ type: "reschedule" }).catch(() => {});
  return schedules; // <-- hand back the in-memory list we just saved
}

function validateUrl(u) {
  try {
    const parsed = new URL(u);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function byId(id) {
  return (x) => x.id === id;
}

function renderList(schedules) {
  listEl.innerHTML = "";

  if (!schedules.length) {
    const empty = document.createElement("div");
    empty.className = "sub";
    empty.style.opacity = "0.8";
    empty.textContent = "No schedules yet. Add one above.";
    listEl.appendChild(empty);
    return;
  }

  for (const s of schedules) {
    const item = document.createElement("div");
    item.className = "item";

    const meta = document.createElement("div");
    meta.className = "meta";

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = s.label?.trim() || new URL(s.url).hostname;
    title.title = "Click to open this URL now";
    title.addEventListener("click", async () => {
      try {
        await browser.tabs.create({ url: s.url, active: true });
      } catch (err) {
        console.error("Failed to open tab immediately:", err);
        alert("Could not open the URL right now. See console for details.");
      }
    });
    meta.appendChild(title);

    const sub = document.createElement("div");
    sub.className = "sub";
    const times = `Open ${s.openHHMM}${s.closeHHMM ? ` · Close ${s.closeHHMM}` : ""}`;
    sub.textContent = `${s.url} · ${times}`;
    meta.appendChild(sub);

    const controls = document.createElement("div");
    controls.className = "controls";

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = s.enabled ? "Enabled" : "Disabled";
    badge.style.opacity = s.enabled ? "1" : "0.6";
    controls.appendChild(badge);

    const toggleBtn = document.createElement("button");
    toggleBtn.textContent = s.enabled ? "Disable" : "Enable";
    toggleBtn.addEventListener("click", async () => {
      const list = await getSchedules();
      const idx = list.findIndex(byId(s.id));
      if (idx >= 0) {
        list[idx].enabled = !list[idx].enabled;
        await saveSchedules(list);
        await refresh();
      }
    });
    controls.appendChild(toggleBtn);

    const editBtn = document.createElement("button");
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => {
      idInput.value = s.id;
      labelInput.value = s.label || "";
      urlInput.value = s.url;
      openInput.value = s.openHHMM;
      closeInput.value = s.closeHHMM || "";
      formTitle.textContent = "Edit Schedule";
      urlInput.focus();
    });
    controls.appendChild(editBtn);

    const delBtn = document.createElement("button");
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", async () => {
      if (!confirm("Delete this schedule?")) return;
      const list = await getSchedules();
      const next = list.filter((x) => x.id !== s.id);
      await saveSchedules(next);
      await refresh();
    });
    controls.appendChild(delBtn);

    item.appendChild(meta);
    item.appendChild(controls);
    listEl.appendChild(item);
  }
}

async function refresh() {
  const schedules = await getSchedules();
  renderList(schedules);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = urlInput.value.trim();
  const label = labelInput.value.trim();
  const openHHMM = (openInput.value || "").trim();
  const closeHHMM = (closeInput.value || "").trim();
  const editingId = idInput.value || null;

  if (!validateUrl(url)) {
    alert("Please enter a valid http(s) URL.");
    return;
  }
  if (!/^\d{2}:\d{2}$/.test(openHHMM)) {
    alert("Please set a valid open time (HH:MM).");
    return;
  }
  if (closeHHMM && !/^\d{2}:\d{2}$/.test(closeHHMM)) {
    alert("Close time must be HH:MM or left blank.");
    return;
  }

  const schedules = await getSchedules();

  if (editingId) {
    // update
    const i = schedules.findIndex(byId(editingId));
    if (i >= 0) {
      schedules[i].label = label || undefined;
      schedules[i].url = url;
      schedules[i].openHHMM = openHHMM;
      schedules[i].closeHHMM = closeHHMM || undefined;
      // Keep enabled state as-is
    }
  } else {
    // add
    const id = crypto.randomUUID();
    schedules.push({
      id,
      label: label || undefined,
      url,
      openHHMM,
      closeHHMM: closeHHMM || undefined,
      enabled: true
    });
  }

  const next = await saveSchedules(schedules);  // write → message

  // Update the UI *now* using what we already have in memory
  renderList(next);

  // Reset form
  idInput.value = "";
  formTitle.textContent = "Add Schedule";
  form.reset();

  // (Optional) pull-from-storage refresh, harmless but not necessary right now. 
  // await refresh();
});

resetBtn.addEventListener("click", () => {
  idInput.value = "";
  formTitle.textContent = "Add Schedule";
});

document.addEventListener("DOMContentLoaded", refresh);

// Keep the list in sync if anything else updates schedules (other windows, etc.)
browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.schedules) return;
  const latest = changes.schedules.newValue || [];
  try {
    renderList(latest);
  } catch (e) {
    console.error("Render after storage change failed:", e);
  }
});
