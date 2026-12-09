(() => {
  const STORAGE_KEY = "fatigue-portal-progress-v2";
  const SESSION_KEY = "fatigue-portal-session-v2";
  const accepted = new Set(["wav", "mp3", "m4a", "ogg"]);
  const labels = [
    ["Fully alert, wide awake", "Bugtaw gid"],
    ["Very lively, responsive, but not at peak", "Buhi kag masaligon, pero indi pa pinakamaayo"],
    ["Okay, somewhat fresh", "Maayo ang pamatyag kag medyo presko"],
    ["A little tired, less than fresh", "Medyo kapoy, indi na pareho ka-presko"],
    ["Moderately tired, let down", "Kasarang nga kapoy kag daw naluya"],
    ["Extremely tired, very difficult to concentrate", "Kapoy gid kag mabudlay magkonsentrar"],
    ["Completely exhausted, unable to function effectively", "Gid-ka-kapoy kag indi na makatrabaho sing epektibo"],
  ];
  const tiers = [
    {name: "Easy", hil: "Mahapos", prompts: {
      en: ["Where were you born, and where did you grow up?", "What course or program are you studying?", "What is your favorite food, and why?", "What do you usually do in your free time?", "Who do you usually spend time with at school?", "What is your favorite subject?", "Describe yourself in three words.", "Describe a typical day for you at school."],
      hil: ["Diin ka natawo kag diin ka nagdaku?", "Ano ang ginakuha mo nga kurso?", "Ano ang paborito mo nga pagkaon kag ngaa?", "Ano ang imo ginahimo kon may libre ka nga oras?", "Sin-o ang imo permi ginakaupod sa eskwelahan?", "Ano ang paborito mo nga subject?", "I-describe ang imo kaugalingon sa tatlo ka pulong.", "Ipaathag kon ano ang kasagarang adlaw mo sa eskwelahan."],
    }},
    {name: "Moderate", hil: "Katamtaman", prompts: {
      en: ["What is 12 + 15? Explain how you worked it out.", "What is 45 - 19? Explain how you solved it.", "What is 8 x 7? Explain how you solved it.", "What is 64 / 8? Explain how you solved it.", "Why is education important to you?", "Explain how you prepare for an exam.", "What do you do when you have difficulty studying?", "What would you do if you had two assignments and only one hour?", "Explain how you make a decision when you face a problem."],
      hil: ["Ano ang sabat sang 12 + 15? Ipaathag kon paano mo ini ginkwenta.", "Ano ang sabat sang 45 - 19? Ipaathag ang imo pagsolbar.", "Ano ang sabat sang 8 x 7? Ipaathag ang imo pagsolbar.", "Ano ang sabat sang 64 / 8? Ipaathag ang imo pagsolbar.", "Ngaa importante ang edukasyon para sa imo?", "Ipaathag kon paano ka nagahanda para sa exam.", "Ano ang imo ginahimo kon may problema ka sa pagtuon?", "Ano ang imo himuon kon may duha ka assignment kag isa lang ka oras?", "Ipaathag kon paano ka magdesisyon kon may problema."],
    }},
    {name: "Intensive", hil: "Mabudlay", prompts: {
      en: ["How would you solve 25 x 18? Explain each step.", "If you had PhP 500, how would you budget it for one week?", "If you had three deadlines on the same day, how would you manage them?", "Explain the steps for completing a project from beginning to end.", "What could happen if you did not study for an exam? Analyze the situation.", "Compare a diligent student with a student who does not make an effort.", "If you were a teacher, how would you teach a student who has difficulty understanding?", "Why is critical thinking important for a student?"],
      hil: ["Paano mo masolbar ang 25 x 18? Ipaathag ang mga tikang.", "Kon may PhP 500 ka, paano mo ini i-budget para sa isa ka semana?", "Kon may tatlo ka ka-deadline sa isa ka adlaw, paano mo ini i-manage?", "Ipaathag ang proseso sang paghimo sang project halin sa umpisa tubtob matapos.", "Ano ang mahimo matabo kon indi ka magtuon para sa exam? Ipaathag ang imo pag-analisar.", "Ihambal ang kinatuhayan sang maayo nga estudyante kag sang estudyante nga wala nagapanikasog.", "Kon ikaw ang teacher, paano mo tudluan ang estudyante nga budlay makaintindi?", "Ngaa importante ang critical thinking para sa estudyante?"],
    }},
  ];
  const form = document.getElementById("participantForm");
  const taskRoot = document.getElementById("tasks");
  const maxUploadMb = Number(taskRoot.dataset.maxUploadMb) || 50;
  const maxUploadBytes = maxUploadMb * 1024 * 1024;
  const next = document.getElementById("nextBtn");
  const back = document.getElementById("backBtn");
  const submit = document.getElementById("submitBtn");
  const statusBox = document.getElementById("collectStatus");
  const submitProgress = document.getElementById("submitProgress");
  const progress = document.querySelector(".progress-track");
  const state = {step: 1, consent: false, birthplace: "", native_language: "", frequency: "3", debrief: "agree", ratings: {}, language: "en"};
  const makeUuid = () => window.crypto && typeof window.crypto.randomUUID === "function" ? window.crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  const storageGet = key => { try { return sessionStorage.getItem(key); } catch (_) { return null; } };
  const storageSet = (key, value) => { try { sessionStorage.setItem(key, value); } catch (_) { /* Keep the current page usable if storage is unavailable. */ } };
  const storageRemove = key => { try { sessionStorage.removeItem(key); } catch (_) { /* Nothing to clear in this browser. */ } };
  let respondentId = storageGet(SESSION_KEY);
  if (!respondentId) {
    respondentId = `WVSU-${makeUuid().replace(/-/g, "")}`;
    storageSet(SESSION_KEY, respondentId);
  }
  let sessionId = storageGet("fatigue-portal-session-id") || makeUuid();
  storageSet("fatigue-portal-session-id", sessionId);
  let respondentCreated = storageGet("fatigue-portal-respondent-created") === "true";
  let hasUploaded = storageGet("fatigue-portal-has-uploaded") === "true";

  function escapeAttr(value) {
    return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  taskRoot.innerHTML = tiers.map((task, index) => `
    <article class="task-card" data-task-card="${task.name}">
      <h3>${index + 1}. <span data-en="${task.name} task" data-hil="${escapeAttr(task.hil)}">${task.name} task</span></h3>
      <ol class="task-prompts">${task.prompts.en.map((prompt, promptIndex) => `<li data-en="${escapeAttr(prompt)}" data-hil="${escapeAttr(task.prompts.hil[promptIndex])}">${escapeAttr(prompt)}</li>`).join("")}</ol>
      <label class="drop-area" data-drop-area="${task.name}" for="audio-${task.name}">
        <strong>Choose or drop audio</strong><span>WAV, MP3, M4A, OGG · max ${escapeAttr(taskRoot.dataset.maxUploadMb)} MB</span>
        <input id="audio-${task.name}" type="file" data-task="${task.name}" accept=".wav,.mp3,.m4a,.ogg,audio/wav,audio/mpeg,audio/mp4,audio/ogg" aria-label="Upload ${task.name} task recording">
      </label>
      <p class="task-feedback" id="feedback-${task.name}" aria-live="polite">No file selected.</p>
      <fieldset class="rating-fieldset" data-rating-group="${task.name}" aria-describedby="error-${task.name}">
        <legend class="scale-title" data-en="Samn–Perelli fatigue rating" data-hil="Marka sang Kakapoy nga Samn–Perelli">Samn–Perelli fatigue rating</legend>
        <div class="rating-grid">${labels.map(([en, hil], i) => `<label class="rating-option"><input type="radio" name="rating-${task.name}" value="${i + 1}" aria-label="${i + 1}, ${en} / ${hil}"><span>${i + 1}</span><small data-en="${en}" data-hil="${hil}">${en}</small></label>`).join("")}</div>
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
    // File inputs are not persisted, so restored pages cannot reopen debriefing.
    state.step = Math.min(3, Math.max(1, Number(state.step) || 1));
    document.getElementById("consent").checked = Boolean(saved.consent);
    document.getElementById("birthplace").value = saved.birthplace || "";
    document.getElementById("nativeLanguage").value = saved.native_language || "";
    document.getElementById("frequency").value = saved.frequency || "3";
    document.getElementById("frequencyOut").value = saved.frequency || "3";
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
    let targetStep = Math.min(4, Math.max(1, step));
    if (targetStep === 4 && !allTasksReady()) targetStep = 3;
    state.step = targetStep;
    document.querySelectorAll(".wizard-step").forEach(section => {
      section.hidden = Number(section.dataset.step) !== state.step;
    });
    document.getElementById("stepLabel").textContent = `Step ${state.step} of 4`;
    const stepTitles = state.language === "hil"
      ? ["Pagtugot nga May Kahibalo", "Screening", "Mga Buluhaton sa Panghunahuna", "Pagpaathag pagkatapos sang buluhaton"]
      : ["Informed Consent", "Screening", "Cognitive Tasks and Ratings", "Debriefing"];
    document.getElementById("stepTitle").textContent = stepTitles[state.step - 1];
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

  function allTasksReady() {
    return tiers.every(task => {
      const fileInput = document.querySelector(`input[data-task="${task.name}"]`);
      const rating = document.querySelector(`input[name="rating-${task.name}"]:checked`);
      return validFile(fileInput?.files?.[0]) && Boolean(rating);
    });
  }

  function validateScreening() {
    const birth = document.getElementById("birthplace");
    const language = document.getElementById("nativeLanguage");
    const birthError = birth.value.trim() ? "" : "Please enter your birthplace.";
    const languageError = !language.value
      ? "Select your primary native language. / Pilia ang pangunahon nga lumad nga lenguahe."
      : language.value !== "Hiligaynon"
        ? "This study is currently limited to native Hiligaynon speakers. You cannot continue with the selected language. / Para lamang ini subong sa mga lumad nga manughambal sang Hiligaynon. Indi ka makapadayon sa napilian nga lenguahe."
        : "";
    const frequency = document.getElementById("frequency");
    const frequencyValue = Number(frequency.value);
    const frequencyError = Number.isInteger(frequencyValue) && frequencyValue >= 1 && frequencyValue <= 5
      ? ""
      : "Select a Hiligaynon speaking-frequency value from 1 to 5.";
    setFieldError(birth, birthError, "birthplaceError");
    setFieldError(language, languageError, "languageError");
    document.getElementById("frequencyError").textContent = frequencyError;
    if (birthError) birth.focus(); else if (languageError) language.focus(); else if (frequencyError) frequency.focus();
    return !birthError && !languageError && !frequencyError;
  }

  function showStatus(message, kind = "info", retry = false) {
    statusBox.replaceChildren();
    statusBox.className = `status-box${kind === "error" ? " status-error" : kind === "success" ? " status-success" : ""}`;
    const text = document.createElement("span"); text.textContent = message; statusBox.append(text);
    if (retry) {
      const button = document.createElement("button"); button.type = "button"; button.className = "button button-secondary"; button.textContent = retry === "delete" ? "Retry deletion" : "Retry submission";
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

  function resetParticipantForm() {
    const language = state.language;
    form.reset();
    state.step = 1;
    state.consent = false;
    state.birthplace = "";
    state.native_language = "";
    state.frequency = "3";
    state.debrief = "agree";
    state.ratings = {};
    state.language = language;
    respondentId = `WVSU-${makeUuid().replace(/-/g, "")}`;
    sessionId = makeUuid();
    respondentCreated = false;
    hasUploaded = false;
    storageRemove(STORAGE_KEY);
    storageSet(SESSION_KEY, respondentId);
    storageSet("fatigue-portal-session-id", sessionId);
    storageRemove("fatigue-portal-respondent-created");
    storageRemove("fatigue-portal-has-uploaded");
    document.getElementById("frequencyOut").value = "3";
    document.getElementById("frequencyError").textContent = "";
    document.getElementById("birthplaceError").textContent = "";
    document.getElementById("languageError").textContent = "";
    document.getElementById("taskError").textContent = "";
    taskRoot.querySelectorAll("input[data-task]").forEach(input => {
      document.getElementById(`feedback-${input.dataset.task}`).textContent = "No file selected.";
      document.getElementById(`error-${input.dataset.task}`).textContent = "";
    });
    setLanguage(language);
    showStep(1, false);
  }

  function completeParticipant(kind) {
    const title = document.getElementById("finishTitle");
    const message = document.getElementById("finishMessage");
    const language = state.language;
    if (kind === "deleted") {
      title.textContent = language === "hil" ? "Nagbiya ka sa sesyon" : "Your saved data has been deleted.";
      message.textContent = language === "hil"
        ? "Ginkuha na ang datos sa aktibo nga sesyon sang app. Nagpangayo ang app sang pagtangtang sang imo mga rekord kag recording sa pagtuon."
        : "Withdrawal is complete. The deletion cannot be undone.";
    } else if (kind === "local-withdrawal") {
      title.textContent = "Session cleared";
      message.textContent = "No respondent record or audio was uploaded. Your local answers have been reset.";
    } else {
      title.textContent = language === "hil" ? "Salamat sa paghuman sang buluhaton." : "Thank you for completing the task.";
      message.textContent = language === "hil"
        ? "Narekord ang imo pag-uyon upod sa datos sa database kag audio storage sang pagtuon."
        : "Your agreement was recorded with your study data in the research database and audio storage.";
    }
    resetParticipantForm();
    document.getElementById("wizard").hidden = true;
    document.getElementById("thankYou").hidden = false;
  }

  function validFile(file) {
    if (!file || file.size <= 0 || file.size > maxUploadBytes) return false;
    const extension = file.name.split(".").pop().toLowerCase();
    return accepted.has(extension);
  }

  function attachFile(input, file) {
    const task = input.dataset.task;
    const feedback = document.getElementById(`feedback-${task}`);
    const error = document.getElementById(`error-${task}`);
    if (!file || !validFile(file)) {
      if (file) input.value = "";
      feedback.textContent = file && file.size > maxUploadBytes
        ? `File exceeds the ${maxUploadMb} MB upload limit.`
        : "Unsupported or empty file. Choose a non-empty .wav, .mp3, .m4a, or .ogg recording.";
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
  document.getElementById("langToggle").addEventListener("click", () => { setLanguage(state.language === "en" ? "hil" : "en"); showStep(state.step, false); saveProgress(); });
  document.getElementById("startAnother").addEventListener("click", () => {
    document.getElementById("thankYou").hidden = true;
    document.getElementById("wizard").hidden = false;
    showStep(1);
  });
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
    const debriefChoice = document.querySelector('input[name="debrief"]:checked');
    const debrief = debriefChoice?.value || "agree";
    if (state.step !== 4 || !allTasksReady()) {
      document.getElementById("taskError").textContent = "Complete each task card and choose a rating before debriefing.";
      showStep(3);
      return;
    }
    if (!validateScreening()) { showStep(2); return; }
    if (debrief === "withdraw" && !window.confirm("Withdraw and delete all data saved for this participant? This cannot be undone.")) return;
    submit.disabled = true; back.disabled = true;
    submitProgress.hidden = debrief === "withdraw";
    submitProgress.setAttribute("aria-valuenow", "0");
    submitProgress.firstElementChild.style.width = "0%";
    const oldText = submit.textContent;
    submit.textContent = debrief === "withdraw" ? "Deleting…" : "Submitting…";
    const wakeMessage = attempt => showStatus(`The server may be waking up. Retrying in 10 seconds (${attempt}/6); startup can take up to a minute.`);
    try {
      if (debrief === "withdraw") {
        if (!respondentCreated && !hasUploaded) {
          completeParticipant("local-withdrawal");
          return;
        }
        const delRes = await fetchWithWake(`/api/respondent/${encodeURIComponent(respondentId)}`, {method: "DELETE"}, wakeMessage);
        if (!delRes.ok) throw new Error(await responseError(delRes));
        completeParticipant("deleted");
        return;
      }

      // Mark before sending: if the response is lost, a later withdrawal still attempts deletion.
      respondentCreated = true;
      storageSet("fatigue-portal-respondent-created", "true");
      const respondentResponse = await fetchWithWake("/api/respondent", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({respondent_id: respondentId, birthplace: document.getElementById("birthplace").value.trim(), native_language: document.getElementById("nativeLanguage").value, hiligaynon_frequency_score: Number(document.getElementById("frequency").value)}),
      }, wakeMessage);
      if (!respondentResponse.ok) throw new Error(await responseError(respondentResponse));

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
        hasUploaded = true;
        storageSet("fatigue-portal-has-uploaded", "true");
        submitProgress.setAttribute("aria-valuenow", String(i + 1));
        submitProgress.firstElementChild.style.width = `${(i + 1) / files.length * 100}%`;
      }
      completeParticipant("submitted");
    } catch (error) {
      showStatus(`${error.message || "Submission failed."} Your answers are still saved on this device. Check your connection and retry.`, "error", debrief === "withdraw" ? "delete" : true);
      submitProgress.hidden = true;
    } finally {
      submit.disabled = false; back.disabled = false; submit.textContent = oldText;
    }
  });
})();
