(() => {
  const els = {
    frame: document.getElementById("canvas-frame"),
    archiveBanner: document.getElementById("archive-banner"),
    archiveBannerText: document.getElementById("archive-banner-text"),
    returnLiveBtn: document.getElementById("return-live-btn"),
    dockGen: document.getElementById("dock-gen"),
    dockTimer: document.getElementById("dock-timer"),
    dockCount: document.getElementById("dock-count"),
    openDrawerBtn: document.getElementById("open-drawer-btn"),
    closeDrawerBtn: document.getElementById("close-drawer-btn"),
    backdrop: document.getElementById("drawer-backdrop"),
    drawer: document.getElementById("side-drawer"),
    drawerGenLabel: document.getElementById("drawer-gen-label"),
    drawerTimer: document.getElementById("drawer-timer"),
    tabBtns: Array.from(document.querySelectorAll(".tab-btn")),
    panels: {
      queue: document.getElementById("panel-queue"),
      history: document.getElementById("panel-history"),
      sandbox: document.getElementById("panel-sandbox"),
    },
    tabQueueCount: document.getElementById("tab-queue-count"),
    tabHistoryCount: document.getElementById("tab-history-count"),
    toggleComposerBtn: document.getElementById("toggle-composer-btn"),
    pitchForm: document.getElementById("pitch-form"),
    pitchPrompt: document.getElementById("pitch-prompt"),
    pitchHandle: document.getElementById("pitch-handle"),
    charCounter: document.getElementById("char-counter"),
    pitchError: document.getElementById("pitch-error"),
    cancelPitchBtn: document.getElementById("cancel-pitch-btn"),
    submitPitchBtn: document.getElementById("submit-pitch-btn"),
    queueFeedback: document.getElementById("queue-feedback"),
    suggestionList: document.getElementById("suggestion-list"),
    queueEmpty: document.getElementById("queue-empty"),
    historyList: document.getElementById("history-list"),
    activeCsp: document.getElementById("active-csp"),
    demoMutateBtn: document.getElementById("demo-mutate-btn"),
  };

  let state = null;
  let viewingGen = null; // null = live
  let nextMutationMs = Date.now() + 86400_000;
  let toastTimer = null;

  function padGen(n) {
    return `GEN ${String(n).padStart(2, "0")}`;
  }

  function formatRelative(iso) {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return "just now";
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function updateCountdown() {
    const remaining = Math.max(0, Math.floor((nextMutationMs - Date.now()) / 1000));
    const hrs = String(Math.floor(remaining / 3600)).padStart(2, "0");
    const mins = String(Math.floor((remaining % 3600) / 60)).padStart(2, "0");
    const secs = String(remaining % 60).padStart(2, "0");
    const text = `${hrs}:${mins}:${secs}`;
    els.dockTimer.textContent = text;
    els.drawerTimer.textContent = text;
  }

  function showToast(msg) {
    els.queueFeedback.textContent = msg;
    els.queueFeedback.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.queueFeedback.hidden = true;
    }, 4500);
  }

  function openDrawer() {
    els.backdrop.hidden = false;
    els.drawer.hidden = false;
    els.openDrawerBtn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => {
      els.backdrop.classList.add("is-open");
      els.drawer.classList.add("is-open");
    });
    els.closeDrawerBtn.focus();
  }

  function closeDrawer() {
    els.backdrop.classList.remove("is-open");
    els.drawer.classList.remove("is-open");
    els.openDrawerBtn.setAttribute("aria-expanded", "false");
    setTimeout(() => {
      els.backdrop.hidden = true;
      els.drawer.hidden = true;
    }, 220);
    els.openDrawerBtn.focus();
  }

  function switchTab(tabName) {
    for (const btn of els.tabBtns) {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }
    for (const [name, panel] of Object.entries(els.panels)) {
      panel.hidden = name !== tabName;
    }
  }

  function setCanvasGeneration(genNumber) {
    if (!state) return;
    const latestNum = state.latestGeneration.gen_number;
    if (genNumber === null || genNumber === latestNum) {
      viewingGen = null;
      els.frame.src = `/canvas/live?v=${latestNum}`;
      els.archiveBanner.hidden = true;
    } else {
      viewingGen = genNumber;
      els.frame.src = `/canvas/gen/${genNumber}`;
      els.archiveBannerText.textContent = `Viewing archived ${padGen(genNumber)}`;
      els.archiveBanner.hidden = false;
    }
    renderHistory();
  }

  function renderSuggestions() {
    const items = state?.suggestions || [];
    els.dockCount.textContent = String(items.length);
    els.tabQueueCount.textContent = String(items.length);
    els.queueEmpty.hidden = items.length > 0;
    els.suggestionList.innerHTML = "";

    items.forEach((item, idx) => {
      const li = document.createElement("li");
      li.className = "suggestion-item";

      const voteBtn = document.createElement("button");
      voteBtn.type = "button";
      voteBtn.className = `vote-btn${item.voted ? " is-voted" : ""}`;
      voteBtn.setAttribute("aria-pressed", String(Boolean(item.voted)));
      voteBtn.setAttribute("aria-label", `Upvote suggestion by ${item.author_handle}`);
      voteBtn.innerHTML = `
        <svg class="icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M10 4.5l5.5 6.5H4.5L10 4.5z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>
        <span class="vote-count">${item.votes}</span>
      `;
      voteBtn.addEventListener("click", () => handleVote(item.id));

      const content = document.createElement("div");

      const promptP = document.createElement("p");
      promptP.className = "suggestion-prompt";
      promptP.textContent = item.prompt;

      const meta = document.createElement("div");
      meta.className = "suggestion-meta";

      const metaLeft = document.createElement("span");
      metaLeft.className = "meta-left";

      const tag = document.createElement("span");
      tag.className = `tier-tag${item.tier === "boosted" ? " is-boosted" : ""}`;
      tag.textContent = idx === 0 ? "#1 Leading" : item.tier === "boosted" ? "Boosted" : "$1 Pitch";

      const authorSpan = document.createElement("span");
      authorSpan.textContent = `@${item.author_handle} · ${formatRelative(item.created_at)}`;

      metaLeft.append(tag, authorSpan);

      const boostBtn = document.createElement("button");
      boostBtn.type = "button";
      boostBtn.className = "boost-btn";
      boostBtn.textContent = "Boost +3 · $2";
      boostBtn.addEventListener("click", () => handleBoost(item.id));

      meta.append(metaLeft, boostBtn);
      content.append(promptP, meta);
      li.append(voteBtn, content);
      els.suggestionList.append(li);
    });
  }

  function renderHistory() {
    const gens = state?.generations || [];
    els.tabHistoryCount.textContent = String(gens.length);
    els.historyList.innerHTML = "";
    const latestNum = state?.latestGeneration?.gen_number;
    const activeNum = viewingGen ?? latestNum;

    for (const g of gens) {
      const li = document.createElement("li");
      li.className = "history-item";

      const head = document.createElement("div");
      head.className = "history-head";

      const genSpan = document.createElement("span");
      genSpan.className = "history-gen";
      genSpan.textContent = `${padGen(g.gen_number)}${g.gen_number === latestNum ? " · LIVE" : ""}`;

      const previewBtn = document.createElement("button");
      previewBtn.type = "button";
      const isCurrent = g.gen_number === activeNum;
      previewBtn.className = `preview-btn${isCurrent ? " is-current" : ""}`;
      previewBtn.textContent = isCurrent ? "Viewing" : "Preview";
      previewBtn.disabled = isCurrent;
      previewBtn.addEventListener("click", () => setCanvasGeneration(g.gen_number));

      head.append(genSpan, previewBtn);

      const promptP = document.createElement("p");
      promptP.className = "history-prompt";
      promptP.textContent = g.prompt;

      const meta = document.createElement("div");
      meta.className = "history-meta";
      meta.textContent = `Pitched by @${g.author_handle} · ${formatRelative(g.created_at)}`;

      li.append(head, promptP, meta);
      els.historyList.append(li);
    }
  }

  function renderAll() {
    if (!state) return;
    const genLabel = padGen(state.latestGeneration.gen_number);
    els.dockGen.textContent = genLabel;
    els.drawerGenLabel.textContent = genLabel;
    nextMutationMs = new Date(state.nextMutationAt).getTime();
    updateCountdown();
    els.activeCsp.textContent = state.security.canvasCsp;
    els.demoMutateBtn.hidden = !state.demoMode;
    renderSuggestions();
    renderHistory();
  }

  async function fetchState() {
    const res = await fetch("/api/state");
    if (!res.ok) return;
    state = await res.json();
    renderAll();
  }

  async function handleVote(id) {
    const res = await fetch(`/api/suggestions/${encodeURIComponent(id)}/vote`, { method: "POST" });
    if (res.ok) {
      await fetchState();
    }
  }

  async function handleBoost(id) {
    const res = await fetch(`/api/suggestions/${encodeURIComponent(id)}/boost`, { method: "POST" });
    if (res.ok) {
      showToast("Boost applied (+3 votes · $2 test checkout).");
      await fetchState();
    }
  }

  async function handleSubmitPitch(e) {
    e.preventDefault();
    els.pitchError.hidden = true;
    const prompt = els.pitchPrompt.value.trim();
    const handle = els.pitchHandle.value.trim();
    const tierInput = els.pitchForm.querySelector('input[name="tier"]:checked');
    const tier = tierInput ? tierInput.value : "standard";

    els.submitPitchBtn.disabled = true;
    try {
      const res = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, handle, tier }),
      });
      const data = await res.json();
      if (!res.ok) {
        els.pitchError.textContent = data.error || "Could not submit suggestion.";
        els.pitchError.hidden = false;
        return;
      }
      els.pitchForm.reset();
      els.charCounter.textContent = "0 / 280";
      els.pitchForm.hidden = true;
      els.toggleComposerBtn.hidden = false;
      showToast(`Pitch queued (${tier === "boosted" ? "$3 boosted" : "$1 standard"} test checkout).`);
      await fetchState();
    } finally {
      els.submitPitchBtn.disabled = false;
    }
  }

  async function handleDemoMutate() {
    els.demoMutateBtn.disabled = true;
    els.demoMutateBtn.textContent = "Applying patch...";
    try {
      const res = await fetch("/api/demo/mutate", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "No queued suggestion to apply.");
        return;
      }
      await fetchState();
      setCanvasGeneration(null);
      showToast(`Applied ${padGen(data.generation.gen_number)}: "${data.generation.prompt.slice(0, 64)}..."`);
    } finally {
      els.demoMutateBtn.disabled = false;
      els.demoMutateBtn.textContent = "Simulate daily patch now";
    }
  }

  // Event wiring
  els.openDrawerBtn.addEventListener("click", openDrawer);
  els.closeDrawerBtn.addEventListener("click", closeDrawer);
  els.backdrop.addEventListener("click", closeDrawer);
  els.returnLiveBtn.addEventListener("click", () => setCanvasGeneration(null));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.drawer.hidden) {
      closeDrawer();
    }
  });

  for (const btn of els.tabBtns) {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  }

  els.toggleComposerBtn.addEventListener("click", () => {
    els.pitchForm.hidden = false;
    els.toggleComposerBtn.hidden = true;
    els.pitchPrompt.focus();
  });

  els.cancelPitchBtn.addEventListener("click", () => {
    els.pitchForm.hidden = true;
    els.toggleComposerBtn.hidden = false;
    els.pitchError.hidden = true;
  });

  els.pitchPrompt.addEventListener("input", () => {
    els.charCounter.textContent = `${els.pitchPrompt.value.length} / 280`;
  });

  els.pitchForm.addEventListener("change", (e) => {
    if (e.target.name === "tier") {
      els.submitPitchBtn.textContent =
        e.target.value === "boosted" ? "Pay $3 & boost pitch" : "Pay $1 & queue pitch";
    }
  });

  els.pitchForm.addEventListener("submit", handleSubmitPitch);
  els.demoMutateBtn.addEventListener("click", handleDemoMutate);

  // Boot
  fetchState();
  setInterval(updateCountdown, 1000);
})();
