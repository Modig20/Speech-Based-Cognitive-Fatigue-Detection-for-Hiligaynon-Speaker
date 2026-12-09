(() => {
  const accepted = new Set(["wav", "mp3", "m4a", "ogg"]);
  const input = document.getElementById("audioFile");
  const dropZone = document.getElementById("dropZone");
  const fileInfo = document.getElementById("fileInfo");
  const analysisStatus = document.getElementById("analysisStatus");
  const results = document.getElementById("results");
  const sessionsStatus = document.getElementById("sessionsStatus");
  const refreshButton = document.getElementById("refreshSessions");
  const exportButton = document.getElementById("exportCsv");
  let selectedFile = null;
  let sessionRows = [];
  let sortKey = null;
  let sortAscending = true;
  let lastPlots = [];
  let resizeTimer;

  function setStatus(element, message, type = "info", retry) {
    element.replaceChildren();
    element.className = `status-box${type === "error" ? " status-error" : type === "success" ? " status-success" : ""}`;
    const text = document.createElement("span"); text.textContent = message; element.append(text);
    if (retry) {
      const button = document.createElement("button"); button.type = "button"; button.className = "button button-secondary"; button.textContent = "Retry"; button.addEventListener("click", retry); element.append(button);
    }
    element.hidden = false;
  }

  async function fetchWithWake(url, options, onWait) {
    let lastError;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const response = await fetch(url, options);
        if (response.status !== 502 && response.status !== 504) return response;
        lastError = new Error(`Server returned ${response.status}`);
      } catch (error) { lastError = error; }
      if (attempt === 5) break;
      onWait(attempt + 1);
      await new Promise(resolve => setTimeout(resolve, 10000));
    }
    throw new Error(`The server did not respond. It may be waking from sleep; this can take up to a minute. Please retry. ${lastError?.message || ""}`);
  }

  async function errorMessage(response) {
    try { const data = await response.json(); if (data.detail) return typeof data.detail === "string" ? data.detail : "The request could not be completed. Check the selected file and try again."; } catch (_) { /* Use a readable status fallback. */ }
    return `The request could not be completed (${response.status}).`;
  }

  function supported(file) {
    return file && accepted.has(file.name.split(".").pop().toLowerCase());
  }

  function showFile(file) {
    selectedFile = file || null;
    results.hidden = true;
    analysisStatus.hidden = true;
    if (!file) { fileInfo.textContent = ""; return; }
    if (!supported(file)) {
      selectedFile = null;
      input.value = "";
      fileInfo.textContent = "Unsupported file type. Choose a WAV, MP3, M4A, or OGG audio file.";
      fileInfo.className = "file-info field-error";
      return;
    }
    fileInfo.className = "file-info";
    fileInfo.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB · Ready to analyze`;
    analyze();
  }

  function setAnalyzing(attempt) {
    setStatus(analysisStatus, attempt ? `The server may be waking up. Retrying in 10 seconds (${attempt}/6); startup can take up to a minute.` : "Analyzing audio… This may take a little while on a sleeping server.");
  }

  async function analyze() {
    if (!selectedFile) return;
    const file = selectedFile;
    setAnalyzing(0);
    const form = new FormData(); form.append("audio", file);
    try {
      const response = await fetchWithWake("/api/predict", {method: "POST", body: form}, setAnalyzing);
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      if (!window.Plotly) throw new Error("The chart library could not load. Check your internet connection and retry the analysis.");
      analysisStatus.hidden = true;
      results.hidden = false;
      renderPrediction(data);
    } catch (error) {
      const message = error.message || "Analysis failed. Check your connection and try again.";
      setStatus(analysisStatus, message, "error", analyze);
    }
  }

  function appendConfidence(data) {
    const root = document.getElementById("confidenceBars"); root.replaceChildren();
    const names = [["Low fatigue", "low", "low"], ["Moderate fatigue", "moderate", "moderate"], ["High fatigue", "high", "high"]];
    names.forEach(([label, key, color]) => {
      const value = Number(data.probabilities[key]) || 0;
      const row = document.createElement("div"); row.className = "confidence-row";
      const title = document.createElement("span"); title.className = "confidence-label"; title.textContent = label;
      const track = document.createElement("div"); track.className = "confidence-track"; track.setAttribute("role", "meter"); track.setAttribute("aria-label", `${label} confidence`); track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", "100"); track.setAttribute("aria-valuenow", String(Math.round(value * 100)));
      const fill = document.createElement("div"); fill.className = `confidence-fill ${color}`; fill.style.width = `${Math.max(0, Math.min(100, value * 100))}%`; track.append(fill);
      const percent = document.createElement("span"); percent.className = "confidence-value"; percent.textContent = `${(value * 100).toFixed(1)}%`;
      row.append(title, track, percent); root.append(row);
    });
  }

  function renderStats(stats) {
    const root = document.getElementById("melStats"); root.replaceChildren();
    const values = [["Peak level", `${stats.peak_db.toFixed(1)} dB`], ["Mean level", `${stats.mean_db.toFixed(1)} dB`], ["Low Mel-bin mean", `${stats.low_freq_mean_db.toFixed(1)} dB`], ["High Mel-bin mean", `${stats.high_freq_mean_db.toFixed(1)} dB`], ["Low-energy frames", `${stats.silent_frame_pct.toFixed(1)}%`], ["Low-energy threshold", `${stats.silent_threshold_db.toFixed(1)} dB`]];
    values.forEach(([label, value]) => {
      const card = document.createElement("div"); card.className = "stat-card";
      const term = document.createElement("span"); term.textContent = label;
      const number = document.createElement("strong"); number.textContent = value;
      card.append(term, number); root.append(card);
    });
  }

  function renderPrediction(data) {
    const card = document.getElementById("predictionCard"); card.replaceChildren();
    const index = ["Low Fatigue", "Moderate Fatigue", "High Fatigue"].indexOf(data.predicted_class);
    const symbols = ["✓", "!", "↑"];
    const tier = ["low", "moderate", "high"][Math.max(0, index)];
    const badge = document.createElement("div"); badge.className = `prediction-badge tier-${tier}`;
    const symbol = document.createElement("span"); symbol.className = "prediction-symbol"; symbol.setAttribute("aria-hidden", "true"); symbol.textContent = symbols[Math.max(0, index)];
    const text = document.createElement("div");
    const title = document.createElement("h2"); title.textContent = `${data.predicted_class} · ${data.predicted_class_hiligaynon}`;
    const detail = document.createElement("p"); detail.textContent = `Fatigue indicator · ${((Number(data.confidence) || 0) * 100).toFixed(1)}% top-class confidence`;
    text.append(title, detail); badge.append(symbol, text); card.append(badge);
    document.getElementById("borderlineWarning").hidden = !data.borderline_split;
    appendConfidence(data);
    renderStats(data.mel_stats);
    renderCharts(data);
    document.getElementById("interpretationEn").textContent = data.graph_interpreter.summary_en;
    document.getElementById("interpretationHil").textContent = data.graph_interpreter.summary_hil;
    const tips = document.getElementById("tipsCard"); tips.replaceChildren();
    const tip = document.createElement("div"); tip.className = "tip-card";
    const heading = document.createElement("h3"); heading.textContent = data.recovery_tips.title_en;
    const body = document.createElement("p"); body.textContent = data.recovery_tips.body_en;
    const hiligaynon = document.createElement("p"); hiligaynon.textContent = `${data.recovery_tips.title_hil}: ${data.recovery_tips.body_hil}`;
    tip.append(heading, body, hiligaynon); tips.append(tip);
    document.getElementById("disclaimer").textContent = data.disclaimer;
    const peak = data.temporal_attention.peak_timestamp_seconds;
    document.getElementById("peakTime").textContent = `Peak attention · ${Number(peak).toFixed(2)} s`;
  }

  function renderCharts(data) {
    const mel = data.mel_spectrogram_db;
    const times = Array.from({length: mel[0].length}, (_, i) => i * 15 / mel[0].length);
    const bins = Array.from({length: mel.length}, (_, i) => i + 1);
    const melTrace = {z: mel, x: times, y: bins, type: "heatmap", colorscale: "Viridis", hovertemplate: "Time: %{x:.2f} s<br>Mel bin: %{y}<br>Level: %{z:.1f} dB<extra></extra>", colorbar: {title: {text: "dB"}, thickness: 12}};
    const melLayout = {title: {text: "Speech energy across time and Mel frequency", font: {size: 16}}, autosize: true, margin: {l: 58, r: 22, t: 48, b: 54}, xaxis: {title: {text: "Time (seconds)"}, automargin: true}, yaxis: {title: {text: "Mel bin"}, automargin: true}, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "#fff", font: {family: "system-ui, sans-serif", color: "#263f50"}};
    Plotly.react("melPlot", [melTrace], melLayout, {responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"]});

    const attention = data.temporal_attention;
    const weights = attention.weights || [];
    const seconds = weights.map((_, i) => (i + .5) * 15 / weights.length);
    const peakTime = Number(attention.peak_timestamp_seconds);
    const line = {type: "scatter", mode: "lines", x: seconds, y: weights, line: {color: "#176b87", width: 2.5}, fill: "tozeroy", fillcolor: "rgba(23,107,135,.12)", name: "Attention", hovertemplate: "Time: %{x:.2f} s<br>Attention: %{y:.4f}<extra></extra>"};
    const marker = {type: "scatter", mode: "markers", x: [peakTime], y: [attention.peak_weight], marker: {color: "#a52a2a", size: 11, symbol: "diamond"}, name: "Peak attention", hovertemplate: "Peak: %{x:.2f} s<br>Weight: %{y:.4f}<extra></extra>"};
    const attentionLayout = {title: {text: "Model attention over the 15-second recording", font: {size: 16}}, autosize: true, margin: {l: 58, r: 22, t: 48, b: 54}, xaxis: {title: {text: "Time (seconds)"}, range: [0, 15], automargin: true}, yaxis: {title: {text: "Attention weight"}, automargin: true}, shapes: [{type: "line", x0: peakTime, x1: peakTime, y0: 0, y1: 1, yref: "paper", line: {color: "#a52a2a", dash: "dot", width: 1.5}}], annotations: [{x: peakTime, y: 1, yref: "paper", text: `Peak ${peakTime.toFixed(2)} s`, showarrow: false, yshift: 9, bgcolor: "#fff", font: {color: "#762b27", size: 12}}], paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "#fff", font: {family: "system-ui, sans-serif", color: "#263f50"}};
    Plotly.react("attentionPlot", [line, marker], attentionLayout, {responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"]});
    lastPlots = ["melPlot", "attentionPlot"];
  }

  input.addEventListener("change", () => showFile(input.files[0]));
  dropZone.addEventListener("dragover", event => { event.preventDefault(); dropZone.classList.add("is-dragging"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("is-dragging"));
  dropZone.addEventListener("drop", event => {
    event.preventDefault(); dropZone.classList.remove("is-dragging");
    const file = event.dataTransfer.files[0];
    if (!file) return;
    try { const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files; showFile(file); }
    catch (_) { fileInfo.textContent = "Use Choose file to select this recording in your browser."; fileInfo.className = "file-info field-error"; }
  });

  async function loadSessions() {
    refreshButton.disabled = true;
    sessionsStatus.classList.remove("field-error");
    sessionsStatus.textContent = "Loading saved sessions…";
    try {
      const response = await fetchWithWake("/api/sessions", {method: "GET"}, attempt => { sessionsStatus.textContent = `The server may be waking up. Retrying (${attempt}/6)…`; });
      if (!response.ok) throw new Error(await errorMessage(response));
      sessionRows = await response.json();
      sortKey = null; renderSessionTable();
      sessionsStatus.classList.remove("field-error");
      sessionsStatus.textContent = `${sessionRows.length} saved session${sessionRows.length === 1 ? "" : "s"}.`;
    } catch (error) {
      sessionsStatus.textContent = `${error.message || "Could not load sessions."} Check the connection and retry.`;
      sessionsStatus.classList.add("field-error");
    } finally { refreshButton.disabled = false; }
  }

  function renderSessionTable() {
    const head = document.getElementById("sessionsHead"); const body = document.getElementById("sessionsBody");
    head.replaceChildren(); body.replaceChildren();
    if (!sessionRows.length) {
      const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 1; cell.textContent = "No participant sessions are saved yet."; row.append(cell); body.append(row); return;
    }
    const keys = Object.keys(sessionRows[0]);
    const headRow = document.createElement("tr");
    keys.forEach(key => {
      const cell = document.createElement("th"); cell.scope = "col";
      const button = document.createElement("button"); button.type = "button"; button.className = "sort-button"; button.textContent = `${key}${sortKey === key ? (sortAscending ? " ↑" : " ↓") : " ↕"}`; button.setAttribute("aria-label", `Sort sessions by ${key}${sortKey === key ? (sortAscending ? ", ascending" : ", descending") : ""}`);
      button.addEventListener("click", () => { if (sortKey === key) sortAscending = !sortAscending; else { sortKey = key; sortAscending = true; } renderSessionTable(); });
      cell.append(button); headRow.append(cell);
    });
    head.append(headRow);
    const rows = [...sessionRows];
    if (sortKey) rows.sort((a, b) => {
      const left = a[sortKey] == null ? "" : String(a[sortKey]); const right = b[sortKey] == null ? "" : String(b[sortKey]);
      return (left.localeCompare(right, undefined, {numeric: true, sensitivity: "base"})) * (sortAscending ? 1 : -1);
    });
    rows.forEach(record => {
      const row = document.createElement("tr");
      keys.forEach(key => { const cell = document.createElement("td"); cell.textContent = record[key] == null ? "" : String(record[key]); row.append(cell); });
      body.append(row);
    });
  }

  refreshButton.addEventListener("click", loadSessions);
  exportButton.addEventListener("click", async event => {
    event.preventDefault(); sessionsStatus.classList.remove("field-error"); exportButton.setAttribute("aria-busy", "true"); exportButton.textContent = "Preparing…";
    try {
      const response = await fetchWithWake("/api/export-csv", {method: "GET"}, attempt => { sessionsStatus.textContent = `The server may be waking up. Retrying export (${attempt}/6)…`; });
      if (!response.ok) throw new Error(await errorMessage(response));
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = "fatigue_session_logs.csv"; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      sessionsStatus.textContent = "CSV export downloaded.";
    } catch (error) { sessionsStatus.textContent = `${error.message || "Export failed."} Use Export CSV to retry.`; sessionsStatus.classList.add("field-error"); }
    finally { exportButton.removeAttribute("aria-busy"); exportButton.textContent = "Export CSV"; }
  });

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer); resizeTimer = setTimeout(() => lastPlots.forEach(id => { const node = document.getElementById(id); if (node && node.data) Plotly.Plots.resize(node); }), 120);
  });
  loadSessions();
})();
