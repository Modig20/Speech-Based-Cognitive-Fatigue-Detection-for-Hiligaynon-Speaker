(() => {
  const STORAGE_KEY = "fatigue-portal-progress-v2";
  const SESSION_KEY = "fatigue-portal-session-v2";
  const accepted = new Set(["wav", "mp3", "m4a", "ogg"]);
  const labels = [
    ["Fully alert", "Alerto gid"], ["Very lively", "Buhi gid"], ["Okay", "Maayo"],
    ["Somewhat fresh", "Medyo presko"], ["Moderately tired", "Medyo kapoy"],
    ["Very tired", "Kapoy gid"], ["Exhausted", "Gid kapoy"],
  ];
  const tiers = [
    {name: "Easy", prompt: "Read a short Hiligaynon passage aloud.", hil: "Basaha sing mabaskog ang malip-ot nga teksto sa Hiligaynon."},
    {name: "Moderate", prompt: "Describe a familiar place in Hiligaynon.", hil: "Ilaragway sa Hiligaynon ang lugar nga pamilyar sa imo."},
    {name: "Intensive", prompt: "Complete a short thinking task, then explain it in Hiligaynon.", hil: "Himua ang malip-ot nga buluhaton sa panghunahuna, dayon ipatin-aw ini sa Hiligaynon."},
  ];
  const form = document.getElementById("participantForm");
  const taskRoot = document.getElementById("tasks");
  const next = document.getElementById("nextBtn");
  const back = document.getElementById("backBtn");
  const submit = document.getElementById("submitBtn");
  const statusBox = document.getElementById("collectStatus");
  const submitProgress = document.getElementById("submitProgress");
  const progress = document.querySelector(".progress-track");
  const state = {step: 1, consent: false, birthplace: "", native_language: "", frequency: "4", debrief: "agree", ratings: {}, language: "en"};
  const makeUuid = () => window.crypto && typeof window.crypto.randomUUID === "function" ? window.crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  const storageGet = key => { try { return sessionStorage.getItem(key); } catch (_) { return null; } };
  const storageSet = (key, value) => { try { sessionStorage.setItem(key, value); } catch (_) { /* Keep the current page usable if storage is unavailable. */ } };
  const storageRemove = key => { try { sessionStorage.removeItem(key); } catch (_) { /* Nothing to clear in this browser. */ } };
  let respondentId = storageGet(SESSION_KEY);
  if (!respondentId) {
    respondentId = `WVSU-${makeUuid().replace(/-/g, "")}`;
    storageSet(SESSION_KEY, respondentId);
  }
  const sessionId = storageGet("fatigue-portal-session-id") || makeUuid();
  storageSet("fatigue-portal-session-id", sessionId);

  function escapeAttr(value) {
    return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  taskRoot.innerHTML = tiers.map((task, index) => `
    <article class="task-card" data-task-card="${task.name}">
      <h3>${index + 1}. ${task.name} task</h3>
      <p data-en="${escapeAttr(task.prompt)}" data-hil="${escapeAttr(task.hil)}">${task.prompt}</p>
      <label class="drop-area" data-drop-area="${task.name}" for="audio-${task.name}">
        <strong>Choose or drop audio</strong><span>15 seconds · WAV, MP3, M4A, OGG</span>
        <input id="audio-${task.name}" type="file" data-task="${task.name}" accept=".wav,.mp3,.m4a,.ogg,audio/wav,audio/mpeg,audio/mp4,audio/ogg" aria-label="Upload ${task.name} task recording">
      </label>
      <p class="task-feedback" id="feedback-${task.name}" aria-live="polite">No file selected.</p>
      <fieldset class="rating-fieldset" data-rating-group="${task.name}" aria-describedby="error-${task.name}">
        <legend class="scale-title">Samn-Perelli fatigue rating</legend>
        <div class="rating-grid">${labels.map(([en, hil], i) => `<label class="rating-option"><input type="radio" name="rating-${task.name}" value="${i + 1}" aria-label="${i + 1}, ${en} / ${hil}"><span>${i + 1}</span><small data-en="${en}" data-hil="${hil}">${en}</small></label>`).join("")}</div>
        <p class="scale-ends"><span>1 · Fully alert / Alerto gid</span><span>7 · Exhausted / Gid kapoy</span></p>
      </fieldset>
      <p class="field-error" id="error-${task.name}" aria-live="polite"></p>
    </article>`).join("");

  function saveProgress() {
    const current = {
      step: state.step,
      consent: document.getElementById("consent").checked,
      birthplace: document.getElementById("birthplace").value,
      native_language: document.getElementById("nativeLanguage").value,
      frequency: document.getElementById("frequency").value,
      debrief: document.querySelector('input[name="debrief"]:checked')?.value || "agree",
      ratings: Object.fromEntries(tiers.map(t => [t.name, document.querySelector(`input[name="rating-${t.name}"]:checked`)?.value || ""])),
      language: state.language,
    };
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch (_) { /* Browser storage may be disabled. */ }
  }

  function restoreProgress() {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null"); } catch (_) { saved = null; }
    if (!saved) return;
    Object.assign(state, saved);
    state.step = Math.min(4, Math.max(1, Number(state.step) || 1));
    document.getElementById("consent").checked = Boolean(saved.consent);
    document.getElementById("birthplace").value = saved.birthplace || "";
    document.getElementById("nativeLanguage").value = saved.native_language || "";
    document.getElementById("frequency").value = saved.frequency || "4";
    document.getElementById("frequencyOut").value = saved.frequency || "4";
    document.querySelector(`input[name="debrief"][value="${saved.debrief === "withdraw" ? "withdraw" : "agree"}"]`).checked = true;
    for (const task of tiers) {
      const rating = saved.ratings?.[task.name];
      if (rating) {
        const input = document.querySelector(`input[name="rating-${task.name}"][value="${rating}"]`);
        if (input) input.checked = true;
      }
    }
    setLanguage(saved.language || "en");
    const hasProgress = Boolean(saved.consent || saved.birthplace || saved.native_language || Number(saved.step) > 1 || Object.values(saved.ratings || {}).some(Boolean));
    if (hasProgress) document.getElementById("saveHint").textContent = "Saved answers restored. Please reselect any audio files.";
  }

  function setLanguage(language) {
    state.language = language === "hil" ? "hil" : "en";
    document.querySelectorAll("[data-en][data-hil]").forEach(node => {
      node.textContent = node.dataset[state.language];
    });
    document.getElementById("langToggle").setAttribute("aria-pressed", String(state.language === "hil"));
  }

  function showStep(step, focusHeading = true) {
    state.step = Math.min(4, Math.max(1, step));
    document.querySelectorAll(".wizard-step").forEach(section => {
      section.hidden = Number(section.dataset.step) !== state.step;
    });
    document.getElementById("stepLabel").textContent = `Step ${state.step} of 4`;
    document.getElementById("stepTitle").textContent = ["Consent", "Screening", "Recordings", "Review & debrief"][state.step - 1];
    progress.setAttribute("aria-valuenow", String(state.step));
    document.getElementById("progressFill").style.width = `${state.step * 25}%`;
    document.querySelectorAll(".step-dots li").forEach((dot, index) => {
      dot.classList.toggle("is-current", index + 1 === state.step);
      dot.classList.toggle("is-complete", index + 1 < state.step);
    });
    back.hidden = state.step === 1;
    next.hidden = state.step === 4;
    submit.hidden = state.step !== 4;
    next.disabled = state.step === 1 && !document.getElementById("consent").checked;
    statusBox.hidden = true;
    saveProgress();
    if (focusHeading) {
      const heading = document.querySelector(`.wizard-step[data-step="${state.step}"] h2`);
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    }
  }

  function setFieldError(input, message, target) {
    input.setAttribute("aria-invalid", message ? "true" : "false");
    document.getElementById(target).textContent = message;
  }

  function validateScreening() {
    const birth = document.getElementById("birthplace");
    const language = document.getElementById("nativeLanguage");
    const birthError = birth.value.trim() ? "" : "Please enter your birthplace.";
    const languageError = language.value ? "" : "Please select a language.";
    setFieldError(birth, birthError, "birthplaceError");
    setFieldError(language, languageError, "languageError");
    if (birthError) birth.focus(); else if (languageError) language.focus();
    return !birthError && !languageError;
  }

  function showStatus(message, kind = "info", retry = false) {
    statusBox.replaceChildren();
    statusBox.className = `status-box${kind === "error" ? " status-error" : kind === "success" ? " status-success" : ""}`;
    const text = document.createElement("span"); text.textContent = message; statusBox.append(text);
    if (retry) {
      const button = document.createElement("button"); button.type = "button"; button.className = "button button-secondary"; button.textContent = "Retry submission";
      button.addEventListener("click", () => form.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}))); statusBox.append(button);
    }
    statusBox.hidden = false;
  }

  async function fetchWithWake(url, options, onWait) {
    let lastError;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const response = await fetch(url, options);
        if (response.status !== 502 && response.status !== 504) return response;
        lastError = new Error(`Server returned ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      if (attempt === 5) break;
      onWait(attempt + 1);
      await new Promise(resolve => setTimeout(resolve, 10000));
    }
    throw new Error(`The server did not respond. It may be waking from sleep; this can take up to a minute. Please retry. ${lastError?.message || ""}`);
  }

  async function responseError(response) {
    let detail = `Request failed (${response.status}).`;
    try { const body = await response.json(); if (body.detail) detail = typeof body.detail === "string" ? body.detail : "Please check the required information and try again."; } catch (_) { /* Keep the readable default. */ }
    return detail;
  }

  function validFile(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    return accepted.has(extension);
  }

  function attachFile(input, file) {
    const task = input.dataset.task;
    const feedback = document.getElementById(`feedback-${task}`);
    const error = document.getElementById(`error-${task}`);
    if (!file || !validFile(file)) {
      if (file) input.value = "";
      feedback.textContent = "Unsupported file. Choose a .wav, .mp3, .m4a, or .ogg recording.";
      feedback.className = "task-feedback field-error";
      error.textContent = "Choose a supported audio file.";
      return false;
    }
    if (input.files[0] !== file) {
      try { const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files; }
      catch (_) { feedback.textContent = "Use Choose file to select this recording in your browser."; return false; }
    }
    feedback.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB · Ready to upload`;
    feedback.className = "task-feedback";
    error.textContent = "";
    return true;
  }

  taskRoot.querySelectorAll("input[data-task]").forEach(input => {
    input.addEventListener("change", () => attachFile(input, input.files[0]));
    const dropArea = document.querySelector(`[data-drop-area="${input.dataset.task}"]`);
    dropArea.addEventListener("dragover", event => { event.preventDefault(); dropArea.classList.add("is-dragging"); });
    dropArea.addEventListener("dragleave", () => dropArea.classList.remove("is-dragging"));
    dropArea.addEventListener("drop", event => { event.preventDefault(); dropArea.classList.remove("is-dragging"); attachFile(input, event.dataTransfer.files[0]); });
  });

  restoreProgress();
  showStep(state.step, false);
  document.getElementById("consent").addEventListener("change", event => {
    next.disabled = !event.target.checked; saveProgress();
    document.getElementById("consentHelp").textContent = event.target.checked ? "Thank you. Continue when you are ready." : "Select the checkbox to continue.";
  });
  document.getElementById("langToggle").addEventListener("click", () => { setLanguage(state.language === "en" ? "hil" : "en"); saveProgress(); });
  document.getElementById("frequency").addEventListener("input", event => { document.getElementById("frequencyOut").value = event.target.value; saveProgress(); });
  form.addEventListener("input", saveProgress);
  form.addEventListener("change", saveProgress);
  document.getElementById("birthplace").addEventListener("input", event => setFieldError(event.target, "", "birthplaceError"));
  document.getElementById("nativeLanguage").addEventListener("change", event => setFieldError(event.target, "", "languageError"));

  next.addEventListener("click", () => {
    if (state.step === 1 && !document.getElementById("consent").checked) {
      document.getElementById("consentHelp").textContent = "Consent is needed before continuing."; return;
    }
    if (state.step === 2 && !validateScreening()) return;
    if (state.step === 3) {
      let valid = true;
      for (const task of tiers) {
        const fileInput = document.querySelector(`input[data-task="${task.name}"]`);
        const rating = document.querySelector(`input[name="rating-${task.name}"]:checked`);
        const error = document.getElementById(`error-${task.name}`);
        const missingFile = !fileInput.files[0] || !validFile(fileInput.files[0]);
        error.textContent = missingFile ? "Choose a supported audio file." : !rating ? "Select a fatigue rating from 1 to 7." : "";
        if (missingFile) { fileInput.focus(); valid = false; }
        else if (!rating) { const group = document.querySelector(`[data-rating-group="${task.name}"]`); group.scrollIntoView({behavior: "smooth", block: "center"}); group.querySelector("input").focus(); valid = false; }
      }
      document.getElementById("taskError").textContent = valid ? "" : "Complete each task card before continuing.";
      if (!valid) return;
    }
    showStep(state.step + 1);
  });
  back.addEventListener("click", () => showStep(state.step - 1));

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const debrief = document.querySelector('input[name="debrief"]:checked').value;
    if (!validateScreening()) { showStep(2); return; }
    if (debrief !== "withdraw") {
      let filesReady = true;
      for (const task of tiers) {
        const fileInput = document.querySelector(`input[data-task="${task.name}"]`);
        const selectedRating = document.querySelector(`input[name="rating-${task.name}"]:checked`);
        const error = document.getElementById(`error-${task.name}`);
        error.textContent = !validFile(fileInput.files[0]) ? "Please select a supported audio file before submitting." : !selectedRating ? "Select a fatigue rating from 1 to 7." : "";
        if (!validFile(fileInput.files[0]) || !selectedRating) filesReady = false;
      }
      if (!filesReady) { showStep(3); document.getElementById("taskError").textContent = "Review the task cards. Audio files are not retained after a page reload."; return; }
    }
    if (debrief === "withdraw" && !window.confirm("Withdraw and delete all data saved for this participant? This cannot be undone.")) return;
    submit.disabled = true; back.disabled = true;
    submitProgress.hidden = debrief === "withdraw";
    submitProgress.setAttribute("aria-valuenow", "0");
    submitProgress.firstElementChild.style.width = "0%";
    const oldText = submit.textContent;
    submit.textContent = debrief === "withdraw" ? "Deleting…" : "Submitting…";
    const wakeMessage = attempt => showStatus(`The server may be waking up. Retrying in 10 seconds (${attempt}/6); startup can take up to a minute.`);
    try {
      const respondentResponse = await fetchWithWake("/api/respondent", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({respondent_id: respondentId, birthplace: document.getElementById("birthplace").value.trim(), native_language: document.getElementById("nativeLanguage").value, hiligaynon_frequency_score: Number(document.getElementById("frequency").value)}),
      }, wakeMessage);
      if (!respondentResponse.ok) throw new Error(await responseError(respondentResponse));

      if (debrief === "withdraw") {
        const deleted = await fetchWithWake(`/api/respondent/${encodeURIComponent(respondentId)}`, {method: "DELETE"}, wakeMessage);
        if (!deleted.ok) throw new Error(await responseError(deleted));
        storageRemove(STORAGE_KEY); storageRemove(SESSION_KEY); storageRemove("fatigue-portal-session-id");
        document.getElementById("wizard").hidden = true;
        document.getElementById("thankYou").hidden = false;
        document.querySelector("#thankYou h2").textContent = "Your saved data has been deleted.";
        document.querySelector("#thankYou .body-copy").textContent = "Withdrawal is complete. The deletion cannot be undone.";
        return;
      }

      const files = [...taskRoot.querySelectorAll("input[data-task]")];
      for (let i = 0; i < files.length; i += 1) {
        const input = files[i]; const task = input.dataset.task;
        showStatus(`Saving recording ${i + 1} of ${files.length}: ${task}. Please keep this page open.`);
        submitProgress.setAttribute("aria-valuenow", String(i));
        submitProgress.firstElementChild.style.width = `${i / files.length * 100}%`;
        submit.textContent = `Saving ${i + 1} of ${files.length}…`;
        const data = new FormData();
        data.append("respondent_id", respondentId); data.append("task_level", task);
        data.append("ground_truth_score", document.querySelector(`input[name="rating-${task}"]:checked`).value);
        data.append("session_id", sessionId); data.append("audio", input.files[0]);
        const response = await fetchWithWake("/api/session", {method: "POST", body: data}, wakeMessage);
        if (!response.ok) throw new Error(await responseError(response));
        submitProgress.setAttribute("aria-valuenow", String(i + 1));
        submitProgress.firstElementChild.style.width = `${(i + 1) / files.length * 100}%`;
      }
      storageRemove(STORAGE_KEY); storageRemove(SESSION_KEY); storageRemove("fatigue-portal-session-id");
      form.hidden = true;
      submitProgress.hidden = true;
      document.getElementById("wizard").hidden = true;
      document.getElementById("thankYou").hidden = false;
    } catch (error) {
      showStatus(`${error.message || "Submission failed."} Your answers are still saved on this device. Check your connection and retry.`, "error", true);
      submitProgress.hidden = true;
    } finally {
      submit.disabled = false; back.disabled = false; submit.textContent = oldText;
    }
  });
})();
