const respondentId = `WVSU-${crypto.randomUUID().replaceAll("-", "")}`;
const sessionId = crypto.randomUUID();
const tasksDiv = document.getElementById("tasks");
const tiers = [
  ["Easy", "Read a short Hiligaynon passage aloud."],
  ["Moderate", "Describe a familiar place in Hiligaynon."],
  ["Intensive", "Complete a short cognitive task, then explain it in Hiligaynon."]
];

tasksDiv.innerHTML = tiers.map(([level, prompt], index) => `
  <div class="rounded-xl border border-slate-200 p-4">
    <h3 class="font-semibold text-blue-700">${level} Task</h3>
    <p class="mt-1 text-sm text-slate-600">${prompt}</p>
    <label class="field mt-3"><span>Audio upload</span><input type="file" accept=".wav,.mp3,.m4a,.ogg,audio/*" data-task="${level}" required></label>
    <label class="field mt-3"><span>Samn-Perelli fatigue (1 alert – 7 exhausted)</span><input type="range" min="1" max="7" value="1" data-rating="${level}"><output data-rating-output="${level}">1</output></label>
  </div>`).join("");

document.getElementById("frequency").addEventListener("input", event => {
  document.getElementById("frequencyOut").value = event.target.value;
});
document.querySelectorAll("input[data-rating]").forEach(input => input.addEventListener("input", () => {
  document.querySelector(`[data-rating-output="${input.dataset.rating}"]`).value = input.value;
}));

let hiligaynonMode = false;
document.getElementById("langToggle").addEventListener("click", () => {
  hiligaynonMode = !hiligaynonMode;
  document.querySelectorAll("[data-en][data-hil]").forEach(el => {
    el.textContent = hiligaynonMode ? el.dataset.hil : el.dataset.en;
  });
});

document.getElementById("participantForm").addEventListener("submit", async event => {
  event.preventDefault();
  const status = document.getElementById("collectStatus");
  const submit = document.getElementById("submitBtn");
  if (!document.getElementById("consent").checked) {
    status.textContent = "Consent is required.";
    status.className = "text-center text-sm text-red-600";
    return;
  }
  submit.disabled = true;
  try {
    const respondentResponse = await fetch("/api/respondent", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        respondent_id: respondentId,
        birthplace: document.getElementById("birthplace").value,
        native_language: document.getElementById("nativeLanguage").value,
        hiligaynon_frequency_score: Number(document.getElementById("frequency").value)
      })
    });
    if (!respondentResponse.ok) throw new Error(await respondentResponse.text());

    const chosenDebrief = document.querySelector("input[name='debrief']:checked").value;
    if (chosenDebrief === "withdraw") {
      await fetch(`/api/respondent/${encodeURIComponent(respondentId)}`, {method: "DELETE"});
      status.textContent = "Data withdrawal confirmed. Stored participant data has been deleted.";
      status.className = "text-center text-sm text-green-700";
      submit.disabled = false;
      return;
    }

    for (const input of document.querySelectorAll("input[data-task]")) {
      if (!input.files[0]) throw new Error("All three task recordings are required.");
      const form = new FormData();
      form.append("respondent_id", respondentId);
      form.append("task_level", input.dataset.task);
      form.append("ground_truth_score", document.querySelector(`input[data-rating="${input.dataset.task}"]`).value);
      form.append("session_id", sessionId);
      form.append("audio", input.files[0]);
      const response = await fetch("/api/session", {method: "POST", body: form});
      if (!response.ok) throw new Error(await response.text());
    }
    status.textContent = "Participant data saved successfully.";
    status.className = "text-center text-sm text-green-700";
  } catch (error) {
    status.textContent = `Submission failed: ${error.message}`;
    status.className = "text-center text-sm text-red-600";
  } finally {
    submit.disabled = false;
  }
});
